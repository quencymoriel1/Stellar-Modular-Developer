import chalk from 'chalk';
import { buildProxyServer } from '@stellar-modular/proxy';

export interface ServeOptions {
  port?: string;
  host?: string;
  contractId?: string;
  rpcUrl?: string;
  demoFallback?: boolean;
}

export async function serveCommand(options: ServeOptions): Promise<void> {
  const port = Number(options.port) || 4020;
  const host = options.host || '0.0.0.0';

  console.log(chalk.cyan.bold('\n⚡ Starting Stellar Modular Developer Edge Proxy'));
  console.log(chalk.gray(`Listening on http://${host}:${port}\n`));

  const server = buildProxyServer({
    port,
    host,
    contractId: options.contractId,
    rpcUrl: options.rpcUrl,
    allowDemoFallback: Boolean(options.demoFallback),
  });

  try {
    const address = await server.listen({ port, host });
    console.log(chalk.green(`✓ Proxy gateway active at ${address}`));
    console.log(chalk.gray(`• Health: ${address}/health`));
    console.log(chalk.gray(`• Paid route pattern: ${address}/p/<serviceId>\n`));

    const shutdown = async () => {
      await server.close();
      process.exit(0);
    };
    process.once('SIGINT', () => void shutdown());
    process.once('SIGTERM', () => void shutdown());
  } catch (err) {
    console.error(
      chalk.red(`Failed to start proxy: ${err instanceof Error ? err.message : err}`)
    );
    process.exit(1);
  }
}
