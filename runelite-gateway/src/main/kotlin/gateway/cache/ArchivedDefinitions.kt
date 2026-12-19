package gateway.cache

import com.google.gson.JsonParser
import java.util.Base64

/**
 * tsps's archived definitions (/api/definition-archives) as patches to the cache JS5 serves the
 * official client. Seasonal events install old loc, NPC and item types under ids past the cache's
 * own (and a retired item in place), and the browser client gets them in GAMEMODE_DATA, which the
 * gateway drops; without them the official client draws nothing for those locs and NPCs. tsps
 * sends each one's bytes with its morph, animation and note ids already bound to the ids it
 * installed them under. Legacy loc, NPC and obj model ids are widened to the revision-242 int format before
 * they enter their config group: an id the group lacks is added, one it has is replaced.
 */
object ArchivedDefinitions {
    private const val CONFIG_ARCHIVE = 2
    private val GROUPS = mapOf("loc" to 6, "npc" to 9, "obj" to 10, "seq" to 12)

    class Result(val patches: List<FilePatch>, val skipped: List<String>)

    /** A /api/definition-archives body ("" when tsps serves none): `{ files: [{ kind, id, dataBase64 }] }`. */
    fun of(body: String): Result {
        if (body.isBlank()) return Result(emptyList(), emptyList())
        val files = JsonParser.parseString(body).asJsonObject.getAsJsonArray("files") ?: return Result(emptyList(), emptyList())
        val patches = LinkedHashMap<Pair<Int, Int>, FilePatch>()
        val skipped = ArrayList<String>()
        for (element in files) {
            val file = element.asJsonObject
            val kind = file.get("kind")?.asString
            val id = file.get("id")?.asInt ?: -1
            val group = GROUPS[kind]
            if (group == null || id < 0) {
                skipped += "archived definition $kind $id: not a loc, NPC, item or animation"
                continue
            }
            val source = Base64.getDecoder().decode(file.get("dataBase64").asString)
            val data = when (kind) {
                "npc" -> NpcTypes.forCurrentClient(source)
                "loc" -> LocTypes.forCurrentClient(source)
                "obj" -> ObjTypes.forCurrentClient(source)
                else -> source
            }
            patches[group to id] = FilePatch(CONFIG_ARCHIVE, group, id) { data }
        }
        return Result(patches.values.toList(), skipped)
    }
}
