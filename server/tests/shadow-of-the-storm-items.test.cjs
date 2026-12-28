// Run after `yarn build`: node --test tests/shadow-of-the-storm-items.test.cjs
//
// #2577's bounded item bullets, through real dispatch:
// - Black dye: the recipes in the Wiki's Black mushroom ink products table, 2.5 Crafting XP each.
//   The Black cape page lists a Vial output; the Wizard hat, Black robe and Black desert pages don't.
// - Demonic tome: Read opens the native book, as rsprox 3333 (rev 235), tick 1975-1976, lines
//   20301-20393: "The Confession of Ellemar", with that spread's lines, and the player plays sequence
//   1350 on that tick. Later pages have no capture.
// - Evil Dave: the transcript's real conversation, "You've got to get back to the throne room!".
//   Rsprox 3333 ticks 2168 (lines 22591-22625) and 2184-2192: on a full inventory he says "But you'll
//   need to free some inventory space first!", after his "You'd better take this then...". The Dave
//   there is 913 at (2723,4897,0), as captured; 902 away from Uzer is Recipe for Disaster's.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const HOME = [3222, 3218];
const DAVE_TILE = [2723, 4897, 0];
const BESIDE_DAVE = [2722, 4897, 0];
const BOOK = 392;
const STAGE_RITUAL_DONE = 90;
const STAGE_TANYA_KILLED = 100;
const uid = (group, child) => (group << 16) | child;

let core;
let I;
let next = 7600;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  core.RegionManager.loadMapFiles(DAVE_TILE[0], DAVE_TILE[1]);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, stage, at = [HOME[0], HOME[1], 0]) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("stormqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(at[0], at[1], at[2]));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const strings = new Map();
  const sender = p.getPacketSender();
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (text, id) => { strings.set(id, text); return sendString(text, id); });
  const sequences = [];
  const perform = p.performAnimation.bind(p);
  t.mock.method(p, "performAnimation", (animation) => { sequences.push(animation.getId()); return perform(animation); });
  const xp = [];
  const skills = p.getSkillManager();
  const addExperiences = skills.addExperiences.bind(skills);
  t.mock.method(skills, "addExperiences", (skill, amount) => { xp.push([skill, amount]); return addExperiences(skill, amount); });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  if (stage !== undefined) quest().setStage(p, stage);
  return { p, c, inv: p.getInventory(), strings, sequences, xp };
}

const quest = () => QuestRuntime.getRegisteredQuests().find((entry) => entry.name === "Shadow of the Storm");

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

function ticks(f, count) {
  for (let i = 0; i < count; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    core.TaskManager.process();
  }
}

const put = (f, id, slot) => f.inv.setItem(slot, new core.Item(id, 1));

async function useOn(f, slot, targetSlot) {
  await send(f, {
    type: "inventory_use_on", slot, itemId: f.inv.getItems()[slot].getId(),
    target: { kind: "inventory", slot: targetSlot, itemId: f.inv.getItems()[targetSlot].getId() },
  });
}

// ------------------------------------------------------------------ black dye

test("black dye: each Wiki recipe gives its product, either way round, for one dye", async (t) => {
  const recipes = [
    ["GREEN_CAPE", "BLACK_CAPE"], ["RED_CAPE", "BLACK_CAPE"], ["BLUE_CAPE", "BLACK_CAPE"], ["ORANGE_CAPE", "BLACK_CAPE"],
    ["PINK_CAPE", "BLACK_CAPE"], ["PURPLE_CAPE", "BLACK_CAPE"], ["YELLOW_CAPE", "BLACK_CAPE"],
    ["BLUE_WIZARD_ROBE", "BLACK_ROBE"], ["BLUE_WIZARD_HAT", "WIZARD_HAT"],
    ["DESERT_SHIRT", "BLACK_DESERT_SHIRT"], ["DESERT_ROBE", "BLACK_DESERT_ROBE"],
  ];
  for (const [from, to] of recipes) {
    for (const [dyeSlot, clothSlot] of [[0, 1], [1, 0]]) {
      const f = actor(t);
      put(f, I.BLACK_DYE, dyeSlot);
      put(f, I[from], clothSlot);
      await useOn(f, 0, 1);
      // The desert clothes ask first (ours t526: "Cancel|Dye it" in an object box).
      if (from.startsWith("DESERT_")) await send(f, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: 1 });
      assert.equal(f.inv.getAmount(I[to]), 1, `${from} gives ${to}`);
      assert.equal(f.inv.getAmount(I[from]), 0, `${from} is used`);
      assert.equal(f.inv.getAmount(I.BLACK_DYE), 0, `the dye is used on ${from}`);
      assert.deepEqual(f.xp, [[core.Skill.CRAFTING, 2.5]], `${from} gives 2.5 Crafting XP`);
      // Ours t528, t537, t543: the desert robe, the shirt and a cape each give the vial back.
      assert.equal(f.inv.getAmount(I.VIAL), 1, `${from}: the vial back`);
    }
  }
});

test("control: the dye refuses what the Wiki does not list, and keeps both", async (t) => {
  const f = actor(t);
  put(f, I.BLACK_DYE, 0);
  put(f, I.BLACK_CAPE, 1);
  await useOn(f, 0, 1);
  assert.deepEqual([f.inv.getAmount(I.BLACK_DYE), f.inv.getAmount(I.BLACK_CAPE)], [1, 1]);
  assert.deepEqual(f.xp, [], "no XP");
  assert.equal(f.inv.getAmount(I.VIAL), 0, "no vial");
});

// ------------------------------------------------------------------ demonic tome

/** The first eight slots, 0 for an empty one. */
const slots = (f) => Array.from({ length: 8 }, (_, slot) => Math.max(0, f.inv.getItems()[slot]?.getId() ?? 0));

test("Silverlight: the ink or mushroom that was used is the one taken, with others of it carried, either way round", async (t) => {
  for (const reagent of [I.BLACK_DYE, I.BLACK_MUSHROOM]) for (const swordFirst of [false, true]) {
    const f = actor(t, 10);
    for (const [slot, id] of [I.TINDERBOX, reagent, I.SILVERLIGHT, reagent, 0, I.SILVERLIGHT, reagent].entries()) if (id) put(f, id, slot);
    await (swordFirst ? useOn(f, 2, 3) : useOn(f, 3, 2));
    // The Wiki: every Silverlight carried goes, and one dyed sword is left.
    assert.deepEqual(slots(f), [I.TINDERBOX, reagent, I.SILVERLIGHT_2, 0, 0, 0, reagent, 0], `${reagent}, the sword first: ${swordFirst}`);
  }
});

test("the desert robe's question takes the ink and robe it was asked about, from their slots, or nothing", async (t) => {
  const ask = async () => {
    const f = actor(t, 10);
    for (const [slot, id] of [I.BLACK_DYE, I.DESERT_ROBE, I.TINDERBOX, I.BLACK_DYE, I.DESERT_ROBE].entries()) put(f, id, slot);
    await useOn(f, 3, 4);
    assert.equal(f.p.getPacketSender().getChatboxGroupId(), 193, "control: he is asked");
    return f;
  };
  const dyeIt = (f) => send(f, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: 1 });
  const done = [I.BLACK_DYE, I.DESERT_ROBE, I.TINDERBOX, I.BLACK_DESERT_ROBE, I.VIAL, 0, 0, 0];
  let f = await ask();
  await dyeIt(f);
  assert.deepEqual(slots(f), done);
  // Another ink put in that slot meanwhile is what it takes.
  f = await ask();
  put(f, I.BLACK_DYE, 3);
  await dyeIt(f);
  assert.deepEqual(slots(f), done, "a second copy in the slot");
  // Something else in either slot: nothing is dyed, though other copies are carried.
  for (const slot of [3, 4]) {
    f = await ask();
    put(f, I.TINDERBOX, slot);
    const was = slots(f);
    await dyeIt(f);
    assert.deepEqual(slots(f), was, `slot ${slot} holds something else`);
  }
});

test("a preset ink put in the slot after the question is not taken; the question asked again with an ordinary one dyes the robe", async (t) => {
  const f = actor(t, 10), dyeIt = () => send(f, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: 1 });
  put(f, I.BLACK_DYE, 3);
  put(f, I.DESERT_ROBE, 4);
  await useOn(f, 3, 4);
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), 193, "control: he is asked");
  f.inv.setItem(3, new core.Item(I.BLACK_DYE, 1).setMetaValue(core.Item.PRESET_META, true));
  await dyeIt();
  assert.deepEqual(slots(f).slice(3, 5), [I.BLACK_DYE, I.DESERT_ROBE], "refused");
  assert.equal(f.inv.getItems()[3].isPresetItem(), true, "and still the preset's");
  assert.deepEqual(f.xp, []);
  put(f, I.BLACK_DYE, 3);
  await useOn(f, 3, 4);
  await dyeIt();
  assert.deepEqual(slots(f).slice(3, 5), [I.BLACK_DESERT_ROBE, I.VIAL], "then dyed");
  assert.deepEqual(f.xp, [[core.Skill.CRAFTING, 2.5]]);
});

test("the demonic tome reads as the native book, as captured (ours t1497-t1503)", async (t) => {
  const f = actor(t, 70);
  // This player's incantation, the book's order (varbits 3,2,4,0,1); each player's is drawn when Denath tells it.
  f.p.setAttribute("quest.shadow_of_the_storm.incantation", 4371);
  put(f, I.DEMONIC_TOME, 0);
  await send(f, { type: "inventory_action", slot: 0, itemId: I.DEMONIC_TOME, widgetId: 3214, option: "Read" });
  assert.equal(f.p.getInterfaceId(), BOOK, "the book is open");
  assert.deepEqual(f.sequences, [1350], "the player reads it");
  const line = (child) => f.strings.get(uid(BOOK, child));
  assert.equal(line(6), "The Confession of Ellemar");
  assert.deepEqual([line(9), line(10)], ["1", "2"]);
  assert.equal(line(44), "I know that it is too late to");
  assert.equal(line(55), "acted in his spirit.");
  assert.equal(line(60), "have fallen prey to demons,");
  assert.equal(line(74), "might we not find new and");

  const seen = [];
  for (let spread = 0; spread < 4; spread++) {
    for (const base of [44, 60]) for (let i = 0; i < 15; i++) seen.push(line(base + i));
    await send(f, { type: "dialogue_continue", widgetId: uid(BOOK, 77), childIndex: -1 });
  }
  const text = seen.filter(Boolean).join(" ");
  assert.match(text, /Camerinthum Agrith-Naar Tarren Caldar Nahudu/, "the tome has the incantation, the reverse of Denath's");
  assert.match(text, /The last pages of the book have been torn out/, "and ends as captured");
  assert.equal(f.inv.getAmount(I.DEMONIC_TOME), 1, "reading keeps it");
});

// ------------------------------------------------------------------ Evil Dave

async function talkDave(t, f) {
  const npc = core.NPC.create(913, new core.Location(...DAVE_TILE));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  ticks(f, 3);
  const lines = [];
  for (let i = 0; i < 40; i++) {
    const menu = core.MultiChatboxPrompt.getPending(f.p);
    if (menu) {
      const choice = menu.options.findIndex((option) => option.startsWith("You've got to get back"));
      assert.ok(choice >= 0, `the throne room option: ${JSON.stringify(menu.options)}`);
      await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: choice + 1 });
      ticks(f, 1);
      continue;
    }
    const current = f.p.getDialogueManager().getCurrent();
    if (!current) { ticks(f, 1); if (!f.p.getDialogueManager().getCurrent()) break; continue; }
    const raw = current.getText?.();
    lines.push((Array.isArray(raw) ? raw.join(" ") : String(raw ?? "")).replace(/<br>/g, " "));
    const group = f.p.getPacketSender().getChatboxGroupId();
    await send(f, { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 });
    ticks(f, 1);
  }
  return lines;
}

test("Evil Dave hands over Eric's sigil at the throne room answer", async (t) => {
  for (const stage of [STAGE_RITUAL_DONE, STAGE_TANYA_KILLED]) {
    const f = actor(t, stage, BESIDE_DAVE);
    const lines = await talkDave(t, f);
    t.diagnostic(`stage ${stage} lines ${JSON.stringify(lines)}`);
    assert.ok(lines.some((line) => /It was Eric's sigil/.test(line)), "he offers it");
    assert.equal(f.inv.getAmount(I.DEMONIC_SIGIL), 1, `stage ${stage}: the sigil arrives`);
  }
});

test("Evil Dave on a full inventory says to free a space, and hands it over after", async (t) => {
  const f = actor(t, STAGE_TANYA_KILLED, BESIDE_DAVE);
  while (f.inv.getFreeSlots() > 0) f.inv.add(new core.Item(I.RAKE), false);
  f.inv.refreshItems();
  const lines = await talkDave(t, f);
  assert.ok(lines.some((line) => /you'll need to free some inventory space first/.test(line)), JSON.stringify(lines));
  assert.equal(f.inv.getAmount(I.DEMONIC_SIGIL), 0, "no sigil yet");

  f.inv.setItem(f.inv.getItems().findIndex((held) => held?.getId() === I.RAKE), new core.Item(-1, 0));
  f.inv.refreshItems();
  await talkDave(t, f);
  assert.equal(f.inv.getAmount(I.DEMONIC_SIGIL), 1, "with room he hands it over");
});

// Sir Prysin's ordinary canonical lost/borrow/pay menu, not a synthetic receive event.
async function prysin(t, { shadow = 130, coins = 1000, owned, storage = 'inventory', full = false } = {}) {
  core.RegionManager.loadMapFiles(3204, 3472);
  const f = actor(t, shadow, [3204, 3472, 0]);
  QuestRuntime.getRegisteredQuests().find(q => q.key === 'demon_slayer').setStage(f.p, 30);
  f.inv.adds(I.COINS, coins);
  if (owned) {
    if (storage === 'bank') { f.p.getBanks()[0] = new core.Bank(f.p).resetItems(); f.p.getBanks()[0].adds(owned, 1); }
    else if (storage === 'equipment') f.p.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(owned, 1));
    else f.inv.adds(owned, 1);
  }
  if (full) while (!f.inv.isFull()) f.inv.adds(I.LOGS, 1);
  const npc = core.NPC.create(core.NpcIdentifiers.SIR_PRYSIN, new core.Location(3205, 3472, 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  f.npc = npc;
  f.talk = async (beforeReceipt) => {
    await send(f, { type: 'npc_option', index: npc.getIndex(), clickType: 1 });
    ticks(f, 3);
    const seen = [];
    for (let i = 0; i < 30; i++) {
      const menu = core.MultiChatboxPrompt.getPending(f.p);
      if (menu) {
        const label = ["Yes, although I'm afraid I've lost Silverlight.", 'Is there any chance of me borrowing it again?', "Ok, I'll pay."].find(x => menu.options.includes(x));
        assert.ok(label, `canonical Prysin menu ${JSON.stringify(menu.options)}`);
        await send(f, { type: 'dialogue_continue', widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: menu.options.indexOf(label) + 1 });
      } else {
        const current = f.p.getDialogueManager().getCurrent();
        if (!current) break;
        const text = current.getText?.();
        const line = Array.isArray(text) ? text.join(' ') : String(text ?? '');
        seen.push(line);
        if (line.includes('May you make good use of it.') && beforeReceipt) beforeReceipt(f);
        const group = f.p.getPacketSender().getChatboxGroupId();
        await send(f, { type: 'dialogue_continue', widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 });
      }
      ticks(f, 1);
    }
    return seen;
  };
  return f;
}

test('Sir Prysin replaces post-Shadow Darklight for 1000 through the canonical menu', async t => {
  const f = await prysin(t);
  const lines = await f.talk();
  assert.ok(lines.some(x => x.includes('1000 gold pieces')));
  assert.equal(f.inv.getAmount(I.DARKLIGHT), 1);
  assert.equal(f.inv.getAmount(I.SILVERLIGHT), 0);
  assert.equal(f.inv.getAmount(I.COINS), 0);
});

test('Sir Prysin preserves pre-Shadow 500-coin Silverlight and refuses post-Shadow lower funds', async t => {
  const before = await prysin(t, { shadow: 0, coins: 500 });
  await before.talk();
  assert.equal(before.inv.getAmount(I.SILVERLIGHT), 1);
  assert.equal(before.inv.getAmount(I.DARKLIGHT), 0);
  assert.equal(before.inv.getAmount(I.COINS), 0);
  for (const coins of [0, 499, 500, 999]) {
    const f = await prysin(t, { coins });
    const lines = await f.talk();
    assert.ok(lines.some(x => x.includes("don't have that much money")), `${coins}: canonical insufficient-funds branch`);
    assert.equal(f.inv.getAmount(I.COINS), coins);
    assert.equal(f.inv.getAmount(I.DARKLIGHT), 0);
    assert.equal(f.inv.getAmount(I.SILVERLIGHT), 0);
  }
});

test('Sir Prysin refuses a full bag then allows retry without losing coins', async t => {
  const f = await prysin(t, { full: true });
  await f.talk();
  assert.equal(f.inv.getAmount(I.COINS), 1000);
  assert.equal(f.inv.getAmount(I.DARKLIGHT), 0);
  f.inv.deleteNumber(I.LOGS, 1);
  await f.talk();
  assert.equal(f.inv.getAmount(I.DARKLIGHT), 1);
  assert.equal(f.inv.getAmount(I.COINS), 0);
});

test('Sir Prysin does not sell another sword owned in inventory, equipment or bank', async t => {
  for (const owned of [I.SILVERLIGHT, I.SILVERLIGHT_2, I.DARKLIGHT, I.ARCLIGHT, I.ARCLIGHT_INACTIVE_, I.EMBERLIGHT]) {
    for (const storage of ['inventory', 'equipment', 'bank']) {
      const f = await prysin(t, { owned, storage });
      await f.talk();
      assert.equal(f.inv.getAmount(I.COINS), 1000, `${owned}/${storage}: no fee`);
      assert.equal(f.inv.getAmount(I.DARKLIGHT), owned === I.DARKLIGHT && storage === 'inventory' ? 1 : 0, `${owned}/${storage}: no copy`);
    }
  }
});

test('Sir Prysin rechecks live receipt funds, quest, actor and ownership and permits a genuinely lost replacement', async t => {
  const cases = [
    f => f.inv.deleteNumber(I.COINS, 1),
    f => QuestRuntime.getRegisteredQuests().find(q => q.key === 'demon_slayer').setStage(f.p, 29),
    f => f.p.setRegistered(false),
    f => f.p.setLocation(new core.Location(3222, 3218, 0)),
    f => f.npc.setRegistered(false),
    f => f.npc.setHitpoints(0),
    f => f.inv.adds(I.ARCLIGHT, 1),
    f => { while (!f.inv.isFull()) f.inv.adds(I.LOGS, 1); },
  ];
  for (const change of cases) {
    const f = await prysin(t);
    await f.talk(change);
    assert.equal(f.inv.getAmount(I.DARKLIGHT), 0, 'stale eligibility cannot pay/grant');
    assert.ok(f.inv.getAmount(I.COINS) >= 999, 'no receipt charge');
  }
  const f = await prysin(t, { coins: 2000 });
  await f.talk();
  await f.talk();
  assert.equal(f.inv.getAmount(I.DARKLIGHT), 1, 'repeat menu cannot duplicate');
  assert.equal(f.inv.getAmount(I.COINS), 1000);
  f.inv.deleteNumber(I.DARKLIGHT, 1); // Actual absence may be a legitimate drop/trade/loss; no entitlement history.
  await f.talk();
  assert.equal(f.inv.getAmount(I.DARKLIGHT), 1);
  assert.equal(f.inv.getAmount(I.COINS), 0);
});

test('Sir Prysin respects an upgrade deposited by the actual accepted master STASH producer, and loss after withdrawal permits reclaim', async t => {
  const Stash = require('../plugins/treasuretrails/trails/Stash.TreasureTrails');
  const locId = 29052;
  const unit = Stash.stashes().get(locId);
  assert.ok(unit, 'actual cache master outfit unit');
  for (const weapon of [I.ARCLIGHT, I.ARCLIGHT_INACTIVE_, I.EMBERLIGHT]) {
    const f = await prysin(t);
    // Prepared built-unit entitlement. Item ownership below is earned by the real accepted deposit.
    f.p.setAttribute(Stash.BUILT_ATTRIBUTE, [locId]);
    const empty = { player: f.p, itemIds: [weapon], contains: false };
    PM.emitCustomEvent('treasure-trails:stash-contains-any', empty);
    assert.equal(empty.contains, false, 'built-empty unit owns no weapon');
    assert.equal(f.p.getAttribute(Stash.STORED_ATTRIBUTE), undefined, 'query does not create storage');
    for (const req of unit.step.equipment) {
      if (req.emptySlot != null) continue;
      const id = req.group === 53 ? weapon : req.group === 23 ? I.AMULET_OF_THE_DAMNED : req.anyOf?.[0];
      assert.ok(id, `outfit requirement ${JSON.stringify(req)}`);
      f.inv.adds(id, 1);
    }
    Stash.interact({ player: f.p, objectId: locId, handled: false });
    assert.ok(f.p.getAttribute(Stash.STORED_ATTRIBUTE)?.[locId]?.includes(weapon), 'accepted stored weapon, not merely built flag');
    assert.equal(f.inv.getAmount(weapon), 0);
    const before = JSON.stringify(f.p.getAttribute(Stash.STORED_ATTRIBUTE));
    const other = { player: f.p, itemIds: [I.LOGS], contains: false };
    PM.emitCustomEvent('treasure-trails:stash-contains-any', other);
    assert.equal(other.contains, false, 'unrelated stored outfit is not matching ownership');
    assert.equal(JSON.stringify(f.p.getAttribute(Stash.STORED_ATTRIBUTE)), before, 'query is read-only');
    await f.talk();
    assert.equal(f.inv.getAmount(I.DARKLIGHT), 0);
    assert.equal(f.inv.getAmount(I.COINS), 1000);
    Stash.interact({ player: f.p, objectId: locId, handled: false });
    assert.equal(f.p.getAttribute(Stash.STORED_ATTRIBUTE)?.[locId], undefined);
    assert.equal(f.inv.getAmount(weapon), 1);
    await f.talk();
    assert.equal(f.inv.getAmount(I.DARKLIGHT), 0, 'retrieved ownership still prevents copy');
    f.inv.deleteNumber(weapon, 1);
    await f.talk();
    assert.equal(f.inv.getAmount(I.DARKLIGHT), 1, 'no historical entitlement flag');
    assert.equal(f.inv.getAmount(I.COINS), 0);
  }
});
