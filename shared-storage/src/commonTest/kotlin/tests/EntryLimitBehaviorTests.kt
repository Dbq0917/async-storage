package tests

import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlinx.coroutines.test.runTest
import org.asyncstorage.shared_storage.Entry
import org.asyncstorage.shared_storage.SharedStorage

class EntryLimitBehaviorTest : TestRunner() {
    private lateinit var utils: StorageUtils
    private lateinit var storage: SharedStorage

    @BeforeTest
    fun prepare() {
        utils = StorageUtils(maxEntries = 3)
        storage = utils.getStorage()
    }

    @AfterTest
    fun cleanup() {
        utils.cleanup()
    }

    @Test
    fun `evicts oldest entries beyond configured limit`() = runTest {
        storage.setValues(
            listOf(
                Entry("key1", "1"),
                Entry("key2", "2"),
                Entry("key3", "3"),
            )
        )
        assertEquals(setOf("key1", "key2", "key3"), storage.getKeys().toSet())

        val written = listOf(Entry("key4", "4"), Entry("key5", "5"))
        storage.setValues(written)

        assertEquals(setOf("key3", "key4", "key5"), storage.getKeys().toSet())
        val stored = storage.getValues(written.map { it.key })
        assertNotNull(stored[0].value)
        assertNotNull(stored[1].value)
    }

    @Test
    fun `keeps newest entries when single write exceeds limit`() = runTest {
        val entries = (1..5).map { Entry("key$it", "$it") }
        storage.setValues(entries)

        assertEquals(setOf("key3", "key4", "key5"), storage.getKeys().toSet())
    }

    @Test
    fun `does not evict updated entries`() = runTest {
        storage.setValues(
            listOf(
                Entry("key1", "1"),
                Entry("key2", "2"),
                Entry("key3", "3"),
            )
        )
        storage.setValues(listOf(Entry("key1", "updated")))

        assertEquals(setOf("key1", "key2", "key3"), storage.getKeys().toSet())
        assertEquals("updated", storage.getValues(listOf("key1")).single().value)
    }

    @Test
    fun `removing entries frees capacity`() = runTest {
        storage.setValues(
            listOf(
                Entry("key1", "1"),
                Entry("key2", "2"),
                Entry("key3", "3"),
            )
        )
        storage.removeValues(listOf("key1"))
        storage.setValues(listOf(Entry("key4", "4")))

        assertEquals(setOf("key2", "key3", "key4"), storage.getKeys().toSet())
    }
}
