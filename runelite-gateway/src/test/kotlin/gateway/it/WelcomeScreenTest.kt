package gateway.it

import gateway.headless.HeadlessClient
import net.rsprox.protocol.game.outgoing.model.interfaces.IfCloseSub
import net.rsprox.protocol.game.outgoing.model.interfaces.IfMoveSub
import net.rsprox.protocol.game.outgoing.model.interfaces.IfOpenSub
import net.rsprox.protocol.game.outgoing.model.interfaces.IfOpenTop
import net.rsprox.protocol.game.outgoing.model.misc.client.ServerTickEnd
import net.rsprox.protocol.game.outgoing.model.misc.player.RunClientScript
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Returning accounts log in to the welcome screen, laid out as live; its play button needs IF_BUTTONX to reach tsps. */
class WelcomeScreenTest {
    private val modulus = LiveGateway.gateway.rsa.modulus

    @Test
    fun `play on the welcome screen opens the gameframe`() = leaveWelcomeScreen("gwplay") { it.button(WELCOME_SCREEN, PLAY_BUTTON) }

    /** Live opens it as a modal, so Escape closes it in the client; that has to count as Play. */
    @Test
    fun `escape on the welcome screen opens the gameframe`() = leaveWelcomeScreen("gwesc") { it.closeModal() }

    /** A new account gets no welcome screen: its own root opens at login, with the gameframe on it. */
    @Test
    fun `a login without the welcome screen opens the gameframe`() {
        LiveGateway.client().login(LiveGateway.newAccount("gwnew"), PASSWORD, modulus).game!!.use {
            val root = it.within<IfOpenTop>(LOGIN_TICKS).interfaceId
            assertNotEquals(LOGIN_ROOT, root)
            assertEquals(root, it.expect<IfOpenSub>(limit = 10).destinationInterfaceId, "the gameframe opens on it")
        }
    }

    private fun leaveWelcomeScreen(prefix: String, leave: (HeadlessClient.Game) -> Unit) {
        val name = LiveGateway.newAccount(prefix)
        LiveGateway.client().login(name, PASSWORD, modulus).game!!.use { finishCreation(it, name) }

        // tsps saves the account and frees the name a few ticks after the socket closes.
        val game =
            generateSequence { LiveGateway.client().login(name, PASSWORD, modulus) }
                .take(RELOGIN_ATTEMPTS)
                .onEach { if (it.code != OK) Thread.sleep(RELOGIN_WAIT_MS) }
                .first { it.code == OK }
                .game!!
        game.use {
            // As live: the login root (165) with the gameframe on it, and the welcome screen as a modal
            // in its slot; never the welcome screen as the root, and no other root before it, which
            // would draw the game for a frame.
            assertEquals(LOGIN_ROOT, it.within<IfOpenTop>(LOGIN_TICKS).interfaceId, "the first root")
            var welcome: IfOpenSub
            do welcome = it.expect<IfOpenSub>(limit = 10) while (welcome.interfaceId != WELCOME_SCREEN)
            assertEquals(LOGIN_ROOT to WELCOME_SLOT, welcome.destinationInterfaceId to welcome.destinationComponentId)
            // Its banner comes with it: behind the gameframe its loading spinner would show for a frame.
            assertEquals(BANNER_SCRIPT, it.expect<RunClientScript>(limit = 5).id, "the banner")
            assertEquals(LOGIN_ROOT, it.expect<IfOpenSub>(limit = 10).destinationInterfaceId, "the gameframe opens on the login root")

            leave(it)
            // Tutorial Island closes the side tabs of a new account as well.
            it.within<IfCloseSub>(OPEN_TICKS) { closed -> closed.interfaceId == LOGIN_ROOT && closed.componentId == WELCOME_SLOT }
            assertNotEquals(LOGIN_ROOT, it.expect<IfOpenTop>(limit = 10).interfaceId, "Play leaves the login root")
            assertTrue(it.next() is IfMoveSub, "and moves the gameframe back")
        }
    }

    /** A new account sets its display name, then confirms its character design; until then no welcome screen shows. */
    private fun finishCreation(game: HeadlessClient.Game, name: String) {
        game.awaitOpen(DISPLAY_NAME)
        game.resumeString(name) // Enter: looks the name up
        game.ticks(4)
        game.button(DISPLAY_NAME, SET_NAME_BUTTON)
        game.awaitOpen(CHARACTER_DESIGN)
        game.button(CHARACTER_DESIGN, CONFIRM_BUTTON)
        game.ticks(3)
    }

    private fun HeadlessClient.Game.awaitOpen(interfaceId: Int) = within<IfOpenSub>(OPEN_TICKS) { it.interfaceId == interfaceId }

    /** The first [T] that is [wanted], failing after [ticks]: a game without it goes on sending ticks. */
    private inline fun <reified T> HeadlessClient.Game.within(ticks: Int, wanted: (T) -> Boolean = { true }): T {
        var ended = 0
        while (ended < ticks) {
            val message = next() ?: error("stream ended waiting for ${T::class.simpleName}")
            if (message is T && wanted(message)) return message
            if (message is ServerTickEnd) ended++
        }
        error("no such ${T::class.simpleName} in $ticks ticks")
    }

    private fun HeadlessClient.Game.ticks(count: Int) = repeat(count) { expect<ServerTickEnd>() }

    private companion object {
        const val PASSWORD = "gateway-test"
        const val LOGIN_TICKS = 3
        const val OPEN_TICKS = 15
        const val OK = 2
        const val WELCOME_SCREEN = 378
        const val PLAY_BUTTON = 72
        const val BANNER_SCRIPT = 1207
        const val DISPLAY_NAME = 558
        const val SET_NAME_BUTTON = 18
        const val CHARACTER_DESIGN = 679
        const val CONFIRM_BUTTON = 74
        const val LOGIN_ROOT = 165
        const val WELCOME_SLOT = 40
        const val RELOGIN_ATTEMPTS = 20
        const val RELOGIN_WAIT_MS = 1_000L
    }
}
