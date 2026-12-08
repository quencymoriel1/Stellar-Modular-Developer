import {
  Account,
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import { STELLAR_TESTNET, StellarNetworkConfig } from './constants';
import {
  OnChainCallReceipt,
  ServiceDefinition,
  SubscriptionTier,
  SystemStats,
} from './types';
import { hexToBytes } from './crypto';

/**
 * Read-only Soroban client for the Stellar Modular Developer contract.
 *
 * Writes (registering services, settling payments) require a funded keypair and
 * live in `@stellar-modular/shared/payment` so that read paths stay cheap and
 * side-effect free.
 */
export class SorobanHelper {
  private server: rpc.Server;
  private networkPassphrase: string;
  private contractId: string;
  private network: StellarNetworkConfig;

  constructor(
    rpcUrl: string = STELLAR_TESTNET.rpcUrl,
    networkPassphrase: string = STELLAR_TESTNET.networkPassphrase,
    contractId: string = STELLAR_TESTNET.contractId
  ) {
    this.server = new rpc.Server(rpcUrl);
    this.networkPassphrase = networkPassphrase;
    this.contractId = contractId;
    this.network = {
      ...STELLAR_TESTNET,
      rpcUrl,
      networkPassphrase,
      contractId,
    };
    Address.fromString(contractId); // fail fast on malformed contract IDs
  }

  getContractId(): string {
    return this.contractId;
  }

  getNetwork(): StellarNetworkConfig {
    return this.network;
  }

  getServer(): rpc.Server {
    return this.server;
  }

  /** Returns the transaction status plus the ledger it settled in. */
  async verifyTransaction(
    txHash: string
  ): Promise<{ success: boolean; ledger?: number; createdAt?: string }> {
    try {
      const tx = await this.server.getTransaction(txHash);
      if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
        return { success: false };
      }
      return {
        success: true,
        ledger: tx.ledger,
        createdAt: tx.createdAt
          ? new Date(Number(tx.createdAt) * 1000).toISOString()
          : new Date().toISOString(),
      };
    } catch {
      return { success: false };
    }
  }

  /**
   * Simulates a read-only contract call.
   *
   * Returns `null` when the call traps (for example an unknown service or
   * receipt). Transport and RPC errors are re-thrown so callers can tell the
   * difference between "not found" and "the chain is unreachable".
   */
  async simulateCall(method: string, ...args: unknown[]): Promise<unknown> {
    const contract = new Contract(this.contractId);
    const source = new Account(Keypair.random().publicKey(), '0');
    const scVals = args.map(toScVal);

    const transaction = new TransactionBuilder(source, {
      fee: '100',
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(contract.call(method, ...scVals))
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(transaction);

    if (rpc.Api.isSimulationError(sim)) {
      return null;
    }
    if (!rpc.Api.isSimulationSuccess(sim) || !sim.result?.retval) {
      return null;
    }
    return scValToNative(sim.result.retval);
  }

  async getService(serviceId: string): Promise<ServiceDefinition | null> {
    const res = (await this.simulateCall('get_service', serviceId)) as
      | Record<string, unknown>
      | null;
    if (!res) return null;

    return {
      serviceId,
      name: asString(res.name, serviceId),
      // `metadata_uri` carries the origin URL in the current contract version.
      originUrl: asString(res.metadata_uri, ''),
      priceStroops: asBigInt(res.price_stroops),
      tokenAddress: asString(res.token, this.network.nativeSac),
      revSplitBps: Number(res.rev_split_bps ?? 0),
      metadataUri: asString(res.metadata_uri, ''),
      active: Boolean(res.active),
      provider: asString(res.provider, ''),
      totalCalls: asBigInt(res.total_calls),
      totalVolume: asBigInt(res.total_volume),
      createdAt: Number(res.created_at ?? 0),
    };
  }

  async getServiceByIndex(index: number): Promise<ServiceDefinition | null> {
    const res = (await this.simulateCall('get_service_by_index', index)) as
      | Record<string, unknown>
      | null;
    if (!res) return null;
    const serviceId = asString(res.service_id, '');
    if (!serviceId) return null;
    return this.getService(serviceId);
  }

  async getServiceCount(): Promise<number> {
    const res = await this.simulateCall('get_service_count');
    return Number(res ?? 0);
  }

  async getStats(): Promise<SystemStats | null> {
    const res = (await this.simulateCall('get_stats')) as
      | Record<string, unknown>
      | null;
    if (!res) return null;
    return {
      totalServices: Number(res.total_services ?? 0),
      totalCalls: asBigInt(res.total_calls),
      totalVolumeStroops: asBigInt(res.total_volume_stroops),
    };
  }

  async getReceipt(
    serviceId: string,
    nonceHex: string
  ): Promise<OnChainCallReceipt | null> {
    const res = (await this.simulateCall(
      'get_receipt',
      serviceId,
      hexToBytes(nonceHex)
    )) as Record<string, unknown> | null;
    if (!res) return null;
    return {
      caller: asString(res.caller, ''),
      serviceId: asString(res.service_id, serviceId),
      amountPaid: asBigInt(res.amount_paid),
      token: asString(res.token, ''),
      timestamp: Number(res.timestamp ?? 0),
    };
  }

  async getTier(serviceId: string, tierId: number): Promise<SubscriptionTier | null> {
    const res = (await this.simulateCall('get_tier', serviceId, tierId)) as
      | Record<string, unknown>
      | null;
    if (!res) return null;
    return {
      tierId: Number(res.tier_id ?? tierId),
      durationLedgers: Number(res.duration_ledgers ?? 0),
      priceStroops: asBigInt(res.price_stroops),
      maxCalls: Number(res.max_calls ?? 0),
      active: Boolean(res.active),
    };
  }

  async checkAccess(caller: string, serviceId: string): Promise<boolean> {
    const res = await this.simulateCall('check_access', caller, serviceId);
    return Boolean(res);
  }
}

type ContractArg = ReturnType<typeof nativeToScVal>;

function toScVal(arg: unknown): ContractArg {
  // Allow callers to pass pre-built ScVal values (the SDK exposes ScVal as a
  // union type plus a base class, so this needs a narrowing cast).
  if (arg instanceof xdr.ScVal) return arg as ContractArg;
  if (typeof arg === 'bigint') {
    return nativeToScVal(arg, { type: 'i128' });
  }
  if (typeof arg === 'number') {
    if (!Number.isInteger(arg) || arg < 0) {
      throw new Error(`Invalid integer argument: ${arg}`);
    }
    return nativeToScVal(arg, { type: 'u32' });
  }
  if (arg instanceof Uint8Array) {
    return nativeToScVal(Buffer.from(arg), { type: 'bytes' });
  }
  if (typeof arg === 'string') {
    if (/^[GC][A-Z2-7]{55}$/.test(arg)) {
      return nativeToScVal(arg, { type: 'address' });
    }
    return nativeToScVal(arg, { type: 'symbol' });
  }
  throw new Error(`Unsupported contract argument type: ${typeof arg}`);
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function asBigInt(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' || typeof value === 'string') {
    try {
      return BigInt(value);
    } catch {
      return 0n;
    }
  }
  return 0n;
}
