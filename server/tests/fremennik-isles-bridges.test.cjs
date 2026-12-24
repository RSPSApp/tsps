// Run after `yarn build`: node --test tests/fremennik-isles-bridges.test.cjs
//
// The Fremennik Isles' rope bridges: repairing the two broken ones and crossing them all (#6715 item 3). Real engine: every plugin
// loaded, the real map, real object clicks (ObjectActionPacketListener), client packets through ClientConnection and
// World.process() ticks. Only the socket is stubbed. Sources and timings: plugins/quests/fremennikisles/Bridges.FremennikIsles.js
// and the bridges' entries in plugins/skills/data/agility-shortcuts.json.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const LOGS = 10812, ROPE = 954, KNIFE = 946, COINS = 995;
const SHARK = 385, SWORD = 1277, INVENTORY = 149 << 16;
const LAY = 827, WORK = 5756, JUMP = 3067;
const PICK = 2581, HAMMER = 2101;
const MELEE = (541 << 16) | 23, MISSILES = (541 << 16) | 22;
const FLAGS = "quest.the_fremennik_isles.bridges";
const WEST = { x: 2314, south: 21310, north: 21311, varbit: 3313, gap: 21628, bit: 1 };
const MIDDLE = { x: 2355, south: 21312, north: 21313, varbit: 3314, gap: 21630, bit: 2 };
const RUNITE = { x: 2378, south: 21314, north: 21315, varbit: 3315 };
const REPAIR = 2, WALK = 1;
const EARLY = "The bridge is broken. I should speak to Thakkrad about repairing these.";
const FIXED = "I have already repaired this bridge; I can cross it.";
const RUNITE_REFUSAL = "Thakkrad will repair this bridge after you have completed all of Burgher Mawnis Burowgar's tasks.";
let core, quest, P;
let next = 0;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  noAdmin.mock.restore();
  core = PM.getCoreApi();
  P = core.PrayerHandler;
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const at of [[2314, 3843], [2355, 3843], [2378, 3843], [2343, 3824], [2317, 3827], [2336, 3807]]) core.RegionManager.loadMapFiles(...at);
  PM.emitServerStartup({});
  quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "the_fremennik_isles");
  assert.ok(quest, "The Fremennik Isles is registered");
});
after(() => PM.emitServerShutdown({}));

/** The materials for one repair, and a knife. */
const KIT = [[KNIFE, 1], [LOGS, 4], [ROPE, 4]];

function actor(t, { stage = 9, at = [2314, 3839, 0], items = KIT, levels = {}, flags = 0 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const connection = new ClientConnection(channel);
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  connection.player = player;
  player.setUsername(`bridges${next++}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...at));
  for (const skill of core.Skill.values()) {
    const level = levels[skill.getName?.()?.toLowerCase()] ?? 99;
    player.getSkillManager().setMaxLevels(skill, level, false).setCurrentLevels(skill, level, false);
  }
  player.setHitpoints(99);
  player.setAttribute(FLAGS, flags);
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  if (stage) quest.setStage(player, stage);
  for (const [id, amount] of items) for (let i = 0; i < (id === COINS ? 1 : amount); i++) player.getInventory().adds(id, id === COINS ? amount : 1);

  const f = { player, connection, messages: [], log: [], start: 0 };
  const sender = player.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  const heard = (text) => { if (!/new music track/.test(text)) f.messages.push(text); };
  t.mock.method(sender, "sendMessage", (text) => { heard(text); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, text, ...rest) => { heard(text); return typed(type, text, ...rest); });
  const note = (...entry) => f.log.push([f.now(), ...entry]);
  const animate = player.performAnimation.bind(player);
  t.mock.method(player, "performAnimation", (value) => { if (value.getId() !== 65535 && value.getId() !== -1) note("anim", value.getId()); animate(value); });
  const face = player.setPositionToFace.bind(player);
  t.mock.method(player, "setPositionToFace", (tile, ...rest) => {
    if (!tile) return face(tile, ...rest);
    const [dx, dy] = [tile.getX() - player.getLocation().getX(), tile.getY() - player.getLocation().getY()];
    note("face", Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "east" : "west") : dy > 0 ? "north" : "south");
    return face(tile, ...rest);
  });
  const varbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => {
    if ([WEST.varbit, MIDDLE.varbit, RUNITE.varbit].includes(id) && sender.getVarbit(id) !== value) note("varbit", id, value);
    return varbit(id, value);
  });
  const object = sender.sendObject.bind(sender);
  t.mock.method(sender, "sendObject", (value) => {
    const tile = value.getLocation();
    if (tile.getY() > 3839 && tile.getY() < 3848) note("loc", value.getId(), tile.getY(), value.getFace());
    return object(value);
  });
  const sound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (id, ...rest) => { note("sound", id, rest[1]); return sound(id, ...rest); });
  const areaSound = sender.sendAreaSound.bind(sender);
  t.mock.method(sender, "sendAreaSound", (id, x, y, level, loops, delay, radius, ...rest) => {
    if (id === PICK || id === HAMMER) note("heard", id, x, y, radius);
    return areaSound(id, x, y, level, loops, delay, radius, ...rest);
  });
  const pace = player.setTemporaryMovementType.bind(player);
  t.mock.method(player, "setTemporaryMovementType", (type) => { if (type) note("pace", type); pace(type); });
  f.now = () => core.World.getProcessCycle() - f.start;
  f.y = () => player.getLocation().getY();
  f.at = () => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
  f.has = (id) => player.getInventory().getAmount(id);
  f.materials = () => [f.has(LOGS), f.has(ROPE)];
  f.seen = (kind) => f.log.filter((entry) => entry[1] === kind).map(([tick, , ...rest]) => [tick, ...rest]);
  f.text = () => String(player.getDialogueManager().getCurrent()?.getText?.() ?? "");
  t.after(() => {
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    tick(2);
  });
  return f;
}

const tick = (n = 1) => { for (let i = 0; i < n; i++) core.World.process(); };
function until(what, done, limit = 60) {
  for (let i = 0; i < limit; i++) {
    if (done()) return i;
    tick();
  }
  assert.fail(`${limit} ticks without: ${what}`);
}
function click(f, bridge, end, option) {
  new ObjectActionPacketListener().executeAction(f.player, bridge[end], bridge.x, end === "south" ? 3840 : 3847, option);
}
async function press(f, widgetId, buttonNum = 1, item = { slot: -1 }) {
  await f.connection.dispatch([{ type: "widget_action", groupId: widgetId >>> 16, childId: widgetId & 0xffff, widgetId, ...item, buttonNum }]);
  f.connection.processTurnPackets();
}

/** The player's y and materials at the end of every tick from now, until `done`; tick 0 is the first logs' tick. */
function record(f, done) {
  const steps = [];
  for (let i = 0; i < 80 && !done(); i++) {
    const before = f.materials();
    const from = f.y();
    tick();
    if (f.y() !== from) steps.push([f.now(), "y", f.y()]);
    const after = f.materials();
    if (after[0] !== before[0]) steps.push([f.now(), "logs", after[0] - before[0]]);
    if (after[1] !== before[1]) steps.push([f.now(), "rope", after[1] - before[1]]);
  }
  const first = steps.find((entry) => entry[1] === "logs")?.[0];
  assert.ok(first != null, "the repair used logs");
  const shift = (list) => list.map(([at, ...rest]) => [at - first, ...rest]);
  return { steps: shift(steps), log: shift(f.log), end: f.now() - first };
}
const of = (list, kind) => list.filter((entry) => entry[1] === kind).map(([at, , ...rest]) => [at, ...rest]);

/** Runs a repair to its end. */
function repair(f, bridge, end) {
  f.start = core.World.getProcessCycle();
  f.log.length = f.messages.length = 0;
  click(f, bridge, end, REPAIR);
  const far = end === "south" ? 3848 : 3839;
  return record(f, () => f.y() === far && f.player.getCombat().isHeldStall() === false);
}

for (const [name, bridge, end] of [["west", WEST, "south"], ["middle", MIDDLE, "south"], ["west, from the north", WEST, "north"]]) {
  test(`Repair plays both gaps, step for step (${name})`, (t) => {
    const north = end === "south";
    const f = actor(t, { at: [bridge.x, north ? 3839 : 3848, 0] });
    const bystander = actor(t, { at: [bridge.x + 3, 3839, 0] });
    bystander.start = core.World.getProcessCycle();
    const { steps, log, end: released } = repair(f, bridge, end);
    const y = (n) => (north ? 3839 + n : 3848 - n);
    assert.deepEqual(of(steps, "y"), [
      [-3, y(1)], [-2, y(3)], [4, y(4)], [17, y(5)], [29, y(7)], [30, y(8)], [31, y(9)],
    ], "the walk: to the first gap, over each gap as it is mended, then off the far end");
    assert.deepEqual(of(log, "pace"), [[-2, 1], [29, 1]], "two tiles a tick, at a walk");
    assert.equal(released, 33);
    assert.deepEqual(of(steps, "logs"), [[0, -2], [14, -2]]);
    assert.deepEqual(of(steps, "rope"), [[5, -2], [19, -2]]);
    assert.deepEqual(of(log, "anim"), [[0, LAY], [5, LAY], [6, WORK], [14, LAY], [19, LAY], [20, WORK]]);
    const along = north ? "north" : "south";
    assert.deepEqual(of(log, "face").filter(([at]) => at > -2), [[-1, along], [5, "east"], [14, along], [18, "west"], [28, along]]);
    const sounds = [[0, PICK, y(3)], [5, PICK, y(4)], [6, HAMMER, y(4)], [14, PICK, y(4)], [19, PICK, y(5)], [20, HAMMER, y(5)]];
    assert.deepEqual(of(log, "heard"), sounds.map(([at, id, tile]) => [at, id, bridge.x, tile, 5]));
    assert.deepEqual(bystander.seen("heard").map(([, ...rest]) => rest), of(log, "heard").map(([, ...rest]) => rest), "players nearby hear it too");
    // Each gap's own piece keeps its rotation; the near one is a whole piece of its own until the varbit covers both.
    const near = y(4), face = near === 3843 ? 0 : 2;
    assert.deepEqual(of(log, "loc"), [[4, 21509, near, face], [17, bridge.gap, near, face]]);
    assert.deepEqual(of(log, "varbit"), [[17, bridge.varbit, 1]]);
    assert.deepEqual(f.messages, [], "live sends no message");
    assert.deepEqual(f.materials(), [0, 0]);
    assert.equal(f.has(KNIFE), 1, "the knife stays");
    assert.equal(f.player.getAttribute(FLAGS), bridge.bit, "saved");
    assert.equal(f.player.isDelayed(), false);
  });
}

test("each repair refuses first, and takes nothing", (t) => {
  const tried = (options, bridge = WEST) => {
    const f = actor(t, { at: [bridge.x, 3839, 0], ...options });
    const before = f.materials();
    click(f, bridge, "south", REPAIR);
    tick(4);
    assert.deepEqual(f.materials(), before, "nothing taken");
    assert.equal(f.y(), 3839, "still beside the bridge");
    assert.equal(f.player.getCombat().isHeldStall(), false);
    return f.messages.join("|");
  };
  assert.equal(tried({ stage: 8 }), EARLY, "before Thakkrad explains it");
  assert.equal(tried({ stage: 0 }), EARLY);
  assert.equal(tried({ items: [[LOGS, 4], [ROPE, 4]] }), "You will need a knife to repair the bridge.");
  assert.equal(tried({ levels: { construction: 19 } }), "You need a Construction level of 20 to repair the bridge.");
  assert.equal(tried({ items: [[KNIFE, 1], [LOGS, 3], [ROPE, 4]] }), "You need four split logs to repair the bridge.");
  assert.equal(tried({ items: [[KNIFE, 1], [LOGS, 4], [ROPE, 3]] }), "You need four lengths of rope to repair the bridge.");
  assert.equal(tried({ flags: 1 }), FIXED);
  assert.equal(tried({ flags: 1, stage: 10 }), FIXED);
});

test("a boosted Construction level repairs (Wiki: boostable)", (t) => {
  const f = actor(t, { levels: { construction: 17 } });
  f.player.getSkillManager().setCurrentLevels(core.Skill.CONSTRUCTION, 20, false);
  repair(f, WEST, "south");
  assert.equal(f.player.getAttribute(FLAGS), 1);
});

test("prayer clicks made during the repair run in order as it ends; one that is on stays on (243/970784 t4336-4370)", async (t) => {
  const f = actor(t);
  const on = (prayer) => P.isActivated(f.player, prayer) === true;
  const both = () => [on(P.PROTECT_FROM_MELEE), on(P.PROTECT_FROM_MISSILES)];
  P.activatePrayerPrayerId(f.player, P.THICK_SKIN);
  click(f, WEST, "south", REPAIR);
  until("the bridge", () => f.y() === 3840);
  await press(f, MELEE);
  until("the first logs", () => f.has(LOGS) === 2);
  await press(f, MISSILES);
  for (let i = 0; i < 60 && f.player.getCombat().isHeldStall(); i++) {
    assert.deepEqual([...both(), on(P.THICK_SKIN)], [false, false, true], "nothing changes on the bridge");
    tick();
  }
  assert.deepEqual([f.y(), ...both(), on(P.THICK_SKIN)], [3848, false, true, true], "melee, then missiles in its place");
  await press(f, MELEE);
  assert.deepEqual(both(), [true, false], "and at once again after it");
});

test("the quick-prayer orb waits for the repair's end too; a death or a kick loses the clicks", async (t) => {
  const orb = core.CacheDefinitions.getComponentId("orbs:prayerbutton");
  const start = async () => {
    const f = actor(t);
    f.player.getQuickPrayers().toggle(P.PROTECT_FROM_MELEE);
    click(f, WEST, "south", REPAIR);
    until("the first logs", () => f.has(LOGS) === 2);
    await press(f, orb);
    f.on = () => P.isActivated(f.player, P.PROTECT_FROM_MELEE) === true;
    assert.equal(f.on(), false);
    return f;
  };
  const done = await start();
  until("the far end", () => !done.player.getCombat().isHeldStall());
  assert.equal(done.on(), true);
  const dead = await start();
  dead.player.setHitpoints(0);
  until("the repair's end", () => !dead.player.getCombat().isHeldStall());
  assert.equal(dead.on(), false);
  const kicked = await start();
  core.World.getPlayers().removes(kicked.player);
  assert.deepEqual([kicked.at(), kicked.on()], [[2314, 3848, 0], false]);
});

test("the inventory, worn items and spells do nothing during the repair", async (t) => {
  const f = actor(t, { items: [...KIT, [SHARK, 1], [SWORD, 1]] });
  const slotOf = (id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
  // The RuneLite gateway sends every inventory option as a button (IF_BUTTONX on 149:0), which the repair's stall lets through.
  const use = (id, buttonNum) => press(f, INVENTORY, buttonNum, { slot: slotOf(id), itemId: id });
  const tried = async () => {
    await use(LOGS, 7); // Drop
    await use(ROPE, 7);
    await use(SHARK, 2); // Eat
    await use(SWORD, 3); // Wield
    await press(f, core.CacheDefinitions.getComponentId("magic_spellbook:varrock_teleport"));
    tick();
  };
  f.player.setHitpoints(50);
  click(f, WEST, "south", REPAIR);
  until("the bridge", () => f.y() === 3842);
  await tried();
  assert.deepEqual([...f.materials(), f.has(SHARK), f.has(SWORD), f.player.getHitpoints()], [4, 4, 1, 1, 50], "nothing dropped, eaten or wielded");
  until("the far end", () => f.y() === 3848 && !f.player.getCombat().isHeldStall());
  assert.deepEqual([f.materials(), f.player.getAttribute(FLAGS), f.at()], [[0, 0], 1, [2314, 3848, 0]]);
  await use(SWORD, 3);
  tick();
  assert.equal(f.has(SWORD), 0, "and work again after it");
});

test("hits taken during the repair land together after it", (t) => {
  const f = actor(t);
  click(f, WEST, "south", REPAIR);
  until("the first logs", () => f.has(LOGS) === 2);
  // A hit from an attacker that has left the world is dropped, so the troll stands in it, too far off to join in.
  const troll = core.NPC.create(core.NpcIdentifiers.ICE_TROLL_MALE, new core.Location(2355, 3860, 0));
  assert.equal(core.World.getNpcs().add(troll), true);
  t.after(() => core.World.getNpcs().removes(troll));
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
  for (let i = 0; i < 3; i++) {
    CombatFactory.addPendingHit(new PendingHit(troll, f.player, CombatFactory.RANGED_COMBAT, { delay: 1, damage: 4, rollAccuracy: false }));
    tick(3);
  }
  assert.equal(f.player.getHitpoints(), 99, "none lands on the bridge");
  const drops = [];
  for (let i = 0, last = 99; i < 60 && drops.length === 0; i++, last = f.player.getHitpoints()) {
    tick();
    if (f.player.getHitpoints() !== last) drops.push([f.y(), last - f.player.getHitpoints()]);
  }
  assert.deepEqual(drops, [[3848, 12]], "all three in one tick, at the far end");
});

test("the Logout button waits; a kick mid-repair still leaves the bridge repaired and the player off it", (t) => {
  const f = actor(t);
  click(f, WEST, "south", REPAIR);
  until("the first logs", () => f.has(LOGS) === 2);
  assert.notEqual(PM.emitCanLogout(f.player), null, "the button is refused");
  core.World.getPlayers().removes(f.player);
  assert.deepEqual(f.at(), [2314, 3848, 0], "saved beyond the bridge");
  assert.equal(f.player.getAttribute(FLAGS), 1);
  assert.deepEqual(f.materials(), [0, 0], "and paid for");
});

test("a kick before the first logs is no way over the broken bridge", (t) => {
  for (const [end, home] of [["south", 3839], ["north", 3848]]) {
    const f = actor(t, { at: [2314, home, 0] });
    click(f, WEST, end, REPAIR);
    until("the bridge", () => f.y() !== home);
    core.World.getPlayers().removes(f.player);
    assert.deepEqual([f.at(), f.materials(), f.player.getAttribute(FLAGS)], [[2314, home, 0], [4, 4], 0]);
  }
});

test("a death mid-repair pays for it; a quest started over mid-repair leaves its bridge broken", (t) => {
  const dead = actor(t);
  click(dead, WEST, "south", REPAIR);
  until("the first logs", () => dead.has(LOGS) === 2);
  dead.player.setHitpoints(0);
  tick();
  until("back on their feet", () => dead.player.getHitpoints() > 0 && !dead.player.isDyingFunction?.());
  assert.equal(dead.player.getAttribute(FLAGS), 1);
  assert.equal(dead.player.getCombat().isHeldStall(), false);
  assert.equal(dead.player.isDelayed(), false);

  const reset = actor(t);
  click(reset, WEST, "south", REPAIR);
  until("the first logs", () => reset.has(LOGS) === 2);
  quest.setStage(reset.player, 0);
  until("the far end", () => reset.y() === 3848 && !reset.player.getCombat().isHeldStall());
  assert.deepEqual([reset.player.getAttribute(FLAGS), reset.player.getPacketSender().getVarbit(WEST.varbit)], [0, 0]);
});

test("cut short before the first logs, a repair costs nothing; after them, it counts", (t) => {
  const early = actor(t);
  click(early, WEST, "south", REPAIR);
  until("the bridge", () => early.y() === 3842);
  early.player.moveTo(new core.Location(2314, 3830, 0));
  tick(3);
  assert.deepEqual([early.materials(), early.player.getAttribute(FLAGS), early.y()], [[4, 4], 0, 3830]);
  assert.equal(early.player.getCombat().isHeldStall(), false);
  assert.equal(early.player.isDelayed(), false);

  const late = actor(t);
  click(late, WEST, "south", REPAIR);
  until("the first logs", () => late.has(LOGS) === 2);
  tick(6);
  late.player.moveTo(new core.Location(2314, 3830, 0));
  tick(3);
  assert.deepEqual([late.materials(), late.player.getAttribute(FLAGS), late.y()], [[0, 0], 1, 3830]);
  assert.equal(late.player.getPacketSender().getVarbit(WEST.varbit), 1);
  assert.deepEqual(late.seen("loc").at(-1).slice(1), [WEST.gap, 3843, 0], "the near gap is the map's own piece again");
});

test("the bridges look as the player left them: at login, by stage and when the quest starts over", (t) => {
  const shown = (f) => [WEST, MIDDLE, RUNITE].map(({ varbit }) => f.player.getPacketSender().getVarbit(varbit));
  const login = (options) => {
    const f = actor(t, options);
    for (const { varbit } of [WEST, MIDDLE]) f.player.getPacketSender().sendVarbit(varbit, 0);
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    return f;
  };
  assert.deepEqual(shown(login({ flags: 0 })), [0, 0, 0]);
  assert.deepEqual(shown(login({ flags: 1 })), [1, 0, 0]);
  assert.deepEqual(shown(login({ flags: 2 })), [0, 1, 0]);
  assert.deepEqual(shown(login({ flags: 0, stage: 10 })), [1, 1, 0], "a stage that comes after the repairs");
  const done = login({ flags: 0, stage: 340 });
  assert.deepEqual(shown(done), [1, 1, 0], "the runite bridge keeps its broken look after the quest (capture 3026)");
  quest.setStage(done.player, 0);
  assert.deepEqual([shown(done), done.player.getAttribute(FLAGS)], [[0, 0, 0], 0]);
  const half = actor(t, { flags: 3 });
  quest.setStage(half.player, 0);
  quest.setStage(half.player, 9);
  assert.deepEqual(shown(half), [0, 0, 0], "a quest started over needs them repaired again");
});

/** Ticks and tiles of a crossing, from the first step's tick (1). */
function cross(f, bridge, end, option = WALK, y = { south: 3840, north: 3847 }[end]) {
  f.start = core.World.getProcessCycle();
  f.log.length = f.messages.length = 0;
  const steps = [];
  for (let i = 0, from = f.y(); i < 20; i++, from = f.y()) {
    if (i === 0) new ObjectActionPacketListener().executeAction(f.player, bridge[end], bridge.x, y, option);
    else tick();
    if (f.y() !== from) steps.push([f.now(), f.y()]);
  }
  const first = steps[0]?.[0] ?? 1;
  return steps.map(([at, tile]) => [at - first + 1, tile]);
}

test("a repaired bridge is walked across at live's pace, both ways, at any Agility level", (t) => {
  const f = actor(t, { flags: 3, levels: { agility: 1 } });
  assert.deepEqual(cross(f, WEST, "south"), [[1, 3840], [2, 3841], [3, 3842], [4, 3844], [5, 3846], [6, 3847], [7, 3848]]);
  assert.deepEqual(f.messages, []);
  assert.deepEqual(f.seen("anim"), []);
  assert.deepEqual(cross(f, WEST, "north"), [[1, 3847], [2, 3846], [3, 3845], [4, 3843], [5, 3841], [6, 3840], [7, 3839]]);
});

test("the unbroken bridges need no Agility level either", (t) => {
  for (const [bridge, from, south] of [[{ x: 2317, south: 21306 }, 3823, 3824], [{ x: 2343, south: 21308 }, 3820, 3821]]) {
    const f = actor(t, { stage: 0, at: [bridge.x, from, 0], levels: { agility: 1 } });
    assert.deepEqual(cross(f, bridge, "south", WALK, south).at(-1), [7, from + 9]);
    assert.deepEqual(f.messages, []);
  }
});

test("one click crosses from anywhere on the bank, also from tiles beyond the bridge's end", (t) => {
  const banks = [
    [{ x: 2317, north: 21307 }, "north", 3831, 3823, [[2321, 3831], [2329, 3825]]],
    [{ x: 2343, north: 21309 }, "north", 3828, 3820, [[2346, 3828], [2353, 3824]]],
    [{ x: 2317, south: 21306 }, "south", 3824, 3832, [[2316, 3821]]],
    [WEST, "north", 3847, 3839, [[2313, 3850]]],
  ];
  for (const [bridge, end, y, far, from] of banks) for (const tile of from) {
    const f = actor(t, { stage: 340, flags: 3, at: [...tile, 0], levels: { agility: 1 } });
    new ObjectActionPacketListener().executeAction(f.player, bridge[end], bridge.x, y, WALK);
    until(`${end} end ${bridge[end]} from ${tile}`, () => f.y() === far);
    tick(2);
    assert.deepEqual([f.at(), f.messages], [[bridge.x, far, 0], []]);
  }
});

test("a broken bridge can't be crossed", (t) => {
  const f = actor(t);
  assert.deepEqual(cross(f, WEST, "south"), []);
  assert.deepEqual(f.messages, [EARLY]);
  const middleOnly = actor(t, { flags: 2 });
  assert.deepEqual(cross(middleOnly, WEST, "south"), []);
});

test("the bridge to the mine: Thakkrad's line until the quest is done, then live's jump at 40 Agility", (t) => {
  const early = actor(t, { stage: 20, at: [2378, 3839, 0] });
  assert.deepEqual(cross(early, RUNITE, "south"), []);
  assert.deepEqual(early.messages, [RUNITE_REFUSAL]);
  const weak = actor(t, { stage: 340, at: [2378, 3839, 0], levels: { agility: 39 } });
  assert.deepEqual(cross(weak, RUNITE, "south"), []);
  assert.deepEqual(weak.messages, ["You need an Agility level of at least 40 to attempt this."]);
  const f = actor(t, { stage: 340, at: [2378, 3839, 0], levels: { agility: 40 } });
  assert.deepEqual(cross(f, RUNITE, "south"), [[1, 3840], [2, 3841], [3, 3842], [5, 3845], [6, 3846], [7, 3847], [8, 3848]]);
  const jump = f.seen("anim").find(([, id]) => id === JUMP);
  assert.deepEqual(f.seen("sound").map(([at, id, delay]) => [at - jump[0], id, delay]), [[0, 2465, 20]]);
  assert.deepEqual(f.messages, []);
  assert.deepEqual(cross(f, RUNITE, "north"), [[1, 3847], [2, 3846], [3, 3845], [5, 3842], [6, 3841], [7, 3840], [8, 3839]]);
});

test("Thakkrad leaves the split logs with the player, for the repairs", async (t) => {
  const f = actor(t, { stage: 8, at: [2334, 3806, 0], items: [[LOGS, 8], [ROPE, 8]] });
  const npc = core.NPC.create(core.NpcIdentifiers.MAWNIS_BUROWGAR, new core.Location(2335, 3806, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => core.World.getNpcs().removes(npc));
  tick(2);
  const talk = npc.getCurrentDefinition(f.player).getActions().indexOf("Talk-to") + 1;
  await PM.emitNpcInteraction({ player: f.player, npc, npcId: npc.getId(), definition: npc.getCurrentDefinition(f.player), clickType: talk, handled: false });
  for (let i = 0; i < 40 && f.player.getDialogueManager().getCurrent?.(); i++) {
    const group = f.player.getPacketSender().getChatboxGroupId();
    const child = [231, 217].includes(group) ? 5 : group === 229 ? 1 : group === 11 ? 4 : 0;
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: -1 }]);
    f.connection.processTurnPackets();
    tick();
  }
  assert.equal(quest.getStage(f.player), 9);
  assert.equal(f.has(COINS), 1500);
  assert.deepEqual(f.materials(), [8, 8]);
});
