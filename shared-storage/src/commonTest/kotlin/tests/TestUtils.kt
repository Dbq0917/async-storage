package tests

import org.asyncstorage.shared_storage.SharedStorage

expect open class TestRunner()

expect class StorageUtils(maxEntries: Int? = null) {
    fun getStorage(maxEntries: Int? = null): SharedStorage

    fun cleanup()
}
