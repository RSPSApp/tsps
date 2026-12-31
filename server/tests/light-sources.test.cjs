// Run after `yarn build`: node --test tests/light-sources.test.cjs
//
// Lighting a light source with a tinderbox (#2546; OSRS Wiki: Light sources, and each item's page).
// Unlit -> lit, Firemaking level: unlit torch 1, candle 1, white and black candle lanterns 4, bug lantern 33,
// emerald lantern 49, mining helmet 65 (unlit 5014 -> lit 5013; the Wiki's "Unlit" and "Lit" versions). Item
// ids are the cache's. The oil lamp, oil lantern, bullseye lantern and sapphire lantern already light through
// OilLights.plugin.js and the black candle through Merlin's Crystal; they are controls here.
// Captured (rsprox 70 tick 1626 and 75 tick 11666, rev 227): the torch is lit by the tinderbox (590) on the
// unlit torch (596) with the game message "You light your torch.", the slot becoming 594 in the same tick,
// and no sequence or sound. NO capture of any other LightSources item was found (rsprox 1694, 1633, 392 and
// 2902 decoded: braziers and fires only), so the others get no message and no animation, and the level refusal's
// wording is OilLights' (uncaptured). The oil, bullseye and sapphire lanterns' light and Extinguish lines are
// captured; their tests are at the end of this file.
// Native fixture: the click goes through ClientConnection.dispatch as the decoded "inventory_use_on" packet.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
// This fixture does not exercise bots or their writable object-index cache.
const priorBots = process.env.DISABLE_PLAYER_BOTS;
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const Diaries = require("../plugins/achievements/diaries/Data.AchievementDiaries");
const DiaryProgress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");

const HOME = [3222, 3218];
const LUMBRIDGE_BASEMENT = [3212, 9620];
const HELMET_TASK = "light-your-mining-helmet-in-the-lumbridge-castle";
let core;
let next = 1000;

let started = false;
before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  started = true;
  PM.emitServerStartup({});
});
// The file starts the server's plugins, so it ends them the way the server does.
after(() => {
  try { if (started) PM.emitServerShutdown({}); }
  finally {
    if (priorBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = priorBots;
  }
});

function actor(t, firemaking = 99, at = HOME) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  // Register cleanup before the actor is made active, including setup failures.
  t.after(() => {
    if (p.isRegistered()) PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  p.setIndex(next++);
  p.setUsername("light" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(at[0], at[1], 0));
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevels(core.Skill.FIREMAKING, 99, false).setCurrentLevels(core.Skill.FIREMAKING, firemaking, false);
  const messages = [];
  const animations = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => { messages.push(message); return p.getPacketSender(); });
  t.mock.method(p, "performAnimation", (animation) => { animations.push(animation); });
  const c = new ClientConnection(channel);
  c.player = p;
  return { p, c, inv: p.getInventory(), messages, animations };
}

async function useOn(f, slot, targetSlot) {
  await f.c.dispatch([{
    type: "inventory_use_on", slot, itemId: f.inv.getItems()[slot].getId(),
    target: { kind: "inventory", slot: targetSlot, itemId: f.inv.getItems()[targetSlot].getId() },
  }]);
  f.c.processTurnPackets();
}

const item = (id) => new core.Item(id, 1);
const idAt = (f, slot) => f.inv.getItems()[slot].getId();
/** Everything carried, as ids, in slot order. */
const carried = (f) => f.inv.getItems().filter((held) => held && held.getId() > 0).map((held) => held.getId());

/** [name, unlit id, lit id, Firemaking level]. Built at load from the id table, which needs no running server. */
const LIGHTS = [
  ["unlit torch", I.UNLIT_TORCH, I.LIT_TORCH, 1],
  ["candle", I.CANDLE, I.LIT_CANDLE, 1],
  ["white candle lantern", I.CANDLE_LANTERN, I.CANDLE_LANTERN_3, 4],
  ["black candle lantern", I.CANDLE_LANTERN_4, I.CANDLE_LANTERN_6, 4],
  ["bug lantern", I.UNLIT_BUG_LANTERN, I.LIT_BUG_LANTERN, 33],
  ["emerald lantern", I.EMERALD_LANTERN, I.EMERALD_LANTERN_2, 49],
  ["mining helmet", I.MINING_HELMET_2, I.MINING_HELMET, 65],
];
/** Already lighting before this change; controls. */
const CONTROLS = [
  ["oil lamp", I.OIL_LAMP, I.OIL_LAMP_3, 12],
  ["oil lantern", I.OIL_LANTERN, I.OIL_LANTERN_3, 26],
  ["bullseye lantern", I.BULLSEYE_LANTERN, I.BULLSEYE_LANTERN_3, 49],
  ["sapphire lantern", I.SAPPHIRE_LANTERN_2, I.SAPPHIRE_LANTERN_3, 49],
];

test("the cache agrees which id of each pair is the lit one: a lit torch and a lit candle can be extinguished, the unlit cannot", () => {
  const ops = (id) => core.CacheDefinitions.getItem(id)?.inventoryActions ?? [];
  for (const [label, unlit, lit] of [["torch", I.UNLIT_TORCH, I.LIT_TORCH], ["candle", I.CANDLE, I.LIT_CANDLE]]) {
    assert.ok(ops(lit).includes("Extinguish"), `${label}: the lit id has Extinguish`);
    assert.ok(!ops(unlit).includes("Extinguish"), `${label}: the unlit id has not`);
  }
  // The helmet: only the lit one can be put out (a helmet lit outside the Lumbridge basement must be
  // extinguishable to earn the diary task there).
  assert.ok(ops(I.MINING_HELMET).includes("Extinguish"), "the lit helmet (5013) has Extinguish");
  assert.ok(!ops(I.MINING_HELMET_2).includes("Extinguish"), "the unlit helmet (5014) has not");
  for (const [label, unlit, lit] of [...LIGHTS, ...CONTROLS]) assert.notEqual(unlit, lit, label);
});

for (const [label, unlit, lit, level] of [...LIGHTS, ...CONTROLS]) {
  test(`${label}: a tinderbox lights it at Firemaking ${level}, whichever is used on the other`, async (t) => {
    for (const tinderboxFirst of [true, false]) {
      const f = actor(t, level);
      f.inv.setItem(0, item(unlit));
      f.inv.setItem(1, item(I.TINDERBOX));
      if (tinderboxFirst) await useOn(f, 1, 0); else await useOn(f, 0, 1);
      assert.deepEqual(carried(f), [lit, I.TINDERBOX], `${label}: lit, tinderbox kept (${tinderboxFirst ? "tinderbox on it" : "it on the tinderbox"})`);
    }
  });

  test(`${label}: one level short, nothing is lit and the player is told`, async (t) => {
    if (level === 1) return;
    const f = actor(t, level - 1);
    f.inv.setItem(0, item(unlit));
    f.inv.setItem(1, item(I.TINDERBOX));
    await useOn(f, 1, 0);
    assert.deepEqual(carried(f), [unlit, I.TINDERBOX], "still unlit");
    assert.ok(f.messages.length > 0, "told why");
  });

  test(`${label}: a lit one stays as it is`, async (t) => {
    const f = actor(t, 99);
    f.inv.setItem(0, item(lit));
    f.inv.setItem(1, item(I.TINDERBOX));
    await useOn(f, 1, 0);
    assert.deepEqual(carried(f), [lit, I.TINDERBOX]);
  });
}

test("as captured (rsprox 70, 75): the torch says 'You light your torch.' and plays no animation", async (t) => {
  const f = actor(t, 1);
  f.inv.setItem(0, item(I.UNLIT_TORCH));
  f.inv.setItem(1, item(I.TINDERBOX));
  await useOn(f, 1, 0);
  assert.deepEqual(carried(f), [I.LIT_TORCH, I.TINDERBOX]);
  assert.deepEqual(f.messages, ["You light your torch."]);
  assert.deepEqual(f.animations, [], "no sequence in the capture");
});

// Normal rev 243, 4b29f33195f343a0b0a137c2eaa27ca3 t4231 and 74b6bd54ebee49be8aee0af17ef042e6 t1369.
test("lighting an emerald lantern gives one game message and sound 3226", async (t) => {
  const f = actor(t, 49);
  const sender = f.p.getPacketSender();
  const typed = t.mock.method(sender, "sendTypedMessage");
  const sound = t.mock.method(sender, "sendSound");
  f.inv.setItem(8, item(I.EMERALD_LANTERN));
  f.inv.setItem(15, item(I.TINDERBOX));
  await useOn(f, 15, 8);
  assert.equal(idAt(f, 8), I.EMERALD_LANTERN_2);
  assert.equal(idAt(f, 15), I.TINDERBOX);
  assert.deepEqual(f.messages, ["You light the lantern."]);
  assert.equal(typed.mock.callCount(), 0);
  assert.deepEqual(sound.mock.calls.map(call => call.arguments[0]), [3226]);
});

// rsprox local 1000134 t438/t585/t780/t1144, 1000135 t221, 1000140 t763 (rev 226): tinderbox on the unlit
// white candle lantern (4529) -> slot becomes 4531, spam "You light the lantern." and synth 3226, same tick.
test("as captured: a candle lantern says 'You light the lantern.' as spam and plays synth 3226", async (t) => {
  // White as captured; black (not captured) is lit the same way.
  for (const [unlit, lit] of [[I.CANDLE_LANTERN, I.CANDLE_LANTERN_3], [I.CANDLE_LANTERN_4, I.CANDLE_LANTERN_6]]) {
    const f = actor(t, 4);
    const typed = [];
    const sounds = [];
    const sender = f.p.getPacketSender();
    t.mock.method(sender, "sendTypedMessage", (type, message) => { typed.push([type, message]); return sender; });
    t.mock.method(sender, "sendSound", (id) => { sounds.push(id); return sender; });
    f.inv.setItem(0, item(unlit));
    f.inv.setItem(1, item(I.TINDERBOX));
    await useOn(f, 1, 0);
    assert.deepEqual(carried(f), [lit, I.TINDERBOX]);
    assert.deepEqual(typed, [[core.ChatType.SPAM, "You light the lantern."]]);
    assert.deepEqual(sounds, [3226]);
    assert.deepEqual(f.animations, [], "no sequence in the capture");
  }

  // Below 4 Firemaking it stays unlit: no line, no sound.
  const low = actor(t, 3);
  const lowTyped = [];
  const lowSounds = [];
  const lowSender = low.p.getPacketSender();
  t.mock.method(lowSender, "sendTypedMessage", (type, message) => { lowTyped.push(message); return lowSender; });
  t.mock.method(lowSender, "sendSound", (id) => { lowSounds.push(id); return lowSender; });
  low.inv.setItem(0, item(I.CANDLE_LANTERN));
  low.inv.setItem(1, item(I.TINDERBOX));
  await useOn(low, 1, 0);
  assert.deepEqual(carried(low), [I.CANDLE_LANTERN, I.TINDERBOX]);
  assert.deepEqual([lowTyped, lowSounds], [[], []]);
});

test("the other new lights play no animation either (none captured, none invented)", async (t) => {
  for (const [label, unlit, , level] of LIGHTS.slice(1)) {
    const f = actor(t, level);
    f.inv.setItem(0, item(unlit));
    f.inv.setItem(1, item(I.TINDERBOX));
    await useOn(f, 1, 0);
    assert.deepEqual(f.animations, [], label);
  }
});

// Merlin's Crystal capture MerlinsCrystal.bin tick 1937: the lit candle in the unlit one's slot, no message.
test("the black candle is lit by Merlin's Crystal's own handler: one candle, one lit candle, in its slot, no message", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, item(I.BLACK_CANDLE));
  f.inv.setItem(1, item(I.TINDERBOX));
  await useOn(f, 1, 0);
  assert.deepEqual(carried(f), [I.LIT_BLACK_CANDLE, I.TINDERBOX]);
  assert.equal(f.messages.some((text) => /black candle/i.test(String(text))), false);
});

test("the same instance is lit, so a preset torch stays preset", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, item(I.UNLIT_TORCH).setMetaValue(core.Item.PRESET_META, true));
  f.inv.setItem(1, item(I.TINDERBOX));
  await useOn(f, 1, 0);
  assert.equal(idAt(f, 0), I.LIT_TORCH);
  assert.equal(f.inv.getItems()[0].isPresetItem(), true, "the marks came along");
});

test("a preset mining helmet stays preset when lit, and only the clicked of two is lit", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, item(I.MINING_HELMET_2));
  f.inv.setItem(1, item(I.MINING_HELMET_2).setMetaValue(core.Item.PRESET_META, true));
  f.inv.setItem(2, item(I.TINDERBOX));
  await useOn(f, 2, 1);
  assert.deepEqual([idAt(f, 0), idAt(f, 1)], [I.MINING_HELMET_2, I.MINING_HELMET], "the second, the clicked one");
  assert.equal(f.inv.getItems()[1].isPresetItem(), true);
});

test("only the clicked item is lit when several unlit ones are carried", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, item(I.UNLIT_TORCH));
  f.inv.setItem(1, item(I.UNLIT_TORCH));
  f.inv.setItem(2, item(I.TINDERBOX));
  await useOn(f, 2, 1);
  assert.deepEqual([idAt(f, 0), idAt(f, 1)], [I.UNLIT_TORCH, I.LIT_TORCH]);
});

test("things that are not light sources are left alone: an empty candle lantern, an empty oil lamp", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, item(I.EMPTY_CANDLE_LANTERN));
  f.inv.setItem(1, item(I.TINDERBOX));
  await useOn(f, 1, 0);
  assert.deepEqual(carried(f), [I.EMPTY_CANDLE_LANTERN, I.TINDERBOX], "no candle in it");
  f.inv.setItem(0, item(I.EMPTY_OIL_LAMP));
  await useOn(f, 1, 0);
  assert.deepEqual(carried(f), [I.EMPTY_OIL_LAMP, I.TINDERBOX], "no oil in it");
});

test("Lumbridge diary: lighting the unlit mining helmet in the castle basement credits the task", async (t) => {
  const f = actor(t, 65, LUMBRIDGE_BASEMENT);
  const diary = Diaries.BY_KEY.get("lumbridge");
  f.inv.setItem(0, item(I.MINING_HELMET_2));
  f.inv.setItem(1, item(I.TINDERBOX));
  assert.equal(DiaryProgress.doneTasks(f.p, diary).has(HELMET_TASK), false, "not yet");
  await useOn(f, 1, 0);
  assert.equal(idAt(f, 0), I.MINING_HELMET, "lit");
  assert.equal(DiaryProgress.doneTasks(f.p, diary).has(HELMET_TASK), true);
});

// rsprox 1843 tick 5193; 910365 ticks 16998-17001, 17118-17121, 17130-17133 and 17141-17144; 910228 tick 17195.
test("the mining helmet's light, Extinguish and level refusal are live's: spam lines, synth 3226 only when lit, no sequence", async (t) => {
  const listen = (f) => {
    const sender = f.p.getPacketSender(), typed = [], sounds = [];
    t.mock.method(sender, "sendTypedMessage", (type, message) => { typed.push([type, message]); return sender; });
    t.mock.method(sender, "sendSoundEffect", (id) => { sounds.push(id); return sender; });
    return { typed, sounds };
  };
  const f = actor(t, 65);
  const heard = listen(f);
  f.inv.setItem(0, item(I.MINING_HELMET_2));
  f.inv.setItem(1, item(I.TINDERBOX));
  await useOn(f, 1, 0);
  assert.equal(idAt(f, 0), I.MINING_HELMET);
  assert.deepEqual(heard, { typed: [[core.ChatType.SPAM, "You light the helmet's lamp."]], sounds: [3226] });
  heard.typed.length = heard.sounds.length = 0;
  await extinguish(f, 0);
  assert.equal(idAt(f, 0), I.MINING_HELMET_2);
  assert.deepEqual(heard, { typed: [[core.ChatType.SPAM, "You extinguish the helmet."]], sounds: [] });
  assert.deepEqual(f.messages, [], "no game message for either");
  assert.equal(f.animations.length, 0);

  const low = actor(t, 64);
  const lowHeard = listen(low);
  low.inv.setItem(0, item(I.MINING_HELMET_2));
  low.inv.setItem(1, item(I.TINDERBOX));
  await useOn(low, 1, 0);
  assert.equal(idAt(low, 0), I.MINING_HELMET_2);
  assert.deepEqual(low.messages, ["You need a Firemaking level of 65 to light a mining helmet."]);
  assert.deepEqual(lowHeard, { typed: [], sounds: [] });
});

test("Lumbridge diary: lighting it elsewhere, or touching the lit helmet in the basement, credits nothing", async (t) => {
  const diary = Diaries.BY_KEY.get("lumbridge");
  const away = actor(t, 65, HOME);
  away.inv.setItem(0, item(I.MINING_HELMET_2));
  away.inv.setItem(1, item(I.TINDERBOX));
  await useOn(away, 1, 0);
  assert.equal(idAt(away, 0), I.MINING_HELMET);
  assert.equal(DiaryProgress.doneTasks(away.p, diary).has(HELMET_TASK), false, "not in the basement");
  const lit = actor(t, 99, LUMBRIDGE_BASEMENT);
  lit.inv.setItem(0, item(I.MINING_HELMET));
  lit.inv.setItem(1, item(I.TINDERBOX));
  await useOn(lit, 1, 0);
  assert.equal(idAt(lit, 0), I.MINING_HELMET, "a lit helmet is not put out by a tinderbox");
  assert.equal(DiaryProgress.doneTasks(lit.p, diary).has(HELMET_TASK), false, "nothing was lit");
});

const extinguish = async (f, slot) => {
  await f.c.dispatch([{ type: "inventory_action", slot, itemId: f.inv.getItems()[slot].getId(), widgetId: 3214, option: "Extinguish" }]);
  f.c.processTurnPackets();
};

test("a lit mining helmet can be put out: Extinguish makes the unlit one, marks kept", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, item(I.MINING_HELMET).setMetaValue(core.Item.PRESET_META, true));
  await extinguish(f, 0);
  assert.equal(idAt(f, 0), I.MINING_HELMET_2);
  assert.equal(f.inv.getItems()[0].isPresetItem(), true);
});

test("a helmet lit away from the basement, put out and lit in the basement, credits the Lumbridge task", async (t) => {
  const diary = Diaries.BY_KEY.get("lumbridge");
  const f = actor(t, 65, HOME);
  f.inv.setItem(0, item(I.MINING_HELMET_2));
  f.inv.setItem(1, item(I.TINDERBOX));
  await useOn(f, 1, 0);
  assert.equal(idAt(f, 0), I.MINING_HELMET, "lit outside");
  assert.equal(DiaryProgress.doneTasks(f.p, diary).has(HELMET_TASK), false);
  await extinguish(f, 0);
  assert.equal(idAt(f, 0), I.MINING_HELMET_2, "put out");
  f.p.setLocation(new core.Location(LUMBRIDGE_BASEMENT[0], LUMBRIDGE_BASEMENT[1], 0));
  await useOn(f, 1, 0);
  assert.equal(DiaryProgress.doneTasks(f.p, diary).has(HELMET_TASK), true);
});

test("the Lost Tribe brooch gives Mistag's unlit mining helmet (5014), as the shop and the drop do", async (t) => {
  const f = actor(t);
  QuestRuntime.getRegisteredQuests().find((quest) => quest.key === "the_lost_tribe").complete(f.p, { experience: false });
  f.inv.setItem(0, item(I.BROOCH));
  const npc = core.NPC.create(7299, new core.Location(HOME[0], HOME[1] + 1, 0));
  PM.emitItemOnNpc({
    player: f.p, target: npc, definition: npc.getDefinition(), npcId: 7299, targetIndex: npc.getIndex(),
    item: f.inv.getItems()[0], itemId: I.BROOCH, slot: 0, handled: false,
  });
  assert.equal(carried(f).includes(I.MINING_HELMET_2), true, "the unlit helmet");
  assert.equal(carried(f).includes(I.MINING_HELMET), false, "not the lit one");
});

// The Wiki's other way to light a torch: "may be used with a tinderbox or dry sticks, or used on a
// fire or range". Dry sticks are NOT a tool here — the Dry sticks page says "Unlike a tinderbox,
// clicking to use the sticks on an unlit torch has no effect"; they light it through their own
// Rub-together option, which Sea Slug owns (30 Firemaking, can fail, uses the sticks, moves the
// quest on). The object path needs its own handler because Cooking registers a `fallback` that
// answers "You can't cook that." for any item used on a range.
test("dry sticks used on the torch do nothing: that is Rub-together's job, not a use-on", async (t) => {
  const f = actor(t, 99);
  f.inv.setItem(0, item(I.UNLIT_TORCH));
  f.inv.setItem(1, item(I.DRY_STICKS));
  await useOn(f, 1, 0);
  assert.deepEqual(carried(f), [I.UNLIT_TORCH, I.DRY_STICKS], "the torch stays unlit and the sticks are kept");
  assert.deepEqual(f.messages, ["Nothing interesting happens."]);
});

/** The torch used on `name`, through the real hook chain (so Cooking's fallback is in play). */
function useTorchOn(f, name) {
  // Keep the controlled name, but supply the real object's id/location surface
  // to the other registered item-on-object hooks that see an unhandled event.
  const object = new core.GameObject(114, new core.Location(3210, 3215, 0), 10, 0, null);
  const definition = object.getDefinition();
  assert.ok(definition, "fixture object has a cache definition");
  const controlledDefinition = Object.create(definition);
  controlledDefinition.getName = () => name;
  controlledDefinition.getInteractions = () => [];
  object.getDefinition = () => controlledDefinition;
  return PM.emitItemOnObject({
    player: f.p,
    object,
    objectId: 114, item: f.inv.getItems()[0], itemId: I.UNLIT_TORCH, itemSlot: 0,
    interfaceType: 149, location: { x: 3210, y: 3215, z: 0 }, handled: false,
  });
}

test("the torch used on a range lights it, where the cooking fallback would refuse it", (t) => {
  const f = actor(t, 1);
  f.inv.setItem(0, item(I.UNLIT_TORCH));
  assert.equal(useTorchOn(f, "Cooking range"), true, "the light source claims the use");
  assert.equal(idAt(f, 0), I.LIT_TORCH);
  assert.deepEqual(f.messages, ["You light your torch."]);
});

test("the torch used on an oven is not lit: the Wiki names a fire or range", (t) => {
  for (const name of ["Small oven", "Large oven", "Clay oven", "Clay Oven", "Oven"]) {
    const f = actor(t, 1);
    f.inv.setItem(0, item(I.UNLIT_TORCH));
    useTorchOn(f, name);
    assert.equal(idAt(f, 0), I.UNLIT_TORCH, name);
    assert.ok(!f.messages.includes("You light your torch."), name);
  }
  for (const name of ["Range", "Fire", "Stove"]) {
    const f = actor(t, 1);
    f.inv.setItem(0, item(I.UNLIT_TORCH));
    assert.equal(useTorchOn(f, name), true, name);
    assert.equal(idAt(f, 0), I.LIT_TORCH, name);
  }
});

test("the torch used on something that is not a fire or range is left alone", (t) => {
  const f = actor(t, 1);
  f.inv.setItem(0, item(I.UNLIT_TORCH));
  useTorchOn(f, "Tree");
  assert.equal(idAt(f, 0), I.UNLIT_TORCH);
  assert.deepEqual(f.messages, []);
});


// The cache-defined action is delivered through decoded inventory_action, the
// actual selected Item instance and PluginManager's named action registration.
const DARK_CAVE = [3200, 9550];
const Darkness = require('../plugins/world/Darkness.plugin');
function assertInModelledDarkness(f) {
  assert.ok(Darkness.LUMBRIDGE_SWAMP_CAVES_BOUNDS.some(bounds => bounds.inside(f.p.getLocation())));
}

test('active cache identifies the lit torch and its Extinguish option', () => {
  const lit = core.CacheDefinitions.getItem(I.LIT_TORCH);
  const unlit = core.CacheDefinitions.getItem(I.UNLIT_TORCH);
  assert.equal(I.LIT_TORCH, 594);
  assert.equal(I.UNLIT_TORCH, 596);
  assert.equal(lit.name, 'Lit torch');
  assert.equal(unlit.name, 'Unlit torch');
  assert.equal(lit.inventoryActions[3], 'Extinguish');
  assert.ok(!unlit.inventoryActions.includes('Extinguish'));
});

test('outside darkness Extinguish replaces only the clicked torch and keeps its identity', async t => {
  const f = actor(t), selected = item(I.LIT_TORCH).setMetaValue(core.Item.PRESET_META, true);
  f.inv.setItem(0, item(I.LIT_TORCH));
  f.inv.setItem(1, selected);
  assert.ok(!Darkness.LUMBRIDGE_SWAMP_CAVES_BOUNDS.some(b => b.inside(f.p.getLocation())));
  await extinguish(f, 1);
  assert.deepEqual([idAt(f, 0), idAt(f, 1)], [I.LIT_TORCH, I.UNLIT_TORCH]);
  assert.equal(f.inv.getItems()[1], selected);
  assert.equal(selected.isPresetItem(), true);
});

test('the sole carried torch cannot be extinguished in the modelled dark cave', async t => {
  const f = actor(t, 99, DARK_CAVE), selected = item(I.LIT_TORCH).setMetaValue(core.Item.PRESET_META, true);
  f.inv.setItem(0, selected);
  assertInModelledDarkness(f);
  assert.equal(Darkness.hasLightSource(f.p), true);
  const setId = t.mock.method(selected, 'setId');
  await extinguish(f, 0);
  assert.equal(f.inv.getItems()[0], selected);
  assert.equal(idAt(f, 0), I.LIT_TORCH);
  assert.equal(selected.isPresetItem(), true);
  assert.equal(setId.mock.callCount(), 0, 'the guard does not temporarily mutate the item');
});

test('two identical torches count separately; only the selected second one goes out', async t => {
  const f = actor(t, 99, DARK_CAVE), first = item(I.LIT_TORCH), second = item(I.LIT_TORCH).setMetaValue(core.Item.PRESET_META, true);
  f.inv.setItem(0, first); f.inv.setItem(1, second);
  assertInModelledDarkness(f);
  assert.equal(Darkness.hasLightSource(f.p), true);
  await extinguish(f, 1);
  assert.deepEqual([idAt(f, 0), idAt(f, 1)], [I.LIT_TORCH, I.UNLIT_TORCH]);
  assert.equal(f.inv.getItems()[0], first);
  assert.equal(f.inv.getItems()[1], second);
  assert.equal(second.isPresetItem(), true);
  const setId = t.mock.method(first, 'setId');
  await extinguish(f, 0);
  assert.deepEqual([idAt(f, 0), idAt(f, 1)], [I.LIT_TORCH, I.UNLIT_TORCH], 'remaining light is protected');
  assert.equal(setId.mock.callCount(), 0);
});

for (const [label, alternative, worn] of [
  ['a lit candle', I.LIT_CANDLE, false],
  ['an equipped mining helmet', I.MINING_HELMET, true],
  ['a carried Firemaking cape', I.FIREMAKING_CAPE, false],
]) {
  test(`in the cave ${label} permits putting out the torch`, async t => {
    const f = actor(t, 99, DARK_CAVE);
    if (worn) f.p.getEquipment().setItem(core.Equipment.HEAD_SLOT, item(alternative));
    else f.inv.setItem(1, item(alternative));
    assertInModelledDarkness(f);
    assert.equal(Darkness.hasLightSource(f.p), true, 'the alternative is an independently recognised light');
    const selected = item(I.LIT_TORCH); f.inv.setItem(0, selected);
    await extinguish(f, 0);
    assert.equal(idAt(f, 0), I.UNLIT_TORCH);
    assert.equal(f.inv.getItems()[0], selected);
    assert.equal(Darkness.hasLightSource(f.p), true, 'the alternative remains available');
  });
}

test('a carried mining helmet is a second light, worn or not (Wiki: Mining helmet)', async t => {
  const f = actor(t, 99, DARK_CAVE);
  f.inv.setItem(1, item(I.MINING_HELMET));
  assertInModelledDarkness(f);
  assert.equal(Darkness.hasLightSource(f.p), true);
  f.inv.setItem(0, item(I.LIT_TORCH));
  await extinguish(f, 0);
  assert.deepEqual([idAt(f, 0), idAt(f, 1)], [I.UNLIT_TORCH, I.MINING_HELMET]);
});

test('unlit, unrelated and stale selected-slot actions leave the inventory alone', async t => {
  const f = actor(t);
  f.inv.setItem(0, item(I.UNLIT_TORCH)); f.inv.setItem(1, item(I.CANDLE));
  const first = f.inv.getItems()[0], second = f.inv.getItems()[1];
  await extinguish(f, 0); await extinguish(f, 1);
  await f.c.dispatch([{ type:'inventory_action', slot:0, itemId:I.LIT_TORCH, widgetId:3214, option:'Extinguish' }]);
  f.c.processTurnPackets();
  assert.deepEqual([idAt(f, 0), idAt(f, 1)], [I.UNLIT_TORCH, I.CANDLE]);
  assert.equal(f.inv.getItems()[0], first); assert.equal(f.inv.getItems()[1], second);
});

// Existing oil-light action remains registered alongside the new torch action.
test('the existing lit oil lamp Extinguish action is unchanged', async t => {
  const f = actor(t), selected = item(I.OIL_LAMP_3);
  f.inv.setItem(0, selected);
  const definition = core.CacheDefinitions.getItem(I.OIL_LAMP_3);
  assert.equal(definition.name, 'Oil lamp');
  assert.ok(definition.inventoryActions.includes('Extinguish'));
  await extinguish(f, 0);
  assert.equal(idAt(f, 0), I.OIL_LAMP);
  assert.equal(f.inv.getItems()[0], selected);
});

// Wiki Candle lantern, revision 15184430: unlit white/black candles make the
// matching unlit lantern; lit candles make the lit variant at Firemaking 4.
for (const [label, candle, result, level] of [
  ['white', I.CANDLE, I.CANDLE_LANTERN, 1],
  ['black', I.BLACK_CANDLE, I.CANDLE_LANTERN_4, 1],
  ['lit white', I.LIT_CANDLE, I.CANDLE_LANTERN_3, 4],
  ['lit black', I.LIT_BLACK_CANDLE, I.CANDLE_LANTERN_6, 4],
]) {
  test(`assemble ${label} candle lantern in either direction`, async t => {
    for (const candleFirst of [true, false]) {
      const f = actor(t, level);
      const lantern = item(I.EMPTY_CANDLE_LANTERN);
      f.inv.setItem(0, lantern); f.inv.setItem(1, item(candle)); f.inv.setItem(2, item(candle));
      await useOn(f, candleFirst ? 1 : 0, candleFirst ? 0 : 1);
      assert.deepEqual(carried(f), [result, candle]);
      assert.equal(f.inv.getItems()[0], lantern);
    }
  });
  if (level === 4) test(`${label} candle requires current Firemaking 4`, async t => {
    const f = actor(t, 3);
    f.inv.setItem(0, item(I.EMPTY_CANDLE_LANTERN)); f.inv.setItem(1, item(candle));
    await useOn(f, 1, 0);
    assert.deepEqual(carried(f), [I.EMPTY_CANDLE_LANTERN, candle]);
    assert.deepEqual(f.messages, ["You need 4 Firemaking to do this."]);
  });
}

test('active cache identifies the ordinary candles and lantern variants', () => {
  for (const [id, name, lit] of [
    [I.CANDLE, 'Candle', false], [I.BLACK_CANDLE, 'Black candle', false],
    [I.LIT_CANDLE, 'Lit candle', true], [I.LIT_BLACK_CANDLE, 'Lit black candle', true],
    [I.CANDLE_LANTERN, 'Candle lantern', false], [I.CANDLE_LANTERN_4, 'Candle lantern', false],
    [I.CANDLE_LANTERN_3, 'Candle lantern', true], [I.CANDLE_LANTERN_6, 'Candle lantern', true],
  ]) {
    const def = core.CacheDefinitions.getItem(id);
    assert.equal(def.name, name);
    assert.equal(def.inventoryActions.includes('Extinguish'), lit, `${id} lit state`);
  }
  assert.equal(core.CacheDefinitions.getItem(I.EMPTY_CANDLE_LANTERN).name, 'Empty candle lantern');
});

test('restricted selected candles cannot become unrestricted lanterns in either direction', async t => {
  for (const mark of [core.Item.PRESET_META, core.Item.UNTRADEABLE_META, core.Item.UNBANKABLE_META]) {
    for (const candleFirst of [true, false]) {
      const f = actor(t);
      const lantern = item(I.EMPTY_CANDLE_LANTERN);
      const candle = item(I.CANDLE).setMetaValue(mark, true);
      f.inv.setItem(0, lantern); f.inv.setItem(1, candle); f.inv.setItem(2, item(I.CANDLE));
      await useOn(f, candleFirst ? 1 : 0, candleFirst ? 0 : 1);
      assert.deepEqual(carried(f), [I.EMPTY_CANDLE_LANTERN, I.CANDLE, I.CANDLE]);
      assert.equal(f.inv.getItems()[0], lantern);
      assert.equal(f.inv.getItems()[1], candle);
      assert.equal(candle.getMetaValue(mark), true);
      assert.deepEqual(f.messages, ["You cannot use that candle to make a lantern."]);
    }
  }
});

test('assembly preserves restrictions on the selected lantern', async t => {
  for (const mark of [core.Item.PRESET_META, core.Item.UNTRADEABLE_META, core.Item.UNBANKABLE_META]) {
    for (const candleFirst of [true, false]) {
      const f = actor(t);
      const lantern = item(I.EMPTY_CANDLE_LANTERN).setMetaValue(mark, true);
      f.inv.setItem(0, lantern); f.inv.setItem(1, item(I.CANDLE));
      await useOn(f, candleFirst ? 1 : 0, candleFirst ? 0 : 1);
      assert.deepEqual(carried(f), [I.CANDLE_LANTERN]);
      assert.equal(f.inv.getItems()[0], lantern);
      assert.equal(lantern.getMetaValue(mark), true);
    }
  }
});


test('assembly uses the selected later lantern and candle in a full inventory', async t => {
  for (const candleFirst of [true, false]) {
    const f = actor(t);
    for (let slot = 0; slot < 28; slot++) f.inv.setItem(slot, item(I.CANDLE));
    const spareLantern = item(I.EMPTY_CANDLE_LANTERN);
    const selected = item(I.EMPTY_CANDLE_LANTERN).setMetaValue(core.Item.PRESET_META, true);
    f.inv.setItem(0, spareLantern); f.inv.setItem(26, selected);
    const spareCandle = f.inv.getItems()[1];
    await useOn(f, candleFirst ? 27 : 26, candleFirst ? 26 : 27);
    assert.equal(f.inv.getItems()[0], spareLantern);
    assert.equal(spareLantern.getId(), I.EMPTY_CANDLE_LANTERN);
    assert.equal(f.inv.getItems()[26], selected);
    assert.equal(selected.getId(), I.CANDLE_LANTERN);
    assert.equal(selected.isPresetItem(), true);
    assert.equal(f.inv.getItems()[1], spareCandle);
    assert.equal(idAt(f, 27), -1);
    assert.equal(carried(f).length, 27);
  }
});

/** Typed chat lines and synth sounds the actor was sent, as [chatType, text] and sound ids. */
function watchLanternPackets(t, f) {
  const typed = [];
  const sounds = [];
  t.mock.method(f.p.getPacketSender(), "sendTypedMessage", (type, text) => { typed.push([type, text]); return f.p.getPacketSender(); });
  t.mock.method(f.p.getPacketSender(), "sendSound", (id) => { sounds.push(id); return f.p.getPacketSender(); });
  return { typed, sounds };
}

// rsprox captures: local 1000195 ticks 17050 and 17056 (bullseye, oil lantern; rev 227), index 1698, 3015 and
// 3016 (sapphire lantern; rev 226-231): "You light the lantern." as a spam line and synth 3226 in the click
// tick, with no player sequence.
for (const [label, unlit, lit, level] of CONTROLS.filter(([label]) => label !== "oil lamp")) {
  test(`${label}: lighting it says 'You light the lantern.' as spam, plays sound 3226 and no animation`, async (t) => {
    const f = actor(t, level);
    const seen = watchLanternPackets(t, f);
    f.inv.setItem(0, item(unlit));
    f.inv.setItem(1, item(I.TINDERBOX));
    await useOn(f, 1, 0);
    assert.deepEqual(carried(f), [lit, I.TINDERBOX]);
    assert.deepEqual(seen.typed, [[core.ChatType.SPAM, "You light the lantern."]]);
    assert.deepEqual(seen.sounds, [3226]);
    assert.deepEqual(f.animations, []);
  });
}

// rsprox captures: bullseye lantern as a game message (95, 1754, local 1000448 tick 17210), oil lantern and
// sapphire lantern as spam (local 1000195 tick 17060, local 1000448 tick 17214).
for (const [label, unlit, lit, type] of [
  ["oil lantern", I.OIL_LANTERN, I.OIL_LANTERN_3, "SPAM"],
  ["bullseye lantern", I.BULLSEYE_LANTERN, I.BULLSEYE_LANTERN_3, "GAME"],
  ["sapphire lantern", I.SAPPHIRE_LANTERN_2, I.SAPPHIRE_LANTERN_3, "SPAM"],
]) {
  test(`${label}: Extinguish says 'You extinguish the lantern.' (${type})`, async (t) => {
    const f = actor(t, 99);
    const seen = watchLanternPackets(t, f);
    f.inv.setItem(0, item(lit));
    await extinguish(f, 0);
    assert.deepEqual(carried(f), [unlit]);
    assert.deepEqual(seen.typed, [[core.ChatType[type], "You extinguish the lantern."]]);
  });
}

test("the oil lamp, whose lighting was not captured, keeps its sequence and gets no lantern line", async (t) => {
  const f = actor(t, 12);
  const seen = watchLanternPackets(t, f);
  f.inv.setItem(0, item(I.OIL_LAMP));
  f.inv.setItem(1, item(I.TINDERBOX));
  await useOn(f, 1, 0);
  assert.deepEqual(carried(f), [I.OIL_LAMP_3, I.TINDERBOX]);
  assert.deepEqual(seen.typed, []);
  assert.deepEqual(f.animations.map((a) => a.getId()), [733]);
});

// rsprox captures, local 1000134 (rev 226, Lumbridge Swamp Caves): with nothing else lit, Extinguish on the candle
// lantern (ticks 341, 347, 354) and on the lit black candle (tick 370) keeps it lit with a game message, and Drop on
// the candle (tick 372) keeps it with another. With a second light, the lantern goes out with a spam line (tick 365).
const { DropItemPacketListener } = require("../dist/net/packet/impl/DropItemPacketListener");
const LANTERN_REFUSAL = "Extinguishing the lantern would leave you without a light source.";
const CANDLE_REFUSAL = "Extinguishing the candle would leave you without a light source.";
const DROP_REFUSAL = "Dropping that would leave you without a light source.";

for (const [label, lit, unlit, name] of [
  ["white candle", I.CANDLE_LANTERN_3, I.CANDLE_LANTERN, "Candle lantern"],
  ["black candle", I.CANDLE_LANTERN_6, I.CANDLE_LANTERN_4, "Candle lantern"],
  ["emerald", I.EMERALD_LANTERN_2, I.EMERALD_LANTERN, "Emerald lantern"],
]) {
  test(`${label} lantern: Extinguish makes the unlit lantern in its slot, 'You extinguish the lantern.' as spam`, async (t) => {
    const f = actor(t);
    const seen = watchLanternPackets(t, f);
    const selected = item(lit).setMetaValue(core.Item.PRESET_META, true);
    f.inv.setItem(0, item(I.TINDERBOX)); f.inv.setItem(1, selected);
    assert.equal(core.CacheDefinitions.getItem(lit).name, name);
    await extinguish(f, 1);
    assert.deepEqual(carried(f), [I.TINDERBOX, unlit]);
    assert.equal(f.inv.getItems()[1], selected, "the same instance, so its marks stay");
    assert.deepEqual(seen.typed, [[core.ChatType.SPAM, "You extinguish the lantern."]]);
    assert.deepEqual(f.messages, []);
  });
}

test("in the cave the only lit candle lantern stays lit, with the captured refusal", async (t) => {
  const f = actor(t, 99, DARK_CAVE);
  const seen = watchLanternPackets(t, f);
  f.inv.setItem(0, item(I.CANDLE_LANTERN_3));
  assertInModelledDarkness(f);
  await extinguish(f, 0);
  assert.deepEqual(carried(f), [I.CANDLE_LANTERN_3]);
  assert.deepEqual(f.messages, [LANTERN_REFUSAL]);
  assert.deepEqual(seen.typed, []);
});

test("in the cave the candle lantern goes out while a lit candle is still carried", async (t) => {
  const f = actor(t, 99, DARK_CAVE);
  const seen = watchLanternPackets(t, f);
  f.inv.setItem(0, item(I.CANDLE_LANTERN_3)); f.inv.setItem(1, item(I.LIT_BLACK_CANDLE));
  await extinguish(f, 0);
  assert.deepEqual(carried(f), [I.CANDLE_LANTERN, I.LIT_BLACK_CANDLE]);
  assert.deepEqual(seen.typed, [[core.ChatType.SPAM, "You extinguish the lantern."]]);
  assert.deepEqual(f.messages, []);
  // Now the candle is the last light: it stays lit and says why.
  await extinguish(f, 1);
  assert.deepEqual(carried(f), [I.CANDLE_LANTERN, I.LIT_BLACK_CANDLE]);
  assert.deepEqual(f.messages, [CANDLE_REFUSAL]);
});

for (const [label, lit] of [["lit candle", I.LIT_CANDLE], ["lit black candle", I.LIT_BLACK_CANDLE]]) {
  test(`in the cave the only ${label} stays lit with the captured refusal`, async (t) => {
    const f = actor(t, 99, DARK_CAVE);
    const seen = watchLanternPackets(t, f);
    f.inv.setItem(0, item(lit));
    await extinguish(f, 0);
    assert.deepEqual(carried(f), [lit]);
    assert.deepEqual(f.messages, [CANDLE_REFUSAL]);
    assert.deepEqual(seen.typed, [], "no 'You extinguish the candle.'");
  });
}

for (const [label, lit, filled] of [
  ["emerald lantern", I.EMERALD_LANTERN_2, I.EMERALD_LANTERN],
  ["oil lantern", I.OIL_LANTERN_3, I.OIL_LANTERN],
  ["bullseye lantern", I.BULLSEYE_LANTERN_3, I.BULLSEYE_LANTERN],
  ["sapphire lantern", I.SAPPHIRE_LANTERN_3, I.SAPPHIRE_LANTERN_2],
]) {
  test(`in the cave the only lit ${label} stays lit with the lantern refusal; with a candle too it goes out`, async (t) => {
    const f = actor(t, 99, DARK_CAVE);
    f.inv.setItem(0, item(lit));
    await extinguish(f, 0);
    assert.deepEqual(carried(f), [lit]);
    assert.deepEqual(f.messages, [LANTERN_REFUSAL]);
    f.inv.setItem(1, item(I.LIT_CANDLE));
    await extinguish(f, 0);
    assert.deepEqual(carried(f), [filled, I.LIT_CANDLE]);
  });
}

test("in the cave the only lit mining helmet stays lit, silently; with another light it goes out", async (t) => {
  const f = actor(t, 99, DARK_CAVE);
  f.inv.setItem(0, item(I.MINING_HELMET));
  await extinguish(f, 0);
  assert.deepEqual(carried(f), [I.MINING_HELMET]);
  assert.deepEqual(f.messages, []);
  f.inv.setItem(1, item(I.LIT_CANDLE));
  await extinguish(f, 0);
  assert.deepEqual(carried(f), [I.MINING_HELMET_2, I.LIT_CANDLE]);
});

test("in the cave the only lit oil lamp stays lit, silently (its line was not captured)", async (t) => {
  const f = actor(t, 99, DARK_CAVE);
  f.inv.setItem(0, item(I.OIL_LAMP_3));
  await extinguish(f, 0);
  assert.deepEqual(carried(f), [I.OIL_LAMP_3]);
  assert.deepEqual(f.messages, []);
});

/** Drop through the packet listener, as the client's Drop does. Returns the drop sounds sent. */
function drop(t, f, slot) {
  const sounds = [];
  t.mock.method(f.p.getPacketSender(), "sendSound", (id) => { sounds.push(id); return f.p.getPacketSender(); });
  DropItemPacketListener.drop(f.p, f.inv.getItems()[slot].getId(), 3214, slot);
  return sounds;
}

for (const [label, lit] of [
  ["lit black candle", I.LIT_BLACK_CANDLE],
  ["lit candle", I.LIT_CANDLE],
  ["lit candle lantern", I.CANDLE_LANTERN_3],
  ["lit torch", I.LIT_TORCH],
  ["lit bullseye lantern", I.BULLSEYE_LANTERN_3],
  ["lit mining helmet", I.MINING_HELMET],
  ["max cape", I.MAX_CAPE], // rsprox 3199 tick 10362
  ["Firemaking cape", I.FIREMAKING_CAPE],
]) {
  test(`in the cave the only ${label} cannot be dropped: it stays, with the captured message and no drop sound`, async (t) => {
    const f = actor(t, 99, DARK_CAVE);
    const selected = item(lit);
    f.inv.setItem(0, selected);
    assertInModelledDarkness(f);
    const sounds = drop(t, f, 0);
    assert.equal(f.inv.getItems()[0], selected);
    assert.deepEqual(f.messages, [DROP_REFUSAL]);
    assert.deepEqual(sounds, []);
  });
}

test("in the cave a light can be dropped while another is carried or worn, and anything else drops as before", async (t) => {
  const f = actor(t, 99, DARK_CAVE);
  f.inv.setItem(0, item(I.LIT_CANDLE)); f.inv.setItem(1, item(I.LIT_CANDLE)); f.inv.setItem(2, item(I.TINDERBOX));
  drop(t, f, 0);
  assert.deepEqual(carried(f), [I.LIT_CANDLE, I.TINDERBOX], "the first of two candles drops");
  f.p.getEquipment().setItem(core.Equipment.HEAD_SLOT, item(I.MINING_HELMET));
  drop(t, f, 1);
  assert.deepEqual(carried(f), [I.TINDERBOX], "the last candle drops under a lit, worn mining helmet");
  drop(t, f, 2);
  assert.deepEqual(carried(f), [], "a tinderbox is not a light");
  f.p.getEquipment().resetItems();
  f.inv.setItem(0, item(I.MAX_CAPE)); f.inv.setItem(1, item(I.MAX_CAPE));
  drop(t, f, 0);
  assert.deepEqual(carried(f), [I.MAX_CAPE], "the first of two max capes drops");
  assert.deepEqual(f.messages.filter((m) => m === DROP_REFUSAL), []);
});

test("a player already in the dark drops anything, and outside the caves the last light drops", async (t) => {
  const dark = actor(t, 99, DARK_CAVE);
  dark.inv.setItem(0, item(I.CANDLE));
  drop(t, dark, 0);
  assert.deepEqual(carried(dark), [], "an unlit candle is not a light");
  const outside = actor(t);
  outside.inv.setItem(0, item(I.LIT_CANDLE));
  drop(t, outside, 0);
  assert.deepEqual(carried(outside), []);
  assert.deepEqual(outside.messages.filter((m) => m === DROP_REFUSAL), []);
});

// Swamp tar on the still, then the empty lamp or lantern on the still. The lines, their types, the one tar used and
// varbit 281 are each still's own: Dorgesh-Kaan rsprox 3189 ticks 1390-1901 (rev 232), Rimmington 468 ticks 5536-5545
// (rev 233) and 3308 ticks 399-402 (rev 234, the sapphire lantern). Only the emerald lantern's filling is not captured.
const STILLS = [
  ["Dorgesh-Kaan", 22773, 2722, 5321, "GAME", "There is already oil in the still."],
  ["Rimmington", 5908, 2937, 3210, "SPAM", "There is already lamp oil in the still."],
];
const FILLS = [
  ["oil lamp", I.EMPTY_OIL_LAMP, I.OIL_LAMP, "You put some oil in the lamp."],
  ["oil lantern", I.EMPTY_OIL_LANTERN, I.OIL_LANTERN, "You put some oil in the lantern."],
  ["bullseye lantern", I.BULLSEYE_LANTERN_EMPTY_, I.BULLSEYE_LANTERN, "You put some oil in the lantern."],
  ["sapphire lantern", I.SAPPHIRE_LANTERN, I.SAPPHIRE_LANTERN_2, "You put some oil in the lantern."],
  ["emerald lantern", I.EMERALD_LANTERN_3, I.EMERALD_LANTERN, "You put some oil in the lantern."],
];

/** The map lookup and the approach are supplied; the item-on-object listener and the plugin hooks run. */
function atStill(t, f, [, id, x, y]) {
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  const still = new core.GameObject(id, new core.Location(x, y, 0), 10, 0, null);
  f.p.setLocation(new core.Location(x, y - 1, 0));
  t.mock.method(core.MapObjects, "getPrivateArea", () => still);
  t.mock.method(core.MapObjects, "stillStands", () => true);
  t.mock.method(f.p.getMovementQueue(), "walkToObject", (_object, options) => { options.execute(); return true; });
  const oil = [];
  t.mock.method(f.p.getPacketSender(), "sendVarbit", (varbit, value) => {
    if (varbit === 281) oil.push(value);
    return f.p.getPacketSender();
  });
  return { oil, use: (slot) => UseItemPacketListener.itemOnObject(f.p, 94, id, idAt(f, slot), slot, x, y) };
}

for (const still of STILLS) for (const [label, empty, filled, line] of FILLS) {
  test(`${still[0]} still fills the selected ${label} in a full pack with a duplicate`, (t) => {
    const f = actor(t);
    const { oil, use } = atStill(t, f, still);
    f.inv.setItem(0, item(empty));
    f.inv.setItem(1, new core.Item(I.SWAMP_TAR, 2));
    for (let slot = 2; slot < 27; slot++) f.inv.setItem(slot, item(I.CANDLE));
    const selected = item(empty);
    f.inv.setItem(27, selected);
    use(1);
    use(27);
    assert.equal(idAt(f, 0), empty);
    assert.equal(f.inv.getItems()[27], selected);
    assert.equal(idAt(f, 27), filled);
    assert.equal(f.inv.getAmount(I.SWAMP_TAR), 1);
    assert.deepEqual(oil, [1, 0]);
  });

  test(`${still[0]} still: one swamp tar fills one ${label}, with the captured lines and oil varbit`, (t) => {
    const f = actor(t);
    const { typed } = watchLanternPackets(t, f);
    const { oil, use } = atStill(t, f, still);
    f.inv.setItem(0, new core.Item(I.SWAMP_TAR, 3));
    f.inv.setItem(1, item(empty));
    use(1);
    assert.deepEqual(f.messages, ["You will have to make some oil in the still first."]);
    assert.equal(idAt(f, 1), empty);
    use(0);
    use(0);
    assert.deepEqual(f.messages.slice(1), [still[5]]);
    assert.equal(f.inv.getAmount(I.SWAMP_TAR), 2, "the refused second use keeps its tar");
    assert.deepEqual(oil, [1]);
    use(1);
    assert.equal(idAt(f, 1), filled);
    assert.deepEqual(typed, [[core.ChatType[still[4]], "You refine some swamp tar into lamp oil."], [core.ChatType.SPAM, line]]);
    assert.deepEqual(oil, [1, 0]);
    assert.equal(f.messages.length, 2);
  });
}

// Varbit 281 is the one oil state on live and picks the Rimmington still's empty (5909) or full (5910) version, so what
// the still shows has to agree with what it does, wherever the oil was made.
for (const [from, to] of [STILLS, [...STILLS].reverse()]) {
  test(`oil refined at the ${from[0]} still fills a lantern at the ${to[0]} still`, (t) => {
    const f = actor(t);
    f.inv.setItem(0, new core.Item(I.SWAMP_TAR, 2));
    f.inv.setItem(1, item(I.BULLSEYE_LANTERN_EMPTY_));
    atStill(t, f, from).use(0);
    t.mock.restoreAll();
    const messages = t.mock.method(f.p.getPacketSender(), "sendMessage", () => f.p.getPacketSender()).mock;
    const { oil, use } = atStill(t, f, to);
    use(0);
    assert.deepEqual(messages.calls.map((call) => call.arguments[0]), [to[5]]);
    assert.equal(f.inv.getAmount(I.SWAMP_TAR), 1, "the stills hold one load between them");
    use(1);
    assert.equal(idAt(f, 1), I.BULLSEYE_LANTERN);
    assert.deepEqual(oil, [0]);
  });
}

test("oil saved under a still's location, as before the stills shared it, still fills a lantern once", (t) => {
  const f = actor(t);
  f.p.setAttribute("oil-lights:distilled-oil", "2722,5321,0");
  f.inv.setItem(0, item(I.BULLSEYE_LANTERN_EMPTY_));
  f.inv.setItem(1, item(I.BULLSEYE_LANTERN_EMPTY_));
  const { oil, use } = atStill(t, f, STILLS[1]);
  use(0);
  use(1);
  assert.deepEqual(carried(f), [I.BULLSEYE_LANTERN, I.BULLSEYE_LANTERN_EMPTY_]);
  assert.deepEqual(oil, [0]);
});

// #7871: the Wiki and the recording fuel a lantern only at a still.
test("swamp tar used straight on an empty bullseye lantern changes neither", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.SWAMP_TAR, 1));
  f.inv.setItem(1, item(I.BULLSEYE_LANTERN_EMPTY_));
  await useOn(f, 0, 1);
  assert.deepEqual(carried(f), [I.SWAMP_TAR, I.BULLSEYE_LANTERN_EMPTY_]);
});
