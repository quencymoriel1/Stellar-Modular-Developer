import {
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
} from '@stellar/stellar-sdk';
import chalk from 'chalk';
import {
  parseStroops,
  hashUrl,
  resolveStellarNetworkConfig,
  waitForTransaction,
} from '@stellar-modular/shared';

export interface RegisterOptions {
  origin?: string;
  id?: string;
  name?: string;
  price?: string;
  asset?: string;
  split?: string;
  secret?: string;
}

const SERVICE_ID_PATTERN = /^[A-Za-z0-9_]{1,32}$/;

export async function registerCommand(options: RegisterOptions): Promise<void> {
  console.log(chalk.cyan.bold('\n🚀 Stellar Modular Developer — On-Chain Endpoint Registration'));
  console.log(chalk.gray('Register your API endpoint on the Soroban smart contract.\n'));

  const network = resolveStellarNetworkConfig();
  const originUrl = options.origin || 'https://httpbin.org/get';
  const serviceId = options.id || `api_${Date.now().toString(36)}`;
  const name = options.name || 'Sample Monetized API';
  const price = options.price || '0.01';
  const asset = (options.asset || 'XLM').toUpperCase();
  const splitBps = Number(options.split ?? 8500);

  if (!SERVICE_ID_PATTERN.test(serviceId)) {
    console.error(
      chalk.red(
        'Error: --id must be 1-32 characters using only letters, numbers, and underscores (Soroban Symbol).'
      )
    );
    process.exit(1);
  }
  if (asset !== 'XLM' && asset !== 'USDC') {
    console.error(chalk.red('Error: --asset must be XLM or USDC.'));
    process.exit(1);
  }
  if (!Number.isInteger(splitBps) || splitBps < 0 || splitBps > 10000) {
    console.error(chalk.red('Error: --split must be an integer between 0 and 10000 basis points.'));
    process.exit(1);
  }

  try {
    new URL(originUrl);
  } catch {
    console.error(chalk.red('Error: --origin must be a valid absolute URL.'));
    process.exit(1);
  }

  const secretKey = options.secret || process.env.STELLAR_DEPLOYER_SECRET_KEY;
  if (!secretKey) {
    console.error(
      chalk.red(
        'Error: provide a secret key with --secret or set STELLAR_DEPLOYER_SECRET_KEY.'
      )
    );
    process.exit(1);
  }

  let priceStroops: bigint;
  try {
    priceStroops = parseStroops(price);
  } catch (err) {
    console.error(chalk.red(`Error: ${(err as Error).message}`));
    process.exit(1);
  }

  const keypair = Keypair.fromSecret(secretKey);
  const tokenAddress = asset === 'USDC' ? network.usdc : network.nativeSac;
  if (!tokenAddress) {
    console.error(
      chalk.red(`Error: no ${asset} asset contract configured for ${network.network}.`)
    );
    process.exit(1);
  }
  const urlHash = hashUrl(originUrl);

  console.log(chalk.yellow(`• Service ID:   ${serviceId}`));
  console.log(chalk.yellow(`• Origin URL:   ${originUrl}`));
  console.log(chalk.yellow(`• Price:        ${price} ${asset} (${priceStroops} stroops)`));
  console.log(chalk.yellow(`• Rev split:    ${(splitBps / 100).toFixed(2)}%`));
  console.log(chalk.yellow(`• Provider:     ${keypair.publicKey()}`));
  console.log(chalk.yellow(`• Contract:     ${network.contractId}`));
  console.log(chalk.yellow(`• Network:      ${network.network}\n`));

  const server = new rpc.Server(network.rpcUrl);
  try {
    const account = await server.getAccount(keypair.publicKey());
    const contract = new Contract(network.contractId);

    const tx = new TransactionBuilder(account, {
      fee: '100000',
      networkPassphrase: network.networkPassphrase,
    })
      .addOperation(
        contract.call(
          'register_service',
          nativeToScVal(keypair.publicKey(), { type: 'address' }),
          nativeToScVal(serviceId, { type: 'symbol' }),
          nativeToScVal(name, { type: 'string' }),
          nativeToScVal(urlHash, { type: 'bytes' }),
          nativeToScVal(priceStroops, { type: 'i128' }),
          nativeToScVal(tokenAddress, { type: 'address' }),
          nativeToScVal(splitBps, { type: 'u32' }),
          nativeToScVal(originUrl, { type: 'string' })
        )
      )
      .setTimeout(30)
      .build();

    const prepared = await server.prepareTransaction(tx);
    prepared.sign(keypair);
    const sendRes = await server.sendTransaction(prepared);
    if (sendRes.status === 'ERROR') {
      throw new Error(`transaction rejected by RPC (${sendRes.errorResult ?? 'unknown'})`);
    }

    console.log(chalk.green(`✓ Transaction broadcast: ${sendRes.hash}`));
    console.log(chalk.cyan(`🔗 ${network.explorerBase}/tx/${sendRes.hash}`));

    const ledger = await waitForTransaction(server, sendRes.hash);
    console.log(chalk.green(`✓ Confirmed on ledger ${ledger}`));
    console.log(chalk.green(`\n🎉 Endpoint registered. Proxy route: /p/${serviceId}\n`));
  } catch (err) {
    console.error(
      chalk.red(`✗ Registration failed: ${err instanceof Error ? err.message : err}`)
    );
    process.exitCode = 1;
  }
}
