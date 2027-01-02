package gateway.session

import gateway.tsps.TspsPacket
import gateway.tsps.TspsServerPacket
import gateway.tsps.TspsWriter
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Live logs in with the welcome screen up; the player's own root opens only on Play. */
class LoginOrderTest {
    private val varp = TspsPacket(TspsServerPacket.VARP_SMALL, TspsWriter().u16(1).u8(1).body())
    private val gameframe = root(164)
    private val mount = TspsPacket(TspsServerPacket.WIDGET_OPEN_SUB, TspsWriter().i32((161 shl 16) or 96).u16(162).u8(1).body())
    private val welcome = root(378)
    private val welcomeText = text((378 shl 16) or 6)
    private val playButton = flags((378 shl 16) or 72)
    private val otherFlags = flags((149 shl 16) or 0)
    private val banner = script(1207)
    private val otherScript = script(876)
    private val otherText = text((593 shl 16) or 5)

    @Test
    fun `the welcome screen opens in place of the gameframe's root`() {
        assertEquals(
            listOf(varp, welcomeText, welcome, mount, otherText, varp),
            loginOrder(listOf(varp, gameframe, mount, welcome, otherText, welcomeText, varp)),
        )
    }

    @Test
    fun `the welcome screen's buttons and banner come right behind it`() {
        assertEquals(
            listOf(welcomeText, welcome, playButton, banner, mount, otherScript, otherFlags, varp),
            loginOrder(listOf(gameframe, mount, otherScript, welcome, playButton, welcomeText, otherFlags, banner, varp)),
        )
    }

    @Test
    fun `Play already answered still opens the gameframe's root after it`() {
        assertEquals(listOf(welcome, mount, gameframe, mount), loginOrder(listOf(gameframe, mount, welcome, gameframe, mount)))
    }

    @Test
    fun `a login without the welcome screen keeps its order`() {
        val packets = listOf(varp, gameframe, mount, otherText)
        assertEquals(packets, loginOrder(packets))
        assertEquals(listOf(varp), loginOrder(listOf(varp)))
    }

    @Test
    fun `held packets are released once, with the welcome screen or without`() {
        for (packets in listOf(listOf(varp, gameframe, mount), listOf(gameframe, mount, welcome))) {
            val held = LoginPackets()
            packets.forEach(held::hold)
            assertEquals(loginOrder(packets), held.release())
            assertEquals(emptyList<TspsPacket>(), held.release())
        }
    }

    private fun root(group: Int) = TspsPacket(TspsServerPacket.WIDGET_SET_ROOT, TspsWriter().u16(group).body())

    private fun flags(uid: Int) = TspsPacket(TspsServerPacket.WIDGET_SET_FLAGS, TspsWriter().i32(uid).i32(2).body())

    private fun script(id: Int) = TspsPacket(TspsServerPacket.RUN_CLIENT_SCRIPT, TspsWriter().u16(id).u8(0).body())

    private fun text(uid: Int) = TspsPacket(TspsServerPacket.WIDGET_SET_TEXT, TspsWriter().i32(uid).string("text").body())
}
