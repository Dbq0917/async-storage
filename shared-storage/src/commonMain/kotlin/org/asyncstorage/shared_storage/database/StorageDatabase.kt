package org.asyncstorage.shared_storage.database

import androidx.room.*
import kotlinx.coroutines.flow.Flow

private const val DATABASE_VERSION = 2

@Entity(tableName = "entries")
internal data class StorageEntry(
    @PrimaryKey val key: String,
    val value: String?,
    @ColumnInfo(defaultValue = "0") val sequence: Long = 0,
)

@Entity(tableName = "storage_statistics")
internal data class StorageStatistics(
    @PrimaryKey val id: Int = SINGLE_STATISTICS_ROW_ID,
    val entriesCount: Long = 0,
    val nextSequence: Long = 1,
)

internal const val SINGLE_STATISTICS_ROW_ID = 0

@Dao
internal interface StorageDao {

    @Query("SELECT * FROM entries WHERE `key` IN (:keys)")
    suspend fun getValues(keys: List<String>): List<StorageEntry>

    @Query("SELECT * FROM entries WHERE `key` IN (:keys)")
    fun getValuesFlow(keys: List<String>): Flow<List<StorageEntry>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun setValues(entries: List<StorageEntry>)

    @Transaction
    suspend fun setValuesAndGet(
        entries: List<StorageEntry>,
        maxEntries: Int?,
    ): List<StorageEntry> {
        if (entries.isEmpty()) return emptyList()

        val statistics = getStatistics() ?: StorageStatistics()
        val firstSequence = statistics.nextSequence
        val sequencedEntries =
            entries.mapIndexed { index, entry ->
                entry.copy(sequence = firstSequence + index)
            }
        val incomingKeys = entries.map { it.key }.toSet()
        val existingKeys = getExistingKeys(incomingKeys.toList()).toSet()

        setValues(sequencedEntries)

        var entriesCount =
            statistics.entriesCount + incomingKeys.size - existingKeys.size

        if (maxEntries != null) {
            val overLimit = entriesCount - maxEntries.toLong()
            if (overLimit > 0) {
                val oldestKeys =
                    getOldestKeys(minOf(overLimit, Int.MAX_VALUE.toLong()).toInt())
                if (oldestKeys.isNotEmpty()) {
                    entriesCount -= deleteValues(oldestKeys)
                }
            }
        }

        setStatistics(
            StorageStatistics(
                entriesCount = entriesCount.coerceAtLeast(0),
                nextSequence = firstSequence + entries.size,
            )
        )

        return getValues(entries.map { it.key })
    }

    @Transaction
    suspend fun removeValues(keys: List<String>): Int {
        if (keys.isEmpty()) return 0

        val removed = deleteValues(keys)
        if (removed > 0) {
            val statistics = getStatistics() ?: StorageStatistics()
            setStatistics(
                statistics.copy(
                    entriesCount = (statistics.entriesCount - removed).coerceAtLeast(0),
                )
            )
        }
        return removed
    }

    @Query("SELECT `key` FROM entries WHERE `key` IN (:keys)")
    suspend fun getExistingKeys(keys: List<String>): List<String>

    @Query("SELECT `key` FROM entries ORDER BY `sequence` ASC LIMIT :limit")
    suspend fun getOldestKeys(limit: Int): List<String>

    @Query("DELETE FROM entries WHERE `key` in (:keys)")
    suspend fun deleteValues(keys: List<String>): Int

    @Query("SELECT * FROM storage_statistics WHERE id = :rowId")
    suspend fun getStatistics(
        rowId: Int = SINGLE_STATISTICS_ROW_ID,
    ): StorageStatistics?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun setStatistics(statistics: StorageStatistics)

    @Query("SELECT `key` FROM entries") suspend fun getKeys(): List<String>

    @Query("SELECT `key` FROM entries") fun getKeysFlow(): Flow<List<String>>

    @Transaction
    suspend fun clear() {
        clearEntries()
        getStatistics()?.let { setStatistics(it.copy(entriesCount = 0)) }
    }

    @Query("DELETE FROM entries") suspend fun clearEntries()
}

@Database(
    entities = [StorageEntry::class, StorageStatistics::class],
    version = DATABASE_VERSION,
    exportSchema = true,
)
@ConstructedBy(StorageDatabaseConstructor::class)
abstract class StorageDatabase : RoomDatabase() {
    internal abstract fun storageDao(): StorageDao

    companion object
}

expect object StorageDatabaseConstructor : RoomDatabaseConstructor<StorageDatabase> {
    override fun initialize(): StorageDatabase
}
