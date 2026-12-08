import { request as undiciRequest } from 'undici';
import { Keypair } from '@stellar/stellar-sdk';
import chalk from 'chalk';
import {
  encodePaymentPayload,
  resolveStellarNetworkConfig,
  settlePayPerCall,
  StellarPaymentPayload,
  StellarPaymentReceipt,
  StellarX402Challenge,
} from '@stellar-modular/shared';

export interface CallOptions {
  secret?: string;
}

export async function callCommand(targetUrl: string, options: CallOptions): Promise<void> {
  console.log(chalk.cyan.bold('\n🌐 Stellar Modular Developer — x402 Micropayment Client'));
  console.log(chalk.gray(`Target: ${targetUrl}\n`));

  const secretKey = options.secret || process.env.STELLAR_DEPLOYER_SECRET_KEY;
  if (!secretKey) {
    console.error(
      chalk.red('Error: provide a secret key with --secret or set STELLAR_DEPLOYER_SECRET_KEY.')
    );
    process.exit(1);
  }
  const network = resolveStellarNetworkConfig();

  try {
    console.log(chalk.blue('[1/3] Probing endpoint...'));
    const probe = await undiciRequest(targetUrl, {
      method: 'GET',
      headersTimeout: 15_000,
      bodyTimeout: 30_000,
    });

    if (probe.statusCode !== 402) {
      console.log(chalk.green(`Response: ${probe.statusCode} (no payment challenge issued)`));
      console.log(await probe.body.text());
      return;
    }

    const challenge = (await probe.body.json()) as StellarX402Challenge;
    const accept = challenge.accepts?.[0];
    if (!accept) {
      throw new Error('402 response did not include any accepted payment option');
    }

    console.log(chalk.yellow('[2/3] HTTP 402 payment challenge received:'));
    console.log(chalk.gray(`  • Service:   ${challenge.serviceId}`));
    console.log(chalk.gray(`  • Price:     ${accept.priceFormatted}`));
    console.log(chalk.gray(`  • Contract:  ${accept.contractId}`));
    console.log(chalk.gray(`  • Nonce:     ${accept.nonce}\n`));

    console.log(chalk.blue('[3/3] Settling micropayment on Stellar...'));
    const settlement = await settlePayPerCall({
      secretKey,
      serviceId: accept.serviceId,
      nonce: accept.nonce,
      contractId: accept.contractId,
      rpcUrl: network.rpcUrl,
      networkPassphrase: network.networkPassphrase,
    });
    console.log(chalk.green(`✓ Settlement confirmed in ledger ${settlement.ledger}`));
    console.log(chalk.cyan(`🔗 ${network.explorerBase}/tx/${settlement.txHash}`));

    const paymentPayload: StellarPaymentPayload = {
      version: 2,
      network: accept.network,
      contractId: accept.contractId,
      serviceId: accept.serviceId,
      nonce: accept.nonce,
      txHash: settlement.txHash,
      caller: Keypair.fromSecret(secretKey).publicKey(),
      mode: 'direct_call',
    };

    console.log(chalk.blue('\nRequesting the paid resource...'));
    const paid = await undiciRequest(targetUrl, {
      method: 'GET',
      headers: { 'x-stellar-payment': encodePaymentPayload(paymentPayload) },
      headersTimeout: 15_000,
      bodyTimeout: 30_000,
    });

    const receiptRaw = paid.headers['x-stellar-payment-response'];
    if (typeof receiptRaw === 'string') {
      try {
        const receipt = JSON.parse(
          Buffer.from(receiptRaw, 'base64').toString('utf-8')
        ) as StellarPaymentReceipt;
        console.log(chalk.magenta('\n💳 Settlement receipt:'));
        console.log(chalk.gray(`  • Status: ${receipt.status}`));
        console.log(chalk.gray(`  • TxHash: ${receipt.txHash}`));
        console.log(chalk.gray(`  • Caller: ${receipt.caller}`));
      } catch {
        console.warn(chalk.yellow('Warning: could not decode the payment receipt header'));
      }
    }

    console.log(chalk.green(`\nHTTP ${paid.statusCode} response body:`));
    console.log(await paid.body.text());
    if (paid.statusCode >= 400) process.exitCode = 1;
  } catch (err) {
    console.error(
      chalk.red(`✗ Request failed: ${err instanceof Error ? err.message : err}`)
    );
    process.exitCode = 1;
  }
}
