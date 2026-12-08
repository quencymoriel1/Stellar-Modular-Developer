import { buildProxyServer, PROXY_VERSION } from './server';

export * from './server';
export * from './interceptor';
export * from './verifier';
export * from './forwarder';
export * from './nonce-cache';

if (require.main === module) {
  void startFromEnvironment();
}

async function startFromEnvironment(): Promise<void> {
  const port = Number(process.env.PORT) || 4020;
  const host = process.env.HOST || '0.0.0.0';

  const server = buildProxyServer({
    port,
    host,
    contractId: process.env.STELLAR_MODULAR_CONTRACT_ID,
    rpcUrl: process.env.STELLAR_RPC_URL,
    networkPassphrase: process.env.STELLAR_NETWORK_PASSPHRASE,
    publicBaseUrl: process.env.PUBLIC_BASE_URL,
    corsOrigin: process.env.CORS_ORIGIN,
    rateLimitMax: numberFromEnv('RATE_LIMIT_MAX', 300),
    rateLimitWindow: process.env.RATE_LIMIT_WINDOW || '1 minute',
    allowDemoFallback: booleanFromEnv('ALLOW_DEMO_FALLBACK', false),
    allowPrivateOrigins: booleanFromEnv('ALLOW_PRIVATE_ORIGINS', false),
    allowedHosts: (process.env.ORIGIN_ALLOWLIST || '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
    upstreamTimeoutMs: numberFromEnv('UPSTREAM_TIMEOUT_MS', 15_000),
    maxResponseBytes: numberFromEnv('MAX_RESPONSE_BYTES', 10 * 1024 * 1024),
  });

  const shutdown = async (signal: string) => {
    server.log.info({ signal }, 'shutting down proxy');
    await server.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  try {
    const address = await server.listen({ port, host });
    server.log.info(
      {
        version: PROXY_VERSION,
        address,
        demoFallback: booleanFromEnv('ALLOW_DEMO_FALLBACK', false),
        privateOrigins: booleanFromEnv('ALLOW_PRIVATE_ORIGINS', false),
      },
      'Stellar Modular Developer edge proxy listening'
    );
  } catch (err) {
    server.log.error(err, 'failed to start proxy');
    process.exit(1);
  }
}

function booleanFromEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

function numberFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
