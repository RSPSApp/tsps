"use strict";

// The Ice Demon: everyone chops kindling with the tools from the floor and feeds the braziers until his storm is gone, and then he is struck
// with what demons fear.

const { keepUp, rank } = require("../raid/Stage.BotScripts");
const { engage, living, seek, thrown, under } = require("./Room.BotScripts");
const { click, drop, held, nearest, room: makeRoom } = require("./Errand.BotScripts");

const THROWN_COST = 14;

/** Clicks it; with nothing of the kind left (it may all be over) it goes to see how he is. */
const work = (stage, loc) => (loc ? click(stage, loc) : seek(stage));

/** Takes the tools, chops till its hands are full and brings that to the brazier that is its own, or whichever burns. */
function thaw(stage) {
  const { room, known, me, players } = stage;
  const { kindling } = room;
  const missing = room.tools.find(({ item }) => !held(stage, new RegExp(item, "i")));
  if (missing) {
    if (makeRoom(stage)) work(stage, nearest(stage, [missing.loc]));
    return;
  }
  const carried = held(stage, kindling.item)?.amount ?? 0;
  if (carried >= kindling.most) known.carries = true;
  if (!carried) known.carries = false;
  if (!known.carries) {
    if (carried || makeRoom(stage)) work(stage, nearest(stage, [room.sapling]));
    return;
  }
  const braziers = stage.locs.filter(({ id }) => room.braziers.includes(id)).sort((a, b) => a.x - b.x || a.y - b.y);
  work(stage, braziers[rank({ me, players }) % braziers.length]);
}

function turn(stage) {
  const { room, known, npcs, sdk } = stage;
  const demon = living(stage, [room.demon])[0] ?? null;
  // He doesn't show from the saplings: frozen until he was seen otherwise.
  if (demon) known.thawed = true;
  if (!known.thawed || npcs.some(({ id }) => id === room.frozen)) {
    keepUp(stage, { protect: null, boost: false });
    thaw(stage);
    return;
  }
  if (demon) drop(stage, room.tools.map(({ item }) => new RegExp(item, "i")).concat(room.kindling.item));
  const bane = ({ id }) => room.harmedBy.includes(id);
  const armed = [...stage.read.getInventory(), ...stage.read.getEquipment()].find(bane);
  const style = armed ? sdk.data.db.item(armed.id)?.attackRange > 2 ? "ranged" : "melee" : "ranged";
  keepUp(stage, { protect: "ranged", style, target: demon?.id });
  const drops = under(room.throws.flatMap((each) => thrown(stage, each)), THROWN_COST);
  engage(stage, { target: demon, style, wields: armed ? bane : null, harm: drops });
}

module.exports = { turn };
