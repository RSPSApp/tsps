"use strict";

// One tick against a horde that comes in waves (`horde` in sdk.data's bossFight: the Fight Cave): several monsters of several styles at
// once. It prays against the worst of what can reach it, kills them in their order, keeps what hits harder close by off itself, and
// between waves drinks, eats and goes back to where it waits for the next.

const Cues = require("./Cues.BotScripts");
const Stand = require("./Stand.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const SIGHT = 64;
/** Something farther off than this does not reach the player yet. */
const SHOOTS_FROM = 16;
/** From where a monster that has to come close is prayed against. */
const COMES_CLOSE = 3;
const WAIT_TILES = 3;
/** How long it waits behind cover for something to come into view. */
const STANDOFF_TICKS = 12;
/** How often it thinks again about where to stand. */
const THINK_TICKS = 2;
const STEP_TICKS = 2;
/** Between waves it drinks from this much of its prayer, and eats from this much of its hitpoints. */
const REST_PRAYER_RATIO = 0.6;
const REST_HITPOINTS_RATIO = 0.6;

/** What each protection a client shows as up is against. */
const PROTECTS = { "Protect from Melee": "melee", "Protect from Missiles": "ranged", "Protect from Magic": "magic" };
const OTHER_SHOT = { magic: "ranged", ranged: "magic" };

const apart = (tile, npc) => Cues.distanceTo(tile, npc, npc.size ?? 1).tiles;

/** What a monster does to a player so near to it. */
const styleOf = (monster, tiles) => (tiles <= 1 && monster.close ? monster.close : monster.uses);

/**
 * The style to pray against: of what is on the player and can reach it, the hardest hitter's; null with nothing near. A player who
 * `flicks` goes by their turns: only what strikes next counts (`waits`: the ticks until its next blow), and the hardest of those; the
 * last one shows what it does from afar by its wind-up (a cue), and between those the prayer is free for the others.
 */
function worst(foes, flicks = false) {
  const near = foes.filter(({ monster, tiles, onMe, sees }) => onMe && !(flicks && monster.last && tiles > 1) && sees !== false && tiles <= (monster.uses === "melee" ? COMES_CLOSE : (monster.range ?? SHOOTS_FROM) + 1));
  const soonest = flicks ? Math.min(...near.map(({ waits = 0 }) => waits)) : Infinity;
  // One that goes by the prayer it sees guesses while it sees none against a shot: it is shown one on that tick, unless a blow falls then.
  if (flicks && soonest > 0 && foes.some(({ monster }) => monster.reads)) return "magic";
  const [hardest] = near.filter(({ waits = 0 }) => waits <= soonest).sort((a, b) => b.hits - a.hits || a.tiles - b.tiles);
  return hardest ? hardest.shoots ?? styleOf(hardest.monster, hardest.tiles) : null;
}

/** What one that goes by the player's prayer (`reads` so many ticks before) shoots next tick: the other of what was up then. */
const readStyle = (visit, { reads }, tick) => OTHER_SHOT[visit.prayed.get(tick + 1 - reads)];

/** The ticks from the next one until a monster's turn, by the last blow it was seen to strike; 0 once it may at any time. */
function waitOf(visit, npc, monster, tick, every) {
  visit.blows ??= new Map();
  if (monster.blows?.includes(npc.animation)) visit.blows.set(npc.index, npc.animationTick);
  const last = visit.blows.get(npc.index);
  if (last !== undefined) return Math.max(0, last + every - (tick + 1));
  if (!monster.first) return 0;
  visit.firstSeen ??= new Map();
  if (!visit.firstSeen.has(npc.index)) visit.firstSeen.set(npc.index, tick);
  return Math.max(0, visit.firstSeen.get(npc.index) + monster.first - (tick + 1));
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
  // How hard each hits and how often, as its page says.
  const known = (id) => {
    const { maxHit = 1, attackSpeed = 4, hitpoints = 1 } = state.hardest[id] ?? sdk.data.db.monsters({ npc: id })[0] ?? {};
    return (state.hardest[id] ??= { maxHit, attackSpeed, hitpoints });
  };
  return sdk.client.read.getNearbyNpcs({ radius: SIGHT }).filter((npc) => horde.monsters[npc.id]).map((npc) => ({
    npc, monster: horde.monsters[npc.id], hits: known(npc.id).maxHit, every: known(npc.id).attackSpeed, tiles: apart(me, npc), onMe: npc.interactingPlayer && npc.interactingIndex === me.index,
    waits: waitOf(state.visit, npc, horde.monsters[npc.id], tick, known(npc.id).attackSpeed), sees: seesMe(sdk, npc, horde.monsters[npc.id], me),
    splits: horde.monsters[npc.id].splits && { after: horde.monsters[npc.id].splits.after, into: horde.monsters[npc.id].splits.into.map((id) => ({
      size: 1, order: horde.monsters[id].order, uses: horde.monsters[id].uses, range: SHOOTS_FROM, hits: known(id).maxHit, every: known(id).attackSpeed,
      hitpoints: known(id).hitpoints, waits: horde.monsters[id].first - 1,
    })) },
    shoots: horde.monsters[npc.id].reads ? readStyle(state.visit, horde.monsters[npc.id], tick) : undefined,
  }));
}

/** A monster as the look-ahead takes it. */
const bodyOf = ({ npc, monster, hits, waits, every, shoots, splits }) => ({
  x: npc.x, y: npc.y, size: npc.size ?? 1, order: monster.order, hitpoints: npc.hitpoints, uses: shoots ?? monster.uses, close: monster.close, range: monster.range ?? SHOOTS_FROM,
  hits, waits, every, reads: monster.reads, splits, still: monster.ignores,
});

/** What stands there to hide behind. */
const coversNear = (read) => read.getNearbyNpcs({ radius: SIGHT }).filter(({ hitpoints, name }) => /support/i.test(name) && hitpoints > 0).map(({ x, y, size = 1 }) => ({ x, y, size }));

/** The map between the player and what it is up against, asked for once until a support falls. */
function coverMap(sdk, visit, me) {
  const { read, queries } = sdk.client;
  const covers = coversNear(read);
  if (visit.map?.covers.length !== covers.length) visit.map = { covers, ...Stand.mapOf({ blocked: (tile) => queries.tileBlocked(read.self(), { ...tile, z: me.z }), clear: (from, to) => queries.projectileClear(read.self(), { ...from, z: me.z }, { ...to, z: me.z }) }) };
  return visit.map;
}

/** Whether each can strike the player next tick, after the step it takes. */
function canStrike(map, foes, me) {
  const bodies = foes.map(bodyOf);
  return foes.map((foe, index) => {
    const body = { ...bodies[index] };
    const others = bodies.filter((_, other) => other !== index);
    if (!Stand.strikes(map, body, me.x, me.y)) Stand.step(map, [...others, body], body, me.x, me.y);
    return { ...foe, sees: !body.still && Stand.strikes(map, body, me.x, me.y) };
  });
}

/** What comes out of those that have just died, until it stands there. */
function splitting(visit, all, tick) {
  visit.fell ??= new Map();
  return all.filter(({ npc, splits }) => splits && npc.hitpoints <= 0).flatMap((foe) => {
    if (!visit.fell.has(foe.npc.index)) visit.fell.set(foe.npc.index, tick);
    return Stand.parts(bodyOf(foe), Math.max(0, visit.fell.get(foe.npc.index) + foe.splits.after - tick));
  });
}

/** A player who thinks ahead goes and stands where the least gets past its prayer (`cover`: there is something to stand behind). */
function standBy(sdk, visit, foes, dying, me, tick, distance) {
  const { read, queries } = sdk.client;
  const held = visit.stand && (visit.stand.x !== me.x || visit.stand.y !== me.y) ? visit.stand : null;
  if (held && tick - visit.stoodAt < THINK_TICKS) return held;
  if (!held && tick - (visit.stoodAt ?? -Infinity) < THINK_TICKS) return null;
  visit.stoodAt = tick;
  visit.stand = Stand.choose(visit.map, me, [...foes.map(bodyOf), ...dying], { reach: distance, waits: queries.attackDelay(read.self()), held, covers: visit.map.covers });
  return visit.stand;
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
  visit.prayed ??= new Map();
  visit.prayed.set(tick, PROTECTS[read.getActivePrayers().find((name) => PROTECTS[name])]);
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
  const standing = all.filter(({ npc }) => npc.hitpoints > 0);
  const cover = boss.horde.cover && skill.flicks && (standing.length > 0 || all.some(({ splits }) => splits));
  const foes = cover ? canStrike(coverMap(sdk, visit, me), standing, me) : standing;
  Cues.remember(visit.memory, boss, { tick, myIndex: me.index, projectiles: [], graphics: [], me, bodies: foes.map(({ npc }) => npc) }, skill, random);
  const { style: own, distance = 1 } = queries.attackReach(read.self());
  const last = foes.find(({ monster }) => monster.last);
  const cue = Cues.incomingStyle(visit.memory, boss, tick) ?? (last && !skill.flicks ? visit.memory.last : null);
  fight.pray(sdk, state, { style: foes.length ? cue ?? worst(foes, skill.flicks) : null, fighting: foes.length > 0 }, own, skill);

  // It keeps more in hand than the hardest blow of what it does not pray against.
  const eatAt = Math.min(me.maxHitpoints * 0.75, Math.max(boss.safeHitpoints, me.maxHitpoints * (foes.length ? skill.eatAtRatio : REST_HITPOINTS_RATIO)));
  if (me.hitpoints <= eatAt) Supplies.eat(sdk);
  if (foes.length > 0 && skill.picksStyle && own === "ranged" && fight.clickDue(visit, "style", tick, fight.STYLE_TICKS)) Supplies.pickStyle(sdk, foes[0].npc.id);
  const drank = (me.hitpoints <= eatAt && Supplies.brew(sdk)) || Supplies.restoreLevels(sdk, own) || Supplies.restorePrayer(sdk, foes.length ? undefined : REST_PRAYER_RATIO);
  if (!drank && skill.boosts && foes.length) Supplies.boost(sdk, own);
  if (!foes.length || !drank) Supplies.dropVial(sdk);
  if (read.getDialog()) {
    write.continueDialog();
    return;
  }
  if (Supplies.wearAgain(sdk, state.worn)) return;
  const blocked = (tile) => queries.tileBlocked(read.self(), tile);
  const stand = cover ? standBy(sdk, visit, foes, splitting(visit, all, tick), me, tick, distance) : null;
  // From where it stands it shoots only what it can hit from there: a click on anything else walks out of cover.
  const inShot = cover ? foes.filter(({ npc, tiles }) => tiles <= distance && tiles > 0 && visit.map.clear(me.x, me.y, Math.min(Math.max(me.x, npc.x), npc.x + (npc.size ?? 1) - 1), Math.min(Math.max(me.y, npc.y), npc.y + (npc.size ?? 1) - 1))) : foes;
  // A shot that is ready goes out first; it walks while the next one loads.
  if (stand && (stand.x !== me.x || stand.y !== me.y) && !(inShot.length && !me.moving && queries.attackDelay(read.self()) <= 0)) {
    if (visit.walkedTo?.x !== stand.x || visit.walkedTo?.y !== stand.y || fight.clickDue(visit, "stand", tick, STEP_TICKS)) write.walk(stand.x, stand.y, true);
    visit.walkedTo = stand;
    visit.attackedAt = -Infinity;
    return;
  }
  visit.walkedTo = null;
  if (inShot.length) visit.shotAt = tick;
  // Nothing came round the corner for a while: it goes and gets it.
  const waited = tick - (visit.shotAt ??= tick) > STANDOFF_TICKS;
  if (cover && !inShot.length && !waited) return;
  const target = pick(inShot.length ? inShot : foes, visit.mainIndex);
  if (!target) {
    visit.mainIndex = null;
    const [cover] = boss.horde.cover && skill.flicks ? coversNear(read).sort((a, b) => apart(me, { ...a }) - apart(me, { ...b })) : [];
    // The next lot comes: by something to stand behind, on the side of the middle, else in the middle.
    const spot = cover ? { x: cover.x + Math.sign(boss.centre.x - cover.x - 1) * 2 + 1, y: cover.y + 1 } : boss.centre;
    if (Math.max(Math.abs(me.x - spot.x), Math.abs(me.y - spot.y)) > (cover ? 0 : WAIT_TILES) && fight.clickDue(visit, "wait", tick)) write.walk(spot.x, spot.y, true);
    return;
  }
  const back = !cover && distance > 1 && queries.attackDelay(read.self()) > 0 ? stepBack(foes, me, blocked) : null;
  if (back) {
    if (fight.clickDue(visit, "back", tick, STEP_TICKS)) write.walk(back.x, back.y, true);
    return;
  }
  visit.mainIndex = target.npc.index;
  if (fight.attackDue(sdk, visit, me, target.npc, tick)) write.interactNpc(target.npc.index, "Attack");
}

module.exports = { turn, worst, pick, stepBack, waitOf, readStyle };
