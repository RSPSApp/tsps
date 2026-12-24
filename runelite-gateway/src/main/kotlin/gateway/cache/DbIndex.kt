package gateway.cache

import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer

/**
 * The DB table index (archive 21): what the client's `db_find` looks rows up in. A table is a group;
 * its file 0 lists every row, and file n + 1 the rows by their value in column n, for the columns the
 * cache indexes. A row that is only added to its config group can be read by id but never found.
 */
object DbIndex {
    const val ARCHIVE = 21
    private const val ALL_ROWS = 0
    private const val INT = 0
    private const val LONG = 1
    private const val TEXT = 2

    /** The changes that make [rows] (by id) findable in [table], whose group holds [files]. */
    fun patches(table: Int, files: Set<Int>, rows: Map<Int, DbTypes.Row>): List<FilePatch> =
        files.map { file ->
            FilePatch.of(ARCHIVE, table, file) { data ->
                val fields = decode(data)
                for ((id, row) in rows) {
                    for (field in fields) field.rows.values.forEach { it.removeAll { row -> row == id } }
                    val column = if (file == ALL_ROWS) DbTypes.Column(listOf(INT), listOf(0)) else row.columns[file - 1] ?: continue
                    column.values.forEachIndexed { i, value ->
                        val found = fields[i % fields.size].rows.getOrPut(value, ::ArrayList)
                        found.add(found.count { it <= id }, id)
                    }
                }
                encode(fields)
            }
        }

    /** One value of a column's tuples: the rows that have each value, a row once for each time it has it. */
    internal class Field(val type: Int, val rows: LinkedHashMap<Any, MutableList<Int>>)

    internal fun decode(data: ByteArray): List<Field> {
        val buffer = ByteBuffer.wrap(data)
        val fields = List(buffer.varInt()) {
            val type = buffer.get().toInt()
            val rows = LinkedHashMap<Any, MutableList<Int>>()
            repeat(buffer.varInt()) {
                val value: Any = when (type) {
                    INT -> buffer.getInt()
                    LONG -> buffer.getLong()
                    TEXT -> buffer.text()
                    else -> error("db index type $type")
                }
                rows[value] = MutableList(buffer.varInt()) { buffer.varInt() }
            }
            Field(type, rows)
        }
        check(!buffer.hasRemaining()) { "${buffer.remaining()} bytes after the db index" }
        return fields
    }

    internal fun encode(fields: List<Field>): ByteArray {
        val out = ByteArrayOutputStream()
        out.varInt(fields.size)
        for (field in fields) {
            out.write(field.type)
            val filled = field.rows.filterValues { it.isNotEmpty() }
            out.varInt(filled.size)
            for ((value, rows) in filled) {
                when (value) {
                    is Int -> out.write(ByteBuffer.allocate(Int.SIZE_BYTES).putInt(value).array())
                    is Long -> out.write(ByteBuffer.allocate(Long.SIZE_BYTES).putLong(value).array())
                    else -> {
                        out.write((value as String).toByteArray(DbTypes.CP1252))
                        out.write(0)
                    }
                }
                out.varInt(rows.size)
                rows.forEach { out.varInt(it) }
            }
        }
        return out.toByteArray()
    }

    private fun ByteBuffer.varInt(): Int {
        var value = 0
        var shift = 0
        while (true) {
            val byte = get().toInt()
            value = value or ((byte and 0x7F) shl shift)
            if (byte >= 0) return value
            shift += 7
        }
    }

    private fun ByteBuffer.text(): String {
        val start = position()
        while (get() != 0.toByte()) continue
        return String(array(), start, position() - start - 1, DbTypes.CP1252)
    }

    private fun ByteArrayOutputStream.varInt(value: Int) {
        var rest = value
        while (rest > 0x7F) {
            write(rest and 0x7F or 0x80)
            rest = rest ushr 7
        }
        write(rest)
    }
}
