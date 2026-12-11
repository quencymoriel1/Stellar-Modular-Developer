import React, { useState, useEffect } from 'react';
import { WalletState } from '../lib/stellar-client';
import { Wallet, Key, ShieldCheck, X } from 'lucide-react';

interface WalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  wallet: WalletState;
  onConnectDevAccount: () => void;
  onConnectCustomKey: (secret: string) => Promise<boolean>;
  onDisconnect: () => void;
}

export const WalletModal: React.FC<WalletModalProps> = ({
  isOpen,
  onClose,
  wallet,
  onConnectDevAccount,
  onConnectCustomKey,
  onDisconnect,
}) => {
  const [customKey, setCustomKey] = useState('');
  const [keyError, setKeyError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Wallet size={20} color="var(--cyan-primary)" />
            <h3 id="wallet-modal-title" className="font-display" style={{ fontSize: '1.2rem' }}>Connect Stellar Wallet</h3>
          </div>
          <button
            type="button"
            aria-label="Close wallet modal"
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
          >
            <X size={20} />
          </button>
        </div>

        {wallet.isConnected ? (
          <div>
            <div style={{ background: 'rgba(0, 240, 255, 0.08)', border: '1px solid var(--border-card)', borderRadius: '8px', padding: '16px', marginBottom: '20px' }}>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '4px' }}>CONNECTED ADDRESS:</div>
              <div className="font-mono" style={{ fontSize: '0.85rem', color: 'var(--cyan-primary)', wordBreak: 'break-all' }}>
                {wallet.address}
              </div>
              <div style={{ marginTop: '12px', fontSize: '0.9rem', display: 'flex', gap: '16px' }}>
                <span>XLM: <strong>{wallet.xlmBalance}</strong></span>
                <span>USDC: <strong>{wallet.usdcBalance}</strong></span>
              </div>
            </div>

            <button className="btn btn-secondary" style={{ width: '100%' }} onClick={() => { onDisconnect(); onClose(); }}>
              Disconnect Wallet
            </button>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: '14px' }}>
            {/* 1-Click Funded Dev Account */}
            <button
              type="button"
              onClick={() => { onConnectDevAccount(); onClose(); }}
              style={{
                padding: '16px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--cyan-primary)',
                background: 'rgba(0, 240, 255, 0.08)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                textAlign: 'left',
                color: 'inherit',
                width: '100%',
              }}
            >
              <ShieldCheck size={24} color="var(--cyan-primary)" />
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>Browser Testnet Session Key</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Generated locally and stored in this browser. Fund it with the testnet faucet before paying or deploying.
                </div>
              </div>
            </button>

            {/* Custom Secret Key */}
            <div style={{ marginTop: '8px' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '6px' }}>
                Or Enter Custom Stellar Secret Key (S...)
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="password"
                  className="input-field"
                  placeholder="SXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
                  value={customKey}
                  onChange={(e) => {
                    setCustomKey(e.target.value);
                    setKeyError(null);
                  }}
                />
                <button
                  type="button"
                  aria-label="Connect custom secret key"
                  className="btn btn-secondary"
                  onClick={async () => {
                    if (!customKey.trim()) return;
                    const ok = await onConnectCustomKey(customKey.trim());
                    if (ok) {
                      onClose();
                    } else {
                      setKeyError('That is not a valid Stellar secret key.');
                    }
                  }}
                >
                  <Key size={16} />
                </button>
              </div>
              {keyError && (
                <div style={{ marginTop: '8px', fontSize: '0.8rem', color: 'var(--rose-accent)' }}>
                  {keyError}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
