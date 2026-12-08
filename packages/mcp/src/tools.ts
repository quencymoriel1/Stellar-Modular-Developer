import { Keypair } from '@stellar/stellar-sdk';
import { request as undiciRequest } from 'undici';
import {
  SorobanHelper,
  encodePaymentPayload,
  resolveStellarNetworkConfig,
  settlePayPerCall,
  StellarPaymentPayload,
  StellarPaymentReceipt,
  StellarX402Challenge,
} from '@stellar-modular/shared';

const SAFE_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

export interface MonetizedService {
  id: string;
  name: string;
  provider: string;
  originUrl: string;
  priceStroops: string;
  priceFormatted: string;
  asset: string;
  active: boolean;
  totalCalls: string;
}

export interface PayAndCallResult {
  status: number;
  txHash?: string;
  ledger?: number;
  receipt?: StellarPaymentReceipt;
  data: string;
}

/**
 * Tools exposed to MCP clients. Reads come from the on-chain registry; writes
 * are limited to paying for a single endpoint call with the configured key.
 */
export class StellarAgentTools {
  private readonly helper: SorobanHelper;
  private readonly keypair: Keypair;
  private readonly network = resolveStellarNetworkConfig();

  constructor(secretKey?: string) {
    this.helper = new SorobanHelper(
      this.network.rpcUrl,
      this.network.networkPassphrase,
      this.network.contractId
    );
    const secret = secretKey || process.env.STELLAR_AGENT_SECRET_KEY;
    if (secret) {
      this.keypair = Keypair.fromSecret(secret);
    } else {
      console.warn('[MCP] STELLAR_AGENT_SECRET_KEY is not set. Using an ephemeral, unfunded keypair.');
      this.keypair = Keypair.random();
    }
  }

  async listServices(): Promise<{
    network: string;
    contractId: string;
    count: number;
    services: MonetizedService[];
  }> {
    const count = await this.helper.getServiceCount();
    const services: MonetizedService[] = [];

    for (let index = 0; index < Math.min(count, 100); index++) {
      const service = await this.helper.getServiceByIndex(index);
      if (!service) continue;
      services.push({
        id: service.serviceId,
        name: service.name,
        provider: service.provider,
        originUrl: service.originUrl,
        priceStroops: service.priceStroops.toString(),
        priceFormatted: `${(Number(service.priceStroops) / 10_000_000).toFixed(7)} XLM`,
        asset: service.tokenAddress,
        active: service.active,
        totalCalls: service.totalCalls.toString(),
      });
    }

    return {
      network: this.network.network,
      contractId: this.helper.getContractId(),
      count,
      services,
    };
  }

  async payAndCall(
    url: string,
    method: string = 'GET',
    body?: unknown
  ): Promise<PayAndCallResult> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('url must be an absolute http(s) URL');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('url must use http or https');
    }

    const upperMethod = method.toUpperCase();
    if (!SAFE_METHODS.has(upperMethod)) {
      throw new Error(`Unsupported HTTP method: ${method}`);
    }

    const requestBody =
      body !== undefined && upperMethod !== 'GET' ? JSON.stringify(body) : undefined;

    const probe = await undiciRequest(url, {
      method: upperMethod as 'GET',
      body: requestBody,
      headers: requestBody ? { 'content-type': 'application/json' } : undefined,
      headersTimeout: 15_000,
      bodyTimeout: 30_000,
    });

    if (probe.statusCode !== 402) {
      return { status: probe.statusCode, data: await probe.body.text() };
    }

    let challenge: StellarX402Challenge;
    try {
      challenge = (await probe.body.json()) as StellarX402Challenge;
    } catch {
      throw new Error('402 response was not a valid x402 challenge');
    }
    const accept = challenge.accepts?.[0];
    if (!accept) throw new Error('x402 challenge did not contain a payment option');

    const settlement = await settlePayPerCall({
      secretKey: this.keypair.secret(),
      serviceId: accept.serviceId,
      nonce: accept.nonce,
      contractId: accept.contractId,
      rpcUrl: this.network.rpcUrl,
      networkPassphrase: this.network.networkPassphrase,
    });

    const payload: StellarPaymentPayload = {
      version: 2,
      network: accept.network,
      contractId: accept.contractId,
      serviceId: accept.serviceId,
      nonce: accept.nonce,
      txHash: settlement.txHash,
      caller: this.keypair.publicKey(),
      mode: 'direct_call',
    };

    const paid = await undiciRequest(url, {
      method: upperMethod as 'GET',
      body: requestBody,
      headers: {
        ...(requestBody ? { 'content-type': 'application/json' } : {}),
        'x-stellar-payment': encodePaymentPayload(payload),
      },
      headersTimeout: 15_000,
      bodyTimeout: 30_000,
    });

    let receipt: StellarPaymentReceipt | undefined;
    const receiptHeader = paid.headers['x-stellar-payment-response'];
    if (typeof receiptHeader === 'string') {
      try {
        receipt = JSON.parse(
          Buffer.from(receiptHeader, 'base64').toString('utf-8')
        ) as StellarPaymentReceipt;
      } catch {
        receipt = undefined;
      }
    }

    return {
      status: paid.statusCode,
      txHash: settlement.txHash,
      ledger: settlement.ledger,
      receipt,
      data: await paid.body.text(),
    };
  }
}
