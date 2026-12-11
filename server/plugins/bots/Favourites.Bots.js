"use strict";

// The scripts and plans a player starred in ::bots, on top of the window's lists. They are the player's own
// (a persisted player attribute, saved with the player like everything else): no file of their own.

const ATTRIBUTE = "bots:favourites";
const KINDS = Object.freeze(["scripts", "plans"]);

const kindOf = (kind) => {
  if (!KINDS.includes(kind)) throw new Error(`Unknown favourites kind ${kind}`);
  return kind;
};

/** The favourites of players, kept in each player's `bots:favourites` attribute ({ scripts: [id], plans: [id] }). */
function createFavourites() {
  return {
    /** The ids `player` starred of `kind` ("scripts" or "plans"). */
    of(player, kind) {
      return new Set(player.getAttribute?.(ATTRIBUTE)?.[kindOf(kind)] ?? []);
    },
    /** Stars `id` or takes the star off; returns whether it is starred now. */
    toggle(player, kind, id) {
      const mine = { scripts: [], plans: [], ...(player.getAttribute?.(ATTRIBUTE) ?? {}) };
      const ids = new Set(mine[kindOf(kind)]);
      const starred = !ids.delete(id);
      if (starred) ids.add(id);
      mine[kind] = [...ids].slice(0, 200);
      player.setAttribute(ATTRIBUTE, mine);
      return starred;
    },
  };
}

module.exports = { createFavourites, FAVOURITES_ATTRIBUTE: ATTRIBUTE };
