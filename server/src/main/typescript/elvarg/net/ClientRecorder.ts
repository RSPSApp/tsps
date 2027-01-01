import { Player } from "../game/entity/impl/player/Player";
import { RegionManager } from "../game/collision/RegionManager";
import { Location } from "../game/model/Location";
import { World } from "../game/World";
import { BotPlayerSession } from "./BotPlayerSession";
import { clientContent, clientSnapshot, sceneOnlySnapshot, soundSnapshot } from "./NetworkBuilder";
import { ServerPacketId } from "./protocol/ServerPackets";

/** Everyone further off is outside the scene the client holds. */
const MAX_RADIUS = 64;

const SOUND_OPCODES = new Set<number>([ServerPacketId.SOUND, ServerPacketId.PLAY_JINGLE, ServerPacketId.PLAY_SONG]);

/**
 * Links a player is sent are left out: they are for that moment and that player, and can hold a code that lets them in
 * somewhere. Nothing opens while a recording plays either.
 */
const LEFT_OUT = new Set<number>([ServerPacketId.URL_OPEN]);

/**
 * What a client is sent for one world tick. `start` marks a whole new stream (the first tick, or the player got another
 * session): whoever plays it clears the world first.
 */
export type RecordedTick = { tick: number; start: boolean; data: Buffer };

export type ClientRecorder = {
  /** The greeting and custom content a client needs before any start: the same for every player of this world. */
  content(): Buffer;
  /** Ends the recording. Safe to call twice. */
  stop(): void;
};

/**
 * Records `player` as a client watching them would be sent, from the next tick: a stream of its own, so neither their client, their
 * script nor their view changes. Players and NPCs within `radius` tiles are in it, also those the player does not see; null records
 * what the player's client sees. Without `sound`, sound effects, jingles and songs are left out.
 */
export function recordClient(player: Player, radius: number | null, onTick: (tick: RecordedTick) => void, sound = true): ClientRecorder {
  if (player.getSession().isRecorded()) throw new Error(`${player.getUsername()} is already being recorded`);
  return record(player, radius, onTick, clientSnapshot, sound);
}

function record(
  player: Player, radius: number | null, onTick: (tick: RecordedTick) => void, snapshot: (player: Player) => Buffer[], sound: boolean,
): ClientRecorder {
  let frames: Buffer[] = [];
  let start = false;
  let stopped = false;
  player.getSession().setRecording({
    radius: radius === null ? null : Math.max(1, Math.min(MAX_RADIUS, Math.trunc(radius))),
    onStart: () => {
      start = true;
      frames = sound ? [...snapshot(player), ...soundSnapshot(player)] : snapshot(player);
    },
    onFrame: (frame) => {
      if (!LEFT_OUT.has(frame[0]) && (sound || !SOUND_OPCODES.has(frame[0]))) frames.push(frame);
    },
    onTickEnd: (tick) => {
      onTick({ tick, start, data: Buffer.concat(frames) });
      start = false;
      frames = [];
    },
  });
  return {
    content: () => Buffer.concat(clientContent(player)),
    stop: () => {
      if (!stopped) player.getSession()?.setRecording(null);
      stopped = true;
    },
  };
}

/** The scene a client holds reaches at least this far from its middle: a wider place needs more than one recording. */
export const MAX_AREA_RADIUS = 48;

/**
 * Records a place, with nobody there as well: what a client would be sent whose player stood at `centre`, unseen, and saw everything
 * within `radius` tiles; without an interface, as it is nobody's. The place is awake while it is recorded, as with a player near.
 */
export function recordArea(centre: { x: number; y: number; level: number }, radius: number, onTick: (tick: RecordedTick) => void, sound = true): ClientRecorder {
  if (!(radius >= 0 && radius <= MAX_AREA_RADIUS)) throw new RangeError(`A recorded area reaches at most ${MAX_AREA_RADIUS} tiles from its middle`);
  RegionManager.loadMapFiles(centre.x, centre.y);
  const observer = new Player(new BotPlayerSession(), new Location(centre.x, centre.y, centre.level));
  observer.setUsername("Area");
  observer.setAppearanceHidden(true);
  observer.setNpcViewDistance(radius);
  const recorder = record(observer, radius, onTick, sceneOnlySnapshot, sound);
  World.addObserver(observer);
  return {
    content: recorder.content,
    stop: () => {
      recorder.stop();
      World.removeObserver(observer);
    },
  };
}
