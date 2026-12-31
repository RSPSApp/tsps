"use strict";

// One tick against a horde that comes in waves (`horde` in sdk.data's bossFight: the Fight Cave): several monsters of several styles at
// once. It prays against the worst of what can reach it, kills them in their order, keeps what hits harder close by off itself, and
// between waves drinks, eats and goes back to where it waits for the next.

const Cues = require("./Cues.BotScripts");
const { rest, siege } = require("./Siege.BotScripts");
const { shelter } = require("./Shelter.BotScripts");
const Stand = require("./Stand.BotScripts");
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

/** Behind cover: when it drinks (so much more than the hardest blow left, or this much of all),  and when it eats beside it, what a shot takes off, how often one goes out, and what one is worth in hitpoints. */
const MEND_RATIO = 0.8;
const SPARE_HITPOINTS = 5;
const HARDEST_SHARE = 0.9;
/** Its levels may be this far down in the waves before it drinks for them: what a dose gives back, so that none of it is in vain. */
const WAVES_DRAINED_LEVELS = 28;
/** Doses of what lifts its level that it saves for the last wave's boss, whose end is a race: two potions. */
const FINALE_DOSES = 8;
const DRAWN_ORDER = 100;
const BESIDE_COST = 40;
const HEALS_WITHIN = 8;
/** How far it looks for a place behind a shield that moves. */
const SHELTER_TILES = 12;
const DIRE_RATIO = 0.45;
const SHOT = 25;
const SHOT_EVERY = 4;
/** What it shows one that goes by the prayer it sees. */
const SHOWN = "magic";
const SHOT_WORTH = 6;
const HIT_SHARE = 0.4;
/** How many times as much a shot is worth at one that gnaws at what it stands behind. */
const GNAWER_PRIZE = 3;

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
  visit.turns ??= new Map();
  const pause = monster.pauses?.find(({ animation }) => animation === npc.animation);
  if (monster.blows?.includes(npc.animation)) visit.blows.set(npc.index, npc.animationTick);
  if (pause) visit.turns.set(npc.index, npc.animationTick + pause.ticks);
  else if (visit.blows.get(npc.index) === npc.animationTick) visit.turns.set(npc.index, npc.animationTick + every);
  const next = visit.turns.get(npc.index);
  if (next !== undefined) return Math.max(0, next - (tick + 1));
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

/** With a health bar gone again it still has what it last showed: what was seen of it is remembered for as long as it is in sight. */
function remembered(visit, npc, tick) {
  visit.shown ??= new Map();
  const last = visit.shown.get(npc.index);
  const known = last?.id === npc.id && last.tick >= tick - 1 ? last.hitpoints : npc.hitpoints;
  const hitpoints = npc.healthShown ? npc.hitpoints : known;
  visit.shown.set(npc.index, { id: npc.id, hitpoints, tick });
  return { ...npc, hitpoints };
}

function foesOf(sdk, state, { horde }, me, tick) {
  state.hardest ??= {};
  // How hard each hits and how often, as its page says.
  const known = (id) => {
    const { maxHit = 1, attackSpeed = 4, hitpoints = 1 } = state.hardest[id] ?? sdk.data.db.monsters({ npc: id })[0] ?? {};
    return (state.hardest[id] ??= { maxHit, attackSpeed, hitpoints });
  };
  return sdk.client.read.getNearbyNpcs({ radius: SIGHT }).filter((npc) => horde.monsters[npc.id]).map((npc) => remembered(state.visit, npc, tick)).map((npc) => ({
    npc, monster: horde.monsters[npc.id], hits: known(npc.id).maxHit, every: known(npc.id).attackSpeed, tiles: apart(me, npc), onMe: npc.interactingPlayer && npc.interactingIndex === me.index,
    waits: waitOf(state.visit, npc, horde.monsters[npc.id], tick, known(npc.id).attackSpeed), sees: seesMe(sdk, npc, horde.monsters[npc.id], me),
    splits: horde.monsters[npc.id].splits && { after: horde.monsters[npc.id].splits.after, into: horde.monsters[npc.id].splits.into.map((id) => ({
      size: 1, order: horde.monsters[id].order, uses: horde.monsters[id].uses, range: horde.monsters[id].range ?? SHOOTS_FROM, hits: known(id).maxHit, every: known(id).attackSpeed,
      hitpoints: known(id).hitpoints, waits: horde.monsters[id].first - 1,
    })) },
    shoots: horde.monsters[npc.id].reads ? readStyle(state.visit, horde.monsters[npc.id], tick) : undefined,
  }));
}

/** A monster as the look-ahead takes it. */
const bodyOf = ({ npc, monster, hits, waits, every, shoots, splits, aimed, onMe, healed, still, order, leave }) => ({
  // One that healed another and was drawn off it is left for last: it goes with the one it healed.
  x: npc.x, y: npc.y, size: npc.size ?? 1, order: monster.draw && onMe ? DRAWN_ORDER : order ?? monster.order, hitpoints: npc.hitpoints, uses: shoots ?? monster.uses, close: monster.close, range: monster.range ?? SHOOTS_FROM,
  hits, waits, every, aims: monster.aims, aimed, reads: monster.reads, splits, still: still ?? (monster.ignores || (monster.draw && !onMe)), prize: monster.gnaws ? GNAWER_PRIZE : 1, healed, leave, told: monster.last, raises: monster.raises,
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

/** What comes out of those that have just died, until it stands there. */
function splitting(visit, all, tick) {
  visit.fell ??= new Map();
  return all.filter(({ npc, splits }) => splits && npc.hitpoints <= 0).flatMap((foe) => {
    if (!visit.fell.has(foe.npc.index)) visit.fell.set(foe.npc.index, tick);
    return Stand.parts(bodyOf(foe), Math.max(0, visit.fell.get(foe.npc.index) + foe.splits.after - tick));
  });
}

/**
 * What to pray against behind cover: a cue's; what strikes next tick; magic for one that goes by the prayer it sees and looks on that
 * tick (or was not seen to strike yet); else what might.
 */
function guardOf(visit, map, foes, me, cue) {
  if (cue) return cue;
  const { style, landing } = Stand.nextBlow(map, foes.map(bodyOf), me);
  const readers = foes.filter(({ monster }) => monster.reads);
  if (style && landing[style] > 0) return style;
  if (readers.some(({ npc, monster, waits }) => waits === monster.reads || !visit.blows.has(npc.index))) return SHOWN;
  return style ?? (readers.length ? SHOWN : null);
}

/**
 * What it costs to stand beside one whose shots are told ahead: there it strikes with no word, and sooner, and two of them that came one
 * after the other come together.
 */
function keepOff(foes) {
  const bodies = foes.filter(({ monster }) => monster.last && monster.close).map(({ npc }) => npc);
  return bodies.length ? (x, y) => (bodies.some((npc) => Stand.gap({ size: 1, ...npc }, x, y) <= 1) ? BESIDE_COST : 0) : null;
}

/**
 * Which of those that aim before they let go have begun to: it looks at each once a tick. One begins on the first tick it is ready and has the
 * player in its sight, as both stood when that tick began, and its shot comes `aims` ticks later.
 */
function followAims(visit, map, foes, me, tick) {
  visit.aimed ??= new Map();
  visit.met ??= new Map();
  const bodies = foes.map(bodyOf);
  foes.forEach((foe, index) => {
    const { npc, monster } = foe;
    if (!monster.aims) return;
    // One that has only just come up begins a tick later.
    if (!visit.met.has(npc.index)) visit.met.set(npc.index, tick);
    const begun = visit.aimed.get(npc.index);
    // Its shot went out.
    if (begun !== undefined && tick >= begun + monster.aims) visit.aimed.delete(npc.index);
    const at = visit.lastAt ?? me;
    const ready = (visit.turns.get(npc.index) ?? 0) - monster.aims <= tick;
    if (!visit.aimed.has(npc.index) && ready && tick > visit.met.get(npc.index) && Stand.strikes(map, { range: SHOOTS_FROM, ...bodies[index] }, at.x, at.y)) visit.aimed.set(npc.index, tick);
    foe.aimed = visit.aimed.has(npc.index);
    foe.waits = foe.aimed ? Math.max(0, visit.aimed.get(npc.index) + monster.aims - (tick + 1)) : Math.max(foe.waits, monster.aims);
  });
  visit.lastAt = { x: me.x, y: me.y };
}

/** One tick of a wave with something to stand behind, for a player who thinks ahead. */
function fromCover(ctx, boss, skill, fight, me, tick, { foes, dying, cue }) {
  const { sdk, state } = ctx;
  const { visit } = state;
  const { read, queries } = sdk.client;
  const { style: own, distance = 1 } = queries.attackReach(read.self());
  const hardest = Math.max(0, ...foes.map(({ hits }) => hits));
  Supplies.sustain(sdk, own, me.hitpoints <= Math.min(me.maxHitpoints * MEND_RATIO, Math.max(boss.safeHitpoints, hardest * HARDEST_SHARE + SPARE_HITPOINTS)), me.hitpoints <= Math.min(me.maxHitpoints * DIRE_RATIO, hardest),
    ...(foes.some(({ npc }) => npc.id === boss.horde.finale?.npc) ? [] : [WAVES_DRAINED_LEVELS, boss.horde.finale ? FINALE_DOSES : 0]));
  Supplies.dropVial(sdk);
  if (foes.length && fight.clickDue(visit, "style", tick, fight.STYLE_TICKS)) Supplies.pickStyle(sdk, foes[0].npc.id);
  // Shooting one gets it nowhere while another still heals it.
  const healers = foes.filter(({ monster, onMe }) => monster.draw && !onMe);
  for (const foe of foes) foe.healed = !!foe.monster.last && healers.some(({ npc }) => Stand.gap({ size: 1, ...foe.npc }, npc.x, npc.y) <= HEALS_WITHIN);
  const { finale } = boss.horde;
  const beside = keepOff(foes);
  const open = finale && foes.some(({ npc }) => npc.id === finale.npc)
    ? shelter(visit, finale, { foes, tick, npcs: read.getNearbyNpcs({ radius: SIGHT }), projectiles: read.getProjectiles() }) : null;
  followAims(visit, visit.map, foes, me, tick);
  siege(ctx, skill, fight, me, tick, {
    map: visit.map, foes: foes.map((foe) => ({ npc: foe.npc, body: bodyOf(foe) })), coming: dying, style: guardOf(visit, visit.map, foes, me, cue), own, distance,
    covers: visit.map.covers, every: SHOT_EVERY, shot: SHOT, worth: SHOT_WORTH, share: HIT_SHARE, bad: open && beside ? (x, y, ahead) => open(x, y, ahead) + beside(x, y) : open ?? beside, ...(open ? { within: SHELTER_TILES, quick: visit.finale.quick } : {}),
  });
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
  const chat = Cues.told(sdk, 10);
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
  const foes = standing;
  Cues.remember(visit.memory, boss, { tick, myIndex: me.index, projectiles: [], graphics: [], me, bodies: foes.map(({ npc }) => npc) }, skill, random);
  const { style: own, distance = 1 } = queries.attackReach(read.self());
  const last = foes.find(({ monster }) => monster.last);
  if (cover) {
    coverMap(sdk, visit, me);
    if (read.getDialog()) write.continueDialog();
    fromCover(ctx, boss, skill, fight, me, tick, { foes, dying: splitting(visit, all, tick), cue: Cues.incomingStyle(visit.memory, boss, tick) });
    return;
  }
  rest(visit);
  const cue = Cues.incomingStyle(visit.memory, boss, tick) ?? (last && !skill.flicks ? visit.memory.last : null);
  fight.pray(sdk, state, { style: foes.length ? cue ?? worst(foes, skill.flicks) : boss.horde.cover && skill.flicks ? SHOWN : null, fighting: foes.length > 0 }, own, skill);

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
  const target = pick(foes, visit.mainIndex);
  if (!target) {
    visit.mainIndex = null;
    const [cover] = boss.horde.cover && skill.flicks ? coversNear(read).sort((a, b) => apart(me, { ...a }) - apart(me, { ...b })) : [];
    // The next lot comes: by something to stand behind, on the side of the middle, else in the middle.
    const spot = cover ? { x: cover.x + Math.sign(boss.centre.x - cover.x - 1) * 2 + 1, y: cover.y + 1 } : boss.centre;
    if (Math.max(Math.abs(me.x - spot.x), Math.abs(me.y - spot.y)) > (cover ? 0 : WAIT_TILES) && fight.clickDue(visit, "wait", tick)) write.walk(spot.x, spot.y, true);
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

module.exports = { turn, worst, pick, stepBack, waitOf, readStyle, remembered };
