import "@testing-library/jest-dom/vitest";

/**
 * Node 22+ kendi deneysel `localStorage` / `sessionStorage` global'lerini
 * tanımladığı için jsdom'un deposu testlerde tanımsız kalabiliyor. Tarayıcı
 * davranışını taklit eden bellek içi bir depo ile tamamlıyoruz.
 */
class MemoryStorage implements Storage {
  private store = new Map<string, string>();

  get length() {
    return this.store.size;
  }

  clear() {
    this.store.clear();
  }

  getItem(key: string) {
    return this.store.has(key) ? (this.store.get(key) as string) : null;
  }

  key(index: number) {
    return Array.from(this.store.keys())[index] ?? null;
  }

  removeItem(key: string) {
    this.store.delete(key);
  }

  setItem(key: string, value: string) {
    this.store.set(String(key), String(value));
  }
}

for (const name of ["localStorage", "sessionStorage"] as const) {
  const scope = globalThis as unknown as Record<string, unknown>;
  if (!scope[name]) {
    Object.defineProperty(scope, name, {
      configurable: true,
      writable: true,
      value: new MemoryStorage(),
    });
  }
}

Object.defineProperty(window, "scrollTo", {
  writable: true,
  value: () => {},
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
