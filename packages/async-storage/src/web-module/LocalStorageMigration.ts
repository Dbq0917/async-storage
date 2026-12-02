import type { IDBPDatabase } from "idb";
import { AsyncStorageError } from "../AsyncStorageError";
import type { AsyncStorageWeb } from "./IndexedDBConnectionRegistry";
import {
  MetaTableName,
  WebStorageTableName,
} from "./IndexedDBConnectionRegistry";

const MigrationMarkerKey = "localStorage-migration" as const;
const MigrationMarkerValue = "done" as const;
const MigrationBatchSize = 50 as const;

/**
 * Moves keys from the legacy localStorage backend (v2 and earlier) into an
 * IndexedDB database (v3).
 *
 * Migration state is shared per database name, so multiple storage instances
 * opened against the same database run a single migration.
 */
class LocalStorageMigration {
  private pending: Map<string, Promise<void>> = new Map();

  run(
    dbName: string,
    db: IDBPDatabase<AsyncStorageWeb>,
    entriesTable: typeof WebStorageTableName,
    metaTable: typeof MetaTableName
  ): Promise<void> {
    const existing = this.pending.get(dbName);
    if (existing) {
      return existing;
    }

    const migration = this.migrate(db, entriesTable, metaTable)
      .catch((e) => {
        // Keep the marker unwritten so the next access retries the migration.
        this.pending.delete(dbName);
        throw this.createError(e);
      })
      .then(() => {
        this.pending.delete(dbName);
      });

    this.pending.set(dbName, migration);
    return migration;
  }

  /**
   * Clears in-memory migration state. Intended for test isolation.
   */
  public reset = (): void => {
    this.pending.clear();
  };

  private async migrate(
    db: IDBPDatabase<AsyncStorageWeb>,
    entriesTable: typeof WebStorageTableName,
    metaTable: typeof MetaTableName
  ): Promise<void> {
    const marker = await db.get(metaTable, MigrationMarkerKey);
    if (marker === MigrationMarkerValue) {
      return;
    }

    let storage: Storage;
    try {
      storage = window.localStorage;
    } catch {
      // Legacy storage is unavailable (e.g. restricted browser mode), so
      // there is nothing to move. Mark as done to avoid retrying forever.
      await this.writeMarker(db, metaTable);
      return;
    }
    const keys = Object.keys(storage);

    for (let start = 0; start < keys.length; start += MigrationBatchSize) {
      const batch = keys.slice(start, start + MigrationBatchSize);
      const tx = db.transaction(entriesTable, "readwrite");
      const store = tx.objectStore(entriesTable);

      await Promise.all(
        batch.map(async (key) => {
          // Only fill in missing keys, never overwrite values already
          // written through the IndexedDB backend.
          const existing = await store.get(key);
          if (existing === undefined) {
            await store.put(storage.getItem(key), key);
          }
        })
      );

      await tx.done;
    }

    // The marker is the last write: once it lands, the migration is complete
    // and subsequent opens skip the whole process.
    await this.writeMarker(db, metaTable);
  }

  private async writeMarker(
    db: IDBPDatabase<AsyncStorageWeb>,
    metaTable: typeof MetaTableName
  ): Promise<void> {
    const markerTx = db.transaction(metaTable, "readwrite");
    await markerTx
      .objectStore(metaTable)
      .put(MigrationMarkerValue, MigrationMarkerKey);
    await markerTx.done;
  }

  private createError(e: any): AsyncStorageError {
    if (e instanceof AsyncStorageError) {
      return e;
    }
    return AsyncStorageError.jsError(
      e?.message ?? `localStorage migration error: ${e}`,
      AsyncStorageError.Type.WebStorageError
    );
  }
}

export default new LocalStorageMigration();
