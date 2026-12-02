"@react-native-async-storage/async-storage": patch
---

Migrate legacy localStorage data into the IndexedDB backend on web. The database is upgraded to version 2 with a metadata table holding the migration marker; existing keys are never overwritten and the migration runs once per database, shared across storage instances.
