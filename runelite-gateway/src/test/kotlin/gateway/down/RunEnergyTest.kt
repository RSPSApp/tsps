package gateway.down

import gateway.tsps.TspsPacket
import gateway.tsps.TspsServerPacket
import gateway.tsps.TspsWriter
import net.rsprot.protocol.game.outgoing.misc.player.UpdateRunEnergyV2
import net.rsprot.protocol.game.outgoing.misc.player.UpdateRunWeight
import net.rsprot.protocol.message.OutgoingGameMessage
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** The client's weight is the one tsps sends, negative with worn graceful (issue 7545). */
class RunEnergyTest {
    private val sent = ArrayList<OutgoingGameMessage>()
    private val running = ArrayList<Int>()
    private val runEnergy = RunEnergy({ sent += it }) { running += it }

    @Test
    fun `negative and positive weights reach the client, each once until it changes`() {
        for (kilograms in listOf(0, -13, -13, -25, 64)) receive(kilograms)
        assertEquals(listOf(0, -13, -25, 64), sent.filterIsInstance<UpdateRunWeight>().map { it.runweight })
    }

    @Test
    fun `energy and the run toggle still follow every packet`() {
        receive(0, units = 10_000, running = 1)
        receive(0, units = 9_933, running = 0)
        assertEquals(listOf(10_000, 9_933), sent.filterIsInstance<UpdateRunEnergyV2>().map { it.runenergy })
        assertEquals(listOf(1, 0), running)
    }

    private fun receive(kilograms: Int, units: Int = 10_000, running: Int = 1) =
        runEnergy.handle(
            TspsPacket(
                TspsServerPacket.RUN_ENERGY,
                TspsWriter().u8(units / 100).u8(running).u16(units).u16(kilograms and 0xFFFF).u16(0).u16(0).body(),
            ),
        )
}
