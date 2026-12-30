"use strict";

// The Gauntlet's preparation: what is still wanted, where to go for it, and what to make of it at the singing bowl. One click a tick at
// most, from what the lit rooms show; what is made of what is `sdk.data`'s (bossFight("The Gauntlet")).

const Prayers = require("../pvp-fighter/Prayers.BotScripts");
const { apart, nearest, due } = require("./Rounds.BotScripts");

const PIECES = ["helm", "body", "legs"];
const MATERIALS = ["ore", "bark", "linum"];
/** How far the lit rooms are looked over. */
const SIGHT = 60;
/** Ticks kept for the way back, the bowl, the range and the potions. */
const HOME_TICKS = 90;
const TICKS_PER_ROOM = 10;
/** With this much in the bag it goes home to cook and make, and with no room at all it drops what it has no more use for. */
const FULL = 27;
const BAG = 28;
/** A new room is lit rather than walking farther than this for something in one already lit. */
const LIGHT_BEFORE = 24;
/** Shards are what runs short: so many tiles more it walks for a monster that carries them, and fish can wait. */
const WORTH = { strong: 16, weak: 6 };
const FISH_LATER = 10;
/** So long at one thing with nothing to show for it, and it leaves that alone for a while. */
const STALE_TICKS = 25;
const SHUN_TICKS = 150;
const EAT_BELOW = 45;
const PROTECT_WITHIN = 9;
/** With less hitpoints than this it starts on nothing that hits hard. */
const FIGHT_FROM = 55;

const key = ({ x, y }) => `${x},${y}`;

/** What it has of everything, worn or carried. */
function stock(sdk, items) {
  const all = [...sdk.client.read.getInventory({ notes: false }), ...sdk.client.read.getEquipment()];
  const count = (id) => all.filter((item) => item.id === id).reduce((sum, item) => sum + item.count, 0);
  const tier = (kind) => items[kind].findLastIndex((id) => count(id) > 0);
  return { count, tier };
}

/** What is still to be made for the fight, each with what it takes: armour to `goal.armour`, the weapons, the potions. */
function toMake({ facts, mode, goal }, { count, tier }) {
  const { items } = mode;
  const list = [];
  for (const weapon of goal.weapons) {
    const has = tier(weapon);
    if (has < 0) list.push({ id: items[weapon][0], shards: 0, needs: { frame: 1 }, weapon });
    if (has < 1) list.push({ id: items[weapon][1], shards: facts.attune, needs: {}, after: items[weapon][0], weapon });
    const part = facts.components[weapon];
    if (has < 2 && count(items[part]) > 0) list.push({ id: items[weapon][2], shards: 0, needs: { [part]: 1 }, after: items[weapon][1], weapon });
  }
  for (let level = 0; level <= goal.armour; level++) {
    for (const piece of PIECES) {
      if (tier(piece) >= level) continue;
      const { each, shards } = facts.armour[piece][level];
      list.push({ id: items[piece][level], shards, needs: Object.fromEntries(MATERIALS.map((name) => [name, each])), after: level > 0 ? items[piece][level - 1] : null });
    }
  }
  const potions = count(items.egniol3);
  const begun = count(items.vial) + count(items.waterVial) + count(items.grymPotion);
  for (let more = potions + begun; more < goal.potions; more++) list.push({ id: items.vial, shards: facts.potion.vial, needs: {} });
  return list;
}

/** What is short for all of it: how many of each material, shards, frames, leaves and fish. */
function shortOf(context, held) {
  const { facts, mode: { items }, goal } = context;
  const list = toMake(context, held);
  const need = { shards: 0, frame: 0, ore: 0, bark: 0, linum: 0 };
  for (const { shards, needs } of list) {
    need.shards += shards;
    for (const [name, count] of Object.entries(needs)) need[name] = (need[name] ?? 0) + count;
  }
  const potions = Math.max(0, goal.potions - held.count(items.egniol3));
  need.shards += Math.max(0, potions * facts.potion.dust - held.count(items.dust));
  need.grymLeaf = potions - held.count(items.grymPotion);
  need.rawPaddlefish = goal.fish - held.count(items.paddlefish);
  const short = {};
  for (const [name, count] of Object.entries(need)) short[name] = Math.max(0, count - held.count(items[name]));
  return short;
}

/** Whether something of the list can be made of what it holds. */
const makeable = ({ items }, list, { count }) => list.find(({ shards, needs, after }) => count(items.shards) >= shards
  && (!after || count(after) > 0) && Object.entries(needs).every(([name, amount]) => count(items[name]) >= amount));

const roomOf = (maze, tile) => ({ x: Math.floor((tile.x - maze.base.x) / maze.room), y: Math.floor((tile.y - maze.base.y) / maze.room) });
const steps = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** The unlit room past the side of its room a node stands on, or null. */
function litBy(maze, node, isLit) {
  const room = roomOf(maze, node);
  const middle = (size) => size / 2;
  const x = node.x - maze.base.x - room.x * maze.room - middle(maze.room);
  const y = node.y - maze.base.y - room.y * maze.room - middle(maze.room);
  const [dx, dy] = Math.abs(x) > Math.abs(y) ? [Math.sign(x), 0] : [0, Math.sign(y)];
  const next = { x: room.x + dx, y: room.y + dy };
  const inside = next.x >= 0 && next.y >= 0 && next.x < maze.size && next.y < maze.size;
  return inside && !isLit(next) ? next : null;
}

/** Which prayer goes with a demi-boss near by; everything off otherwise. */
function guard({ sdk, state }, style) {
  const id = style ? sdk.data.server.protectingPrayer(style) : null;
  for (const other of Prayers.managed(sdk)) if (other !== id) Prayers.set(sdk, state, other, false);
  state.prayerRefusals = {};
  if (id !== null) Prayers.set(sdk, state, id, true);
}

/**
 * What to go for: the one it is on while that is still there, so that two as near as each other do not have it pace between them, else
 * the nearest. One that has given nothing for a while is left alone.
 */
function choose(run, sources, { tick, sign }) {
  const { aim, shunned } = run;
  const on = sources.find(({ id }) => id === aim.id);
  if (on) {
    const now = `${sign},${on.sign ?? ""}`;
    if (now !== aim.sign) Object.assign(aim, { sign: now, since: tick });
    if (tick - aim.since < STALE_TICKS) return on;
    shunned.set(on.id, tick + SHUN_TICKS);
  }
  const best = sources.filter(({ id }) => !(shunned.get(id) > tick)).sort((a, b) => a.far - b.far)[0] ?? null;
  Object.assign(aim, { id: best?.id ?? null, since: tick, sign: "" });
  return best;
}

/** Plays one tick of the maze; "ready" once there is nothing left to do but fight. */
function mazeTurn(ctx, run, context) {
  const { sdk } = ctx;
  const { read, write } = sdk.client;
  const { facts, mode, goal } = context;
  const { items, nodes, monsters } = mode;
  const tick = read.tick();
  const me = read.getPlayer();
  const pack = read.getInventory();
  const worn = read.getEquipment();
  const held = stock(sdk, items);
  const slotOf = (id) => pack.find((item) => item.id === id)?.slot ?? -1;
  const maze = { ...facts.maze, base: run.base };
  const here = roomOf(maze, me);
  const start = run.start;
  const isLit = ({ x, y }) => read.getVarbit(facts.maze.lit + y * maze.size + x) === 1;
  const sign = `${me.x},${me.y},${pack.length},${pack.reduce((sum, item) => sum + item.count, 0)},${worn.map(({ id }) => id).join()}`;
  const click = (name, act, patience) => {
    if (due(run.job, { tick, name, sign, motion: me.animation ?? -1, works: true, patience })) act();
    return "busy";
  };
  const useLoc = (loc, option, name = `${option} ${key(loc)}`) => click(name, () => write.interactLoc(loc.x, loc.y, loc.id, option));

  const npcs = read.getNearbyNpcs({ radius: SIGHT });
  const demi = npcs.find((npc) => mode.demis[npc.id] && apart(npc, me) <= PROTECT_WITHIN && npc.interactingPlayer !== false && npc.interactingIndex === me.index);
  guard(ctx, demi && mode.demis[demi.id].style);

  if (me.hitpoints < EAT_BELOW && slotOf(items.paddlefish) >= 0) return click("eat", () => write.useItem(slotOf(items.paddlefish), 1), 3);
  // What it has made it puts on; the best weapon goes in hand.
  const wear = PIECES.map((piece) => items[piece][held.tier(piece)]).find((id) => id && slotOf(id) >= 0);
  if (wear) return click(`wear ${wear}`, () => write.useItem(slotOf(wear), "Wear"), 2);
  const arms = goal.weapons.filter((weapon) => held.tier(weapon) >= 0).sort((a, b) => held.tier(b) - held.tier(a));
  if (arms.length) {
    const best = items[arms[0]][held.tier(arms[0])];
    if (slotOf(best) >= 0) return click(`wield ${best}`, () => write.useItem(slotOf(best), "Wield"), 2);
  }

  const list = toMake(context, held);
  const short = shortOf(context, held);
  const left = run.endsAt - tick;
  const atHome = here.x === start.x && here.y === start.y;
  const wanting = Object.values(short).some((count) => count > 0);
  const tired = left < HOME_TICKS + TICKS_PER_ROOM * steps(here, start);
  const raw = held.count(items.rawPaddlefish);
  const canMake = makeable(mode, list, held);
  // Home for the first weapon, for the first armour, when the bag is full, and when time or work is done.
  const armed = arms.length > 0;
  const worthIt = canMake && (!armed && canMake.weapon || !wanting || tired || makeable(mode, list.filter(({ id }) => PIECES.some((piece) => items[piece].includes(id))), held) && held.tier("body") < 0 && short.shards === 0);
  if (!wanting || tired) run.home = true;
  const goHome = run.home || worthIt || (pack.length >= FULL && raw > 0);

  // The bowl needs room for what it makes, too.
  if (pack.length >= BAG) {
    const useless = [items.burntPaddlefish, items.teleportCrystal, short.rawPaddlefish ? null : items.harpoon, short.bark ? null : items.axe, short.ore ? null : items.pickaxe];
    const junk = pack.find(({ id }) => useless.includes(id));
    if (junk) return click(`drop ${junk.id}`, () => write.dropItem(junk.slot), 2);
  }

  const locs = read.getNearbyLocs({ radius: SIGHT });
  const station = ({ name, option }) => locs.find((loc) => loc.name === name && loc.options.includes(option));
  if (atHome || goHome) {
    if (canMake) {
      const menu = read.getCreationMenu();
      const entry = menu?.items.find(({ id }) => id === canMake.id);
      if (entry) return click(`make ${canMake.id}`, () => write.makeItem(entry.index, 1), 2);
      const bowl = station(facts.stations.bowl);
      if (bowl) return useLoc(bowl, facts.stations.bowl.option, `bowl ${canMake.id}`);
    }
    const { pump, range } = facts.stations;
    if (held.count(items.vial) > 0 && station(pump)) return useLoc(station(pump), pump.option);
    if (raw > 0 && station(range)) return useLoc(station(range), range.option);
  }
  const mix = (from, to) => click(`mix ${from} ${to}`, () => write.useItemOnItem(slotOf(from), slotOf(to)), 2);
  if (held.count(items.waterVial) > 0 && held.count(items.grymLeaf) > 0) return mix(items.grymLeaf, items.waterVial);
  if (held.count(items.grymPotion) > 0) {
    if (held.count(items.dust) >= facts.potion.dust) return mix(items.dust, items.grymPotion);
    if (held.count(items.shards) >= facts.potion.dust) return mix(items.pestle, items.shards);
  }
  if (run.home) {
    if (!atHome) return click("home", () => write.walk(run.origin.x, run.origin.y, true), 3);
    return "ready";
  }
  if (goHome && !atHome) return click("home", () => write.walk(run.origin.x, run.origin.y, true), 3);

  // What fell and is wanted.
  const names = { [items.rawPaddlefish]: "rawPaddlefish", [items.grymLeaf]: "grymLeaf", [items.frame]: "frame" };
  const parts = goal.weapons.map((weapon) => items[facts.components[weapon]]);
  const fallen = nearest(me, read.getGroundItems({ radius: 12 }).filter(({ id }) => short[names[id]] > 0 || parts.includes(id)));
  if (fallen) return click(`take ${fallen.id} ${key(fallen)}`, () => write.pickup(fallen.x, fallen.y, fallen.id));

  // The nearest of what gives something it is short of: a node of the room, or a monster for its shards.
  const sources = [];
  for (const { id, item, option } of Object.values(nodes)) {
    if (short[item] > 0) for (const loc of locs) if (loc.id === id) sources.push({ id: `${item} ${key(loc)}`, far: apart(loc, me) + (item === "rawPaddlefish" && short.shards > 0 ? FISH_LATER : 0), go: () => useLoc(loc, option) });
  }
  const needsParts = goal.weapons.some((weapon) => held.tier(weapon) < 2 && held.count(items[facts.components[weapon]]) === 0);
  const hunts = (npc) => {
    if (me.hitpoints < FIGHT_FROM && npc.interactingIndex !== me.index && !monsters.weak.includes(npc.id)) return false;
    if (monsters.demi.includes(npc.id)) return armed && held.tier("body") >= 0 && goal.demis && needsParts && parts.includes(items[mode.demis[npc.id].drops]) && held.count(items[mode.demis[npc.id].drops]) === 0;
    return (short.shards > 0 || short.frame > 0) && (monsters.weak.includes(npc.id) || (armed && monsters.strong.includes(npc.id)));
  };
  for (const npc of npcs) {
    if (npc.hitpoints === 0 || !hunts(npc)) continue;
    // Ones that hit harder are worth a longer walk: they carry four times the shards.
    const far = apart(npc, me) - WORTH[monsters.strong.includes(npc.id) ? "strong" : "weak"] - (npc.interactingIndex === me.index ? 20 : 0);
    sources.push({ id: `npc ${npc.index}`, sign: npc.hitpoints, far, go: () => (me.targetIndex === npc.index ? "busy" : click(`fight ${npc.index}`, () => write.interactNpc(npc.index, "Attack"))) });
  }
  // Or a new room: those round the middle first, which hold one of everything.
  for (const node of locs.filter((loc) => loc.name === facts.node.name && loc.options.includes(facts.node.option))) {
    const room = litBy(maze, node, isLit);
    if (!room) continue;
    const inner = Math.max(Math.abs(room.x - maze.middle), Math.abs(room.y - maze.middle)) === 1;
    const far = apart(node, me) + LIGHT_BEFORE + (inner ? 0 : maze.room) + steps(room, start);
    sources.push({ id: `room ${key(room)}`, far, go: () => useLoc(node, facts.node.option) });
  }
  const goods = pack.reduce((sum, item) => sum + item.count, 0);
  const source = choose(run, sources, { tick, sign: goods });
  if (source) return source.go();
  run.home = true;
  return "busy";
}

module.exports = { mazeTurn, stock, shortOf, toMake, makeable, litBy, roomOf };
