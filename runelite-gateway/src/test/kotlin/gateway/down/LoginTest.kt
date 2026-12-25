package gateway.down

import net.rsprot.protocol.loginprot.outgoing.LoginResponse
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class LoginTest {
    private fun lines(code: Int, message: String) =
        (TspsLoginResult(false, code, message).toLoginResponse() as LoginResponse.DisallowedByScript).let { listOf(it.line1, it.line2, it.line3) }

    @Test
    fun `tsps's own message shows with a line for each sentence`() {
        assertEquals(
            listOf("Your character is being restored.", "Please contact staff.", ""),
            lines(24, "Your character is being restored. Please contact staff."),
        )
        assertEquals(listOf("Too many login attempts.", "", ""), lines(16, "Too many login attempts."))
    }
}
