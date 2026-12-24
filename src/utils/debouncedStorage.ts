/**
 * Debounced storage adapter (350ms) for high-frequency store changes.
 * Prevents synchronous JSON.stringify + localStorage.setItem from blocking pointer events.
 */
class DebouncedStorage {
  private timers: Map<string, number> = new Map();
  private pendingData: Map<string, string> = new Map();

  /**
   * Save item with 350ms trailing debounce
   */
  public setItem(key: string, value: string, delayMs = 350): void {
    this.pendingData.set(key, value);

    if (this.timers.has(key)) {
      window.clearTimeout(this.timers.get(key));
    }

    const timer = window.setTimeout(() => {
      this.flush(key);
    }, delayMs);

    this.timers.set(key, timer);
  }

  /**
   * Immediate write for critical events (app unload, test flush, etc.)
   */
  public flush(key?: string): void {
    if (typeof localStorage === 'undefined') return;

    if (key) {
      if (this.timers.has(key)) {
        window.clearTimeout(this.timers.get(key));
        this.timers.delete(key);
      }
      const data = this.pendingData.get(key);
      if (data !== undefined) {
        try {
          localStorage.setItem(key, data);
        } catch (e) {
          console.warn('[DebouncedStorage] Write error:', key, e);
        }
        this.pendingData.delete(key);
      }
    } else {
      // Flush all pending keys
      for (const timer of this.timers.values()) {
        window.clearTimeout(timer);
      }
      this.timers.clear();
      for (const [k, data] of this.pendingData.entries()) {
        try {
          localStorage.setItem(k, data);
        } catch {}
      }
      this.pendingData.clear();
    }
  }

  public getItem(key: string): string | null {
    // If pending memory cache contains updated value, return that first
    if (this.pendingData.has(key)) {
      return this.pendingData.get(key)!;
    }
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  }

  public removeItem(key: string): void {
    if (this.timers.has(key)) {
      window.clearTimeout(this.timers.get(key));
      this.timers.delete(key);
    }
    this.pendingData.delete(key);
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  }
}

export const debouncedStorage = new DebouncedStorage();

// Ensure pending state is flushed to disk when the page unloads
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeunload', () => {
    debouncedStorage.flush();
  });
}
