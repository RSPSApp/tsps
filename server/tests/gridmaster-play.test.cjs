// Run after `yarn build`: node --test tests/gridmaster-play.test.cjs
// A Grid Master character: its start, the grid's variables read back the way the client's scripts
// read them, tile progress, and claiming rewards.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Item } = require("../dist/game/model/Item");
const { Location } = require("../dist/game/model/Location");
const { Graphic } = require("../dist/game/model/Graphic");
const { Animation } = require("../dist/game/model/Animation");
const { PlayerRights } = require("../dist/game/model/rights/PlayerRights");
const { PLAYER_PROFILES, profileStorageKey, otherProfiles } = require("../dist/game/entity/impl/player/persistence/PlayerProfile");
const Common = require("../plugins/modes/gridmaster/Common.GridMaster");
const Data = require("../plugins/modes/gridmaster/Data.GridMaster");
const Grid = require("../plugins/modes/gridmaster/Grid.GridMaster");
const plugin = require("../plugins/modes/GridMaster.plugin");

const hooks = { events: new Map(), login: [], xp: [], clicks: [], commands: new Map(), persisted: [], emitted: [] };
let worldProfile = null;
let nearBank = true;
const tasks = [];
// Dialogue and task stand-ins: a test reads the last chain shown and runs the delayed tasks itself.
class StatementDialogue { constructor(index, text) { this.text = text; } }
class OptionDialogue {
  constructor(index, action, ...options) { Object.assign(this, { action, options }); }
  setTitle(title) { this.title = title; return this; }
}
class DialogueChainBuilder {
  constructor() { this.chain = []; }
  add(...dialogues) { this.chain.push(...dialogues); return this; }
}
class Task { constructor(ticks) { this.ticks = ticks; } stop() {} }
const runTasks = () => tasks.splice(0).map((task) => (task.execute(), task.ticks));

function makeApi(config) {
  return {
    core: { CacheDefinitions, Item, Location, PlayerRights, Graphic, ItemIdentifiers: {}, MeleeCombatMethod: class {}, Bank: { getTabForItem: () => 0 }, Skill: require("../dist/game/model/Skill").Skill, Animation, StatementDialogue, OptionDialogue, DialogueChainBuilder, Task, TaskManager: { submit: (task) => tasks.push(task) } },
    getPluginConfig: (key, fallback) => (key in config ? config[key] : fallback),
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setWorldProfile: (profile) => { worldProfile = profile; },
    persistAttribute: (key) => hooks.persisted.push(key),
    onPlayerLogin: (handler) => hooks.login.push(handler),
    onCanGainExperience: (handler) => hooks.xp.push(handler),
    registerRunEnergyDrainModifier() {},
    onNpcBeforeDeath() {},
    onNpcDeath() {},
    onInterfaceActionClick: (handler) => hooks.clicks.push(handler),
    onItemAction: (name, actions) => hooks.commands.set(`item:${name}`, actions),
    onServerStartup: () => {},
    onNpcInteraction: () => {},
    onSpellRuneBypass: () => {},
    onCombatHitResolved: () => {},
    onCombatHitDamage: () => {},
    registerCombatSpecial: () => {},
    registerCommand: (name, handler) => hooks.commands.set(name, handler),
    onCustomEvent: (name, handler) => hooks.events.set(name, [...(hooks.events.get(name) ?? []), handler]),
    emitCustomEvent: (name, payload) => {
      hooks.emitted.push({ name, payload });
      for (const handler of hooks.events.get(name) ?? []) handler(payload);
    },
  };
}

function makePlayer(profile = "gridmaster") {
  const attributes = new Map();
  const sent = { varps: new Map(), varbits: new Map(), messages: [], subs: [], closed: [], sounds: [] };
  const items = [];
  const shown = [];
  const sender = {
    closeSubInterface: (uid) => (sent.closed.push(uid), sender),
    sendSoundEffect: (id, loops, delay) => (sent.sounds.push([id, delay]), sender),
    sendInterfaceRemoval: () => sender,
    sendInterfaceFlagsRange: (...args) => (sent.flags ??= []).push(args) && sender,
    isSubInterfaceOpen: (group) => sent.subs.some((args) => args[1] === group) && !sent.shut?.includes(group),
    closeInterface: (group) => ((sent.shut ??= []).push(group), sender),
    sendConfig: (id, value) => (sent.varps.set(id, value), sender),
    sendVarbit: (id, value) => (sent.varbits.set(id, value), sender),
    sendMessage: (text) => (sent.messages.push(text), sender),
    sendSubInterface: (...args) => (sent.subs.push(args), sender),
  };
  const player = {
    sent, items, shown, graphics: [],
    sendMessage: (text) => sent.messages.push(text),
    getSkillManager: () => ({ setExperiences() {}, setMaxLevels() {}, setCurrentLevels() {} }),
    getDialogueManager: () => ({ startDialogues: (builder) => shown.push(builder.chain) }),
    performGraphic(graphic) { this.graphics.push(graphic.getId()); },
    performAnimation(animation) { this.animation = animation.getId(); },
    getProfile: () => profile,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    freeSlots: 28, banked: [], bankFull: false,
    getBank() {
      return {
        getAddableAmount: (item) => (this.bankFull ? 0 : item.getAmount()),
        add: (item) => this.banked.push([item.getId(), item.getAmount()]),
      };
    },
    getInventory: () => ({
      getFreeSlots: () => player.freeSlots,
      contains: () => false,
      add: (item) => items.push([item.getId(), item.getAmount()]),
      forceAdd: (_player, item) => items.push([item.getId(), item.getAmount()]),
    }),
    moveTo(location) { this.location = location; },
  };
  return player;
}

let grid;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  plugin.register(makeApi({ "GridMaster:enabled": true }));
  hooks.events.set("league:near-bank", [(query) => { query.near = nearBank; }]);
  grid = Data.load(CacheDefinitions);
});

const varp = (player, name) => player.sent.varps.get(CacheDefinitions.getVarpId(name));
const varbit = (player, name) => player.sent.varbits.get(CacheDefinitions.getVarbitId(name));
const finish = (player, id) => {
  const tile = grid.tiles[id];
  if (!tile.bitcount) return Grid.progress({ player, tile: id, amount: tile.count });
  for (let bit = 0; bit < tile.count; bit++) Grid.progress({ player, tile: id, bit });
};
// The client's own readings: script 8281 (tile complete) and 8274/8275/8294 (reward taken).
const clientComplete = (player, id) => ((varp(player, `bingo_challenge_complete_var_${Math.floor(id / 32)}`) >>> (id % 32)) & 1) === 1;
const clientTaken = (player, slot) => (varp(player, `bingo_rewards_perm_${Math.floor(slot / 16)}`) >>> ((slot % 16) * 2)) & 3;
/** if_triggeroplocal's ints: zigzag varints. */
const ints = (...values) => Buffer.from(values.flatMap((value) => {
  let rest = ((value << 1) ^ (value >> 31)) >>> 0;
  const bytes = [];
  do { bytes.push((rest & 0x7f) | (rest > 0x7f ? 0x80 : 0)); rest >>>= 7; } while (rest);
  return bytes;
}));
const click = (player, args, extra = {}) => {
  const event = { player, buttonId: Grid.CLAIM_COMPONENT, scriptTrigger: true, argsData: ints(...args), handled: false, ...extra };
  Grid.gridTrigger(event);
  return event;
};

test("Grid Master characters have a save of their own", () => {
  assert.equal(worldProfile, "gridmaster");
  assert.ok(PLAYER_PROFILES.includes("gridmaster"));
  assert.equal(profileStorageKey("zed", "gridmaster"), "gridmaster:zed");
  assert.ok(otherProfiles("gridmaster").includes("main"));
});

test("a world without the setting registers nothing", () => {
  const count = hooks.login.length;
  plugin.register(makeApi({}));
  assert.equal(hooks.login.length, count);
  // Back to the enabled world, without registering its handlers a second time.
  Common.init(makeApi({ "GridMaster:enabled": true }));
});

test("every start quest and starter item name resolves", () => {
  for (const [name] of Common.DATA.starterKit) assert.notEqual(CacheDefinitions.getObjId(name), null, name);
  assert.equal(new Set(Common.DATA.startQuests).size, Common.DATA.startQuests.length);
});

test("a new character starts in Lumbridge with the kit, the quests and the client's feature flag", () => {
  const player = makePlayer();
  hooks.emitted.length = 0;
  hooks.login[0]({ player, isNewAccount: true });
  assert.deepEqual([player.location.getX(), player.location.getY()], [3221, 3219]);
  assert.ok(player.items.some(([id]) => id === CacheDefinitions.getObjId("dramen_staff")));
  const quests = hooks.emitted.find((entry) => entry.name === "league:complete-quests").payload;
  assert.equal(quests.items, false);
  assert.equal(varp(player, "feature_flags_cached") & 8, 8);
  assert.equal(varp(player, "event_points_completed"), 0);
  assert.equal(varbit(player, "bingo_initial_setup_done"), 1);
});

test("a main character gets nothing", () => {
  const player = makePlayer("main");
  hooks.login[0]({ player, isNewAccount: true });
  Grid.progress({ player, tile: 0 });
  assert.equal(player.items.length + player.sent.varps.size + player.sent.messages.length, 0);
  assert.equal(click(player, [0, 16, 0]).handled, false);
});

test("progress: the client reads the tile, its count and its points; it completes once", () => {
  const player = makePlayer();
  const herbs = grid.tiles[27];
  Grid.progress({ player, tile: 27 });
  assert.equal(varbit(player, "bingo_challenge_progress_27"), 1);
  assert.equal(clientComplete(player, 27), false);
  finish(player, 27);
  Grid.progress({ player, tile: 27 });
  assert.equal(varbit(player, "bingo_challenge_progress_27"), herbs.count);
  assert.equal(clientComplete(player, 27), true);
  assert.equal(varp(player, "event_points_completed"), herbs.points);
  assert.equal(varp(player, "event_points_claimed"), herbs.points);
  // As recorded (rsprox 3275).
  assert.deepEqual(player.sent.messages, [
    "You've progressed the Grid Tile: <col=035920>Clean Grimy Herbs</col>. Your progress is now 1/3",
    "Congratulations, you've completed the Grid Tile: <col=035920>Clean Grimy Herbs</col>.",
  ]);
  const popups = hooks.emitted.filter((entry) => entry.name === "notification:show" && entry.payload.player === player);
  assert.deepEqual(popups.map((entry) => entry.payload), [{
    player, title: "Grid Tile Completed!", text: "Tile Completed: <col=ffffff>Clean Grimy Herbs</col><br>", colour: 52292, jingle: { id: 283, length: 4500 },
  }]);
});

test("a finished tile flashes the orb until the orb opens the grid", () => {
  const player = makePlayer();
  finish(player, 24);
  assert.equal(varbit(player, "bingo_icon_flash"), 1);
  assert.equal(click(player, [], { buttonId: (160 << 16) | 1 }).handled, true);
  assert.equal(varbit(player, "bingo_icon_flash"), 0);
  assert.equal(player.sent.subs.length, 1);
});

test("a claim that gives items needs a bank; delivery shows five ticks later", () => {
  const player = makePlayer();
  finish(player, 0);
  finish(player, 24);
  tasks.length = 0;
  nearBank = false;
  click(player, [0, grid.tiles[0].slot, 0]);
  click(player, [0, grid.tiles[24].slot, 0]);
  nearBank = true;
  assert.deepEqual(Grid.state(player).claimed, {});
  assert.deepEqual(player.shown.map((chain) => chain[0].text), [
    "You must be within a bank or near the Sage to unlock this reward as it gives you items.",
    "You must be within a bank or near the Sage to unlock this as it gives you items.",
  ]);
  click(player, [0, grid.tiles[24].slot, 0]);
  assert.deepEqual(player.sent.sounds, [[4215, 8], [4211, 44], [4213, 80], [4212, 104]]);
  assert.deepEqual([player.animation, player.graphics], [8524, [3456]]);
  assert.equal(player.sent.closed.length, 1);
  assert.equal(player.shown.length, 2);
  assert.deepEqual(runTasks(), [5]);
  assert.equal(player.shown.at(-1)[0].text, "You receive an Echo pickaxe.");
  assert.equal(player.sent.messages.at(-1), "You receive an Echo pickaxe.");
});

test("a quest reward warns and asks before it is claimed", () => {
  const player = makePlayer();
  const tile = grid.tiles.find((entry) => grid.slots[entry.slot][0].quests.length);
  finish(player, tile.id);
  click(player, [0, tile.slot, 0]);
  const [warning, question] = player.shown.at(-1);
  assert.match(warning.text, /pre-requisite quests/);
  assert.deepEqual(question.options, ["Yes!", "No."]);
  assert.equal(question.title, `Are you sure you want to claim the<br>'${grid.slots[tile.slot][0].name}' reward now?`);
  // The client's choice counts from 1.
  question.action.executeOption(2);
  assert.deepEqual(Grid.state(player).claimed, {});
  question.action.executeOption(1);
  assert.equal(clientTaken(player, tile.slot), 1);
});

test("a bit-counted tile needs each of its parts, not one part repeated", () => {
  const player = makePlayer();
  const tile = grid.tiles.find((entry) => entry.bitcount);
  for (let n = 0; n < tile.count; n++) Grid.progress({ player, tile: tile.id, bit: 0 });
  Grid.progress({ player, tile: tile.id, bit: tile.count });
  Grid.progress({ player, tile: tile.id });
  assert.equal(clientComplete(player, tile.id), false);
  finish(player, tile.id);
  assert.equal(clientComplete(player, tile.id), true);
});

test("tile 32 and above use the second completion variable", () => {
  const player = makePlayer();
  finish(player, 48);
  assert.equal(clientComplete(player, 48), true);
  assert.equal(varp(player, "bingo_challenge_complete_var_0"), 0);
});

test("claim: only an earned, unclaimed slot, once, with the chosen reward", () => {
  const player = makePlayer();
  const centre = grid.tiles[24];
  click(player, [0, centre.slot, 1]);
  assert.equal(clientTaken(player, centre.slot) ?? 0, 0);
  finish(player, 24);
  assert.equal(click(player, [0, centre.slot, 1]).handled, true);
  assert.equal(clientTaken(player, centre.slot), 2);
  click(player, [0, centre.slot, 0]);
  assert.equal(clientTaken(player, centre.slot), 2);
  assert.equal(hooks.emitted.filter((entry) => entry.name === "gridmaster:reward-claimed" && entry.payload.player === player).length, 1);
});

test("claim: nonsense arguments change nothing", () => {
  const player = makePlayer();
  finish(player, 0);
  const slot = grid.tiles[0].slot;
  for (const args of [[], [0, slot], [1, slot, 0], [0, slot, 3], [0, slot, -1], [0, -1, 0], [0, 9999, 0], [0, slot, 0, 0]]) click(player, args);
  click(player, [0, slot, 0], { scriptTrigger: false });
  assert.deepEqual(Grid.state(player).claimed, {});
  assert.equal(player.items.length, 0);
});

test("an item reward is given; a line pays only when all seven tiles are done", () => {
  const player = makePlayer();
  finish(player, 0);
  click(player, [0, grid.tiles[0].slot, 0]);
  assert.deepEqual(player.items, [[31097, 1]]);
  for (const id of [1, 2, 3, 4, 5]) finish(player, id);
  assert.equal(Grid.isEarned(Grid.state(player), 0), false);
  finish(player, 6);
  assert.equal(Grid.isEarned(Grid.state(player), 0), true);
  // Live announces no row or column.
  assert.ok(!player.sent.messages.some((text) => /row 1/i.test(text)));
});

test("XP is 5x, and each claimed XP reward adds its percentage", () => {
  const player = makePlayer();
  const event = { player, multiplier: 1 };
  hooks.xp[0](event);
  assert.equal(event.multiplier, 5);
  const tile = grid.tiles.find((entry) => grid.slots[entry.slot].some((reward) => reward.xpAllStats > 0));
  finish(player, tile.id);
  click(player, [0, tile.slot, 0]);
  assert.equal(Grid.xpMultiplier(player), 7);
});

test("::grid opens the client's grid interface for a Grid Master character only", () => {
  const player = makePlayer();
  assert.equal(hooks.commands.get("grid")({ player }), true);
  assert.equal(player.sent.subs[0][1], CacheDefinitions.getInterfaceId("bingo_overlay"));
  assert.equal(hooks.commands.get("grid")({ player: makePlayer("main") }), false);
});

test("Complete Tutorial completes the centre tile, and the tutorial stops being drawn", () => {
  const player = makePlayer();
  Grid.sync(player);
  assert.equal(varbit(player, "bingo_tutorial"), 0);
  click(player, [], { buttonId: Grid.TUTORIAL_COMPONENT });
  assert.equal(clientComplete(player, 24), true);
  assert.equal(varbit(player, "bingo_tutorial"), 4);
});

const Rewards = require("../plugins/modes/gridmaster/Rewards.GridMaster");
const claimTile = (player, id, choice = 0) => {
  finish(player, id);
  click(player, [0, grid.tiles[id].slot, choice]);
};
const tileRewarding = (pattern) => grid.tiles.find((tile) => grid.slots[tile.slot].some((reward) => pattern.test(reward.name))).id;
const emittedFor = (player, name) => hooks.emitted.filter((entry) => entry.name === name && entry.payload.player === player);

test("the diary and combat achievement rewards ask for every one", () => {
  const player = makePlayer();
  claimTile(player, tileRewarding(/All Achievement Diaries/));
  claimTile(player, tileRewarding(/All Combat Achievements/));
  assert.equal(emittedFor(player, "diary:complete-all").length, 1);
  assert.equal(emittedFor(player, "combat-achievements:complete-all").length, 1);
});

test("every quest reward names a quest this server has", () => {
  const fs = require("fs");
  const dir = path.resolve(__dirname, "../plugins/quests/quests");
  const source = fs.readdirSync(dir).filter((file) => file.endsWith(".js")).map((file) => fs.readFileSync(path.join(dir, file), "utf8")).join("\n");
  const names = grid.slots.flat().filter((reward) => reward.quests.length).map((reward) => Common.DATA.questNames[reward.name] ?? reward.name);
  assert.equal(names.length, 7);
  for (const name of names) assert.ok(source.includes(`"${name}"`) || source.includes(`'${name}'`), name);
});

test("Event lamps: each claimed lamp pays once, the largest first", () => {
  const player = makePlayer();
  assert.equal(Rewards.nextAmount(player), null);
  claimTile(player, tileRewarding(/100k XP Lamp/));
  claimTile(player, tileRewarding(/25k XP Lamp/));
  assert.equal(Rewards.nextAmount(player), 100000);
  const lamp = {};
  let xp = 0;
  let held = lamp;
  player.getInventory = () => ({ get: () => held, deleteAtSlot: () => { held = null; } });
  player.getSkillManager = () => ({ getExperience: () => xp, addExperience: (_skill, amount) => { xp += amount; } });
  hooks.emitted.length = 0;
  assert.equal(Rewards.rub({ player, item: lamp, slot: 0 }), true);
  const { onConfirm } = hooks.emitted.find((entry) => entry.name === "xpreward:open").payload;
  assert.match(onConfirm({}, "Agility"), /100,000 Agility/);
  assert.equal(onConfirm({}, "Agility"), null, "a second confirm pays nothing");
  assert.equal(xp, 100000);
  assert.equal(Rewards.nextAmount(player), 25000);
});

test("each mastery reward raises all three styles a tier, six in the grid, with the cache's graphic", () => {
  const player = makePlayer();
  const slots = grid.slots.map((rewards, slot) => ({ slot, rewards })).filter(({ rewards }) => rewards.some((reward) => reward.masteries.length));
  assert.equal(slots.length, 6);
  hooks.emitted.length = 0;
  for (let id = 0; id < 49; id++) finish(player, id);
  for (const { slot } of slots) click(player, [0, slot, 0]);
  const tiers = emittedFor(player, "league:set-masteries").map((entry) => entry.payload.tier);
  assert.deepEqual(tiers, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...new Set(player.graphics)], [3457]);
});

test("the masteries' effects apply to a Grid Master character at the tier set", () => {
  const Masteries = require("../plugins/modes/leaguemasteries/Common.LeagueCombatMasteries");
  const attach = require("../plugins/modes/leaguemasteries/Unlock.LeagueCombatMasteries");
  const api = makeApi({ "GridMaster:enabled": true });
  api.registerCommand = () => {};
  Masteries.init(api);
  attach(api);
  const player = Object.assign(makePlayer(), { isPlayer: () => true });
  assert.equal(Masteries.has(player, "melee", 1), false);
  api.emitCustomEvent("league:set-masteries", { player, tier: 2 });
  assert.deepEqual(Masteries.masteries(player), { melee: 2, ranged: 2, magic: 2 });
  assert.equal(Masteries.has(player, "magic", 2), true);
  assert.equal(Masteries.has(player, "magic", 3), false);
  assert.ok(Masteries.passiveEffect(player, 1));
  assert.equal(varbit(player, "league_melee_progress") ?? player.sent.varbits.get(11580), 2);
  assert.equal(Masteries.isEchoes(player), false, "no points or tree");
});

test("the grid's X (the client's IF_CLOSE) closes the open grid, and does nothing when it is not open", () => {
  const player = makePlayer();
  const shut = () => {
    const event = { player, handled: false };
    Grid.closeRequest(event);
    return event.handled;
  };
  assert.equal(shut(), false);
  Grid.sync(player);
  player.getPacketSender().sendSubInterface((161 << 16) | 18, 926, 1);
  assert.equal(shut(), true);
  assert.deepEqual(player.sent.shut, [926]);
  assert.equal(shut(), false);
});

test("opening the grid enables its X (926:3, child 11), and a click on it closes the grid", () => {
  const player = makePlayer();
  Grid.sync(player);
  hooks.commands.get('grid')({ player, parts: ['grid'] });
  assert.deepEqual(player.sent.flags.at(-1), [(926 << 16) | 3, 11, 11, 1]);
  const event = { player, buttonId: (926 << 16) | 3, scriptTrigger: false, handled: false };
  Grid.gridTrigger(event);
  assert.equal(event.handled, true);
  assert.deepEqual(player.sent.shut, [926]);
});

test("a claim past a full inventory goes to the bank, and only past a full bank to the ground", () => {
  const player = makePlayer();
  nearBank = true;
  const slot = grid.slots.findIndex((choices) => choices?.[0]?.name === "Amulet of the Monarchs");
  for (let id = 0; id < grid.tiles.length; id++) finish(player, id);
  player.freeSlots = 0;
  assert.equal(Grid.claim(player, slot, 0), true);
  assert.deepEqual(player.banked, [[CacheDefinitions.getObjId("amulet_of_the_monarchs") ?? 30376, 1]]);
  assert.deepEqual(player.items, []);
  const full = makePlayer();
  for (let id = 0; id < grid.tiles.length; id++) finish(full, id);
  Object.assign(full, { freeSlots: 0, bankFull: true });
  Grid.claim(full, slot, 0);
  assert.deepEqual(full.banked, []);
  assert.equal(full.items.length, 1, "forceAdd, which drops it");
});

test("one of the three tool relics cannot be taken twice", () => {
  const player = makePlayer();
  nearBank = true;
  for (let id = 0; id < grid.tiles.length; id++) finish(player, id);
  const toolSlots = grid.slots.flatMap((choices, slot) => (choices?.[0]?.name === "Power Miner" ? [slot] : []));
  assert.equal(toolSlots.length, 3);
  assert.equal(Grid.claim(player, toolSlots[0], 0), true);
  assert.equal(Grid.claim(player, toolSlots[1], 0), false);
  assert.match(player.shown.at(-1)[0]?.text ?? JSON.stringify(player.shown.at(-1)), /already have/);
  assert.equal(Grid.claim(player, toolSlots[1], 1), true);
  assert.equal(Grid.claim(player, toolSlots[2], 2), true);
});

test("a claimed quest completes without item rewards, as live", () => {
  const player = makePlayer();
  nearBank = true;
  for (let id = 0; id < grid.tiles.length; id++) finish(player, id);
  const slot = grid.slots.findIndex((choices) => choices?.[0]?.name === "Monkey Madness II");
  hooks.emitted.length = 0;
  assert.equal(Grid.claim(player, slot, 0), true);
  const quests = hooks.emitted.find((entry) => entry.name === "league:complete-quests").payload;
  assert.deepEqual([quests.quests[0], quests.items, quests.announce], ["Monkey Madness II", false, false]);
  // The list completes in reverse: a requirement comes after what needs it.
  const at = (name) => quests.quests.indexOf(name);
  assert.ok(at("Freeing King Awowogei") > 0 && at("Monkey Madness I") > at("Freeing King Awowogei"), `the rescue the cache leaves out: ${quests.quests}`);
  assert.ok(at("Monkey Madness I") > 0, `prerequisites too: ${quests.quests}`);
  assert.ok(at("The Grand Tree") > at("Monkey Madness I"), "a requirement's own requirement completes first");
  assert.equal(new Set(quests.quests).size, quests.quests.length);
});

test("every quest reward claims its quest's prerequisites too, the renamed Desert Treasure II among them", () => {
  const player = makePlayer();
  nearBank = true;
  for (let id = 0; id < grid.tiles.length; id++) finish(player, id);
  const claimed = [];
  grid.slots.forEach((choices, slot) => choices?.forEach((reward, choice) => {
    if (!reward.quests.length) return;
    hooks.emitted.length = 0;
    const [claim] = [Grid.claim(player, slot, choice)];
    const quests = hooks.emitted.find((entry) => entry.name === "league:complete-quests")?.payload.quests;
    claimed.push([reward.name, claim, quests?.length]);
    if (reward.name === "Desert Treasure II") assert.ok(quests.includes("Desert Treasure I"), `${quests}`);
  }));
  assert.ok(claimed.length > 5, JSON.stringify(claimed));
});
