package gateway.session

import gateway.cache.Cache
import gateway.cache.NpcTypes
import gateway.cache.ObjTypes
import gateway.config.GatewayConfig
import gateway.down.ActorBlock
import gateway.down.PlayerSync
import io.netty.buffer.PooledByteBufAllocator
import io.netty.buffer.Unpooled
import net.rsprot.compression.HuffmanCodec
import net.rsprot.compression.provider.DefaultHuffmanCodecProvider
import net.rsprot.protocol.game.outgoing.info.playerinfo.PlayerAvatarExtendedInfo
import net.rsprot.protocol.internal.game.outgoing.info.shared.extendedinfo.Face
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/**
 * A tick that both drops the player's face target and turns them keeps the turn; a real target on that
 * tick stays the target (Follow, a fighter coming into view). A quest scene places the
 * player and turns them on the tick its talk ends (The Birds and the Wasps' first two cutscenes; live sends
 * the angle alone, local 1002658 t736 and t1124), and OSRS has a single facing block.
 */
class PlayerFacingTest {
    private val cache = Cache.open(GatewayConfig.load().cacheDirectory)
    private val world =
        EntityWorld(
            PooledByteBufAllocator.DEFAULT,
            DefaultHuffmanCodecProvider(HuffmanCodec.create(Unpooled.wrappedBuffer(cache.file(10, "huffman")!!))),
        )
    private val self = world.allocPlayer(SELF)
    private val mirror = EntityMirror(world, ObjTypes(cache), NpcTypes(cache), self, SELF, {})

    @Test
    fun `a face angle on the tick the face target resets wins`() {
        mirror.applyPlayers(frame(), mapOf(SELF to ActorBlock().apply { faceEntity = -1; faceDirection = NORTH }))
        val face = face(self.playerInfo.avatar.extendedInfo)
        assertEquals(Face.Kind.Angle, face.kind)
        assertEquals(NORTH, face.angle)
    }

    @Test
    fun `a real face target on the same tick as an angle stays the target`() {
        mirror.applyPlayers(frame(), mapOf(SELF to ActorBlock().apply { faceEntity = 264; faceDirection = NORTH }))
        assertEquals(Face.Kind.Entity, face(self.playerInfo.avatar.extendedInfo).kind)
    }

    @Test
    fun `an angle alone turns the player`() {
        mirror.applyPlayers(frame(), mapOf(SELF to ActorBlock().apply { faceDirection = NORTH }))
        val face = face(self.playerInfo.avatar.extendedInfo)
        assertEquals(Face.Kind.Angle, face.kind)
        assertEquals(NORTH, face.angle)
    }

    @Test
    fun `a reset alone still resets`() {
        mirror.applyPlayers(frame(), mapOf(SELF to ActorBlock().apply { faceEntity = -1 }))
        assertEquals(Face.Kind.Reset, face(self.playerInfo.avatar.extendedInfo).kind)
    }

    private fun frame() =
        PlayerSync.Frame(SELF, mapOf(SELF to PlayerSync.Tile(3317, 3361, 0)), emptySet(), emptySet(), emptySet(), listOf(SELF), ByteArray(0))

    /** rsprot keeps the block in a private holder; read it the way its encoder does. */
    private fun face(info: PlayerAvatarExtendedInfo): Face {
        val blocks = PlayerAvatarExtendedInfo::class.java.getDeclaredField("blocks").apply { isAccessible = true }.get(info)
        return blocks.javaClass.getMethod("getFace").invoke(blocks) as Face
    }

    private companion object {
        const val SELF = 1
        const val NORTH = 1024
    }
}
