import { CrossFloor } from "../game/CrossFloor";
import { RemoteView } from "../game/RemoteView";
import { NpcSpecificEffects } from "./NpcSpecificEffects";
import type { NPC } from "../game/entity/impl/npc/NPC";
import { PluginManager } from "../plugins/PluginManager";
import { MAX_GAME_MESSAGE_BYTES } from "./BinaryChannel";
import { BoatManager } from "../game/content/sailing/BoatManager";
import { TemplatedInstanceArea, encodeIdentityScene } from "../game/model/areas/impl/TemplatedInstanceArea";
import { SharedAppearances } from "./SharedAppearances";
import { WorldEntitySync } from "../game/content/sailing/WorldEntitySync";
import { Packet } from "./packet/Packet";
import { PacketBuilder } from "./packet/PacketBuilder";
import { NetworkConstants } from "./NetworkConstants";
import type { Player } from "../game/entity/impl/player/Player";
import type { NpcExactMove } from "../game/entity/impl/npc/NPC";
import { Location } from "../game/model/Location";
import { Direction } from "../game/model/Direction";
import { Appearance } from "../game/model/Appearance";
import { Flag } from "../game/model/Flag";
import {
  createNpcSyncState,
  createPlayerSyncState,
  ActorUpdateView,
  encodePlayerAppearance,
  encodeInitialPlayerSync,
  encodeLogoutResponse,
  encodeHideNpcOps,
  encodeHideObjOps,
  encodeWalkInteractionMode,
  encodeNpcSync,
  encodePlaySong,
  encodePlayerSync,
  encodeRebuildNormal,
  encodeTick,
  ForcedMovementView,
  GraphicView,
  NpcSyncState,
  NpcView,
  PlayerAppearance,
  PlayerSyncState,
  PlayerView,
  SONG_FADE_DEFAULTS,
  SONG_NO_FADES,
  SongFades,
} from "./protocol/ClientProtocol";
import { ServerPacketId } from "./protocol/ServerPackets";
import { Music } from "../game/Music";
import { Skill } from "../game/model/Skill";
import { HitMask } from "../game/content/combat/hit/HitMask";
import { ServerPerf } from "../util/ServerPerf";
import { ObjectManager } from "../game/entity/impl/object/ObjectManager";
import { MapRegionReplacementManager } from "../game/collision/MapRegionReplacementManager";
import { CacheDefinitions } from "../game/cache/CacheDefinitions";
import { CachePipeline } from "../game/cache/CachePipeline";
import { GameConstants } from "../game/GameConstants";
import type { PrivateArea } from "../game/model/areas/impl/PrivateArea";

/** A finished area track fades out into silence. */
const MUSIC_END_FADES: SongFades = { fadeOutDelay: 0, fadeOutSpeed: 20, fadeInDelay: 0, fadeInSpeed: 0 };
/** Silence fades the last song out, in a silent area or from a plugin (rsprox 227/00563, 228/02189, 234/03284, 227/910640). */
const SILENCE_FADES: SongFades = { fadeOutDelay: 0, fadeOutSpeed: 50, fadeInDelay: 0, fadeInSpeed: 0 };
const NO_TRACKS: readonly number[] = [];

const mapSquare = (tile: Location): number => ((tile.getX() >> 6) << 8) | (tile.getY() >> 6);

function sameTracks(a: readonly number[], b: readonly number[] | undefined): boolean {
  return b !== undefined && a.length === b.length && a.every((track, i) => track === b[i]);
}

type SessionChannel = {
  kind?: string;
  binaryTransport?: boolean;
  bufferedAmount?: number;
  close?: (code?: number, reason?: string) => void;
  connected?: boolean;
  disconnect?: () => void;
  emit?: (event: string, payload: Packet) => void;
  on?: (event: string, handler: (data: unknown) => void) => void;
  readyState?: number;
  removeAllListeners?: (event?: string) => void;
  send?: (payload: Buffer) => void;
  isOpen?: (() => boolean) | boolean;
};

const OUTBOUND_BACKPRESSURE_LOG_COOLDOWN_MS = 5000;
const NETWORK_PERF_LOG_INTERVAL_MS = 10000;
const WS_CLOSE_BACKPRESSURE = 1013;
const WS_CLOSE_SEND_FAILURE = 1011;

/** The centre zone of a 104-tile scene whose base (8-aligned, in tiles) is `sceneBase`. */
export function sceneCentreZone(sceneBase: number): number {
  return (sceneBase >> 3) + 6;
}

/**
 * The map rebuild a changed scene needs: `region` draws a templated instance from its palette,
 * `normal` the cache map. A plain private area is drawn from the cache map without one, unless
 * the client is leaving a templated instance: it stays in instance mode until a `normal`
 * rebuild arrives, and would otherwise show nothing at the new tile.
 */
function drawnAsInstance(area: PrivateArea | null): boolean {
  return area instanceof TemplatedInstanceArea || (area?.identityInstanceRegions?.()?.length ?? 0) > 0;
}

/** Most players, and most NPCs, a recorded update holds (one byte counts them). */
const MAX_RECORDED_ACTORS = 250;

export function sceneRebuildFor(
  area: PrivateArea | null,
  replayedArea: PrivateArea | null,
  sceneChanged: boolean,
): "region" | "normal" | null {
  if (!sceneChanged) return null;
  if (drawnAsInstance(area)) return "region";
  if (area == null || drawnAsInstance(replayedArea)) return "normal";
  return null;
}

/** The world-list type bit of a skill total world (RuneLite `WorldType.SKILL_TOTAL`). */
export const SKILL_TOTAL_WORLD_FLAG = 1 << 7;

/**
 * Appearance's skill level. The client's right-click shows "(skill-N)" for a non-zero value and
 * "(level-N)", the combat level, for 0; only a skill total world shows total levels.
 */
export function appearanceSkillLevel(player: Player): number {
  return (GameConstants.WORLD_TYPE.flags & SKILL_TOTAL_WORLD_FLAG) !== 0 ? player.getSkillManager().getTotalLevel() : 0;
}

/**
 * The world clicks waiting for the player's turn: `kind`, the last of them, a walk click or a click
 * with a red X (an NPC, an object, a ground item, a player, an item or spell used on one); `npc`, the
 * NPC the last NPC click among them that gets to its NPC is on, if any.
 */
export type QueuedWorldClick = { kind: "walk" | "interaction"; npc?: NPC };

/** Gets every frame a session is sent; `onRestart` says its stream starts again, as at a login, on this new session. */
export type FrameTap = ((frame: Buffer) => void) & { onRestart?: (session: PlayerSession) => void };

/** A stream of this player's world for one extra client: its own encoders, whatever the other streams were sent. */
type ClientStream = { playerSync?: PlayerSyncState; npcSync: NpcSyncState; viewer: object; appearanceSent?: boolean };

/**
 * Records what this player's client is sent (net/ClientRecorder.ts). `onStart` comes before each start of the stream: the first
 * one, and again when the player gets another session; `onTickEnd` after all that a tick sent. `radius` is how far players and
 * NPCs are recorded, however far the player's own client sees; null records what the client sees.
 */
export type ClientRecording = {
  onStart: () => void; onFrame: (frame: Buffer) => void; onTickEnd: (tick: number) => void; radius: number | null;
};

export class PlayerSession {
  /**
   * The interacting-entity field (24 bits in npc/player info) marks a player by adding this to
   * its index, as OSRS does. NPC indices run to 65534, so the marker sits above them; the client
   * decodes it with the same offset (client/rs/interaction/InteractionIndex.ts).
   */
  public static readonly PLAYER_INTERACTION_OFFSET = 0x10000;
  /**
   * Player attribute: while true the area music does not follow the player into a new area, so a
   * plugin can stage a scene whose song goes out a tick after the rebuild (the Maggot King's entry
   * and exit). Plugins read the key from here; releasing it lets the area change through as usual.
   */
  public static readonly MUSIC_HOLD_ATTRIBUTE = "music:hold";
  /** HitsplatID DAMAGE_MAX_ME and its yellow twin: the client swaps them for the ordinary splat by varbit 14196. */
  private static readonly DAMAGE_MAX_ME = 43;
  private static readonly DAMAGE_MAX_ME_YELLOW = 46;
  /**
   * The max hit twin of a splat the content chose, which `getSplatType` would otherwise send as it
   * is. The client's own pairs: 16/43 (damage me) and 18/44 (a shield, so the Tombs' Kephri).
   */
  private static readonly MAX_HIT_SPLAT_VARIANTS = new Map<number, number>([[18, 44]]);
  /** settings_hitsplat_threshold: max hits below it keep the ordinary splat. */
  private static readonly MAX_HIT_THRESHOLD_VARBIT = 14195;
  private channel: SessionChannel;
  private pendingPackets: Buffer[] = [];
  private pendingPacketBytes = 0;
  private packetFlushScheduled = false;
  protected player?: Player;
  private lastBackpressureLogAt = 0;
  private networkPerfStartedAt = Date.now();
  private networkPerfBytes = 0;
  private networkPerfMaxBufferedBytes = 0;
  private sceneBaseX = -1;
  private sceneBaseY = -1;
  private replayedSceneBaseX = -1;
  private replayedSceneBaseY = -1;
  private replayedSceneLevel = -1;
  private replayedPrivateArea: PrivateArea | null = null;
  /** Whether the base the client was last given was one its area pins (see `PrivateArea.pinnedSceneBase`). */
  private replayedScenePinned = false;
  private replayedSceneVersion = 0;
  protected hasReplayedScene = false;
  /** Sent by announceMapRegions, so the next scene change leaves them out. */
  private announcedRegionIds: number[] = [];
  private playerSyncState?: PlayerSyncState;
  private npcSyncState: NpcSyncState = createNpcSyncState();
  private readonly npcSpecificEffects = new NpcSpecificEffects();

  public queueNpcSpecificEffect(npc: NPC, packet: Buffer): void {
    if (this.player && this.isBinaryChannelOpen()) this.npcSpecificEffects.queue(npc, packet);
  }
  /** The appearance last sent for each player seen. Weak: a session must not keep players who have left the world. */
  private appearanceCache = new WeakMap<Player, Buffer>();
  /** The music area the player was last in, as its track list; undefined before the first flush. */
  private lastMusicArea?: readonly number[];
  private lastMusicTrack = -1;
  /** The last song sent to the client, a scene's silence under a jingle included; silence before the first. */
  private lastSongSent: number = Music.SILENCE_TRACK;
  /** Whether the client plays no song: silence was the last one sent, and no jingle has brought a track back since. */
  private songSilent = true;
  /** The last song sent that was not silence, -1 for none. */
  private lastAudibleSong = -1;
  /** How many songs and silences the client was sent: it tells whether another came in between. */
  private songsSent = 0;
  /** The tick by which the track sent with a jingle over silence plays again, or -1. */
  private resumedTrackAt = -1;
  private lastMusicMode = -1;
  private lastResolvedMusicTracks?: readonly number[];
  /** The tick the playing area track ends on, or -1. */
  private musicTrackEndsAt = -1;
  /** The tick the last song sent ends on, the session's current track or not, or -1. */
  private sentSongEndsAt = -1;
  /** The tick the jingle over the current track ends on, or -1. */
  private jingleEndsAt = -1;
  /** The tick the next area track starts on, after the one that ended, or -1. */
  private musicNextTrackAt = -1;
  /** The area track that just ended, which the next pick skips; -1 otherwise. */
  private musicEndedTrack = -1;
  private musicTick = 0;
  /**
   * The tick a song sent now goes out on. Plugins and clicks send theirs before that tick's flush, when `musicTick` is
   * still the tick before; the flush sends its own on the tick itself.
   */
  private songTick = 0;
  private startingAreaTrack = false;
  /** Whether `holdAreaMusicForWindow` keeps the next area's music waiting. */
  private musicWaitsForWindow = false;
  /** The area tracks last unlocked while they waited for that. */
  private tracksUnlockedInWait: readonly number[] = NO_TRACKS;

  /** The selected track last started, or -1: what a jingle resumes. */
  public getCurrentMusicTrack(): number {
    return this.lastMusicTrack;
  }

  public setCurrentMusicTrack(trackId: number): void {
    this.lastMusicTrack = trackId;
  }

  /** What the client was last sent, by the area or by a plugin (a boss fight, a scene): a song, or `Music.SILENCE_TRACK`. */
  public getSentSong(): number {
    return this.songSilent ? Music.SILENCE_TRACK : this.lastAudibleSong;
  }

  /** Changes with every song or silence sent. */
  public getSongsSent(): number {
    return this.songsSent;
  }

  /**
   * Silence once more, over a fight's or a scene's silence, as live sends when a volume is raised then. Nothing in the
   * gap after a track that ended: its next one is due (rsprox 227/00239 ticks 2232 to 2234).
   */
  public repeatSilence(): void {
    if (this.musicNextTrackAt < 0) this.sendClientPacket(encodePlaySong(Music.SILENCE_TRACK, SONG_NO_FADES));
  }

  /**
   * Keeps the music of an area entered from here on waiting until no window or talk is open, as after a quest's end:
   * rsprox.com a3ea7b13567246248821e3962dc67445 moves at tick 2725 with the quest's scroll up and has the new song at
   * 2739, as it closes.
   */
  public holdAreaMusicForWindow(): void {
    this.musicWaitsForWindow = true;
  }

  /** Starts an area track; it plays to its end (`areaTrackEnd`), then the area moves on. */
  private startAreaTrack(player: Player, track: number, fades?: SongFades): void {
    this.lastMusicTrack = track;
    this.musicNextTrackAt = -1;
    this.musicEndedTrack = -1;
    const sent = fades ?? this.songFades(track) ?? SONG_FADE_DEFAULTS;
    this.musicTrackEndsAt = this.sentTrackEnd(track, sent);
    this.startingAreaTrack = true;
    try {
      player.getPacketSender().sendSong(track, sent);
    } finally {
      this.startingAreaTrack = false;
    }
  }

  /**
   * Shuffle's next track: a random unlocked track other than the one that ended, which the Music
   * plugin picks ("music:shuffle-track" { player, previous, track, silent }); with no other, the
   * ended one again only when the loop setting is on, and nothing when the plugin says `silent`.
   */
  private startShuffleTrack(player: Player, previous: number, replay: boolean, fades?: SongFades): void {
    const request: { player: Player; previous: number; track?: number; silent?: boolean } = { player, previous };
    PluginManager.emitCustomEvent("music:shuffle-track", request);
    const track = request.silent ? undefined : request.track ?? (replay && previous >= 0 ? previous : undefined);
    if (track === undefined) {
      this.musicNextTrackAt = -1;
      this.musicEndedTrack = -1;
      return;
    }
    this.startAreaTrack(player, track, fades);
  }

  /**
   * Single chosen in silence (a fight's, a scene's, the gap between two tracks), which would then last for good: the
   * last song the player heard comes back, or a random unlocked one when there was none. Ours: every recorded click on
   * the button comes with a song playing, which plays on (rsprox 236/03934 ticks 2850, 2968 and 3056).
   */
  private startSingleTrack(player: Player): void {
    if (this.lastAudibleSong >= 0) this.startAreaTrack(player, this.lastAudibleSong);
    else this.startShuffleTrack(player, -1, false);
  }

  /**
   * The tick a track sent now ends on: its cache length and a tick later, or three ticks when it fades in. The fades
   * decide, not the song before: of 3,212 recorded songs that faded in and played out 3,171 ended at length + 3, the
   * five after silence or a jingle too (rsprox 226/01696 ticks 606 and 1009); 19,160 of 19,719 without fades at + 1.
   */
  private areaTrackEnd(track: number, fades: SongFades = SONG_NO_FADES): number {
    const length = Music.lengthTicks(track);
    return length === undefined ? -1 : this.songTick + length + (fades.fadeInDelay > 0 ? 3 : 1);
  }

  /**
   * The end of a track sent now. The song already playing keeps its first one when it is sent again with a fade-in, as
   * the client plays on; without fades it starts over (rsprox 223/01318 ticks 3185, 3237 and 3380, 238/01239 ticks
   * 10701, 10736 and 11251). A song that has ended or is silenced, or that a jingle is over, is not playing.
   */
  private sentTrackEnd(track: number, fades?: SongFades): number {
    const playing = this.getSentSong() === track && this.sentSongEndsAt > this.songTick && this.songTick >= this.jingleEndsAt;
    return playing && (fades?.fadeInDelay ?? 0) > 0 ? this.sentSongEndsAt : this.areaTrackEnd(track, fades);
  }

  /**
   * The fades of a song sent without its own; undefined for the usual ones. Live fades a song in only over another
   * one: after silence, or as the first song, it starts at once (rsprox 227/00553, 227/00100).
   */
  public songFades(track: number): SongFades | undefined {
    if (track === Music.SILENCE_TRACK) return SILENCE_FADES;
    return this.lastSongSent === Music.SILENCE_TRACK && !this.trackResumed() ? SONG_NO_FADES : undefined;
  }

  /** Whether the jingle over a plugin's silence has ended, so the track sent with it plays again. */
  private trackResumed(): boolean {
    return this.resumedTrackAt >= 0 && this.songTick >= this.resumedTrackAt;
  }

  /**
   * Silences the area music ahead of a jingle and forgets the track, so the next flush starts the area's again.
   * False, with nothing sent, outside the Area music mode.
   */
  public silenceForJingle(): boolean {
    if ((this.player?.getAudioSettings?.()?.[Music.MODE_VARP] ?? Music.AREA_MODE) !== Music.AREA_MODE) return false;
    if (!this.sendClientPacket(encodePlaySong(Music.SILENCE_TRACK, SONG_NO_FADES))) return false;
    this.noteSongSent(Music.SILENCE_TRACK);
    this.lastMusicTrack = -1;
    this.lastResolvedMusicTracks = undefined;
    return true;
  }

  /**
   * The track sent with a jingle. Only silence counts as the last song: the area's track, sent again after a plugin's
   * silence, does not undo it while the jingle plays, as a song that cuts it short starts at once (rsprox 227/01858
   * ticks 13440 and 13474). Once the jingle is over (`Music.jingleTicks`) that track plays again, and the next song
   * fades in over it; so it does after a later jingle, which then plays over a song and not over silence. The track
   * starts over as the jingle ends, so its length counts from then: all 1,060 recorded songs that came back after a
   * jingle and played out ended their length and a tick later (rsprox 240/911348 ticks 1502, 1517 and 1793).
   */
  public noteJingleTrack(track: number, jingleId: number, lengthMs = 0): void {
    this.noteSent(track);
    if (track === Music.SILENCE_TRACK || this.trackResumed()) this.lastSongSent = track;
    const overSilence = track !== Music.SILENCE_TRACK && this.lastSongSent === Music.SILENCE_TRACK;
    const jingleTicks = Music.jingleTicks(jingleId, lengthMs);
    this.resumedTrackAt = overSilence && jingleTicks !== undefined ? this.songTick + jingleTicks : -1;
    const length = Music.lengthTicks(track);
    // Without a known jingle length, from now.
    this.musicTrackEndsAt = length === undefined ? -1 : this.songTick + (jingleTicks ?? 0) + length + 1;
    this.sentSongEndsAt = this.musicTrackEndsAt;
    this.jingleEndsAt = jingleTicks === undefined ? -1 : this.songTick + jingleTicks;
  }

  private noteSent(track: number): void {
    this.songsSent++;
    this.songSilent = track === Music.SILENCE_TRACK;
    if (!this.songSilent) this.lastAudibleSong = track;
  }

  /**
   * Any other song sent to the client (a boss fight, a minigame) takes over from the area until the
   * next area change; the area track sent again from its start (the volume restart) runs anew (`sentTrackEnd`).
   */
  public noteSongSent(track: number, fades?: SongFades): void {
    this.sentSongEndsAt = track === Music.SILENCE_TRACK ? -1 : this.sentTrackEnd(track, fades); // silence has no length
    this.jingleEndsAt = -1;
    this.lastSongSent = track;
    this.noteSent(track);
    this.resumedTrackAt = -1;
    if (this.startingAreaTrack) return;
    this.musicNextTrackAt = -1;
    this.musicEndedTrack = -1;
    this.musicTrackEndsAt = track === this.lastMusicTrack ? this.sentSongEndsAt : -1;
  }
  private lastGroundItemRegion = -1;
  private lastGroundItemLevel = -1;
  // The first tick after login sends encodeInitialPlayerSync (no appearance/anim data at
  // all), but World's end-of-tick resetUpdating() still unconditionally clears
  // Flag.APPEARANCE for every player that tick - so by the next tick, when createPlayerView
  // first runs for the local player, the flag is already false and appearanceDirty never
  // gets set. Unlike remote players (who go through the forceAppearance "new player" path),
  // the local player is pre-seeded into createPlayerSyncState's `active` list, so it's never
  // treated as newly-added and never gets that forced send. Track it explicitly instead.
  private pendingInitialLocalAppearance = true;

  /** Set by the client connection: acts on the packets received since the player's last turn. */
  private turnPacketProcessor?: () => void;
  /** Set with it: whether input is waiting for the player's next turn. */
  private turnInputPending?: () => boolean;
  /** Set with it: the world clicks waiting for the player's next turn. */
  private queuedWorldClick?: () => QueuedWorldClick | null;
  /** Set with it: whether a click on the world waits for an animation to end. */
  private worldClickHeld?: () => boolean;

  constructor(channel: SessionChannel) {
    this.channel = channel;
  }

  public setTurnPacketProcessor(
    processor: () => void, pending?: () => boolean, lastWorldClick?: () => QueuedWorldClick | null, held?: () => boolean,
  ): void {
    this.turnPacketProcessor = processor;
    this.turnInputPending = pending;
    this.queuedWorldClick = lastWorldClick;
    this.worldClickHeld = held;
  }

  /** A click on the world waits for an animation to end, and is acted on then. */
  public holdsWorldClick(): boolean {
    return this.worldClickHeld?.() === true;
  }

  /**
   * The world clicks waiting for the player's next turn, or null: what NPCs, which take their
   * turns before the players', see of the clicks this tick (Combat.holdsRedX).
   */
  public getQueuedWorldClick(): QueuedWorldClick | null {
    return this.queuedWorldClick?.() ?? null;
  }

  /** Input is waiting for this player's next turn (a server bot's SDK clicks, for one). */
  public hasPendingTurnInput(): boolean {
    return this.turnInputPending?.() === true;
  }

  /** Runs at the start of the player's turn: client input comes first, as in live OSRS. */
  public processPackets(): void {
    this.turnPacketProcessor?.();
  }

  public write(_builder: PacketBuilder) {
    // Unported callers remain no-ops until they use a native packet encoder.
  }

  public flush(tick = 0) {
    this.flushClient(tick);
    if (this.recording && this.recordingStream.playerSync) this.recording.onTickEnd(tick);
  }

  // public getPlayer(): Player {
  //     return this.player;
  // }

  public setPlayer(player: Player) {
    if (this.player !== player) this.npcSpecificEffects.clear();
    this.player = player;
  }

  /** A real client is on the other end: a websocket, TCP or WebRTC data channel (not a bot's or headless one). */
  public hasNetworkClient(): boolean {
    return this.channel.kind === "websocket" || this.channel.kind === "tcp" || this.channel.kind === "webrtc";
  }

  public getChannel(): SessionChannel {
    return this.channel;
  }

  /**
   * Sends the replaced map regions of the scene around a tile this player is about to arrive on. Within the
   * present scene the client has them: sending one again would rebuild its square on screen.
   */
  public announceMapRegions(tileX: number, tileY: number): void {
    this.announcedRegionIds = [];
    const localX = tileX - this.sceneBaseX, localY = tileY - this.sceneBaseY;
    if (this.hasReplayedScene && localX >= 16 && localX < 88 && localY >= 16 && localY < 88) return;
    // The centre an arrival's rebuild gives the scene (see flush).
    const centreX = Math.max(0, (tileX - 48) & ~7) + 48;
    const centreY = Math.max(0, (tileY - 48) & ~7) + 48;
    this.announcedRegionIds = MapRegionReplacementManager.visibleReplacementIds(centreX, centreY)
      .filter((regionId) => MapRegionReplacementManager.sendReplacementToPlayer(this.player, regionId));
  }

  /** The south-west tile of the scene whose loc changes this client has, or null before its first. */
  public getReplayedSceneBase(): { x: number; y: number } | null {
    return this.hasReplayedScene ? { x: this.replayedSceneBaseX, y: this.replayedSceneBaseY } : null;
  }

  public isTileInScene(x: number, y: number, level: number): boolean {
    if (!this.hasReplayedScene
      || x < this.replayedSceneBaseX || x >= this.replayedSceneBaseX + 104
      || y < this.replayedSceneBaseY || y >= this.replayedSceneBaseY + 104) return false;
    if (level === this.replayedSceneLevel) return true;
    const player = this.player;
    return !!player && CrossFloor.visible(
      player.getLocation(), new Location(x, y, level), 52,
    );
  }

  private sendRebuildNormal(
    centerChunkX: number,
    centerChunkY: number,
    forceReload: boolean,
  ): boolean {
    const xteaKeys: number[][] = [];
    const minMapX = Math.trunc((centerChunkX - 6) / 8);
    const maxMapX = Math.trunc((centerChunkX + 6) / 8);
    const minMapY = Math.trunc((centerChunkY - 6) / 8);
    const maxMapY = Math.trunc((centerChunkY + 6) / 8);

    for (let mapX = minMapX; mapX <= maxMapX; mapX++) {
      for (let mapY = minMapY; mapY <= maxMapY; mapY++) {
        xteaKeys.push(CachePipeline.getXtea((mapX << 8) | mapY));
      }
    }

    return this.sendClientPacket(
      encodeRebuildNormal(centerChunkX, centerChunkY, forceReload, xteaKeys),
    );
  }

  /** Whether a Player binds this session when it is made (a bot's, which has no login handshake); a client's is bound at login. */
  public readonly bindsPlayerOnCreate: boolean = false;
  private frameTaps: FrameTap[] = [];

  /**
   * Hands every client frame this session is sent to `tap` (the player SDK's mirror decodes them). A session with a tap is
   * "watched": it is sent what a client is, such as ground items, whatever the connection is.
   */
  public addFrameTap(tap: FrameTap): void {
    this.frameTaps.push(tap);
    // A session already streaming (a connected client, or a bot whose updates started before its tap) is mid-stream: the tap could not
    // decode its sync from here, so it is sent a stream of its own from the next flush, as a second client watching this player would be
    // (flushStream).
    if (this.playerSyncState && !this.tapStream) this.restartTapStream();
  }

  /**
   * The player's taps follow it to this session (Player.setSession: someone starts or stops watching or controlling it), with a
   * fresh stream: this session's own encoders are for its own client, or were left behind when the player moved off it.
   */
  public takeFrameTapsFrom(previous: PlayerSession): void {
    if (previous !== this && previous.recording) {
      this.recording = previous.recording;
      this.recordingStream = PlayerSession.newStream();
      previous.recording = null;
    }
    const taps = previous.frameTaps;
    if (previous === this || taps.length === 0) return;
    previous.frameTaps = [];
    previous.tapStream = null;
    this.frameTaps.push(...taps);
    this.lastGroundItemRegion = -1;
    this.restartTapStream();
    for (const tap of taps) tap.onRestart?.(this);
  }

  /**
   * Sends the taps a fresh stream of their own from the next flush, starting as a login does (the scene, then the first sync). A tap
   * that lost its place in the stream (a frame it could not decode) asks for this instead of failing every frame after.
   */
  public restartTapStream(): void {
    this.tapStream = PlayerSession.newStream();
  }

  private static newStream(): ClientStream {
    return { npcSync: createNpcSyncState(), viewer: {} };
  }

  private recording: ClientRecording | null = null;
  private recordingStream: ClientStream = PlayerSession.newStream();

  /** Starts a recording from the next flush, or ends it (null). One at a time: a second replaces the first. */
  public setRecording(recording: ClientRecording | null): void {
    this.recording = recording;
    this.recordingStream = PlayerSession.newStream();
  }

  public isRecorded(): boolean {
    return this.recording !== null;
  }

  /** The sync stream of a tap that joined mid-stream (its own encoder state); null when the taps share the main stream. */
  protected tapStream: ClientStream | null = null;
  private tapFailureLogged = false;
  /** While set, frames go here only (one extra stream), not to the connection. */
  private streamTo: ((frame: Buffer) => void) | null = null;
  /** Frames a tap with its own stream gets from that stream only (their encoders keep state per client); the rest are shared. */
  private static readonly TAP_STREAM_OPCODES = new Set<number>([
    ServerPacketId.PLAYER_SYNC, ServerPacketId.NPC_INFO, ServerPacketId.WORLDENTITY_INFO, ServerPacketId.REBUILD_WORLDENTITY,
  ]);

  public hasFrameTap(): boolean {
    return this.frameTaps.length > 0 || this.recording !== null;
  }

  /**
   * Something receives what this session is sent: a client on a connection, or a frame tap (the player SDK's mirror of a
   * bot). An observed session gets every client packet and the per-tick world update, and its player wakes regions.
   */
  public isObserved(): boolean {
    return this.hasNetworkClient() || this.hasFrameTap();
  }

  /**
   * A frame of the main stream, for the taps: all of it, except the sync frames a tap with a stream of its own gets from that stream
   * only (their encoders keep state per client, so the main stream's copies would desync it).
   */
  protected tapMainFrame(frame: Buffer): void {
    if (this.streamTo) return this.streamTo(frame);
    const perStream = PlayerSession.TAP_STREAM_OPCODES.has(frame[0]);
    // A recording has its own sync from the start; what comes before its first scene is in that scene already.
    if (this.recording && !perStream && this.recordingStream.playerSync) this.recording.onFrame(frame);
    if (this.frameTaps.length > 0 && !(this.tapStream && perStream)) this.tapFrame(frame);
  }

  protected tapFrame(frame: Buffer): void {
    ServerPerf.measurePhase("network.frame_taps", () => this.runFrameTaps(frame));
  }

  private runFrameTaps(frame: Buffer): void {
    for (const tap of this.frameTaps) {
      try { tap(frame); } catch (error) {
        // Once per session: a tap that keeps failing must not flood the log every tick.
        if (!this.tapFailureLogged) console.warn("[PlayerSession] frame tap failed", error);
        this.tapFailureLogged = true;
      }
    }
  }

  /** Sends the ground items of the player's region when it changed since the last send (`force` sends them again). */
  public refreshGroundItemRegion(force = false): void {
    const player = this.player;
    if (!player) return;
    const sceneLocation = BoatManager.rootLocation(player);
    const level = player.getLocation().getZ();
    const region = mapSquare(sceneLocation);
    if (!force && region === this.lastGroundItemRegion && level === this.lastGroundItemLevel) return;
    this.lastGroundItemRegion = region;
    this.lastGroundItemLevel = level;
    require("../game/entity/impl/grounditem/ItemOnGroundManager").ItemOnGroundManager.onRegionChange(player);
  }

  public sendClientPacket(frame: Buffer): boolean {
    if (this.streamTo) {
      this.streamTo(frame);
      return true;
    }
    if (!this.isBinaryChannelOpen() || typeof this.channel.send !== "function") {
      return false;
    }
    if (this.getBufferedAmount() >= NetworkConstants.OUTBOUND_WS_BUFFER_CRITICAL_BYTES) {
      this.closeBackpressuredWebSocket("critical_buffered_amount");
      return false;
    }
    // Keep synchronous interface opens and their contents in one browser message.
    // The client already decodes concatenated packets before it can render a frame.
    if (this.pendingPacketBytes + frame.length > MAX_GAME_MESSAGE_BYTES && !this.flushPackets()) {
      return false;
    }
    this.tapMainFrame(frame);
    this.pendingPackets.push(frame);
    this.pendingPacketBytes += frame.length;
    if (!this.packetFlushScheduled) {
      this.packetFlushScheduled = true;
      queueMicrotask(() => {
        this.packetFlushScheduled = false;
        this.flushPackets();
      });
    }
    return true;
  }

  /** Refuses the logout button; the client shows `reason` as a game message. */
  public refuseLogout(reason: string): void {
    this.sendClientPacket(encodeLogoutResponse(reason, false));
  }

  /**
   * Logs out as an accepted logout button does: the client is told, then the socket closes.
   * Live first sets clicks back to walking, as the client keeps interaction modes (rsprox). It
   * sends no hidenpcops/hideobjops reset: none of the 3,157 recorded logouts has one, 47 of them
   * with NPC ops hidden; the client clears both itself on logout (OsrsClient).
   */
  public logout(): void {
    this.npcSpecificEffects.clear();
    this.sendClientPacket(encodeWalkInteractionMode());
    this.sendClientPacket(encodeLogoutResponse());
    this.flushPackets();
    this.channel.close?.(1000, "logout");
  }

  public flushPackets(): boolean {
    if (this.pendingPackets.length === 0) return true;
    const frame = this.pendingPackets.length === 1
      ? this.pendingPackets[0]
      : Buffer.concat(this.pendingPackets, this.pendingPacketBytes);
    this.pendingPackets = [];
    this.pendingPacketBytes = 0;
    if (!this.isBinaryChannelOpen() || typeof this.channel.send !== "function") return false;
    if (this.getBufferedAmount() >= NetworkConstants.OUTBOUND_WS_BUFFER_CRITICAL_BYTES) {
      this.closeBackpressuredWebSocket("critical_buffered_amount");
      return false;
    }
    try {
      this.channel.send(frame);
      return true;
    } catch (error) {
      console.warn("[PlayerSession] client packet send failed", error);
      try {
        this.channel.close?.(WS_CLOSE_SEND_FAILURE, "send failed");
      } catch {}
      return false;
    }
  }

  private flushClient(tick: number): void {
    // Discard undeliverable one-shots, including disconnected and out-of-view actors.
    const specificEffects = this.npcSpecificEffects.take();
    const player = this.player;
    if (!player || !this.isBinaryChannelOpen()) return;
    // No world slot yet (a bot whose mirror started as it was spawned): a sync encoded now would be for index 0, and its encoder
    // state would stay wrong for the whole session. The first flush after the world adds the player starts the stream, as a login's does.
    if (typeof player.getIndex === "function" && !((player.getIndex() as number | undefined) ?? 0)) return;
    if (this.getBufferedAmount() >= NetworkConstants.OUTBOUND_WS_BUFFER_CRITICAL_BYTES) {
      this.closeBackpressuredWebSocket("critical_buffered_amount");
      return;
    }

    const location = player.getLocation();
    const current = {
      x: location.getX(),
      y: location.getY(),
      level: location.getZ(),
    };
    // The main-world map follows the tile under a player on a boat deck, so the sea streams
    // in as the boat moves; the deck itself arrives as a world entity.
    const sceneLocation = BoatManager.rootLocation(player);
    const sceneTile = { x: sceneLocation.getX(), y: sceneLocation.getY(), level: sceneLocation.getZ() };
    ServerPerf.measurePhase("network.flush.region_updates", () => {
      const privateArea = player.getArea?.();
      // An instance plays the music of the cache-map tiles it copies; a boat deck, the sea under it.
      const musicTile = privateArea instanceof TemplatedInstanceArea
        ? Music.instanceSourceTile(privateArea, current.x, current.y, current.level)
        : { x: sceneTile.x, y: sceneTile.y, plane: sceneTile.level };
      const audio = player.getAudioSettings?.();
      const tileArea = musicTile ? Music.tracksAt(musicTile.x, musicTile.y, musicTile.plane, Music.classic(audio)) : NO_TRACKS;
      // A tile with no music area (a gap between areas, an unmapped spot) keeps the one the player came from.
      const musicArea = tileArea.length === 0 && this.lastMusicArea ? this.lastMusicArea : tileArea;
      this.refreshGroundItemRegion();
      const musicMode = audio?.[Music.MODE_VARP] ?? Music.AREA_MODE;
      const replay = Music.setting(audio, Music.LOOP_BIT) === 1;
      const areaTrack = typeof privateArea?.getMusicTrack === "function"
        ? PluginManager.callArea(privateArea, "getMusicTrack", player)
        : null;
      const areaTracks = typeof privateArea?.getMusicTracks === "function"
        ? PluginManager.callArea(privateArea, "getMusicTracks", player)
        : null;
      this.musicTick = this.songTick = tick;
      const singleTrack = Number.isInteger(areaTrack) && areaTrack >= 0 && areaTrack < 0xffff;
      const ownPlaylist = !singleTrack && Array.isArray(areaTracks) && areaTracks.length > 0;
      const tracks: readonly number[] = singleTrack ? [areaTrack as number] : ownPlaylist ? areaTracks : musicArea;
      const selectionChanged = !sameTracks(tracks, this.lastResolvedMusicTracks);
      // A plugin holds the area music back (attribute "music:hold") while it stages a scene, as the Maggot King's
      // entry and exit do: live sends the new area's song a tick after the rebuild. Released, the change is seen as usual.
      // Leaving Area mode is not held back: Shuffle and Single do not wait for the area.
      const musicHeld = player.getAttribute?.(PlayerSession.MUSIC_HOLD_ATTRIBUTE) === true
        && !(this.lastMusicMode === Music.AREA_MODE && musicMode !== Music.AREA_MODE);
      const waiting = this.musicWaitsForWindow && (player.getInterfaceId() >= 0 || player.getPacketSender().getChatboxGroupId() >= 0);
      this.musicWaitsForWindow = waiting;
      // Only the music waits for the window: an area entered meanwhile unlocks its tracks.
      if (!musicHeld && waiting && selectionChanged && !sameTracks(tracks, this.tracksUnlockedInWait)) {
        this.tracksUnlockedInWait = tracks;
        for (const trackId of tracks) PluginManager.emitCustomEvent("music:unlock-track", { player, trackId });
      }
      if (!musicHeld && !waiting && (musicArea !== this.lastMusicArea || musicMode !== this.lastMusicMode || selectionChanged)) {
        const areaChanged = musicArea !== this.lastMusicArea;
        const previousMusicMode = this.lastMusicMode;
        this.lastMusicArea = musicArea;
        this.lastMusicMode = musicMode;
        this.lastResolvedMusicTracks = tracks;
        // A track that also belongs to the new area plays on; otherwise one of the area's starts.
        const keepsPlaying = ownPlaylist && typeof privateArea?.keepsPlayingSong === "function"
          && PluginManager.callArea(privateArea, "keepsPlayingSong", player) === true;
        const keepsSong = keepsPlaying && this.lastMusicTrack >= 0;
        const keep = musicMode === 0 && previousMusicMode === 0 && (keepsSong || tracks.includes(this.lastMusicTrack));
        const opening = ownPlaylist && !keepsPlaying && selectionChanged && musicMode === Music.AREA_MODE;
        const track = opening ? tracks[0] : keep ? this.lastMusicTrack
          : Music.pickAreaTrack(tracks, musicMode === 0 ? this.musicEndedTrack : -1, Math.random, replay);
        // Entering an area unlocks all its tracks, in every music mode: the picked one first, then the rest.
        if (areaChanged || selectionChanged) {
          for (const trackId of track === undefined ? tracks : [track, ...tracks.filter((other) => other !== track)]) {
            PluginManager.emitCustomEvent("music:unlock-track", { player, trackId });
          }
        }
        if (musicMode === Music.SHUFFLE_MODE) {
          // Shuffle ignores areas. Switched to, it lets the playing track finish (one without an
          // end time gets its full length from now); with nothing playing, or only the
          // silence of a fight or scene, it starts one, as it does on an area change after another song
          // (a boss fight's) took over.
          const idle = this.musicTrackEndsAt < 0 && this.musicNextTrackAt < 0;
          if (musicMode !== previousMusicMode && this.lastMusicTrack >= 0 && !this.songSilent && idle) {
            this.musicTrackEndsAt = this.sentSongEndsAt = this.areaTrackEnd(this.lastMusicTrack);
          } else if (idle && (musicMode !== previousMusicMode || areaChanged)) {
            this.startShuffleTrack(player, -1, replay);
          }
        } else if (musicMode === Music.SINGLE_MODE) {
          // Single ignores areas too, and the song playing keeps its end when the mode is chosen.
          if (previousMusicMode < 0) {
            // The song sent at the login, before the first tick to count from.
            this.musicTrackEndsAt = this.lastMusicTrack >= 0 ? this.areaTrackEnd(this.lastMusicTrack) : -1;
            this.sentSongEndsAt = this.musicTrackEndsAt;
          } else if (previousMusicMode !== musicMode && this.songSilent) {
            this.startSingleTrack(player);
          }
        } else if (track === undefined) {
          this.musicTrackEndsAt = -1;
          this.musicNextTrackAt = -1;
          this.musicEndedTrack = -1;
        } else if (opening || !keep) {
          this.startAreaTrack(player, track);
        }
      } else if (this.musicNextTrackAt >= 0 && tick >= this.musicNextTrackAt) {
        if (musicMode === Music.SHUFFLE_MODE) {
          this.startShuffleTrack(player, this.musicEndedTrack, replay, SONG_NO_FADES);
        } else {
          // Single plays its one song again: rsprox 241/900125 ticks 2144, 2535, 2537, 2928 and 2930.
          const choices = musicMode === Music.SINGLE_MODE ? [this.musicEndedTrack] : tracks;
          const track = Music.pickAreaTrack(choices, this.musicEndedTrack, Math.random, replay);
          if (track === undefined) this.musicNextTrackAt = -1;
          else this.startAreaTrack(player, track, SONG_NO_FADES);
        }
      } else if (this.musicTrackEndsAt >= 0 && tick >= this.musicTrackEndsAt) {
        // The track has finished: silence, no current track, and the next one two ticks later.
        this.musicTrackEndsAt = -1;
        this.musicNextTrackAt = tick + 2;
        this.musicEndedTrack = this.lastMusicTrack;
        this.lastMusicTrack = -1;
        this.sendClientPacket(encodePlaySong(Music.SILENCE_TRACK, MUSIC_END_FADES));
        this.lastSongSent = Music.SILENCE_TRACK;
        this.noteSent(Music.SILENCE_TRACK);
        this.resumedTrackAt = -1;
        player.getPacketSender().sendConfig(Music.CURRENT_TRACK_VARP, -1);
      }
    });
    this.songTick = tick + 1;
    if (!this.isBinaryChannelOpen()) return;

    const initialSync = !this.playerSyncState;
    if (initialSync) {
      // Live sends hidenpcops=false and hideobjops=false at login, so a world switch cannot
      // inherit the previous world's cutscene state; the client keeps the booleans across logins.
      this.sendClientPacket(encodeHideNpcOps(false));
      this.sendClientPacket(encodeHideObjOps(false));
    }
    const privateArea = BoatManager.syncArea(player);
    // An area can pin its scene (an instance whose centre never moves): keep that base, and let the
    // area's arrival or departure show up as the base change that rebuilds the scene below.
    const pinned = privateArea?.pinnedSceneBase?.(sceneTile.x, sceneTile.y) ?? null;
    if (pinned) {
      this.sceneBaseX = pinned.x;
      this.sceneBaseY = pinned.y;
    } else if (initialSync) {
      this.sceneBaseX = Math.max(0, (sceneTile.x - 48) & ~7);
      this.sceneBaseY = Math.max(0, (sceneTile.y - 48) & ~7);
    } else {
      const localX = sceneTile.x - this.sceneBaseX;
      const localY = sceneTile.y - this.sceneBaseY;
      if (localX < 16 || localX >= 88) this.sceneBaseX = Math.max(0, (sceneTile.x - 48) & ~7);
      if (localY < 16 || localY >= 88) this.sceneBaseY = Math.max(0, (sceneTile.y - 48) & ~7);
    }
    // A templated instance is drawn from its own palette, streamed like the normal map.
    const templated = privateArea instanceof TemplatedInstanceArea ? privateArea : null;
    const sceneVersion = templated?.getSceneVersion() ?? 0;
    const sceneChanged = !this.hasReplayedScene
      || this.replayedSceneBaseX !== this.sceneBaseX
      || this.replayedSceneBaseY !== this.sceneBaseY
      || this.replayedSceneLevel !== sceneTile.level
      || this.replayedPrivateArea !== privateArea
      || this.replayedSceneVersion !== sceneVersion;
    // A pinned base is a scene the client has to be given: walking into or out of a pinned area moves
    // the base with no area or palette change to rebuild for, so ask for the ordinary rebuild here.
    const pinChanged = (pinned != null) !== this.replayedScenePinned;
    const rebuild = sceneRebuildFor(privateArea, this.replayedPrivateArea, (
      !this.hasReplayedScene
      || this.replayedSceneBaseX !== this.sceneBaseX
      || this.replayedSceneBaseY !== this.sceneBaseY
      || this.replayedPrivateArea !== privateArea
      || this.replayedSceneVersion !== sceneVersion
    )) ?? (pinChanged ? "normal" : null);
    if (rebuild) {
      // A rebuild centres the whole scene on the player, as live's does, so the base moves on both
      // axes with it. The base above moves one axis at a time; a rebuild for one axis (or for a new
      // instance palette) used to leave the other axis's base where it was while the client was sent
      // a scene centred on the player. A client that builds only the 104x104 scene it is sent (the
      // official client, through the RuneLite gateway) was then up to five zones off the scene the
      // next rebuild is judged against, and the player walked off it onto black (Chambers of Xeric).
      // An area that pins its scene keeps the pinned base here too: the rebuild is for the area
      // change, not for re-centring on the player.
      if (!pinned) {
        this.sceneBaseX = Math.max(0, (sceneTile.x - 48) & ~7);
        this.sceneBaseY = Math.max(0, (sceneTile.y - 48) & ~7);
      }
    }
    const sceneZoneX = sceneCentreZone(this.sceneBaseX);
    const sceneZoneY = sceneCentreZone(this.sceneBaseY);
    if (rebuild && !(rebuild === "region"
      ? this.sendClientPacket(templated
        ? templated.encodeScene(sceneZoneX, sceneZoneY)
        : encodeIdentityScene(privateArea!.identityInstanceRegions()!, sceneZoneX, sceneZoneY))
      : this.sendRebuildNormal(sceneZoneX, sceneZoneY, this.replayedPrivateArea != null))) {
      return;
    }
    const replacementWindowChanged = !this.hasReplayedScene
      || this.replayedSceneBaseX !== this.sceneBaseX
      || this.replayedSceneBaseY !== this.sceneBaseY;

    if (replacementWindowChanged) {
      MapRegionReplacementManager.sendVisibleReplacementsToPlayer(
        player,
        this.sceneBaseX + 48,
        this.sceneBaseY + 48,
        6,
        this.hasReplayedScene ? this.announcedRegionIds : [],
        true
      );
      this.announcedRegionIds = [];
      if (!this.isBinaryChannelOpen()) return;
    }
    let playerSync: Buffer;
    let observerViews: PlayerView[] | undefined;
    if (initialSync) {
      playerSync = ServerPerf.measurePhase(
        "network.flush.encode_player_sync",
        () => encodeInitialPlayerSync(player.getIndex(), current.x, current.y, current.level, tick)
      );
      this.playerSyncState = createPlayerSyncState(player.getIndex(), current);
    } else {
      const views = ServerPerf.measurePhase(
        "network.flush.build_player_views",
        () => [player, ...player.getLocalPlayers()].map((target) =>
          this.createPlayerView(target, target === player && this.pendingInitialLocalAppearance)
        )
      );
      observerViews = views;
      this.pendingInitialLocalAppearance = false;
      playerSync = ServerPerf.measurePhase(
        "network.flush.encode_player_sync",
        () => encodePlayerSync(
          player.getIndex(),
          this.sceneBaseX,
          this.sceneBaseY,
          tick,
          views,
          this.playerSyncState!
        )
      );
    }

    // Boats first, so a player on a deck refers to a boat the client already has. Built before
    // the NPC views: an NPC on a deck is sent only once the client has its boat (#6599).
    const worldEntities = ServerPerf.measurePhase("network.flush.world_entities", () => WorldEntitySync.flush(player));
    // Built once per NPC this tick: a frame tap's stream (flushStream) filters by the boats it has, which can differ.
    const builtNpcViews = new Map<NPC, NpcView>();
    const npcViewsFor = (viewer: object): NpcView[] => player.getLocalNpcs()
      .filter((npc) => WorldEntitySync.showsActor(viewer, npc))
      .map((npc) => {
        let view = builtNpcViews.get(npc);
        if (!view) builtNpcViews.set(npc, view = this.createNpcView(npc));
        return view;
      });
    const npcViews = ServerPerf.measurePhase("network.flush.build_npc_views", () => npcViewsFor(player));
    // Observers consume exactly the views prepared for this session, before update flags
    // reset. The initial login frame has no actor views; observers start next cycle.
    if (observerViews) {
      PluginManager.emitCustomEvent("network:sync-views", {
        player, tick, baseX: this.sceneBaseX, baseY: this.sceneBaseY,
        players: observerViews, npcs: npcViews,
      });
    }
    const localForceMovement = player.getForceMovement();
    const boatAboard = BoatManager.getBoatAboard(player);
    const rootTile = boatAboard ? BoatManager.rootLocation(player) : undefined;
    // NPCs are in the main world, so a player on a deck sees them from the tile under them.
    // Who looks from afar gets the NPCs around that tile, with their floor.
    const remote = RemoteView.of(player);
    const npcLocal = remote
      ? { x: remote.x, y: remote.y, level: remote.z }
      : rootTile
      ? { x: rootTile.getX(), y: rootTile.getY(), level: rootTile.getZ() }
      : localForceMovement
      ? {
          x: localForceMovement.getStart().getX() + localForceMovement.getEnd().getX(),
          y: localForceMovement.getStart().getY() + localForceMovement.getEnd().getY(),
          level: current.level,
        }
      : current;
    const npcSync = ServerPerf.measurePhase(
      "network.flush.encode_npc_sync",
      () => encodeNpcSync(
        tick, npcLocal, npcViews, this.npcSyncState,
        boatAboard ? current : undefined,
        PlayerSession.deckBase,
        remote !== undefined || CrossFloor.enabled(),
      )
    );

    const syncSent = ServerPerf.measurePhase("network.flush.socket_send", () => {
      const tickFrame = encodeTick(tick, Date.now());
      if (!this.sendClientPacket(tickFrame)
        || !worldEntities.every((packet) => this.sendClientPacket(packet))
        || !this.sendClientPacket(playerSync)) {
        return false;
      }
      // A rebuilt scene's locs go out after the player sync (the gateway drops earlier ones) and before the NPC
      // sync, which ends the tick there: after it they would show a tick late.
      if (sceneChanged && !initialSync) ObjectManager.onRegionChange(player, this.sceneBaseX, this.sceneBaseY);
      if (!this.isBinaryChannelOpen() || !this.sendClientPacket(npcSync)) {
        return false;
      }
      this.recordNetworkPerf(
        tickFrame.length + playerSync.length + npcSync.length,
        player.getLocalPlayers().length,
        player.getLocalNpcs().length
      );
      return true;
    });
    if (!syncSent) return;
    const deckLocal = boatAboard ? current : undefined;
    if (this.tapStream && !this.flushStream(this.tapStream, (frame) => this.tapFrame(frame), tick, current, observerViews,
      npcViewsFor, npcLocal, deckLocal, templated, sceneZoneX, sceneZoneY)) return;
    if (this.recording) this.flushRecording(tick, current, npcLocal, deckLocal, templated, sceneZoneX, sceneZoneY);

    // Both clients must know the actor before applying its viewer-specific effects.
    // Keep object identity as well as index: a removed NPC's replacement inherits nothing.
    const visibleNpcs = new Set(player.getLocalNpcs());
    const sentIndices = new Set(this.npcSyncState.indices);
    for (const effect of specificEffects) {
      if (visibleNpcs.has(effect.npc) && effect.npc.isRegistered()
        && effect.npc.getIndex() === effect.index && sentIndices.has(effect.index)) {
        if (!this.sendClientPacket(effect.packet)) return;
      }
    }
    // Content can refresh transient viewer visuals when an actor enters local view.
    // Use the indices actually encoded, not the pre-cull candidate list.
    PluginManager.emitCustomEvent("network:npc-sync", {
      player, tick, npcs: [...visibleNpcs].filter(npc => sentIndices.has(npc.getIndex()) && npc.isRegistered()),
    });

    // The gateway initializes its login scene from player sync; earlier loc overrides are out of scene and lost.
    if (sceneChanged && initialSync) {
      ObjectManager.onRegionChange(player, this.sceneBaseX, this.sceneBaseY);
      if (!this.isBinaryChannelOpen()) return;
    }
    if (sceneChanged) {
      this.replayedSceneBaseX = this.sceneBaseX;
      this.replayedSceneBaseY = this.sceneBaseY;
      this.replayedSceneLevel = sceneTile.level;
      this.replayedPrivateArea = privateArea;
      this.replayedScenePinned = pinned != null;
      this.replayedSceneVersion = sceneVersion;
      this.hasReplayedScene = true;
    }
  }

  /** What a client is sent about an NPC in its view this tick. */
  private createNpcView(npc: NPC): NpcView {
    const location = npc.getLocation();
    const npcBoat = BoatManager.getBoatAboard(npc);
    const face = npc.getFace()?.getDirection?.();
    const positionToFace = npc.getUpdateFlag().flagged(Flag.FACE_POSITION)
      ? npc.getPositionToFace()
      : null;
    return {
      ...this.createActorUpdates(npc, npc.getMaxHitpoints(), false),
      interactionIndex: this.interactionIndex(npc.getInteractingMobile()),
      forceInteraction: npc.getForcedInteractionUpdate?.() === true || undefined,
      index: npc.getIndex(),
      typeId: npc.getId(),
      worldView: npcBoat?.entityIndex,
      headIcon: npc.getHeadIcon(),
      x: location.getX(),
      y: location.getY(),
      level: location.getZ(),
      rotation: this.clientDirection(face),
      walkDirection: this.clientDirection(npc.getWalkingDirection()),
      runDirection: this.clientDirection(npc.getRunningDirection()),
      exactMove: this.exactMoveView(npc.getExactMove?.(), location),
      bars: npc.getHeadbars?.().length ? npc.getHeadbars() : undefined,
      faceTile: npc.getFaceTile?.() ?? (positionToFace
        ? { x: positionToFace.getX(), y: positionToFace.getY() }
        : undefined),
      heldFaceTile: npc.getHeldFaceTile?.() ?? undefined,
      faceAngle: npc.getFaceAngle?.() ?? undefined,
      crawl: npc.isCrawling?.() || undefined,
      // An exact move's teleport goes out without the jump flag too (live: rsprox `teleport`, never
      // `telejump`): with it the client snaps the NPC to the end tile, then slides it back to the
      // start over the move's start delay.
      jump: npc.isTeleportingWithoutJump?.() || npc.getExactMove?.() ? false : undefined,
      modelCustomisation: npc.getModelCustomisationForUpdate?.() ?? undefined,
      typeCustomisation: npc.getTypeCustomisationForUpdate?.() ?? undefined,
      enabledOps: npc.getEnabledOps?.() ?? undefined,
      baseAnimations: npc.getBaseAnimationsForUpdate?.() ?? undefined,
      transparency: npc.getTransparency?.() ?? undefined,
      tint: npc.getTint?.() ?? undefined,
    };
  }

  private static deckBase(worldView: number): { x: number; y: number; level: number } | undefined {
    const boat = BoatManager.getBoat(worldView);
    return boat ? { x: boat.deckBaseX, y: boat.deckBaseY, level: 0 } : undefined;
  }

  /**
   * The stream of a tap that joined mid-stream (the agent MCP mirroring a connected player): what a second client watching this
   * player would be sent, from its login scene on, with encoder state of its own, so the connection's stream is untouched. The
   * scene rebuilds, locs, ground items and every other frame are shared; only the sync frames (TAP_STREAM_OPCODES) are its own.
   */
  private flushStream(
    stream: ClientStream, sendTo: (frame: Buffer) => void, tick: number, current: { x: number; y: number; level: number }, views: PlayerView[] | undefined, npcViewsFor: (viewer: object) => NpcView[],
    npcLocal: { x: number; y: number; level: number }, deckLocal: { x: number; y: number; level: number } | undefined,
    templated: TemplatedInstanceArea | null, zoneX: number, zoneY: number,
  ): boolean {
    const player = this.player!;
    const login = !stream.playerSync;
    if (!login && !views) return true;
    this.streamTo = sendTo;
    try {
      if (login) {
        if (templated) this.sendClientPacket(templated.encodeScene(zoneX, zoneY));
        else this.sendRebuildNormal(zoneX, zoneY, false);
      }
      for (const packet of WorldEntitySync.flush(player, stream.viewer)) this.sendClientPacket(packet);
      if (login) {
        this.sendClientPacket(encodeInitialPlayerSync(player.getIndex(), current.x, current.y, current.level, tick));
        stream.playerSync = createPlayerSyncState(player.getIndex(), current);
      } else {
        // Its first update after login carries the player's own appearance, as a client's does.
        const sent = !stream.appearanceSent ? [this.createPlayerView(player, true), ...views!.slice(1)] : views!;
        stream.appearanceSent = true;
        this.sendClientPacket(encodePlayerSync(player.getIndex(), this.sceneBaseX, this.sceneBaseY, tick, sent, stream.playerSync!));
      }
      this.sendClientPacket(encodeNpcSync(tick, npcLocal, npcViewsFor(stream.viewer), stream.npcSync, deckLocal, PlayerSession.deckBase, CrossFloor.enabled()));
      // The locs changed in the scene it was just sent, as a client logging in is sent them.
      if (login) ObjectManager.onRegionChange(player, this.sceneBaseX, this.sceneBaseY);
    } finally {
      this.streamTo = null;
    }
    return this.isBinaryChannelOpen();
  }

  /** The recording's stream: as the player's client is sent, but with everyone within its radius (the nearest, at the protocol's most). */
  private flushRecording(
    tick: number, current: { x: number; y: number; level: number }, npcLocal: { x: number; y: number; level: number },
    deckLocal: { x: number; y: number; level: number } | undefined, templated: TemplatedInstanceArea | null, zoneX: number, zoneY: number,
  ): void {
    const { onStart, onFrame, radius } = this.recording!;
    // World loads the session through the player: required when used.
    const { World } = require("../game/World") as typeof import("../game/World");
    const stream = this.recordingStream;
    const player = this.player!;
    const origin = BoatManager.rootLocation(player);
    const area = BoatManager.syncArea(player);
    const distance = (actor: Player | NPC) => CrossFloor.distance(origin, BoatManager.rootLocation(actor));
    const nearest = <T extends Player | NPC>(seen: T[], near: T[]): T[] => {
      const wider = near.filter((actor) => !seen.includes(actor));
      return seen.concat(wider.sort((a, b) => distance(a) - distance(b))).slice(0, MAX_RECORDED_ACTORS);
    };
    if (!stream.playerSync) {
      onStart();
      onFrame(encodeTick(tick, Date.now()));
    }
    const near: Player[] = [];
    if (radius !== null) World.getPlayers().forEach((other) => {
      if (other && other !== player && !other.isNeedsPlacement() && BoatManager.syncArea(other) === area
        && BoatManager.canSeeAboard(player, other) && CrossFloor.visible(origin, BoatManager.rootLocation(other), radius)) near.push(other);
    });
    const players = nearest(player.getLocalPlayers(), near)
      .map((other) => this.createPlayerView(other, !stream.playerSync?.lastTiles.has(other.getIndex())));
    const npcs = nearest(player.getLocalNpcs(), radius === null ? [] : World.getNpcsNear(origin, radius, area).filter((npc) =>
      !npc.isNeedsPlacement() && (npc.canBeObservedBy?.(player) ?? (!npc.isOwnerOnly?.() || npc.getOwner?.() === player))));
    this.flushStream(stream, onFrame, tick, current, [this.createPlayerView(player), ...players],
      (viewer) => npcs.filter((npc) => WorldEntitySync.showsActor(viewer, npc)).map((npc) => this.createNpcView(npc)),
      npcLocal, deckLocal, templated, zoneX, zoneY);
  }

  private createPlayerView(player: Player, forceAppearance = false): PlayerView {
    const location = player.getLocation();
    const newlyVisible = !this.playerSyncState?.lastTiles.has(player.getIndex());
    // Equipment may have changed while this player was outside the observer's view.
    const dirty = forceAppearance || newlyVisible || player.getUpdateFlag().flagged(Flag.APPEARANCE);
    let payload = dirty ? SharedAppearances.get(player) : this.appearanceCache.get(player);
    if (payload) {
      if (dirty) this.appearanceCache.set(player, payload);
    } else {
      const look = player.getAppearanceLook();
      const equipment = player.getEquipment().getItems();
      const skillAnimation = player.getSkillAnimation();
      const weapon = equipment[3]?.getDefinition?.();
      const npcTransformationId = player.getNpcTransformationId();
      const transformedNpc = npcTransformationId >= 0 ? CacheDefinitions.getNpc(npcTransformationId) : undefined;
      const renderAnimations = player.getRenderAnimations();
      const animations = skillAnimation > 0
        ? new Array(7).fill(skillAnimation)
        : renderAnimations
          ? renderAnimations
        : transformedNpc
          ? [
              transformedNpc.idleSeqId,
              transformedNpc.turnLeftSeqId,
              transformedNpc.walkSeqId,
              transformedNpc.walkBackSeqId,
              transformedNpc.walkLeftSeqId,
              transformedNpc.walkRightSeqId,
              transformedNpc.runSeqId,
            ]
        : (() => {
            const standAnim = weapon?.getStandAnim?.() ?? 808;
            // Castle Wars banners and the clan vexillum store their own turns; other rows keep the human set the packet has always sent.
            const storedTurns = standAnim === 1421 || standAnim === 9018;
            return [
              standAnim,
              storedTurns ? (weapon?.getStandTurnAnim?.() ?? 823) : 823,
              weapon?.getWalkAnim?.() ?? 819,
              storedTurns ? (weapon?.getTurn180Anim?.() ?? 820) : 820,
              storedTurns ? (weapon?.getTurn90CWAnim?.() ?? 821) : 821,
              storedTurns ? (weapon?.getTurn90CCWAnim?.() ?? 822) : 822,
              weapon?.getRunAnim?.() ?? 824,
            ];
          })();
      const motif = { player, customisations: undefined as PlayerAppearance["customisations"] };
      PluginManager.emitCustomEvent("player:appearance-customisations", motif);
      payload = encodePlayerAppearance(
        {
          gender: look[Appearance.GENDER] ?? 0,
          hidden: player.isAppearanceHidden(),
          pronouns: player.getAppearance().getPronouns(),
          colors: [
            look[Appearance.HAIR_COLOUR],
            look[Appearance.TORSO_COLOUR],
            look[Appearance.LEG_COLOUR],
            look[Appearance.FEET_COLOUR],
            look[Appearance.SKIN_COLOUR],
          ].map((value) => value ?? 0),
          kits: [
            look[Appearance.HEAD],
            look[Appearance.BEARD],
            look[Appearance.CHEST],
            look[Appearance.ARMS],
            look[Appearance.HANDS],
            look[Appearance.LEGS],
            look[Appearance.FEET],
          ].map((value) => value ?? -1),
          equip: player.getAppearanceEquipmentIds(),
          jawItem: player.getAppearanceJawItem(),
          npcTransformationId,
          equipQty: equipment.map((item) => item?.getAmount?.() ?? 0),
          customisations: motif.customisations,
          headIcons: {
            skull: player.getHeadSkullIcon(),
            prayer: player.getAppearance().getHeadHint(),
          },
        },
        player.getDisplayName(),
        player.getSkillManager().getCombatLevel(),
        appearanceSkillLevel(player),
        animations
      );
      this.appearanceCache.set(player, payload);
      SharedAppearances.add(player, payload);
    }
    const updates = this.createActorUpdates(
      player,
      player.getSkillManager().getMaxLevel(Skill.HITPOINTS),
      player === this.player
    );
    const positionToFace = player.getPositionToFace();
    const forceMovement = player.getForceMovement();
    const forceMovementDirty = player.getUpdateFlag().flagged(Flag.FORCED_MOVEMENT);
    if (forceMovementDirty && forceMovement && !updates.animation && forceMovement.getAnimation() > 0) {
      updates.animation = { id: forceMovement.getAnimation(), delay: 0 };
    }
    const view: import("./protocol/ClientProtocol").PlayerView = {
      ...updates,
      // Always resolve the current interacting target (like npcViews below), instead of
      // only when Flag.ENTITY_INTERACTION fired this tick - otherwise a player who becomes
      // newly visible mid-fight (e.g. walks into view of an already-engaged pair) never
      // receives who their target is facing, since the flag already fired on an earlier
      // tick they weren't watching.
      interactionIndex: this.interactionIndex(player.getInteractingMobile()),
      index: player.getIndex(),
      x: location.getX(),
      y: location.getY(),
      level: location.getZ(),
      appearance: payload,
      worldView: BoatManager.getBoatAboard(player)?.entityIndex,
      resetPath: player.isNeedsPlacement(),
      tint: player.getTint?.() ?? undefined,
      movementType: player.getRunningDirection().getId() >= 0
        ? 2
        : player.getWalkingDirection().getId() >= 0 ? 1 : undefined,
      temporaryMovementType: player.getTemporaryMovementType(),
      appearanceDirty: dirty,
      faceDirection: player.getUpdateFlag().flagged(Flag.FACE_POSITION) && positionToFace
        ? this.faceDirection(location, positionToFace)
        // RSProx 1102 t501 and t5539 carry the actor's angle on the first visible update.
        : newlyVisible && player !== this.player ? player.getFacingAngle() : undefined,
      forcedMovement: forceMovementDirty && forceMovement
        ? {
            startDeltaX: forceMovement.getStart().getX() - location.getX(),
            startDeltaY: forceMovement.getStart().getY() - location.getY(),
            // The end tile from the current one, as the start is: a slide whose player is already
            // on its end tile (moved there the same tick, as live jumps a stepping stone) ends at 0.
            endDeltaX: forceMovement.getStart().getX() + forceMovement.getEnd().getX() - location.getX(),
            endDeltaY: forceMovement.getStart().getY() + forceMovement.getEnd().getY() - location.getY(),
            startCycleOffset: forceMovement.getSpeed(),
            endCycleOffset: forceMovement.getReverseSpeed(),
            direction: [1024, 1536, 0, 512][forceMovement.getDirection()] ?? forceMovement.getDirection(),
          }
        : undefined,
      forcedMovementEnd: forceMovement
        ? {
            x: forceMovement.getStart().getX() + forceMovement.getEnd().getX(),
            y: forceMovement.getStart().getY() + forceMovement.getEnd().getY(),
            level: location.getZ(),
          }
        : undefined,
    };
    PluginManager.emitCustomEvent("player:sync-view", { player, view });
    return view;
  }

  /** An NPC's glide, from the tile it left to the one it ends on (its own, unless offset). */
  private exactMoveView(move: NpcExactMove | null | undefined, location: Location): ForcedMovementView | undefined {
    if (!move) return undefined;
    return {
      startDeltaX: move.fromX - location.getX(),
      startDeltaY: move.fromY - location.getY(),
      endDeltaX: move.endOffsetX ?? 0,
      endDeltaY: move.endOffsetY ?? 0,
      startCycleOffset: move.startCycles,
      endCycleOffset: move.endCycles,
      direction: move.angle,
    };
  }

  private createActorUpdates(actor: any, maxHitpoints: number, mine: boolean): ActorUpdateView {
    const flags = actor.getUpdateFlag();
    const hits = flags.flagged(Flag.HIT) ? actor.getTickHits() : [];
    const interaction = actor.getInteractingMobile();
    const animation = actor.getAnimation();
    const graphic = actor.getGraphic();
    const canReceiveChat = !actor.isPlayer?.() || actor === this.player ||
      this.player?.getRelations().canReceivePublicChatFrom(actor);
    return {
      forcedChat: canReceiveChat && flags.flagged(Flag.FORCED_CHAT) && actor.getForcedChat() != null
        ? actor.getForcedChat()
        : undefined,
      interactionIndex: flags.flagged(Flag.ENTITY_INTERACTION)
        ? this.interactionIndex(interaction)
        : undefined,
      animation: flags.flagged(Flag.ANIMATION) && animation
        ? { id: animation.getId(), delay: animation.getDelay() }
        : undefined,
      graphics: flags.flagged(Flag.GRAPHIC) ? this.graphicViews(graphic, actor.getSlotGraphics?.()) : undefined,
      hits: hits.length > 0
        ? hits.map((hit: any) => this.hitView(hit, mine))
        : undefined,
      health: (hits.length > 0 || actor.isHealthBarShown?.()) && !actor.isHealthBarHidden?.()
        && actor.isHealthBarVisible?.() !== false
        ? actor.getDisplayedHealth?.()
          ?? { current: actor.getHitpoints(), max: maxHitpoints, bar: actor.getHealthBar?.() ?? undefined }
        : undefined,
    };
  }

  /** Slot 0's graphic and any in other slots; a cleared slot is id -1. */
  private graphicViews(graphic: any, slots?: ReadonlyMap<number, any>): GraphicView[] | undefined {
    const views: GraphicView[] = [];
    if (graphic) views.push({ slot: 0, id: graphic.getId(), height: graphic.getHeight(), delay: graphic.getDelay() });
    for (const [slot, slotGraphic] of slots ?? []) {
      views.push(slotGraphic
        ? { slot, id: slotGraphic.getId(), height: slotGraphic.getHeight(), delay: slotGraphic.getDelay() }
        : { slot, id: -1, height: 0, delay: 0 });
    }
    return views.length > 0 ? views : undefined;
  }

  /**
   * A hitsplat as this player sees it: their own (bright) type for hits on them
   * and hits they dealt, the darker "other" type for everyone else's (RuneLite
   * HitsplatID DAMAGE_ME / DAMAGE_OTHER). A splat the content set keeps its own type, and its
   * max hit form when the roll is one.
   */
  private hitView(hit: any, onMe: boolean): { type: number; damage: number } {
    const own = onMe || (this.player != null && hit.getSource?.() === this.player);
    const set = hit.getSplatType?.(own) ?? null;
    const max = this.maxHitsplatType(hit, onMe, set);
    return {
      type: max ?? set ?? this.hitsplatType(hit.getHitmask(), own),
      damage: hit.getDamage(),
    };
  }

  /**
   * The max hit variant of a hit this player dealt, when it met the "Max hit hitsplats threshold"
   * setting. The client shows it or the ordinary splat by the "Max hit hitsplats" setting; only
   * damage from a weapon or spell roll counts. `mine` is a splat type the content chose, whose own
   * max hit form applies instead of the hitmask's.
   */
  private maxHitsplatType(hit: any, onMe: boolean, mine: number | null = null): number | null {
    if (onMe || this.player == null || hit.getSource?.() !== this.player || hit.isMaxHit?.() !== true) return null;
    if (hit.getDamage() < this.player.getPacketSender().getVarbit(PlayerSession.MAX_HIT_THRESHOLD_VARBIT)) return null;
    if (mine != null) return PlayerSession.MAX_HIT_SPLAT_VARIANTS.get(mine) ?? null;
    const mask = hit.getHitmask();
    if (mask === HitMask.RED) return PlayerSession.DAMAGE_MAX_ME;
    if (mask === HitMask.YELLOW) return PlayerSession.DAMAGE_MAX_ME_YELLOW;
    return null;
  }

  private hitsplatType(mask: HitMask, mine: boolean): number {
    if (mask === HitMask.BLUE) return mine ? 12 : 13;
    if (mask === HitMask.GREEN) return mine ? 65 : 66;
    if (mask === HitMask.YELLOW) return mine ? 22 : 23;
    return mine ? 16 : 17;
  }

  private interactionIndex(target: any): number {
    return target == null ? -1 : target.getIndex() + (target.isPlayer() ? PlayerSession.PLAYER_INTERACTION_OFFSET : 0);
  }

  private faceDirection(from: any, to: any): number {
    return Direction.angleFromDeltas(to.getX() - from.getX(), to.getY() - from.getY());
  }

  private clientDirection(direction: { getX(): number; getY(): number } | null | undefined): number {
    if (!direction) return -1;
    const x = direction.getX();
    const y = direction.getY();
    if (x === 0 && y === 0) return -1;
    return [0, 1, 2, 3, -1, 4, 5, 6, 7][(y + 1) * 3 + x + 1] ?? -1;
  }

  private isBinaryChannelOpen(): boolean {
    const isOpen = this.channel.isOpen;
    if (typeof isOpen === "function") {
      return isOpen.call(this.channel);
    }
    if (typeof isOpen === "boolean") {
      return isOpen;
    }
    if (typeof this.channel.readyState === "number") {
      return this.channel.readyState === 1;
    }
    return true;
  }

  private getBufferedAmount(): number {
    const amount = this.channel.bufferedAmount;
    return typeof amount === "number" && Number.isFinite(amount) && amount > 0
      ? amount
      : 0;
  }

  private recordNetworkPerf(bytes: number, localPlayers: number, localNpcs: number): void {
    if (!ServerPerf.isPeriodicSnapshotEnabled()) return;
    this.networkPerfBytes += bytes;
    this.networkPerfMaxBufferedBytes = Math.max(this.networkPerfMaxBufferedBytes, this.getBufferedAmount());
    const now = Date.now();
    const elapsedMs = now - this.networkPerfStartedAt;
    if (elapsedMs < NETWORK_PERF_LOG_INTERVAL_MS) return;
    console.info("[network-perf]", {
      player: this.player?.getUsername?.() ?? "unknown",
      outboundKiBPerSecond: Number((this.networkPerfBytes / 1024 / (elapsedMs / 1000)).toFixed(1)),
      maxBufferedBytes: this.networkPerfMaxBufferedBytes,
      localPlayers,
      localNpcs,
    });
    this.networkPerfStartedAt = now;
    this.networkPerfBytes = 0;
    this.networkPerfMaxBufferedBytes = 0;
  }

  private closeBackpressuredWebSocket(reason: string): void {
    this.logBackpressure(reason);
    try {
      if (typeof this.channel.close === "function") {
        this.channel.close(WS_CLOSE_BACKPRESSURE, "backpressure");
        return;
      }
      this.channel.disconnect?.();
    } catch (err) {
      console.error("[PlayerSession] failed to close backpressured websocket", err);
    }
  }

  private logBackpressure(reason: string): void {
    const now = Date.now();
    if (now - this.lastBackpressureLogAt < OUTBOUND_BACKPRESSURE_LOG_COOLDOWN_MS) {
      return;
    }
    this.lastBackpressureLogAt = now;
    console.warn("[PlayerSession] outbound_backpressure", {
      reason,
      player: this.player?.getUsername?.() ?? "unknown",
      bufferedAmount: this.getBufferedAmount(),
    });
  }
}
