import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { WalletModal } from '../WalletModal';
import { FaucetModal } from '../FaucetModal';

describe('Modal accessibility', () => {
  it('WalletModal has dialog role, aria-modal, and closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <WalletModal
        isOpen={true}
        onClose={onClose}
        wallet={{ isConnected: false, address: null, secret: null, xlmBalance: '0', usdcBalance: '0', walletType: null }}
        onConnectDevAccount={vi.fn()}
        onConnectCustomKey={vi.fn(async () => true)}
        onDisconnect={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('FaucetModal has dialog role, aria-modal, and closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <FaucetModal
        isOpen={true}
        onClose={onClose}
        onFunded={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
