"use strict";

// The Nylocas: each is hurt only by its own style, so everyone has a style that is theirs first and helps with the others; then Vasilias,
// who changes his: struck and prayed against in the style he has at the time.

const { act, from, inside, keepUp, rank } = require("../raid/Stage.BotScripts");

const STYLES = ["melee", "ranged", "magic"];
/** How many tiles nearer one of another style has to be: than one the player holds the weapon for, and than one of its own. */
const SWITCH_TILES = 3;
const OTHERS_TILES = 4;
/** One that goes for the team or eats at a support goes first; one that somebody else is at already, last. */
const RUSH_TILES = 2;
const TAKEN_TILES = 8;
/** So long after a blow a little one is reckoned dead; one the player cannot get a blow in at for so long is left for a while. */
const SPENT_TICKS = 4;
const STUCK_TICKS = 6;
const LEFT_TICKS = 10;
const LITTLE_SIZE = 1;
const SPOT_COST = 0.1;

/** The one to strike next: near, in the style at hand or the player's own, and nobody else's. */
function pick({ styles, aggressive, floor }, { npcs, players, me, own, tick }, mine, leave) {
  const taken = new Set(players.filter((player) => player.interactingIndex >= 0 && !player.interactingPlayer).map((player) => player.interactingIndex));
  const score = (npc) => from(me, npc) + (styles[npc.id] === own ? 0 : SWITCH_TILES) + (styles[npc.id] === mine ? 0 : OTHERS_TILES)
    - (aggressive.includes(npc.id) ? RUSH_TILES : 0) + (taken.has(npc.index) && npc.size <= LITTLE_SIZE ? TAKEN_TILES : 0)
    // Two that would choose alike do not.
    + ((npc.index + me.index) % 3) / 2;
  return npcs.filter((npc) => styles[npc.id] && npc.hitpoints > 0 && inside(floor, npc) && (leave.get(npc.index) ?? 0) <= tick)
    .sort((a, b) => score(a) - score(b))[0] ?? null;
}

function turn(stage) {
  const { room, known, npcs, me, tick } = stage;
  const { vasilias } = room;
  const boss = npcs.find(({ id }) => vasilias.styles[id]);
  if (boss) {
    const style = vasilias.styles[boss.id];
    keepUp(stage, { protect: style, target: boss.id });
    act(stage, { target: boss, style, chase: true, floor: room.floor });
    return;
  }
  const mine = STYLES[rank(stage) % STYLES.length];
  const leave = known.leave ??= new Map();
  const waits = stage.queries.attackDelay(stage.read.self());
  const held = npcs.find((npc) => npc.index === known.at && npc.hitpoints > 0 && room.styles[npc.id] === known.style);
  if (held && known.waits !== undefined && waits > known.waits) {
    // That was a blow: on to the next, while this one's on its way.
    known.since = tick;
    if (held.size <= LITTLE_SIZE) leave.set(held.index, tick + SPENT_TICKS);
  } else if (waits > 0) known.since = tick;
  else if (held && tick - known.since > STUCK_TICKS) leave.set(held.index, tick + LEFT_TICKS);
  known.waits = waits;
  const target = held && (leave.get(held.index) ?? 0) <= tick ? held : pick(room, stage, mine, leave);
  if (target?.index !== known.at) known.since = tick;
  known.at = target?.index ?? null;
  known.style = target ? room.styles[target.id] : null;
  const rushers = npcs.filter((npc) => room.aggressive.includes(npc.id) && npc.interactingPlayer && npc.interactingIndex === me.index);
  keepUp(stage, { protect: rushers.length ? room.styles[rushers.sort((a, b) => b.size - a.size)[0].id] : null, target: target?.id, boost: false });
  act(stage, {
    target, style: known.style ?? mine, fast: true, chase: true, floor: room.floor,
    far: target ? undefined : (x, y) => Math.max(Math.abs(x - room.middle.x), Math.abs(y - room.middle.y)),
    cost: (ahead, x, y) => (Math.abs(x - room.middle.x) + Math.abs(y - room.middle.y)) * SPOT_COST,
  });
}

module.exports = { turn, pick };
