// Run after `yarn build`: node --test tests/small-item-options.test.cjs
// Pack options that did nothing: Configure on the Wilderness tablets, Bury on bleached, pasty and marinated bones,
// Extinguish on the lit bug lantern, and Squash on the grand seed pod. A whole world: every plugin loaded, a real Player,
// the native client packets and World.process ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("small-item-options");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const HOME = [3222, 3218, 0];
const GRAND_TREE = [2465, 3495, 0];
const SWAMP_CAVES = [3169, 9571, 0];
const INVENTORY_WIDGET = 149 << 16;
const COINS = 995;
const TABLETS = [
  [24963, "teletab_ice_plateau_warning"], [19627, "teletab_cemetery_warning"], [24251, "teletab_wildycrabs_warning"],
  [12775, "teletab_annakarl_warning"], [12776, "teletab_carrallangar_warning"], [12777, "teletab_dareeyak_warning"],
  [12778, "teletab_ghorrock_warning"],
];
/** Wiki: Bleached bones, Pasty jogre bones (17 for burnt bones in raw paste, 16 for the others), Marinated j' bones. */
const BONES = [[25422, 4.5], [3128, 17], [3129, 16], [3131, 16], [3132, 16], [3130, 18], [3133, 17]];

let core, I;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, { at = HOME, items = [], settings } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`options${actor.count = (actor.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  if (settings) p.setAttribute("settings:values", settings);
  p.setLocation(new core.Location(...HOME)); // levels can't be set in the Wilderness
  for (const skill of [core.Skill.MAGIC, core.Skill.FARMING, core.Skill.FIREMAKING]) p.getSkillManager().setLevel(skill, 99);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  p.setLocation(new core.Location(...at));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  const messages = [];
  const sender = p.getPacketSender();
  for (const name of ["sendMessage", "sendTypedMessage"]) {
    const real = sender[name].bind(sender);
    sender[name] = (...args) => { messages.push(args.at(-1)); return real(...args); };
  }
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  messages.length = 0;
  items.forEach(([id, amount = 1], slot) => p.getInventory().setItem(slot, new core.Item(id, amount)));
  const c = new ClientConnection(channel);
  c.player = p;
  let out = false;
  const logout = () => {
    if (out) return;
    out = true;
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  };
  t.after(logout);
  const turn = (ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      c.processTurnPackets();
      core.World.process();
      p.needsPlacement = false;
    }
  };
  return {
    p, c, messages, logout, turn,
    ids: () => p.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => item.getId()),
    where: () => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()],
    amount: (id) => p.getInventory().getAmount(id),
    xp: (skill) => p.getSkillManager().getExperience(core.Skill[skill]),
    level: (skill) => p.getSkillManager().getCurrentLevel(core.Skill[skill]),
    varbit: (name) => sender.getVarbit(CacheDefinitions.getVarbitId(name)),
    click: (slot, option) => {
      const itemId = p.getInventory().getItems()[slot].getId();
      const buttonNum = CacheDefinitions.getItem(itemId).inventoryActions.indexOf(option) + 1;
      return { type: "inventory_action", slot, itemId, widgetId: INVENTORY_WIDGET, option, optionIndex: buttonNum };
    },
    send: async (packets, ticks = 1) => { await c.dispatch([].concat(packets)); turn(ticks); },
    asked: () => sender.getChatboxGroupId() === 219,
    answer: (option) => MultiChatboxPrompt.handleInterfaceActionClick({ player: p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, childId: 1, action: 0, slot: option }),
  };
}

test("Configure on each Wilderness tablet turns its own warning off and on, and is remembered", async (t) => {
  for (const [id, varbit] of TABLETS) {
    const f = actor(t, { items: [[id, 5]] });
    const others = TABLETS.map(([, name]) => name).filter((name) => name !== varbit);
    await f.send(f.click(0, "Configure"));
    assert.equal(f.varbit(varbit), 1);
    assert.deepEqual(others.map(f.varbit), others.map(() => 0), "the other tablets still warn");
    assert.deepEqual(f.messages, ["You will no longer be warned before this tablet teleports you to the Wilderness."]);
    const again = actor(t, { items: [[id, 5]], settings: f.p.getAttribute("settings:values") });
    assert.equal(again.varbit(varbit), 1, "after logging in again");
    await again.send(again.click(0, "Configure"));
    assert.equal(again.varbit(varbit), 0);
    assert.deepEqual(again.messages, ["You will now be warned before this tablet teleports you to the Wilderness."]);
    assert.deepEqual([f.amount(id), again.amount(id)], [5, 5], "no tablet used");
  }
});

test("Break asks or goes as Configure left it, and a question left open can't be answered after Configure", async (t) => {
  const f = actor(t, { items: [[12776, 3]] });
  await f.send(f.click(0, "Break"));
  assert.ok(f.asked());
  await f.send(f.click(0, "Configure"));
  assert.equal(f.asked(), false, "the click closes the question");
  f.answer(1);
  f.turn(8);
  assert.deepEqual([f.where(), f.amount(12776)], [HOME, 3]);
  await f.send(f.click(0, "Break"), 8);
  assert.equal(f.amount(12776), 2, "no question: used up");
  assert.notDeepEqual(f.where(), HOME);
});

test("bleached, pasty and marinated bones are buried for the Wiki's experience, one a click", async (t) => {
  for (const [id, xp] of BONES) {
    const f = actor(t, { items: Array.from({ length: 28 }, () => [id]) });
    const start = f.xp("PRAYER");
    await f.send([f.click(0, "Bury"), f.click(0, "Bury"), f.click(1, "Bury")], 3);
    assert.equal(f.amount(id), 27, `${id}: three clicks in one tick bury one`);
    assert.equal(f.xp("PRAYER") - start, Math.floor(xp));
    assert.deepEqual(f.messages, ["You dig a hole in the ground...", "You bury the bones."]);
  }
});

test("altars take them all for the burying experience; only the bleached bones go in the Ectofuntus grinder", () => {
  for (const [itemId, xp] of BONES) {
    const request = { itemId, bone: null };
    PM.emitCustomEvent("prayer:bone", request);
    assert.equal(request.bone?.xp ?? request.bone?.experience, xp, `${itemId}`);
  }
  const { bonemealFor } = require("../plugins/skills/ectofuntus/Common.Ectofuntus");
  assert.equal(bonemealFor(25422), CacheDefinitions.getObjId("pot_bonemeal"));
  for (const [id] of BONES.slice(1)) assert.equal(bonemealFor(id), null);
  assert.equal(bonemealFor(I.BURNT_JOGRE_BONES), CacheDefinitions.getObjId("pot_bonemeal_burnt_jogre"));
});

test("the bone grinder refuses the marinated bones with the Wiki's line and they stay in the pack", async (t) => {
  for (const id of [I.MARINATED_J_BONES, I.MARINATED_J_BONES_2]) {
    const f = actor(t, { at: [3660, 3524, 1], items: [[id], [I.POT]] });
    await f.send({ type: "item_on_object", objectId: core.ObjectIdentifiers.LOADER, x: 3660, y: 3525, itemId: id, slot: 0, widgetId: INVENTORY_WIDGET }, 12);
    assert.deepEqual(f.messages, ["These bones could break the bone grinder. Perhaps I should find some different bones."]);
    assert.deepEqual(f.ids(), [id, I.POT]);
  }
});

test("buried in the Catacombs of Kourend they give back a Prayer point, as ordinary bones do", async (t) => {
  for (const id of [I.BONES, ...BONES.map(([bone]) => bone)]) {
    const f = actor(t, { at: [1666, 10050, 0], items: [[id]] });
    f.p.getSkillManager().setLevel(core.Skill.PRAYER, 70);
    f.p.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 50, true);
    await f.send(f.click(0, "Bury"), 3);
    assert.deepEqual([f.ids(), f.level("PRAYER")], [[], 51], `${id}`);
  }
});

test("a lit bug lantern goes out, in the dark too, and lights again", async (t) => {
  for (const at of [HOME, SWAMP_CAVES]) {
    const f = actor(t, { at, items: [[I.LIT_BUG_LANTERN], [I.TINDERBOX]] });
    await f.send([f.click(0, "Extinguish"), f.click(0, "Extinguish")]);
    assert.deepEqual(f.ids(), [I.UNLIT_BUG_LANTERN, I.TINDERBOX]);
    assert.deepEqual(f.messages.filter((line) => /lantern/.test(line)), ["You extinguish the lantern."]);
    PM.emitItemOnItem({ player: f.p, usedItemId: I.TINDERBOX, usedWithItemId: I.UNLIT_BUG_LANTERN, usedItem: f.p.getInventory().getItems()[1], usedWithItem: f.p.getInventory().getItems()[0], usedItemSlot: 1, usedWithItemSlot: 0, handled: false });
    assert.deepEqual(f.ids(), [I.LIT_BUG_LANTERN, I.TINDERBOX]);
  }
});

test("Squash goes to the Grand Tree for one pod and five Farming levels, however often it is clicked", async (t) => {
  for (const [pods, farming, left] of [[5, 99, 94], [1, 3, 0]]) {
    const f = actor(t, { items: [[I.GRAND_SEED_POD, pods], [COINS, 10]] });
    f.p.getSkillManager().setCurrentLevel(core.Skill.FARMING, farming, true);
    const click = f.click(0, "Squash");
    await f.send([click, click], 0);
    for (let tick = 1; tick <= 7; tick++) {
      f.turn();
      assert.deepEqual(f.where(), tick < 4 ? HOME : GRAND_TREE, `tick ${tick}`);
      await f.send([click, { type: "move", worldX: 3225, worldY: 3218, modifierFlags: 0 }, click], 0);
    }
    assert.equal(f.amount(I.GRAND_SEED_POD), pods - 1);
    assert.equal(f.level("FARMING"), left);
    assert.deepEqual(f.messages.filter((line) => /seed pod/i.test(line)), []);
    f.turn(3);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false, "free again");
  }
});

test("Squash works to level 30 Wilderness, not deeper or under a teleblock, and a logout still costs the one pod", async (t) => {
  for (const [y, level, goes] of [[3752, 30, true], [3760, 31, false]]) {
    const f = actor(t, { at: [3100, y, 0], items: [[I.GRAND_SEED_POD, 2]] });
    f.turn(2);
    assert.equal(f.p.getWildernessLevel(), level);
    if (goes) {
      f.p.getCombat().getTeleblockTimer().start(100);
      await f.send(f.click(0, "Squash"), 8);
      assert.deepEqual([f.where(), f.amount(I.GRAND_SEED_POD), f.level("FARMING")], [[3100, y, 0], 2, 99], "teleblocked");
      f.p.getCombat().getTeleblockTimer().stop();
    }
    await f.send(f.click(0, "Squash"), 9);
    assert.deepEqual([f.where(), f.amount(I.GRAND_SEED_POD), f.level("FARMING")], goes ? [GRAND_TREE, 1, 94] : [[3100, y, 0], 2, 99]);
  }
  const f = actor(t, { items: [[I.GRAND_SEED_POD, 2]] });
  await f.send(f.click(0, "Squash"), 2);
  f.logout();
  f.turn(8);
  assert.deepEqual([f.amount(I.GRAND_SEED_POD), f.level("FARMING")], [1, 94]);
});
