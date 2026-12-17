"use strict";

/**
 * The Mimic, the elite-clue casket boss (see docs/mimic.md for behaviour and sources).
 *
 * Behaviour comes from https://oldschool.runescape.wiki/w/The_Mimic (and the
 * Strange casket transcript for the dialogue). Near-Reality is a behaviour oracle
 * only (leaked dump, no license, no code ported): values taken from it alone are
 * marked NR-only where they are used, and the PR lists them.
 * Combat stats, drops and spawns already exist in data/definitions; this plugin adds
 * the private fight: entry, challenge, attack script, minions, stomp and exit.
 * Deaths respawn as whirlpools via the engine (it clears the transformation first).
 *
 * Estimates (no capture yet): DISTURB/wake ranges, throw-adjacent timings, the exact
 * candy flight arc, and the challenge transform having no animation. Elite and master
 * Treasure Trails caskets hand out the Mimic through Reward.Mimic's
 * "treasure-trails:mimic-casket" answer. Kills.Mimic times the fight from the challenge to the
 * killing blow: the kill count, fight duration and personal best.
 */

const Shared = require("./mimic/Shared.Mimic");
const Lair = require("./mimic/Lair.Mimic");
const Challenge = require("./mimic/Challenge.Mimic");
const Fight = require("./mimic/Fight.Mimic");
const Kills = require("./mimic/Kills.Mimic");
const Minions = require("./mimic/Minions.Mimic");
const Commands = require("./mimic/Commands.Mimic");
const Dialogue = require("./mimic/Dialogue.Mimic");
const Reward = require("./mimic/Reward.Mimic");
const Retrieval = require("./mimic/Retrieval.Mimic");

module.exports = {
  name: "Mimic",
  description: "The Mimic, the elite clue casket boss: the Strange casket dialogue and the fight.",
  members: true,
  register(api) {
    Shared.bind(api);
    Lair.attach(api);
    Challenge.attach(api);
    Fight.attach(api);
    Kills.attach(api);
    Minions.attach(api);
    Commands.attach(api);
    Retrieval.attach(api);
    Dialogue.attach(api);
    Reward.attach(api);
  },
};
