package gateway.cache

import gateway.headless.TestCache
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotSame
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.util.Base64

/** tsps's archived definitions (/api/definition-archives) come out of JS5 in their config groups. */
class ArchivedDefinitionsTest {
    private val cache = TestCache.cache
    private val plain = ClientCache(cache)
    private val nextLoc = cache.table(CONFIG_ARCHIVE).groups.getValue(LOC_GROUP).files.last() + 1
    private val nextNpc = cache.table(CONFIG_ARCHIVE).groups.getValue(NPC_GROUP).files.last() + 1

    @Test
    fun `an appended loc and NPC are added to their groups, and the cache's own files stay`() {
        val served = ServedCache(cache, archives = { body("loc" to nextLoc to LOC, "npc" to nextNpc to NPC) }) { "" }.refresh()
        val locs = files(served, LOC_GROUP)
        assertArrayEquals(LOC, locs[nextLoc])
        assertArrayEquals(NPC, files(served, NPC_GROUP)[nextNpc])
        assertEquals(cache.files(CONFIG_ARCHIVE, LOC_GROUP).size + 1, locs.size)
        assertArrayEquals(cache.files(CONFIG_ARCHIVE, LOC_GROUP)[0], locs[0])
    }

    @Test
    fun `a file the cache has is replaced`() {
        val served = ServedCache(cache, archives = { body("obj" to 1 to OBJ) }) { "" }.refresh()
        val objs = files(served, OBJ_GROUP)
        assertArrayEquals(OBJ, objs[1])
        assertEquals(cache.files(CONFIG_ARCHIVE, OBJ_GROUP).size, objs.size)
    }

    @Test
    fun `none, tsps without the resource or unreachable serves the plain cache`() {
        for (archived in listOf("", """{"files":[]}""")) {
            assertArrayEquals(plain.masterIndex(), ServedCache(cache, archives = { archived }) { "" }.refresh().masterIndex(), "for $archived")
        }
        assertArrayEquals(plain.masterIndex(), ServedCache(cache, archives = { null }) { "" }.refresh().masterIndex())
    }

    @Test
    fun `an event that installs or removes its definitions rebuilds the cache, and the same body keeps it`() {
        var archived = ""
        val served = ServedCache(cache, archives = { archived }) { "" }
        val before = served.refresh()
        archived = body("loc" to nextLoc to LOC)
        val during = served.refresh()
        assertNotSame(before, during)
        assertSame(during, served.refresh())
        assertTrue(nextLoc in files(during, LOC_GROUP))
        archived = """{"files":[]}"""
        assertArrayEquals(plain.masterIndex(), served.refresh().masterIndex(), "the event's end serves the cache's own")
    }

    @Test
    fun `an unknown kind is left out and reported`() {
        val result = ArchivedDefinitions.of(body("varbit" to 5 to LOC, "loc" to nextLoc to LOC))
        assertEquals(listOf(LOC_GROUP), result.patches.map { it.group })
        assertEquals(listOf("archived definition varbit 5: not a loc, NPC, item or animation"), result.skipped)
    }

    @Test
    fun `legacy NPC body and head models use revision 242 int opcodes in actual served JS5`() {
        val old = byteArrayOf(1, 2, 0, 69, 0xff.toByte(), 0xfe.toByte(), 2, 65, 1, 60, 0, 60, 1, 0x31, 0xc5.toByte(), 0)
        val expected = byteArrayOf(61, 2, 0, 0, 0, 69, 0, 0, 0xff.toByte(), 0xfe.toByte(), 2, 65, 1, 60, 0, 62, 1, 0, 0, 0x31, 0xc5.toByte(), 0)
        val served = ServedCache(cache, archives = { body("npc" to nextNpc to old) }) { "" }.refresh()
        assertArrayEquals(expected, files(served, NPC_GROUP)[nextNpc])
        assertArrayEquals(expected, NpcTypes.forCurrentClient(expected), "current format is byte-stable")
    }

    @Test
    fun `malformed archived NPC model lists fail before publishing cache bytes`() {
        for (bytes in listOf(byteArrayOf(1, 2, 0, 1, 0), byteArrayOf(60, 1, 0), byteArrayOf(254.toByte(), 0))) {
            org.junit.jupiter.api.Assertions.assertThrows(RuntimeException::class.java) {
                ArchivedDefinitions.of(body("npc" to nextNpc to bytes))
            }
        }
    }

    @Test
    fun `Christmas Doris 69-byte crash definition is converted without changing model IDs`() {
        val old = Base64.getDecoder().decode("DAERAzMDNAM1AzYNAygeVGFsay10bwBfAABjKAIiJZ03qEARxgJEb3JpcwABCAGYNCEB0SKOAWE0IjQbAbU8AjHFM/oA")
        assertEquals(69, old.size)
        val converted = NpcTypes.forCurrentClient(old)
        assertEquals(89, converted.size, "eight body and two head models widen by two bytes")
        assertArrayEquals(Base64.getDecoder().decode("DAERAzMDNAM1AzYNAygeVGFsay10bwBfAABjKAIiJZ03qEARxgJEb3JpcwA9CAAAAZgAADQhAAAB0QAAIo4AAAFhAAA0IgAANBsAAAG1PgIAADHFAAAz+gA="), converted, "body and head model IDs and all other fields are preserved")
        assertArrayEquals(converted, NpcTypes.forCurrentClient(converted))
        val served = ServedCache(cache, archives = { body("npc" to nextNpc to old) }) { "" }.refresh()
        assertArrayEquals(converted, files(served, NPC_GROUP)[nextNpc])
    }

    @Test
    fun `a malformed NPC refresh keeps the last successfully served cache`() {
        var archived = body("npc" to nextNpc to NPC)
        val served = ServedCache(cache, archives = { archived }) { "" }
        val good = served.refresh()
        for (invalid in listOf(
            byteArrayOf(2, 'N'.code.toByte(), 0), // missing config terminator
            byteArrayOf(0, 42), // bytes after the terminator
            byteArrayOf(1, 2, 0, 1, 0), // truncated legacy body models
        )) {
            archived = body("npc" to nextNpc to invalid)
            assertSame(good, served.refresh(), "failed conversion cannot replace the served cache")
            assertArrayEquals(NPC, files(served.current, NPC_GROUP)[nextNpc])
        }
    }
    @Test
    fun `Christmas 38-byte bar crash definition is widened in actual served JS5`() {
        fun hex(value: String) = value.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
        val old = hex("130116122804159c1da316181e1a16141e961a121f120504e9cd569d6242622d024261720000")
        val expected = hex("130116122804159c1da316181e1a16141e961a121f1207040000e9cd0000569d000062420000622d024261720000")
        assertEquals(38, old.size)
        assertEquals(46, expected.size)
        val served = ServedCache(cache, archives = { body("loc" to nextLoc to old) }) { "" }.refresh()
        assertArrayEquals(expected, files(served, LOC_GROUP)[nextLoc])
        assertArrayEquals(expected, LocTypes.forCurrentClient(expected))
    }

    @Test
    fun `all captured Christmas loc definitions are converted through served JS5`() {
        val archived = requireNotNull(javaClass.getResource("/archived-christmas-locs.json")).readText()
        val entries = com.google.gson.JsonParser.parseString(archived).asJsonObject.getAsJsonArray("files")
        val served = ServedCache(cache, archives = { archived }) { "" }.refresh()
        val locs = files(served, LOC_GROUP)
        assertEquals(43, entries.size())
        for (entry in entries) {
            val value = entry.asJsonObject
            val original = Base64.getDecoder().decode(value.get("dataBase64").asString)
            val converted = locs.getValue(value.get("id").asInt)
            assertArrayEquals(LocTypes.forCurrentClient(original), converted)
            assertArrayEquals(converted, LocTypes.forCurrentClient(converted))
        }
    }

    @Test
    fun `malformed loc refresh keeps the last good served cache`() {
        var archived = body("loc" to nextLoc to byteArrayOf(5, 1, 0, 1, 0))
        val served = ServedCache(cache, archives = { archived }) { "" }
        val good = served.refresh()
        for (bad in listOf(byteArrayOf(5, 2, 0, 1, 0), byteArrayOf(0, 42), byteArrayOf(2, 65, 0))) {
            archived = body("loc" to nextLoc to bad)
            assertSame(good, served.refresh())
            assertArrayEquals(byteArrayOf(7, 1, 0, 0, 0, 1, 0), files(served.current, LOC_GROUP)[nextLoc])
        }
    }

    @Test
    fun `Christmas 2025 obj 35077 model opcode 1 is widened to 44 in actual served JS5`() {
        fun hex(value: String) = value.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
        val old = Base64.getDecoder().decode("AQJUSwAABAu4BQIAXgEVAA==") // christmas-2025-archive.json, revision 235
        val expected = hex("2c000002544b0000040bb80502005e011500")
        val served = ServedCache(cache, archives = { body("obj" to 35077 to old) }) { "" }.refresh()
        assertArrayEquals(expected, files(served, OBJ_GROUP)[35077])
        assertArrayEquals(expected, ObjTypes.forCurrentClient(expected), "current format is byte-stable")
    }

    @Test
    fun `every legacy obj model opcode takes its int form, offsets and names kept`() {
        fun hex(value: String) = value.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
        // name "\u0001\u0017" (opcode-looking bytes), 1, 23 + offset, 24, 25 + offset, 26, 78, 79, 90, 91, 92, 93, terminator.
        val old = hex("02011700" + "01fffe" + "17123407" + "185678" + "199abcf9" + "1adef0" + "4e0102" + "4f0304" +
            "5a0506" + "5b0708" + "5c090a" + "5d0b0c" + "00")
        val expected = hex("02011700" + "2c0000fffe" + "2d0000123407" + "2e00005678" + "3000009abcf9" + "310000def0" +
            "2f00000102" + "3200000304" + "3300000506" + "3500000708" + "340000090a" + "3600000b0c" + "00")
        assertArrayEquals(expected, ObjTypes.forCurrentClient(old))
        assertArrayEquals(expected, ObjTypes.forCurrentClient(expected))
    }

    @Test
    fun `a malformed obj refresh keeps the last good served cache`() {
        var archived = body("obj" to 1 to OBJ)
        val served = ServedCache(cache, archives = { archived }) { "" }
        val good = served.refresh()
        for (bad in listOf(byteArrayOf(1, 2), byteArrayOf(0, 42), byteArrayOf(2, 65, 0), byteArrayOf(254.toByte(), 0))) {
            archived = body("obj" to 1 to bad)
            assertSame(good, served.refresh())
            assertArrayEquals(OBJ, files(served.current, OBJ_GROUP)[1])
        }
    }

    private fun body(vararg files: Pair<Pair<String, Int>, ByteArray>): String =
        files.joinToString(",", """{"files":[""", "]}") { (key, data) ->
            """{"kind":"${key.first}","id":${key.second},"dataBase64":"${Base64.getEncoder().encodeToString(data)}"}"""
        }

    private fun files(client: ClientCache, group: Int): Map<Int, ByteArray> {
        val index = ReferenceTable.decode(Container.decompress(client.container(DiskStore.MASTER_ARCHIVE, CONFIG_ARCHIVE)!!))
        return GroupFiles.split(Container.decompress(client.container(CONFIG_ARCHIVE, group)!!), index.groups.getValue(group).files)
    }

    private companion object {
        const val CONFIG_ARCHIVE = 2
        const val LOC_GROUP = 6
        const val NPC_GROUP = 9
        const val OBJ_GROUP = 10

        // name "Test" (opcode 2), then the terminator.
        val LOC = byteArrayOf(2, 'T'.code.toByte(), 'e'.code.toByte(), 0, 0)
        val NPC = byteArrayOf(2, 'N'.code.toByte(), 0, 0)
        val OBJ = byteArrayOf(2, 'O'.code.toByte(), 0, 0)
    }
}
