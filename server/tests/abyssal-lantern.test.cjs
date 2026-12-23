// Run after `yarn build`: node --test tests/abyssal-lantern.test.cjs
// The abyssal lantern: lighting it (rsprox captures 1840 and 2001665), its Inspect and Extinguish, and its bonus
// runes at the altars (rsprox local 1002415, 1002458, 1002459, 1002467; OSRS Wiki: Abyssal lantern). See
// docs/runecrafting.md. Clicks go through ClientConnection.dispatch as decoded packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const priorBots = process.env.DISABLE_PLAYER_BOTS;
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { TaskManager } = require("../dist/game/task/TaskManager");
const Lantern = require("../plugins/skills/runecrafting/Lantern.Runecrafting");

const HOME = [3222, 3218];
let core, receipts = [];
let next = 1200;
let started = false;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.createApi("AbyssalLanternTest").onCustomEvent("runecrafting:success", (event) => receipts.push(event));
  started = true;
  PM.emitServerStartup({});
});
after(() => {
  try { if (started) PM.emitServerShutdown({}); }
  finally {
    if (priorBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = priorBots;
  }
});

function actor(t, { firemaking = 99, boosted = firemaking, runecraft = 1, at = HOME } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  t.after(() => {
    if (p.isRegistered()) PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    TaskManager.cancelTasks(p.getIndex());
    TaskManager.cancelTasks(p);
  });
  p.setIndex(next++);
  p.setUsername("lantern" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(at[0], at[1], 0));
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevels(core.Skill.FIREMAKING, firemaking, false).setCurrentLevels(core.Skill.FIREMAKING, boosted, false);
  p.getSkillManager().setCurrentLevels(core.Skill.RUNECRAFTING, runecraft, false);
  const log = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (text) => { log.push(text); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, text) => { log.push([type, text]); return sender; });
  t.mock.method(sender, "sendSound", (id) => { log.push("sound " + id); return sender; });
  t.mock.method(p, "performAnimation", (animation) => { log.push("anim " + animation.getId()); });
  const boxes = [];
  t.mock.method(p.getDialogueManager(), "startDialogues", (chain) => {
    const first = [...chain.getDialogues().values()][0];
    boxes.push([first.getItemId(), first.getText?.() ?? first.text]);
  });
  const c = new ClientConnection(channel);
  c.player = p;
  return { p, c, inv: p.getInventory(), log, boxes };
}

const fill = (f, ...ids) => ids.flat().forEach((id, slot) => f.inv.setItem(slot, new core.Item(id, 1)));
const six = (id) => new Array(6).fill(id);
const carried = (f) => f.inv.getItems().filter((held) => held && held.getId() > 0).map((held) => held.getId());
const lanternIds = () => Lantern.FUELS.map((fuel) => [fuel, I[fuel.logs], I[fuel.lit]]);

async function useOn(f, slot, targetSlot) {
  await f.c.dispatch([{
    type: "inventory_use_on", slot, itemId: f.inv.getItems()[slot].getId(),
    target: { kind: "inventory", slot: targetSlot, itemId: f.inv.getItems()[targetSlot].getId() },
  }]);
  f.c.processTurnPackets();
}

function option(f, slot, name) {
  const item = f.inv.getItems()[slot];
  const index = core.CacheDefinitions.getItem(item.getId()).inventoryActions.indexOf(name);
  assert.ok(index >= 0, `the cache has ${name}`);
  const event = { player: f.p, item, itemId: item.getId(), slot, interfaceId: core.Inventory.INTERFACE_ID, option: name, clickType: index + 1, handled: false };
  PM.emitItemAction(event);
  return event;
}

test("as captured: six yew logs light it, the animation and sound first, the message and the swap a tick later", async (t) => {
  for (const lanternFirst of [false, true]) {
    const f = actor(t, { firemaking: 60 });
    fill(f, I.TINDERBOX, I.ABYSSAL_LANTERN, six(I.YEW_LOGS));
    if (lanternFirst) await useOn(f, 1, 2); else await useOn(f, 2, 1);
    assert.deepEqual(f.log, ["anim 9364", "sound 3226"]);
    assert.deepEqual(carried(f), [I.TINDERBOX, I.ABYSSAL_LANTERN, ...six(I.YEW_LOGS)], "nothing changes on the click's tick");
    TaskManager.process();
    assert.equal(f.log.at(-1), "You light the abyssal lantern with yew logs.");
    assert.deepEqual(carried(f), [I.TINDERBOX, I.ABYSSAL_LANTERN_YEW_LOGS_]);
    assert.equal(f.inv.getItems()[1].getId(), I.ABYSSAL_LANTERN_YEW_LOGS_, "in the lantern's own slot");
  }
});

test("every kind of log lights its own lantern at the Wiki's Firemaking level, which a boost can't reach", async (t) => {
  for (const [fuel, logs, lit] of lanternIds()) {
    const f = actor(t, { firemaking: fuel.level });
    const xp = f.p.getSkillManager().getExperience(core.Skill.FIREMAKING);
    fill(f, I.TINDERBOX, I.ABYSSAL_LANTERN, six(logs), logs);
    await useOn(f, 2, 1);
    TaskManager.process();
    assert.deepEqual(carried(f), [I.TINDERBOX, lit, logs], fuel.name + ": six used, a seventh kept");
    assert.equal(f.p.getSkillManager().getExperience(core.Skill.FIREMAKING), xp, "no experience");
    if (fuel.level === 1) continue;
    const low = actor(t, { firemaking: fuel.level - 1, boosted: 99 });
    fill(low, I.TINDERBOX, I.ABYSSAL_LANTERN, six(logs));
    await useOn(low, 2, 1);
    TaskManager.process();
    assert.ok(carried(low).includes(I.ABYSSAL_LANTERN), fuel.name + ": a boost doesn't count");
  }
});

test("refusals: no tinderbox and five logs as captured, a second lit lantern and a lit one as the Wiki's transcript", async (t) => {
  const none = actor(t);
  fill(none, I.ABYSSAL_LANTERN, six(I.YEW_LOGS));
  await useOn(none, 1, 0);
  assert.deepEqual(none.log, ["You need a tinderbox to light the abyssal lantern."]);

  for (const [logs, line] of [[I.YEW_LOGS, "yew logs"], [I.LOGS, "logs"], [I.BLUE_LOGS, "blue"], [I.WHITE_LOGS, "white logs"]]) {
    const few = actor(t);
    fill(few, I.TINDERBOX, I.ABYSSAL_LANTERN, six(logs).slice(1));
    await useOn(few, 2, 1);
    assert.deepEqual(few.log, [`You need six ${line} to light the abyssal lantern.`]);
  }

  for (const place of ["inventory", "worn", "bank"]) {
    const second = actor(t);
    fill(second, I.TINDERBOX, I.ABYSSAL_LANTERN, six(I.YEW_LOGS));
    const lit = new core.Item(I.ABYSSAL_LANTERN_OAK_LOGS_, 1);
    if (place === "inventory") second.inv.setItem(10, lit);
    if (place === "worn") second.p.getEquipment().set(core.Equipment.SHIELD_SLOT, lit);
    if (place === "bank") second.p.getBank(0).setItem(0, lit);
    await useOn(second, 2, 1);
    assert.deepEqual(second.log, ["You cannot light the abyssal lantern as you already have one lit."], place);
  }

  const lit = actor(t);
  fill(lit, I.TINDERBOX, I.ABYSSAL_LANTERN_OAK_LOGS_, six(I.YEW_LOGS));
  await useOn(lit, 2, 1);
  assert.deepEqual(lit.boxes, [[I.ABYSSAL_LANTERN_OAK_LOGS_, "The lantern is already lit. I should extinguish it first."]]);
  assert.deepEqual(lit.log, []);
});

test("a lantern or logs gone before the next tick light nothing, a repeat click counts once, and it can be tried again", async (t) => {
  const f = actor(t);
  fill(f, I.TINDERBOX, I.ABYSSAL_LANTERN, six(I.YEW_LOGS));
  await useOn(f, 2, 1);
  await useOn(f, 3, 1);
  assert.deepEqual(f.log, ["anim 9364", "sound 3226"], "one lighting");
  f.inv.setItem(7, new core.Item(-1, 0));
  TaskManager.process();
  assert.ok(carried(f).includes(I.ABYSSAL_LANTERN), "five logs left: unlit");
  assert.equal(carried(f).length, 7, "and none used");

  f.inv.setItem(7, new core.Item(I.YEW_LOGS, 1));
  await useOn(f, 2, 1);
  f.inv.setItem(1, new core.Item(-1, 0));
  TaskManager.process();
  assert.deepEqual(carried(f), [I.TINDERBOX, ...six(I.YEW_LOGS)], "the lantern left the pack: the logs stay");

  f.inv.setItem(1, new core.Item(I.ABYSSAL_LANTERN, 1));
  await useOn(f, 2, 1);
  TaskManager.process();
  assert.deepEqual(carried(f), [I.TINDERBOX, I.ABYSSAL_LANTERN_YEW_LOGS_]);
});

test("Inspect tells each lantern's own benefit, and Extinguish gives the unlit one back without the logs", (t) => {
  for (const [fuel, , lit] of lanternIds()) {
    const f = actor(t);
    fill(f, lit);
    assert.equal(option(f, 0, "Inspect").handled, true, fuel.name);
    assert.deepEqual(f.boxes, [[lit, fuel.inspect]]);
    assert.equal(option(f, 0, "Extinguish").handled, true, fuel.name);
    assert.deepEqual(carried(f), [I.ABYSSAL_LANTERN]);
    assert.deepEqual(f.log, ["You extinguish the abyssal lantern."]);
  }
});

test("bonusFor: the whole percent, and the remainder's chance of the one more the message is for (captured crafts)", () => {
  const { bonusFor } = Lantern;
  // [base runes, bonus, message] as recorded with the redwood lantern: air x20, air x24, nature x24 (both ways), fire x5.
  for (const [made, amount, extra] of [[180, 9, false], [216, 11, true], [48, 2, false], [48, 3, true], [15, 1, true], [120, 6, false]]) {
    assert.deepEqual(bonusFor(made, 5, () => (extra ? 0 : 0.999)), { amount, extra }, `${made} runes`);
  }
  assert.deepEqual(bonusFor(180, 5, () => 0), { amount: 9, extra: false }, "nothing left over: never the message");
  assert.deepEqual(bonusFor(28, 20, () => 0.59), { amount: 6, extra: true }, "5.6: 60% of the time");
  assert.deepEqual(bonusFor(28, 20, () => 0.61), { amount: 5, extra: false });
  assert.deepEqual(bonusFor(28, 0, () => 0), { amount: 0, extra: false });
});

function craft(f, objectId, essence = 28, essenceId = I.PURE_ESSENCE) {
  fill(f, new Array(essence).fill(essenceId));
  receipts = [];
  f.log.length = 0;
  const object = new core.GameObject(objectId, f.p.getLocation().clone(), 10, 0, null);
  PM.emitObjectInteraction({ player: f.p, object, objectId, location: object.getLocation(), definition: core.ObjectDefinition.forPlayer(objectId, f.p), clickType: 1, handled: false });
}
const spam = (f) => f.log.filter((entry) => Array.isArray(entry) && entry[1] === Lantern.BONUS_MESSAGE);

test("an altar craft adds the worn lantern's runes, without experience, and the spam line for the extra one only", (t) => {
  const air = core.ObjectIdentifiers.ALTAR_33;
  for (const [lit, high, low] of [
    [I.ABYSSAL_LANTERN_WILLOW_LOGS_, 2, 1], [I.ABYSSAL_LANTERN_REDWOOD_LOGS_, 2, 1], [I.ABYSSAL_LANTERN_MAGIC_LOGS_, 3, 2],
    [I.ABYSSAL_LANTERN_BLISTERWOOD_LOGS_, 0, 0], [I.ABYSSAL_LANTERN_YEW_LOGS_, 0, 0], [I.ABYSSAL_LANTERN, 0, 0],
  ]) {
    for (const [random, bonus] of [[0, high], [0.999, low]]) {
      const f = actor(t);
      f.p.getEquipment().set(core.Equipment.SHIELD_SLOT, new core.Item(lit, 1));
      const xp = f.p.getSkillManager().getExperience(core.Skill.RUNECRAFTING);
      const roll = t.mock.method(Math, "random", () => random);
      craft(f, air);
      roll.mock.restore();
      assert.equal(f.inv.getAmount(I.AIR_RUNE), 28 + bonus, `${lit} at ${random}`);
      const receipt = receipts.find((entry) => entry.source === "altar");
      assert.deepEqual([receipt.bonusRunes, receipt.runeAmount], [bonus, 28 + bonus], "the diaries count them (Wiki)");
      assert.deepEqual(spam(f), high !== low && random === 0 ? [[core.ChatType.SPAM, Lantern.BONUS_MESSAGE]] : []);
      const plain = actor(t);
      const before = plain.p.getSkillManager().getExperience(core.Skill.RUNECRAFTING);
      craft(plain, air);
      assert.equal(f.p.getSkillManager().getExperience(core.Skill.RUNECRAFTING) - xp,
        plain.p.getSkillManager().getExperience(core.Skill.RUNECRAFTING) - before, "no experience for them");
    }
  }
});

test("a carried lantern works too, and blisterwood is for blood runes alone (Wiki)", (t) => {
  const f = actor(t);
  f.inv.setItem(5, new core.Item(I.ABYSSAL_LANTERN_MAGIC_LOGS_, 1));
  assert.equal(Lantern.runePercent(f.p, I.AIR_RUNE), 10);
  const blood = actor(t);
  blood.p.getEquipment().set(core.Equipment.SHIELD_SLOT, new core.Item(I.ABYSSAL_LANTERN_BLISTERWOOD_LOGS_, 1));
  assert.equal(Lantern.runePercent(blood.p, I.BLOOD_RUNE), 20);
  assert.equal(Lantern.runePercent(blood.p, I.AIR_RUNE), 0);
});

test("on a free world a lantern gives nothing, carried or worn", (t) => {
  for (const place of ["carried", "worn"]) {
    const f = actor(t);
    const lantern = new core.Item(I.ABYSSAL_LANTERN_MAGIC_LOGS_, 1);
    if (place === "carried") f.inv.setItem(27, lantern);
    else f.p.getEquipment().set(core.Equipment.SHIELD_SLOT, lantern);
    const world = t.mock.method(core.WorldDefinition, "isMembersWorld", () => false);
    const roll = t.mock.method(Math, "random", () => 0);
    craft(f, core.ObjectIdentifiers.ALTAR_33, 20, I.RUNE_ESSENCE);
    roll.mock.restore();
    world.mock.restore();
    assert.deepEqual(spam(f), [], place);
    assert.equal(Lantern.runePercent(f.p, I.AIR_RUNE), 10, place + ": it does on a members world");
    assert.equal(receipts.find((entry) => entry.source === "altar").bonusRunes, 0, place);
    assert.equal(f.inv.getAmount(I.AIR_RUNE), 20, place);
  }
});

test("Destroy on every lit lantern says where to find another (Wiki)", () => {
  const notes = require("../plugins/interface/data/destroy-notes.json").items;
  const noted = Object.keys(notes).filter((name) => name.startsWith("abyssal_lantern"));
  assert.deepEqual(noted.map((name) => core.CacheDefinitions.getObjId(name)).sort(), lanternIds().map(([, , lit]) => lit).sort());
  for (const name of noted) assert.equal(notes[name], "You will have to find another in the Rewards Rift.");
});

test("the Ourania Altar gives each colour its share and the line once", (t) => {
  const f = actor(t, { runecraft: 99 });
  f.p.getEquipment().set(core.Equipment.SHIELD_SLOT, new core.Item(I.ABYSSAL_LANTERN_MAGIC_LOGS_, 1));
  const roll = t.mock.method(Math, "random", () => 0);
  craft(f, core.ObjectIdentifiers.ALTAR_31);
  roll.mock.restore();
  assert.equal(receipts.length, 1);
  assert.deepEqual([receipts[0].bonusRunes, receipts[0].runeAmount], [3, 31]);
  assert.equal(spam(f).length, 1);
});

test("runecrafting:lantern-bonus answers the Rift's crafts", (t) => {
  const f = actor(t);
  f.p.getEquipment().set(core.Equipment.SHIELD_SLOT, new core.Item(I.ABYSSAL_LANTERN_REDWOOD_LOGS_, 1));
  const request = { player: f.p, runeId: I.AIR_RUNE, runes: 180, amount: 0 };
  PM.emitCustomEvent("runecrafting:lantern-bonus", request);
  assert.equal(request.amount, 9);
  assert.deepEqual(f.log, []);
});
