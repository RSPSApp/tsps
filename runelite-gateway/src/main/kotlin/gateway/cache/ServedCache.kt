package gateway.cache

import com.google.gson.JsonParser

/**
 * The cache JS5 serves the official client: tsps's, with every world's patches
 * ([ClientCachePatches]), tsps's own sprites ([additions], from [CustomSprites]) and the content
 * data tsps sends its world's league characters ([ContentPatches]), which [source] reads from
 * tsps's /api/league-content: the body, "" when tsps serves none (no LeagueMode), null when tsps
 * can't be reached. [archives] reads tsps's /api/definition-archives the same way: the archived
 * definitions its seasonal events install ([ArchivedDefinitions]). [refresh] reads both again and
 * rebuilds when either changed; a JS5 session opens with
 * the master index, so each client start refreshes, and a tsps restart into another league needs no
 * gateway restart. A client already running when an event installs its definitions gets them at its
 * next start. The two are read separately: a body the gateway can't read, or can't get (null), is
 * reported once and keeps what that resource last served, while the other's change is still served.
 * Refresh runs on the master index request, and a throw there would close every client that starts
 * loading.
 */
class ServedCache(
    private val cache: Cache,
    private val additions: List<NewGroup> = emptyList(),
    private val archives: () -> String? = { "" },
    private val source: () -> String?,
) {
    @Volatile
    var current: ClientCache = ClientCache(cache, additions = additions)
        private set

    /** The archived definitions [current] is served with. */
    @Volatile
    var definitions: ArchivedDefinitions.Result = ArchivedDefinitions.Result.NONE
        private set

    private val league = Resource("league content", ContentPatches.Result(emptyList(), emptyList()), source) { body ->
        val (league, content) = parse(body)
        val result = ContentPatches.of(cache, content)
        if (league == null) {
            println("JS5: tsps runs no league; the cache is served with every world's patches")
        } else {
            println(
                "JS5: league $league's content from tsps (${content.structs.size} structs, ${content.enums.size} enums, " +
                    "${content.dbRows.size} DB rows): ${result.patches.size} files patched",
            )
        }
        for (reason in content.skipped + result.skipped) println("JS5: left out $reason")
        result
    }

    private val archived = Resource("archived definitions", ArchivedDefinitions.Result.NONE, archives) { body ->
        val result = ArchivedDefinitions.of(cache, body)
        if (result.patches.isNotEmpty()) println("JS5: archived definitions from tsps: ${result.patches.size} files patched, ${result.models.size} models added")
        for (reason in result.skipped) println("JS5: left out $reason")
        result
    }

    @Synchronized
    fun refresh(): ClientCache {
        // Both are read on every refresh, so one that fails doesn't hold back the other's change.
        val leagueChanged = league.read()
        val archivedChanged = archived.read()
        if (!leagueChanged && !archivedChanged) return current
        try {
            val installed = archived.value
            current = ClientCache(cache, ClientCachePatches.ALL + league.value.patches + installed.patches, additions + installed.models)
            definitions = installed
        } catch (e: Exception) {
            println("JS5: tsps's league content and archived definitions can't be served together, so the cache is served as before: ${e.toString().take(MAX_ERROR)}")
        }
        return current
    }

    /** One tsps resource: the last body read (so a body is reported once) and what the last one that could be read holds. */
    private class Resource<T>(private val name: String, none: T, private val fetch: () -> String?, private val parse: (String) -> T) {
        private var body = ""
        var value: T = none
            private set

        /** Whether a new body was read into [value]; null (tsps unreachable) or an unreadable body keeps the last. */
        fun read(): Boolean {
            val next = fetch() ?: return false
            if (next == body) return false
            body = next
            return try {
                value = parse(next)
                true
            } catch (e: Exception) {
                println("JS5: tsps's $name can't be read, so what it last served stays: ${e.toString().take(MAX_ERROR)}")
                false
            }
        }
    }

    companion object {
        private const val MAX_ERROR = 300

        /** A /api/league-content body: the league (null on a plain world) and its datasets. */
        fun parse(body: String): Pair<Int?, ContentData> {
            if (body.isBlank()) return null to ContentData.NONE
            val json = JsonParser.parseString(body).asJsonObject
            val league = json.get("league")?.takeUnless { it.isJsonNull }?.asInt
            return league to (json.getAsJsonArray("datasets")?.let(ContentData::parse) ?: ContentData.NONE)
        }
    }
}
