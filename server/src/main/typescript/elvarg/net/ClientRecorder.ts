import type { Player } from "../game/entity/impl/player/Player";
import { clientContent, clientSnapshot } from "./NetworkBuilder";

/** Everyone further off is outside the scene the client holds. */
const MAX_RADIUS = 64;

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
 * what the player's client sees.
 */
export function recordClient(player: Player, radius: number | null, onTick: (tick: RecordedTick) => void): ClientRecorder {
  if (player.getSession().isRecorded()) throw new Error(`${player.getUsername()} is already being recorded`);
  let frames: Buffer[] = [];
  let start = false;
  let stopped = false;
  player.getSession().setRecording({
    radius: radius === null ? null : Math.max(1, Math.min(MAX_RADIUS, Math.trunc(radius))),
    onStart: () => {
      start = true;
      frames = clientSnapshot(player);
    },
    onFrame: (frame) => frames.push(frame),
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
