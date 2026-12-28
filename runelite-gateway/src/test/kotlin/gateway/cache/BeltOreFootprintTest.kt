package gateway.cache

import gateway.headless.TestCache
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Issue 7629: the Blast Furnace belt ores are served with height-sampling footprint 0 (opcode 126). */
class BeltOreFootprintTest {
    @Test
    fun `belt ores end with footprint 0 before the terminator`() {
        val npcs = TestCache.cache.files(NpcTypes.CONFIG_ARCHIVE, NpcTypes.NPC_GROUP)
        val patches = ClientCachePatches.ALL.filter { it.archive == NpcTypes.CONFIG_ARCHIVE && it.group == NpcTypes.NPC_GROUP }
        assertEquals((2924..2933) + listOf(14917, 14918), patches.map { it.file })
        for (patch in patches) {
            val original = npcs.getValue(patch.file)
            val patched = patch.change(original)
            assertArrayEquals(original.copyOfRange(0, original.size - 1), patched.copyOfRange(0, original.size - 1))
            assertArrayEquals(byteArrayOf(126, 0, 0, 0), patched.copyOfRange(patched.size - 4, patched.size))
        }
    }
}
