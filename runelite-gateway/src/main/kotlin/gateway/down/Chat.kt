package gateway.down

import gateway.tsps.TspsPacket
import gateway.tsps.TspsReader
import gateway.tsps.TspsWriter

/** `CHAT_MESSAGE` (120): `text, u8 chat type, from, prefix, u16 player index`. */
class TspsChatMessage(
    val text: String,
    val type: Int,
    val from: String,
    val prefix: String,
    val playerIndex: Int,
    /** Public chat's colour and effect, when the speaker typed one. */
    val style: ChatStyle? = null,
) {
    /** Public chat types: 2, and autochat's 90 and 91. */
    val isPublic: Boolean get() = type == 2 || isAutotyper

    /** Autochat (the autotyper), which OSRS marks in the chat block. */
    val isAutotyper: Boolean get() = type == 90 || type == 91

    /**
     * Messages OSRS sends as MESSAGE_GAME: game (0), broadcast (14), filtered (105), trade and
     * challenge requests (101, 103), and the other system types, among them the clan channel
     * notices 43 and 46 (rsprox 763 has the intro notice as MESSAGE_GAME type 43). Private,
     * friends-chat and clan chat types have their own packets.
     */
    val isGameMessage: Boolean get() = !isPublic && type !in SOCIAL_TYPES

    /**
     * The speaker and text of the MESSAGE_GAME this goes out as. NPC_SAY's name lives in the text on
     * the real wire - "Name|Text" with no name field (live: 9 of 9 npc_say lines); passing the name
     * separately leaves the client to read the whole text as the speaker, and the line shows as
     * "<text>:" (no pipe to split). A `<lt>`, `<gt>` or `<at>` in a game message, as `::yell` sends, stays:
     * the client draws it as the character (RuneLite's Text.unescapeJagex reads all three).
     */
    val wireName: String? get() = if (isNpcSay) null else from.ifEmpty { null }
    val wireText: String get() = if (isNpcSay) "$from|$text" else text

    private val isNpcSay: Boolean get() = type == NPC_SAY && from.isNotEmpty()

    /**
     * The crown type of the first icon tsps puts in front of the name as `<img=N>` that has one, or 0
     * for no crown. The client draws the icon of the type itself. A custom rank's sprite has no type.
     */
    val modIcon: Int get() = ICON.findAll(from).firstNotNullOfOrNull { CROWN_TYPES[it.groupValues[1].toIntOrNull()] } ?: 0

    /**
     * The text with tsps's `<lt>`, `<gt>` and `<at>` turned back into what was typed. PLAYER_INFO chat
     * and the private, friends-chat and clan packets carry plain text, which the OSRS client
     * escapes itself as it decodes it.
     */
    val plainText: String get() = ESCAPE.replace(text) { ESCAPED.getValue(it.value) }

    companion object {
        private const val NO_PLAYER = 0xFFFF

        private val ICON = Regex("""<img=(\d+)>""")

        /** Mod icon to crown type: the client's player types, as `client/rs/chat/PlayerType.ts` lists them. */
        private val CROWN_TYPES =
            mapOf(
                0 to 1, // player moderator
                1 to 2, // Jagex moderator
                2 to 3, // Ironman
                3 to 4, // Ultimate Ironman
                10 to 5, // Hardcore Ironman
                22 to 6, // league
                41 to 7, // Group Ironman
                42 to 8, // Hardcore Group Ironman
                43 to 9, // Unranked Group Ironman
                44 to 10,
                45 to 11,
                46 to 12,
                47 to 13,
                48 to 14,
                49 to 15,
                52 to 16,
            )

        private val ESCAPED = mapOf("<lt>" to "<", "<gt>" to ">", "<at>" to "@")
        private val ESCAPE = Regex("<lt>|<gt>|<at>")

        /** tsps's NPC_SAY chat type (ClientProtocol.NPC_SAY = 116). */
        const val NPC_SAY = 116

        /** Private in/out, mod private, friends chat and clan chat. */
        private val SOCIAL_TYPES = setOf(3, 6, 7, 9, 41, 44)

        fun decode(packet: TspsPacket): TspsChatMessage {
            val reader = packet.reader()
            val text = reader.string()
            val type = reader.u8()
            val from = reader.string()
            val prefix = reader.string()
            val index = if (reader.remaining >= 2) reader.u16() else NO_PLAYER
            return TspsChatMessage(text, type, from, prefix, if (index == NO_PLAYER) -1 else index, ChatStyle.read(reader))
        }
    }
}

/**
 * A public message's colour (0-20) and effect (0-5), as typed with "red:wave:"; colours 13-20 are
 * patterns, followed by colour - 12 colour indices. tsps appends it to CHAT and CHAT_MESSAGE.
 */
class ChatStyle(val colour: Int, val effect: Int, val pattern: ByteArray?) {
    fun write(writer: TspsWriter): TspsWriter {
        writer.u8(colour).u8(effect)
        pattern?.forEach { writer.u8(it.toInt() and 0xFF) }
        return writer
    }

    companion object {
        private const val FIRST_PATTERN = 13
        private const val MAX_COLOUR = 20
        private const val MAX_EFFECT = 5

        fun read(reader: TspsReader): ChatStyle? {
            if (reader.remaining < 2) return null
            val colour = reader.u8()
            val effect = reader.u8()
            // As tsps's readChatStyle: anything else isn't a style.
            if (colour > MAX_COLOUR || effect > MAX_EFFECT) return null
            val length = if (colour >= FIRST_PATTERN) colour - FIRST_PATTERN + 1 else 0
            if (reader.remaining < length) return null
            return ChatStyle(colour, effect, if (length > 0) reader.bytes(length) else null)
        }
    }
}
