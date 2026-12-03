/**
 * The Lovakengj blast mine (https://oldschool.runescape.wiki/w/Blast_mine): Excavate a hard rock
 * with a chisel (43 Mining, 20 xp), Load the cavity with dynamite, Light it with a tinderbox
 * (50 Firemaking xp). It explodes, dealing 15 to anyone within a tile, and leaves blasted ore.
 * Deposit that in the ore sack; an operator washes it into noted ore (the levels needed are the
 * Wiki's, ten under mining them normally), with Mining xp per ore. "blast-mine:ore-collected" { player, itemId, amount }.
 * ponytail: the fuse length, ore per blast (1-3), roll weights below 99, the roll happening at
 * collection and the messages are ours; no full sack, diary or prospector bonuses.
 */
const ROCKS = [28579, 28580];
const CAVITIES = [28581, 28582];
const POTS = [28583, 28584];
const LIT = [28585, 28586];
const SACK = 28592;
const OPERATORS = [7072, 7073];
const CHISEL = 1755;
const TINDERBOX = 590;
const DYNAMITE = 13573;
const BLASTED_ORE = 13575;
const FUSE_TICKS = 4;
const SACK_ATTRIBUTE = "blast-mine:sack";
/** Noted ore, Mining level needed here, xp each, weight (the Wiki's level 99 spread). */
const ORES = [
  { id: 454, level: 43, xp: 33, weight: 45 },
  { id: 445, level: 43, xp: 66, weight: 143 },
  { id: 448, level: 43, xp: 120, weight: 314 },
  { id: 450, level: 60, xp: 190, weight: 386 },
  { id: 452, level: 75, xp: 260, weight: 112 },
];

let api;
let core;
/** Tile key -> the object standing there while a rock is being worked. */
const worked = new Map();

const key = (at) => `${at.getX()},${at.getY()}`;

function swap(object, id) {
  const at = object.getLocation();
  const next = new core.GameObject(id, at, object.getType?.() ?? 10, object.getFace?.() ?? 0, null);
  core.ObjectManager.deregister(worked.get(key(at)) ?? object, false);
  core.ObjectManager.register(next, true);
  worked.set(key(at), next);
  return next;
}

function later(ticks, run) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(ticks); }
    execute() { this.stop(); run(); }
  })());
}

function explode(player, lit, kind) {
  const at = lit.getLocation();
  swap(lit, ROCKS[kind]);
  worked.delete(key(at));
  const here = player.getLocation();
  if (Math.abs(here.getX() - at.getX()) <= 1 && Math.abs(here.getY() - at.getY()) <= 1) {
    player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(15, core.HitMask.RED)]);
  }
  const amount = 1 + Math.floor(Math.random() * 3);
  api.getItemOnGroundManager().registerNonGlobals(player, new core.Item(BLASTED_ORE, amount), here.clone());
}

function rockAction(event) {
  const { player, object, objectId } = event;
  const inventory = player.getInventory();
  const skills = player.getSkillManager();
  let kind;
  if ((kind = ROCKS.indexOf(objectId)) >= 0) {
    event.handled = true;
    if (skills.getCurrentLevel(core.Skill.MINING) < 43) return player.sendMessage("You need a Mining level of 43 to excavate this rock.");
    if (!inventory.contains(CHISEL)) return player.sendMessage("You need a chisel to excavate this rock.");
    swap(object, CAVITIES[kind]);
    skills.addExperiences(core.Skill.MINING, 20);
  } else if ((kind = CAVITIES.indexOf(objectId)) >= 0) {
    event.handled = true;
    if (!inventory.contains(DYNAMITE)) return player.sendMessage("You need some dynamite to load the cavity.");
    inventory.deleteNumber(DYNAMITE, 1);
    swap(object, POTS[kind]);
  } else if ((kind = POTS.indexOf(objectId)) >= 0) {
    event.handled = true;
    if (!inventory.contains(TINDERBOX)) return player.sendMessage("You need a tinderbox to light the dynamite.");
    const lit = swap(object, LIT[kind]);
    skills.addExperiences(core.Skill.FIREMAKING, 50);
    later(FUSE_TICKS, () => explode(player, lit, kind));
  }
}

const sackOf = (player) => Number(player.getAttribute(SACK_ATTRIBUTE)) || 0;

function deposit(event) {
  if (event.objectId !== SACK) return;
  event.handled = true;
  const { player } = event;
  const amount = player.getInventory().getAmount(BLASTED_ORE);
  if (amount < 1) return player.sendMessage("You have no blasted ore to deposit.");
  player.getInventory().deleteNumber(BLASTED_ORE, amount);
  player.setAttribute(SACK_ATTRIBUTE, sackOf(player) + amount);
  player.sendMessage("You put the blasted ore in the sack.");
}

function rollOre(level) {
  const open = ORES.filter((ore) => level >= ore.level);
  let roll = Math.random() * open.reduce((sum, ore) => sum + ore.weight, 0);
  return open.find((ore) => (roll -= ore.weight) < 0) ?? open[0];
}

function collect(event) {
  const { player, npcId } = event;
  const amount = sackOf(player);
  if (event.handled || !OPERATORS.includes(npcId) || amount < 1) return;
  event.handled = true;
  if (player.getInventory().getFreeSlots() < ORES.length) return player.sendMessage("You need five free inventory spaces to collect your ore.");
  player.setAttribute(SACK_ATTRIBUTE, 0);
  const level = player.getSkillManager().getCurrentLevel(core.Skill.MINING);
  const won = new Map();
  for (let i = 0; i < amount; i++) {
    const ore = rollOre(level);
    won.set(ore, (won.get(ore) ?? 0) + 1);
  }
  for (const [ore, count] of won) {
    player.getInventory().adds(ore.id, count);
    player.getSkillManager().addExperiences(core.Skill.MINING, ore.xp * count);
    api.emitCustomEvent("blast-mine:ore-collected", { player, itemId: ore.id, amount: count });
  }
  player.sendMessage("The operator washes your ore and hands it to you.");
}

module.exports = {
  name: "BlastMine",
  description: "Blast mining in Lovakengj: excavate, load, light, deposit and collect.",
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(SACK_ATTRIBUTE, 0);
    api.onObjectInteraction(rockAction);
    api.onObjectInteraction(deposit);
    api.onNpcInteraction(collect);
  },
  _test: { rollOre },
};
