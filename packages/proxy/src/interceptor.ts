import { FastifyReply } from 'fastify';
import {
  generateNonce,
  formatStroops,
  STELLAR_CONFIG,
  STELLAR_TESTNET,
  StellarX402Challenge,
  ServiceDefinition,
} from '@stellar-modular/shared';

/**
 * Builds an x402 v2 challenge for a service.
 *
 * Only the `exact` scheme is advertised by default. Tier passes exist on the
 * contract, but the contract does not expose tier enumeration, so advertising
 * a hard-coded tier here would be misleading.
 */
export function createX402Challenge(
  service: ServiceDefinition,
  resource: string,
  nonce?: string
): StellarX402Challenge {
  const finalNonce = nonce ?? generateNonce();
  const priceStroops = service.priceStroops.toString();
  const assetCode =
    service.tokenAddress.toUpperCase() === STELLAR_TESTNET.usdc.toUpperCase()
      ? 'USDC'
      : 'XLM';
  const formatted = `${formatStroops(priceStroops)} ${assetCode}`;

  return {
    x402Version: 2,
    title: `Payment Required — ${service.name}`,
    description: `Access to ${service.name} requires an on-chain Stellar micropayment of ${formatted}.`,
    serviceId: service.serviceId,
    accepts: [
      {
        scheme: 'exact',
        network: 'stellar-testnet',
        contractId: STELLAR_TESTNET.contractId,
        serviceId: service.serviceId,
        priceStroops,
        priceFormatted: formatted,
        assetCode,
        assetContractId: service.tokenAddress,
        provider: service.provider,
        resource,
        nonce: finalNonce,
      },
    ],
  };
}

export function send402PaymentRequired(
  reply: FastifyReply,
  challenge: StellarX402Challenge
): void {
  const accept = challenge.accepts[0];
  const nonce = accept?.nonce ?? '';
  reply
    .status(402)
    .header('Content-Type', 'application/json; charset=utf-8')
    .header('Cache-Control', 'no-store')
    .header(
      'WWW-Authenticate',
      `Stellar-x402 contract="${accept?.contractId ?? ''}", nonce="${nonce}"`
    )
    .header(STELLAR_CONFIG.HEADERS.NONCE, nonce)
    .header(
      STELLAR_CONFIG.HEADERS.CHALLENGE,
      Buffer.from(JSON.stringify(challenge)).toString('base64')
    )
    .send(challenge);
}
