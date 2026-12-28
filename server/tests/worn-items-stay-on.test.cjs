// Run after `yarn build`: node --test tests/worn-items-stay-on.test.cjs
//
// A worn item that can't be taken off can't be pushed off by wearing another in its place either: Giants' Foundry's
// preform (Wiki, Preform: it "can only be unequipped by taking it to the preform storage"), Soul Wars' team capes (Wiki:
// "cannot be unequipped during a game") and quest gear. The Warriors' Guild cyclopes' Attack cape may be changed, but its
// wearer is "pulled out of the area once out of combat" (Wiki, Attack cape). Native fixture: every plugin loaded, real
// Players, and the client's own Wield, Wear and Remove messages through ClientConnection.dispatch.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const Foundry = require("../plugins/minigames/giantsfoundry/Shared.GiantsFoundry");
const Preform = require("../plugins/minigames/giantsfoundry/Preform.GiantsFoundry");
const Grave = require("../plugins/world/gravestones/Grave.Gravestones");
const GraveCommon = require("../plugins/world/gravestones/Common.Gravestones");
const SoulWars = require("../plugins/minigames/soulwars/Match.SoulWars");

/** The worn tab (387) of each slot. */
const WORN_TAB = { HEAD_SLOT: 15, CAPE_SLOT: 16, WEAPON_SLOT: 18, SHIELD_SLOT: 20 };
const FOUNDRY = [3370, 11489, 0];
const CYCLOPS_ROOM = [2860, 3545, 2];
const SEABED = [2860, 8930, 1];
const CAPE_LINE = /keep your attack skillcape or max cape equipped/;

let core;
let I;
let next = 7600;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, [x, y, z], { worn = {}, pack = [] } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("worn" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.needsPlacement = false;
  p.setLocation(new core.Location(x, y, z));
  for (const skill of ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS", "SMITHING", "PRAYER"]) {
    p.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevels(core.Skill[skill], 99, false);
  }
  const said = [];
  const sender = p.getPacketSender();
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (...args) => {
    said.push(...args.filter((arg) => typeof arg === "string").map((text) => text.replace(/<br>/g, " ")));
    return sendString(...args);
  });
  for (const [slot, id] of Object.entries(worn)) p.getEquipment().setItem(core.Equipment[slot], new core.Item(id, 1));
  pack.forEach((id, slot) => p.getInventory().setItem(slot, new core.Item(id, 1)));
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
  });
  return { p, c, said };
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
  core.TaskManager.process();
}

/** The pack's Wield or Wear, as the client sends it. */
async function wear(f, id) {
  const slot = f.p.getInventory().getItems().findIndex((item) => item?.getId() === id);
  assert.notEqual(slot, -1, `${id} is in the pack`);
  const option = core.CacheDefinitions.getItem(id).inventoryActions.find((action) => action === "Wield" || action === "Wear");
  await send(f, { type: "inventory_action", slot, itemId: id, widgetId: 3214, option });
}

/** The worn tab's Remove, as the client sends it. */
async function remove(f, slotName) {
  const child = WORN_TAB[slotName];
  await send(f, { type: "widget_action", widgetId: (387 << 16) | child, groupId: 387, childId: child, buttonNum: 1, itemId: wornId(f, slotName) });
}

const wornId = (f, slotName) => f.p.getEquipment().getItems()[core.Equipment[slotName]].getId();
const packIds = (f) => f.p.getInventory().getValidItems().map((item) => item.getId());

function live(f, ticks) {
  for (let i = 0; i < ticks; i++) PM.emitPlayerProcess({ player: f.p });
}

/** A preform under way: what the jig's Pick-up leaves. */
function underWay(f) {
  Foundry.set(f.p, Foundry.VARBIT.COMMISSION_WORD_1, 4);
  Foundry.set(f.p, Foundry.VARBIT.COMMISSION_WORD_2, 5);
  Foundry.set(f.p, Foundry.VARBIT.PREFORM_DIFFICULTY, 60);
  Foundry.set(f.p, Foundry.VARBIT.PREFORM_QUALITY, 70);
  Foundry.set(f.p, Foundry.VARBIT.COMPLETION, 400);
}

test("Giants' Foundry: no weapon, two-handed weapon or shield pushes the preform off", async (t) => {
  const pack = [I.RUNE_SCIMITAR, I.RUNE_2H_SWORD, I.RUNE_KITESHIELD];
  const f = actor(t, FOUNDRY, { pack });
  underWay(f);
  Preform.equip(f.p);
  for (const id of pack) {
    await wear(f, id);
    assert.equal(wornId(f, "WEAPON_SLOT"), I.PREFORM, `${id} leaves the preform worn`);
    assert.deepEqual(packIds(f), pack, "nothing moved");
  }
  assert.equal(wornId(f, "SHIELD_SLOT"), -1);
  await remove(f, "WEAPON_SLOT");
  assert.equal(wornId(f, "WEAPON_SLOT"), I.PREFORM);
});

test("other gear can still be changed with the preform in hand", async (t) => {
  const f = actor(t, FOUNDRY, { pack: [I.RUNE_FULL_HELM], worn: { HEAD_SLOT: I.IRON_FULL_HELM } });
  underWay(f);
  Preform.equip(f.p);
  await wear(f, I.RUNE_FULL_HELM);
  assert.equal(wornId(f, "HEAD_SLOT"), I.RUNE_FULL_HELM);
  assert.deepEqual(packIds(f), [I.IRON_FULL_HELM]);
});

test("an account whose preform was lost finds it in the storage at its next login, progress kept", (t) => {
  const f = actor(t, [3222, 3218, 0], { worn: { WEAPON_SLOT: I.RUNE_SCIMITAR } });
  underWay(f);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  assert.equal(Foundry.get(f.p, Foundry.VARBIT.PREFORM_STORED), 1);
  assert.equal(Foundry.get(f.p, Foundry.VARBIT.COMPLETION), 400);
  assert.equal(wornId(f, "WEAPON_SLOT"), I.RUNE_SCIMITAR);
});

test("a preform carried in the pack goes to the storage when its owner enters the cave", (t) => {
  const f = actor(t, FOUNDRY, { pack: [I.RUNE_SCIMITAR, I.PREFORM] });
  f.p.getBanks()[0]?.add(new core.Item(I.PREFORM, 1), false);
  underWay(f);
  AreaManager.process(f.p);
  assert.equal(Foundry.get(f.p, Foundry.VARBIT.PREFORM_STORED), 1);
  assert.deepEqual(packIds(f), [I.RUNE_SCIMITAR]);
  assert.equal(f.p.getBanks()[0]?.getAmount(I.PREFORM) ?? 0, 0);
});

const preformIn = (list) => (list ?? []).filter((entry) => entry?.id === I.PREFORM).length;
const graveOf = (f) => f.p.getAttribute("gravestones:grave")?.items;
const officeOf = (f) => f.p.getAttribute("gravestones:office");

/** Dies where they stand, through the engine's own death. */
function die(f) {
  f.p.resetAttributes();
  f.p.setSkullTimer(100); // Nothing is kept.
  f.p.setHitpoints(0);
  for (let i = 0; i < 9; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
  }
  AreaManager.process(f.p);
  assert.ok(f.p.getHitpoints() > 0, "alive again");
}

/** Takes everything from their grave, with "Auto-equip & sort" on. */
function lootGrave(f) {
  GraveCommon.setVarbit(f.p, "autoEquip", 1);
  f.p.setLocation(new core.Location(...FOUNDRY));
  Grave.loot(f.p);
  for (let i = 0; i < 3; i++) core.TaskManager.process();
}

test("dying with the preform in hand puts it in the storage, not in the gravestone", (t) => {
  const f = actor(t, FOUNDRY, { pack: [I.RUNE_SCIMITAR] });
  AreaManager.process(f.p);
  underWay(f);
  Preform.equip(f.p);
  die(f);
  assert.equal(Foundry.get(f.p, Foundry.VARBIT.PREFORM_STORED), 1);
  assert.equal(Foundry.get(f.p, Foundry.VARBIT.COMPLETION), 400);
  assert.deepEqual(graveOf(f).map((entry) => entry.id), [I.RUNE_SCIMITAR]);
  lootGrave(f);
  AreaManager.process(f.p);
  assert.deepEqual(packIds(f), [I.RUNE_SCIMITAR]);
  assert.equal(wornId(f, "WEAPON_SLOT"), -1);
  assert.equal(Foundry.get(f.p, Foundry.VARBIT.PREFORM_STORED), 1, "still the one in the storage");
});

test("a preform an earlier death left in the gravestone or Death's Office goes when the storage has it back", (t) => {
  const f = actor(t, [3222, 3218, 0], { pack: [I.RUNE_SCIMITAR, I.PREFORM] });
  die(f); // Carried, so the death takes it as an old save's did.
  assert.equal(preformIn(graveOf(f)), 1);
  f.p.setAttribute("gravestones:office", [{ id: I.PREFORM, amount: 1 }, { id: I.RUNE_KITESHIELD, amount: 1 }]);
  underWay(f);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  assert.equal(Foundry.get(f.p, Foundry.VARBIT.PREFORM_STORED), 1);
  assert.deepEqual(graveOf(f).map((entry) => entry.id), [I.RUNE_SCIMITAR]);
  assert.deepEqual(officeOf(f), [null, { id: I.RUNE_KITESHIELD, amount: 1 }]);
});

test("a gravestone that held only the preform goes with it", (t) => {
  const f = actor(t, [3222, 3218, 0], { pack: [I.PREFORM] });
  die(f);
  assert.equal(preformIn(graveOf(f)), 1);
  underWay(f);
  f.p.setLocation(new core.Location(...FOUNDRY));
  AreaManager.process(f.p);
  assert.equal(Foundry.get(f.p, Foundry.VARBIT.PREFORM_STORED), 1);
  assert.equal(f.p.getAttribute("gravestones:grave"), null);
  assert.equal(Grave.npcOf(f.p), null);
});

test("the storage stays empty with no preform under way, or with it worn", (t) => {
  const idle = actor(t, FOUNDRY);
  AreaManager.process(idle.p);
  assert.equal(Foundry.get(idle.p, Foundry.VARBIT.PREFORM_STORED), 0);
  const working = actor(t, FOUNDRY);
  underWay(working);
  Preform.equip(working.p);
  AreaManager.process(working.p);
  assert.equal(Foundry.get(working.p, Foundry.VARBIT.PREFORM_STORED), 0);
  assert.equal(wornId(working, "WEAPON_SLOT"), I.PREFORM);
});

test("Soul Wars: the team cape stays on through the game, and the player's own cape is theirs after it", async (t) => {
  const f = actor(t, [2192, 2842, 0], { pack: [I.FIRE_CAPE] });
  const other = actor(t, [2192, 2843, 0]);
  const game = new SoulWars.Game([f.p, other.p]);
  game.start();
  const team = wornId(f, "CAPE_SLOT");
  assert.notEqual(team, -1);
  await remove(f, "CAPE_SLOT");
  assert.equal(wornId(f, "CAPE_SLOT"), team, "Remove is refused");
  await wear(f, I.FIRE_CAPE);
  assert.equal(wornId(f, "CAPE_SLOT"), team, "so is wearing another cape");
  assert.deepEqual(packIds(f), [I.FIRE_CAPE]);
  game.finish(null);
  assert.equal(wornId(f, "CAPE_SLOT"), -1, "the team cape goes with the game");
  await wear(f, I.FIRE_CAPE);
  assert.equal(wornId(f, "CAPE_SLOT"), I.FIRE_CAPE);
  await remove(f, "CAPE_SLOT");
  assert.deepEqual(packIds(f), [I.FIRE_CAPE]);
});

test("Warriors' Guild: changing out of the Attack cape shows its wearer out once out of combat", async (t) => {
  const f = actor(t, CYCLOPS_ROOM, { worn: { CAPE_SLOT: I.ATTACK_CAPE }, pack: [I.FIRE_CAPE] });
  live(f, 250);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getZ()], [CYCLOPS_ROOM[0], 2], "free with the cape on");
  await remove(f, "CAPE_SLOT");
  assert.equal(wornId(f, "CAPE_SLOT"), I.ATTACK_CAPE, "Remove is still refused, with Kamfreena's words");
  assert.ok(f.said.some((line) => CAPE_LINE.test(line)), JSON.stringify(f.said));

  const cyclops = core.NPC.create(core.NpcIdentifiers.CYCLOPS_10, new core.Location(2861, 3545, 2));
  cyclops.setRegistered(true);
  f.p.getCombat().setUnderAttack(cyclops);
  await wear(f, I.FIRE_CAPE);
  assert.equal(wornId(f, "CAPE_SLOT"), I.FIRE_CAPE, "the swap itself is allowed");
  live(f, 5);
  assert.equal(f.p.getLocation().getX(), CYCLOPS_ROOM[0], "not while a cyclops is fighting them");

  f.p.getCombat().setUnderAttack(null);
  f.said.length = 0;
  live(f, 1);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()], [2846, 3540, 2], "outside the door");
  assert.ok(f.said.some((line) => CAPE_LINE.test(line)), JSON.stringify(f.said));
});

test("Warriors' Guild: Lorelai's basement does the same", async (t) => {
  const f = actor(t, [2920, 9960, 0], { worn: { CAPE_SLOT: I.ATTACK_CAPE }, pack: [I.FIRE_CAPE] });
  live(f, 1);
  await wear(f, I.FIRE_CAPE);
  live(f, 1);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [2911, 9968]);
  assert.ok(f.said.some((line) => CAPE_LINE.test(line)), JSON.stringify(f.said));
});

test("Warriors' Guild: a cape that is free too, or the first one back on in time, keeps the player in", async (t) => {
  const f = actor(t, CYCLOPS_ROOM, { worn: { CAPE_SLOT: I.ATTACK_CAPE }, pack: [I.ATTACK_CAPE_T_, I.FIRE_CAPE] });
  live(f, 1);
  await wear(f, I.ATTACK_CAPE_T_);
  live(f, 5);
  assert.equal(f.p.getLocation().getX(), CYCLOPS_ROOM[0]);
  await wear(f, I.FIRE_CAPE);
  await wear(f, I.ATTACK_CAPE_T_);
  live(f, 5);
  assert.equal(f.p.getLocation().getX(), CYCLOPS_ROOM[0]);
});

test("quest gear that Remove refuses can't be swapped off either: the Red Reef's diving helmet", async (t) => {
  const f = actor(t, SEABED, { worn: { HEAD_SLOT: I.DEEP_SEA_HELMET_4 }, pack: [I.RUNE_FULL_HELM] });
  await wear(f, I.RUNE_FULL_HELM);
  assert.equal(wornId(f, "HEAD_SLOT"), I.DEEP_SEA_HELMET_4);
  assert.deepEqual(packIds(f), [I.RUNE_FULL_HELM]);
});

test("a rule asked about a swap is told what is taking the slot, and Remove tells it nothing is", async (t) => {
  const asked = [];
  const real = PM.emitCanUnequip.bind(PM);
  t.mock.method(PM, "emitCanUnequip", (player, slot, item, replacement) => {
    asked.push([slot, item.getId(), replacement?.getId() ?? null]);
    return real(player, slot, item, replacement);
  });
  const { WEAPON_SLOT, SHIELD_SLOT } = core.Equipment;
  const f = actor(t, [3222, 3218, 0], { worn: { WEAPON_SLOT: I.RUNE_SCIMITAR, SHIELD_SLOT: I.RUNE_KITESHIELD }, pack: [I.RUNE_2H_SWORD] });
  await wear(f, I.RUNE_2H_SWORD);
  assert.deepEqual(asked.splice(0), [[WEAPON_SLOT, I.RUNE_SCIMITAR, I.RUNE_2H_SWORD], [SHIELD_SLOT, I.RUNE_KITESHIELD, I.RUNE_2H_SWORD]]);
  await wear(f, I.RUNE_KITESHIELD);
  assert.deepEqual(asked.splice(0), [[WEAPON_SLOT, I.RUNE_2H_SWORD, I.RUNE_KITESHIELD]]);
  await remove(f, "SHIELD_SLOT");
  assert.deepEqual(asked, [[SHIELD_SLOT, I.RUNE_KITESHIELD, null]]);
});

test("a Fun Weapons duel keeps no weapon on or off: only the attack is refused (rsprox 1603 t188, 1604 t104)", async (t) => {
  const { DuelRule } = require("../dist/game/content/Duelling");
  const f = actor(t, [3222, 3218, 0], { worn: { WEAPON_SLOT: I.RUBBER_CHICKEN }, pack: [I.GOLDEN_TENCH, I.RUNE_SCIMITAR] });
  const rules = [];
  rules[DuelRule.FUN_WEAPONS.getButtonId()] = true;
  t.mock.method(f.p.getDueling(), "inDuel", () => true);
  t.mock.method(f.p.getDueling(), "getRules", () => rules);
  await wear(f, I.GOLDEN_TENCH);
  assert.equal(wornId(f, "WEAPON_SLOT"), I.GOLDEN_TENCH);
  await wear(f, I.RUNE_SCIMITAR);
  assert.equal(wornId(f, "WEAPON_SLOT"), I.RUNE_SCIMITAR);
  await remove(f, "WEAPON_SLOT");
  assert.ok(!(wornId(f, "WEAPON_SLOT") > 0));
});
