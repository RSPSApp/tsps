package gateway.down

import gateway.tsps.TspsReader
import gateway.tsps.TspsWriter
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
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
    fun `the mod icon comes from the name's img tag`() {
        assertEquals(2, TspsChatMessage("hi", 2, "<img=1>Admin", "", 1).modIcon)
        assertEquals(0, TspsChatMessage("hi", 2, "Player", "", 1).modIcon)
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

    private fun reader(writer: TspsWriter) = TspsReader(writer.body())
}
