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

/**
 * jsdom bu tarayıcı API'lerini tanımlamaz; açılır liste (`cmdk`) ve Radix
 * bileşenleri ölçüm / işaretçi yakalama çağrılarında hata veriyordu. Testler
 * gerçek tarayıcı davranışını taklit eden bu boş uygulamalarla çalışır.
 */
if (typeof globalThis.ResizeObserver === "undefined") {
  class NoopResizeObserver implements ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(globalThis, "ResizeObserver", {
    configurable: true,
    writable: true,
    value: NoopResizeObserver,
  });
}

for (const method of ["hasPointerCapture", "setPointerCapture", "releasePointerCapture"] as const) {
  if (!(method in Element.prototype)) {
    Object.defineProperty(Element.prototype, method, {
      configurable: true,
      writable: true,
      value: method === "hasPointerCapture" ? () => false : () => {},
    });
  }
}

if (!("scrollIntoView" in Element.prototype)) {
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    writable: true,
    value: () => {},
  });
}
