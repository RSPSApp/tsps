package gateway.down

import gateway.tsps.TspsPacket
import net.rsprot.protocol.game.outgoing.misc.player.UpdateRunEnergyV2
import net.rsprot.protocol.game.outgoing.misc.player.UpdateRunWeight
import net.rsprot.protocol.message.OutgoingGameMessage

/**
 * RUN_ENERGY: `u8 percent, u8 running, u16 units, s16 weight in kg`, then the stamina effect, which the client
 * gets from its own varbits. The weight is tsps's total: worn graceful and boots of lightness make it lighter
 * than the cache's obj weights do, and stackables weigh nothing.
 */
class RunEnergy(
    private val send: (OutgoingGameMessage) -> Unit,
    /** The run orb reads varp 173; the browser sets it from this packet itself. */
    private val setRunning: (Int) -> Unit,
) {
    private var weight: Int? = null

    fun handle(packet: TspsPacket) {
        val reader = packet.reader()
        reader.u8() // percent; the exact units follow
        val running = reader.u8()
        send(UpdateRunEnergyV2(reader.u16()))
        val kilograms = reader.s16()
        if (kilograms != weight) {
            weight = kilograms
            send(UpdateRunWeight(kilograms))
        }
        setRunning(running)
    }
}
