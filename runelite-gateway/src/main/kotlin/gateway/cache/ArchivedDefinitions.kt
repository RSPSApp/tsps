package gateway.cache

import com.google.gson.JsonParser
import java.util.Base64

/**
 * tsps's archived definitions (/api/definition-archives) as changes to the cache JS5 serves the
 * official client. Seasonal events install loc, NPC and item types under ids past the cache's own
 * (and a retired item in place), with the models, varbits, DB rows, enums and scripts that go with
 * them. The browser client gets them in GAMEMODE_DATA, which the gateway drops; without them the
 * official client draws nothing for those locs and NPCs. tsps sends each one's bytes with its morph,
 * animation and note ids already bound to the ids it installed them under. Legacy loc, NPC and obj
 * model ids are widened to the revision-242 int format before they enter their config group: an id
 * the group lacks is added, one it has is replaced.
 */
object ArchivedDefinitions {
    private const val CONFIG_ARCHIVE = 2
    private const val MODEL_ARCHIVE = 7
    private const val SCRIPT_ARCHIVE = 12
    private val GROUPS = mapOf(
        "loc" to 6, "enum" to EnumTypes.ENUM_GROUP, "npc" to 9, "obj" to 10, "seq" to 12,
        "varbit" to VarTypes.VARBIT_GROUP, "dbrow" to DbTypes.ROW_GROUP,
    )

    /**
     * [patches] and [models] change the served cache. [objs] and [varbits] are what the gateway's own
     * lookups need of them ([ObjTypes], [VarTypes]), since those read the cache tsps runs on.
     */
    class Result(
        val patches: List<FilePatch>,
        val models: List<NewGroup>,
        val objs: Map<Int, ObjTypes.ObjType>,
        val varbits: Map<Int, VarTypes.Varbit>,
        val skipped: List<String>,
    ) {
        companion object {
            val NONE = Result(emptyList(), emptyList(), emptyMap(), emptyMap(), emptyList())
        }
    }

    /** A /api/definition-archives body ("" when tsps serves none): `{ files: [{ kind, id, dataBase64 }] }`. */
    fun of(cache: Cache, body: String): Result {
        if (body.isBlank()) return Result.NONE
        val files = JsonParser.parseString(body).asJsonObject.getAsJsonArray("files") ?: return Result.NONE
        val patches = LinkedHashMap<Triple<Int, Int, Int>, FilePatch>()
        val models = LinkedHashMap<Int, NewGroup>()
        val objs = HashMap<Int, ObjTypes.ObjType>()
        val varbits = HashMap<Int, VarTypes.Varbit>()
        val rows = LinkedHashMap<Int, DbTypes.Row>()
        val skipped = ArrayList<String>()
        for (element in files) {
            val file = element.asJsonObject
            val kind = file.get("kind")?.asString
            val id = file.get("id")?.asInt ?: -1
            val data by lazy { Base64.getDecoder().decode(file.get("dataBase64").asString) }
            fun skip(reason: String) {
                skipped += "archived definition $kind $id: $reason"
            }
            fun patch(archive: Int, group: Int, fileId: Int, bytes: ByteArray) {
                patches[Triple(archive, group, fileId)] = FilePatch(archive, group, fileId) { bytes }
            }
            val group = GROUPS[kind]
            when {
                id < 0 -> skip("not a cache id")
                kind == "model" ->
                    if (id in cache.table(MODEL_ARCHIVE).groups) patch(MODEL_ARCHIVE, id, 0, data)
                    else models[id] = NewGroup(MODEL_ARCHIVE, id, "", data)
                kind == "script" ->
                    if (id in cache.table(SCRIPT_ARCHIVE).groups) patch(SCRIPT_ARCHIVE, id, 0, data)
                    else skip("the cache has no such script")
                group == null -> skip("not a kind the official client takes")
                kind == "varbit" -> {
                    val varbit = VarTypes.decode(data)
                    if (varbit.varp >= VarTypes.VARP_ROOM) {
                        skip("the client has no room for varp ${varbit.varp}")
                    } else {
                        varbits[id] = varbit
                        patch(CONFIG_ARCHIVE, group, id, data)
                    }
                }
                else -> {
                    val bytes = when (kind) {
                        "npc" -> NpcTypes.forCurrentClient(data)
                        "loc" -> LocTypes.forCurrentClient(data)
                        "obj" -> ObjTypes.forCurrentClient(data)
                        else -> data
                    }
                    if (kind == "obj") objs[id] = ObjTypes.decode(bytes)
                    if (kind == "dbrow") rows[id] = DbTypes.decodeRow(bytes)
                    patch(CONFIG_ARCHIVE, group, id, bytes)
                }
            }
        }
        for ((table, tableRows) in rows.entries.groupBy({ it.value.table }, { it.toPair() })) {
            val indexed = cache.table(DbIndex.ARCHIVE).groups[table] ?: continue
            for (patch in DbIndex.patches(table, indexed.files.toSet(), tableRows.toMap())) {
                patches[Triple(patch.archive, patch.group, patch.file)] = patch
            }
        }
        return Result(patches.values.toList(), models.values.toList(), objs, varbits, skipped)
    }
}
