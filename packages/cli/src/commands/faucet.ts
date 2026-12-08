import { Keypair } from '@stellar/stellar-sdk';
import { request as undiciRequest } from 'undici';
import chalk from 'chalk';
import { resolveStellarNetworkConfig } from '@stellar-modular/shared';

const PUBLIC_KEY_PATTERN = /^G[A-Z2-7]{55}$/;

export async function faucetCommand(targetAddress?: string): Promise<void> {
  const network = resolveStellarNetworkConfig();
  if (network.network !== 'stellar-testnet') {
    console.error(chalk.red('Error: Friendbot is only available on Stellar testnet.'));
    process.exit(1);
  }

  let address = targetAddress;
  if (!address) {
    const pair = Keypair.random();
    address = pair.publicKey();
    console.log(chalk.cyan('\n🔑 Generated a fresh testnet keypair:'));
    console.log(chalk.yellow(`• Public: ${address}`));
    console.log(chalk.yellow(`• Secret: ${pair.secret()} (store this securely)\n`));
  }

  if (!PUBLIC_KEY_PATTERN.test(address)) {
    console.error(chalk.red('Error: address must be a valid Stellar public key (G...).'));
    process.exit(1);
  }

  console.log(chalk.blue(`Requesting test XLM from Friendbot for ${address}...`));
  try {
    const res = await undiciRequest(
      `https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`,
      { headersTimeout: 15_000, bodyTimeout: 30_000 }
    );
    if (res.statusCode === 200) {
      console.log(chalk.green('✓ Account funded on Stellar testnet.'));
      console.log(chalk.cyan(`🔗 ${network.explorerBase}/account/${address}`));
    } else {
      console.log(
        chalk.yellow(
          `Friendbot returned ${res.statusCode}. The account may already be funded or rate-limited.`
        )
      );
    }
  } catch (err) {
    console.error(
      chalk.red(`Failed to reach Friendbot: ${err instanceof Error ? err.message : err}`)
    );
    process.exitCode = 1;
  }
}
