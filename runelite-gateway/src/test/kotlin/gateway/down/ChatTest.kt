package gateway.down

import gateway.tsps.TspsReader
import gateway.tsps.TspsWriter
import net.rsprot.protocol.game.outgoing.friendchat.MessageFriendChannel
import net.rsprot.protocol.game.outgoing.social.MessagePrivate
import net.rsprot.protocol.message.OutgoingGameMessage
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ChatTest {
    @Test
    fun `an npc's line goes out with its name in the text`() {
        val say = TspsChatMessage("Let me know when you want to begin.", TspsChatMessage.NPC_SAY, "Minimus", "", -1)
        assertNull(say.wireName)
        assertEquals("Minimus|Let me know when you want to begin.", say.wireText)
        // Any other game message keeps its own name field and text.
        val game = TspsChatMessage("Wave: 1", 0, "", "", -1)
        assertNull(game.wireName)
        assertEquals("Wave: 1", game.wireText)
        // The client draws a game message's own <at>, as it does <lt> and <gt>.
        assertEquals("5 <at> <lt>10", TspsChatMessage("5 <at> <lt>10", 0, "", "", -1).wireText)
        assertEquals("Name", TspsChatMessage("x", 0, "Name", "", -1).wireName)
    }

    @Test
    fun `the crown type comes from the icon of the name's img tag`() {
        val expected =
            mapOf(
                0 to 1, 1 to 2, 2 to 3, 3 to 4, 10 to 5, 22 to 6, 41 to 7, 42 to 8, 43 to 9,
                44 to 10, 45 to 11, 46 to 12, 47 to 13, 48 to 14, 49 to 15, 52 to 16,
            )
        assertEquals(expected, expected.mapValues { (icon, _) -> crown("<img=$icon>Player") })
    }

    @Test
    fun `an icon without a crown type, or no icon, is no crown`() {
        // 4 and 40 are other icons, 128 and 255 are custom rank sprites.
        for (icon in listOf("4", "40", "128", "255", "99999999999")) assertEquals(0, crown("<img=$icon>Player"), icon)
        assertEquals(0, crown("Player"))
        assertEquals(0, crown(""))
    }

    @Test
    fun `of several icons the first with a crown type counts`() {
        assertEquals(5, crown("<img=10><img=1>Player"))
        assertEquals(7, crown("<img=128><img=41>Player"))
    }

    @Test
    fun `private and friends chat lines carry the crown type and the plain name`() {
        val sent = mutableListOf<OutgoingGameMessage>()
        val social = Social { sent += it }
        assertTrue(social.chat(TspsChatMessage("hi", 3, "<img=10>Ann", "", 1)))
        assertTrue(social.chat(TspsChatMessage("hi", 3, "<img=128>Bob", "", 2)))
        assertTrue(social.chat(TspsChatMessage("hi", 9, "<img=41>Cat", "Channel", 3)))
        val (ann, bob) = sent.filterIsInstance<MessagePrivate>()
        assertEquals("Ann" to 5, ann.sender to ann.chatCrownType)
        assertEquals("Bob" to 0, bob.sender to bob.chatCrownType)
        val cat = sent.filterIsInstance<MessageFriendChannel>().single()
        assertEquals("Cat" to 7, cat.sender to cat.chatCrownType)
    }

    @Test
    fun `public chat goes to PLAYER_INFO with the brackets typed`() {
        // tsps escapes them for its own client; the OSRS client escapes PLAYER_INFO chat itself.
        assertEquals("A <3 b>", TspsChatMessage("A <lt>3 b<gt>", 2, "Player", "", 1).plainText)
        // A typed "<lt>" arrives as "<lt>lt<gt>" and goes back to "<lt>", not "<".
        assertEquals("<lt>", TspsChatMessage("<lt>lt<gt>", 2, "Player", "", 1).plainText)
        assertEquals("@red@ @ <at>", TspsChatMessage("<at>red<at> <at> <lt>at<gt>", 2, "Player", "", 1).plainText)
        assertEquals("No tags", TspsChatMessage("No tags", 2, "Player", "", 1).plainText)
    }

    @Test
    fun `a chat style is read only within tsps's ranges`() {
        val pattern = ChatStyle.read(reader(TspsWriter().u8(14).u8(5).u8(1).u8(2)))!!
        assertEquals(14 to 5, pattern.colour to pattern.effect)
        assertEquals(listOf<Byte>(1, 2), pattern.pattern!!.toList())
        // Trailing bytes that aren't a style aren't taken for one.
        assertNull(ChatStyle.read(reader(TspsWriter().u8(200).u8(0).u8(0))))
        assertNull(ChatStyle.read(reader(TspsWriter().u8(1).u8(6))))
    }

    private fun crown(from: String) = TspsChatMessage("hi", 2, from, "", 1).modIcon

    private fun reader(writer: TspsWriter) = TspsReader(writer.body())
}
