import React, { useEffect, useState } from 'react';
import {
  CONTRACT_ID,
  EXPLORER_BASE,
  ChainService,
  ChainStats,
  fetchServices,
  fetchSystemStats,
} from '../lib/stellar-client';
import { Activity, Database, DollarSign, RefreshCw, ExternalLink } from 'lucide-react';

export const AnalyticsView: React.FC = () => {
  const [stats, setStats] = useState<ChainStats | null>(null);
  const [services, setServices] = useState<ChainService[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const [chainStats, chainServices] = await Promise.all([
      fetchSystemStats(),
      fetchServices(),
    ]);
    if (!chainStats) {
      setError('Unable to read telemetry from the Soroban RPC endpoint.');
    }
    setStats(chainStats);
    setServices(chainServices);
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const formatStroops = (value: bigint): string => (Number(value) / 10_000_000).toFixed(4);

  const cards = [
    {
      title: 'Registered Services',
      value: stats ? String(stats.totalServices) : '—',
      icon: Database,
      color: 'var(--cyan-primary)',
    },
    {
      title: 'Micropayments Settled',
      value: stats ? stats.totalCalls.toString() : '—',
      icon: Activity,
      color: 'var(--green-accent)',
    },
    {
      title: 'Gross Volume (XLM)',
      value: stats ? formatStroops(stats.totalVolumeStroops) : '—',
      icon: DollarSign,
      color: 'var(--purple-accent)',
    },
  ];

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '20px', marginBottom: '32px' }}>
        {cards.map((s, i) => {
          const Icon = s.icon;
          return (
            <div key={i} className="glass-panel" style={{ padding: '22px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{s.title}</span>
                <div style={{ padding: '6px', borderRadius: '8px', background: 'rgba(255,255,255,0.05)' }}>
                  <Icon size={18} color={s.color} />
                </div>
              </div>
              <div className="font-display" style={{ fontSize: '1.6rem', fontWeight: 700 }}>
                {loading ? '…' : s.value}
              </div>
            </div>
          );
        })}
      </div>

      <div className="glass-panel" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
          <div>
            <h3 className="font-display" style={{ fontSize: '1.1rem' }}>Registered Services</h3>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Read directly from contract {CONTRACT_ID.slice(0, 8)}… via Soroban RPC.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="btn btn-secondary btn-sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={12} />
              <span>Refresh</span>
            </button>
            <a
              href={`${EXPLORER_BASE}/contract/${CONTRACT_ID}`}
              target="_blank"
              rel="noreferrer"
              className="btn btn-secondary btn-sm"
            >
              <span>Stellar Expert</span>
              <ExternalLink size={12} />
            </a>
          </div>
        </div>

        {error && (
          <div style={{ padding: '12px', marginBottom: '16px', borderRadius: '8px', background: 'rgba(244, 63, 94, 0.12)', color: '#ffb4b4', fontSize: '0.85rem' }}>
            {error}
          </div>
        )}

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', color: 'var(--text-dim)', textAlign: 'left' }}>
                <th style={{ padding: '12px 16px' }}>Service</th>
                <th style={{ padding: '12px 16px' }}>Provider</th>
                <th style={{ padding: '12px 16px' }}>Price (XLM)</th>
                <th style={{ padding: '12px 16px' }}>Calls</th>
                <th style={{ padding: '12px 16px' }}>Volume (XLM)</th>
                <th style={{ padding: '12px 16px' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {services.length === 0 && !loading && (
                <tr>
                  <td colSpan={6} style={{ padding: '20px 16px', color: 'var(--text-muted)' }}>
                    No services are registered on this contract.
                  </td>
                </tr>
              )}
              {services.map((service) => (
                <tr key={service.serviceId} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                  <td style={{ padding: '14px 16px', fontWeight: 600 }}>
                    {service.name || service.serviceId}
                    <div className="font-mono" style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                      {service.serviceId}
                    </div>
                  </td>
                  <td className="font-mono" style={{ padding: '14px 16px', fontSize: '0.75rem' }}>
                    {service.provider.slice(0, 6)}…{service.provider.slice(-4)}
                  </td>
                  <td style={{ padding: '14px 16px', color: 'var(--green-accent)' }}>
                    {formatStroops(service.priceStroops)}
                  </td>
                  <td style={{ padding: '14px 16px' }}>{service.totalCalls.toString()}</td>
                  <td style={{ padding: '14px 16px' }}>{formatStroops(service.totalVolume)}</td>
                  <td style={{ padding: '14px 16px' }}>
                    <span className={`badge ${service.active ? 'badge-green' : 'badge-purple'}`}>
                      {service.active ? 'active' : 'inactive'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
