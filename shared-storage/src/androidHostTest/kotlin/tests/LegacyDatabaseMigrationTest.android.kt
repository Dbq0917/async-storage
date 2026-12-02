package tests

import android.database.sqlite.SQLiteDatabase
import java.io.File
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlinx.coroutines.test.runTest
import org.asyncstorage.shared_storage.Entry
import org.asyncstorage.shared_storage.SharedStorage
import org.asyncstorage.shared_storage.SharedStorageImpl
import org.asyncstorage.shared_storage.database.DatabaseFiles
import org.asyncstorage.shared_storage.database.of
import org.robolectric.RuntimeEnvironment

class LegacyDatabaseMigrationTest : TestRunner() {

    @Test
    fun `evicts oldest entries after migrating version 1 database`() = runTest {
        val context = RuntimeEnvironment.getApplication()
        val dbName = "migration-${Random.nextInt(1_000_000)}"
        val dbFiles = DatabaseFiles.of(context, dbName)
        File(dbFiles.directoryAbsolutePath).mkdirs()

        SQLiteDatabase.openOrCreateDatabase(File(dbFiles.fileAbsolutePath), null).use { db ->
            db.execSQL(
                "CREATE TABLE IF NOT EXISTS `entries` " +
                    "(`key` TEXT NOT NULL, `value` TEXT, PRIMARY KEY(`key`))"
            )
            db.execSQL(
                "CREATE TABLE IF NOT EXISTS room_master_table " +
                    "(id INTEGER PRIMARY KEY,identity_hash TEXT)"
            )
            db.execSQL(
                "INSERT OR REPLACE INTO room_master_table (id,identity_hash) " +
                    "VALUES(42, '33b0559bdc8fe1befd1a1927fc3f3caa')"
            )
            listOf("old1", "old2", "old3", "old4").forEach { key ->
                db.execSQL("INSERT INTO `entries` (`key`, `value`) VALUES (?, ?)", arrayOf(key, key))
            }
            db.version = 1
        }

        val storage = SharedStorage(context, dbName, maxEntries = 3)
        try {
            assertEquals(setOf("old1", "old2", "old3", "old4"), storage.getKeys().toSet())

            storage.setValues(listOf(Entry("new", "new")))

            assertEquals(setOf("old3", "old4", "new"), storage.getKeys().toSet())
        } finally {
            (storage as SharedStorageImpl).database.close()
            File(dbFiles.directoryAbsolutePath).deleteRecursively()
        }
    }
}
