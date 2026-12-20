package gateway.down

import gateway.coverage.DropCounter
import gateway.session.WorldEntities
import gateway.tsps.TspsPacket
import gateway.tsps.TspsServerPacket
import net.rsprot.protocol.game.outgoing.camera.CamLookAtCycles
import net.rsprot.protocol.game.outgoing.camera.CamLookAtV3
import net.rsprot.protocol.game.outgoing.camera.CamMoveToArcV3
import net.rsprot.protocol.game.outgoing.camera.CamMoveToCyclesV3
import net.rsprot.protocol.game.outgoing.camera.CamMoveToV3
import net.rsprot.protocol.game.outgoing.camera.CamReset
import net.rsprot.protocol.game.outgoing.camera.CamRotateBy
import net.rsprot.protocol.game.outgoing.camera.CamRotateToCoordinateV3
import net.rsprot.protocol.game.outgoing.camera.CamShake
import net.rsprot.protocol.game.outgoing.camera.CamSkybox
import net.rsprot.protocol.game.outgoing.camera.CamTargetV3
import net.rsprot.protocol.game.outgoing.camera.CamUnlock
import net.rsprot.protocol.game.outgoing.misc.client.HideNpcOps
import net.rsprot.protocol.game.outgoing.misc.client.HideObjOps
import net.rsprot.protocol.game.outgoing.misc.client.HintArrow
import net.rsprot.protocol.game.outgoing.misc.client.ResetInteractionMode
import net.rsprot.protocol.game.outgoing.misc.client.SetInteractionMode
import net.rsprot.protocol.game.outgoing.misc.client.UpdateRebootTimerV2
import net.rsprot.protocol.game.outgoing.misc.client.UrlOpen
import net.rsprot.protocol.game.outgoing.sound.MidiJingle
import net.rsprot.protocol.game.outgoing.sound.MidiSongV2
import net.rsprot.protocol.game.outgoing.sound.SynthSound
import net.rsprot.protocol.game.outgoing.specific.LocAnimSpecific
import net.rsprot.protocol.game.outgoing.specific.MapAnimSpecific
import net.rsprot.protocol.game.outgoing.specific.ProjAnimSpecificV5
import net.rsprot.protocol.api.util.ZonePartialEnclosedCacheBuffer
import net.rsprot.protocol.common.client.OldSchoolClientType
import net.rsprot.protocol.game.outgoing.zone.header.UpdateZoneFullFollowsV2
import net.rsprot.protocol.game.outgoing.zone.header.UpdateZonePartialEnclosedV2
import net.rsprot.protocol.message.ZoneProt
import net.rsprot.protocol.game.outgoing.zone.payload.LocAddChangeV4
import net.rsprot.protocol.game.outgoing.zone.payload.LocAnim
import net.rsprot.protocol.game.outgoing.zone.payload.LocDel
import net.rsprot.protocol.game.outgoing.zone.payload.SoundAreaV2
import net.rsprot.protocol.message.OutgoingGameMessage
import net.rsprot.protocol.internal.game.outgoing.info.CoordGrid

/**
 * The world around the player: locs, tile effects, sound, music, camera and hints.
 *
 * tsps sends loc changes and area sounds with absolute tiles; OSRS puts them in a zone, so
 * they're gathered per zone of the build area and sent enclosed at the end of the tick.
 */
class World(
    private val send: (OutgoingGameMessage) -> Unit,
    /** The boat deck a tile is on: its updates go to that boat's world, relative to the deck. */
    private val deckAt: (Int, Int) -> WorldEntities.Deck? = { _, _ -> null },
    /** The session's world id for a boat tsps names by its index (3000+), or null. */
    private val boatWorld: (Int) -> Int? = { null },
) {
    private var sceneX = 0
    private var sceneZ = 0

    /** This tick's zone payloads, by zone; revision 241 only takes some of them enclosed. */
    private val pending = LinkedHashMap<Triple<Int, Int, Int>, MutableList<ZoneProt>>()

    /** Boat decks' zone payloads, by boat, kept until the client has that boat's world. */
    private val pendingDecks = HashMap<Int, LinkedHashMap<Triple<Int, Int, Int>, MutableList<ZoneProt>>>()

    // Current loc overrides survive rsprot-only high-resolution removal. A re-added world
    // is rebuilt from its template, so it needs these again even when tsps kept the boat.
    private data class DeckLocSlot(val x: Int, val z: Int, val level: Int, val layer: Int)
    private val deckLocs = HashMap<Int, LinkedHashMap<DeckLocSlot, ZoneProt>>()
    private val zoneBuffers = ZonePartialEnclosedCacheBuffer(listOf(OldSchoolClientType.DESKTOP))

    /** Absolute zones (south-west tile, level) of the root scene the client got loc changes in. */
    private val changedZones = HashSet<Triple<Int, Int, Int>>()

    /** Sends this tick's zone updates, one UPDATE_ZONE_PARTIAL_ENCLOSED per zone. */
    fun flushZones() {
        for ((zone, payloads) in pending) {
            val (zoneX, zoneZ, level) = zone
            if (payloads.any { it is LocAddChangeV4 || it is LocDel }) changedZones += Triple(sceneX + zoneX, sceneZ + zoneZ, level)
        }
        flush(pending)
    }

    /** Sends a boat's deck updates; the boat's world must be the active one. */
    fun flushDeck(worldId: Int, rebuilt: Boolean = false) {
        val pending = pendingDecks.remove(worldId)
        if (!rebuilt) {
            pending?.let(::flush)
            return
        }
        val replay = LinkedHashMap<Triple<Int, Int, Int>, MutableList<ZoneProt>>()
        for ((slot, payload) in deckLocs[worldId].orEmpty()) {
            replay.getOrPut(Triple(slot.x and 7.inv(), slot.z and 7.inv(), slot.level)) { ArrayList() } += payload
        }
        // Current loc state already includes this tick's changes. Effects remain one-shot.
        pending?.forEach { (zone, payloads) ->
            val effects = payloads.filterNot { it is LocAddChangeV4 || it is LocDel }
            if (effects.isNotEmpty()) replay.getOrPut(zone) { ArrayList() }.addAll(effects)
        }
        flush(replay)
    }

    /** rsprot no longer renders the boat; tsps may still keep its avatar and locs. */
    fun dropDeck(worldId: Int) {
        pendingDecks.remove(worldId)
    }

    /** Effects for worlds not rendered this tick must not play later when they re-enter view. */
    fun finishDeckTick() {
        pendingDecks.clear()
    }

    /** An authoritative tsps removal or replacement invalidates the old deck completely. */
    fun forgetDeck(worldId: Int) {
        pendingDecks.remove(worldId)
        deckLocs.remove(worldId)
    }

    fun release() {
        pending.clear()
        pendingDecks.clear()
        deckLocs.clear()
        changedZones.clear()
        zoneBuffers.releaseBuffers()
    }

    private fun flush(zones: MutableMap<Triple<Int, Int, Int>, MutableList<ZoneProt>>) {
        for ((zone, payloads) in zones) {
            val (zoneX, zoneZ, level) = zone
            val payload = zoneBuffers.computeZoneForClient(OldSchoolClientType.DESKTOP, payloads)
            send(UpdateZonePartialEnclosedV2(zoneX, zoneZ, level, payload))
        }
        zones.clear()
        zoneBuffers.releaseBuffers()
    }

    /**
     * Resets the zones whose template the coming REBUILD_REGION replaces, before it is sent and
     * while the old template is still loaded. The official client keeps the loc changes still
     * inside the scene and puts them back after it loads, so a loc tsps no longer sends would
     * stay: a removed room's furniture or a moved POH chair stood until the player left the house
     * (#4083). UPDATE_ZONE_FULL_FOLLOWS reverts a zone's loc changes to the original locs stored
     * when each change was first sent (from the old template) and clears its objs (the ground
     * items are sent again after the rebuild).
     *
     * A changed-template zone must be reset before the new scene loads: resetting it after the
     * rebuild would restore the old template's originals over the new template, hiding the new
     * room's hotspots (issue #8183, the outdoor menagerie) until another rebuild. Zones whose
     * template is unchanged stay in [changedZones] and are reset after the rebuild by [rebuild].
     */
    fun resetChangedTemplates(changedTemplateAt: (x: Int, z: Int, level: Int) -> Boolean) {
        val zones = changedZones.iterator()
        while (zones.hasNext()) {
            val (x, z, level) = zones.next()
            if (changedTemplateAt(x shr 3, z shr 3, level)) {
                if (inScene(x, z)) send(UpdateZoneFullFollowsV2(x - sceneX, z - sceneZ, level))
                zones.remove()
            }
        }
    }

    /**
     * A new scene centred on zone [zoneX], [zoneZ]. With [replayed] (an instance's REBUILD_REGION),
     * tsps sends every loc change the new scene still has again, as the browser client forgets
     * them all. The official client keeps the ones still inside the scene and puts them back
     * after it loads, so [rebuild] resets the remaining changed zones after the new scene loads:
     * a zone whose template was replaced must already have been reset by [resetChangedTemplates]
     * before the rebuild. A REBUILD_NORMAL resets nothing: the browser keeps its loc changes
     * across one too.
     */
    fun rebuild(zoneX: Int, zoneZ: Int, replayed: Boolean = false) {
        // Updates for the old scene would land on the wrong zones of the new one.
        pending.clear()
        sceneX = (zoneX - SCENE_RADIUS_ZONES) shl 3
        sceneZ = (zoneZ - SCENE_RADIUS_ZONES) shl 3
        // The client drops the loc changes the new scene doesn't cover.
        changedZones.removeIf { (x, z) -> !inScene(x, z) }
        if (!replayed) return
        for ((x, z, level) in changedZones) send(UpdateZoneFullFollowsV2(x - sceneX, z - sceneZ, level))
        changedZones.clear()
    }

    fun handle(packet: TspsPacket): Boolean {
        val reader = packet.reader()
        when (packet.opcode) {
            TspsServerPacket.LOC_ADD_CHANGE -> {
                val id = reader.u16()
                val x = reader.u16()
                val z = reader.u16()
                val level = reader.u8()
                val shapeRotation = reader.u8()
                val ops = if (reader.remaining > 0) reader.u8().toByte() else ALL_OPS
                zone(x, z, level, LocAddChangeV4(id, x and 7, z and 7, shapeRotation ushr 2, shapeRotation and 3, ops))
            }
            TspsServerPacket.LOC_DEL -> {
                val x = reader.u16()
                val z = reader.u16()
                val level = reader.u8()
                val shapeRotation = reader.u8()
                zone(x, z, level, LocDel(x and 7, z and 7, shapeRotation ushr 2, shapeRotation and 3))
            }
            TspsServerPacket.LOC_ANIM -> {
                reader.u16() // loc id: the client animates whatever is on the tile
                val x = reader.u16()
                val z = reader.u16()
                val level = reader.u8()
                val shapeRotation = reader.u8()
                val anim = reader.u16()
                when {
                    // A boat's sails and helm: in that boat's world, as its locs are.
                    deckAt(x, z) != null -> zone(x, z, level, LocAnim(anim, x and 7, z and 7, shapeRotation ushr 2, shapeRotation and 3))
                    inScene(x, z) -> send(LocAnimSpecific(anim, x - sceneX, z - sceneZ, shapeRotation ushr 2, shapeRotation and 3))
                }
            }
            // Revision 242's client reads LOC_MERGE and discards its 14 bytes: merging a player into a loc
            // no longer exists there (none in the live 242 captures), so the merge is counted and dropped.
            TspsServerPacket.LOC_MERGE -> DropCounter.down(packet.opcode)
            TspsServerPacket.SPOT_ANIM -> {
                val id = reader.u16()
                if (reader.u8() != TILE_TARGET) {
                    DropCounter.down(packet.opcode)
                } else {
                    val x = reader.u16()
                    val z = reader.u16()
                    reader.u8()
                    val height = reader.u8()
                    val delay = reader.u16()
                    if (inScene(x, z)) send(MapAnimSpecific(id, delay, height, x - sceneX, z - sceneZ))
                }
            }
            TspsServerPacket.SOUND -> {
                val id = reader.u16()
                val positioned = reader.u8() != 0
                val x = if (positioned) reader.u16() else 0
                val z = if (positioned) reader.u16() else 0
                val level = if (positioned) reader.u8() else 0
                val loops = reader.u8()
                val delay = reader.u16()
                val radius = reader.u8()
                val attenuation = reader.u8()
                if (positioned) {
                    zone(x, z, level, SoundAreaV2(id, delay.coerceAtMost(MAX_BYTE), loops, radius, attenuation, x and 7, z and 7))
                } else {
                    send(SynthSound(id, loops, delay))
                }
            }
            TspsServerPacket.PLAY_JINGLE -> {
                // The server's 24-bit length field is written high, low, middle (ClientProtocol's
                // encodePlayJingle); dropping it left every jingle without live's length (the
                // Colosseum's victory jingle is 4,671ms).
                val id = reader.u16()
                val high = reader.u8()
                val low = reader.u8()
                val middle = reader.u8()
                send(MidiJingle(id, (high shl 16) or (middle shl 8) or low))
            }
            TspsServerPacket.PLAY_SONG -> send(MidiSongV2(reader.u16(), reader.u16(), reader.u16(), reader.u16(), reader.u16()))
            TspsServerPacket.HINT_ARROW -> {
                val type = reader.u8()
                val a = reader.u16()
                val b = reader.u16()
                val c = reader.u8()
                val d = reader.u8()
                send(
                    HintArrow(
                        when (type) {
                            HINT_NPC -> HintArrow.NpcHintArrow(a)
                            HINT_TILE -> HintArrow.TileHintArrow(a, b, c, (d ushr 2) and 7)
                            HINT_PLAYER -> HintArrow.PlayerHintArrow(a)
                            HINT_WORLD_ENTITY -> boatWorld(a)?.let { HintArrow.WorldEntityHintArrow(it, c) } ?: HintArrow.ResetHintArrow
                            else -> HintArrow.ResetHintArrow
                        },
                    ),
                )
            }
            TspsServerPacket.SET_INTERACTION_MODE -> {
                val world = world(reader.s16())
                val tiles = reader.u8()
                val entities = reader.u8()
                if (world != null) send(SetInteractionMode(world, tiles, entities)) else DropCounter.down(packet.opcode)
            }
            TspsServerPacket.RESET_INTERACTION_MODE ->
                world(reader.s16())?.let { send(ResetInteractionMode(it)) } ?: DropCounter.down(packet.opcode)
            TspsServerPacket.HIDE_NPC_OPS -> send(HideNpcOps(reader.u8() != 0))
            TspsServerPacket.HIDE_OBJ_OPS -> send(HideObjOps(reader.u8() != 0))
            TspsServerPacket.SYSTEM_UPDATE -> {
                val centis = reader.i32()
                send(UpdateRebootTimerV2(centis / CENTIS_PER_TICK, UpdateRebootTimerV2.IgnoreUpdateMessage))
            }
            TspsServerPacket.URL_OPEN -> send(UrlOpen(reader.string()))
            TspsServerPacket.CAMERA_CONTROL -> camera(packet)
            TspsServerPacket.PROJECTILES -> repeat(reader.u16()) { projectile(reader) }
            else -> return false
        }
        return true
    }

    /** CAMERA_CONTROL: a sub-type byte, then that camera command (ClientProtocol.ts `encodeCamera*`). */
    private fun camera(packet: TspsPacket) {
        val reader = packet.reader()
        when (val sub = reader.u8()) {
            CAM_RESET -> send(CamReset)
            CAM_MOVE_TO, CAM_LOOK_AT -> {
                val x = reader.u16()
                val z = reader.u16()
                val height = reader.s16()
                val animated = reader.u8() != 0
                val (rate, rate2) = if (animated) ANIMATED_RATES else INSTANT_RATES
                send(if (sub == CAM_MOVE_TO) CamMoveToV3(x, z, height, rate, rate2, false) else CamLookAtV3(x, z, height, rate, rate2, false))
            }
            CAM_MOVE_TO + CAPTURED, CAM_LOOK_AT + CAPTURED -> {
                val x = reader.u16()
                val z = reader.u16()
                val height = reader.s16()
                val rate = reader.u8()
                val rate2 = reader.u8()
                val relative = reader.u8() and 1 != 0
                send(if (sub == CAM_MOVE_TO + CAPTURED) CamMoveToV3(x, z, height, rate, rate2, relative) else CamLookAtV3(x, z, height, rate, rate2, relative))
            }
            CAM_MOVE_TO + TIMED, CAM_LOOK_AT + TIMED -> {
                val x = reader.u16()
                val z = reader.u16()
                val height = reader.s16()
                val cycles = reader.u16()
                val easing = EASINGS[reader.u8()]
                val flags = reader.u8()
                val relative = flags and 1 != 0
                // tsps's trackTarget flag (4) has no OSRS form.
                send(
                    if (sub == CAM_MOVE_TO + TIMED) {
                        CamMoveToCyclesV3(x, z, height, cycles, flags and 2 != 0, easing, relative)
                    } else {
                        CamLookAtCycles(x, z, height, cycles, easing, relative)
                    },
                )
            }
            CAM_SHAKE -> send(CamShake(reader.u8(), reader.u16().coerceAtMost(MAX_BYTE), reader.u16().coerceAtMost(MAX_BYTE), reader.u16().coerceAtMost(MAX_BYTE)))
            CAM_UNLOCK -> send(CamUnlock(reader.u8() != 0))
            CAM_SKYBOX -> send(CamSkybox(reader.i32()))
            CAM_ROTATE_BY -> send(CamRotateBy(reader.s16(), reader.s16(), reader.u16(), EASINGS[reader.u8()]))
            CAM_ROTATE_COORDINATE -> {
                val rotation = CamRotateToCoordinateV3(reader.u16(), reader.u16(), reader.s16(), reader.u16(), EASINGS[reader.u8()], false, false)
                reader.u8() // Reserved flags; absolute height and fixed angular endpoints.
                send(rotation)
            }
            CAM_ARC -> {
                val centreX = reader.u16()
                val centreZ = reader.u16()
                val x = reader.u16()
                val z = reader.u16()
                val height = reader.s16()
                val cycles = reader.u16()
                val easing = EASINGS[reader.u8()]
                val flags = reader.u8()
                send(CamMoveToArcV3(centreX, centreZ, x, z, height, cycles, flags and 2 != 0, easing, false))
            }
            CAM_TARGET -> {
                when (reader.u8()) {
                    TARGET_TILE -> send(CamTargetV3(CamTargetV3.CoordGridTarget(tile(reader))))
                    TARGET_PLAYER -> send(CamTargetV3(CamTargetV3.PlayerCamTarget(reader.u16())))
                    TARGET_NPC -> send(CamTargetV3(CamTargetV3.NpcCamTarget(reader.u16())))
                    TARGET_WORLD_ENTITY ->
                        boatWorld(reader.u16())?.let { send(CamTargetV3(CamTargetV3.WorldEntityTarget(it))) } ?: DropCounter.down(packet.opcode)
                    // A tile glide has no OSRS form; the target tile is the nearest thing.
                    else -> send(CamTargetV3(CamTargetV3.CoordGridTarget(tile(reader))))
                }
            }
            else -> DropCounter.down(TspsServerPacket.CAMERA_CONTROL)
        }
    }

    /** One `encodeProjectiles` entry: absolute tiles, heights already ×4, cycles, and the actors it's locked to. */
    private fun projectile(reader: gateway.tsps.TspsReader) {
        val id = reader.u16()
        val startX = reader.u16()
        val startZ = reader.u16()
        val startLevel = reader.u8()
        val startHeight = reader.u16()
        val endX = reader.u16()
        val endZ = reader.u16()
        val endLevel = reader.u8()
        val endHeight = reader.u16()
        val slope = reader.u8()
        val progress = reader.u16()
        val startCycle = reader.u16()
        val endCycle = reader.u16()
        val source = actor(reader.u8(), reader.u16())
        val target = actor(reader.u8(), reader.u16())
        send(
            ProjAnimSpecificV5(
                id, startHeight, endHeight, startCycle, endCycle, slope, progress,
                CoordGrid(startLevel, startX, startZ), source, CoordGrid(endLevel, endX, endZ), target,
            ),
        )
    }

    /** rsprot's actor lock: a player is -(index + 1), an NPC index + 1, nothing 0. */
    private fun actor(kind: Int, index: Int) =
        when (kind) {
            ACTOR_PLAYER -> -(index + 1)
            ACTOR_NPC -> index + 1
            else -> 0
        }

    private fun tile(reader: gateway.tsps.TspsReader): CoordGrid {
        val x = reader.u16()
        val z = reader.u16()
        return CoordGrid(reader.u8() and 3, x, z)
    }

    /**
     * A world id tsps names: negative ones (the root world, the current one) are the client's
     * own; a boat is renumbered to the session's world for it, or null when the client hasn't it.
     */
    private fun world(id: Int): Int? = if (id < 0) id else boatWorld(id)

    private fun zone(x: Int, z: Int, level: Int, payload: ZoneProt) {
        val deck = deckAt(x, z)
        if (deck != null) {
            val shape = when (payload) {
                is LocAddChangeV4 -> payload.shape
                is LocDel -> payload.shape
                else -> null
            }
            if (shape != null) {
                // OSRS loc slots: wall 0-3, wall decoration 4-8, game object 9-21, ground 22.
                val layer = when (shape) { in 0..3 -> 0; in 4..8 -> 1; 22 -> 3; else -> 2 }
                val slot = DeckLocSlot(x - deck.baseX, z - deck.baseZ, level, layer)
                deckLocs.getOrPut(deck.worldId) { LinkedHashMap() }[slot] = payload
            }
            val zones = pendingDecks.getOrPut(deck.worldId) { LinkedHashMap() }
            zones.getOrPut(Triple((x - deck.baseX) and 7.inv(), (z - deck.baseZ) and 7.inv(), level)) { ArrayList() } += payload
            return
        }
        if (!inScene(x, z)) return
        pending.getOrPut(Triple((x - sceneX) and 7.inv(), (z - sceneZ) and 7.inv(), level)) { ArrayList() } += payload
    }

    private fun inScene(x: Int, z: Int) = x - sceneX in 0 until SCENE_SIZE && z - sceneZ in 0 until SCENE_SIZE

    private companion object {
        const val SCENE_RADIUS_ZONES = 6
        const val SCENE_SIZE = 104
        const val ALL_OPS: Byte = 0x1F
        const val MAX_BYTE = 255
        const val TILE_TARGET = 2
        const val CENTIS_PER_TICK = 60

        const val ACTOR_PLAYER = 1
        const val ACTOR_NPC = 2

        const val HINT_NPC = 1
        const val HINT_TILE = 2
        const val HINT_PLAYER = 3
        const val HINT_WORLD_ENTITY = 4

        const val CAM_RESET = 0
        const val CAM_MOVE_TO = 1
        const val CAM_LOOK_AT = 2
        const val CAM_SHAKE = 3
        const val CAPTURED = 3
        const val CAM_UNLOCK = 6
        const val TIMED = 7
        const val CAM_ROTATE_BY = 10
        const val CAM_ARC = 11
        const val CAM_TARGET = 12
        const val CAM_ROTATE_COORDINATE = 13
        const val CAM_SKYBOX = 14
        const val TARGET_TILE = 0
        const val TARGET_PLAYER = 1
        const val TARGET_NPC = 2
        const val TARGET_WORLD_ENTITY = 3

        /** OSRS's camera rates: 100+ snaps; tsps's plain "animated" uses a gentle default. */
        val INSTANT_RATES = 100 to 100
        val ANIMATED_RATES = 2 to 10

        /** tsps's CAMERA_EASINGS order (linear, ease in-out sine, ease out cubic, ease out sine, ease in sine) as OSRS easing ids. */
        val EASINGS = intArrayOf(0, 3, 8, 2, 1)
    }
}
