package gateway.session

import gateway.cache.Cache
import gateway.cache.NpcTypes
import gateway.cache.ObjTypes
import gateway.config.GatewayConfig
import gateway.down.PlayerSync
import gateway.down.TspsChatMessage
import io.netty.buffer.PooledByteBufAllocator
import io.netty.buffer.Unpooled
import net.rsprot.compression.HuffmanCodec
import net.rsprot.compression.provider.DefaultHuffmanCodecProvider
import net.rsprot.protocol.game.outgoing.info.playerinfo.PlayerAvatarExtendedInfo
import net.rsprot.protocol.internal.game.outgoing.info.playerinfo.extendedinfo.Chat
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** A speaker's icon reaches the chat block of PLAYER_INFO as the crown type the official client knows. */
class PublicChatCrownTest {
    private val cache = Cache.open(GatewayConfig.load().cacheDirectory)
    private val world =
        EntityWorld(
            PooledByteBufAllocator.DEFAULT,
            DefaultHuffmanCodecProvider(HuffmanCodec.create(Unpooled.wrappedBuffer(cache.file(10, "huffman")!!))),
        )
    private val self = world.allocPlayer(SELF)
    private val mirror = EntityMirror(world, ObjTypes(cache), NpcTypes(cache), self, SELF, {})

    @Test
    fun `public chat carries the crown type of the speaker's icon`() {
        assertEquals(2, crown("<img=1>Player"))
        assertEquals(5, crown("<img=10>Player"))
        assertEquals(7, crown("<img=41>Player"))
        assertEquals(0, crown("<img=128>Player"))
        assertEquals(0, crown("Player"))
    }

    private fun crown(from: String): Int {
        val chat = TspsChatMessage("hi", 2, from, "", SELF)
        mirror.queueChat(SELF, EntityMirror.PublicChat(chat.plainText, chat.modIcon, chat.isAutotyper, chat.style))
        mirror.applyPlayers(
            PlayerSync.Frame(SELF, mapOf(SELF to PlayerSync.Tile(3222, 3218, 0)), emptySet(), emptySet(), emptySet(), listOf(SELF), ByteArray(0)),
            emptyMap(),
        )
        // rsprot keeps the block in a private holder; read it the way its encoder does.
        val info = self.playerInfo.avatar.extendedInfo
        val blocks = PlayerAvatarExtendedInfo::class.java.getDeclaredField("blocks").apply { isAccessible = true }.get(info)
        return (blocks.javaClass.getMethod("getChat").invoke(blocks) as Chat).modicon.toInt()
    }

    private companion object {
        const val SELF = 1
    }
}
