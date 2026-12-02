import type { DBSchema, IDBPDatabase } from "idb";
import { openDB } from "idb";
import { AsyncStorageError } from "../AsyncStorageError";

const WebStorageTableName = "entries" as const;

export interface AsyncStorageWeb extends DBSchema {
  [WebStorageTableName]: {
    key: string;
    value: string | null;
  };
}

/**
 * Registry to keep one IndexedDB connection per database name.
 */
class IndexedDBConnectionRegistry {
  private registry: Map<string, Promise<IDBPDatabase<AsyncStorageWeb>>> =
    new Map();

  public TableName = WebStorageTableName;

  public remove(dbName: string): void {
    this.registry.delete(dbName);
  }

  public getOrCreate(dbName: string): Promise<IDBPDatabase<AsyncStorageWeb>> {
    if (this.registry.has(dbName)) {
      return this.registry.get(dbName)!;
    }
    const db = openDB<AsyncStorageWeb>(dbName, 1, {
      upgrade: (db) => {
        if (!db.objectStoreNames.contains(WebStorageTableName)) {
          db.createObjectStore(WebStorageTableName);
        }
      },
      blocked: (
        currentVersion: number,
        blockedVersion: number | null,
        _event: IDBVersionChangeEvent
      ) => {
        throw AsyncStorageError.jsError(
          `New version (${blockedVersion}) is blocked by current one (${currentVersion})`,
          AsyncStorageError.Type.WebStorageError
        );
      },
      blocking: (
        _currentVersion: number,
        _blockedVersion: number | null,
        event: IDBVersionChangeEvent
      ) => {
        (event.target as IDBDatabase | null)?.close();
        this.registry.delete(dbName);
      },
      terminated: () => {
        this.registry.delete(dbName);
      },
    });

    this.registry.set(dbName, db);

    // in case of error while opening, clear the entry so the open can be retried
    db.catch(() => {
      this.registry.delete(dbName);
    });

    return db;
  }
}

export default new IndexedDBConnectionRegistry();
