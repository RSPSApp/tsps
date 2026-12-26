"use strict";

// One tick against a horde that comes in waves (`horde` in sdk.data's bossFight: the Fight Cave): several monsters of several styles at
// once. It prays against the worst of what can reach it, kills them in their order, keeps what hits harder close by off itself, and
// between waves drinks, eats and goes back to where it waits for the next.

const Cues = require("./Cues.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const SIGHT = 64;
/** Something farther off than this does not reach the player yet. */
const SHOOTS_FROM = 16;
/** From where a monster that has to come close is prayed against. */
const COMES_CLOSE = 3;
const WAIT_TILES = 3;
const STEP_TICKS = 2;
/** Between waves it drinks from this much of its prayer, and eats from this much of its hitpoints. */
const REST_PRAYER_RATIO = 0.6;
const REST_HITPOINTS_RATIO = 0.6;

const apart = (tile, npc) => Cues.distanceTo(tile, npc, npc.size ?? 1).tiles;

/** What a monster does to a player so near to it. */
const styleOf = (monster, tiles) => (tiles <= 1 && monster.close ? monster.close : monster.uses);

/**
 * The style to pray against: of what is on the player and can reach it, the hardest hitter's; null with nothing near. A player who
 * `flicks` goes by their turns: only what strikes next counts (`waits`: the ticks until its next blow), and the hardest of those; the
 * last one shows what it does from afar by its wind-up (a cue), and between those the prayer is free for the others.
 */
function worst(foes, flicks = false) {
  const near = foes.filter(({ monster, tiles, onMe, sees }) => onMe && !(flicks && monster.last && tiles > 1) && sees !== false && tiles <= (monster.uses === "melee" ? COMES_CLOSE : SHOOTS_FROM));
  const soonest = flicks ? Math.min(...near.map(({ waits = 0 }) => waits)) : Infinity;
  const [hardest] = near.filter(({ waits = 0 }) => waits <= soonest).sort((a, b) => b.hits - a.hits || a.tiles - b.tiles);
  return hardest ? styleOf(hardest.monster, hardest.tiles) : null;
}

/** The ticks from the next one until a monster's turn, by the last blow it was seen to strike; 0 once it may at any time. */
function waitOf(visit, npc, monster, tick) {
  visit.blows ??= new Map();
  if (monster.blows?.includes(npc.animation)) visit.blows.set(npc.index, npc.animationTick);
  const last = visit.blows.get(npc.index);
  return last === undefined ? 0 : Math.max(0, last + monster.every - (tick + 1));
}

/** Whether what shoots has a clear line to the player from its nearest tile. */
function seesMe(sdk, npc, monster, me) {
  if (monster.uses === "melee") return true;
  const size = npc.size ?? 1;
  const from = { x: Math.min(Math.max(me.x, npc.x), npc.x + size - 1), y: Math.min(Math.max(me.y, npc.y), npc.y + size - 1), z: me.z };
  return sdk.client.queries.projectileClear(sdk.client.read.self(), from, me);
}

/**
 * Who to attack: one that is to be drawn off (`draw`) and is not on the player yet, else by their order; the one it is on until that is
 * dead. What was drawn off is left alone while the last one stands.
 */
function pick(foes, current) {
  const last = foes.some(({ monster }) => monster.last);
  const wanted = foes.filter(({ monster, onMe }) => !(monster.draw && onMe && last));
  const rank = ({ npc, monster, tiles }) => [monster.order, npc.index === current ? 0 : 1, tiles];
  return wanted.sort((a, b) => { const [x, y] = [rank(a), rank(b)]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; })[0] ?? null;
}

/** A tile to step back to from something that hits harder beside it (`close`), still in reach of it; or null. */
function stepBack(foes, me, blocked) {
  const beside = foes.filter(({ monster, tiles, onMe }) => onMe && monster.close && tiles <= 1);
  if (!beside.length) return null;
  const tiles = [];
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) if (dx || dy) tiles.push({ x: me.x + dx, y: me.y + dy, z: me.z });
  const room = (tile) => Math.min(...beside.map(({ npc }) => apart(tile, npc)));
  return tiles.filter((tile) => room(tile) > 1 && !blocked(tile)).sort((a, b) => room(b) - room(a))[0] ?? null;
}

function foesOf(sdk, state, { horde }, me, tick) {
  state.hardest ??= {};
  const hits = (id) => (state.hardest[id] ??= sdk.data.db.monsters({ npc: id })[0]?.maxHit ?? 1);
  return sdk.client.read.getNearbyNpcs({ radius: SIGHT }).filter((npc) => horde.monsters[npc.id]).map((npc) => ({
    npc, monster: horde.monsters[npc.id], hits: hits(npc.id), tiles: apart(me, npc), onMe: npc.interactingPlayer && npc.interactingIndex === me.index,
    waits: waitOf(state.visit, npc, horde.monsters[npc.id], tick), sees: seesMe(sdk, npc, horde.monsters[npc.id], me),
  }));
}

/** One tick of it. `fight` is what the script does alike against every boss (Fight.BotScripts). */
function turn(ctx, onMap, skill, fight, random = Math.random) {
  const { sdk, state, params, log } = ctx;
  const { read, write, queries } = sdk.client;
  const { visit } = state;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) return;
  const boss = fight.placed(sdk, onMap);
  const all = foesOf(sdk, state, boss, me, tick);
  // Over with the last one's death, or when the game says so (`over`).
  const chat = read.getChat({ limit: 10 });
  visit.since ??= chat.at(-1)?.serial ?? -1;
  const { over } = boss.horde;
  const beaten = over ? chat.some(({ serial, text }) => serial > visit.since && text.startsWith(over)) : all.some(({ npc, monster }) => monster.last && npc.hitpoints <= 0);
  if (beaten && visit.killedAt === -Infinity) {
    state.kills += 1;
    visit.killedAt = tick;
    visit.leaving = params.kills > 0 && state.kills >= params.kills ? fight.DONE : fight.KILLED;
    log(`Kill ${state.kills}: ${boss.name}`);
  }
  const foes = all.filter(({ npc }) => npc.hitpoints > 0);
  Cues.remember(visit.memory, boss, { tick, myIndex: me.index, projectiles: [], graphics: [], me, bodies: foes.map(({ npc }) => npc) }, skill, random);
  const { style: own, distance = 1 } = queries.attackReach(read.self());
  const last = foes.find(({ monster }) => monster.last);
  const cue = Cues.incomingStyle(visit.memory, boss, tick) ?? (last && !skill.flicks ? visit.memory.last : null);
  fight.pray(sdk, state, { style: foes.length ? cue ?? worst(foes, skill.flicks) : null, fighting: foes.length > 0 }, own, skill);

  // It keeps more in hand than the hardest blow of what it does not pray against.
  const eatAt = Math.min(me.maxHitpoints * 0.75, Math.max(boss.safeHitpoints, me.maxHitpoints * (foes.length ? skill.eatAtRatio : REST_HITPOINTS_RATIO)));
  if (me.hitpoints <= eatAt) Supplies.eat(sdk);
  const drank = Supplies.restorePrayer(sdk, foes.length ? undefined : REST_PRAYER_RATIO);
  if (!drank && skill.boosts && foes.length) Supplies.boost(sdk, own);
  if (!foes.length || !drank) Supplies.dropVial(sdk);
  if (read.getDialog()) {
    write.continueDialog();
    return;
  }
  if (Supplies.wearAgain(sdk, state.worn)) return;
  const blocked = (tile) => queries.tileBlocked(read.self(), tile);
  const target = pick(foes, visit.mainIndex);
  if (!target) {
    visit.mainIndex = null;
    if (Math.max(Math.abs(me.x - boss.centre.x), Math.abs(me.y - boss.centre.y)) > WAIT_TILES && fight.clickDue(visit, "wait", tick)) write.walk(boss.centre.x, boss.centre.y, true);
    return;
  }
  const back = distance > 1 && queries.attackDelay(read.self()) > 0 ? stepBack(foes, me, blocked) : null;
  if (back) {
    if (fight.clickDue(visit, "back", tick, STEP_TICKS)) write.walk(back.x, back.y, true);
    return;
  }
  visit.mainIndex = target.npc.index;
  if (fight.attackDue(sdk, visit, me, target.npc, tick)) write.interactNpc(target.npc.index, "Attack");
}

module.exports = { turn, worst, pick, stepBack, waitOf };
