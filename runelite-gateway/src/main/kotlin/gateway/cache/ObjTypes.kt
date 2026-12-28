package gateway.cache

import java.nio.ByteBuffer
import java.util.concurrent.ConcurrentHashMap
import java.util.logging.Logger

/**
 * The parts of the cache's obj types the gateway needs: an item's worn slot and the slots it
 * hides (a platebody hides the arms), which tsps's appearance block doesn't carry.
 *
 * The opcode table follows tsps's ObjType decoder for revision 241, plus the legacy u16 model
 * opcodes of archived obj types; every opcode is consumed so the fields after it decode correctly.
 * [archived] holds the items tsps adds to the cache or changes in it ([ArchivedDefinitions]).
 */
class ObjTypes(private val cache: Cache, private val archived: () -> Map<Int, ObjType> = { emptyMap() }) {
    class ObjType(val wearpos: Int, val wearpos2: Int, val wearpos3: Int)

    private val types = ConcurrentHashMap<Int, ObjType>()

    /** Every obj's config, split out of its group once. */
    private val files: Map<Int, ByteArray> by lazy { cache.files(CONFIG_ARCHIVE, OBJ_GROUP) }

    operator fun get(id: Int): ObjType = archived()[id] ?: types.computeIfAbsent(id, ::load)

    private fun load(id: Int): ObjType {
        val data = files[id] ?: return NONE
        return try {
            decode(data)
        } catch (e: RuntimeException) {
            log.warning("obj $id: ${e.message}")
            NONE
        }
    }

    internal companion object {
        fun decode(data: ByteArray): ObjType {
            var wearpos = -1
            var wearpos2 = -1
            var wearpos3 = -1
            walk(ByteBuffer.wrap(data)) { opcode, segment ->
                when (opcode) {
                    13 -> wearpos = segment[1].toInt() and 0xFF
                    14 -> wearpos2 = segment[1].toInt() and 0xFF
                    27 -> wearpos3 = segment[1].toInt() and 0xFF
                }
            }
            return ObjType(wearpos, wearpos2, wearpos3)
        }

        /**
         * Walks a whole config to its terminator, handing each opcode and its bytes to [visit]; throws
         * on an unknown opcode or bytes after the terminator, so a bad table can't misread a field.
         */
        private fun walk(buffer: ByteBuffer, visit: (Int, ByteArray) -> Unit) {
            while (true) {
                val start = buffer.position()
                when (val opcode = buffer.u8()) {
                    0 -> {
                        check(!buffer.hasRemaining()) { "${buffer.remaining()} bytes after the end" }
                        return
                    }
                    13, 14, 27 -> buffer.skip(1)
                    75 -> buffer.skip(2)
                    11, 15, 16, 65, 160, 251 -> Unit
                    2, 3, 9, in 30..39 -> buffer.string()
                    1, 4, 5, 6, 7, 8, 10, 24, 26, 66, 67, 68, 70, 71, 72, 76, 77, 78, 79, in 80..87, in 90..95, 97, 98, 99,
                    in 110..112, in 116..119, 121, 122, 139, 140, in 142..146, 148, 149, in 150..154,
                    -> buffer.skip(2)
                    23, 25 -> buffer.skip(3)
                    12, 44, 46, 47, in 49..54 -> buffer.skip(4)
                    45, 48 -> buffer.skip(5)
                    42, 69, 74, 88, 96, 113, 114, 115 -> buffer.skip(1)
                    125, 126 -> buffer.skip(3)
                    in 127..130 -> buffer.skip(3)
                    40, 41 -> buffer.skip(buffer.u8() * 4)
                    43 -> {
                        buffer.u8()
                        while (buffer.u8() != 0) buffer.string()
                    }
                    in 100..109 -> buffer.skip(4)
                    132 -> buffer.skip(buffer.u8() * 2)
                    161 -> buffer.skip(buffer.u16() * 2)
                    200 -> {
                        buffer.skip(2)
                        buffer.string()
                    }
                    201 -> {
                        buffer.skip(1 + 2 + 2 + 4 + 4)
                        buffer.string()
                    }
                    202 -> {
                        buffer.skip(1 + 2 + 2 + 2 + 4 + 4)
                        buffer.string()
                    }
                    249 -> repeat(buffer.u8()) {
                        val isString = buffer.u8() == 1
                        buffer.skip(3)
                        if (isString) buffer.string() else buffer.skip(4)
                    }
                    else -> error("unknown opcode $opcode")
                }
                val segment = ByteArray(buffer.position() - start)
                buffer.duplicate().position(start).get(segment)
                visit(segment[0].toInt() and 0xFF, segment)
            }
        }

        /**
         * The u16 model opcodes of pre-revision-241 obj types and the int opcodes that replaced them; the
         * revision-242 client decodes only the int forms (opcode 23/25 and 45/48 carry an offset byte after it).
         */
        private val INT_MODEL_OPCODES = mapOf(
            1 to 44, 23 to 45, 24 to 46, 78 to 47, 25 to 48, 26 to 49, 79 to 50, 90 to 51, 92 to 52, 91 to 53, 93 to 54,
        )

        /**
         * An archived obj type with its legacy u16 model ids rewritten to the int opcodes, every other
         * byte kept. Walking the complete config keeps opcode-looking bytes in names from being edited.
         */
        internal fun forCurrentClient(data: ByteArray): ByteArray {
            val output = java.io.ByteArrayOutputStream()
            walk(ByteBuffer.wrap(data)) { opcode, segment ->
                val replacement = INT_MODEL_OPCODES[opcode]
                if (replacement == null) {
                    output.write(segment)
                } else {
                    output.write(replacement)
                    output.write(0)
                    output.write(0)
                    output.write(segment, 1, segment.size - 1)
                }
            }
            output.write(0)
            return output.toByteArray()
        }

        private const val CONFIG_ARCHIVE = 2
        private const val OBJ_GROUP = 10
        private val NONE = ObjType(-1, -1, -1)
        private val log: Logger = Logger.getLogger(ObjTypes::class.java.name)

        private fun ByteBuffer.u8() = get().toInt() and 0xFF

        private fun ByteBuffer.u16() = short.toInt() and 0xFFFF

        private fun ByteBuffer.skip(count: Int) {
            position(position() + count)
        }

        private fun ByteBuffer.string() {
            while (get() != 0.toByte()) continue
        }
    }
}
