"use strict";

// The Path of Apmeken: waves of baboons, each kind best met with one style, while one of the team is shown what goes wrong in the room and
// says it aloud. Everyone then mends a part of it: a potion for each vent, a hammer for each support, and all to whoever sees the corruption.

const { act, gap, inside, keepUp } = require("../raid/Stage.BotScripts");
const { plain } = require("../raid/Party.BotScripts");
const Supplies = require("../Supplies.BotScripts");

const LINES = 40;
const CLICK_TICKS = 4;
const POOL_COST = 30;
const BLAST_COST = 40;
/** A volatile one so near is about to reach whoever stands there. */
const BLAST_TILES = 2;
/** So long before it is judged the potion is poured for those who are here. */
const LAST_POUR = 3;

const held = ({ read }, id) => read.getInventory().find((item) => item.id === id);

/** What is wrong and since when, by what the game shows the player or a raider says aloud (in the tombs only the party is in view); null when it is mended or over. */
function trouble({ read, room, known, me, players, tick }) {
  for (const line of read.getChat({ types: ["game", "typed", "public"], limit: LINES })) {
    if (line.serial <= (known.heard ?? -1) || line.tick < known.since) continue;
    known.heard = line.serial;
    const text = plain(line.text);
    const aloud = line.type === "public";
    const seen = !aloud && room.hazards.find(({ shown }) => text.includes(shown));
    const told = aloud && players.some(({ name }) => name === line.from) && room.hazards.find(({ says }) => text === says);
    if (seen) known.trouble = { ...seen, tick: line.tick, mine: true, tell: true };
    else if (told && !(known.trouble && tick - known.trouble.tick < room.judged)) known.trouble = { ...told, tick: line.tick, mine: false, by: line.from };
    else if (!aloud && known.trouble && [known.trouble.mended, known.trouble.repeat].some((words) => words && text.includes(words))) known.trouble.done = true;
  }
  const now = known.trouble;
  if (!now || now.done || tick - now.tick >= room.judged) return null;
  return { ...now, seer: now.mine ? me : players.find(({ name }) => name === now.by) };
}

/** The player's own part of what is to be mended: each the one of its number, or more of them in a smaller team. */
const ownPart = ({ room: { raiders, slot } }, places) => places[raiders.indexOf(slot)] ?? null;

/** Takes what is missing from the crates, with room made for it. True while it is at it. */
function stockUp(stage) {
  const { room, read, write, sdk, fight, visit, tick, locs } = stage;
  const lacks = room.crates.find(({ item }) => !held(stage, item));
  if (!lacks) return false;
  if (!fight.clickDue(visit, "crate", tick, CLICK_TICKS)) return true;
  if (read.getInventory().length >= 28) Supplies.eat(sdk);
  const crate = locs.filter((loc) => loc.id === lacks.loc && inside(room.floor, loc)).sort((a, b) => gap(a, stage.me) - gap(b, stage.me))[0];
  if (crate) write.interactLoc(crate.x, crate.y, crate.id, crate.options[0]);
  return true;
}

/** Mends the player's part. True while there is something of it to do. */
function mend(stage, floor, cost) {
  const { room, write, me, players, fight, visit, tick, known } = stage;
  const now = trouble(stage);
  if (known.trouble?.tell) {
    known.trouble.tell = false;
    write.say(known.trouble.says);
  }
  if (!now) return false;
  const walk = (goal, within = 0) => act(stage, { floor, cost, far: (x, y) => Math.max(0, gap({ x, y }, goal) - within) });
  const pour = () => {
    const potion = held(stage, room.potion);
    if (potion && fight.clickDue(visit, "pour", tick, CLICK_TICKS)) write.useItem(potion.slot, "Pour");
  };
  if (now.kind === "roof") {
    const support = ownPart(stage, room.supports);
    if (!support) return false;
    if (gap(me, support) > 3) walk(support, 2);
    else if (fight.clickDue(visit, "mend", tick, CLICK_TICKS)) write.interactLoc(support.x, support.y, room.support, "Repair");
    return true;
  }
  if (now.kind === "vents") {
    const vent = ownPart(stage, room.vents);
    if (!vent) return false;
    if (me.x !== vent.x || me.y !== vent.y) walk(vent);
    else pour();
    return true;
  }
  if (!now.seer) return false;
  if (!now.mine) {
    if (gap(me, now.seer) > 1) walk(now.seer, 1);
    return true;
  }
  const near = players.filter((one) => gap(one, me) <= 1).length;
  if (near >= room.raiders.length - 1 || (near && tick - now.tick >= room.judged - LAST_POUR)) pour();
  return true;
}

function turn(stage) {
  const { room, npcs, locs, me } = stage;
  const { floor, baboons } = room;
  const alive = npcs.filter(({ id, hitpoints }) => hitpoints > 0 && baboons.some(({ ids }) => ids.includes(id))).map((npc) => ({ npc, kind: baboons.find(({ ids }) => ids.includes(npc.id)) }));
  const pools = new Set(locs.filter(({ id }) => id === room.pool).map(({ x, y }) => `${x},${y}`));
  const blasts = alive.filter(({ kind }) => kind.blasts).map(({ npc }) => npc);
  const cost = (_, x, y) => (pools.has(`${x},${y}`) ? POOL_COST : 0) + (blasts.some((one) => gap(one, { x, y }) <= BLAST_TILES) ? BLAST_COST : 0);
  const shots = alive.filter(({ kind }) => kind.strikes && kind.strikes !== "melee").map(({ kind }) => kind.strikes);
  const magic = shots.filter((style) => style === "magic").length;
  const prey = alive.sort((a, b) => a.kind.last - b.kind.last || gap(a.npc, me) - gap(b.npc, me))[0];
  keepUp(stage, { protect: !shots.length ? "melee" : magic * 2 >= shots.length ? "magic" : "ranged", boost: false, style: prey?.kind.weak ?? null });
  if (mend(stage, floor, cost)) return;
  if (stockUp(stage)) return;
  act(stage, { floor, cost, target: prey?.npc ?? null, style: prey?.kind.weak });
}

module.exports = { turn, trouble };
