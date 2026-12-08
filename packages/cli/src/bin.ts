#!/usr/bin/env node
import { Command } from 'commander';
import { registerCommand } from './commands/register';
import { serveCommand } from './commands/serve';
import { callCommand } from './commands/call';
import { faucetCommand } from './commands/faucet';

const program = new Command();

program
  .name('smd')
  .description('Stellar Modular Developer — decentralized API monetization CLI')
  .version('2.0.0');

program
  .command('register')
  .description('Register an API endpoint on the Soroban contract')
  .option('-o, --origin <url>', 'origin API URL to monetize')
  .option('-i, --id <serviceId>', 'unique service ID (1-32 chars, [A-Za-z0-9_])')
  .option('-n, --name <name>', 'service display name')
  .option('-p, --price <amount>', 'price per call in tokens', '0.01')
  .option('-a, --asset <asset>', 'settlement asset (XLM or USDC)', 'XLM')
  .option('--split <bps>', 'provider revenue split in basis points', '8500')
  .option('-s, --secret <secretKey>', 'provider secret key')
  .action(registerCommand);

program
  .command('serve')
  .description('Start the edge reverse proxy that enforces x402 payments')
  .option('-p, --port <port>', 'proxy port', '4020')
  .option('-h, --host <host>', 'proxy host', '0.0.0.0')
  .option('-c, --contract-id <contractId>', 'override the deployed contract ID')
  .option('-r, --rpc-url <url>', 'override the Soroban RPC endpoint')
  .option('--demo-fallback', 'proxy unregistered services to httpbin (demo only)', false)
  .action(serveCommand);

program
  .command('call <url>')
  .alias('get')
  .description('Call an x402 endpoint, settling the micropayment automatically')
  .option('-s, --secret <secretKey>', 'caller secret key used to sign the payment')
  .action(callCommand);

program
  .command('faucet [address]')
  .description('Generate or fund a Stellar testnet account')
  .action(faucetCommand);

program.parse(process.argv);

if (!process.argv.slice(2).length) {
  program.outputHelp();
}
