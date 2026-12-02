import { beforeEach, describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { createAsyncStorage } from "../../createAsyncStorage";
import registry from "../IndexedDBConnectionRegistry";
import localStorageMigration from "../LocalStorageMigration";

const EntriesTable = "entries";
const MetaTable = "meta";
const MigrationMarkerKey = "localStorage-migration";

async function seedLegacyKeys(count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    window.localStorage.setItem(`legacy-key-${index}`, `legacy-value-${index}`);
  }
}

async function openRawDatabase(name: string) {
  return await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readMeta(name: string, key: string): Promise<unknown> {
  const db = await openRawDatabase(name);
  return await new Promise<unknown>((resolve, reject) => {
    const tx = db.transaction(MetaTable, "readonly");
    const request = tx.objectStore(MetaTable).get(key);
    request.onsuccess = () => {
      db.close();
      resolve(request.result);
    };
    request.onerror = () => {
      db.close();
      reject(request.error);
    };
  });
}

describe("localStorage migration", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    localStorageMigration.reset();
    await registry.reset();
    // Replace the IndexedDB factory so every test starts without databases.
    (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
  });

  it("first migration copies legacy keys without overwriting existing ones", async () => {
    await seedLegacyKeys(420);
    window.localStorage.setItem("theme", "dark");

    const dbName = `first-migration-${Math.random()}`;
    const storage = createAsyncStorage(dbName);

    // A key already present in IndexedDB must keep its current value.
    const otherStorage = createAsyncStorage(dbName);
    await otherStorage.setItem("theme", "light");

    expect(await storage.getItem("theme")).toBe("light");
    expect(await storage.getItem("legacy-key-0")).toBe("legacy-value-0");
    expect(await storage.getItem("legacy-key-419")).toBe("legacy-value-419");

    const keys = await storage.getAllKeys();
    expect(keys).toHaveLength(421);
    expect(keys).toContain("theme");
    expect(keys).toContain("legacy-key-210");

    const rawDb = await openRawDatabase(dbName);
    expect(rawDb.version).toBe(2);
    expect(rawDb.objectStoreNames.contains(MetaTable)).toBe(true);
    rawDb.close();

    const marker = await readMeta(dbName, MigrationMarkerKey);
    expect(marker).toBe("done");
  });

  it("upgrading a v1 database keeps its data and migrates legacy keys", async () => {
    const dbName = `upgrade-v1-${Math.random()}`;

    // Simulate a database created by v3.0.x: version 1, entries table only.
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(EntriesTable);
      };
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction(EntriesTable, "readwrite");
        tx.objectStore(EntriesTable).put("draft-content", "draft");
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    });

    await seedLegacyKeys(120);

    const storage = createAsyncStorage(dbName);

    // Existing v1 data survives the upgrade.
    expect(await storage.getItem("draft")).toBe("draft-content");
    // Legacy data is still moved into the upgraded database.
    expect(await storage.getItem("legacy-key-119")).toBe("legacy-value-119");
    expect(await storage.getAllKeys()).toHaveLength(121);

    const rawDb = await openRawDatabase(dbName);
    expect(rawDb.version).toBe(2);
    expect(rawDb.objectStoreNames.contains(EntriesTable)).toBe(true);
    expect(rawDb.objectStoreNames.contains(MetaTable)).toBe(true);
    rawDb.close();
  });

  it("runs only once per database when two instances open together", async () => {
    await seedLegacyKeys(300);

    const dbName = `shared-migration-${Math.random()}`;
    const first = createAsyncStorage(dbName);
    const second = createAsyncStorage(dbName);

    const [firstKeys, secondKeys] = await Promise.all([
      first.getAllKeys(),
      second.getAllKeys(),
    ]);

    expect(firstKeys).toHaveLength(300);
    expect(secondKeys).toHaveLength(300);
    expect(secondKeys.sort()).toEqual(firstKeys.sort());

    // A later instance skips migration entirely and reads the same data.
    const third = createAsyncStorage(dbName);
    expect(await third.getAllKeys()).toHaveLength(300);
    expect(await third.getItem("legacy-key-42")).toBe("legacy-value-42");
  });

  it("does not migrate again after the marker is written", async () => {
    await seedLegacyKeys(10);

    const dbName = `marker-${Math.random()}`;
    const first = createAsyncStorage(dbName);
    expect(await first.getAllKeys()).toHaveLength(10);

    // New legacy keys appearing after migration must not be picked up again.
    window.localStorage.setItem("added-after-migration", "value");

    const second = createAsyncStorage(dbName);
    expect(await second.getItem("added-after-migration")).toBeNull();
    expect(await second.getAllKeys()).toHaveLength(10);
  });
});
