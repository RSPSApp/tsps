package gateway.session

import gateway.tsps.TspsPacket
import gateway.tsps.TspsServerPacket

/** The packets tsps sends before it places the player, held until the client can log in. */
class LoginPackets {
    private val held = ArrayList<TspsPacket>()

    fun hold(packet: TspsPacket) {
        held += packet
    }

    /** The held packets in the order the client should get them; none are held any more. */
    fun release(): List<TspsPacket> = loginOrder(held.toList()).also { held.clear() }
}

/**
 * [packets] with the welcome screen ahead of the gameframe.
 *
 * tsps opens the player's gameframe and then shows the welcome screen over it. Live logs in on the
 * welcome screen's root, mounts the side panels after the welcome screen, and opens the player's own
 * root only on Play. The client handles at most 100 packets a cycle and the gameframe takes about
 * that many, so in tsps's order the game is drawn for a frame before the welcome screen. Here the
 * welcome screen takes the place of the gameframe's root, with its text ahead of it and its buttons
 * and banner right behind it, as live sends them.
 */
internal fun loginOrder(packets: List<TspsPacket>): List<TspsPacket> {
    val root = packets.indexOfFirst(::isRoot)
    val welcome = packets.indexOfFirst { isRoot(it) && it.reader().u16() == InterfaceTree.WELCOME_SCREEN }
    if (welcome < 0 || root == welcome) return packets
    // Play already answered opens the player's root; nothing from there on belongs to the welcome screen.
    val end = (welcome + 1 until packets.size).firstOrNull { isRoot(packets[it]) } ?: packets.size
    val (texts, others) = packets.subList(welcome + 1, end).partition(::isWelcomeText)
    val (controls, rest) = others.partition(::isWelcomeControl)
    val gameframe = packets.subList(root, welcome).filterNot(::isRoot)
    return packets.take(root) + texts + packets[welcome] + controls + gameframe + rest + packets.drop(end)
}

/** The client script that puts the welcome screen's banner in place of its loading spinner. */
private const val BANNER_SCRIPT = 1207

private fun isRoot(packet: TspsPacket) = packet.opcode == TspsServerPacket.WIDGET_SET_ROOT

private fun isWelcomeText(packet: TspsPacket) = packet.opcode == TspsServerPacket.WIDGET_SET_TEXT && onWelcomeScreen(packet)

private fun isWelcomeControl(packet: TspsPacket) =
    when (packet.opcode) {
        TspsServerPacket.WIDGET_SET_FLAGS -> onWelcomeScreen(packet)
        TspsServerPacket.RUN_CLIENT_SCRIPT -> packet.reader().u16() == BANNER_SCRIPT
        else -> false
    }

private fun onWelcomeScreen(packet: TspsPacket) = packet.reader().i32() ushr 16 == InterfaceTree.WELCOME_SCREEN
