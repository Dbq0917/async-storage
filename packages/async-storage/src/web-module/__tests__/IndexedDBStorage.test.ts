import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deleteDB } from "idb";
import { forceCloseDatabase } from "fake-indexeddb";
import registry from "../IndexedDBConnectionRegistry";
import IndexedDBStorage from "../IndexedDBStorage";

let databaseName = "test-storage-db";

function createStorage() {
  return new IndexedDBStorage(databaseName);
}

beforeEach(() => {
  databaseName = `test-storage-db-${crypto.randomUUID()}`;
});

afterEach(async () => {
  const connection = await registry.getOrCreate(databaseName).catch(() => null);
  connection?.close();
  registry.remove(databaseName);
  await deleteDB(databaseName);
});

describe("storage semantics", () => {
  it("rewrites a key after it was removed and never reads the old value back", async () => {
    const storage = createStorage();

    await storage.setValues([{ key: "token", value: "old-token" }]);
    await storage.removeValues(["token"]);

    expect(await storage.getValues(["token"])).toEqual([
      { key: "token", value: null },
    ]);
    expect(await storage.getKeys()).not.toContain("token");

    await storage.setValues([{ key: "token", value: "new-token" }]);

    expect(await storage.getValues(["token"])).toEqual([
      { key: "token", value: "new-token" },
    ]);
    expect(await storage.getKeys()).toEqual(["token"]);
  });

  it("treats null values as deletions instead of storing tombstones", async () => {
    const storage = createStorage();

    await storage.setValues([{ key: "token", value: "token-value" }]);
    await storage.setValues([{ key: "token", value: null }]);

    expect(await storage.getValues(["token"])).toEqual([
      { key: "token", value: null },
    ]);
    expect(await storage.getKeys()).toEqual([]);

    await storage.setValues([
      { key: "token", value: "token-value" },
      { key: "other", value: null },
    ]);
    expect((await storage.getKeys()).sort()).toEqual(["token"]);
  });
});

describe("transaction commit", () => {
  it("only resolves removeValues after the deletion is committed", async () => {
    const storage = createStorage();

    await storage.setValues([
      { key: "key-1", value: "value-1" },
      { key: "key-2", value: "value-2" },
    ]);
    await storage.removeValues(["key-1", "key-2"]);

    expect(await storage.getKeys()).toEqual([]);
    expect(await storage.getValues(["key-1", "key-2"])).toEqual([
      { key: "key-1", value: null },
      { key: "key-2", value: null },
    ]);
  });

  it("only resolves clearStorage after the clear is committed", async () => {
    const storage = createStorage();

    await storage.setValues([
      { key: "key-1", value: "value-1" },
      { key: "key-2", value: "value-2" },
    ]);
    await storage.clearStorage();

    expect(await storage.getKeys()).toEqual([]);
  });
});

describe("connection registry", () => {
  it("drops a connection from the registry when a version change closes it", async () => {
    const firstConnection = await registry.getOrCreate(databaseName);

    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(databaseName, 2);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(registry.TableName)) {
          request.result.createObjectStore(registry.TableName);
        }
      };
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
      request.onerror = () => reject(request.error);
    });

    expect(
      (firstConnection as unknown as { _closePending: boolean })._closePending
    ).toBe(true);

    const rejectedOpen = registry.getOrCreate(databaseName);
    await expect(rejectedOpen).rejects.toThrow();
    registry.remove(databaseName);
    await deleteDB(databaseName);

    const reopened = await registry.getOrCreate(databaseName);

    expect(reopened).not.toBe(firstConnection);

    reopened.close();
  });

  it("drops a connection from the registry when the browser terminates it", async () => {
    const connection = await registry.getOrCreate(databaseName);

    forceCloseDatabase(
      connection as unknown as Parameters<typeof forceCloseDatabase>[0]
    );

    const reopened = await registry.getOrCreate(databaseName);

    expect(reopened).not.toBe(connection);

    reopened.close();
  });
});
