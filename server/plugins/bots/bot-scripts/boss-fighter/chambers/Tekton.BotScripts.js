"use strict";

// Tekton: struck where he stands, off the two sides his swings take as he turns to them, with his Defence worn down first; and from his
// anvil's sparks everyone keeps moving.

const { from, keepUp, weakening } = require("../raid/Stage.BotScripts");
const { apart, engage, living, thrown, under } = require("./Room.BotScripts");

const UNDER_COST = 20;
const WAKE_TILES = 2;
/** Two sparks fly at each of them: whoever stands with the others takes theirs, too. */
const SPARK_TILES = 4;
const SPARK_COST = 3;
const SPARKS_HITPOINTS = 75;

function turn(stage) {
  const { room, chambers } = stage;
  const him = living(stage, room.npcs)[0];
  const works = him?.id === room.anvil;
  const asleep = him?.id === room.idle;
  // On his way he only goes round after whoever moves: he stands to fight where somebody waits for him.
  const target = him && room.fights.includes(him.id) ? him : null;
  keepUp(stage, { protect: "melee", style: "melee", target: target?.id, above: works ? SPARKS_HITPOINTS : 0 });
  const special = target && weakening(stage, him, chambers.weakens) ? chambers.weakens.weapon : null;
  const sparks = under(thrown(stage, room.sparks), works ? 8 : 4);
  const loose = works ? apart(stage, SPARK_TILES, SPARK_COST) : () => 0;
  const on = (x, y) => him && x >= him.x && x < him.x + him.size && y >= him.y && y < him.y + him.size;
  engage(stage, {
    target, style: "melee", special,
    // He wakes for whoever comes near.
    far: asleep ? (x, y) => Math.max(0, from({ x, y }, him) - WAKE_TILES) : undefined,
    harm: (tick, x, y) => sparks(tick, x, y) + loose(x, y) + (on(x, y) ? UNDER_COST : 0), wields: special ? ({ name }) => name === special : null,
  });
}

module.exports = { turn };
