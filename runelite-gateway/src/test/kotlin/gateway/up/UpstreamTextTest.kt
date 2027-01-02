package gateway.up

import gateway.cache.VarTypes
import gateway.headless.TestCache
import gateway.session.VarpMirror
import gateway.tsps.TspsClientPacket
import net.rsprot.protocol.game.incoming.messaging.MessagePrivate
import net.rsprot.protocol.game.incoming.resumed.ResumePStringDialog
import org.junit.jupiter.api.Test

/** Every string goes to tsps in cp1252. */
class UpstreamTextTest {
    private val sent = ArrayList<ByteArray>()
    private val upstream = Upstream(VarpMirror(VarTypes(TestCache.cache)), 0) { sent += it }

    private val typed = "\u20ac \u0153 \u00e9" // "€ œ é"
    private val bytes = byteArrayOf(0x80.toByte(), 0x20, 0x9c.toByte(), 0x20, 0xe9.toByte(), 0)

    private fun ByteArray.holds(part: ByteArray) = (0..size - part.size).any { copyOfRange(it, it + part.size).contentEquals(part) }

    @Test
    fun `chat, private messages and typed input are CP1252`() {
        upstream.handle(MessagePrivate("Friend", typed))
        upstream.handle(ResumePStringDialog(typed))
        val frames = sent + TspsClientPacket.chat(0, typed) + TspsClientPacket.clanChat(0, typed) + TspsClientPacket.command("yell $typed")
        frames.forEach { assert(it.holds(bytes)) { it.joinToString() } }
    }

    @Test
    fun `a login is cp1252`() {
        assert(TspsClientPacket.login("someone", typed, 1).holds(bytes))
    }
}
