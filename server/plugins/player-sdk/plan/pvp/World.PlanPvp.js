"use strict";

// The plan's view of the world for drawing PvP kits: whether this is a members world, and the game's static data.
// The plan may know anything; this is the little the kit draw needs.

const { gameData } = require("../../Data.PlayerSdk");
const { DataServer } = require("../../DataServer.PlayerSdk");

/** The world as the plan sees it, in the grouped shape the kit modules read. */
function server() {
  const view = require("../../Handles.PlayerSdk").planView();
  return { client: { queries: view, read: view }, data: { server: DataServer } };
}

/** The game's static definitions (item ids, combat level, spells). */
const data = () => gameData();

/** A value built on first use, not when the module loads. */
function once(build) {
  let value;
  return () => (value ??= build());
}

module.exports = { server, data, once };
