"use strict";

// The scripts and plans a player starred in ::bots: kept per account in data/saves/bots-favourites.json
// ({ "<username>": { scripts: [id], plans: [id] } }), shown at the top of the window's lists.

const fs = require("node:fs");
const path = require("node:path");

const KINDS = Object.freeze(["scripts", "plans"]);

/** A store over `file` (default data/saves/bots-favourites.json), read once and written on every change. */
function createFavourites(file = path.join(process.cwd(), "data", "saves", "bots-favourites.json")) {
  let users = null;
  const load = () => {
    if (users) return users;
    try {
      users = JSON.parse(fs.readFileSync(file, "utf8")) ?? {};
    } catch {
      users = {};
    }
    return users;
  };
  const key = (username) => String(username ?? "").toLowerCase();
  return {
    /** The ids `username` starred of `kind` ("scripts" or "plans"). */
    of(username, kind) {
      if (!KINDS.includes(kind)) throw new Error(`Unknown favourites kind ${kind}`);
      return new Set(load()[key(username)]?.[kind] ?? []);
    },
    /** Stars `id` or takes the star off; returns whether it is starred now. */
    toggle(username, kind, id) {
      if (!KINDS.includes(kind)) throw new Error(`Unknown favourites kind ${kind}`);
      const mine = (load()[key(username)] ??= { scripts: [], plans: [] });
      const ids = new Set(mine[kind] ?? []);
      const starred = !ids.delete(id);
      if (starred) ids.add(id);
      mine[kind] = [...ids];
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, `${JSON.stringify(users, null, 2)}\n`);
      } catch (error) {
        console.warn(`[Bots] could not save favourites: ${error.message}`);
      }
      return starred;
    },
  };
}

module.exports = { createFavourites };
