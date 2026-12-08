import Fastify, {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
} from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import {
  SorobanHelper,
  STELLAR_CONFIG,
  ServiceDefinition,
  resolveStellarNetworkConfig,
} from '@stellar-modular/shared';
import { createX402Challenge, send402PaymentRequired } from './interceptor';
import { PaymentVerifier } from './verifier';
import { forwardToOrigin } from './forwarder';

export const PROXY_VERSION = '2.0.0';

export interface ProxyServerOptions {
  port?: number;
  host?: string;
  contractId?: string;
  rpcUrl?: string;
  networkPassphrase?: string;
  /** Public base URL used to build challenge `resource` values. */
  publicBaseUrl?: string;
  corsOrigin?: string;
  rateLimitMax?: number;
  rateLimitWindow?: string;
  /** Proxy an httpbin fallback for services that are not registered on-chain. */
  allowDemoFallback?: boolean;
  allowPrivateOrigins?: boolean;
  allowedHosts?: string[];
  upstreamTimeoutMs?: number;
  maxResponseBytes?: number;
  logger?: boolean;
}

interface ProxyParams {
  serviceId: string;
  '*': string;
}

const SERVICE_ID_PATTERN = /^[A-Za-z0-9_]{1,32}$/;

export function buildProxyServer(options: ProxyServerOptions = {}): FastifyInstance {
  const network = resolveStellarNetworkConfig();
  const server = Fastify({
    logger: options.logger ?? true,
    trustProxy: true,
    bodyLimit: 2 * 1024 * 1024,
  });

  const helper = new SorobanHelper(
    options.rpcUrl ?? network.rpcUrl,
    options.networkPassphrase ?? network.networkPassphrase,
    options.contractId ?? network.contractId
  );
  const verifier = new PaymentVerifier(helper);

  // Buffer every request body so binary and non-JSON payloads are forwarded
  // byte-for-byte instead of being re-serialized.
  for (const contentType of ['application/json', 'text/plain']) {
    try {
      server.removeContentTypeParser(contentType);
    } catch {
      // Parser was not registered by this Fastify version.
    }
  }
  server.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => {
    done(null, body);
  });

  void server.register(cors, {
    origin: parseCorsOrigin(options.corsOrigin),
    exposedHeaders: [
      STELLAR_CONFIG.HEADERS.PAYMENT,
      STELLAR_CONFIG.HEADERS.PAYMENT_RESPONSE,
      STELLAR_CONFIG.HEADERS.NONCE,
      STELLAR_CONFIG.HEADERS.CHALLENGE,
      STELLAR_CONFIG.HEADERS.PAYMENT_ERROR,
      'www-authenticate',
    ],
    allowedHeaders: [
      'content-type',
      'authorization',
      STELLAR_CONFIG.HEADERS.PAYMENT,
    ],
  });

  void server.register(rateLimit, {
    max: options.rateLimitMax ?? 300,
    timeWindow: options.rateLimitWindow ?? '1 minute',
  });

  const metrics = { challenges: 0, settled: 0, rejected: 0, upstreamErrors: 0 };

  server.get('/health', async () => ({
    status: 'ok',
    version: PROXY_VERSION,
    service: 'Stellar Modular Developer Proxy',
    network: network.network,
    contractId: helper.getContractId(),
    metrics,
    timestamp: new Date().toISOString(),
  }));

  server.get('/', async () => ({
    service: 'Stellar Modular Developer x402 Proxy',
    version: PROXY_VERSION,
    network: network.network,
    contractId: helper.getContractId(),
    usage: 'GET /p/:serviceId — returns 402 with an x402 challenge until a settlement proof is supplied',
    health: '/health',
  }));

  server.all<{ Params: ProxyParams }>('/p/:serviceId', handleProxyRequest);
  server.all<{ Params: ProxyParams }>('/p/:serviceId/*', handleProxyRequest);

  server.setErrorHandler((error, req, reply) => {
    req.log.error({ err: error }, 'request failed');
    if (reply.sent) return;
    const err = error as { statusCode?: number; name?: string; message?: string };
    const statusCode =
      typeof err.statusCode === 'number' && err.statusCode < 500
        ? err.statusCode
        : 500;
    reply.status(statusCode).send({
      error: statusCode === 500 ? 'Internal Server Error' : err.name,
      message:
        statusCode === 500
          ? 'Unexpected error while processing the proxied request'
          : err.message,
    });
  });

  async function handleProxyRequest(
    req: FastifyRequest<{ Params: ProxyParams }>,
    reply: FastifyReply
  ): Promise<void> {
    const { serviceId } = req.params;
    if (!SERVICE_ID_PATTERN.test(serviceId)) {
      reply.status(400).send({
        error: 'Bad Request',
        message: 'serviceId must be 1-32 characters of [A-Za-z0-9_]',
      });
      return;
    }

    let service: ServiceDefinition | null;
    try {
      service = await helper.getService(serviceId);
    } catch (err) {
      req.log.error({ err, serviceId }, 'failed to read service from Stellar');
      reply
        .status(503)
        .header('Retry-After', '5')
        .send({ error: 'Service Unavailable', message: 'Unable to read service registry from Stellar' });
      return;
    }

    if (!service) {
      if (!options.allowDemoFallback) {
        reply.status(404).send({
          error: 'Not Found',
          message: `Service "${serviceId}" is not registered on contract ${helper.getContractId()}`,
        });
        return;
      }
      service = createDemoService(serviceId);
    }

    const subPath = req.params['*'];
    const baseUrl =
      options.publicBaseUrl ??
      `${req.protocol}://${req.headers.host ?? 'localhost'}`;
    const resource = `${baseUrl.replace(/\/$/, '')}/p/${serviceId}${
      subPath ? `/${subPath}` : ''
    }`;

    const rawHeader = req.headers[STELLAR_CONFIG.HEADERS.PAYMENT];
    const paymentHeader = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

    if (!paymentHeader) {
      metrics.challenges += 1;
      send402PaymentRequired(reply, createX402Challenge(service, resource));
      return;
    }

    const verification = await verifier.verifyPayment(paymentHeader, service);
    if (!verification.valid || !verification.receipt) {
      metrics.rejected += 1;
      req.log.info(
        { serviceId, caller: service.provider, reason: verification.error },
        'payment rejected'
      );
      if (verification.retryable) {
        reply
          .status(503)
          .header('Retry-After', '2')
          .send({ error: 'Service Unavailable', message: verification.error });
        return;
      }
      reply.header(
        STELLAR_CONFIG.HEADERS.PAYMENT_ERROR,
        verification.error ?? 'Verification failed'
      );
      send402PaymentRequired(reply, createX402Challenge(service, resource));
      return;
    }

    metrics.settled += 1;
    req.log.info(
      {
        serviceId,
        caller: verification.receipt.caller,
        txHash: verification.receipt.txHash,
      },
      'payment verified'
    );

    try {
      await forwardToOrigin(
        req,
        reply,
        service.originUrl,
        verification.receipt,
        subPath,
        {
          allowPrivateOrigins: options.allowPrivateOrigins,
          allowedHosts: options.allowedHosts,
          timeoutMs: options.upstreamTimeoutMs,
          maxResponseBytes: options.maxResponseBytes,
        }
      );
    } catch (err) {
      metrics.upstreamErrors += 1;
      const message = err instanceof Error ? err.message : 'Invalid origin configuration';
      req.log.warn({ err, serviceId }, 'origin rejected');
      if (!reply.sent) {
        reply.status(502).send({ error: 'Bad Gateway', message });
      }
    }
  }

  return server;
}

function parseCorsOrigin(origin: string | undefined): string[] | true {
  if (!origin || origin === '*') return true;
  return origin
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

function createDemoService(serviceId: string): ServiceDefinition {
  const origin = 'https://httpbin.org/get';
  return {
    serviceId,
    name: serviceId.replace(/_/g, ' ').toUpperCase(),
    originUrl: origin,
    priceStroops: 100_000n, // 0.01 XLM
    tokenAddress: resolveStellarNetworkConfig().nativeSac,
    revSplitBps: 8000,
    metadataUri: origin,
    active: true,
    provider: 'DEMO_PROVIDER',
    totalCalls: 0n,
    totalVolume: 0n,
    createdAt: Date.now(),
  };
}
