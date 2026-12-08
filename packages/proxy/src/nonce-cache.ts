/**
 * Bounded, expiring in-memory replay cache.
 *
 * The contract is the source of truth for replay protection (settled nonces are
 * persisted on-chain). This cache is a fast local guard so repeated requests do
 * not hit the RPC twice. It is intentionally process-local: restarting the proxy
 * does not weaken security because every settlement is re-checked on-chain.
 */
export class NonceCache {
  private readonly entries = new Map<string, number>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(options: { ttlMs?: number; maxEntries?: number } = {}) {
    this.ttlMs = options.ttlMs ?? 24 * 60 * 60 * 1000;
    this.maxEntries = options.maxEntries ?? 100_000;
  }

  has(nonce: string): boolean {
    const expiresAt = this.entries.get(nonce);
    if (expiresAt === undefined) return false;
    if (expiresAt <= Date.now()) {
      this.entries.delete(nonce);
      return false;
    }
    return true;
  }

  add(nonce: string): void {
    this.prune();
    if (this.entries.size >= this.maxEntries) {
      // Map preserves insertion order, so the first key is the oldest entry.
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(nonce, Date.now() + this.ttlMs);
  }

  get size(): number {
    return this.entries.size;
  }

  private prune(): void {
    const now = Date.now();
    for (const [nonce, expiresAt] of this.entries) {
      if (expiresAt > now) break; // insertion order is also expiry order
      this.entries.delete(nonce);
    }
  }
}
