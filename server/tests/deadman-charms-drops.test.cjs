// Run after `yarn build`: node --test tests/deadman-charms-drops.test.cjs
// Permanent Deadman's charms and global loot table (Wiki: Deadman_Mode#Charms, #Global_loot_table, and the
// four charm pages), on a world with DeadmanMode:enabled: real players and NPCs, every plugin loaded, drops
// from the real NpcDrops death path, effects through the combat modifiers the core runs.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Effects = require("../dist/game/content/combat/EquipmentEffects");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const Loot = require("../plugins/modes/deadman/CharmLoot.DeadmanMode");

const NIMBLENESS = 30676;
const STOCKPILING = 30679;
const ACCUMULATION = 30682;
const VULNERABILITY = 30685;
const PROTECTION_END = "deadman:protection-end-online";
const WILDERNESS = [3200, 3700, 0];
const realRandom = Math.random;
let core;
let next = 9800;
let generated;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  // The world opts in through world.json's pluginConfig; the loader reads it once.
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
  PM.createApi("DeadmanCharmsTest").onCustomEvent("npc-drops:generated", (event) => { generated?.push(...event.drops); });
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; generated = undefined; });

/** A real character of `profile`; Deadman ones have used up their protection unless `protectedStill`. */
function character(t, { profile = "deadman", protectedStill = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`deadman${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3200, 3200, 0));
  player.setProfile(profile);
  if (!protectedStill) player.setAttribute(PROTECTION_END, 0);
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

function monster(id, at) {
  const npc = new core.NPC(id, new core.Location(...at));
  npc.setHitpoints(1000);
  return npc;
}

/** Kills `npc` as `player` through NpcDrops' real death path and returns the item ids it rolled. */
function kill(player, npc) {
  generated = [];
  PM.emitNpcDeath({ npc, npcId: npc.getId(), killer: player, location: npc.getLocation(), damagers: [player], remains: null });
  return generated.map((drop) => drop.itemId);
}

/** Math.random as CharmLoot.DeadmanMode sees it: `mine` in order, then 0.99; everything else rolls 0.5. */
function lootRolls(...mine) {
  const queue = [...mine];
  Math.random = () => (new Error().stack.includes("CharmLoot.DeadmanMode") ? queue.shift() ?? 0.99 : 0.5);
}

const CHARMS = [NIMBLENESS, STOCKPILING, ACCUMULATION, VULNERABILITY];
const GRAARDOR = () => monster(core.NpcIdentifiers.GENERAL_GRAARDOR, [3200, 3200, 0]);

test("global table chance is the Wiki's formula", () => {
  const { tableChance } = Loot._test;
  assert.equal(tableChance(1, false), 1 / ((1000 + 9801) * 16));
  assert.equal(tableChance(100, false), 1 / (1000 * 16));
  assert.equal(tableChance(101, false), 1 / (Math.floor(1187.5 - 101 * 1.875) * 16));
  assert.equal(tableChance(500, true), 1 / (250 * 4));
  assert.equal(tableChance(600, false), 1 / (250 * 16));
});

test("a level 200+ kill can drop a charm; a lower level or a different profile cannot", (t) => {
  lootRolls(0, 0.3); // charm roll hits, then the second of the four
  assert.deepEqual(kill(character(t), GRAARDOR()).filter((id) => CHARMS.includes(id)), [STOCKPILING]);
  lootRolls(0.5);
  assert.deepEqual(kill(character(t), GRAARDOR()).filter((id) => CHARMS.includes(id)), [], "1/200 missed");
  lootRolls(0, 0);
  assert.deepEqual(kill(character(t), monster(core.NpcIdentifiers.HILL_GIANT, [3200, 3200, 0])).filter((id) => CHARMS.includes(id)), [], "level 28 monster");
  lootRolls(0, 0);
  assert.deepEqual(kill(character(t, { profile: "main" }), GRAARDOR()).filter((id) => CHARMS.includes(id)), [], "not a Deadman character");
});

test("a level 100+ monster can drop a tier 5 archaic emblem, 1 in 300, with or without protection", (t) => {
  const EMBLEM_5 = 12751;
  const emblems = (player, id) => kill(player, monster(id, [3200, 3200, 0])).filter((item) => item === EMBLEM_5);
  lootRolls(0.99, 1 / 300 - 1e-9); // the charm roll misses, then the emblem
  assert.deepEqual(emblems(character(t), core.NpcIdentifiers.GENERAL_GRAARDOR), [EMBLEM_5]);
  lootRolls(0.99, 1 / 300 + 1e-6);
  assert.deepEqual(emblems(character(t), core.NpcIdentifiers.GENERAL_GRAARDOR), []);
  lootRolls(1 / 300 - 1e-9);
  assert.deepEqual(emblems(character(t, { protectedStill: true }), core.NpcIdentifiers.GENERAL_GRAARDOR), [EMBLEM_5], "protection does not stop emblems");
  lootRolls(1 / 300 - 1e-9);
  assert.deepEqual(emblems(character(t), core.NpcIdentifiers.HILL_GIANT), [], "level 28");
  lootRolls(0, 0, 0);
  assert.deepEqual(emblems(character(t, { profile: "main" }), core.NpcIdentifiers.GENERAL_GRAARDOR), [], "not a Deadman character");
});

test("PvP protection stops charms and the weapon table; an instance does too", (t) => {
  lootRolls(0, 0, 0, 0);
  assert.deepEqual(kill(character(t, { protectedStill: true }), GRAARDOR()).filter((id) => CHARMS.includes(id)), []);
  const instanced = character(t);
  instanced.getPrivateArea = () => ({});
  lootRolls(0, 0);
  assert.deepEqual(kill(instanced, GRAARDOR()).filter((id) => CHARMS.includes(id)), []);
});

test("the Wilderness global table: weapons by eighths, only in the Wilderness", (t) => {
  // A level 28 Hill Giant: table chance 1/((1000+5184)*16) -> roll 0 hits; weapon roll picks by weight out of 8.
  const picks = [[0.05, 22622, 1], [0.2, 22613, 1], [0.3, 22610, 1], [0.45, 22647, 1], [0.6, 22636, 50], [0.9, 22634, 50]];
  for (const [draw, itemId] of picks) {
    lootRolls(0, draw);
    assert.ok(kill(character(t), monster(core.NpcIdentifiers.HILL_GIANT, WILDERNESS)).includes(itemId), `draw ${draw}`);
  }
  lootRolls(0.5);
  assert.ok(!kill(character(t), monster(core.NpcIdentifiers.HILL_GIANT, WILDERNESS)).includes(22622), "chance missed");
  lootRolls(0, 0.05);
  assert.ok(!kill(character(t), monster(core.NpcIdentifiers.HILL_GIANT, [3200, 3200, 0])).includes(22622), "Lumbridge is not the Wilderness");
});

test("a boss Slayer task monster rolls the table four times as often as other monsters", (t) => {
  // Callisto is level 470: 1/(floor(1187.5-881.25)*4) = 1/1224 boss, 1/4896 as a regular monster. His loot is placed by
  // the Wilderness bosses' own path, so the roll hook is driven with his real NPC.
  const drawn = (id, draw) => {
    lootRolls(0.5, draw, 0);
    const drops = [];
    Loot._test.roll({ player: character(t), npc: monster(id, WILDERNESS), drops });
    return drops.some((drop) => drop.itemId === 22622);
  };
  assert.equal(drawn(core.NpcIdentifiers.CALLISTO, 1 / 1224 - 1e-9), true);
  assert.equal(drawn(core.NpcIdentifiers.CALLISTO, 1 / 1224 + 1e-6), false);
});

test("Vulnerability: +50% accuracy against monsters only, 25% less monster damage, 10% heal, x5 thralls", (t) => {
  const p = character(t);
  const npc = GRAARDOR();
  p.getCombat().setTarget(npc);
  assert.equal(Effects.applyMeleeAttackAccuracyModifiers(p, 100), 100, "no charm");
  p.getInventory().add(new core.Item(VULNERABILITY), false);
  assert.equal(Effects.applyMeleeAttackAccuracyModifiers(p, 100), 150);
  assert.equal(Effects.applyRangedAttackAccuracyModifiers(p, 100), 150);
  assert.equal(Effects.applyMagicAttackAccuracyModifiers(p, 100), 150);
  const other = character(t);
  p.getCombat().setTarget(other);
  assert.equal(Effects.applyMeleeAttackAccuracyModifiers(p, 100), 100, "against a player");
  const hit = new HitDamage(40, 0);
  Effects.applyIncomingDamageModifiers(p, hit, { attacker: npc });
  assert.equal(hit.getDamage(), 30);
  const last = new HitDamage(40, 0);
  last.capTo(1);
  Effects.applyIncomingDamageModifiers(p, last, { attacker: npc });
  assert.equal(last.getDamage(), 1, "the share comes off the roll");
  const pvp = new HitDamage(40, 0);
  Effects.applyIncomingDamageModifiers(p, pvp, { attacker: other });
  assert.equal(pvp.getDamage(), 40);
  const thrall = { player: p, maxHit: 3 };
  PM.emitCustomEvent("magic:thrall-max-hit", thrall);
  assert.equal(thrall.maxHit, 15);
  p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 30);
  p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 10);
  p.setHitpoints(10);
  PM.emitCombatHitResolved({ attacker: p, target: npc, hit: { getTotalDamage: () => 45 } });
  assert.equal(p.getHitpoints(), 14, "10% of 45 rounds down to 4");
});

test("a charm in a looting bag in the inventory works; one in the bank does not", (t) => {
  const p = character(t);
  const bag = new core.Item(core.ItemIdentifiers.LOOTING_BAG);
  bag.setMetaValue("lootingBag", [{ id: VULNERABILITY, amount: 1 }]);
  p.getInventory().add(bag, false);
  p.getCombat().setTarget(GRAARDOR());
  assert.equal(Effects.applyMeleeAttackAccuracyModifiers(p, 100), 150);
  const none = character(t);
  none.getCombat().setTarget(GRAARDOR());
  assert.equal(Effects.applyMeleeAttackAccuracyModifiers(none, 100), 100);
});

test("Nimbleness: no run energy drain and no natural Prayer drain, only for a Deadman character holding it", (t) => {
  const p = character(t);
  assert.equal(Effects.applyRunEnergyDrainModifiers(p, 7), 7);
  assert.equal(Effects.applyPrayerDrainRateModifiers(p, 12), 12);
  p.getInventory().add(new core.Item(NIMBLENESS), false);
  assert.equal(Effects.applyRunEnergyDrainModifiers(p, 7), 0);
  assert.equal(Effects.applyPrayerDrainRateModifiers(p, 12), 0);
  const main = character(t, { profile: "main" });
  main.getInventory().add(new core.Item(NIMBLENESS), false);
  assert.equal(Effects.applyRunEnergyDrainModifiers(main, 7), 7);
});

test("Accumulation triples a gathered resource, Stockpiling notes it into the inventory", (t) => {
  const { LOGS } = core.ItemIdentifiers;
  const gather = (p, request) => { const sent = { player: p, itemId: LOGS, amount: 1, stored: 0, skill: core.Skill.WOODCUTTING, xp: 25, ...request }; PM.emitCustomEvent("storage:gather", sent); return sent; };
  const plain = character(t);
  assert.equal(gather(plain, {}).stored, 0, "no charm: the skill delivers the log itself");
  const acc = character(t);
  acc.getInventory().add(new core.Item(ACCUMULATION), false);
  const tripled = gather(acc, {});
  assert.equal(tripled.stored, 0, "the first log is still the skill's");
  assert.equal(acc.getInventory().getAmount(LOGS), 2, "two extra logs");
  const stock = character(t);
  stock.getInventory().add(new core.Item(STOCKPILING), false);
  const noted = gather(stock, {});
  assert.equal(noted.stored, 1, "the skill delivers nothing more");
  assert.equal(stock.getInventory().getAmount(core.ItemDefinition.forId(LOGS).getNoteId()), 1);
  assert.equal(stock.getInventory().getAmount(LOGS), 0);
  const both = character(t);
  both.getInventory().add(new core.Item(ACCUMULATION), false);
  both.getInventory().add(new core.Item(STOCKPILING), false);
  gather(both, {});
  assert.equal(both.getInventory().getAmount(core.ItemDefinition.forId(LOGS).getNoteId()), 3);
  const main = character(t, { profile: "main" });
  main.getInventory().add(new core.Item(ACCUMULATION), false);
  gather(main, {});
  assert.equal(main.getInventory().getAmount(LOGS), 0, "not a Deadman character");
  const farming = character(t);
  farming.getInventory().add(new core.Item(ACCUMULATION), false);
  gather(farming, { skill: core.Skill.COOKING });
  assert.equal(farming.getInventory().getAmount(LOGS), 0, "only Mining, Woodcutting and Fishing");
});

test("Accumulation triples a Farming harvest and a chinchompa catch with their XP; Stockpiling notes the harvest", (t) => {
  const SNAPE_GRASS = 231;
  const harvest = (p) => { const request = { player: p, crop: "SNAPE_GRASS", patch: null, itemId: SNAPE_GRASS, amount: 1, experience: 10, stored: 0 }; PM.emitCustomEvent("farming:pick", request); return request; };
  assert.deepEqual([harvest(character(t)).amount, harvest(character(t)).experience], [1, 10], "no charm");
  const acc = character(t);
  acc.getInventory().add(new core.Item(ACCUMULATION), false);
  assert.deepEqual([harvest(acc).amount, harvest(acc).experience], [3, 30]);
  const stock = character(t);
  stock.getInventory().add(new core.Item(STOCKPILING), false);
  const noted = harvest(stock);
  assert.equal(noted.itemId, core.ItemDefinition.forId(SNAPE_GRASS).getNoteId());
  assert.equal(noted.amount, 1);
  const main = character(t, { profile: "main" });
  main.getInventory().add(new core.Item(ACCUMULATION), false);
  assert.equal(harvest(main).amount, 1);
  const chin = (p, npcId) => { const request = { player: p, npcId, rewards: [[core.ItemIdentifiers.GREY_CHINCHOMPA ?? 10033, 1]], xp: 198, catches: 1 }; PM.emitCustomEvent("hunter:rewards", request); return request; };
  const id = [...Array(12000).keys()].find((n) => core.NpcDefinition.forId(n)?.getName?.() === "Chinchompa");
  const got = chin(acc, id);
  assert.deepEqual([got.xp, got.rewards[0][1]], [594, 3]);
  assert.deepEqual([chin(acc, core.NpcIdentifiers.HILL_GIANT).xp, chin(character(t), id).xp], [198, 198]);
});

test("Stockpiling lets a full inventory holding the noted stack keep harvesting; a big pick is tripled as far as it fits", (t) => {
  const p = character(t);
  p.getInventory().add(new core.Item(ACCUMULATION), false);
  for (let i = p.getInventory().getValidItems().length; i < 18; i++) p.getInventory().add(new core.Item(1511), false);
  const free = p.getInventory().getFreeSlots();
  const request = { player: p, itemId: 225, amount: free - 1, experience: 10, stored: 0 }; // limpwurt
  PM.emitCustomEvent("farming:pick", request);
  assert.equal(request.amount, free);
  assert.equal(request.experience, 10 * free / (free - 1));
  const s = character(t);
  s.getInventory().add(new core.Item(STOCKPILING), false);
  s.getInventory().add(new core.Item(core.ItemDefinition.forId(207).getNoteId(), 1), false);
  const room = { player: s, itemId: 207, skill: core.Skill.FARMING, room: false };
  PM.emitCustomEvent("storage:room", room);
  assert.equal(room.room, true);
});

/** One real pick of a grown guam patch by a character holding `charms` and an open herb sack, with `free` slots left. */
function pickGuam(t, { charms, stored = 0, free = 0, sack = "OPEN_HERB_SACK", noted = 0 }) {
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  const Data = require("../plugins/skills/farming/Data.Farming");
  const { GRIMY_GUAM_LEAF: herb, ...I } = core.ItemIdentifiers;
  const crop = Data.CROPS.get("GUAM");
  const patch = Data.CACHE.patches.find((entry) => entry.type === "HERB" && (entry.x !== 2826 || entry.y !== 3694));
  const p = character(t);
  p.setLocation(new core.Location(patch.x, patch.y, patch.z));
  for (const skill of [core.Skill.HERBLORE, core.Skill.FARMING]) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  const inventory = p.getInventory();
  for (const charm of charms) inventory.add(new core.Item(charm), false);
  const held = new core.Item(I[sack]);
  if (stored) held.setMetaValue("farming:stored", { [herb]: stored });
  inventory.setItem(inventory.getValidItems().length, held);
  const note = core.ItemDefinition.forId(herb).getNoteId();
  if (noted) inventory.add(new core.Item(note, noted), false);
  while (inventory.getFreeSlots() > free) inventory.add(new core.Item(I.BUCKET), false);
  Object.assign(Patches.stateFor(p, patch), { weeds: 0, crop: crop.key, stage: crop.stages, status: "grown", checked: true, lives: 5, nextAt: Number.MAX_SAFE_INTEGER });
  const picks = [];
  t.mock.method(PM, "emitCustomEvent", ((emit) => (name, event) => {
    if (name === "farming:harvested" && event.player === p) picks.push(event);
    return emit(name, event);
  })(PM.emitCustomEvent.bind(PM)));
  const ground = core.World.getItems().length;
  Patches.harvest(p, patch);
  const got = {
    amount: picks[0]?.amount, times: picks[0]?.experience / crop.harvest, sacked: (held.getMetaValue("farming:stored") ?? {})[herb] ?? 0,
    herbs: inventory.getAmount(herb), notes: inventory.getAmount(note), ground: core.World.getItems().length - ground,
  };
  t.mock.restoreAll();
  return got;
}

test("Accumulation's extra herbs count the room in an open herb sack, none lost or doubled", (t) => {
  const only = [ACCUMULATION];
  assert.deepEqual(pickGuam(t, { charms: only }), { amount: 3, times: 3, sacked: 3, herbs: 0, notes: 0, ground: 0 }, "a full inventory: all three in the sack");
  assert.deepEqual(pickGuam(t, { charms: only, stored: 28 }), { amount: 2, times: 2, sacked: 30, herbs: 0, notes: 0, ground: 0 }, "room for two in the sack alone");
  assert.deepEqual(pickGuam(t, { charms: only, stored: 29, free: 1 }), { amount: 2, times: 2, sacked: 30, herbs: 1, notes: 0, ground: 0 }, "one in the sack, one in the inventory");
  assert.deepEqual(pickGuam(t, { charms: only, stored: 30, free: 1 }), { amount: 1, times: 1, sacked: 30, herbs: 1, notes: 0, ground: 0 }, "a full sack adds nothing");
  assert.deepEqual(pickGuam(t, { charms: only, stored: 30, sack: "OPEN_SILKLINED_HERB_SACK" }), { amount: 3, times: 3, sacked: 33, herbs: 0, notes: 0, ground: 0 }, "a silklined sack holds 100");
  assert.deepEqual(pickGuam(t, { charms: only, free: 1, sack: "HERB_SACK" }), { amount: 1, times: 1, sacked: 0, herbs: 1, notes: 0, ground: 0 }, "a closed sack takes none");
});

test("Stockpiling's noted herbs stay out of the sack while the inventory has room for the note", (t) => {
  const both = [ACCUMULATION, STOCKPILING];
  assert.deepEqual(pickGuam(t, { charms: both, free: 1 }), { amount: 3, times: 3, sacked: 0, herbs: 0, notes: 3, ground: 0 });
  assert.deepEqual(pickGuam(t, { charms: both, noted: 4 }), { amount: 3, times: 3, sacked: 0, herbs: 0, notes: 7, ground: 0 }, "a full inventory with the note's stack");
  assert.deepEqual(pickGuam(t, { charms: both }), { amount: 3, times: 3, sacked: 3, herbs: 0, notes: 0, ground: 0 }, "no room for a note: the herbs go in the sack");
});

test("Accumulation's extra coal goes into an open coal bag before the inventory", (t) => {
  const { COAL, OPEN_COAL_BAG, BUCKET } = core.ItemIdentifiers;
  const mine = ({ charms = [ACCUMULATION], stored = 0, free = 0 }) => {
    const p = character(t);
    const inventory = p.getInventory();
    for (const id of [...charms, OPEN_COAL_BAG]) inventory.add(new core.Item(id), false);
    if (stored) p.setAttribute("storage-items:coal-bag", [[COAL, stored]]);
    while (inventory.getFreeSlots() > free) inventory.add(new core.Item(BUCKET), false);
    const paid = [];
    t.mock.method(p.getSkillManager(), "addExperiences", (_skill, xp) => paid.push(xp));
    const request = { player: p, itemId: COAL, amount: 1, stored: 0, skill: core.Skill.MINING, xp: 50 };
    PM.emitCustomEvent("storage:gather", request);
    const bag = p.getAttribute("storage-items:coal-bag")?.[0]?.[1] ?? 0;
    const note = core.ItemDefinition.forId(COAL).getNoteId();
    return { yield: request.stored, bag, coal: inventory.getAmount(COAL), notes: inventory.getAmount(note), xp: paid.reduce((sum, xp) => sum + xp, 0) };
  };
  assert.deepEqual(mine({}), { yield: 1, bag: 3, coal: 0, notes: 0, xp: 100 }, "a full inventory: all three in the bag");
  assert.deepEqual(mine({ stored: 25, free: 5 }), { yield: 1, bag: 27, coal: 1, notes: 0, xp: 100 }, "the bag's last two, then the inventory");
  assert.deepEqual(mine({ stored: 27, free: 1 }), { yield: 0, bag: 27, coal: 0, notes: 0, xp: 0 }, "a full bag: the last slot is the skill's own coal's");
  assert.deepEqual(mine({ charms: [ACCUMULATION, STOCKPILING], free: 1 }), { yield: 1, bag: 1, coal: 0, notes: 2, xp: 100 }, "noted extras go into the inventory");
  assert.deepEqual(mine({ charms: [ACCUMULATION, STOCKPILING] }), { yield: 1, bag: 3, coal: 0, notes: 0, xp: 100 }, "no room for a note: the bag");
});

/**
 * One gather of 1 `itemId` by `skill`, as Mining, Fishing and Woodcutting send it, with `container` carried (an open one takes
 * it), `stored` of `family` already in it and `free` inventory slots left; the skill's own delivery of what its yield did not
 * go into a container is done here. Returns plain numbers: the container's, the pack's and the experience paid.
 */
function gatherInto(t, { container, family, itemId, skill, stored = 0, free, xp = 50 }) {
  const p = character(t);
  const inventory = p.getInventory();
  inventory.add(new core.Item(ACCUMULATION), false);
  if (container) inventory.add(new core.Item(container), false);
  if (stored) p.setAttribute(`storage-items:${family}`, [[itemId, stored]]);
  while (inventory.getFreeSlots() > free) inventory.add(new core.Item(core.ItemIdentifiers.BUCKET), false);
  const paid = [];
  t.mock.method(p.getSkillManager(), "addExperiences", (_skill, amount) => paid.push(amount));
  const request = { player: p, itemId, amount: 1, stored: 0, skill, xp };
  PM.emitCustomEvent("storage:gather", request);
  if (request.stored < 1) inventory.add(new core.Item(itemId, 1), false);
  const held = (p.getAttribute(`storage-items:${family}`)?.[0]?.[1] ?? 0) - stored;
  return { yield: request.stored, container: held, pack: inventory.getAmount(itemId), xp: paid.reduce((sum, amount) => sum + amount, 0) };
}

test("Accumulation's extra mined gems go into an open gem pouch, which takes Mining's gems only", (t) => {
  const { OPEN_GEM_POUCH, GEM_POUCH, UNCUT_OPAL: gem } = core.ItemIdentifiers;
  const mine = (options) => gatherInto(t, { container: OPEN_GEM_POUCH, family: "gem-pouch", itemId: gem, skill: core.Skill.MINING, ...options });
  assert.deepEqual(mine({ free: 0 }), { yield: 1, container: 3, pack: 0, xp: 100 }, "a full pack: all three in the pouch");
  assert.deepEqual(mine({ free: 2 }), { yield: 1, container: 3, pack: 0, xp: 100 }, "free slots stay free while the pouch has room");
  assert.deepEqual(mine({ free: 1, stored: 4 }), { yield: 1, container: 1, pack: 1, xp: 50 }, "a pouch with room for one: the rest goes to the pack");
  assert.deepEqual(gatherInto(t, { container: GEM_POUCH, family: "gem-pouch", itemId: gem, skill: core.Skill.MINING, free: 1 }), { yield: 0, container: 0, pack: 1, xp: 0 }, "a closed pouch takes none");
  assert.deepEqual(gatherInto(t, { container: OPEN_GEM_POUCH, family: "gem-pouch", itemId: gem, skill: core.Skill.WOODCUTTING, free: 1 }), { yield: 0, container: 0, pack: 1, xp: 0 }, "and only Mining's");
});

test("Accumulation's extra fish go into an open fish barrel, and logs into an open log basket", (t) => {
  const { OPEN_FISH_BARREL, RAW_SHARK, OPEN_LOG_BASKET, LOGS } = core.ItemIdentifiers;
  const fish = (options) => gatherInto(t, { container: OPEN_FISH_BARREL, family: "fish-barrel", itemId: RAW_SHARK, skill: core.Skill.FISHING, ...options });
  const logs = (options) => gatherInto(t, { container: OPEN_LOG_BASKET, family: "log-basket", itemId: LOGS, skill: core.Skill.WOODCUTTING, ...options });
  assert.deepEqual(fish({ free: 0 }), { yield: 1, container: 3, pack: 0, xp: 100 }, "a full pack: all three in the barrel");
  assert.deepEqual(fish({ free: 1, stored: 27 }), { yield: 1, container: 1, pack: 1, xp: 50 }, "the barrel's last slot, then the pack");
  assert.deepEqual(logs({ free: 0 }), { yield: 1, container: 3, pack: 0, xp: 100 }, "a full pack: all three in the basket");
  assert.deepEqual(logs({ free: 2, stored: 27 }), { yield: 1, container: 1, pack: 2, xp: 100 }, "the basket's last slot, then the pack");
});
