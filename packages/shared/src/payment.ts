import {
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
} from '@stellar/stellar-sdk';
import { STELLAR_TESTNET } from './constants';
import { hexToBytes } from './crypto';
import { StellarPaymentPayload } from './types';

export interface SettlePayPerCallOptions {
  /** Secret key of the paying account. Must be funded on the selected network. */
  secretKey: string;
  serviceId: string;
  /** 64-character hex nonce taken from the 402 challenge. */
  nonce: string;
  contractId?: string;
  rpcUrl?: string;
  networkPassphrase?: string;
  /** How long to wait for ledger inclusion before giving up. Defaults to 30s. */
  timeoutMs?: number;
  pollIntervalMs?: number;
}

export interface SettlePayPerCallResult {
  txHash: string;
  ledger: number;
}

/**
 * Submits `pay_per_call` to the contract and waits for the transaction to be
 * included in a ledger.
 *
 * Throws when the transaction fails to submit, times out, or is included with a
 * failure status. Callers should surface that error rather than treating it as
 * a successful payment.
 */
export async function settlePayPerCall(
  options: SettlePayPerCallOptions
): Promise<SettlePayPerCallResult> {
  const {
    secretKey,
    serviceId,
    nonce,
    contractId = STELLAR_TESTNET.contractId,
    rpcUrl = STELLAR_TESTNET.rpcUrl,
    networkPassphrase = STELLAR_TESTNET.networkPassphrase,
    timeoutMs = 30_000,
    pollIntervalMs = 1_000,
  } = options;

  const keypair = Keypair.fromSecret(secretKey);
  const server = new rpc.Server(rpcUrl);
  const account = await server.getAccount(keypair.publicKey());
  const contract = new Contract(contractId);

  const transaction = new TransactionBuilder(account, {
    fee: '100000',
    networkPassphrase,
  })
    .addOperation(
      contract.call(
        'pay_per_call',
        nativeToScVal(keypair.publicKey(), { type: 'address' }),
        nativeToScVal(serviceId, { type: 'symbol' }),
        nativeToScVal(Buffer.from(hexToBytes(nonce)), { type: 'bytes' })
      )
    )
    .setTimeout(30)
    .build();

  const prepared = await server.prepareTransaction(transaction);
  prepared.sign(keypair);

  const send = await server.sendTransaction(prepared);
  if (send.status === 'ERROR') {
    throw new Error(
      `Transaction rejected by RPC (${send.errorResult ?? 'unknown error'})`
    );
  }

  const ledger = await waitForTransaction(server, send.hash, {
    timeoutMs,
    pollIntervalMs,
  });

  return { txHash: send.hash, ledger };
}

/**
 * Polls the RPC until a transaction is included, then returns its ledger.
 * Throws on timeout or on a non-SUCCESS inclusion status.
 */
export async function waitForTransaction(
  server: rpc.Server,
  txHash: string,
  options: { timeoutMs?: number; pollIntervalMs?: number } = {}
): Promise<number> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const pollIntervalMs = options.pollIntervalMs ?? 1_000;
  const deadline = Date.now() + timeoutMs;
  let result = await server.getTransaction(txHash);

  while (result.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
    if (Date.now() > deadline) {
      throw new Error(
        `Timed out waiting for transaction ${txHash} to be included in a ledger`
      );
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    result = await server.getTransaction(txHash);
  }

  if (result.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error(`Transaction ${txHash} failed with status ${result.status}`);
  }

  return result.ledger;
}

/** Base64-encodes a payment payload for the `x-stellar-payment` header. */
export function encodePaymentPayload(payload: StellarPaymentPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64');
}

/** Decodes an `x-stellar-payment` header, accepting raw JSON for debugging. */
export function decodePaymentPayload(raw: string): StellarPaymentPayload | null {
  try {
    const json = raw.trim().startsWith('{')
      ? raw
      : Buffer.from(raw, 'base64').toString('utf-8');
    return JSON.parse(json) as StellarPaymentPayload;
  } catch {
    return null;
  }
}

/** Base64-encodes a receipt for the `x-stellar-payment-response` header. */
export function encodePaymentReceipt(receipt: unknown): string {
  return Buffer.from(JSON.stringify(receipt), 'utf-8').toString('base64');
}
