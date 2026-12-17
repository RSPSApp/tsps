package gateway.cache

import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer

/** Revision 242 replaced loc model opcodes 1/5 (u16 IDs) with 6/7 (int IDs).
 * Walk opcode boundaries, never model/name bytes, and reject truncated/unknown definitions
 * before a failed archive refresh can replace the last good JS5 cache.
 */
internal object LocTypes {
    fun forCurrentClient(data: ByteArray): ByteArray {
        val input = ByteBuffer.wrap(data)
        val output = ByteArrayOutputStream()
        while (true) {
            val start = input.position()
            val opcode = input.u8()
            when (opcode) {
                0 -> {
                    check(!input.hasRemaining()) { "loc: ${input.remaining()} bytes after terminator" }
                    output.write(0)
                    return output.toByteArray()
                }
                1, 5 -> {
                    output.write(if (opcode == 1) 6 else 7)
                    val count = input.u8()
                    output.write(count)
                    repeat(count) {
                        val model = input.u16()
                        output.write(0)
                        output.write(0)
                        output.write(model ushr 8)
                        output.write(model)
                        if (opcode == 1) output.write(input.u8())
                    }
                    continue
                }
                6 -> input.skip(input.u8() * 5)
                7 -> input.skip(input.u8() * 4)
                2, in 30..34 -> input.string()
                14, 15, 19, 28, 29, 39, 69, 75, 81, 91, 95, 96 -> input.skip(1)
                24, 61, 65, 66, 67, 68, 70, 71, 72, 82 -> input.skip(2)
                17, 18, 21, 22, 23, 27, 62, 64, 73, 74, 89, 90, 94 -> Unit
                40, 41 -> input.skip(input.u8() * 4)
                77, 92 -> {
                    input.skip(if (opcode == 92) 6 else 4)
                    input.skip((input.u8() + 1) * 2)
                }
                97, 98 -> {
                    input.skip(if (opcode == 98) 7 else 4)
                    input.skip((input.u8() + 1) * 3)
                }
                78 -> input.skip(4)
                79 -> { input.skip(6); input.skip(input.u8() * 2) }
                93 -> input.skip(6)
                100 -> { input.skip(2); input.string() }
                101 -> { input.skip(13); input.string() }
                102 -> { input.skip(15); input.string() }
                249 -> repeat(input.u8()) {
                    val string = input.u8() == 1
                    input.skip(3)
                    if (string) input.string() else input.skip(4)
                }
                else -> error("loc: unknown opcode $opcode")
            }
            output.write(data, start, input.position() - start)
        }
    }

    private fun ByteBuffer.u8() = get().toInt() and 0xff
    private fun ByteBuffer.u16() = short.toInt() and 0xffff
    private fun ByteBuffer.skip(count: Int) { position(position() + count) }
    private fun ByteBuffer.string() { while (get() != 0.toByte()) continue }
}
