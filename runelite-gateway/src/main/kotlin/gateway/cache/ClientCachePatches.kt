package gateway.cache

import java.nio.ByteBuffer

/** Where the cache the official client gets differs from the one tsps runs on, and why. */
object ClientCachePatches {
    private const val GROUPING_WORLDS_ENUM = 850
    private const val NO_WORLD = -1
    private const val CLIENTSCRIPT_ARCHIVE = 12
    private const val SPELL_MEETS_QUEST_REQUIREMENT = 4128
    // Unused in revision 242, shared with PacketSender and the browser script patch.
    private const val VARP_BYPASS_SPELL_QUEST_REQUIREMENTS = 6244

    /**
     * Enum 850: the world the Grouping tab (interface 76) suggests for each activity. Script 435
     * shows it as "Suggested world" and, unless it is -1, adds a "Switch <world>" button that
     * hops there. A tsps server is one world, so no activity suggests one: the tab shows "---"
     * and no button. Script 435 still suggests world 383 for Castle Wars to a non-member
     * (varc 103, which script 828 sets at login), so that one stays on free worlds.
     */
    private val groupingWorlds =
        FilePatch.of(EnumTypes.CONFIG_ARCHIVE, EnumTypes.ENUM_GROUP, GROUPING_WORLDS_ENUM) { EnumTypes.withIntValues(it, NO_WORLD) }

    private val spellQuestBypass = FilePatch.of(CLIENTSCRIPT_ARCHIVE, SPELL_MEETS_QUEST_REQUIREMENT, 0) { script ->
        // CS2 function name (NUL in this cache), then iload 0; iconst 1189; oc_param.
        val input = ByteBuffer.wrap(script)
        if (input.get(0).toInt() != 0 || input.getShort(1).toInt() != 33 || input.getInt(3) != 0
            || input.getShort(7).toInt() != 0 || input.getInt(9) != 1189 || input.getShort(13).toInt() != 6515) {
            script
        } else {
            // get_varp; iconst 0; if_icmpeq +2; iconst 1; return.
            // Existing branches are relative, so none of their offsets change.
            val prefix = ByteBuffer.allocate(27)
                .putShort(1).putInt(VARP_BYPASS_SPELL_QUEST_REQUIREMENTS)
                .putShort(0).putInt(0)
                .putShort(8).putInt(2)
                .putShort(0).putInt(1)
                .putShort(21).put(0)
                .array()
            val switchLength = input.getShort(script.size - 2).toInt() and 0xffff
            val footer = script.size - 2 - switchLength - 16 // revision 242 has long counts
            val patched = script.copyOfRange(0, 1) + prefix + script.copyOfRange(1, script.size)
            ByteBuffer.wrap(patched).putInt(footer + prefix.size, input.getInt(footer) + 5)
            patched
        }
    }

    /** Tin to perfect gold (2924-2933), then lead and nickel ore, as `ORES` in Furnace.BlastFurnace.js. */
    private val BELT_ORES = (2924..2933) + listOf(14917, 14918)

    /**
     * The Blast Furnace belt ores ([BELT_ORES], all size 3) go out with height-sampling footprint 0
     * (NPC opcode 126, u16), so the official client takes their height from their centre tile only.
     * With the default footprint (0.4 * size * 128) its sampling reaches the bridge tile at
     * 1942,4967 beside the belt during the ore's first step, and the ore rises a storey until it
     * falls off the end (issue 7629). Live's ores don't rise, and nothing in live's packets, cache
     * or map explains why: spawn cycle, facing reset and world area all matched live and changed
     * nothing. This is a workaround until that is found. Appended before the definition's
     * terminating 0; the ores' definitions have no 126 of their own.
     */
    private val beltOreFootprints = BELT_ORES.map { id ->
        FilePatch.of(EnumTypes.CONFIG_ARCHIVE, NpcTypes.NPC_GROUP, id) { definition ->
            require(definition.last() == 0.toByte()) { "npc $id: definition doesn't end in opcode 0" }
            definition.copyOfRange(0, definition.size - 1) + byteArrayOf(FOOTPRINT_OPCODE.toByte(), 0, 0, 0)
        }
    }

    private const val FOOTPRINT_OPCODE = 126

    /**
     * Room for the varps that archived varbits are kept in ([ArchivedDefinitions]). The client sizes its
     * varps by the last varp file, and one that loaded the cache before an event was turned on would
     * throw on the event's varps. An empty definition past them all gives every client the room.
     */
    private val varpRoom =
        FilePatch(EnumTypes.CONFIG_ARCHIVE, VarTypes.VARP_GROUP, VarTypes.VARP_ROOM - 1) { it ?: byteArrayOf(0) }

    /** Every world's patches; a league world's content data comes on top ([ServedCache]). */
    val ALL: List<FilePatch> = listOf(groupingWorlds, spellQuestBypass, varpRoom) + beltOreFootprints
}
