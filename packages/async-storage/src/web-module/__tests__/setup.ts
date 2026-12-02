import "fake-indexeddb/auto";

function createMemoryLocalStorage(): Storage {
  const store: Record<string, string> = Object.create(null);
  Object.defineProperties(store, {
    length: {
      enumerable: false,
      get: () => Object.keys(store).length,
    },
    clear: {
      enumerable: false,
      value: () => {
        for (const key of Object.keys(store)) {
          delete store[key];
        }
      },
    },
    getItem: {
      enumerable: false,
      value: (key: string) => (Object.hasOwn(store, key) ? store[key] : null),
    },
    key: {
      enumerable: false,
      value: (index: number) => Object.keys(store)[index] ?? null,
    },
    removeItem: {
      enumerable: false,
      value: (key: string) => {
        delete store[key];
      },
    },
    setItem: {
      enumerable: false,
      value: (key: string, value: string) => {
        store[key] = String(value);
      },
    },
  });
  return store as Storage;
}

const memoryLocalStorage = createMemoryLocalStorage();

Object.defineProperty(globalThis, "window", {
  value: { localStorage: memoryLocalStorage },
  configurable: true,
});

Object.defineProperty(globalThis, "localStorage", {
  value: memoryLocalStorage,
  configurable: true,
});
