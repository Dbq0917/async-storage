import type { DBSchema, IDBPDatabase } from "idb";
import { openDB } from "idb";
import { AsyncStorageError } from "../AsyncStorageError";

export const WebStorageTableName = "entries" as const;
export const MetaTableName = "meta" as const;

export const DatabaseVersion = 2 as const;

export interface AsyncStorageWeb extends DBSchema {
  [WebStorageTableName]: {
    key: string;
    value: string | null;
  };
  [MetaTableName]: {
    key: string;
    value: string;
  };
}

/**
 * Registry to keep one IndexedDB connection per database name.
 */
class IndexedDBConnectionRegistry {
  private registry: Map<string, Promise<IDBPDatabase<AsyncStorageWeb>>> =
    new Map();

  public TableName: typeof WebStorageTableName = WebStorageTableName;
  public MetaTable: typeof MetaTableName = MetaTableName;

  public getOrCreate(dbName: string): Promise<IDBPDatabase<AsyncStorageWeb>> {
    if (this.registry.has(dbName)) {
      return this.registry.get(dbName)!;
    }
    const db = openDB<AsyncStorageWeb>(dbName, DatabaseVersion, {
      upgrade: (db) => {
        if (!db.objectStoreNames.contains(WebStorageTableName)) {
          db.createObjectStore(WebStorageTableName);
        }
        if (!db.objectStoreNames.contains(MetaTableName)) {
          db.createObjectStore(MetaTableName);
        }
      },
      blocked: (
        currentVersion: number,
        blockedVersion: number | null,
        _: IDBVersionChangeEvent
      ) => {
        throw AsyncStorageError.jsError(
          `New version (${blockedVersion}) is blocked by current one (${currentVersion})`,
          AsyncStorageError.Type.WebStorageError
        );
      },
      blocking: (
        currentVersion: number,
        blockedVersion: number | null,
        _: IDBVersionChangeEvent
      ) => {
        throw AsyncStorageError.jsError(
          `Current db version (${currentVersion}) is blocking upgrade to next version (${blockedVersion})`,
          AsyncStorageError.Type.WebStorageError
        );
      },
    });

    this.registry.set(dbName, db);

    // in case of error while opening, clear the storage to retry
    db.catch((err) => {
      this.registry.delete(dbName);
      throw err;
    });

    return db;
  }

  /**
   * Closes held connections and clears the registry.
   * Intended for tests that need a clean state per database name.
   */
  public reset = async (): Promise<void> => {
    const connections = [...this.registry.values()];
    this.registry.clear();
    await Promise.all(
      connections.map(async (connection) => (await connection).close())
    );
  };
}

export default new IndexedDBConnectionRegistry();
