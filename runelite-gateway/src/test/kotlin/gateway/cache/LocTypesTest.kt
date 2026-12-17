package gateway.cache

import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class LocTypesTest {
    private fun bytes(hex: String) = hex.replace(" ", "").chunked(2).map { it.toInt(16).toByte() }.toByteArray()

    @Test
    fun `typed and untyped legacy models widen unsigned IDs and preserve shapes`() {
        for ((old, expected) in listOf(
            "0102fffe0a00011600" to "06020000fffe0a000000011600",
            "05020001fffe00" to "0702000000010000fffe00",
            "0100050000" to "0600070000",
        )) {
            val converted = LocTypes.forCurrentClient(bytes(old))
            assertArrayEquals(bytes(expected), converted)
            assertArrayEquals(converted, LocTypes.forCurrentClient(converted))
        }
    }

    @Test
    fun `opcode-looking bytes in names recolours transforms and params are untouched`() {
        val prefix = "0201050607002801000100054d0001ffff01000500015c0001ffff000502000100050001f901010105060500"
        val old = bytes(prefix + "0501fffe00")
        assertArrayEquals(bytes(prefix + "07010000fffe00"), LocTypes.forCurrentClient(old))
    }

    @Test
    fun `native formats preserve int model IDs and 24-bit multilocs`() {
        val current = bytes("0601800100050a0702000100057fffffff610001ffff01010005ffffff620001ffff01000501000005ffffff00")
        assertArrayEquals(current, LocTypes.forCurrentClient(current))
    }

    @Test
    fun `truncated unknown missing-terminator and trailing definitions fail closed`() {
        for (hex in listOf("", "01", "01010001", "0502000100", "060100000001", "07020000000100", "0241", "fe00", "002a", "4d0001", "28010001", "f90101000102")) {
            assertThrows(RuntimeException::class.java, { LocTypes.forCurrentClient(bytes(hex)) }, hex)
        }
    }
}
