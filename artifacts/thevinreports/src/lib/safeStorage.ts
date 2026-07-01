type StoreLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

// In-memory fallback used when the browser blocks localStorage
// (e.g. "Access is denied" when site data / third-party storage is disabled).
const memory = new Map<string, string>();
const memoryStore: StoreLike = {
  getItem: (k) => (memory.has(k) ? memory.get(k)! : null),
  setItem: (k, v) => { memory.set(k, v); },
  removeItem: (k) => { memory.delete(k); },
};

function localStorageAvailable(): boolean {
  try {
    const probe = "__ls_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

const backend: StoreLike = localStorageAvailable() ? window.localStorage : memoryStore;

// Drop-in, crash-proof replacement for localStorage. Every access is guarded so
// a blocked-storage browser can never break the app.
export const safeStorage = {
  getItem(key: string): string | null {
    try { return backend.getItem(key); } catch { return memoryStore.getItem(key); }
  },
  setItem(key: string, value: string): void {
    try { backend.setItem(key, value); } catch { memoryStore.setItem(key, value); }
  },
  removeItem(key: string): void {
    try { backend.removeItem(key); } catch { memoryStore.removeItem(key); }
  },
};
