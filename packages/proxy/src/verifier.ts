import {
  SorobanHelper,
  StellarPaymentPayload,
  StellarPaymentReceipt,
  ServiceDefinition,
  decodePaymentPayload,
  isStellarAddress,
  isValidNonce,
} from '@stellar-modular/shared';
import { NonceCache } from './nonce-cache';

export interface VerificationResult {
  valid: boolean;
  receipt?: StellarPaymentReceipt;
  error?: string;
  /** True when the failure is an RPC/chain problem and the client should retry. */
  retryable?: boolean;
}

export interface PaymentVerifierOptions {
  nonceTtlMs?: number;
  maxNonces?: number;
}

/**
 * Verifies x402 payment proofs against the Soroban contract.
 *
 * For `direct_call` the contract receipt is treated as the source of truth: a
 * transaction hash alone is never sufficient. The receipt must exist for this
 * exact service and nonce, be paid by the claimed caller, and match the service
 * price and settlement token.
 */
export class PaymentVerifier {
  private readonly helper: SorobanHelper;
  private readonly nonces: NonceCache;

  constructor(helper: SorobanHelper, options: PaymentVerifierOptions = {}) {
    this.helper = helper;
    this.nonces = new NonceCache({
      ttlMs: options.nonceTtlMs,
      maxEntries: options.maxNonces,
    });
  }

  async verifyPayment(
    paymentHeaderRaw: string | undefined,
    service: ServiceDefinition
  ): Promise<VerificationResult> {
    if (!paymentHeaderRaw) {
      return { valid: false, error: 'Missing x-stellar-payment header' };
    }

    const payload = decodePaymentPayload(paymentHeaderRaw);
    if (!payload) {
      return { valid: false, error: 'Malformed x-stellar-payment header' };
    }

    const shapeError = validatePayloadShape(payload);
    if (shapeError) return { valid: false, error: shapeError };

    if (payload.contractId !== this.helper.getContractId()) {
      return { valid: false, error: 'Payment targets a different contract' };
    }
    if (payload.serviceId !== service.serviceId) {
      return { valid: false, error: 'Payment is for a different service' };
    }
    if (payload.network !== this.helper.getNetwork().network) {
      return { valid: false, error: 'Payment was made on a different network' };
    }
    if (this.nonces.has(payload.nonce)) {
      return { valid: false, error: 'Nonce already settled (replay rejected)' };
    }

    if (payload.mode === 'tier_access' || payload.mode === 'quota_pass') {
      return this.verifySubscription(payload, service);
    }
    return this.verifyDirectCall(payload, service);
  }

  private async verifySubscription(
    payload: StellarPaymentPayload,
    service: ServiceDefinition
  ): Promise<VerificationResult> {
    let hasAccess: boolean;
    try {
      hasAccess = await this.helper.checkAccess(payload.caller, service.serviceId);
    } catch {
      return {
        valid: false,
        retryable: true,
        error: 'Unable to read subscription status from Stellar',
      };
    }

    if (!hasAccess) {
      return { valid: false, error: 'Subscription pass is invalid or expired' };
    }

    this.nonces.add(payload.nonce);
    return {
      valid: true,
      receipt: {
        status: 'verified',
        txHash: payload.txHash ?? 'subscription',
        ledger: 0,
        caller: payload.caller,
        provider: service.provider,
        serviceId: service.serviceId,
        nonce: payload.nonce,
        amountStroops: '0',
        assetContractId: service.tokenAddress,
        settledAt: new Date().toISOString(),
      },
    };
  }

  private async verifyDirectCall(
    payload: StellarPaymentPayload,
    service: ServiceDefinition
  ): Promise<VerificationResult> {
    if (!payload.txHash) {
      return {
        valid: false,
        error: 'No settlement transaction or active subscription provided',
      };
    }

    let transaction: Awaited<ReturnType<SorobanHelper['verifyTransaction']>>;
    let receipt: Awaited<ReturnType<SorobanHelper['getReceipt']>>;
    try {
      transaction = await this.helper.verifyTransaction(payload.txHash);
      if (!transaction.success) {
        return {
          valid: false,
          error: 'Settlement transaction is not confirmed on Stellar',
        };
      }
      receipt = await this.helper.getReceipt(service.serviceId, payload.nonce);
    } catch {
      return {
        valid: false,
        retryable: true,
        error: 'Unable to verify payment against Stellar',
      };
    }

    if (!receipt) {
      return {
        valid: false,
        error: 'No on-chain receipt exists for this service and nonce',
      };
    }
    if (receipt.caller !== payload.caller) {
      return { valid: false, error: 'Receipt caller does not match payment proof' };
    }
    if (receipt.token !== service.tokenAddress) {
      return { valid: false, error: 'Receipt token does not match service pricing' };
    }
    if (receipt.amountPaid !== service.priceStroops) {
      return {
        valid: false,
        error: `Receipt amount ${receipt.amountPaid} does not match price ${service.priceStroops}`,
      };
    }

    this.nonces.add(payload.nonce);
    return {
      valid: true,
      receipt: {
        status: 'settled',
        txHash: payload.txHash,
        ledger: transaction.ledger ?? 0,
        caller: payload.caller,
        provider: service.provider,
        serviceId: service.serviceId,
        nonce: payload.nonce,
        amountStroops: receipt.amountPaid.toString(),
        assetContractId: receipt.token,
        settledAt: transaction.createdAt ?? new Date().toISOString(),
      },
    };
  }
}

function validatePayloadShape(payload: StellarPaymentPayload): string | null {
  if (payload.version !== 2) return 'Unsupported payment payload version';
  if (typeof payload.caller !== 'string' || !isStellarAddress(payload.caller)) {
    return 'Invalid caller address';
  }
  if (typeof payload.serviceId !== 'string' || payload.serviceId.length === 0) {
    return 'Missing service ID';
  }
  if (typeof payload.contractId !== 'string') return 'Missing contract ID';
  if (!isValidNonce(payload.nonce)) return 'Invalid cryptographic nonce';
  if (!['direct_call', 'tier_access', 'quota_pass'].includes(payload.mode)) {
    return 'Unknown payment mode';
  }
  if (payload.mode === 'direct_call' && !payload.txHash) {
    return 'Direct payment requires a transaction hash';
  }
  return null;
}
