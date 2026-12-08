/**
 * Stellar Modular Developer — x402 v2 wire types
 *
 * These types describe the HTTP 402 challenge returned by the edge proxy and
 * the payment proof a client sends back in the `x-stellar-payment` header.
 */

export type StellarNetwork = 'stellar-testnet' | 'stellar-mainnet';

export type StellarAssetCode = 'XLM' | 'USDC';

export interface StellarX402TierOption {
  tierId: number;
  priceStroops: string;
  maxCalls: number;
  durationLedgers: number;
}

export interface StellarX402AcceptOption {
  scheme: 'exact' | 'streaming' | 'tier';
  network: StellarNetwork;
  contractId: string;
  serviceId: string;
  priceStroops: string;
  priceFormatted: string;
  assetCode: string;
  assetIssuer?: string;
  assetContractId: string;
  provider: string;
  resource: string;
  nonce: string;
  expiresAtLedger?: number;
  availableTiers?: StellarX402TierOption[];
}

export interface StellarX402Challenge {
  x402Version: 2;
  title: string;
  description: string;
  serviceId: string;
  accepts: StellarX402AcceptOption[];
}

export type StellarPaymentMode = 'direct_call' | 'tier_access' | 'quota_pass';

export interface StellarPaymentPayload {
  version: 2;
  network: StellarNetwork;
  contractId: string;
  serviceId: string;
  nonce: string;
  txHash?: string;
  signedEnvelopeXdr?: string;
  caller: string;
  mode: StellarPaymentMode;
  tierId?: number;
}

export interface StellarPaymentReceipt {
  status: 'settled' | 'verified' | 'cached';
  txHash: string;
  ledger: number;
  caller: string;
  provider: string;
  serviceId: string;
  nonce: string;
  amountStroops: string;
  assetContractId: string;
  settledAt: string;
}

/** Mirror of the on-chain `ServiceRecord` returned by `get_service`. */
export interface ServiceDefinition {
  serviceId: string;
  name: string;
  /** Origin URL stored in the on-chain `metadata_uri` field. */
  originUrl: string;
  priceStroops: bigint;
  tokenAddress: string;
  revSplitBps: number;
  metadataUri: string;
  active: boolean;
  provider: string;
  totalCalls: bigint;
  totalVolume: bigint;
  createdAt: number;
}

/** Mirror of the on-chain `CallReceipt` returned by `get_receipt`. */
export interface OnChainCallReceipt {
  caller: string;
  serviceId: string;
  amountPaid: bigint;
  token: string;
  timestamp: number;
}

/** Mirror of the on-chain `SubscriptionTier`. */
export interface SubscriptionTier {
  tierId: number;
  durationLedgers: number;
  priceStroops: bigint;
  maxCalls: number;
  active: boolean;
}

/** Mirror of the on-chain `SystemStats`. */
export interface SystemStats {
  totalServices: number;
  totalCalls: bigint;
  totalVolumeStroops: bigint;
}
