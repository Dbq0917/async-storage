package org.asyncstorage.shared_storage.database

import androidx.room.migration.Migration
import androidx.sqlite.SQLiteConnection

internal object StorageDatabaseMigration1To2 : Migration(1, 2) {
    override fun migrate(connection: SQLiteConnection) {
        connection.execute(
            "ALTER TABLE `entries` ADD COLUMN `sequence` INTEGER NOT NULL DEFAULT 0"
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS `storage_statistics` (
                `id` INTEGER NOT NULL,
                `entriesCount` INTEGER NOT NULL,
                `nextSequence` INTEGER NOT NULL,
                PRIMARY KEY(`id`)
            )
            """.trimIndent()
        )

        connection.execute("UPDATE `entries` SET `sequence` = `rowid`")
        connection.execute(
            """
            INSERT OR REPLACE INTO `storage_statistics`
                (`id`, `entriesCount`, `nextSequence`)
            SELECT
                $SINGLE_STATISTICS_ROW_ID,
                COUNT(*),
                COALESCE(MAX(`sequence`), 0) + 1
            FROM `entries`
            """.trimIndent()
        )
    }
}

private fun SQLiteConnection.execute(sql: String) {
    prepare(sql).use { statement -> statement.step() }
}
