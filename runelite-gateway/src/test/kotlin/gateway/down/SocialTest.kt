package gateway.down

import gateway.tsps.TspsPacket
import gateway.tsps.TspsServerPacket
import gateway.tsps.TspsWriter
import net.rsprot.protocol.game.outgoing.clan.MessageClanChannel
import net.rsprot.protocol.game.outgoing.friendchat.MessageFriendChannel
import net.rsprot.protocol.game.outgoing.social.MessagePrivate
import net.rsprot.protocol.game.outgoing.social.MessagePrivateEcho
import net.rsprot.protocol.game.outgoing.social.UpdateFriendList
import net.rsprot.protocol.game.outgoing.social.UpdateIgnoreList
import net.rsprot.protocol.message.OutgoingGameMessage
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** tsps's friends/ignores snapshot (`encodeFriendsChatSnapshot`) as the official client's list updates. */
class SocialTest {
    private val sent = ArrayList<OutgoingGameMessage>()
    private val social = Social { sent += it }

    @Test
    fun `chat message ids continue across gateway sessions`() {
        val relogged = Social { sent += it }
        val friendsChat = TspsChatMessage("hello", 9, "Tester", "Channel", 1)
        val privateLine = TspsChatMessage("hi", 3, "Tester", "", 1)
        social.chat(friendsChat)
        relogged.chat(friendsChat)
        relogged.chat(privateLine)

        val (first, second) = sent.filterIsInstance<MessageFriendChannel>()
        val third = sent.filterIsInstance<MessagePrivate>().single()
        assertEquals(first.worldId, second.worldId)
        assertEquals((first.worldMessageCounter + 1) and 0xFFFFFF, second.worldMessageCounter)
        assertEquals((second.worldMessageCounter + 1) and 0xFFFFFF, third.worldMessageCounter)
    }

    @Test
    fun `private, friends-chat and clan lines carry the brackets typed`() {
        // tsps escapes them for its own client; the OSRS client escapes these packets' text itself.
        for ((type, text) in listOf(3 to "", 6 to "", 9 to "", 41 to "", 41 to "|", 44 to "")) {
            social.chat(TspsChatMessage("${text}A <lt>3 b<gt> <at>", type, "Tester", "Channel", 1))
        }
        val messages =
            sent.map {
                when (it) {
                    is MessagePrivate -> it.message
                    is MessagePrivateEcho -> it.message
                    is MessageFriendChannel -> it.message
                    is MessageClanChannel -> it.message
                    else -> error("unexpected $it")
                }
            }
        assertEquals(listOf("A <3 b> @", "A <3 b> @", "A <3 b> @", "A <3 b> @", "|A <3 b> @", "A <3 b> @"), messages)
        assertEquals(listOf(0, 1, -1), sent.filterIsInstance<MessageClanChannel>().map { it.clanType })
    }

    /** A snapshot with no chat-channel; each entry is (name, previous name, online). */
    private fun snapshot(friends: List<Triple<String, String, Boolean>>, ignores: List<Pair<String, String>> = emptyList()) {
        val writer = TspsWriter().u8(0).u16(friends.size)
        for ((name, previous, online) in friends) writer.string(name).string(previous).u16(if (online) 1 else 0).u8(0).u8(if (online) 1 else 0)
        writer.u16(ignores.size)
        for ((name, previous) in ignores) writer.string(name).string(previous)
        social.handle(TspsPacket(TspsServerPacket.FRIENDS_CHAT_UPDATE, writer.body()))
    }

    private fun lastFriends() = sent.filterIsInstance<UpdateFriendList>().last().friends

    private fun lastIgnores() = sent.filterIsInstance<UpdateIgnoreList>().last().ignores.filterIsInstance<UpdateIgnoreList.AddedIgnoredEntry>()

    /**
     * The client's list, read the way it reads an update (FriendContainer.read): find the entry by
     * its current name; with the rename flag, an entry under the previous name is that same friend,
     * so it is renamed (or dropped when the new name is already listed); otherwise a new entry.
     */
    private fun apply(list: MutableList<String>, entries: List<Triple<Boolean, String, String?>>) {
        for ((renamed, name, previous) in entries) {
            var entry = list.firstOrNull { it.equals(name, ignoreCase = true) }
            if (renamed && previous != null) {
                val old = list.firstOrNull { it.equals(previous, ignoreCase = true) }
                if (old != null && old != entry) {
                    if (entry != null) list.remove(old) else entry = old
                }
            }
            if (entry != null) list[list.indexOf(entry)] = name else list += name
        }
    }

    @Test
    fun `a friend's rename renames their entry instead of adding a second`() {
        snapshot(listOf(Triple("Bob", "", true), Triple("Carol", "", false)))
        assertEquals(listOf(false, false), lastFriends().map { it.added })
        val list = mutableListOf<String>()
        apply(list, lastFriends().map { Triple(it.added, it.name, it.previousName) })
        assertEquals(listOf("Bob", "Carol"), list)

        snapshot(listOf(Triple("Zed", "Bob", true), Triple("Carol", "", false)))
        val renamed = lastFriends()
        assertEquals(listOf(true, false), renamed.map { it.added })
        assertEquals(listOf("Bob", null), renamed.map { it.previousName })
        apply(list, renamed.map { Triple(it.added, it.name, it.previousName) })
        assertEquals(listOf("Zed", "Carol"), list)

        // Offline friends carry the flag too, and later snapshots leave the list as it is.
        snapshot(listOf(Triple("Zed", "Bob", false), Triple("Carol", "", false)))
        assertEquals(listOf(true, false), lastFriends().map { it.added })
        apply(list, lastFriends().map { Triple(it.added, it.name, it.previousName) })
        assertEquals(listOf("Zed", "Carol"), list)
    }

    @Test
    fun `an ignored player's rename carries the flag too`() {
        snapshot(emptyList(), listOf("Bob" to "", "Dave" to ""))
        assertEquals(listOf(false, false), lastIgnores().map { it.added })
        snapshot(emptyList(), listOf("Zed" to "Bob", "Dave" to ""))
        assertEquals(listOf(true, false), lastIgnores().map { it.added })
        assertEquals(listOf("Bob", null), lastIgnores().map { it.previousName })
    }

    @Test
    fun `renames one after another keep one entry, as long as each one is sent`() {
        val friends = mutableListOf<String>()
        val ignores = mutableListOf<String>()
        for (step in listOf(Triple("Bob", "", "Ann"), Triple("Zed", "Bob", "Ann"), Triple("Yew", "Zed", "Ann"))) {
            snapshot(listOf(Triple(step.first, step.second, true), Triple(step.third, "", true)), listOf(step.first to step.second))
            apply(friends, lastFriends().map { Triple(it.added, it.name, it.previousName) })
            apply(ignores, lastIgnores().map { Triple(it.added, it.name, it.previousName) })
        }
        assertEquals(listOf("Yew", "Ann"), friends)
        assertEquals(listOf("Yew"), ignores)
    }
}
