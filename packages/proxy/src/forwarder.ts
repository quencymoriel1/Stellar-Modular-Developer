import { FastifyReply, FastifyRequest } from 'fastify';
import { Dispatcher, request as undiciRequest } from 'undici';
import { StellarPaymentReceipt, STELLAR_CONFIG } from '@stellar-modular/shared';

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

export interface ForwardOptions {
  /** Allow origins that resolve to loopback/private network addresses. */
  allowPrivateOrigins?: boolean;
  /** Optional exact hostname allowlist for upstream origins. */
  allowedHosts?: string[];
  timeoutMs?: number;
  maxResponseBytes?: number;
}

/**
 * Rejects origins that point at loopback, link-local, metadata, or private
 * network addresses. This is a first line of defence against SSRF: hostnames
 * that resolve to private addresses are not caught here and should be handled
 * by network egress policy.
 */
export function validateOriginUrl(raw: string, options: ForwardOptions = {}): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Origin URL is not a valid absolute URL');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Origin URL must use http or https');
  }
  if (url.username || url.password) {
    throw new Error('Origin URL must not contain credentials');
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const allowedHosts = options.allowedHosts ?? [];
  if (allowedHosts.length > 0 && !allowedHosts.includes(hostname)) {
    throw new Error(`Origin host "${hostname}" is not in ORIGIN_ALLOWLIST`);
  }

  if (!options.allowPrivateOrigins && isPrivateHost(hostname)) {
    throw new Error(`Origin host "${hostname}" resolves to a private address`);
  }

  return url;
}

export async function forwardToOrigin(
  req: FastifyRequest,
  reply: FastifyReply,
  originUrl: string,
  receipt: StellarPaymentReceipt,
  subPath: string | undefined,
  options: ForwardOptions = {}
): Promise<void> {
  const url = validateOriginUrl(originUrl, options);

  if (subPath) {
    url.pathname = `${url.pathname.replace(/\/$/, '')}/${subPath.replace(/^\//, '')}`;
  }
  const requestUrl = new URL(req.url, 'http://proxy.local');
  // Merge instead of overwrite: an origin URL may pin required defaults
  // (`?format=json&version=2`) that must survive a client request with no
  // query string. Client values win for the same key, and repeated client
  // values (for example `?tag=a&tag=b`) are kept.
  for (const key of new Set(requestUrl.searchParams.keys())) {
    url.searchParams.delete(key);
  }
  for (const [key, value] of requestUrl.searchParams) {
    url.searchParams.append(key, value);
  }

  const forwardHeaders: Record<string, string> = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (lower.startsWith('x-stellar-') || lower === 'host' || lower === 'content-length') {
      continue;
    }
    if (HOP_BY_HOP_HEADERS.has(lower)) continue;
    forwardHeaders[key] = Array.isArray(value) ? value.join(', ') : value;
  }

  // Untrusted x-stellar-* headers were dropped above; the proxy-verified
  // values from the receipt are the only ones the origin sees.
  forwardHeaders['x-stellar-caller'] = receipt.caller;
  forwardHeaders['x-stellar-tx-hash'] = receipt.txHash;
  forwardHeaders['x-stellar-service-id'] = receipt.serviceId;

  // The raw request body is captured as a Buffer by the server's content type
  // parser, so binary and non-JSON payloads are forwarded unchanged.
  const body = Buffer.isBuffer(req.body) ? req.body : undefined;
  if (body && body.length > 0) {
    forwardHeaders['content-length'] = String(body.length);
  }

  const maxResponseBytes = options.maxResponseBytes ?? 10 * 1024 * 1024;
  let upstream: Dispatcher.ResponseData;
  try {
    upstream = await undiciRequest(url.toString(), {
      method: req.method as Dispatcher.HttpMethod,
      headers: forwardHeaders,
      body,
      headersTimeout: options.timeoutMs ?? 15_000,
      bodyTimeout: options.timeoutMs ?? 30_000,
      maxRedirections: 0,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    req.log.warn({ err, origin: url.toString() }, 'upstream request failed');
    if (!reply.sent) {
      reply.status(502).send({
        error: 'Bad Gateway',
        message: `Failed to reach origin API: ${message}`,
      });
    }
    return;
  }

  const declaredLength = Number(upstream.headers['content-length'] ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxResponseBytes) {
    upstream.body.destroy();
    reply.status(502).send({ error: 'Bad Gateway', message: 'Origin response too large' });
    return;
  }

  reply.status(upstream.statusCode);
  for (const [key, value] of Object.entries(upstream.headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower)) continue;
    reply.header(key, value);
  }

  reply.header(
    STELLAR_CONFIG.HEADERS.PAYMENT_RESPONSE,
    Buffer.from(JSON.stringify(receipt)).toString('base64')
  );

  try {
    await reply.send(upstream.body);
  } catch (err) {
    req.log.warn({ err }, 'failed while streaming upstream response');
    upstream.body.destroy();
  }
}

function isPrivateHost(hostname: string): boolean {
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata' ||
    hostname === 'metadata.google.internal' ||
    hostname === 'instance-data'
  ) {
    return true;
  }

  if (hostname.includes(':')) {
    return isPrivateIpv6(hostname);
  }
  return isPrivateIpv4(hostname);
}

function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split('.');
  if (parts.length !== 4) return false;
  const octets = parts.map((part) => Number(part));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = octets;

  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateIpv6(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9') ||
      normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true;
  }
  // IPv4-mapped IPv6 (::ffff:127.0.0.1) — inspect the embedded address.
  if (normalized.startsWith('::ffff:')) {
    return isPrivateIpv4(normalized.slice('::ffff:'.length));
  }
  return false;
}
