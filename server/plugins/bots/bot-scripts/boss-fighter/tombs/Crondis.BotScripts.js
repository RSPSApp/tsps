"use strict";

// The Path of Crondis: water from the falls at the end of each lane to the palm in the middle, past the spears and the acid of the lanes. A hit
// spills half of it.

const { act, gap, keepUp } = require("../raid/Stage.BotScripts");

const FETCH_TICKS = 4;
const FILLED = "You fill your container.";
const EMPTIED = "onto the palm";
/** What a hit there costs: its hitpoints and, of a full container, the way back to the falls. */
const HIT_COST = 12;
const SPILL_COST = 60;
/** So many fetch water, one for each lane; whoever is left keeps the crocodiles off the palm. */
const LANES = 4;

/** How much the container holds, by what the game has said of it. */
function carried({ read, known, room }) {
  for (const line of read.getChat({ types: ["game", "typed"], limit: 20 })) {
    if (line.serial <= (known.heard ?? -1)) continue;
    known.heard = line.serial;
    if (line.tick < known.since) continue;
    if (line.text.startsWith(FILLED)) known.water = room.container.holds;
    else if (line.text.includes(EMPTIED)) known.water = 0;
    else if (line.text.startsWith(room.container.spills)) known.water = Math.ceil((known.water ?? 0) / 2);
  }
  return known.water ?? 0;
}

/** What standing on a tile as the tick `at` begins brings down on the player. */
function hazards({ room: { spears, acid }, known, locs, tick }) {
  const clouds = known.clouds ??= new Map();
  for (const { id, x, y } of locs) if (id === acid.loc && !clouds.has(`${x},${y}`)) clouds.set(`${x},${y}`, { x, y, born: tick });
  for (const [id, { born }] of clouds) if (tick - born > acid.first + acid.tiles) clouds.delete(id);
  return (at, x, y) => {
    const phase = at - (known.began ?? at);
    const spear = spears.at.some((one) => one.y === y && x >= one.x && x <= one.x + spears.reach && spears.strikes.includes((((phase - one.phase) % spears.every) + spears.every) % spears.every));
    const cloud = [...clouds.values()].some((one) => {
      const along = one.y > acid.north ? one.y - y : y - one.y;
      return one.x === x && along >= 1 && along <= acid.tiles && at - one.born === acid.first + Math.floor(along / acid.tilesPerTick);
    });
    return spear || cloud;
  };
}

/** Down or up a lane, a tile at a time out of the way of what crosses it. */
function lane(stage, floor, goal, water) {
  const struck = hazards(stage);
  const worth = HIT_COST + (water ? SPILL_COST : 0);
  act(stage, { floor, cost: (ahead, x, y) => (struck(stage.tick + ahead + 1, x, y) ? worth : 0), far: (x, y) => gap({ x, y }, goal) });
}

/** The lanes that are the player's to fetch from: each its own, or more than one of them in a small party. */
function ownLanes({ room: { lanes, raiders, slot } }) {
  const waters = raiders.slice(0, LANES);
  const mine = waters.indexOf(slot);
  return lanes.filter((_, lane) => mine >= 0 && lane % waters.length === mine);
}

/** From the palm the falls to the south are just out of sight: one is full until it is seen empty. */
function full({ locs, known, room }, { x, y }) {
  const dry = known.dry ??= new Map();
  const seen = locs.find((loc) => loc.x === x && loc.y === y && loc.name === "Waterfall");
  if (seen) dry.set(`${x},${y}`, seen.id !== room.waterfall);
  return !dry.get(`${x},${y}`);
}

function turn(stage) {
  const { read, write, room, known, visit, fight, tick, me, npcs } = stage;
  hazards(stage);
  const water = carried(stage);
  const guards = !ownLanes(stage).length;
  keepUp(stage, { protect: null, boost: guards, style: guards ? "melee" : null });
  if (!read.getInventory().some(({ id }) => id === room.container.id)) {
    const item = read.getGroundItems({ radius: 32 }).filter(({ id }) => id === room.container.id).sort((a, b) => gap(a, me) - gap(b, me))[0];
    if (item && fight.clickDue(visit, "container", tick, FETCH_TICKS)) write.pickup(item.x, item.y, item.id);
    return;
  }
  const lanes = room.lanes;
  const here = lanes.find(({ floor }) => me.x >= floor.minX && me.x <= floor.maxX && me.y >= floor.minY && me.y <= floor.maxY);
  if (water > 0) {
    if (here && me.y !== here.mouth.y) {
      lane(stage, here.floor, { x: me.x, y: here.mouth.y }, water);
      return;
    }
    const palm = npcs.find(({ id }) => room.palm.includes(id));
    if (palm && fight.clickDue(visit, "water", tick, FETCH_TICKS)) write.interactNpc(palm.index, "Water");
    return;
  }
  const way = ownLanes(stage).filter(({ fall }) => full(stage, fall)).sort((a, b) => gap(a.end, me) - gap(b.end, me))[0];
  const beast = !way ? npcs.filter(({ id, hitpoints }) => id === room.crocodile && hitpoints > 0).sort((a, b) => gap(a, me) - gap(b, me))[0] : null;
  if (!way) {
    if (here && me.y !== here.mouth.y) lane(stage, here.floor, { x: me.x, y: here.mouth.y }, 0);
    else if (beast) act(stage, { target: beast, style: "melee", chase: true });
    return;
  }
  if (here === way && me.y === way.end.y) {
    if (fight.clickDue(visit, "fill", tick, FETCH_TICKS)) write.interactLoc(way.fall.x, way.fall.y, room.waterfall, "Fill");
  } else if (here === way) lane(stage, way.floor, { x: me.x, y: way.end.y }, 0);
  else if (here && me.y !== here.mouth.y) lane(stage, here.floor, { x: me.x, y: here.mouth.y }, 0);
  else write.walk(way.mouth.x, way.mouth.y, true);
}

module.exports = { hazards, turn };
