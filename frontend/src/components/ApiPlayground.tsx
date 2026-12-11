import React, { useState } from 'react';
import {
  WalletState,
  submitMicropayment,
  CONTRACT_ID,
  EXPLORER_BASE,
  PROXY_URL,
  DEV_SESSION_ACCOUNT,
} from '../lib/stellar-client';
import { Play, CheckCircle2, AlertCircle, ShieldCheck, Terminal, ExternalLink } from 'lucide-react';

interface ApiPlaygroundProps {
  wallet: WalletState;
  onRefreshBalance: () => void;
}

interface ChallengeAccept {
  scheme: string;
  network: 'stellar-testnet' | 'stellar-mainnet';
  contractId: string;
  serviceId: string;
  priceStroops: string;
  priceFormatted: string;
  assetCode: string;
  nonce: string;
  resource: string;
}

interface Challenge {
  x402Version: number;
  title: string;
  serviceId: string;
  accepts: ChallengeAccept[];
}

const ENDPOINTS = {
  weather_api: {
    name: 'Global Weather Forecast Oracle',
    price: '0.01 XLM',
    stroops: '100000',
    description: 'High-precision satellite meteorological intelligence and barometric trends.',
    mockResponse: {
      location: 'Stellar Station 01 — Earth Orbit',
      temperature_c: 21.4,
      humidity: '48%',
      pressure_hpa: 1013.25,
      source: 'DePIN Atmospheric Sensors v2',
      settled_on_chain: true,
    },
  },
  deepseek_ai: {
    name: 'DeepSeek LLM Inference Streamer',
    price: '0.025 XLM',
    stroops: '250000',
    description: 'Ultra-fast decentralized reasoning model inference on token streaming.',
    mockResponse: {
      prompt: 'Analyze Soroban atomic state isolation',
      completion:
        'Soroban smart contracts execute in isolated WebAssembly instances with deterministic resource meters (CPU/Memory). Replay attacks are mitigated at ledger sequence level.',
      tokens_generated: 48,
      cost_stroops: 250000,
    },
  },
  crypto_rates: {
    name: 'Realtime Multi-Chain DEX Ticker',
    price: '0.005 XLM',
    stroops: '50000',
    description: 'Decentralized exchange liquidity aggregate across Stellar SDEX & AMMs.',
    mockResponse: {
      pairs: [
        { pair: 'XLM/USDC', rate: '0.1248', change_24h: '+4.2%' },
        { pair: 'AQUA/XLM', rate: '0.0042', change_24h: '-1.1%' },
      ],
      timestamp: new Date().toISOString(),
    },
  },
} as const;

type EndpointId = keyof typeof ENDPOINTS;

export const ApiPlayground: React.FC<ApiPlaygroundProps> = ({ wallet, onRefreshBalance }) => {
  const [selectedEndpoint, setSelectedEndpoint] = useState<EndpointId>('weather_api');
  const [stage, setStage] = useState<'idle' | 'challenging' | 'challenged' | 'paying' | 'settled'>(
    'idle'
  );
  const [challengeData, setChallengeData] = useState<Challenge | null>(null);
  const [settlementResult, setSettlementResult] = useState<{
    txHash?: string;
    ledger?: number;
  } | null>(null);
  const [responseData, setResponseData] = useState<unknown>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentEp = ENDPOINTS[selectedEndpoint];
  const isLive = PROXY_URL.length > 0;
  const proxyUrl = isLive ? `${PROXY_URL}/p/${selectedEndpoint}` : '';

  const reset = () => {
    setStage('idle');
    setChallengeData(null);
    setSettlementResult(null);
    setResponseData(null);
    setErrorMsg(null);
  };

  const handleSendProbe = async () => {
    setErrorMsg(null);
    setSettlementResult(null);
    setResponseData(null);
    setStage('challenging');

    if (!isLive) {
      window.setTimeout(() => {
        setChallengeData(createSimulatedChallenge(selectedEndpoint));
        setStage('challenged');
      }, 450);
      return;
    }

    try {
      const res = await fetch(proxyUrl, { headers: { accept: 'application/json' } });
      if (res.status !== 402) {
        const text = await res.text();
        setErrorMsg(
          res.ok
            ? 'This endpoint returned a response without issuing a payment challenge.'
            : `Proxy returned HTTP ${res.status}: ${text.slice(0, 200)}`
        );
        setStage('idle');
        return;
      }
      const challenge = (await res.json()) as Challenge;
      setChallengeData(challenge);
      setStage('challenged');
    } catch (err) {
      setErrorMsg(
        `Could not reach the proxy at ${PROXY_URL}. ${err instanceof Error ? err.message : ''}`
      );
      setStage('idle');
    }
  };

  const handlePayAndSettle = async () => {
    const accept = challengeData?.accepts[0];
    if (!accept) return;
    setErrorMsg(null);
    setStage('paying');

    const payerSecret = wallet.secret || DEV_SESSION_ACCOUNT.secretKey;
    const caller =
      wallet.secret && wallet.address ? wallet.address : DEV_SESSION_ACCOUNT.publicKey;

    const payment = await submitMicropayment(accept.serviceId, accept.nonce, payerSecret);
    if (!payment.success || !payment.txHash) {
      setErrorMsg(payment.error || 'Payment transaction failed on Stellar testnet');
      setStage('challenged');
      return;
    }

    setSettlementResult(payment);

    if (isLive) {
      try {
        const payload = {
          version: 2,
          network: accept.network,
          contractId: accept.contractId,
          serviceId: accept.serviceId,
          nonce: accept.nonce,
          txHash: payment.txHash,
          caller,
          mode: 'direct_call' as const,
        };
        const res = await fetch(proxyUrl, {
          headers: {
            accept: 'application/json',
            'x-stellar-payment': window.btoa(JSON.stringify(payload)),
          },
        });
        const text = await res.text();
        try {
          setResponseData(JSON.parse(text));
        } catch {
          setResponseData(text);
        }
        if (!res.ok) {
          setErrorMsg(`Paid request was rejected with HTTP ${res.status}.`);
        }
      } catch (err) {
        setErrorMsg(
          `Payment settled, but the proxied request failed: ${
            err instanceof Error ? err.message : 'unknown error'
          }`
        );
      }
    } else {
      setResponseData(currentEp.mockResponse);
    }

    setStage('settled');
    onRefreshBalance();
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '24px' }}>
      <div className="glass-panel" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Terminal size={18} color="var(--cyan-primary)" />
            <h3 className="font-display" style={{ fontSize: '1.1rem' }}>Interactive x402 Gateway</h3>
          </div>
          <span className={`badge ${isLive ? 'badge-green' : 'badge-purple'}`}>
            {isLive ? 'Live proxy' : 'Simulation'}
          </span>
        </div>

        {!isLive && (
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '16px' }}>
            Set <code>VITE_PROXY_URL</code> to route this playground through a running edge proxy.
            Without it, challenges and responses below are simulated locally.
          </p>
        )}

        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>
            Select protected endpoint
          </label>
          <div style={{ display: 'grid', gap: '10px' }}>
            {(Object.keys(ENDPOINTS) as EndpointId[]).map((key) => {
              const ep = ENDPOINTS[key];
              const isSelected = selectedEndpoint === key;
              return (
                <div
                  key={key}
                  onClick={() => {
                    setSelectedEndpoint(key);
                    reset();
                  }}
                  style={{
                    padding: '14px',
                    borderRadius: 'var(--radius-md)',
                    border: `1px solid ${isSelected ? 'var(--cyan-primary)' : 'rgba(255, 255, 255, 0.08)'}`,
                    background: isSelected ? 'rgba(0, 240, 255, 0.08)' : 'rgba(255, 255, 255, 0.03)',
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <strong style={{ fontSize: '0.95rem' }}>{ep.name}</strong>
                    <span className="badge badge-cyan">{ep.price}</span>
                  </div>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{ep.description}</p>
                </div>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '12px', marginTop: '24px' }}>
          <button
            className="btn btn-primary"
            style={{ flex: 1 }}
            onClick={() => void handleSendProbe()}
            disabled={stage === 'challenging' || stage === 'paying'}
          >
            <Play size={16} />
            <span>{stage === 'challenging' ? 'Sending probe...' : 'Step 1: Send request probe'}</span>
          </button>
        </div>

        {stage !== 'idle' && (
          <div style={{ marginTop: '20px', padding: '14px', background: 'rgba(0,0,0,0.4)', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginBottom: '4px' }}>REQUEST:</div>
            <div className="font-mono" style={{ fontSize: '0.8rem', color: 'var(--cyan-primary)', wordBreak: 'break-all' }}>
              GET {isLive ? proxyUrl : `/p/${selectedEndpoint}`}
            </div>
          </div>
        )}
      </div>

      <div className="glass-panel" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
          <h3 className="font-display" style={{ fontSize: '1.1rem' }}>Protocol execution</h3>
          {stage === 'settled' && <span className="badge badge-green">200 OK — settled</span>}
          {stage === 'challenged' && <span className="badge badge-cyan">402 Payment Required</span>}
        </div>

        {errorMsg && (
          <div style={{ padding: '12px', background: 'rgba(244, 63, 94, 0.15)', border: '1px solid var(--rose-accent)', borderRadius: '8px', marginBottom: '16px', display: 'flex', gap: '8px', alignItems: 'center' }}>
            <AlertCircle size={18} color="var(--rose-accent)" />
            <span style={{ fontSize: '0.85rem', color: '#ffb4b4' }}>{errorMsg}</span>
          </div>
        )}

        {stage === 'idle' && (
          <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--text-dim)' }}>
            <Terminal size={40} style={{ margin: '0 auto 12px', opacity: 0.4 }} />
            <p>Send a request probe to start the HTTP 402 payment challenge loop.</p>
          </div>
        )}

        {stage === 'challenged' && challengeData && (
          <div>
            <div style={{
              background: 'rgba(245, 158, 11, 0.1)',
              border: '1px solid var(--amber-accent)',
              borderRadius: '8px',
              padding: '16px',
              marginBottom: '16px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', color: 'var(--amber-accent)', fontWeight: 600 }}>
                <AlertCircle size={18} />
                <span>HTTP 402 Payment Required</span>
              </div>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-main)', marginBottom: '12px' }}>
                Sign an on-chain micropayment of <strong>{challengeData.accepts[0]?.priceFormatted}</strong> on Stellar to unlock the response.
              </p>
              <div className="font-mono" style={{ fontSize: '0.75rem', background: '#05070d', padding: '10px', borderRadius: '6px', color: '#cbd5e1', wordBreak: 'break-all' }}>
                <div>Nonce: {challengeData.accepts[0]?.nonce.slice(0, 16)}…</div>
                <div>Contract: {challengeData.accepts[0]?.contractId.slice(0, 10)}…</div>
              </div>
            </div>

            <button className="btn btn-primary" style={{ width: '100%' }} onClick={() => void handlePayAndSettle()}>
              <ShieldCheck size={16} />
              <span>Step 2: Sign & settle ({currentEp.price})</span>
            </button>
          </div>
        )}

        {stage === 'paying' && (
          <div style={{ textAlign: 'center', padding: '50px 20px' }}>
            <div className="dot-live" style={{ width: '16px', height: '16px', margin: '0 auto 16px' }}></div>
            <h4 style={{ marginBottom: '8px' }}>Broadcasting to Stellar testnet…</h4>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Submitting <code>pay_per_call</code> to contract {CONTRACT_ID.slice(0, 8)}…
            </p>
          </div>
        )}

        {stage === 'settled' && settlementResult && (
          <div>
            <div style={{
              background: 'rgba(16, 185, 129, 0.1)',
              border: '1px solid var(--green-accent)',
              borderRadius: '8px',
              padding: '16px',
              marginBottom: '16px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', color: 'var(--green-accent)', fontWeight: 600 }}>
                <CheckCircle2 size={18} />
                <span>Payment confirmed in ledger #{settlementResult.ledger}</span>
              </div>
              {settlementResult.txHash && (
                <a
                  href={`${EXPLORER_BASE}/tx/${settlementResult.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ fontSize: '0.75rem', color: 'var(--cyan-primary)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '4px', wordBreak: 'break-all' }}
                >
                  {settlementResult.txHash.slice(0, 24)}… <ExternalLink size={12} />
                </a>
              )}
            </div>

            <div style={{ marginTop: '12px' }}>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginBottom: '6px' }}>
                {isLive ? 'PROXIED RESPONSE:' : 'SIMULATED RESPONSE:'}
              </div>
              <pre
                className="font-mono"
                style={{
                  background: '#04060a',
                  padding: '14px',
                  borderRadius: '8px',
                  fontSize: '0.8rem',
                  overflowX: 'auto',
                  border: '1px solid rgba(255,255,255,0.08)',
                  color: '#a7f3d0',
                }}
              >
                {JSON.stringify(responseData, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

function createSimulatedChallenge(endpointId: EndpointId): Challenge {
  const endpoint = ENDPOINTS[endpointId];
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

  return {
    x402Version: 2,
    title: `Payment Required — ${endpoint.name}`,
    serviceId: endpointId,
    accepts: [
      {
        scheme: 'exact',
        network: 'stellar-testnet',
        contractId: CONTRACT_ID,
        serviceId: endpointId,
        priceStroops: endpoint.stroops,
        priceFormatted: endpoint.price,
        assetCode: 'XLM',
        nonce,
        resource: `https://example.invalid/p/${endpointId}`,
      },
    ],
  };
}
