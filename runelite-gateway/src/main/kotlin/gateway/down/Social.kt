package gateway.down

import gateway.tsps.TspsPacket
import gateway.tsps.TspsServerPacket
import net.rsprot.protocol.game.outgoing.clan.MessageClanChannel
import net.rsprot.protocol.game.outgoing.friendchat.MessageFriendChannel
import net.rsprot.protocol.game.outgoing.friendchat.FriendChatChannelFullJoinUpdate.FriendChatEntry
import net.rsprot.protocol.game.outgoing.friendchat.UpdateFriendChatChannelFullV2
import net.rsprot.protocol.game.outgoing.misc.player.ChatFilterSettings
import net.rsprot.protocol.game.outgoing.misc.player.ChatFilterSettingsPrivateChat
import net.rsprot.protocol.game.outgoing.social.FriendListLoaded
import net.rsprot.protocol.game.outgoing.social.MessagePrivate
import net.rsprot.protocol.game.outgoing.social.MessagePrivateEcho
import net.rsprot.protocol.game.outgoing.social.UpdateFriendList
import net.rsprot.protocol.game.outgoing.social.UpdateIgnoreList
import net.rsprot.protocol.message.OutgoingGameMessage
import java.util.concurrent.atomic.AtomicInteger
import kotlin.random.Random

/**
 * Friends, ignores and the friends chat. tsps sends all three as one full snapshot on every
 * change; OSRS has a packet for each, and the friends chat only needs sending when it changed.
 *
 * An entry's first byte (rsprot's `added`) is the rename flag: with it set, the client finds the
 * entry under its previous name and renames it, instead of adding a second one beside it. tsps
 * sends a previous name only while a renamed player's old display name is still held for them, so
 * the flag is set exactly when there is one.
 */
class Social(private val send: (OutgoingGameMessage) -> Unit) {
    private var loaded = false
    private var channel: Any? = null

    fun handle(packet: TspsPacket): Boolean {
        val reader = packet.reader()
        when (packet.opcode) {
            TspsServerPacket.FRIENDS_CHAT_UPDATE -> {
                val joined = reader.u8() != 0
                val channel =
                    if (!joined) {
                        null
                    } else {
                        val name = reader.string()
                        val owner = reader.string()
                        val kickRank = reader.u8().toByte().toInt()
                        reader.u8() // the viewer's own rank: the client finds it in the member list
                        val members = List(reader.u16()) { FriendChatEntry(reader.string(), reader.u16(), reader.u8().toByte().toInt(), WORLD_NAME) }
                        Triple(owner, name, kickRank) to members
                    }
                if (channel != this.channel) {
                    this.channel = channel
                    send(
                        UpdateFriendChatChannelFullV2(
                            channel?.let { (header, members) ->
                                UpdateFriendChatChannelFullV2.JoinUpdate(header.first, header.second, header.third, members)
                            } ?: UpdateFriendChatChannelFullV2.LeaveUpdate,
                        ),
                    )
                }
                val friends =
                    List(reader.u16()) {
                        val name = reader.string()
                        val previous = reader.string().ifEmpty { null }
                        val world = reader.u16()
                        val rank = reader.u8()
                        val online = reader.u8() != 0
                        if (online) {
                            UpdateFriendList.OnlineFriend(previous != null, name, previous, world, rank, 0, "", WORLD_NAME, 0, 0)
                        } else {
                            UpdateFriendList.OfflineFriend(previous != null, name, previous, rank, 0, "")
                        }
                    }
                val ignores =
                    List(reader.u16()) {
                        val name = reader.string()
                        val previous = reader.string().ifEmpty { null }
                        UpdateIgnoreList.AddedIgnoredEntry(name, previous, "", previous != null)
                    }
                send(UpdateFriendList(friends))
                send(UpdateIgnoreList(ignores))
                if (!loaded) {
                    loaded = true
                    send(FriendListLoaded)
                }
            }
            TspsServerPacket.CHAT_FILTER_SETTINGS -> {
                val public = reader.u8()
                val private = reader.u8()
                val trade = reader.u8()
                send(ChatFilterSettings(public, trade))
                send(ChatFilterSettingsPrivateChat(private))
            }
            else -> return false
        }
        return true
    }

    /**
     * Private, friends-chat and clan lines from CHAT_MESSAGE; false when [chat] is none of them. A
     * Group Ironman group's line is clan chat whose text starts with "|": it goes on clan type 1, the
     * group's, so the client files it under the Group tab (script 5501 tests the text, as RuneLite's
     * CLAN_GIM_CHAT does). The text goes out as typed: the client escapes its brackets itself.
     */
    fun chat(chat: TspsChatMessage): Boolean {
        val name = chat.from.replace(ICON, "")
        when (chat.type) {
            PRIVATE_IN -> send(MessagePrivate(name, WORLD, nextMessageId(), chat.modIcon, chat.plainText))
            PRIVATE_OUT -> send(MessagePrivateEcho(name, chat.plainText))
            FRIENDS_CHAT -> send(MessageFriendChannel(name, chat.prefix, WORLD, nextMessageId(), chat.modIcon, chat.plainText))
            CLAN_CHAT -> {
                val clan = if (chat.text.startsWith(GROUP_LINE_MARK)) GIM_CLAN else OWN_CLAN
                send(MessageClanChannel(clan, name, WORLD, nextMessageId(), chat.modIcon, chat.plainText))
            }
            GUEST_CLAN_CHAT -> send(MessageClanChannel(GUEST_CLAN, name, WORLD, nextMessageId(), chat.modIcon, chat.plainText))
            else -> return false
        }
        return true
    }

    private companion object {
        /**
         * The client keys private, friends-chat and clan lines by world and this 24-bit counter, and
         * drops a line whose key it has seen recently. It keeps those keys across logouts, so the
         * counter is shared by every session (a relog would otherwise reuse the ids of the last
         * session) and starts at a random value (so a restarted gateway does not replay them either).
         */
        const val MESSAGE_COUNTER_MASK = 0xFFFFFF
        val messageCounter = AtomicInteger(Random.nextInt(MESSAGE_COUNTER_MASK + 1))

        fun nextMessageId(): Int = messageCounter.incrementAndGet() and MESSAGE_COUNTER_MASK

        const val PRIVATE_IN = 3
        const val PRIVATE_OUT = 6
        const val FRIENDS_CHAT = 9
        const val CLAN_CHAT = 41
        const val GUEST_CLAN_CHAT = 44
        const val OWN_CLAN = 0
        const val GIM_CLAN = 1
        const val GROUP_LINE_MARK = "|"
        const val GUEST_CLAN = -1
        /** The one world here, as the client's own jav_config has it (tsps's GameConstants.WORLD_NUMBER). */
        const val WORLD = 301
        const val WORLD_NAME = "tsps"
        val ICON = Regex("""<img=\d+>""")
    }
}
