package gateway.it

import com.google.gson.JsonParser
import gateway.cache.LocTypes
import gateway.cache.NpcTypes
import gateway.cache.Container
import gateway.cache.DiskStore
import gateway.cache.GroupFiles
import gateway.cache.ReferenceTable
import gateway.headless.HeadlessClient
import gateway.headless.TestCache
import gateway.tsps.TspsContent
import net.rsprox.protocol.game.outgoing.model.info.npcinfo.NpcInfo
import net.rsprox.protocol.game.outgoing.model.info.npcinfo.NpcUpdateType
import net.rsprox.protocol.game.outgoing.model.map.RebuildLoginV2
import net.rsprox.protocol.game.outgoing.model.misc.client.ServerTickEnd
import net.rsprox.protocol.game.outgoing.model.zone.header.UpdateZonePartialEnclosedV2
import net.rsprox.protocol.game.outgoing.model.zone.payload.LocAddChangeV4
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import java.util.Base64

/**
 * A seasonal event's scenery through the gateway: the definitions tsps installs for it
 * (/api/definition-archives) come out of JS5 in the cache, so the official client draws the locs and
 * NPCs tsps sends for them. Needs tsps running with an event that installs definitions (Christmas
 * Dinner, `::forceevent christmas-2025 on`); the scene test also needs `DEV_USERNAME`.
 */
class ArchivedDefinitionsLiveTest {
    private val gateway = LiveGateway.gateway
    private val files = JsonParser.parseString(TspsContent(TestCache.config.definitionArchivesUrl)().orEmpty().ifBlank { "{}" })
        .asJsonObject.getAsJsonArray("files")?.map { it.asJsonObject }.orEmpty()

    @Test
    fun `js5 serves every archived definition with current client model encodings`() {
        assumeTrue(files.isNotEmpty(), "tsps has installed no archived definitions")
        val served = Served(LiveGateway.client())
        for (file in files) {
            val kind = file.get("kind").asString
            val id = file.get("id").asInt
            val bytes = served.files(GROUPS.getValue(kind))[id]
            val source = Base64.getDecoder().decode(file.get("dataBase64").asString)
            val expected = when (kind) {
                "npc" -> NpcTypes.forCurrentClient(source)
                "loc" -> LocTypes.forCurrentClient(source)
                else -> source
            }
            assertArrayEquals(expected, bytes, "$kind $id")
        }
    }

    @Test
    fun `every loc and NPC tsps sends at the Blue Moon Inn is in the cache js5 serves`() {
        assumeTrue(files.any { it.get("kind").asString == "loc" }, "tsps has installed no archived locs")
        val developer = LiveGateway.developerName
        assumeTrue(developer != null, "DEV_USERNAME isn't set; the test teleports")
        val served = Served(LiveGateway.client())
        val locs = served.files(GROUPS.getValue("loc")).keys
        val npcs = served.files(GROUPS.getValue("npc")).keys
        val archived = files.map { it.get("kind").asString to it.get("id").asInt }.toSet()
        val seen = HashSet<Pair<String, Int>>()
        LiveGateway.login(developer!!).use { game ->
            game.expect<RebuildLoginV2>()
            game.command("tele $INN_X $INN_Z 0")
            var ticks = 0
            while (ticks < TICKS) {
                when (val message = game.next() ?: error("stream ended")) {
                    is ServerTickEnd -> ticks++
                    is LocAddChangeV4 -> seen += "loc" to message.id
                    is UpdateZonePartialEnclosedV2 -> message.packets.filterIsInstance<LocAddChangeV4>().forEach { seen += "loc" to it.id }
                    is NpcInfo ->
                        message.updates.values.filterIsInstance<NpcUpdateType.LowResolutionToHighResolution>().forEach { seen += "npc" to it.id }
                }
            }
        }
        val event = seen.filter { it in archived }
        assertTrue(event.any { it.first == "loc" }, "the event's scenery is sent at the inn: $seen")
        for ((kind, id) in seen) assertTrue(id in (if (kind == "loc") locs else npcs), "$kind $id is in the served cache")
    }

    /** The config archive as JS5 serves it, master index first as the client asks (see LeagueContentTest). */
    private class Served(private val client: HeadlessClient) {
        private val index =
            client.js5(DiskStore.MASTER_ARCHIVE, DiskStore.MASTER_ARCHIVE).let {
                ReferenceTable.decode(Container.decompress(client.js5(DiskStore.MASTER_ARCHIVE, CONFIG_ARCHIVE)))
            }
        private val groups = HashMap<Int, Map<Int, ByteArray>>()

        fun files(group: Int): Map<Int, ByteArray> =
            groups.getOrPut(group) { GroupFiles.split(Container.decompress(client.js5(CONFIG_ARCHIVE, group)), index.groups.getValue(group).files) }
    }

    private companion object {
        const val CONFIG_ARCHIVE = 2
        val GROUPS = mapOf("loc" to 6, "npc" to 9, "obj" to 10, "seq" to 12)

        /** Inside the Blue Moon Inn, Varrock. */
        const val INN_X = 3224
        const val INN_Z = 3398
        const val TICKS = 8
    }
}
