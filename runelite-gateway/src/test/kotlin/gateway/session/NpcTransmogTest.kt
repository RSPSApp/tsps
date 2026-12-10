package gateway.session

import gateway.cache.Cache
import gateway.cache.NpcTypes
import gateway.cache.ObjTypes
import gateway.config.GatewayConfig
import gateway.down.NpcSync
import io.netty.buffer.PooledByteBufAllocator
import io.netty.buffer.Unpooled
import net.rsprot.compression.HuffmanCodec
import net.rsprot.compression.provider.DefaultHuffmanCodecProvider
import net.rsprot.protocol.game.outgoing.info.npcinfo.NpcAvatar
import net.rsprot.protocol.game.outgoing.info.npcinfo.NpcAvatarExtendedInfo
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/**
 * tsps changes an NPC's type by removing and re-adding it in one frame. RuneLite already has the NPC,
 * so the change must reach it as OSRS's transmogrification block, as live sends one: a quest dagannoth
 * turns horror_dagannoth_jr1 (976) -> jr2 -> jr3 -> jr4 (979) in view (rsprox HorrorFromTheDeep ticks
 * 922-928). rsprot's setId alone only reaches observers who add the NPC later (#7645).
 */
class NpcTransmogTest {
    private val cache = Cache.open(GatewayConfig.load().cacheDirectory)
    private val world =
        EntityWorld(
            PooledByteBufAllocator.DEFAULT,
            DefaultHuffmanCodecProvider(HuffmanCodec.create(Unpooled.wrappedBuffer(cache.file(10, "huffman")!!))),
        )
    private val mirror = EntityMirror(world, ObjTypes(cache), NpcTypes(cache), world.allocPlayer(OBSERVER), OBSERVER, {})

    @Test
    fun `a type change of an npc in view transmogrifies the same avatar`() {
        val avatar = add(JR1)
        assertEquals(-1, avatar.transmog(), "a fresh add carries its type, not a transmogrification")
        for (form in listOf(JR2, JR3, JR4)) {
            add(form)
            assertEquals(avatar, avatars().getValue(NPC_INDEX), "the same avatar: OSRS keeps the NPC")
            assertEquals(form, avatar.transmog())
        }
    }

    @Test
    fun `a jump without a type change sends no transmogrification`() {
        val avatar = add(JR4)
        add(JR4, x = 2518, z = 4636, jump = true)
        assertEquals(-1, avatar.transmog())
    }

    private fun add(type: Int, x: Int = 2509, z: Int = 4637, jump: Boolean = false): NpcAvatar {
        val npc = NpcSync.Npc(NPC_INDEX, type, x, z, 0)
        mirror.applyNpcs(NpcSync.Frame(listOf(NpcSync.Change.Added(NPC_INDEX, npc, 0, jump)), emptyMap()), 0)
        return avatars().getValue(NPC_INDEX)
    }

    @Suppress("UNCHECKED_CAST")
    private fun avatars(): Map<Int, NpcAvatar> =
        EntityMirror::class.java.getDeclaredField("npcs").apply { isAccessible = true }.get(mirror) as Map<Int, NpcAvatar>

    /** The transformation block's id as rsprot's encoder reads it; -1 when the flag isn't set. */
    private fun NpcAvatar.transmog(): Int {
        val info = extendedInfo
        val flags = NpcAvatarExtendedInfo::class.java.getDeclaredField("flags").apply { isAccessible = true }.getInt(info)
        val blocks = NpcAvatarExtendedInfo::class.java.getDeclaredField("blocks").apply { isAccessible = true }.get(info)
        val transformation = blocks.javaClass.getMethod("getTransformation").invoke(blocks)
        val id = transformation.javaClass.methods.first { it.name.startsWith("getId") && it.parameterCount == 0 }.invoke(transformation)
        return if (flags and TRANSFORMATION_FLAG == 0) -1 else (id as Number).toInt() and 0xFFFF
    }

    private companion object {
        const val OBSERVER = 1
        const val NPC_INDEX = 10
        const val JR1 = 976
        const val JR2 = 977
        const val JR3 = 978
        const val JR4 = 979
        val TRANSFORMATION_FLAG: Int =
            NpcAvatarExtendedInfo::class.java.declaredFields.first { it.name == "TRANSFORMATION" }
                .apply { isAccessible = true }.getInt(null)
    }
}
