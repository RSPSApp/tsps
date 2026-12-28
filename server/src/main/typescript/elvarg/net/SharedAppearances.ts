import type { Player } from "../game/entity/impl/player/Player";

let encoded: Map<Player, Buffer> | undefined;

/**
 * The appearance blocks encoded while one tick's frames are sent. Nothing changes a player between two viewers' frames, so
 * each one's block is encoded once and not once per viewer. Outside that there are none: a login's first frame encodes its own.
 */
export const SharedAppearances = {
  during(send: () => void): void {
    encoded = new Map();
    try {
      send();
    } finally {
      encoded = undefined;
    }
  },
  get: (player: Player): Buffer | undefined => encoded?.get(player),
  add(player: Player, block: Buffer): void {
    encoded?.set(player, block);
  },
};
