package gateway.session

import gateway.cache.Cache
import gateway.config.GatewayConfig
import gateway.down.World as WorldUpdates
import net.rsprot.protocol.message.OutgoingGameMessage
import net.rsprot.protocol.game.outgoing.zone.header.UpdateZonePartialEnclosedV2
import gateway.tsps.TspsPacket
import gateway.tsps.TspsServerPacket
import gateway.tsps.TspsWriter
import io.netty.buffer.PooledByteBufAllocator
import io.netty.buffer.Unpooled
import net.rsprot.compression.HuffmanCodec
import net.rsprot.compression.provider.DefaultHuffmanCodecProvider
import net.rsprot.protocol.game.outgoing.info.Infos
import net.rsprot.protocol.game.outgoing.info.worldentityinfo.WorldEntityInfoV7Packet
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** A boat as tsps sends it (REBUILD_WORLDENTITY then WORLDENTITY_INFO), through rsprot. */
class WorldEntitiesTest {
    private val huffman =
        Cache.open(GatewayConfig.load().cacheDirectory).file(10, "huffman")!!.let {
            DefaultHuffmanCodecProvider(HuffmanCodec.create(Unpooled.wrappedBuffer(it)))
        }
    private val world = EntityWorld(PooledByteBufAllocator.DEFAULT, huffman)
    private val boats = WorldEntities(world) { OBSERVER }
    private val self =
        world.allocPlayer(OBSERVER).apply {
            updateRootCoord(0, DOCK_X, DOCK_Z)
            updateRootBuildAreaCenteredOnPlayer(DOCK_X, DOCK_Z)
            worldEntityInfo.updateRenderDistance(RENDER_DISTANCE)
        }

    @Test
    fun `a boat comes into view with its world, and its deck scene is the template`() {
        boats.onRebuild(TspsPacket(TspsServerPacket.REBUILD_WORLDENTITY, rebuild()))
        boats.onInfo(TspsPacket(TspsServerPacket.WORLDENTITY_INFO, spawn()), 0)

        val added = tick().activeWorlds.single()
        // rsprot takes world ids below 2048; tsps's 3000+ get one of the session's own.
        assertEquals(WORLD to true, added.worldId to added.added)
        assertEquals(BOAT, boats.tspsIndex(WORLD), "the client's world-entity ops name tsps's boat")

        val deck = boats.deck(BOAT)!!
        assertTrue(deck.contains(DECK_ZONE shl 3, DECK_ZONE shl 3) && boats.deckAt((DECK_ZONE shl 3) + 7, DECK_ZONE shl 3) == deck)
        assertNull(boats.deckAt(DOCK_X, DOCK_Z), "the main world is no deck")
        val rebuild = deck.rebuild()
        assertEquals(DECK_ZONE shl 3, rebuild.baseX)
        assertEquals(List(LEVELS) { TEMPLATE_X }, rebuild.zones.filterNotNull().map { it.zoneX })

        // Moved along: still the same world, no longer new.
        boats.onInfo(TspsPacket(TspsServerPacket.WORLDENTITY_INFO, TspsWriter().u8(1).u8(MOVED).position(SPEED, 0).u8(0).body()), 0)
        val moved = tick().activeWorlds.single()
        assertEquals(WORLD to false, moved.worldId to moved.added)

        // Gone.
        boats.onInfo(TspsPacket(TspsServerPacket.WORLDENTITY_INFO, TspsWriter().u8(1).u8(GONE).body()), 0)
        assertEquals(listOf(WORLD), tick().removedWorldIndices)
        assertNull(boats.deck(BOAT))
    }

    @Test
    fun `the client gets the draw mode tsps gave the boat`() {
        for (mode in 0..2) {
            boats.onRebuild(TspsPacket(TspsServerPacket.REBUILD_WORLDENTITY, rebuild()))
            boats.onInfo(TspsPacket(TspsServerPacket.WORLDENTITY_INFO, spawn(drawMode = mode)), 0)
            world.update()
            val packets = self.getPackets()
            val info = packets.rootWorldInfoPackets.worldEntityInfo.getOrNull()!! as WorldEntityInfoV7Packet
            // As the r243 client reads a new boat: no known ones (u8 0), its world (u16), then its draw mode.
            val payload = info.content()
            assertEquals(listOf(0, 0, WORLD, mode), (0..3).map { payload.getUnsignedByte(payload.readerIndex() + it).toInt() })
            info.safeRelease()
            packets.rootWorldInfoPackets.playerInfo.getOrNull()?.safeRelease()
            packets.rootWorldInfoPackets.npcInfo.getOrNull()?.safeRelease()
            packets.activeWorlds.forEach { it.npcInfo.getOrNull()?.safeRelease() }
            boats.onInfo(TspsPacket(TspsServerPacket.WORLDENTITY_INFO, TspsWriter().u8(1).u8(GONE).body()), 0)
            tick()
        }
    }

    @Test
    fun `a retained boat re-added by real build-area visibility gets its full deck locs again`() {
        val baseX = ((DOCK_X ushr 3) - 6) shl 3
        val baseZ = ((DOCK_Z ushr 3) - 6) shl 3
        // An observer can walk to local 87 before the normal edge-88 scene rebuild.
        // A nearby boat stays within tsps's 32-tile view while crossing the client's scene edge.
        self.updateRootCoord(0, baseX + 87, DOCK_Z)
        self.updateRootBuildArea(baseX ushr 3, baseZ ushr 3)
        boats.onRebuild(TspsPacket(TspsServerPacket.REBUILD_WORLDENTITY, rebuild()))
        boats.onInfo(TspsPacket(TspsServerPacket.WORLDENTITY_INFO, spawn((baseX + 100) * 128, DOCK_Z * 128)), 0)
        val sent = ArrayList<OutgoingGameMessage>()
        val updates = WorldUpdates({ sent += it }, deckAt = boats::deckAt)
        val x = (DECK_ZONE shl 3) + 3
        val z = (DECK_ZONE shl 3) + 5
        updates.handle(TspsPacket(TspsServerPacket.LOC_ADD_CHANGE,
            TspsWriter().u16(1234).u16(x).u16(z).u8(1).u8(10 shl 2).body()))
        val first = tick().activeWorlds.single()
        assertTrue(first.added)
        updates.flushDeck(first.worldId, rebuilt = first.added)
        val firstZone = sent.single() as UpdateZonePartialEnclosedV2
        val expected = ByteArray(firstZone.payload.readableBytes()).also { firstZone.payload.getBytes(firstZone.payload.readerIndex(), it) }
        firstZone.payload.release()
        sent.clear()

        // Only an ordinary position delta: no tsps GONE, new scene or fabricated added flag.
        boats.onInfo(TspsPacket(TspsServerPacket.WORLDENTITY_INFO,
            TspsWriter().u8(1).u8(MOVED).position(4 * 128, 0).u8(0).body()), 0)
        val removed = tick()
        assertEquals(listOf(WORLD), removed.removedWorldIndices)
        assertTrue(removed.activeWorlds.isEmpty())
        assertEquals(WORLD, boats.sessionWorld(BOAT), "tsps still knows the same boat")
        updates.dropDeck(WORLD) // GatewaySession's real rsprot-removal path.

        // The observer's next ordinary step causes the normal root-scene recenter.
        self.updateRootCoord(0, baseX + 88, DOCK_Z)
        self.updateRootBuildArea(((baseX + 88) ushr 3) - 6, baseZ ushr 3)
        val readded = tick().activeWorlds.single()
        assertEquals(WORLD, readded.worldId)
        assertTrue(readded.added, "real InfoProtocols must re-add the retained avatar")
        updates.flushDeck(readded.worldId, rebuilt = readded.added)
        assertEquals(1, sent.size, "the rebuilt hull needs its already-consumed deck locs")
        val restored = sent.single() as UpdateZonePartialEnclosedV2
        val actual = ByteArray(restored.payload.readableBytes()).also { restored.payload.getBytes(restored.payload.readerIndex(), it) }
        assertTrue(expected.contentEquals(actual), "re-added world receives the actual encoded deck loc")
        restored.payload.release()
    }

    @Test
    fun `deck replay keeps latest loc slots and removals but never old animations`() {
        boats.onRebuild(TspsPacket(TspsServerPacket.REBUILD_WORLDENTITY, rebuild()))
        val sent = ArrayList<OutgoingGameMessage>()
        val updates = WorldUpdates({ sent += it }, deckAt = boats::deckAt)
        loc(updates, 1234)
        loc(updates, 2222, shape = 0) // A wall and game object at the same tile are separate slots.
        loc(updates, 1235, shape = 11, flags = 3) // Same game-object slot replaces shape 10.
        loc(updates, 4444, offset = 4)
        removeLoc(updates, offset = 4)
        updates.handle(TspsPacket(TspsServerPacket.LOC_ANIM,
            TspsWriter().u16(1235).u16((DECK_ZONE shl 3) + 3).u16((DECK_ZONE shl 3) + 5)
                .u8(1).u8(11 shl 2).u16(100).body()))
        assertTrue(deckBytes(updates, sent).isNotEmpty())
        assertTrue(deckBytes(updates, sent).isEmpty(), "ordinary ticks send only new deltas")
        updates.rebuild(400, 400)
        assertTrue(deckBytes(updates, sent).isEmpty(), "root rebuild alone does not replay a deck")

        val expected = WorldUpdates({ sent += it }, deckAt = boats::deckAt)
        loc(expected, 1235, shape = 11, flags = 3)
        loc(expected, 2222, shape = 0)
        removeLoc(expected, offset = 4)
        val wanted = deckBytes(expected, sent)
        assertEquals(wanted, deckBytes(updates, sent, rebuilt = true), "latest flags, shape and deletion; no animation")
        assertEquals(wanted, deckBytes(updates, sent, rebuilt = true), "replay does not consume persistent state")

        updates.dropDeck(WORLD)
        updates.handle(TspsPacket(TspsServerPacket.LOC_ANIM,
            TspsWriter().u16(1235).u16((DECK_ZONE shl 3) + 3).u16((DECK_ZONE shl 3) + 5)
                .u8(1).u8(11 shl 2).u16(101).body()))
        updates.finishDeckTick() // Not rendered this tick; discard the old effect, retain loc state.
        loc(updates, 9876, shape = 9, flags = 1) // A change while rsprot does not render the retained boat.
        val changed = WorldUpdates({ sent += it }, deckAt = boats::deckAt)
        loc(changed, 9876, shape = 9, flags = 1)
        loc(changed, 2222, shape = 0)
        removeLoc(changed, offset = 4)
        assertEquals(deckBytes(changed, sent), deckBytes(updates, sent, rebuilt = true))
    }

    @Test
    fun `authoritative removal and world id reuse never resurrect old deck locs`() {
        boats.onRebuild(TspsPacket(TspsServerPacket.REBUILD_WORLDENTITY, rebuild()))
        boats.onInfo(TspsPacket(TspsServerPacket.WORLDENTITY_INFO, spawn()), 0)
        tick()
        val sent = ArrayList<OutgoingGameMessage>()
        val updates = WorldUpdates({ sent += it }, deckAt = boats::deckAt)
        loc(updates, 1234)
        deckBytes(updates, sent)
        val gone = boats.onInfo(TspsPacket(TspsServerPacket.WORLDENTITY_INFO,
            TspsWriter().u8(1).u8(GONE).body()), 0)
        assertEquals(listOf(WORLD), gone)
        gone.forEach(updates::forgetDeck) // Same authoritative path as GatewaySession.
        tick()
        updates.forgetDeck(boats.onRebuild(TspsPacket(TspsServerPacket.REBUILD_WORLDENTITY, rebuild())))
        boats.onInfo(TspsPacket(TspsServerPacket.WORLDENTITY_INFO, spawn()), 0)
        val replacement = tick().activeWorlds.single()
        assertEquals(WORLD, replacement.worldId, "the session may recycle the old world id")
        assertTrue(replacement.added)
        assertTrue(deckBytes(updates, sent, rebuilt = replacement.added).isEmpty())
        loc(updates, 5678)
        val latest = deckBytes(updates, sent)
        assertEquals(latest, deckBytes(updates, sent, rebuilt = true))
    }

    @Test
    fun `a replaced deck template clears its old current and pending state`() {
        boats.onRebuild(TspsPacket(TspsServerPacket.REBUILD_WORLDENTITY, rebuild()))
        val sent = ArrayList<OutgoingGameMessage>()
        val updates = WorldUpdates({ sent += it }, deckAt = boats::deckAt)
        loc(updates, 1234)
        deckBytes(updates, sent)
        loc(updates, 5678)
        // Any authoritative REBUILD_WORLDENTITY resets overrides, including hull/config changes.
        updates.forgetDeck(boats.onRebuild(TspsPacket(TspsServerPacket.REBUILD_WORLDENTITY, rebuild())))
        assertTrue(deckBytes(updates, sent, rebuilt = true).isEmpty())
        updates.release()
        assertTrue(deckBytes(updates, sent, rebuilt = true).isEmpty())
    }

    @Test
    fun `different sessions and boat worlds keep independent deck snapshots`() {
        boats.onRebuild(TspsPacket(TspsServerPacket.REBUILD_WORLDENTITY, rebuild()))
        boats.onRebuild(TspsPacket(TspsServerPacket.REBUILD_WORLDENTITY, rebuild(index = BOAT + 1, zone = DECK_ZONE + 2)))
        val otherWorld = boats.sessionWorld(BOAT + 1)!!
        assertTrue(otherWorld != WORLD)
        val sent = ArrayList<OutgoingGameMessage>()
        val first = WorldUpdates({ sent += it }, deckAt = boats::deckAt)
        val second = WorldUpdates({ sent += it }, deckAt = boats::deckAt)
        loc(first, 1234)
        loc(second, 5678)
        loc(first, 9876, zone = DECK_ZONE + 2)
        val firstBoat = deckBytes(first, sent)
        val secondViewer = deckBytes(second, sent)
        val otherBoat = deckBytes(first, sent, worldId = otherWorld)
        assertTrue(firstBoat != secondViewer && firstBoat != otherBoat)
        assertEquals(firstBoat, deckBytes(first, sent, rebuilt = true))
        assertEquals(secondViewer, deckBytes(second, sent, rebuilt = true))
        assertEquals(otherBoat, deckBytes(first, sent, rebuilt = true, worldId = otherWorld))
        first.forgetDeck(WORLD)
        assertEquals(otherBoat, deckBytes(first, sent, rebuilt = true, worldId = otherWorld))
    }

    private fun loc(updates: WorldUpdates, id: Int, shape: Int = 10, flags: Int = 31, offset: Int = 3, zone: Int = DECK_ZONE) {
        updates.handle(TspsPacket(TspsServerPacket.LOC_ADD_CHANGE,
            TspsWriter().u16(id).u16((zone shl 3) + offset).u16((zone shl 3) + 5)
                .u8(1).u8(shape shl 2).u8(flags).body()))
    }

    private fun removeLoc(updates: WorldUpdates, offset: Int) {
        updates.handle(TspsPacket(TspsServerPacket.LOC_DEL,
            TspsWriter().u16((DECK_ZONE shl 3) + offset).u16((DECK_ZONE shl 3) + 5)
                .u8(1).u8(10 shl 2).body()))
    }

    private fun deckBytes(updates: WorldUpdates, sent: MutableList<OutgoingGameMessage>, rebuilt: Boolean = false, worldId: Int = WORLD): List<String> {
        assertTrue(sent.isEmpty())
        updates.flushDeck(worldId, rebuilt)
        val result = sent.map { message ->
            val zone = message as UpdateZonePartialEnclosedV2
            val bytes = ByteArray(zone.payload.readableBytes()).also { zone.payload.getBytes(zone.payload.readerIndex(), it) }
            zone.payload.release()
            "${zone.zoneX},${zone.zoneZ},${zone.level}:" + bytes.joinToString("") { "%02x".format(it) }
        }
        sent.clear()
        return result
    }

    private fun tick(): net.rsprot.protocol.game.outgoing.info.InfoPackets {
        world.update()
        val packets = self.getPackets()
        assertTrue(packets.rootWorldInfoPackets.worldEntityInfo.isSuccess)
        // A boat world rsprot can't take fails its NPC info, which ends the session.
        packets.activeWorlds.forEach { world -> world.npcInfo.exceptionOrNull()?.let { throw it } }
        packets.rootWorldInfoPackets.npcInfo.exceptionOrNull()?.let { throw it }
        packets.rootWorldInfoPackets.worldEntityInfo.getOrNull()!!.safeRelease()
        packets.rootWorldInfoPackets.playerInfo.getOrNull()?.safeRelease()
        packets.rootWorldInfoPackets.npcInfo.getOrNull()?.safeRelease()
        packets.activeWorlds.forEach { it.npcInfo.getOrNull()?.safeRelease() }
        return packets
    }

    /** tsps's encodeRebuildWorldEntity, with one template zone at the scene centre on each level. */
    private fun rebuild(index: Int = BOAT, zone: Int = DECK_ZONE): ByteArray {
        val writer =
            TspsWriter()
                .u16(index)
                .u16(RAFT)
                .u8(DECK_TILES)
                .u8(DECK_TILES)
                .u16(zone)
                .u16(zone)
                .u16(zone)
                .u8(0)
                .u16(zone)
                .u16(1)
                .u8(0)
        val bits = BitWriter()
        for (level in 0 until LEVELS) {
            for (x in 0 until SCENE_ZONES) {
                for (z in 0 until SCENE_ZONES) {
                    val centre = x == SCENE_CENTRE && z == SCENE_CENTRE
                    bits.write(1, if (centre) 1 else 0)
                    if (centre) bits.write(26, (level shl 24) or (TEMPLATE_X shl 14) or (TEMPLATE_Z shl 3))
                }
            }
        }
        return writer.bytes(bits.toByteArray()).bytes(ByteArray(16)).body()
    }

    /** A WORLDENTITY_INFO with no boats yet and the raft as a new one, moored facing north. */
    private fun spawn(x: Int = DOCK_X * 128 + 640, z: Int = DOCK_Z * 128, drawMode: Int = 0): ByteArray =
        TspsWriter().u8(0).u16(BOAT).u8(DECK_TILES).u8(DECK_TILES).u16(RAFT).position(x, z, NORTH).u8(drawMode).u8(0).body()

    /** tsps's writeWorldEntityPosition: flags, then x, y (0), z and angle at their widths. */
    private fun TspsWriter.position(x: Int, z: Int, angle: Int = 0): TspsWriter {
        val values = intArrayOf(x, 0, z, angle)
        fun width(value: Int) = if (value == 0) 0 else if (value in -128..127) 1 else if (value in -32768..32767) 2 else 3
        u8(values.withIndex().sumOf { (index, value) -> width(value) shl (index * 2) })
        for (value in values) {
            when (width(value)) {
                1 -> u8(value)
                2 -> u16(value)
                3 -> i32(value)
            }
        }
        return this
    }

    private class BitWriter {
        private val bytes = java.io.ByteArrayOutputStream()
        private var current = 0
        private var count = 0

        fun write(width: Int, value: Int) {
            for (bit in width - 1 downTo 0) {
                current = (current shl 1) or ((value ushr bit) and 1)
                if (++count == 8) {
                    bytes.write(current)
                    current = 0
                    count = 0
                }
            }
        }

        fun toByteArray(): ByteArray {
            if (count > 0) bytes.write(current shl (8 - count))
            return bytes.toByteArray()
        }
    }

    private companion object {
        const val OBSERVER = 1
        const val BOAT = 3000
        const val WORLD = 1
        const val RAFT = 1
        const val DECK_TILES = 8
        const val DECK_ZONE = 1200
        const val TEMPLATE_X = 480
        const val TEMPLATE_Z = 807
        const val DOCK_X = 3069
        const val DOCK_Z = 2987
        const val NORTH = 1024
        const val SPEED = 32
        const val MOVED = 2
        const val GONE = 0
        const val LEVELS = 4
        const val SCENE_ZONES = 13
        const val SCENE_CENTRE = 6
        const val RENDER_DISTANCE = 40
    }
}
