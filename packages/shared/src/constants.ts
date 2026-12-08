export interface StellarNetworkConfig {
  network: 'stellar-testnet' | 'stellar-mainnet';
  rpcUrl: string;
  horizonUrl: string;
  networkPassphrase: string;
  contractId: string;
  nativeSac: string;
  usdc: string;
  explorerBase: string;
}

export const STELLAR_TESTNET: StellarNetworkConfig = {
  network: 'stellar-testnet',
  rpcUrl: 'https://soroban-testnet.stellar.org',
  horizonUrl: 'https://horizon-testnet.stellar.org',
  networkPassphrase: 'Test SDF Network ; September 2015',
  contractId: 'CAQNUJ7CNCRDSVTE6QY2WRHP6W3ZVAYE4WRYVFTYE6BGXPPJ2WG4RRND',
  nativeSac: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
  usdc: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWUIE3USSTHZX5COQN4',
  explorerBase: 'https://stellar.expert/explorer/testnet',
};

/**
 * Backwards-compatible configuration object. `TESTNET.testnetUsdc` is kept as
 * an alias because older packages referenced it directly.
 */
export const STELLAR_CONFIG = {
  TESTNET: {
    ...STELLAR_TESTNET,
    testnetUsdc: STELLAR_TESTNET.usdc,
    deployerPublicKey: 'GCBZC5TOFMEZ6WXL5TDXAMKP7J5RIVHKYBMPHOYX6WR55UXBCLASC4DY',
  },
  HEADERS: {
    PAYMENT: 'x-stellar-payment',
    PAYMENT_RESPONSE: 'x-stellar-payment-response',
    CHALLENGE: 'x-stellar-challenge',
    NONCE: 'x-stellar-nonce',
    PAYMENT_ERROR: 'x-stellar-payment-error',
  },
  DEFAULT_PROTOCOL_FEE_BPS: 250, // 2.5%
} as const;

/**
 * Resolves the active network configuration from environment variables,
 * falling back to the public Stellar testnet deployment.
 *
 * Only testnet has a known contract deployment in this repository; mainnet
 * requires an explicit contract ID before it can be selected.
 */
export function resolveStellarNetworkConfig(
  env: NodeJS.ProcessEnv = process.env
): StellarNetworkConfig {
  const requested = (env.STELLAR_NETWORK || 'testnet').toLowerCase();
  if (requested === 'mainnet' || requested === 'public') {
    if (!env.STELLAR_MODULAR_CONTRACT_ID) {
      throw new Error(
        'STELLAR_MODULAR_CONTRACT_ID is required when STELLAR_NETWORK=mainnet'
      );
    }
    return {
      network: 'stellar-mainnet',
      rpcUrl: env.STELLAR_RPC_URL || 'https://soroban-rpc.mainnet.stellar.gateway.fm',
      horizonUrl: env.STELLAR_HORIZON_URL || 'https://horizon.stellar.org',
      networkPassphrase: env.STELLAR_NETWORK_PASSPHRASE || 'Public Global Stellar Network ; September 2015',
      contractId: env.STELLAR_MODULAR_CONTRACT_ID,
      nativeSac: env.STELLAR_NATIVE_SAC_ID || '',
      usdc: env.STELLAR_USDC_ID || '',
      explorerBase: 'https://stellar.expert/explorer/public',
    };
  }

  const testnet: StellarNetworkConfig = {
    ...STELLAR_TESTNET,
    rpcUrl: env.STELLAR_RPC_URL || STELLAR_TESTNET.rpcUrl,
    horizonUrl: env.STELLAR_HORIZON_URL || STELLAR_TESTNET.horizonUrl,
    networkPassphrase: env.STELLAR_NETWORK_PASSPHRASE || STELLAR_TESTNET.networkPassphrase,
    contractId: env.STELLAR_MODULAR_CONTRACT_ID || STELLAR_TESTNET.contractId,
    nativeSac: env.STELLAR_NATIVE_SAC_ID || STELLAR_TESTNET.nativeSac,
    usdc: env.STELLAR_TESTNET_USDC_ID || STELLAR_TESTNET.usdc,
  };
  return testnet;
}
