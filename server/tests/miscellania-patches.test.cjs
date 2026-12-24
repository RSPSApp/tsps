// Run after `yarn build`: node --test tests/miscellania-patches.test.cjs
//
// Raking, watering and composting for Miscellania's approval (OSRS Wiki: Flax (Miscellania) revid 15372975, Herbs
// (Miscellania) 15232676, Weedy patch 15232677, Dry patch 15202368, Barren patch 15359654).
// Real Player, PlayerSession and ClientConnection, every plugin, the real map; clicks are the client's packets.
// No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ENOUGH, OLD_FASHIONED, NOTHING, STATE_ATTRIBUTE, rakeChance } = require("../plugins/world/ManagingMiscellania.plugin")._test.Patches;

const SUPPORT = 90, COMPLETE = 100, ROYAL_TROUBLE_COMPLETE = 30;
/** Loc, a tile of it, a tile beside it, and its varbit. */
const FLAX = { id: 15079, at: [2527, 3852], from: [2528, 3852], varbit: 2138 };
const HERBS = { id: 15084, at: [2526, 3848], from: [2525, 3848], varbit: 2139 };
const WEEDY = { id: 15067, at: [2581, 3862], from: [2580, 3862], varbit: 2135 };
const DRY = { id: 15071, at: [2577, 3858], from: [2576, 3858], varbit: 2136 };
const BARREN = { id: 15074, at: [2579, 3866], from: [2578, 3866], varbit: 2137 };
/** Said by EtceteriaQueensLand.plugin.js. */
const QUEENS_FARM = "Hey! This is the Queen's farm. You'll need her approval to make use of it.";
const RAKE_ANIMATION = 2273, WATER_ANIMATION = 2293, COMPOST_ANIMATION = 2283;
const FADE = 50;
let core, I;
let next = 1;
const random = Math.random;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const x of [2500, 2560, 2620]) for (const y of [3840, 3900]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const approval = (f) => {
  const request = { player: f.player, value: null };
  PM.emitCustomEvent("miscellania:get-approval", request);
  return request.value;
};

function actor(t, patch, { stage = COMPLETE, royalTrouble = true, value = 60, farming = 99, items = [] } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("tender" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  PlayerSave.applyAttributeDefaults(player);
  player.setAttribute("quest.throne_of_miscellania.stage", stage);
  if (royalTrouble) player.setAttribute("quest.royal_trouble.stage", ROYAL_TROUBLE_COMPLETE);
  player.setLocation(new core.Location(...patch.from, 0));
  player.needsPlacement = false;
  player.getSkillManager().setMaxLevels(core.Skill.FARMING, farming, false);
  player.getSkillManager().setCurrentLevels(core.Skill.FARMING, farming, false);
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  player.setRegistered(true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitCustomEvent("miscellania:set-approval", { player, value });
  for (const [name, amount = 1] of items) for (let i = 0; i < amount; i++) player.getInventory().add(new core.Item(I[name], 1));
  const shown = [], messages = [], boxes = [];
  const animate = player.performAnimation.bind(player);
  player.performAnimation = (animation) => { shown.push(animation.getId()); return animate(animation); };
  const message = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { if (!/music track/.test(text)) messages.push(text); return message(text, ...rest); };
  const manager = player.getDialogueManager();
  const say = manager.startDialogues.bind(manager);
  manager.startDialogues = (chain, ...rest) => { boxes.push(...[...chain.getDialogues().values()].map((box) => box.getText())); return say(chain, ...rest); };
  t.after(() => {
    Math.random = random;
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  const f = { player, connection, shown, messages, boxes, inv: player.getInventory() };
  ticks(f, 2);
  shown.length = messages.length = boxes.length = 0;
  return f;
}

function ticks(f, count) {
  for (let i = 0; i < count; i++) {
    f.connection.processTurnPackets();
    core.World.process();
  }
}
const steps = (f, patch) => f.player.getPacketSender().getVarbit(patch.varbit);
/** With its tenths. */
const xp = (f) => f.player.getSkillManager().skills.experience[core.Skill.FARMING.getIndex()];
const clickRake = (f, patch) => f.connection.dispatch([{ type: "object_option", id: patch.id, x: patch.at[0], y: patch.at[1], clickType: 1 }]);
function use(f, patch, item) {
  const slot = f.inv.getItems().findIndex((held) => held?.getId() === I[item]);
  assert.ok(slot >= 0, `${item} held`);
  return f.connection.dispatch([{ type: "item_on_object", itemId: I[item], itemSlot: slot, slot, objectId: patch.id, id: patch.id, x: patch.at[0], y: patch.at[1] }]);
}

for (const [name, patch] of Object.entries({ FLAX, HERBS, WEEDY })) {
  test(`${name}: three weeds, each a weed in the pack, 0.1 experience and +1 approval, then nothing to rake`, async (t) => {
    const f = actor(t, patch, { items: [["RAKE"]] });
    const before = xp(f);
    await clickRake(f, patch);
    Math.random = () => 0;
    ticks(f, 20);
    Math.random = random;
    assert.equal(steps(f, patch), 3);
    assert.equal(f.inv.getAmount(I.WEEDS), 3);
    assert.equal(approval(f), 63);
    assert.ok(Math.abs(xp(f) - before - 0.3) < 0.001, `${xp(f) - before} experience`);
    assert.deepEqual(f.shown.filter((id) => id === RAKE_ANIMATION).length, 3, "a swing a weed");
    const raked = core.ObjectDefinition.forPlayer(patch.id, f.player);
    assert.ok(!raked.getInteractions()?.some((option) => option === "Rake"), "no Rake left");
  });
}

test("a missed swing is tried again four ticks later", async (t) => {
  const f = actor(t, FLAX, { farming: 50, items: [["RAKE"]] });
  await clickRake(f, FLAX);
  Math.random = () => 0.9999;
  const swings = [];
  for (let i = 0; i < 16; i++) { ticks(f, 1); if (f.shown.length) { swings.push(i); f.shown.length = 0; } }
  assert.equal(steps(f, FLAX), 0);
  assert.ok(swings.length >= 3);
  for (let i = 1; i < swings.length; i++) assert.equal(swings[i] - swings[i - 1], 4);
});

test("the Wiki's odds: 64 in 256 at level 1 to 255 at 99", () => {
  assert.equal(rakeChance(1), 65 / 256);
  assert.equal(rakeChance(99), 1);
});

test("the rake used on the patch rakes it; without one, or below level 10, it doesn't", async (t) => {
  const used = actor(t, HERBS, { items: [["RAKE"]] });
  await use(used, HERBS, "RAKE");
  Math.random = () => 0;
  ticks(used, 20);
  Math.random = random;
  assert.equal(steps(used, HERBS), 3);
  for (const [options, line] of [
    [{}, "You need a rake to weed a farming patch."],
    [{ farming: 9, items: [["RAKE"]] }, "You need level 10 Farming."],
  ]) {
    const f = actor(t, FLAX, options);
    await clickRake(f, FLAX);
    ticks(f, 12);
    assert.deepEqual(f.messages, [line]);
    assert.equal(steps(f, FLAX), 0);
    assert.equal(approval(f), 60);
  }
});

test("walking off stops the rake", async (t) => {
  const f = actor(t, FLAX, { items: [["RAKE"]] });
  await clickRake(f, FLAX);
  ticks(f, 1);
  f.player.moveTo(new core.Location(2520, 3850, 0));
  Math.random = () => 0;
  ticks(f, 12);
  Math.random = random;
  assert.equal(steps(f, FLAX), 0);
});

test("during Throne of Miscellania a weed counts once, by the quest", async (t) => {
  const f = actor(t, FLAX, { stage: SUPPORT, royalTrouble: false, items: [["RAKE"]] });
  await clickRake(f, FLAX);
  Math.random = () => 0;
  ticks(f, 20);
  Math.random = random;
  assert.equal(steps(f, FLAX), 3);
  assert.equal(approval(f), 63);
});

test("the dry patch takes two waterings, a charge each", async (t) => {
  const f = actor(t, DRY, { items: [["WATERING_CAN_3_"]] });
  const names = [];
  for (const wanted of [1, 2, 2]) {
    const slot = f.inv.getItems().findIndex((held) => /^Watering can/.test(core.CacheDefinitions.getItem(held?.getId() ?? -1)?.name ?? ""));
    const itemId = f.inv.getItems()[slot].getId();
    await f.connection.dispatch([{ type: "item_on_object", itemId, itemSlot: slot, slot, objectId: DRY.id, id: DRY.id, x: DRY.at[0], y: DRY.at[1] }]);
    ticks(f, 3);
    assert.equal(steps(f, DRY), wanted);
    names.push(core.CacheDefinitions.getItem(f.inv.getItems()[slot].getId()).name);
  }
  const start = Number(core.CacheDefinitions.getItem(I.WATERING_CAN_3_).name.match(/\d/)[0]);
  assert.deepEqual(names, [start - 1, start - 2, start - 2].map((left) => left ? `Watering can(${left})` : "Watering can"));
  assert.equal(approval(f), 62);
  assert.equal(f.messages.at(-1), NOTHING);
  assert.deepEqual(f.shown, [WATER_ANIMATION, WATER_ANIMATION]);
});

test("an empty can waters nothing", async (t) => {
  const f = actor(t, DRY, { items: [["WATERING_CAN"]] });
  await use(f, DRY, "WATERING_CAN");
  ticks(f, 3);
  assert.equal(steps(f, DRY), 0);
  assert.deepEqual(f.messages, ["Your can is empty."]);
});

test("the barren patch takes compost or supercompost and gives the bucket back; ultracompost does nothing", async (t) => {
  for (const [item, takes] of [["COMPOST", true], ["SUPERCOMPOST", true], ["ULTRACOMPOST", false]]) {
    const f = actor(t, BARREN, { items: [[item, 2]] });
    await use(f, BARREN, item);
    ticks(f, 5);
    assert.equal(steps(f, BARREN), takes ? 1 : 0, item);
    assert.equal(f.inv.getAmount(I[item]), takes ? 1 : 2);
    assert.equal(f.inv.getAmount(I.BUCKET), takes ? 1 : 0);
    assert.equal(approval(f), takes ? 61 : 60);
    if (takes) assert.deepEqual(f.shown, [COMPOST_ANIMATION]);
    await use(f, BARREN, item);
    ticks(f, 5);
    assert.equal(f.inv.getAmount(I[item]), takes ? 1 : 2, "nothing more is used");
    assert.equal(f.messages.at(-1), NOTHING);
  }
});

test("Fertile Soil on the barren patch: the player would rather compost it the old-fashioned way", async (t) => {
  const f = actor(t, BARREN);
  const spell = core.CacheDefinitions.getSpellByName("Fertile Soil");
  await f.connection.dispatch([{ type: "spell_on_object", objectId: BARREN.id, x: BARREN.at[0], y: BARREN.at[1], spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId }]);
  ticks(f, 3);
  assert.deepEqual(f.boxes, [OLD_FASHIONED]);
  assert.equal(steps(f, BARREN), 0);
});

test("Etceteria's patches are the Queen's before Royal Trouble", async (t) => {
  for (const [patch, item, act] of [
    [WEEDY, "RAKE", (f) => clickRake(f, WEEDY)], [DRY, "WATERING_CAN_3_", (f) => use(f, DRY, "WATERING_CAN_3_")], [BARREN, "COMPOST", (f) => use(f, BARREN, "COMPOST")],
  ]) {
    const f = actor(t, patch, { royalTrouble: false, items: [[item]] });
    await act(f);
    ticks(f, 8);
    assert.deepEqual(f.boxes, [QUEENS_FARM]);
    assert.equal(steps(f, patch), 0);
    assert.equal(f.inv.getAmount(I[item]), 1);
    assert.equal(approval(f), 60);
  }
});

test("at full approval the subjects refuse, and raking stops when it gets there", async (t) => {
  for (const [patch, item, act] of [
    [FLAX, "RAKE", (f) => clickRake(f, FLAX)], [DRY, "WATERING_CAN_3_", (f) => use(f, DRY, "WATERING_CAN_3_")], [BARREN, "COMPOST", (f) => use(f, BARREN, "COMPOST")],
  ]) {
    const f = actor(t, patch, { value: 127, items: [[item]] });
    await act(f);
    ticks(f, 8);
    assert.deepEqual(f.boxes, [ENOUGH]);
    assert.equal(steps(f, patch), 0);
  }
  const f = actor(t, FLAX, { value: 126, items: [["RAKE"]] });
  await clickRake(f, FLAX);
  Math.random = () => 0;
  ticks(f, 20);
  Math.random = random;
  assert.equal(approval(f), 127);
  assert.equal(steps(f, FLAX), 1);
});

test("each patch falls back a step every 50 ticks", async (t) => {
  const f = actor(t, DRY, { items: [["WATERING_CAN_3_"]] });
  await use(f, DRY, "WATERING_CAN_3_");
  ticks(f, 1);
  assert.equal(steps(f, DRY), 1);
  ticks(f, FADE - 3);
  assert.equal(steps(f, DRY), 1);
  ticks(f, 4);
  assert.equal(steps(f, DRY), 0);
  // Away from the islands a patch still falls back, but nothing is drawn there.
  await use(f, DRY, "WATERING_CAN_2_");
  ticks(f, 1);
  assert.equal(steps(f, DRY), 1);
  f.player.moveTo(new core.Location(3222, 3218, 0));
  const drawn = [];
  const sendObject = f.player.getPacketSender().sendObject;
  f.player.getPacketSender().sendObject = function (object, ...rest) { if (object?.getId?.() === DRY.id) drawn.push(object); return sendObject.call(this, object, ...rest); };
  ticks(f, FADE + 1);
  assert.equal(steps(f, DRY), 0);
  assert.equal(drawn.length, 0);
  const raker = actor(t, FLAX, { items: [["RAKE"]] });
  await clickRake(raker, FLAX);
  Math.random = () => 0;
  ticks(raker, 16);
  Math.random = random;
  assert.equal(steps(raker, FLAX), 3);
  ticks(raker, FADE);
  assert.equal(steps(raker, FLAX), 2);
  ticks(raker, 2 * FADE);
  assert.equal(steps(raker, FLAX), 0);
});

test("a login counts the time away, and weeds that had started growing back are fully grown (Wiki)", (t) => {
  const f = actor(t, FLAX);
  const now = Date.now();
  t.mock.method(Date, "now", () => now); // a slow machine must not age the patches
  const ago = (seconds) => now - seconds * 1000;
  const login = (state) => { f.player.setAttribute(STATE_ATTRIBUTE, state); PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() }); };
  login({ 15079: [3, ago(10)], 15084: [2, ago(10)], 15071: [2, ago(35)], 15074: [1, ago(10)] });
  assert.deepEqual([FLAX, HERBS, DRY, BARREN].map((patch) => steps(f, patch)), [3, 0, 1, 1]);
  login({ 15079: [3, ago(40)], 15071: [2, ago(70)], 15074: [1, ago(31)] });
  assert.deepEqual([FLAX, HERBS, DRY, BARREN].map((patch) => steps(f, patch)), [0, 0, 0, 0]);
});

test("a login only waits out what is left of the 30 seconds", (t) => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  const f = actor(t, DRY);
  const ago = (seconds) => now - seconds * 1000;
  f.player.setAttribute(STATE_ATTRIBUTE, { 15071: [2, ago(35)], 15074: [1, ago(25)], 15079: [3, ago(0)] });
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const seen = () => [DRY, BARREN, FLAX].map((patch) => steps(f, patch));
  assert.deepEqual(seen(), [1, 1, 3]);
  ticks(f, 8);
  assert.deepEqual(seen(), [1, 1, 3], "5 seconds are 9 ticks");
  ticks(f, 2);
  assert.deepEqual(seen(), [1, 0, 3]);
  ticks(f, 30);
  assert.deepEqual(seen(), [1, 0, 3], "25 seconds are 42 ticks");
  ticks(f, 4);
  assert.deepEqual(seen(), [0, 0, 3]);
  ticks(f, 8);
  assert.deepEqual(seen(), [0, 0, 2]);
});

test("the island's own subject says Thanks! for each step that counts", async (t) => {
  for (const [patch, item, id] of [[FLAX, "RAKE", 3656], [BARREN, "COMPOST", 3659]]) {
    const f = actor(t, patch, { items: [[item]] });
    const keeper = core.NPC.create(id, new core.Location(...patch.from, 0));
    core.World.getNpcs().add(keeper);
    t.after(() => { if (keeper.isRegistered()) core.World.getNpcs().remove(keeper); });
    const said = [];
    keeper.forceChat = (text) => { said.push(text); };
    f.player.getLocalNpcs = () => [keeper]; // no client was sent the NPCs in view
    await use(f, patch, item);
    Math.random = () => 0;
    ticks(f, 20);
    Math.random = random;
    assert.deepEqual(said, Array(steps(f, patch)).fill("Thanks!"), keeper.getDefinition().getName());
    assert.ok(said.length > 0);
  }
});

test("a relog keeps a patch's work, through the save file's own format", async (t) => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  const f = actor(t, BARREN, { items: [["COMPOST"]] });
  await use(f, BARREN, "COMPOST");
  ticks(f, 5);
  assert.equal(steps(f, BARREN), 1);
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  const save = codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec)));
  const back = actor(t, BARREN);
  assert.equal(steps(back, BARREN), 0);
  save.applyToPlayer(back.player);
  PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
  assert.equal(steps(back, BARREN), 1);
});

test("a full pack loses the weed but keeps the work", async (t) => {
  const f = actor(t, HERBS, { items: [["RAKE"], ["BUCKET", 27]] });
  await clickRake(f, HERBS);
  Math.random = () => 0;
  ticks(f, 20);
  Math.random = random;
  assert.equal(steps(f, HERBS), 3);
  assert.equal(f.inv.getAmount(I.WEEDS), 0);
  assert.equal(approval(f), 63);
});
