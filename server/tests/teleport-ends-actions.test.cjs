// Run after `yarn build`: node --test tests/teleport-ends-actions.test.cjs
//
// A teleport the player makes ends what they were doing as the cast starts: osrs-docs, Entity Interactions,
// Interruptions, lists it with a click on Varrock Teleport as the example, and Queues has a make-X loop end when an
// interface closes. The long home cast is refused instead while the player fishes (Leagues V: rsprox.net 1718 t6948 and 75
// t3210), chops or mines, and something new ends it: Queues has it as a weak script, and rsprox.com
// 7feea696aa1a4ec4b9cf37adbb3c06f2 t480 a click on a tree. Every plugin loaded, real players, and each skill, make-X menu
// and spell a packet.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("teleport-ends-actions");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const drainStaleReply = require("./helpers/queued-teleport-reply.cjs");

/** Barbarian Village, 100 tiles from either landing: a tile nobody can walk from, and no case at it walks. */
const AT = { x: 3109, y: 3424 };
const LOC = { x: 3110, y: 3424 };
const SPELLS = { "Varrock Teleport": 3, "Lumbridge Home Teleport": 25 };
const random = Math.random;
const STRIKE_TINDERBOX = 733;
let core, I, next = 0, fires = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  for (const [x, y] of [[AT.x, AT.y], [3213, 3424], [3222, 3218]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => { Math.random = random; PM.emitServerShutdown({}); });

function actor(t, items, at = AT) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("telestop" + next++);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(at.x, at.y, 0));
  assert.equal(core.World.getPlayers().add(p), true);
  p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  for (const skill of new Set(Object.values(core.Skill).filter((s) => s?.getIndex))) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  items.forEach((item, slot) => p.getInventory().setItem(slot, Array.isArray(item) ? new core.Item(...item) : new core.Item(item)));
  const f = { p, c, messages: [], animations: [] };
  const sender = p.getPacketSender(), send = sender.sendMessage.bind(sender);
  sender.sendMessage = (m, ...r) => { f.messages.push(String(m)); return send(m, ...r); };
  const animate = p.performAnimation.bind(p);
  p.performAnimation = (a) => { f.animations.push(a?.getId?.()); return animate(a); };
  t.after(() => remove(f));
  return f;
}
function remove({ p }) {
  core.TaskManager.cancelTasks(p.getIndex());
  if (p.isRegistered()) core.World.getPlayers().removes(p);
}
/** Every roll succeeds, and no bird's nest takes a log's place. */
function luck(t) {
  Math.random = () => 0.01;
  t.after(() => { Math.random = random; });
}
const send = async (f, ...packets) => { await f.c.dispatch(packets); f.c.processTurnPackets(); };
const tick = () => core.World.process();
/** All XP but Magic's, which the spell pays. */
const xp = ({ p }) => { const all = p.getSkillManager().skills.experience; return all.reduce((a, b) => a + b, 0) - all[core.Skill.MAGIC.getIndex()]; };

function place(t, name) {
  const loc = new core.GameObject(typeof name === "number" ? name : core.CacheDefinitions.getLocId(name), new core.Location(LOC.x, LOC.y, 0), 10, 0, null);
  core.ObjectManager.register(loc, true);
  t.after(() => core.ObjectManager.deregister(loc, true));
  return loc;
}
const click = (f, loc, action) => send(f, { type: "object_option", id: loc.getId(), x: LOC.x, y: LOC.y, action });
function cast(f, name) {
  const w = core.CacheDefinitions.getSpellByName(name).widgetId;
  return send(f, { type: "widget_action", widgetId: w, groupId: w >>> 16, childId: w & 65535, slot: -1, buttonNum: 1 });
}
const itemIn = (f, slot) => f.p.getInventory().getItems()[slot].getId();
const useOn = (f, from, to) => send(f, { type: "inventory_use_on", slot: from, itemId: itemIn(f, from), target: { kind: "inventory", slot: to, itemId: itemIn(f, to) } });
async function makeAll(f) {
  for (let i = 0; i < 4 && !f.p.getCreationMenu(); i++) tick();
  assert.ok(f.p.getCreationMenu(), `the make-X menu opened; said: ${f.messages.slice(-3)}`);
  await send(f, { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 20 });
}

const runes = () => [[I.LAW_RUNE, 50], [I.AIR_RUNE, 50], [I.FIRE_RUNE, 50]];
const fill = (id, n = 20) => Array(n).fill(id);
/** Each takes the player's tile and what to do first, before the click that begins it. */
const none = () => {};
/** A make-X from using slot 0 on slot 4. */
const making = (tool, material) => async (t, at, first = none) => { const f = actor(t, [tool(), ...runes(), ...fill(material())], at); await first(f); await useOn(f, 0, 4); await makeAll(f); return f; };
const WORK = {
  "chopping a tree": async (t, at, first = none) => { const f = actor(t, [I.RUNE_AXE, ...runes()]); await first(f); await click(f, place(t, "oaktree"), "Chop down"); return f; },
  mining: async (t, at, first = none) => { const f = actor(t, [I.RUNE_PICKAXE, ...runes()]); await first(f); await click(f, place(t, "copperrock1"), "Mine"); return f; },
  fishing: async (t, at, first = none) => {
    const f = actor(t, [I.SMALL_FISHING_NET, ...runes()]);
    const npc = core.NPC.create(core.NpcIdentifiers.FISHING_SPOT_30, new core.Location(LOC.x, LOC.y, 0));
    core.World.getNpcs().add(npc); npc.needsPlacement = false;
    t.after(() => { if (npc.isRegistered()) core.World.getNpcs().removes(npc); });
    await first(f);
    await send(f, { type: "npc_option", npcId: npc.getIndex(), index: npc.getIndex(), option: "Net", action: "Net", clickType: 1 });
    return f;
  },
  fletching: making(() => I.KNIFE, () => I.LOGS),
  "cutting gems": making(() => I.CHISEL, () => I.UNCUT_SAPPHIRE),
  "cutting leechfin": async (t, at, first = none) => {
    const f = actor(t, [I.KNIFE, ...runes(), ...fill(I.LEECHFIN)]);
    await first(f);
    await useOn(f, 0, 4);
    return f;
  },
  "lighting a log": async (t, at, first = none) => {
    // A tile of its own each time: none can be lit where a fire burns, nor under the village's huts.
    for (let tries = 0; tries < 20; tries++) {
      const f = actor(t, [I.TINDERBOX, ...runes(), I.LOGS], { x: AT.x - (fires++), y: AT.y });
      await first(f);
      await useOn(f, 0, 4);
      if (f.animations.includes(STRIKE_TINDERBOX)) return f;
      remove(f);
    }
    assert.fail("no tile to light a fire on");
  },
};

/** What refuses the home cast, and goes on. */
const GATHERING = ["chopping a tree", "mining", "fishing"];
const REFUSED = "You can't use that teleport at the moment.";
/** What the home cast plays before it locks, a tick after the click and on. */
const CHALK_CIRCLE = 4847;

/** The tick after the click on which the work, left alone, first pays. */
async function payingTick(t, start) {
  const f = await start(t), had = xp(f);
  let i = 1;
  for (; i <= 16; i++) { tick(); if (xp(f) !== had) break; }
  remove(f);
  return i <= 16 ? i : null;
}

for (const [spell, lands] of Object.entries(SPELLS)) for (const [name, start] of Object.entries(WORK)) {
  if (spell !== "Varrock Teleport" && GATHERING.includes(name)) continue;
  test(`${spell} ends ${name} at the click, on any tick of its cycle`, async (t) => {
    luck(t);
    const pays = await payingTick(t, start);
    assert.ok(pays, "left alone, the work pays");
    // A cast on each of the ticks up to the payout's own.
    for (let wait = Math.max(0, pays - 4); wait < pays; wait++) {
      const f = await start(t);
      for (let i = 0; i < wait; i++) tick();
      const had = xp(f), from = f.p.getLocation().clone();
      f.animations.length = 0;
      await cast(f, spell);
      let landed = null;
      for (let i = 1; i <= lands + 8; i++) {
        tick();
        if (landed === null && !f.p.getLocation().isWithinDistance(from, 30)) landed = i;
        assert.equal(xp(f), had, `cast at +${wait}: nothing pays ${i} ticks after the click`);
      }
      assert.equal(landed, lands, "the teleport went through");
      const casting = spell === "Varrock Teleport" ? [714] : [4847, 4850, 4853, 4855, 4857];
      assert.deepEqual(f.animations.filter((id) => id !== 65535 && id !== -1), casting, `cast at +${wait}: only the cast's animations`);
      remove(f);
    }
  });
}

// Normal worlds: 7feea696aa1a4ec4b9cf37adbb3c06f2 t459-460 (walk), b0ba3a0f053a4b43a38ac172a1a026bb
// t6487-6489 (run). The click gives the refusal while the route continues, with no busy transition.
for (const modal of [false, true]) {
  test(`moving Home Teleport refuses without writing busy (${modal ? "held by a modal" : "idle"})`, async (t) => {
    const { encodeVarbit } = require("../dist/net/protocol/ClientProtocol");
    const sequence = require("../plugins/combat/HomeTeleportSequence");
    const f = actor(t, [I.LAW_RUNE], { x: 3213, y: 3424 });
    const sender = f.p.getPacketSender(), session = f.p.getSession();
    await send(f, { type: "move", worldX: 3213, worldY: 3429, modifierFlags: 0 });
    tick();
    assert.ok(f.p.getMovementQueue().size() > 0);
    if (modal) sender.setBusyModal(true);
    const writes = [], transmit = session.sendClientPacket.bind(session);
    t.mock.method(session, "sendClientPacket", packet => {
      for (const value of [0, 1]) if (packet.equals(encodeVarbit(12393, value))) writes.push(value);
      return transmit(packet);
    });
    await cast(f, "Lumbridge Home Teleport");
    assert.equal(f.messages.at(-1), REFUSED);
    assert.equal(sequence.isCasting(f.p), false);
    assert.deepEqual(writes, []);
    assert.equal(sender.getVarbit(12393), Number(modal));
    for (let i = 0; i < 8; i++) tick();
    assert.equal(f.p.getLocation().getY(), 3429);
    assert.equal(sender.getVarbit(12393), Number(modal));
    assert.equal(f.p.getAttribute("home-teleport:last-minute"), undefined);
    if (modal) sender.setBusyModal(false);
    await cast(f, "Lumbridge Home Teleport");
    assert.equal(sequence.isCasting(f.p), true);
    for (let i = 0; i < 26; i++) tick();
    assert.ok(f.p.getLocation().equals(new core.Location(3222, 3218, 0)));
    assert.equal(sender.getVarbit(12393), 0);
  });
}

async function refusedPit(t, held = false) {
  const f = await WORK["chopping a tree"](t);
  tick();
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find(q => q.key === "ratcatchers");
  quest.setStage(f.p, quest.completionValue);
  const sender = f.p.getPacketSender();
  await cast(f, "Minigame Teleport");
  assert.equal(f.p.getInterfaceId(), 951);
  await send(f, { type: "widget_action", widgetId: (951 << 16) | 11, groupId: 951, childId: 11, slot: -1, buttonNum: 1 });
  assert.equal(sender.getChatboxGroupId(), 219);
  await button(f, (161 << 16) | 62);
  tick();
  assert.equal(itemIn(f, 0), I.RUNE_AXE);
  assert.equal(sender.getChatboxGroupId(), 219);
  assert.equal(sender.getVarbit(12393), 1);
  const reply = { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 };
  if (held) {
    // The normal prompt close releases an ordinary modal. A modal swap holds busy across the close.
    sender.setBusyModal(true);
    await f.c.dispatch([reply]);
    sender.holdBusyModal(() => f.c.processTurnPackets());
    assert.ok(sender.isBusyModal());
  } else await send(f, reply);
  assert.equal(f.messages.at(-1), REFUSED);
  assert.equal(sender.getVarbit(12393), Number(held));
  assert.equal(require("../plugins/combat/HomeTeleportSequence").isCasting(f.p), false);
  return f;
}

/** Minigame Teleport and a click on Castle Wars, in the list it opens. */
async function castMinigame(f) {
  await cast(f, "Minigame Teleport");
  const { minigameAt } = require("../plugins/interface/MinigameTeleports.plugin.js")._test;
  const childId = [...Array(26).keys()].find((child) => minigameAt(child) === "Castle Wars");
  await send(f, { type: "widget_action", widgetId: (951 << 16) | childId, groupId: 951, childId, slot: -1, buttonNum: 1 });
}
const LONG_CASTS = { "Lumbridge Home Teleport": (f) => cast(f, "Lumbridge Home Teleport"), "a minigame teleport": castMinigame };

for (const [spell, begin] of Object.entries(LONG_CASTS)) {
  for (const name of GATHERING) {
    test(`${spell} is refused while ${name}, which goes on`, async (t) => {
      luck(t);
      const f = await WORK[name](t), from = f.p.getLocation().clone();
      tick();
      f.animations.length = 0;
      await begin(f);
      assert.equal(f.messages.at(-1), REFUSED);
      const had = xp(f);
      for (let i = 0; i < 30; i++) tick();
      assert.ok(xp(f) > had, "the work pays on");
      assert.ok(f.p.getLocation().equals(from), "no teleport");
      assert.ok(!f.animations.includes(CHALK_CIRCLE));
      assert.equal(f.p.getPacketSender().getVarbit(12393), 0, "nothing is left busy");
    });
  }

  for (const [name, start] of Object.entries(WORK)) {
    test(`${name} ends ${spell} begun before it`, async (t) => {
      luck(t);
      // The work's own click, with the cast four ticks under way.
      const f = await start(t, undefined, async (g) => {
        await begin(g);
        for (let i = 0; i < 4; i++) tick();
        assert.ok(g.animations.includes(CHALK_CIRCLE), "the cast is under way");
        g.animations.length = 0;
      });
      assert.equal(require("../plugins/combat/HomeTeleportSequence").isCasting(f.p), false, "the click ends the cast");
      const from = f.p.getLocation().clone(), had = xp(f);
      for (let i = 0; i < 30; i++) tick();
      // A fire's lighter steps aside.
      assert.ok(f.p.getLocation().isWithinDistance(from, 1), "no teleport");
      assert.ok(xp(f) > had, "the work pays");
      assert.deepEqual(f.animations.filter((id) => id >= 4847 && id <= 4857), [], "no more of the cast's animations");
    });
  }
}

const slotOf = (f, id) => f.p.getInventory().getItems().findIndex((item) => item?.getId() === id);
const button = (f, widgetId, buttonNum = 1, slot = -1) => send(f, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot, buttonNum });
const spellOnItem = (f, name, id) => send(f, { type: "widget_target", sourceWidgetId: core.CacheDefinitions.getSpellByName(name).widgetId, sourceSlot: -1,
  sourceItemId: -1, targetWidgetId: 149 << 16, targetSlot: slotOf(f, id), targetItemId: id });
const picker = (f) => button(f, core.CacheDefinitions.getSpellByName("Lumbridge Home Teleport").widgetId, 10);
const closeWindow = (f) => send(f, { type: "interface_close" });
/** A started quest's row in the quest list: View info opens the overview, Read journal the journal. */
const questRow = async (f, op, group, key = "lost_city", stage = 1) => {
  const { getRegisteredQuests, stageAttribute } = require("../plugins/quests/QuestRuntime");
  const row = require("../plugins/quests/QuestList.QuestRuntime").questMetadata(getRegisteredQuests().find((quest) => quest.key === key), core.CacheDefinitions);
  f.p.setAttribute(stageAttribute(key), stage);
  await button(f, (399 << 16) | 7, op, row.id[0]);
  assert.equal(f.p.getPacketSender().getSubInterfaceAt((161 << 16) | 18)?.groupId, group, "it opened");
};
/**
 * What osrs-docs, Queues, lists, and whether it resets the animation: a window doesn't (rsprox 240/911370 t7348), nor
 * does a quest's journal or overview (240/911348 t1756, t1820 and t1835).
 */
const ENDS = {
  "a spell on an item": [(f) => spellOnItem(f, "High Level Alchemy", I.BRONZE_BAR), true],
  "an item dragged": [(f) => send(f, { type: "widget_drag", sourceWidgetId: 3214, sourceSlot: 0, sourceItemId: -1, targetWidgetId: 3214, targetSlot: 20, targetItemId: -1 }), true],
  "an item taken off": [(f) => button(f, (387 << 16) | 15), true],
  "a window opened": [picker, false],
  "a quest journal": [(f) => questRow(f, 2, 119), false],
  "a quest overview": [(f) => questRow(f, 1, 782), false],
  "Recipe for Disaster's portraits, an overlay": [(f) => questRow(f, 2, 119, "recipe_for_disaster", 4), false],
  "a window opened and closed on one tick": [async (f) => { await picker(f); await closeWindow(f); }, false],
};
/** The world map (241/911458 t4080-t4087), tabs and what has no source. */
const GOES_ON = {
  "the world map": (f) => f.p.getPacketSender().toggleWorldMap(),
  "a side tab": (f) => button(f, (161 << 16) | 62),
  "an emote": (f) => button(f, (216 << 16) | 2, 1, 0),
  "an empty worn slot": (f) => button(f, (387 << 16) | 16),
};
async function casting(t, begin) {
  const f = actor(t, [I.BRONZE_BAR, [I.NATURE_RUNE, 9], [I.FIRE_RUNE, 90]]);
  f.p.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(I.RUNE_FULL_HELM));
  await begin(f);
  for (let i = 0; i < 4; i++) tick();
  assert.ok(f.animations.includes(CHALK_CIRCLE), "the cast is under way");
  f.animations.length = 0;
  return f;
}
for (const [spell, begin] of Object.entries(LONG_CASTS)) {
  test(`a movement-only obstacle interrupts ${spell} before lock`, async t => {
    const f = await casting(t, begin);
    const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
    const from = f.p.getLocation().clone();
    runner.run({ player: f.p }, [{ wait: 6 }], { busyVarbit: false });
    for (let i = 0; i < 6; i++) {
      assert.ok(f.p.getMovementQueue().isMovementBlocked());
      tick();
    }
    assert.ok(!runner.isBusy(f.p));
    for (let i = 0; i < 25; i++) tick();
    assert.ok(f.p.getLocation().equals(from));
    assert.equal(f.p.getAttribute("home-teleport:last-minute"), undefined);
    assert.equal(f.p.getAttribute("minigame-teleport:last-minute"), undefined);
    assert.deepEqual(f.animations.filter(id => id >= 4847 && id <= 4857), []);
  });
}

for (const [spell, begin] of Object.entries(LONG_CASTS)) {
  for (const [name, [act, resets]] of Object.entries(ENDS)) {
    test(`${name} ends ${spell}`, async (t) => {
      const f = await casting(t, begin), from = f.p.getLocation().clone();
      await act(f);
      tick();
      assert.equal(f.animations.some((id) => id === 65535 || id === -1), resets);
      for (let i = 0; i < 30; i++) tick();
      assert.ok(f.p.getLocation().equals(from), "no teleport");
      assert.deepEqual(f.animations.filter((id) => id >= 4847 && id <= 4857), [], "no more of the cast's animations");
    });
  }
  for (const [name, act] of Object.entries(GOES_ON)) {
    test(`${name} goes on beside ${spell}`, async (t) => {
      const f = await casting(t, begin), from = f.p.getLocation().clone();
      await act(f);
      for (let i = 0; i < 30; i++) tick();
      assert.ok(!f.p.getLocation().isWithinDistance(from, 30), "it lands");
    });
  }
}

test("a chat already open as the home teleport is clicked does not end the cast", async (t) => {
  const f = actor(t, []), from = f.p.getLocation().clone();
  f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "A line.")));
  assert.equal(f.p.getPacketSender().hasModalInterface(), true);
  await cast(f, "Lumbridge Home Teleport");
  for (let i = 0; i < 30; i++) tick();
  assert.ok(!f.p.getLocation().isWithinDistance(from, 30), "it lands");
});

test("a home teleport ends the following: the leader walks off and the cast still lands", async (t) => {
  const f = actor(t, [], { x: 3212, y: 3424 }), leader = actor(t, [], { x: 3213, y: 3424 });
  await send(f, { type: "player_option", index: leader.p.getIndex(), option: 3 });
  tick();
  assert.equal(f.p.getFollowing(), leader.p);
  const from = f.p.getLocation().clone();
  await cast(f, "Lumbridge Home Teleport");
  assert.equal(f.p.getFollowing(), null);
  tick();
  await send(leader, { type: "move", worldX: 3213, worldY: 3429, modifierFlags: 0 });
  for (let i = 0; i < 12; i++) tick();
  assert.ok(leader.p.getLocation().getDistance(from) > 3, "the leader is gone");
  assert.ok(f.p.getLocation().equals(from), "the caster stays");
  for (let i = 0; i < 13; i++) tick();
  assert.ok(f.p.getLocation().isWithinDistance(new core.Location(3222, 3218, 0), 5), "it lands");
});

test("a teleport to the tile the player already stands on ends their work too", async (t) => {
  luck(t);
  const arrive = await WORK.fletching(t);
  await cast(arrive, "Varrock Teleport");
  for (let i = 0; i < 5; i++) tick();
  const { x, y } = { x: arrive.p.getLocation().getX(), y: arrive.p.getLocation().getY() };
  const f = await WORK.fletching(t, { x, y });
  tick();
  await cast(f, "Varrock Teleport");
  const had = xp(f);
  for (let i = 0; i < 12; i++) tick();
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [x, y], "landed where they stood");
  assert.equal(xp(f), had);
});

test("a spell that is refused ends nothing", async (t) => {
  luck(t);
  const f = await WORK.fletching(t);
  f.p.getInventory().deleteNumber(I.LAW_RUNE, 50);
  await cast(f, "Varrock Teleport");
  const had = xp(f);
  for (let i = 0; i < 8; i++) tick();
  assert.ok(xp(f) > had, "the fletching goes on");
  assert.ok(f.p.getLocation().equals(new core.Location(AT.x, AT.y, 0)));
});

// Refusal is synchronous. Exercise the next input before any cleanup tick could run.
async function refusedHome(t) {
  const f = actor(t, [I.LUMBRIDGE_TELEPORT, ...runes()], { x: 3213, y: 3424 });
  await send(f, { type: "move", worldX: 3213, worldY: 3429, modifierFlags: 0 });
  await cast(f, "Lumbridge Home Teleport");
  assert.equal(f.messages.at(-1), REFUSED);
  return f;
}

const afterRefusal = {
  death: p => { p.setHitpoints(0); p.appendDeath(); },
  spell: (p, f) => cast(f, "Varrock Teleport"),
  tablet: (p, f) => send(f, { type: "inventory_action", itemId: I.LUMBRIDGE_TELEPORT,
    slot: slotOf(f, I.LUMBRIDGE_TELEPORT), widgetId: 149 << 16, option: "Break" }),
  logout: p => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); remove({ p }); },
  step: p => p.getMovementQueue().walkStep(1, 0),
  walk: (p, f) => send(f, { type: "move", worldX: 3213, worldY: 3427, modifierFlags: 0 }),
  forced: p => p.setForceMovement(new core.ForceMovement(p.getLocation().clone(), new core.Location(1, 0), 0, 150, 1, 819)),
  far: p => p.moveTo(new core.Location(3222, 3218, 0)),
  same: p => p.moveTo(p.getLocation().clone()),
  Escape: (p, f) => closeWindow(f),
  run: (p, f) => send(f, { type: "varp_transmit", varpId: 173, value: p.isRunningReturn() ? 0 : 1 }),
  prayer: (p, f) => button(f, core.CacheDefinitions.getComponentId("orbs:prayerbutton")),
  emote: (p, f) => button(f, (216 << 16) | 2, 1, 0),
  bank: p => p.getBank(0).open(),
  creation: p => p.getPacketSender().sendCreationMenu(new core.CreationMenu("Make?", [I.LOGS], { execute() {} })),
  window: p => p.getPacketSender().sendInterface(392),
  modal0: p => p.getPacketSender().sendSubInterface((161 << 16) | 16, 392, 0),
  modal3: p => p.getPacketSender().sendSubInterface((161 << 16) | 16, 392, 3),
  dialogue: p => p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Another talk."))),
};

const pitReply = (childIndex = 1) => ({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex });

async function openPit(t, { grouping = false, bot = false, atSea = false } = {}) {
  const f = actor(t, [I.RUNE_AXE, ...runes()], { x: 3213, y: 3424 });
  if (bot) f.p.setPlayerBot(true);
  if (atSea) sail(t, f);
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find(q => q.key === "ratcatchers");
  quest.setStage(f.p, quest.completionValue);
  if (grouping) await button(f, (76 << 16) | 32, 1, 18);
  else {
    await cast(f, "Minigame Teleport");
    await button(f, (951 << 16) | 11);
  }
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), 219);
  assert.equal(f.p.getPacketSender().getVarbit(12393), 1);
  return f;
}

function noPitCast(f) {
  assert.equal(require("../plugins/combat/HomeTeleportSequence").isCasting(f.p), false);
  for (let i = 0; i < 27; i++) tick();
  assert.ok(!f.animations.includes(CHALK_CIRCLE));
  assert.equal(f.p.getAttribute("minigame-teleport:last-minute"), undefined);
}

for (const grouping of [false, true]) {
  const route = grouping ? "Grouping" : "list";
  for (const exit of ["Cancel", "walk", "Escape", "same", "select", "select after clear"]) {
    test(`Rat Pits via ${route} respects a packed busy write on ${exit}`, async t => {
      const f = await openPit(t, { grouping }), sender = f.p.getPacketSender();
      const { baseVar, startBit } = core.CacheDefinitions.getVarbit(12393);
      const before = sender.getBusyWrites(), mask = 1 << startBit;
      const clear = exit === "select after clear";
      const packed = clear ? sender.getVarp(baseVar) & ~mask : sender.getVarp(baseVar) | mask;
      sender.sendConfig(baseVar, packed);
      if (exit === "Cancel") await send(f, pitReply(5));
      else if (exit.startsWith("select")) await send(f, pitReply());
      else await afterRefusal[exit](f.p, f);
      noPitCast(f);
      assert.equal(f.p.getLocation().getX(), 3213);
      assert.equal(f.p.getLocation().getY(), exit === "walk" ? 3427 : 3424);
      assert.equal(sender.getVarbit(12393), clear ? 0 : 1);
      assert.equal(sender.getVarp(baseVar), packed);
      assert.equal(sender.getBusyWrites(), before + 1);
    });
  }

  test(`Rat Pits via ${route} keeps its hold across replay and a neighboring varbit write`, async t => {
    const f = await openPit(t, { grouping }), sender = f.p.getPacketSender();
    const { baseVar, startBit } = core.CacheDefinitions.getVarbit(12393);
    const before = sender.getBusyWrites();
    assert.equal(core.CacheDefinitions.getVarbit(12392).baseVar, baseVar);
    sender.sendVarbit(12392, 1);
    const packed = sender.getVarp(baseVar);
    sender.replayVarps();
    assert.equal(sender.getBusyWrites(), before);
    await send(f, pitReply(5));
    assert.equal(sender.getBusyWrites(), before + 1);
    assert.equal(sender.getVarp(baseVar), packed & ~(1 << startBit));
    assert.equal(sender.getVarbit(12392), 1);
    sender.sendToggle(baseVar, packed);
    assert.equal(sender.getBusyWrites(), before + 2);
  });

  test(`Rat Pits via ${grouping ? "Grouping" : "list"} releases busy before a moving Home refusal`, async t => {
    const f = await openPit(t, { grouping }), sender = f.p.getPacketSender();
    await afterRefusal.walk(f.p, f);
    assert.equal(sender.getChatboxGroupId(), -1);
    assert.equal(sender.getVarbit(12393), 0);
    await cast(f, "Lumbridge Home Teleport");
    assert.equal(f.messages.at(-1), REFUSED);
    noPitCast(f);
    assert.equal(f.p.getLocation().getY(), 3427);
    assert.equal(sender.getVarbit(12393), 0);
  });
}

for (const name of ["Escape", "same", "far", "logout", "death", "shutdown"]) {
  test(`Rat Pits releases its unanswered choice on ${name}`, async t => {
    const f = await openPit(t), sender = f.p.getPacketSender();
    if (name === "shutdown") PM.emitServerShutdown({});
    else await afterRefusal[name](f.p, f);
    if (name === "death") for (let i = 0; i < 5; i++) tick();
    assert.equal(sender.getVarbit(12393), 0);
    assert.equal(sender.isChatboxInterface(219), false);
  });
}

test("Rat Pits releases busy if the prompt cannot open", async t => {
  t.mock.method(core.MultiChatboxPrompt, "showPrompt", () => false);
  const f = actor(t, [], { x: 3213, y: 3424 });
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find(q => q.key === "ratcatchers");
  quest.setStage(f.p, quest.completionValue);
  await button(f, (76 << 16) | 32, 1, 18);
  assert.equal(f.p.getPacketSender().getVarbit(12393), 0);
});

test("Rat Pits leaves the obstacle runner busy until its own release", async t => {
  const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  const f = await openPit(t), player = f.p, sender = player.getPacketSender();
  runner.run({ player }, [{ wait: 6 }], { busyVarbit: true });
  await send(f, pitReply());
  for (let i = 0; i < 6; i++) {
    assert.ok(runner.isBusy(player));
    assert.equal(sender.getVarbit(12393), 1);
    tick();
  }
  assert.ok(!runner.isBusy(player));
  assert.equal(sender.getVarbit(12393), 0);
  noPitCast(f);
});

for (const option of [1, 5]) {
  test(`Rat Pits option ${option} cannot replace a held modal`, async t => {
    const f = await openPit(t), sender = f.p.getPacketSender();
    sender.setBusyModal(true);
    await f.c.dispatch([pitReply(option)]);
    sender.holdBusyModal(() => f.c.processTurnPackets());
    assert.ok(sender.isBusyModal());
    noPitCast(f);
    assert.equal(sender.getVarbit(12393), 1);
    sender.setBusyModal(false);
  });
}

for (const name of ["window", "modal3", "creation", "bot window"]) {
  test(`Rat Pits stale answer preserves ${name}`, async t => {
    const bot = name === "bot window";
    const f = await openPit(t, { bot }), sender = f.p.getPacketSender();
    const made = [];
    if (name === "creation") sender.sendCreationMenu(new core.CreationMenu("Make?", [I.LOGS], {
      execute: id => made.push(id),
    }));
    else afterRefusal[bot ? "window" : name](f.p);
    const target = name === "creation" ? (162 << 16) | 568 : (161 << 16) | 16;
    const mount = sender.getSubInterfaceAt(target);
    if (!bot) assert.equal(mount?.groupId, name === "creation" ? 270 : 392);
    await send(f, pitReply());
    if (bot) assert.equal(f.p.getInterfaceId(), 392);
    assert.equal(sender.getSubInterfaceAt(target), mount);
    assert.equal(sender.getVarbit(12393), 0);
    assert.equal(sender.isChatboxInterface(219), false);
    if (name === "creation") {
      await send(f, { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 });
      assert.deepEqual(made, [I.LOGS]);
    }
    noPitCast(f);
  });
}

for (const amount of [false, true]) for (const answered of [false, true]) {
  test(`Rat Pits stale answer preserves ${answered ? "answered" : "pending"} ${amount ? "amount" : "text"}`, async t => {
    const f = await openPit(t), sender = f.p.getPacketSender(), answers = [];
    const action = { execute: value => answers.push(value) };
    if (amount) {
      f.p.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("How many?");
    } else {
      f.p.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("Who?");
    }
    const answer = amount ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "abc" };
    if (answered) await send(f, answer);
    await send(f, pitReply());
    if (!answered) await send(f, answer);
    assert.deepEqual(answers, [amount ? 5 : "abc"]);
    assert.equal(sender.getVarbit(12393), 0);
    noPitCast(f);
  });
}

test("Rat Pits Cancel releases the original hold", async t => {
  const f = await openPit(t);
  await send(f, pitReply(5));
  assert.equal(f.p.getPacketSender().getVarbit(12393), 0);
  noPitCast(f);
});

test("Rat Pits still accepts a choice after clicking occupied Inventory", async t => {
  const f = await openPit(t);
  await button(f, (161 << 16) | 62);
  tick();
  await send(f, pitReply());
  for (let i = 0; i < 27; i++) tick();
  assert.equal(f.p.getLocation().getX(), 2565);
  assert.ok(f.p.getAttribute("minigame-teleport:last-minute"));
});

for (const begin of [refusedHome, refusedPit]) {
  test(`${begin.name} leaves no cast behind the next action`, async t => {
    for (const [name, nextAction] of Object.entries(afterRefusal)) {
      const f = await begin(t), p = f.p, sender = p.getPacketSender();
      if (begin === refusedPit) p.getInventory().add(new core.Item(I.LUMBRIDGE_TELEPORT, 1), false);
      await nextAction(p, f);
      const target = name === "creation" ? (162 << 16) | 568 : (161 << 16) | 16;
      const mount = sender.getSubInterfaceAt(target);
      if (["spell", "tablet"].includes(name)) assert.equal(p.isTeleportingReturn(), true, name);
      tick();
      if (name === "creation" || name.startsWith("modal") || name === "window") {
        assert.equal(mount?.groupId, name === "creation" ? 270 : 392, name);
        assert.equal(sender.getSubInterfaceAt(target), mount);
      }
      if (name === "bank") assert.equal(p.getInterfaceId(), 12);
      if (name === "dialogue") assert.equal(p.getDialogueManager().getCurrent()?.getText(), "Another talk.");
      for (let i = 0; i < 26; i++) tick();
      assert.equal(p.getAttribute("home-teleport:last-minute"), undefined, name);
      assert.equal(p.getAttribute(require("../plugins/interface/MinigameTeleports.plugin")._test.LAST_MINIGAME_TELEPORT_ATTRIBUTE), undefined, name);
      assert.ok(!f.animations.includes(CHALK_CIRCLE), name);
      remove(f);
    }
  });
  test(`${begin.name} leaves held and same-turn prompt answers to their owner`, async t => {
    for (const held of [false, true]) for (const amount of [false, true]) {
      const f = await begin(t), p = f.p, sender = p.getPacketSender(), answers = [];
      const action = { execute: value => answers.push(value) };
      if (amount) {
        p.setEnteredAmountAction(action);
        sender.sendEnterAmountPrompt("How many?");
      } else {
        p.setEnteredSyntaxAction(action);
        sender.sendEnterInputPrompt("Who?");
      }
      if (held) tick();
      await send(f, amount ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "abc" });
      await send(f, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 });
      assert.deepEqual(answers, [amount ? 5 : "abc"]);
      assert.equal(sender.getChatboxGroupId(), -1);
      p.moveTo(new core.Location(3213, 3424, 0));
      tick();
      await cast(f, "Lumbridge Home Teleport");
      assert.ok(require("../plugins/combat/HomeTeleportSequence").isCasting(p));
      for (let i = 0; i < 26; i++) tick();
      assert.ok(p.getLocation().equals(new core.Location(3222, 3218, 0)));
      remove(f);
    }
  });
}

test("a refused Rat Pits choice leaves a busy modal and a second player's cast alone", async t => {
  const other = actor(t, [], { x: 3213, y: 3424 });
  await cast(other, "Lumbridge Home Teleport");
  const f = await refusedPit(t, true);
  for (let i = 0; i < 26; i++) tick();
  assert.equal(f.p.getPacketSender().getVarbit(12393), 1);
  assert.ok(other.p.getLocation().equals(new core.Location(3222, 3218, 0)));
});

test("a moving bot's refused click leaves busy alone and a called-off stop allows a fresh cast", async t => {
  const f = actor(t, [], { x: 3213, y: 3424 });
  f.p.setPlayerBot(true);
  assert.ok(f.p.isUnwatchedBot());
  await send(f, { type: "move", worldX: 3213, worldY: 3429, modifierFlags: 0 });
  f.p.getPacketSender().setBusyModal(true);
  await cast(f, "Lumbridge Home Teleport");
  assert.ok(f.p.getMovementQueue().size() > 0);
  assert.equal(require("../plugins/combat/HomeTeleportSequence").isCasting(f.p), false);
  assert.equal(f.p.getPacketSender().getVarbit(12393), 1);
  f.p.getPacketSender().setBusyModal(false);
  PM.emitServerShutdown({});
  for (let i = 0; i < 10; i++) tick();
  await cast(f, "Lumbridge Home Teleport");
  for (let i = 0; i < 26; i++) tick();
  assert.ok(f.p.getLocation().equals(new core.Location(3222, 3218, 0)));
});

function sail(t, f) {
  core.RegionManager.loadMapFiles(3035, 2915);
  core.Sailing.giveBoat(f.p, "sloop", "the_pandemonium");
  assert.equal(core.Sailing.board(f.p, "the_pandemonium"), null);
  const boat = core.Sailing.instanceAboard(f.p);
  assert.ok(boat);
  core.BoatManager.teleport(boat, { fineX: 3035 * 128, fineY: 2915 * 128 });
  f.p.needsPlacement = false;
  t.after(() => { if (!f.p.isLoggingOut()) f.p.onLogout(); });
}

async function boatQuestion(f) {
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), 229);
  await send(f, { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 });
  assert.equal(core.MultiChatboxPrompt.getPending(f.p)?.title, "Accept that your boat will be lost at sea?");
}

function respawnCaster(t) {
  const f = actor(t, [I.SOUL_RUNE, I.LAW_RUNE]);
  f.p.setSpellbook(core.MagicSpellbook.ARCEUUS);
  f.p.setAttribute("respawn-point:point", "falador");
  return f;
}

// Wiki: Respawn Teleport. Several spell centres differ from the corresponding death tiles.
for (const [point, tile] of Object.entries({
  falador: [2971, 3338], camelot: [2758, 3480], edgeville: [3095, 3470], ferox: [3150, 3635],
  prifddinas: [3264, 6076], kourend: [1629, 3673], fortis: [1681, 3134], lumbridge: null, unknown: null,
})) {
  test(`Respawn Teleport lands at the selected point: ${point}`, async t => {
    const f = respawnCaster(t);
    f.p.setAttribute("respawn-point:point", point === "lumbridge" ? null : point);
    const spawn = core.GameConstants.DEFAULT_LOCATION;
    await cast(f, "Respawn Teleport");
    for (let i = 0; i < 6; i++) tick();
    const loc = f.p.getLocation();
    assert.deepEqual([loc.getX(), loc.getY(), loc.getZ()], [...(tile ?? [spawn.getX(), spawn.getY()]), 0], f.messages.join(" | "));
    for (const id of [I.SOUL_RUNE, I.LAW_RUNE]) assert.equal(f.p.getInventory().getAmount(id), 0);
  });
}

for (const reason of ["level", "runes", "deep", "teleblock", "No", "lost rune"]) {
  test(`Respawn Teleport spends nothing on refusal: ${reason}`, async t => {
    const f = respawnCaster(t);
    if (reason === "level") f.p.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 33, false);
    if (reason === "runes") f.p.getInventory().delete(I.SOUL_RUNE, 1);
    if (reason === "deep") {
      f.p.setLocation(new core.Location(3093, 3740));
      f.p.setWildernessLevel(28);
    }
    if (reason === "teleblock") {
      f.p.setLocation(new core.Location(3100, 3530));
      f.p.getCombat().getTeleblockTimer().start(100);
    }
    const aboard = reason === "No" || reason === "lost rune";
    if (aboard) sail(t, f);
    await cast(f, "Respawn Teleport");
    if (aboard) {
      await boatQuestion(f);
      if (reason === "lost rune") f.p.getInventory().delete(I.SOUL_RUNE, 1);
      await send(f, pitReply(reason === "No" ? 3 : 1));
    }
    assert.equal(f.p.isTeleportingReturn(), false);
    assert.equal(f.p.getInventory().getAmount(I.LAW_RUNE), 1);
    assert.equal(f.p.getInventory().getAmount(I.SOUL_RUNE), reason.includes("rune") ? 0 : 1);
  });
}

test("Respawn Teleport uses the current point on boat confirmation", async t => {
  const f = respawnCaster(t);
  sail(t, f);
  await cast(f, "Respawn Teleport");
  await boatQuestion(f);
  f.p.setAttribute("respawn-point:point", "edgeville");
  await send(f, pitReply());
  for (let i = 0; i < 6; i++) tick();
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [3095, 3470]);
});

async function pitWarning(t, { grouping, box, bot } = {}) {
  const f = await openPit(t, { grouping, bot, atSea: true });
  await send(f, pitReply());
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), 229);
  if (!box) await boatQuestion(f);
  return f;
}

const continueBox = { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 };

async function icePlateauWarning(t, atSea = false, spell = "Ice Plateau Teleport") {
  const f = actor(t, [[9075, 10], [563, 10], [555, 40]]);
  if (atSea) sail(t, f);
  f.p.setSpellbook(core.MagicSpellbook.LUNAR);
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find(q => q.key === "lunar_diplomacy");
  quest.setStage(f.p, quest.completionValue);
  await cast(f, spell);
  assert.equal(core.MultiChatboxPrompt.getPending(f.p)?.title, "Teleport into the DEEP wilderness?");
  return f;
}

test("Ice Plateau rejects Yes after a cancelled ForceMovementTask and allows a fresh cast", async t => {
  const f = await icePlateauWarning(t);
  const { p } = f;
  const task = new core.ForceMovementTask(p, 3,
    new core.ForceMovement(p.getLocation().clone(), new core.Location(1, 0, 0), 0, 150, 1, 819));
  core.TaskManager.submit(task);
  tick();
  task.stop();
  for (let i = 0; i < 4; i++) tick();
  await send(f, pitReply());
  assert.equal(p.getInventory().getAmount(563), 10);
  assert.ok(!p.isTeleportingReturn());
  await cast(f, "Ice Plateau Teleport");
  assert.equal(core.MultiChatboxPrompt.getPending(p)?.title, "Teleport into the DEEP wilderness?");
  await send(f, pitReply());
  assert.equal(p.getInventory().getAmount(563), 7);
});

for (const spell of ["Ice Plateau Teleport", "Tele Group Ice Plateau"]) {
  for (const stop of ["scheduled", "manual"]) {
    test(`${spell} rejects Yes after a ${stop} stop between watcher passes and allows a fresh cast`, async t => {
      let task;
      // The stop must run before the watcher and survive the cast's task cancellation.
      if (stop === "scheduled") core.TaskManager.submit(new core.CountdownTask({}, 2, () => task.stop()));
      const f = await icePlateauWarning(t, false, spell);
      const { p } = f;
      core.TaskManager.submit(new core.CountdownTask(p.getIndex(), 1, () => {
        task = new core.ForceMovementTask(p, 3,
          new core.ForceMovement(p.getLocation().clone(), new core.Location(1, 0, 0), 0, 150, 1, 819));
        core.TaskManager.submit(task);
      }));
      tick();
      assert.ok(p.getForceMovement());
      assert.ok(!p.getUpdateFlag().flagged(core.Flag.FORCED_MOVEMENT));
      if (stop === "manual") task.stop();
      tick();
      assert.ok(!p.getForceMovement());
      for (let i = 0; i < 4; i++) tick();
      await send(f, pitReply());
      assert.equal(p.getInventory().getAmount(563), 10);
      assert.ok(!p.isTeleportingReturn());
      await cast(f, spell);
      assert.equal(core.MultiChatboxPrompt.getPending(p)?.title, "Teleport into the DEEP wilderness?");
      await send(f, pitReply());
      assert.equal(p.getInventory().getAmount(563), 7);
    });
  }
}

test("Ice Plateau leaves a replacement chatbox and animation alone during forced movement", async t => {
  const f = await icePlateauWarning(t);
  const { p } = f, sender = p.getPacketSender(), owner = {};
  sender.withChatboxOwner(owner, () => sender.sendChatboxInterface(219, true));
  p.performAnimation(new core.Animation(819));
  p.setForceMovement(new core.ForceMovement(p.getLocation().clone(), new core.Location(1, 0, 0), 0, 150, 1, 819));
  tick();
  assert.equal(sender.getChatboxOwner(), owner);
  assert.equal(f.animations.at(-1), 819);
  assert.equal(p.getInventory().getAmount(563), 10);
});

test("Ice Plateau rejects queued Yes while leaving the world", async t => {
  const f = await icePlateauWarning(t);
  await f.c.dispatch([pitReply()]);
  f.p.requestLogout();
  assert.ok(f.p.isLeavingWorld());
  f.c.processTurnPackets();
  assert.equal(f.p.getInventory().getAmount(563), 10);
  assert.ok(!f.p.isTeleportingReturn());
});

test("Ice Plateau rejects a queued Continue on a replacement boat statement", async t => {
  const f = await icePlateauWarning(t, true);
  await send(f, pitReply());
  const queued = new ClientConnection(f.p.getSession().getChannel());
  queued.player = f.p;
  await queued.dispatch([{ ...continueBox }]);
  await boatQuestion(f);
  await send(f, pitReply(3));
  await cast(f, "Ice Plateau Teleport");
  await send(f, pitReply());
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), 229);
  drainStaleReply(t, queued, 229);
  await boatQuestion(f);
});

test("Ice Plateau keeps the boat warning after the Wilderness answer", async t => {
  const f = await icePlateauWarning(t, true);
  await button(f, (161 << 16) | 62);
  await send(f, pitReply());
  await boatQuestion(f);
  assert.equal(f.p.getInventory().getAmount(563), 10);
  await send(f, pitReply());
  assert.ok(f.p.isTeleportingReturn());
  assert.equal(f.p.getInventory().getAmount(563), 7);
});

for (const amount of [false, true]) for (const instant of [false, true]) {
  test(`Ice Plateau leaves a newer ${instant ? "instant" : "held"} ${amount ? "amount" : "text"} reply alone`, async t => {
    const f = await icePlateauWarning(t);
    const replies = [];
    const action = { execute: value => replies.push(value) };
    if (amount) {
      f.p.setEnteredAmountAction(action);
      f.p.getPacketSender().sendEnterAmountPrompt("How many?");
    } else {
      f.p.setEnteredSyntaxAction(action);
      f.p.getPacketSender().sendEnterInputPrompt("Who?");
    }
    const reply = amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "abc" };
    if (instant) await send(f, reply);
    else tick();
    await send(f, pitReply());
    if (!instant) await send(f, reply);
    assert.deepEqual(replies, [amount ? 7 : "abc"]);
    assert.equal(f.p.getInventory().getAmount(563), 10);
    assert.ok(!f.p.isTeleportingReturn());
  });
}

for (const exit of ["equipment stats", "shutdown", "obstacle", "logout", "spent runes"]) {
  test(`Ice Plateau cannot cast after ${exit}`, async t => {
    const f = await icePlateauWarning(t);
    if (exit === "equipment stats") {
      await button(f, (387 << 16) | 1);
      assert.equal(f.p.getInterfaceId(), 84);
    } else if (exit === "shutdown") PM.emitServerShutdown({ timestamp: Date.now() });
    else if (exit === "logout") {
      f.p.requestLogout();
      tick();
      assert.ok(!f.p.isRegistered());
    } else if (exit === "spent runes") f.p.getInventory().deleteNumber(9075, 10);
    else {
      const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
      runner.run({ player: f.p }, [{ wait: 6 }], { busyVarbit: false });
      for (let i = 0; i < 6; i++) tick();
      assert.ok(!runner.isBusy(f.p));
    }
    await send(f, pitReply());
    assert.equal(f.p.getInventory().getAmount(563), 10);
    assert.ok(!f.p.isTeleportingReturn());
    if (exit === "equipment stats") assert.equal(f.p.getInterfaceId(), 84);
    if (exit === "shutdown") {
      await cast(f, "Ice Plateau Teleport");
      await send(f, pitReply());
      assert.ok(f.p.isTeleportingReturn());
    }
  });
}

for (const stage of ["list", "choice", "box", "options"]) {
  test(`Rat Pits queued reply cannot use a reopened ${stage}`, async t => {
    const f = await openPit(t, { atSea: true }), sender = f.p.getPacketSender();
    const list = { type: "widget_action", widgetId: (951 << 16) | 11, groupId: 951, childId: 11, buttonNum: 1 };
    async function reopen() {
      sender.sendInterfaceRemoval();
      await cast(f, "Minigame Teleport");
      if (stage === "list") return;
      await send(f, { ...list });
      if (stage === "choice") return;
      await send(f, pitReply());
      if (stage === "options") await boatQuestion(f);
    }
    const mount = () => sender.getSubInterfaceAt(stage === "list" ? (161 << 16) | 16 : (162 << 16) | 568);
    const reply = () => stage === "list" ? { ...list } : stage === "box" ? { ...continueBox } : pitReply();
    await reopen();
    const first = mount();
    assert.equal(first.groupId, stage === "list" ? 951 : stage === "box" ? 229 : 219);
    const queued = new ClientConnection(f.p.getSession().getChannel());
    queued.player = f.p;
    await queued.dispatch([reply()]);
    await reopen();
    const replacement = mount();
    assert.notEqual(first, replacement);
    assert.equal(first.groupId, replacement.groupId);
    if (stage === "list") queued.processTurnPackets();
    else drainStaleReply(t, queued, first.groupId);
    assert.equal(mount(), replacement);
    assert.equal(sender.getVarbit(12393), 1);
    assert.equal(sender.getVarbit(16620), 0);
    if (stage === "list") await send(f, { ...list });
    if (stage === "list" || stage === "choice") await send(f, pitReply());
    if (stage !== "options") await boatQuestion(f);
    await send(f, pitReply());
    for (let i = 0; i < 27; i++) tick();
    assert.equal(f.p.getLocation().getX(), 2565);
    assert.ok(f.p.getAttribute("minigame-teleport:last-minute"));
  });
}

test("Rat Pits choice expires during an obstacle without a busy write", async t => {
  const f = await openPit(t);
  const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  runner.run({ player: f.p }, [{ wait: 6 }], { busyVarbit: false });
  for (let i = 0; i < 6; i++) {
    assert.ok(f.p.getMovementQueue().isMovementBlocked());
    tick();
  }
  assert.ok(!runner.isBusy(f.p));
  await send(f, pitReply());
  noPitCast(f);
  assert.equal(f.p.getPacketSender().getVarbit(12393), 0);
});

test("Rat Pits retires the choice on a processed logout", async t => {
  const f = await openPit(t);
  f.p.requestLogout();
  tick();
  assert.ok(!f.p.isRegistered());
  assert.equal(f.p.getPacketSender().getVarbit(12393), 0);
});

for (const grouping of [false, true]) for (const box of [true, false]) {
  for (const exit of ["Escape", "walk"]) {
    test(`Rat Pits at sea via ${grouping ? "Grouping" : "list"}: ${exit} on ${box ? "box" : "options"}`, async t => {
      const f = await pitWarning(t, { grouping, box }), sender = f.p.getPacketSender();
      if (exit === "Escape") await closeWindow(f);
      else {
        const loc = f.p.getLocation();
        await send(f, { type: "move", worldX: loc.getX() + 1, worldY: loc.getY(), modifierFlags: 0 });
      }
      const samples = [];
      for (let i = 1; i <= 30; i++) {
        tick();
        if (i === 2 || i === 30) samples.push([sender.getVarbit(12393), sender.getChatboxGroupId()]);
      }
      assert.deepEqual(samples, [[0, -1], [0, -1]]);
      assert.ok(!f.animations.includes(CHALK_CIRCLE));
      assert.equal(f.p.getAttribute("minigame-teleport:last-minute"), undefined);
    });
  }
}

for (const box of [true, false]) {
  for (const forced of [true, false]) for (const delay of forced ? [0, 1] : [0, 1, 8]) {
    test(`Rat Pits at sea: stale ${forced ? "forced movement" : "runner"} answer at +${delay} on ${box ? "box" : "options"}`, async t => {
      const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
      const f = await pitWarning(t, { box }), p = f.p, sender = p.getPacketSender();
      if (forced) afterRefusal.forced(p);
      else runner.run({ player: p }, [{ wait: 6 }], { busyVarbit: false });
      for (let i = 0; i < delay; i++) tick();
      if (box) await send(f, continueBox);
      await send(f, pitReply(delay === 8 ? 1 : 2));
      assert.equal(sender.getVarbit(16620), 0);
      assert.equal(sender.getChatboxGroupId(), -1);
      assert.equal(sender.getVarbit(12393), 0);
      if (forced) p.setForceMovement(null);
      else {
        for (let i = delay; i < 6; i++) {
          assert.ok(runner.isBusy(p));
          assert.ok(p.getMovementQueue().isMovementBlocked());
          tick();
        }
        assert.ok(!runner.isBusy(p));
        assert.ok(!p.getMovementQueue().isMovementBlocked());
      }
      noPitCast(f);
      await button(f, (76 << 16) | 32, 1, 18);
      await send(f, pitReply());
      await boatQuestion(f);
      await send(f, pitReply());
      for (let i = 0; i < 27; i++) tick();
      assert.equal(p.getLocation().getX(), 2565);
      assert.ok(p.getAttribute("minigame-teleport:last-minute"));
    });
  }

  for (const type of ["ANCIENT", "LUNAR", "ARCEUUS", "LADDER_DOWN", "LADDER_UP", "LEVER", "PURO_PURO"]) {
    test(`Rat Pits at sea: ${type} leaves no busy flag after replacing ${box ? "box" : "options"}`, async t => {
      const f = await pitWarning(t, { box });
      core.TeleportHandler.teleport(f.p, new core.Location(3222, 3218), core.TeleportType[type], false);
      noPitCast(f);
      assert.equal(f.p.getLocation().getX(), 3222);
      assert.equal(f.p.getPacketSender().getVarbit(12393), 0);
    });
  }

  for (const exit of ["death", "logout", "shutdown", "same", "bank", "window", "bot window", "creation", "replacement", "busy", "packed", "teleport"]) {
    test(`Rat Pits at sea: ${exit} replaces ${box ? "box" : "options"}`, async t => {
      const bot = exit === "bot window";
      const f = await pitWarning(t, { box, bot }), p = f.p, sender = p.getPacketSender();
      const target = (162 << 16) | 568;
      const replies = [];
      if (exit === "logout") { p.onLogout(); remove(f); }
      else if (exit === "shutdown") PM.emitServerShutdown({});
      else if (exit === "busy") sender.sendVarbit(12393, 1);
      else if (exit === "packed") {
        const { baseVar, startBit } = core.CacheDefinitions.getVarbit(12393);
        sender.sendConfig(baseVar, sender.getVarp(baseVar) | (1 << startBit));
      } else if (exit === "teleport") core.TeleportHandler.teleport(p, new core.Location(3222, 3218), core.TeleportType.NORMAL, false);
      else if (exit === "replacement") core.MultiChatboxPrompt.showPrompt("test", p, "New?", ["Yes", () => replies.push(true)]);
      else if (exit === "creation") sender.sendCreationMenu(new core.CreationMenu("Make?", [I.LOGS], { execute: id => replies.push(id) }));
      else await afterRefusal[bot ? "window" : exit](p, f);
      const mount = sender.getSubInterfaceAt(target);
      const writes = sender.getBusyWrites();
      if (exit === "death") for (let i = 0; i < 5; i++) tick();
      if (exit !== "logout" && (box || exit !== "replacement")) await send(f, box ? continueBox : pitReply());
      if (exit === "bank") assert.equal(p.getInterfaceId(), core.Bank.MAIN_INTERFACE_ID);
      if (exit.endsWith("window")) assert.equal(p.getInterfaceId(), 392);
      if (exit === "creation" || exit === "replacement") {
        assert.equal(mount?.groupId, exit === "creation" ? 270 : 219);
        assert.equal(sender.getSubInterfaceAt(target), mount);
        await send(f, exit === "creation" ? { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 } : pitReply());
        assert.deepEqual(replies, [exit === "creation" ? I.LOGS : true]);
      }
      if (exit === "busy" || exit === "packed" || exit === "teleport" || exit === "bank") {
        assert.equal(sender.getBusyWrites(), writes);
        assert.equal(sender.getVarbit(12393), 1);
      } else assert.equal(sender.getVarbit(12393), 0);
      noPitCast(f);
      if (exit === "shutdown") {
        await button(f, (76 << 16) | 32, 1, 18);
        assert.equal(sender.getChatboxGroupId(), 219);
        await send(f, pitReply(5));
        assert.equal(sender.getVarbit(12393), 0);
      }
    });
  }

  for (const amount of [true, false]) for (const answered of [true, false]) {
    test(`Rat Pits at sea: ${answered ? "answered" : "held"} ${amount ? "amount" : "text"} covers ${box ? "box" : "options"}`, async t => {
      const f = await pitWarning(t, { box }), sender = f.p.getPacketSender(), answers = [];
      const action = { execute: value => answers.push(value) };
      if (amount) {
        f.p.setEnteredAmountAction(action);
        sender.sendEnterAmountPrompt("How many?");
      } else {
        f.p.setEnteredSyntaxAction(action);
        sender.sendEnterInputPrompt("Who?");
      }
      const reply = amount ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "abc" };
      if (answered) await send(f, reply);
      else tick();
      if (box) await send(f, continueBox);
      await send(f, pitReply());
      if (!answered) await send(f, reply);
      assert.deepEqual(answers, [amount ? 5 : "abc"]);
      assert.equal(sender.getVarbit(12393), 0);
      noPitCast(f);
      await button(f, (76 << 16) | 32, 1, 18);
      await send(f, pitReply());
      await boatQuestion(f);
      await send(f, pitReply(3));
      assert.equal(sender.getVarbit(12393), 0);
    });
  }

  for (const exit of ["Escape", "walk", "held modal"]) {
    test(`Rat Pits at sea: later busy survives ${exit} on ${box ? "box" : "options"}`, async t => {
      const f = await pitWarning(t, { box }), sender = f.p.getPacketSender();
      if (exit === "held modal") sender.setBusyModal(true);
      else sender.sendVarbit(12393, 1);
      const writes = sender.getBusyWrites();
      if (exit === "held modal") {
        await f.c.dispatch([box ? continueBox : pitReply(2)]);
        sender.holdBusyModal(() => f.c.processTurnPackets());
        assert.ok(sender.isBusyModal());
        assert.equal(sender.getVarbit(16620), 0);
      } else if (exit === "Escape") await closeWindow(f);
      else {
        const loc = f.p.getLocation();
        await send(f, { type: "move", worldX: loc.getX() + 1, worldY: loc.getY(), modifierFlags: 0 });
      }
      noPitCast(f);
      assert.equal(sender.getBusyWrites(), writes);
      assert.equal(sender.getVarbit(12393), 1);
      if (exit === "held modal") sender.setBusyModal(false);
    });
  }
}

for (const option of [1, 2, 3]) {
  test(`Rat Pits at sea: occupied Inventory keeps the warning usable for option ${option}`, async t => {
    const f = await pitWarning(t, { box: true }), sender = f.p.getPacketSender();
    assert.equal(itemIn(f, 0), I.RUNE_AXE);
    await button(f, (161 << 16) | 62);
    tick();
    await boatQuestion(f);
    await button(f, (161 << 16) | 62);
    tick();
    assert.equal(sender.getChatboxGroupId(), 219);
    await send(f, pitReply(option));
    if (option === 3) noPitCast(f);
    else {
      for (let i = 0; i < 27; i++) tick();
      assert.equal(f.p.getLocation().getX(), 2565);
      assert.ok(f.p.getAttribute("minigame-teleport:last-minute"));
    }
    assert.equal(sender.getVarbit(12393), 0);
    assert.equal(sender.getVarbit(16620), option === 2 ? 1 : 0);
  });
}

function cancelForce(p) {
  const task = new core.ForceMovementTask(p, 3,
    new core.ForceMovement(p.getLocation().clone(), new core.Location(1, 0, 0), 0, 150, 1, 819));
  core.TaskManager.submit(task);
  task.stop();
  assert.equal(p.getForceMovement(), null);
}

for (const stage of ["list", "choice", "statement", "options"]) {
  for (const exit of ["cancelled force", "logout"]) {
    test(`interrupted Rat Pits ${stage} rejects a queued reply after ${exit}`, async t => {
      const f = stage === "statement" || stage === "options"
        ? await pitWarning(t, { box: stage === "statement" }) : await openPit(t);
      const { p, c } = f, sender = p.getPacketSender();
      if (stage === "list") {
        sender.sendInterfaceRemoval();
        await cast(f, "Minigame Teleport");
        assert.equal(p.getInterfaceId(), 951);
      }
      await c.dispatch([stage === "list"
        ? { type: "widget_action", widgetId: (951 << 16) | 11, groupId: 951, childId: 11, buttonNum: 1 }
        : stage === "statement" ? { ...continueBox } : pitReply()]);
      if (exit === "logout") {
        p.requestLogout();
        assert.ok(p.isLeavingWorld());
      } else cancelForce(p);
      c.processTurnPackets();
      assert.equal(sender.getVarbit(12393), 0);
      assert.equal(sender.getVarbit(16620), 0);
      assert.ok(!sender.isChatboxInterface(219));
      noPitCast(f);
    });
  }
}

async function cancelShutdown(t) {
  const { Server } = require("../dist/Server");
  const saves = require("../dist/game/GameConstants").GameConstants.PLAYER_PERSISTENCE;
  const exit = t.mock.method(process, "exit", () => {});
  const refused = t.mock.method(saves, "refusedAtShutdown", async () => { throw new Error("test refusal"); });
  try {
    await Server.gracefulShutdown("test");
    assert.deepEqual([refused.mock.callCount(), exit.mock.callCount(), Server.isShuttingDown()], [1, 0, false]);
  } finally {
    refused.mock.restore();
    exit.mock.restore();
  }
}

for (const [spell, begin] of Object.entries(LONG_CASTS)) {
  for (const exit of ["cancelled force", "cancelled shutdown", "locked shutdown", "new busy before landing"]) {
    test(`channel ownership for ${spell} on ${exit}`, async t => {
      const f = await casting(t, begin), { p } = f, sender = p.getPacketSender();
      const from = p.getLocation().clone();
      const busy = exit === "new busy before landing";
      if (busy || exit === "locked shutdown") {
        for (let i = 0; i < 20 && !p.isTeleportingReturn(); i++) tick();
        assert.ok(p.isTeleportingReturn());
      }
      if (busy) sender.sendVarbit(12393, 1);
      else if (exit === "cancelled force") cancelForce(p);
      else await cancelShutdown(t);
      for (let i = 0; i < 27; i++) tick();
      assert.equal(p.isTeleportingReturn(), false);
      assert.equal(p.getMovementQueue().isMovementBlocked(), false);
      assert.equal(sender.getVarbit(12393), Number(busy));
      assert.equal(p.getLocation().equals(from), !busy);
      if (!busy) {
        assert.equal(p.getAttribute("home-teleport:last-minute"), undefined);
        assert.equal(p.getAttribute("minigame-teleport:last-minute"), undefined);
        await begin(f);
        for (let i = 0; i < 27; i++) tick();
        assert.ok(!p.getLocation().equals(from));
      }
    });
  }
}

for (const [spell, begin] of Object.entries(LONG_CASTS)) {
  test(`channel ownership for ${spell} leaves a new animation and minimap after landing`, async t => {
    const f = await casting(t, begin), { p } = f, sender = p.getPacketSender();
    for (let i = 0; i < 20 && !p.isTeleportingReturn(); i++) tick();
    assert.ok(p.isTeleportingReturn());
    for (let i = 0; i < 4 && p.isTeleportingReturn(); i++) tick();
    assert.ok(!p.isTeleportingReturn());
    sender.sendVarbit(6719, 2);
    const writes = sender.getMinimapStateWrites();
    p.performAnimation(new core.Animation(819));
    f.animations.length = 0;
    tick();
    assert.equal(sender.getMinimapStateWrites(), writes);
    assert.deepEqual(f.animations, []);
  });
}

test("interrupted Rat Pits list keeps a later busy write", async t => {
  const f = await openPit(t), sender = f.p.getPacketSender();
  sender.sendInterfaceRemoval();
  await cast(f, "Minigame Teleport");
  sender.sendVarbit(12393, 1);
  const writes = sender.getBusyWrites();
  await button(f, (951 << 16) | 11);
  assert.equal(sender.getBusyWrites(), writes);
  assert.equal(sender.getVarbit(12393), 1);
  assert.ok(!sender.isChatboxInterface(219));
});

for (const action of ["Varrock Teleport", "tablet", "Lumbridge Home Teleport", "Minigame Teleport"]) {
  test(`channel ownership rejects queued ${action} while leaving`, async t => {
    const f = actor(t, [I.LUMBRIDGE_TELEPORT, ...runes()]), { p, c } = f;
    if (action === "tablet") {
      await c.dispatch([{ type: "inventory_action", itemId: I.LUMBRIDGE_TELEPORT,
        slot: 0, widgetId: 149 << 16, option: "Break" }]);
    } else {
      const widgetId = core.CacheDefinitions.getSpellByName(action).widgetId;
      await c.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16,
        childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
    }
    p.requestLogout();
    assert.ok(p.isLeavingWorld());
    c.processTurnPackets();
    assert.equal(p.getInventory().getAmount(I.LAW_RUNE), 50);
    assert.equal(p.isTeleportingReturn(), false);
    assert.notEqual(p.getInterfaceId(), 951);
    assert.ok(!require("../plugins/combat/HomeTeleportSequence").isCasting(p));
    tick();
  });
}

test("interrupted Rat Pits list refuses a choice after a cancelled shutdown", async t => {
  const f = await openPit(t), sender = f.p.getPacketSender();
  sender.sendInterfaceRemoval();
  await cast(f, "Minigame Teleport");
  await cancelShutdown(t);
  await button(f, (951 << 16) | 11);
  assert.equal(sender.getVarbit(12393), 0);
  assert.ok(!sender.isChatboxInterface(219));
  await cast(f, "Minigame Teleport");
  await button(f, (951 << 16) | 11);
  assert.ok(sender.isChatboxInterface(219));
  await send(f, pitReply(5));
});

for (const exit of ["cancelled force", "logout", "lost tablet", "accept"]) {
  test(`tablet at sea checks the final Yes after ${exit}`, async t => {
    const f = actor(t, [I.ICE_PLATEAU_TELEPORT]), { p, c } = f;
    sail(t, f);
    await send(f, { type: "inventory_action", itemId: I.ICE_PLATEAU_TELEPORT,
      slot: 0, widgetId: 149 << 16, option: "Break" });
    assert.equal(core.MultiChatboxPrompt.getPending(p)?.title, "Teleport into the DEEP wilderness?");
    await send(f, pitReply());
    await boatQuestion(f);
    await c.dispatch([pitReply()]);
    if (exit === "cancelled force") cancelForce(p);
    if (exit === "logout") p.requestLogout();
    if (exit === "lost tablet") p.getInventory().deleteNumber(I.ICE_PLATEAU_TELEPORT, 1);
    c.processTurnPackets();
    assert.equal(p.isTeleportingReturn(), exit === "accept");
    if (exit !== "logout") {
      for (let i = 0; i < 6; i++) tick();
      assert.equal(p.getInventory().getAmount(I.ICE_PLATEAU_TELEPORT), Number(exit === "cancelled force"));
    }
  });
}

for (const [spell, begin] of Object.entries(LONG_CASTS)) {
  test(`channel ownership for ${spell} preserves a later movement hold on cancelled shutdown`, async t => {
    const f = await casting(t, begin), { p } = f;
    for (let i = 0; i < 20 && !p.isTeleportingReturn(); i++) tick();
    assert.ok(p.isTeleportingReturn());
    p.getMovementQueue().setBlockMovement(true);
    p.getPacketSender().sendVarbit(12393, 1);
    p.performAnimation(new core.Animation(819));
    f.animations.length = 0;
    await cancelShutdown(t);
    for (let i = 0; i < 5; i++) tick();
    assert.ok(!p.isTeleportingReturn());
    assert.ok(p.getMovementQueue().isMovementBlocked());
    assert.equal(p.getPacketSender().getVarbit(12393), 1);
    assert.deepEqual(f.animations, []);
  });
}

function recordGraphics(t, p) {
  const writes = [];
  const perform = p.performGraphic.bind(p);
  t.mock.method(p, "performGraphic", (...args) => {
    const result = perform(...args);
    writes.push(p.getGraphic().getId());
    return result;
  });
  return writes;
}

for (const [spell, begin] of Object.entries(LONG_CASTS)) {
  for (const locked of [false, true]) {
    test(`cancelled shutdown preserves a newer graphic for ${spell} ${locked ? "after" : "before"} lock`, async t => {
      const f = actor(t, []), { p } = f;
      let armed = false;
      const impact = new (class extends core.Task {
        execute() {
          if (!armed) return;
          p.performGraphic(new core.Graphic(111));
          this.stop();
        }
      })(1, {});
      core.TaskManager.submit(impact);
      t.after(() => impact.stop());
      await begin(f);
      for (let i = 0; i < 4; i++) tick();
      assert.ok(f.animations.includes(CHALK_CIRCLE));
      if (locked) for (let i = 0; i < 20 && !p.isTeleportingReturn(); i++) tick();
      assert.equal(p.isTeleportingReturn(), locked);
      await cancelShutdown(t);
      const writes = recordGraphics(t, p);
      armed = true;
      tick();
      assert.deepEqual(writes, [111]);
    });
  }
}

test("cancelled shutdown resets the cast graphic with an empty tick buffer", async t => {
  const { p } = await casting(t, LONG_CASTS["Lumbridge Home Teleport"]);
  await cancelShutdown(t);
  assert.equal(p.getGraphic(), null);
  const writes = recordGraphics(t, p);
  tick();
  assert.deepEqual(writes, [-1]);
});
