import {
  Account,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';

export interface WalletState {
  address: string | null;
  secret: string | null;
  xlmBalance: string;
  usdcBalance: string;
  isConnected: boolean;
  walletType: 'dev-key' | 'freighter' | 'albedo' | null;
}

export interface ChainStats {
  totalServices: number;
  totalCalls: bigint;
  totalVolumeStroops: bigint;
}

export interface ChainService {
  serviceId: string;
  name: string;
  provider: string;
  priceStroops: bigint;
  active: boolean;
  totalCalls: bigint;
  totalVolume: bigint;
}

const env = import.meta.env;

export const CONTRACT_ID =
  env.VITE_CONTRACT_ID || 'CAQNUJ7CNCRDSVTE6QY2WRHP6W3ZVAYE4WRYVFTYE6BGXPPJ2WG4RRND';
export const TESTNET_RPC = env.VITE_STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org';
export const TESTNET_HORIZON = env.VITE_HORIZON_URL || 'https://horizon-testnet.stellar.org';
export const NETWORK_PASSPHRASE =
  env.VITE_STELLAR_NETWORK === 'mainnet'
    ? 'Public Global Stellar Network ; September 2015'
    : 'Test SDF Network ; September 2015';
export const NATIVE_SAC = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
export const TESTNET_USDC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWUIE3USSTHZX5COQN4';
export const EXPLORER_BASE =
  env.VITE_EXPLORER_BASE ||
  (env.VITE_STELLAR_NETWORK === 'mainnet'
    ? 'https://stellar.expert/explorer/public'
    : 'https://stellar.expert/explorer/testnet');

/** Optional edge proxy URL. When unset, the playground runs in simulation mode. */
export const PROXY_URL = (env.VITE_PROXY_URL || '').replace(/\/$/, '');

const STORAGE_KEY = 'stellar_modular_dev_key';

/**
 * Returns a browser-scoped testnet session key. This key is generated locally,
 * persisted only in localStorage, and never leaves the browser except when
 * signing testnet transactions. It starts unfunded; use the faucet first.
 */
function getDevSessionAccount(): { publicKey: string; secretKey: string } {
  try {
    const existing = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (existing) {
      const kp = Keypair.fromSecret(existing);
      return { publicKey: kp.publicKey(), secretKey: kp.secret() };
    }
  } catch {
    // Corrupt or invalid stored key — fall through and generate a new one.
  }

  const kp = Keypair.random();
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, kp.secret());
    }
  } catch {
    // Storage can be unavailable (private mode); the in-memory key still works.
  }
  return { publicKey: kp.publicKey(), secretKey: kp.secret() };
}

export const DEV_SESSION_ACCOUNT = getDevSessionAccount();
/** @deprecated Use DEV_SESSION_ACCOUNT. Kept for backwards compatibility. */
export const DEMO_DEV_ACCOUNT = DEV_SESSION_ACCOUNT;

export async function fetchAccountBalances(
  address: string
): Promise<{ xlm: string; usdc: string }> {
  try {
    const res = await fetch(`${TESTNET_HORIZON}/accounts/${encodeURIComponent(address)}`);
    if (!res.ok) return { xlm: '0.00', usdc: '0.00' };
    const data = (await res.json()) as {
      balances?: {
        asset_type: string;
        balance: string;
        asset_code?: string;
      }[];
    };
    let xlm = '0.00';
    let usdc = '0.00';
    for (const balance of data.balances ?? []) {
      if (balance.asset_type === 'native') {
        xlm = Number(balance.balance).toFixed(2);
      } else if (balance.asset_code === 'USDC') {
        usdc = Number(balance.balance).toFixed(2);
      }
    }
    return { xlm, usdc };
  } catch {
    return { xlm: '0.00', usdc: '0.00' };
  }
}

export async function requestFriendbotFunding(address: string): Promise<boolean> {
  try {
    const res = await fetch(
      `https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`
    );
    return res.ok;
  } catch {
    return false;
  }
}

/** Converts a hex string to a Uint8Array without relying on a Node Buffer polyfill. */
export function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error('Expected a 64-character hex string');
  }
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** SHA-256 of a string, used for the on-chain origin URL commitment. */
export async function sha256Bytes(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value.trim()));
  return new Uint8Array(digest);
}

function toScVal(value: string | number | bigint | Uint8Array): xdr.ScVal {
  if (typeof value === 'bigint') return nativeToScVal(value, { type: 'i128' });
  if (typeof value === 'number') return nativeToScVal(value, { type: 'u32' });
  if (value instanceof Uint8Array) return nativeToScVal(value, { type: 'bytes' });
  if (/^[GC][A-Z2-7]{55}$/.test(value)) return nativeToScVal(value, { type: 'address' });
  return nativeToScVal(value, { type: 'symbol' });
}

/** Simulates a read-only contract call against the configured contract. */
export async function simulateRead(
  method: string,
  ...args: (string | number | bigint | Uint8Array)[]
): Promise<unknown> {
  const server = new rpc.Server(TESTNET_RPC);
  const source = new Account(Keypair.random().publicKey(), '0');
  const contract = new Contract(CONTRACT_ID);
  const transaction = new TransactionBuilder(source, {
    fee: '100',
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args.map(toScVal)))
    .setTimeout(30)
    .build();

  const simulation = await server.simulateTransaction(transaction);
  if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result?.retval) {
    return null;
  }
  return scValToNative(simulation.result.retval);
}

export async function fetchSystemStats(): Promise<ChainStats | null> {
  try {
    const stats = (await simulateRead('get_stats')) as
      | { total_services?: number; total_calls?: bigint; total_volume_stroops?: bigint }
      | null;
    if (!stats) return null;
    return {
      totalServices: Number(stats.total_services ?? 0),
      totalCalls: BigInt(stats.total_calls ?? 0),
      totalVolumeStroops: BigInt(stats.total_volume_stroops ?? 0),
    };
  } catch {
    return null;
  }
}

export async function fetchServices(limit = 20): Promise<ChainService[]> {
  try {
    const count = Number((await simulateRead('get_service_count')) ?? 0);
    const services: ChainService[] = [];
    for (let index = 0; index < Math.min(count, limit); index++) {
      const record = (await simulateRead('get_service_by_index', index)) as
        | Record<string, unknown>
        | null;
      if (!record) continue;
      services.push({
        serviceId: String(record.service_id ?? ''),
        name: String(record.name ?? ''),
        provider: String(record.provider ?? ''),
        priceStroops: BigInt((record.price_stroops as bigint) ?? 0n),
        active: Boolean(record.active),
        totalCalls: BigInt((record.total_calls as bigint) ?? 0n),
        totalVolume: BigInt((record.total_volume as bigint) ?? 0n),
      });
    }
    return services;
  } catch {
    return [];
  }
}

export async function submitMicropayment(
  serviceId: string,
  nonceHex: string,
  payerSecret: string
): Promise<{ success: boolean; txHash?: string; ledger?: number; error?: string }> {
  try {
    const keypair = Keypair.fromSecret(payerSecret);
    const server = new rpc.Server(TESTNET_RPC);
    const account = await server.getAccount(keypair.publicKey());
    const contract = new Contract(CONTRACT_ID);
    const nonceBytes = hexToBytes(nonceHex);

    const tx = new TransactionBuilder(account, {
      fee: '100000',
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(
        contract.call(
          'pay_per_call',
          nativeToScVal(keypair.publicKey(), { type: 'address' }),
          nativeToScVal(serviceId, { type: 'symbol' }),
          nativeToScVal(nonceBytes, { type: 'bytes' })
        )
      )
      .setTimeout(30)
      .build();

    const prepared = await server.prepareTransaction(tx);
    prepared.sign(keypair);
    const sendRes = await server.sendTransaction(prepared);

    if (sendRes.status === 'ERROR') {
      return { success: false, error: 'Transaction was rejected by the RPC' };
    }

    let getRes = await server.getTransaction(sendRes.hash);
    let attempts = 0;
    while (getRes.status === rpc.Api.GetTransactionStatus.NOT_FOUND && attempts < 30) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      getRes = await server.getTransaction(sendRes.hash);
      attempts++;
    }

    if (getRes.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return { success: true, txHash: sendRes.hash, ledger: getRes.ledger };
    }
    return { success: false, error: `Transaction finished with status ${getRes.status}` };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Payment execution failed',
    };
  }
}
