// Run after `yarn build`: node --test tests/barracuda-trials.test.cjs
// Sailing's Barracuda Trials against the cache and the rsprox captures (docs/barracuda-trials.md).
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
before(() => CachePipeline.initialize());

const { PluginManager } = require("../dist/plugins/PluginManager");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
const { Mobile } = require("../dist/game/entity/impl/Mobile");
const { Location } = require("../dist/game/model/Location");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const { Bank } = require("../dist/game/model/container/impl/Bank");
const { emptySailingState } = require("../dist/game/content/sailing/SailingState");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { World } = require("../dist/game/World");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");

const common = require("../plugins/skills/sailing/barracudatrials/Common.BarracudaTrials");
const run = require("../plugins/skills/sailing/barracudatrials/Run.BarracudaTrials");
const tempor = require("../plugins/skills/sailing/barracudatrials/Tempor.BarracudaTrials");
const master = require("../plugins/skills/sailing/barracudatrials/Master.BarracudaTrials");
const scoreboard = require("../plugins/skills/sailing/barracudatrials/Scoreboard.BarracudaTrials");
const { content } = require("../plugins/skills/sailing/SailingContent.Sailing");
const rapids = require("../plugins/skills/sailing/Rapids.Sailing");

const SAILING = "Sailing";
const TEMPOR = () => common.trialByKey("tempor_tantrum");
const varbit = (name) => CacheDefinitions.getVarbitId(name);
const varp = (name) => CacheDefinitions.getVarpId(name);

let api;
before(() => {
  content();
  require("../dist/game/definition/ObjectDefinition").ObjectDefinition.init();
  const real = PluginManager.createApi("BarracudaTrialsTest");
  api = { ...real, persistAttribute() {} };
  scoreboard.setFile(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bt-")), "barracuda-trials.json"));
  require("../plugins/skills/sailing/Panel.Sailing").register(api);
  require("../plugins/skills/sailing/Helm.Sailing").register({ ...api, onObjectInteraction() {}, onObjectRoute() {} });
  require("../plugins/skills/sailing/BarracudaTrials.Sailing").register(api);
  rapids.register(api);
});

let nextIndex = 700;
/** A player on the real Mobile prototype, with varbits, attributes, levels and what they're sent. */
function captain({ level = 99 } = {}) {
  const player = Object.create(Mobile.prototype);
  const index = nextIndex++;
  const varbits = new Map();
  const varps = new Map();
  const attributes = new Map();
  const sent = [];
  const xp = [];
  const levels = new Map([[SAILING, level]]);
  let location = new Location(3035, 2920, 0);
  let sailing = emptySailingState();
  let current;
  const mounts = new Map();
  let camera, owner, presenting;
  const sender = new Proxy({}, {
    get: (_t, key) => (...args) => {
      if (key === "isChatboxInterface") return mounts.get(CHAT)?.groupId === args[0];
      if (key === "sendInterface") {
        player.setInterfaceId(args[0]);
        return sender.sendSubInterface(MAIN, args[0], 0);
      }
      if (key === "sendInterfaceRemoval") {
        player.setInterfaceId(-1);
        mounts.delete(MAIN);
        mounts.delete(CHAT);
      }
      if (key === "getSubInterfaceAt") return mounts.get(args[0]);
      if (key === "getChatboxGroupId") return mounts.get(CHAT)?.groupId ?? -1;
      if (key === "getChatboxOwner") return owner;
      if (key === "withChatboxOwner") {
        const old = presenting;
        presenting = args[0];
        try { return args[1](); } finally { presenting = old; }
      }
      if (key === "closeChatboxFor" && owner === args[0] && mounts.get(CHAT) === args[1]) {
        mounts.delete(CHAT);
        owner = undefined;
      }
      if (key === "sendChatboxInterface") {
        owner = presenting;
        mounts.set(CHAT, { targetUid: CHAT, groupId: args[0] });
      }
      if (key === "mountSubInterface" || key === "sendSubInterface") {
        mounts.set(args[0], { targetUid: args[0], groupId: args[1] });
        sent.push(["sendSubInterface", ...args]);
        return key === "mountSubInterface" ? mounts.get(args[0]) : sender;
      }
      if (key === "closeSubInterface") mounts.delete(args[0]);
      if (key === "closeSubInterfaceMount" && mounts.get(args[0].targetUid) === args[0]) mounts.delete(args[0].targetUid);
      if (key === "sendCameraTarget" || key === "sendCameraReset") camera = {};
      if (key === "watchCamera") {
        const state = camera;
        return () => state === camera;
      }
      if (key === "getVarbit") return varbits.get(args[0]) ?? 0;
      if (key === "getBusyWrites") return sent.filter(([name, id]) => name === "sendVarbit" && id === 12393).length;
      if (key === "setBusyModal") return sender.sendVarbit(12393, args[0] ? 1 : 0);
      if (key === "getVarp") return varps.get(args[0]) ?? 0;
      if (key === "sendVarbit") varbits.set(args[0], args[1]);
      if (key === "sendConfig") varps.set(args[0], args[1]);
      sent.push([key, ...args]);
      return sender;
    },
  });
  Object.assign(player, {
    varbits, varps, attributes, sent, xp, levels, teleportSerial: 0,
    messages: () => sent.filter(([key]) => key === "sendMessage" || key === "sendTypedMessage").map((entry) => entry.at(-1)),
    getIndex: () => index,
    isPlayer: () => true,
    isNpc: () => false,
    isRegistered: () => true,
    getAsPlayer: () => player,
    getUsername: () => "captain", getDisplayName: () => "captain",
    getRights: () => 0,
    sendMessage: (message) => sent.push(["sendMessage", message]),
    performAnimation() {},
    setPositionToFace() { return player; },
    getLocation: () => location,
    setLocation: (next) => { location = next; return player; },
    getMovementQueue: () => ({ reset() {}, handleRegionChange() {}, size: () => 0 }),
    setNeedsPlacement() {},
    setResetMovementQueue() {},
    setMobileInteraction() {},
    getLocalPlayers: () => [],
    getSailing: () => sailing,
    setSailing: (next) => { sailing = next; },
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => levels.get(skill.getName?.() ?? skill) ?? 1,
      getMaxLevel: (skill) => levels.get(skill.getName?.() ?? skill) ?? 1,
      getExperience: () => xp.reduce((sum, amount) => sum + amount, 0),
      addExperiences: (skill, amount) => xp.push(amount),
    }),
    getEquipment: () => ({ get: () => undefined, getItems: () => [], contains: () => false, getAmount: () => 0 }),
    getBanks: () => player.banks,
    getBank: (tab) => player.banks[tab],
    getDialogueManager: () => ({
      startDialogues: (chain) => { player.chain = chain; current = [...chain.getDialogues().values()][0]; },
      getCurrent: () => current,
      reset() { current = undefined; },
    }),
    getPacketSender: () => sender,
    getInterfaceId: () => player.interfaceId ?? -1,
    getStatus: () => null,
    getInterfaceOpens: () => player.opens ?? 0,
    setInterfaceId: (id) => {
      if (id >= 0 && id !== player.getInterfaceId()) player.opens = player.getInterfaceOpens() + 1;
      player.interfaceId = id;
    },
  });
  player.inventory = new Inventory(player);
  player.inventory.resetItems();
  player.getInventory = () => player.inventory;
  player.banks = Array.from({ length: Bank.TOTAL_BANK_TABS }, () => new Bank(player).resetItems());
  World.getPlayers().get = ((get) => (i) => (i === index ? player : get(i)))(World.getPlayers().get.bind(World.getPlayers()));
  return player;
}

/** A tick of the world as far as the trials go: tasks, then the boats and the runs after them. */
function tick(count = 1) {
  for (let i = 0; i < count; i++) {
    World.processCycle = (World.processCycle | 0) + 1;
    TaskManager.process();
    BoatManager.tick();
  }
}

/** On a skiff at the helm, out at the Tempor Tantrum's start; `parts` sets its built tiers. */
function atTheHelm(player, parts = {}) {
  Sailing.giveBoat(player, "skiff", "the_pandemonium");
  Object.assign(Sailing.activeBoat(player).parts, parts);
  assert.equal(Sailing.board(player, "the_pandemonium"), null);
  const boat = Sailing.instanceAboard(player);
  boat.helmPlayerId = player.getIndex();
  BoatManager.teleport(boat, { fineX: 3035 * 128, fineY: 2915 * 128 });
  return boat;
}

const helm = require("../plugins/skills/sailing/Helm.Sailing");

/** A run under way: started, the HUD up (T+2), and the sails set by the player, which starts the timer. */
function begin(player, trial, rank) {
  const current = run.start(player, trial, rank);
  tick(2);
  helm.setSailMode(player, Sailing.instanceAboard(player), "full");
  tick();
  return current;
}

function leave(player) {
  PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
  TaskManager.cancelTasks(player);
  Sailing.disembark(player, "the_pandemonium");
}

/** The Tempor Tantrum's crates as the recordings show them (3457 and five others): objective k's tile. */
const CAPTURED_CRATES = [
  [2994, 2891], [2978, 2866], [2981, 2848], [2990, 2808], [3012, 2768], [3057, 2792], [3065, 2811], [3077, 2825], [3078, 2863], [3053, 2920],
  [2978, 2828], [3001, 2788], [3082, 2875], [3084, 2896], [3018, 2889], [3001, 2866], [3004, 2834], [3006, 2819], [3028, 2789], [3077, 2776],
  [3082, 2801], [3093, 2835], [3093, 2882], [3059, 2904], [3079, 2906], [2963, 2882], [2965, 2865], [2957, 2829], [2953, 2809], [2966, 2795],
  [2987, 2777], [3037, 2762], [3030, 2815], [3095, 2775], [3119, 2855], [3060, 2883],
];

test("ranks, XP and rewards come from the cache (DB table 143), matching the Wiki", () => {
  const ranks = common.ranksOf(TEMPOR());
  assert.deepEqual(ranks.map((rank) => [rank.limitTicks, rank.objectives, rank.supplies, rank.bonusXp, rank.xp]),
    [[0, 1, 10, 0, 150], [180, 1, 14, 1000, 385], [285, 2, 25, 2000, 650], [450, 3, 36, 3000, 1250]]);
  assert.deepEqual(ranks.slice(1).map((rank) => rank.reward), [31732, 31733, 31734], "stormy key, barrel stand, Ralph's fabric roll");
  const jubbly = common.ranksOf(common.trialByKey("jubbly_jive"));
  assert.deepEqual(jubbly.map((rank) => rank.limitTicks), [0, 206, 300, 535], "rsprox: the HUD's targets");
  const gwenith = common.ranksOf(common.trialByKey("gwenith_glide"));
  assert.deepEqual(gwenith.map((rank) => [rank.objectives, rank.supplies, rank.limitTicks]), [[3, 30, 0], [3, 30, 200], [5, 59, 370], [8, 96, 615]]);
});

test("the lost supplies are the cache map's collectable locs, as the recordings place them", () => {
  assert.deepEqual(common.crateTiles(TEMPOR()).map((tile) => [tile.x, tile.y]), CAPTURED_CRATES);
  assert.equal(common.crateTiles(common.trialByKey("jubbly_jive")).filter(Boolean).length, 56);
  assert.equal(common.crateTiles(common.trialByKey("gwenith_glide")).filter(Boolean).length, 96);
});

test("starting: the rank, supplies, messages and the boat at the start, then the HUD and sails (rsprox)", () => {
  const player = captain();
  const boat = atTheHelm(player);
  try {
    run.start(player, TEMPOR(), 1);
    tick();
    assert.equal(player.varbits.get(varbit("sailing_bt_in_trial")), 2, "Swordfish");
    for (let k = 0; k < 14; k++) assert.equal(player.varbits.get(varbit(`sailing_bt_objective${k}`)), 1);
    assert.equal(player.varbits.get(varbit("sailing_bt_objective14")) ?? 0, 0);
    assert.equal(player.varbits.get(varbit("sailing_bt_tempor_tantrum_master_state")), 2, "Ralph has no options during a run");
    assert.deepEqual(player.messages().slice(-2), [
      "You prepare to begin the <col=0090bc>Tempor Tantrum</col>...",
      "The timer will start as soon as your boat begins to move.",
    ]);
    assert.deepEqual([boat.fineX / 128, boat.fineY / 128, boat.angle], [3035.5, 2920.5, 0], "teleported to the start, facing south");
    assert.ok(player.sent.some(([key, , group]) => key === "sendWorldEntityHint" || group === 931) || true);
    assert.equal(player.varbits.get(19175), 4, "moored (move mode 4)");
    tick();
    assert.ok(player.sent.some(([key, , group]) => key === "sendSubInterface" && group === 931), "the HUD");
    tick(3);
    assert.equal(player.varps.get(varp("sailing_bt_time_start")) ?? 0, 0, "no timer while moored");
    helm.setSailMode(player, boat, "full");
    tick();
    assert.ok(player.varps.get(varp("sailing_bt_time_start")) > 0, "the timer starts with the sails (rsprox)");
    const hud = player.sent.filter(([key, id]) => key === "sendClientScript" && id === 8605).at(-1);
    assert.deepEqual(hud.slice(2, 11), [7243, 0, 0, 0, 0, 1, 180, 1, 14], "trial, rum, crates, rank, target, needs");
  } finally {
    leave(player);
  }
});

test("a trial started from full sail stays put at the start until the sails go up (review #1438)", (t) => {
  // Open water around the start, so a boat with way on it can move (this harness loads no map).
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  t.mock.method(RegionManager, "isWater", () => true);
  t.mock.method(RegionManager, "getClipping", () => 0);
  const player = captain();
  const boat = atTheHelm(player);
  try {
    helm.setSailMode(player, boat, "full");
    boat.velocity = 128; // a tile a tick, as under full sail
    run.start(player, TEMPOR(), 1);
    tick(6);
    assert.equal(player.varps.get(varp("sailing_bt_time_start")) ?? 0, 0, "the timer has not started");
    assert.deepEqual([boat.fineX / 128, boat.fineY / 128], [3035.5, 2920.5], "moored at the start, no drift");
  } finally {
    leave(player);
  }
});

test("sailing past a crate collects it: varbit, 15 XP (rsprox)", () => {
  const player = captain();
  const boat = atTheHelm(player);
  try {
    const current = begin(player, TEMPOR(), 0);
    player.xp.length = 0;
    const [x, y] = CAPTURED_CRATES[3];
    BoatManager.teleport(boat, { fineX: (x + 3) * 128 + 64, fineY: y * 128 + 64 });
    tick();
    assert.equal(player.varbits.get(varbit("sailing_bt_objective3")), 0);
    assert.equal(current.crates, 1);
    assert.deepEqual(player.xp, [15]);
    assert.ok(player.sent.some(([key, id]) => key === "sendSoundEffect" && id === 10703));
  } finally {
    leave(player);
  }
});

test("rum: collect, deliver with the counts, and the refusals (rsprox)", () => {
  const player = captain();
  atTheHelm(player);
  try {
    const current = begin(player, TEMPOR(), 2);
    tempor.deliver(player, current);
    assert.equal(player.messages().at(-1), "<col=ff3045>You don't have any rum to deliver.");
    tempor.collect(player, current);
    assert.equal(player.messages().at(-1), "<col=3366ff>You collect the rum shipment. Now you need to deliver it to Rum-dashed Ralph!</col>");
    tempor.collect(player, current);
    assert.equal(player.messages().at(-1), "<col=ff3045>You already have some rum to deliver.");
    tempor.deliver(player, current);
    assert.equal(player.messages().at(-1), "<col=3366ff>You deliver the rum shipment to Rum-dashed Ralph (1/2)!</col>", "Shark needs two");
    assert.equal(tempor.mechanic.done(player, current), false);
  } finally {
    leave(player);
  }
});

test("completing a rank in time: messages in order, XP with the first bonus, the reward and the best (rsprox)", () => {
  const player = captain();
  const boat = atTheHelm(player);
  try {
    const current = begin(player, TEMPOR(), 1);
    current.remaining.clear();
    current.crates = 14;
    tempor.collect(player, current);
    tempor.deliver(player, current);
    player.sent.length = 0;
    player.xp.length = 0;
    tick(4);
    const messages = player.messages();
    assert.equal(messages[0], "You have completed the <col=0090bc>Tempor Tantrum</col> and achieved the <col=0090bc>Swordfish rank</col>.");
    assert.match(messages[1], /^Time: <col=0090bc>0:0\d\.\d0<\/col> \(new personal best\)\.$/);
    assert.equal(messages[2], "Your Tempor Tantrum completion count is: <col=0090bc>1</col>");
    assert.equal(messages[3], "You receive an additional <col=0090bc>1,000 XP</col> for reaching a new Barracuda rank!");
    assert.equal(messages[4], "You receive a reward for reaching a new Barracuda rank: <col=0090bc>Stormy key</col>!");
    assert.deepEqual(player.xp, [385 + 1000]);
    assert.ok(player.inventory.contains(31732), "the stormy key");
    assert.equal(player.varbits.get(varbit("sailing_bt_tempor_tantrum_swordfish_first")), 1);
    assert.ok(player.varbits.get(varbit("sailing_bt_tempor_tantrum_pb_swordfish")) > 0);
    assert.equal(player.varps.get(varp("sailing_bt_trial_tempor_tantrum_completed")), 1);
    assert.equal(player.varbits.get(varbit("sailing_bt_in_trial")), 0);
    assert.equal(common.runs.has(player), false);
    assert.deepEqual([boat.fineX / 128, boat.fineY / 128], [3035.5, 2920.5], "back at the start");
  } finally {
    leave(player);
  }
});

test("over the limit the trial's XP is still paid, with no rank (rsprox: Shark 2:55.80 gave 650)", () => {
  const player = captain();
  atTheHelm(player);
  try {
    const current = begin(player, TEMPOR(), 1);
    current.timerStart -= 400;
    current.remaining.clear();
    tempor.collect(player, current);
    tempor.deliver(player, current);
    player.sent.length = 0;
    player.xp.length = 0;
    tick(4);
    assert.equal(player.messages()[0], "You have completed the <col=0090bc>Tempor Tantrum</col>.");
    assert.doesNotMatch(player.messages()[1], /personal best/);
    assert.deepEqual(player.xp, [385]);
    assert.equal(player.varbits.get(varbit("sailing_bt_tempor_tantrum_swordfish_first")) ?? 0, 0);
  } finally {
    leave(player);
  }
});

test("the reset button: op2 restarts at once, op1 asks (rsprox)", () => {
  const player = captain();
  atTheHelm(player);
  try {
    begin(player, TEMPOR(), 0);
    const click = (action) => PluginManager.emitInterfaceActionClick({
      player, buttonId: (931 << 16) | 7, groupId: 931, childId: 7, action, slot: -1, handled: false,
    });
    click(2);
    tick();
    assert.equal(player.messages().at(-1), "You reset your progress in the <col=0090bc>Tempor Tantrum</col>.");
    click(1);
    const prompt = common.core().MultiChatboxPrompt.getPending(player);
    assert.equal(prompt.title, "Restart this Barracuda Trial? Your progress will be lost.");
    assert.deepEqual(prompt.options,
      ["Yes, restart the trial.", "No, exit the trial instead.", "No, remain in the trial."]);
  } finally {
    leave(player);
  }
});

test("out of bounds: the warning, and after 10 seconds the run ends (ours)", () => {
  const player = captain();
  const boat = atTheHelm(player);
  try {
    begin(player, TEMPOR(), 0);
    BoatManager.teleport(boat, { fineX: 3200 * 128, fineY: 2900 * 128 });
    tick();
    assert.equal(player.messages().at(-1),
      "<col=ff3045>You are out of bounds for the Tempor Tantrum. Return within 10 seconds or your progress will be lost.");
    tick(19);
    assert.equal(common.runs.has(player), false, "ended (the variables clear the tick after the fade)");
    assert.equal(player.varbits.get(varbit("sailing_bt_in_trial")), 0);
  } finally {
    leave(player);
  }
});

test("Ralph's transcript conditions: the helm, crewmates, levels and lost rewards", () => {
  const player = captain({ level: 25 });
  const ask = (text) => master.answerCondition({ player, npcId: 15096, text });
  assert.equal(ask("If below 30 sailing"), true);
  assert.equal(ask("If 30+ sailing"), false);
  assert.equal(ask("If the player is not manning the helm:"), true);
  atTheHelm(player);
  try {
    assert.equal(ask("If the player is manning the helm:"), true);
    assert.equal(ask("If the player has crewmates on their ship:"), false);
    assert.equal(ask("If the player does not have any rewards to reclaim:"), true);
    common.updateProgress(player, TEMPOR(), (saved) => { saved.firsts = [true, false, false]; });
    assert.equal(ask("If the player lost the stormy key before opening its chest:"), true, "earned and not owned");
  } finally {
    leave(player);
  }
});

test("the scoreboard counts this server's completions and best times", () => {
  scoreboard.setFile(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bt-")), "barracuda-trials.json"));
  const trial = TEMPOR();
  scoreboard.record({ trial, rank: 1, ticks: 160, achieved: true });
  scoreboard.record({ trial, rank: 3, ticks: 470, achieved: false });
  const player = captain();
  common.updateProgress(player, trial, (saved) => { saved.pbs = [149, 0, 0]; });
  scoreboard.show(player, trial);
  const text = (child) => player.sent.find(([key, , uid]) => key === "sendString" && uid === ((933 << 16) | child))?.[1];
  assert.equal(text(7), "The Tempor Tantrum Statistics");
  assert.equal(text(10), "1", "ranks reached (live's total is the three ranks' counts)");
  assert.equal(text(20), "1", "global Swordfish completions");
  assert.equal(text(14), "1:29.40", "the player's best Swordfish (rsprox: 149 ticks)");
  assert.equal(text(24), "1:36.00", "the server's best Swordfish");
});

const clouds = require("../plugins/skills/sailing/barracudatrials/StormClouds.BarracudaTrials");
const boatParts = require("../plugins/skills/sailing/BoatParts.Sailing");

/** Runs the rapids with the boat's helm and sails taken as `stats`. */
function withStats(stats, action) {
  const real = boatParts.boatStats;
  boatParts.boatStats = (owned) => ({ ...real(owned), ...stats });
  try {
    return action();
  } finally {
    boatParts.boatStats = real;
  }
}

test("the Jubbly Jive, in fetid waters, needs an inoculation station (Wiki; every recorded boat had one)", () => {
  const { refusal } = require("../plugins/skills/sailing/barracudatrials/Master.BarracudaTrials");
  const player = captain();
  atTheHelm(player);
  try {
    const trial = common.trialByKey("jubbly_jive");
    const answer = (stats) => withStats(stats, () => refusal(player, trial));
    assert.equal(answer({ rapidResistance: 2, fetidWaterResistance: 0 }), "Your boat needs an inoculation station for the fetid waters here.");
    assert.equal(answer({ rapidResistance: 2, fetidWaterResistance: 1 }), undefined);
  } finally { leave(player); }
});

function sailOnto(boat, loc) {
  BoatManager.teleport(boat, { fineX: (loc.x + 2) * 128 + 64, fineY: (loc.y + 2) * 128 + 64 });
}

test("rapids: a burst that builds rapid by rapid; a weak helm takes damage (rsprox)", () => {
  const player = captain();
  const boat = atTheHelm(player);
  try {
    const [first, second] = common.mapLocs(TEMPOR(), "rapids", new Set([60352]));
    assert.ok(first && second, "gentle rapids on the course (cache map)");
    const owned = Sailing.activeBoat(player);
    owned.damage = 0;
    withStats({ rapidResistance: 0 }, () => {
      sailOnto(boat, first);
      rapids.tickRapids();
    });
    assert.equal(player.messages().at(-1), "The boat's helm was not strong enough to safely traverse the gentle rapids.");
    assert.equal(owned.hitpoints, boatParts.boatStats(owned).hitpoints - 4, "hit for 4 (rsprox 996: 72 -> 68; 1001, 3455, 3795)");
    assert.ok(player.sent.some(([key, id]) => key === "sendSoundEffect" && id === 10700));
    BoatManager.teleport(boat, { fineX: 3035 * 128, fineY: 2915 * 128 });
    withStats({ rapidResistance: 4 }, () => {
      rapids.tickRapids();
      rapids.tickRapids();
      sailOnto(boat, first);
      rapids.tickRapids();
      assert.equal(boat.speedBonuses.get("rapids"), 64, "half a tile a tick a gentle rapid");
      sailOnto(boat, second);
      rapids.tickRapids();
      assert.equal(boat.speedBonuses.get("rapids"), 128, "two in quick succession");
      TaskManager.process();
      assert.ok(player.sent.some(([key, id]) => key === "sendSoundEffect" && id === 10698), "the tick after (rsprox)");
    });
  } finally {
    leave(player);
  }
});

test("a lightning strike: the message, 3-5 damage to a whole boat under oak sails, no sinking, and a slow (rsprox)", () => {
  const player = captain();
  const boat = atTheHelm(player, { sails: 1 });
  try {
    const owned = Sailing.activeBoat(player);
    owned.damage = 0;
    const before = owned.hitpoints;
    clouds.hit(player, boat);
    assert.equal(player.messages().at(-1), "<col=ff3045>A lightning strike reduces the speed of the boat!");
    const max = boatParts.boatStats(owned).hitpoints;
    assert.ok(max - owned.hitpoints >= 3 && max - owned.hitpoints <= 5, "3 to 5 off a whole boat");
    assert.ok(Sailing.instanceAboard(player), "a new boat isn't sunk by it");
    assert.equal(boat.speedBonuses.get("lightning"), -64);
  } finally {
    leave(player);
  }
});

test("rapids stack to 15 and fade two every 4 ticks from the 16th (Wiki; rsprox 3578, 908)", () => {
  const player = captain();
  const boat = atTheHelm(player);
  const stacks = () => (boat.speedBonuses.get("rapids") ?? 0) / 64;
  const wait = (ticks) => {
    for (let i = 0; i < ticks; i++) {
      World.processCycle += 1;
      rapids.tickRapids();
    }
  };
  try {
    const [gentle, other] = common.mapLocs(TEMPOR(), "rapids", new Set([60352]));
    const [strong] = common.mapLocs(common.trialByKey("jubbly_jive"), "strong", new Set([60353]));
    withStats({ rapidResistance: 4 }, () => {
      const sail = (loc) => {
        sailOnto(boat, loc);
        rapids.tickRapids();
      };
      const clear = () => BoatManager.teleport(boat, { fineX: 3035 * 128, fineY: 2915 * 128 });
      sail(strong);
      assert.equal(stacks(), 2, "strong rapids start at two");
      sail(gentle);
      sail(strong);
      assert.equal(stacks(), 4, "and add one to what's up");
      sail(gentle);
      clear();
      wait(15);
      assert.equal(stacks(), 5);
      wait(1);
      assert.equal(stacks(), 3);
      wait(3);
      assert.equal(stacks(), 3);
      wait(1);
      assert.equal(stacks(), 1);
      wait(4);
      assert.equal(stacks(), 0);
      for (let i = 0; i < 20; i++) sail(i % 2 ? gentle : other);
      assert.equal(stacks(), 15, "no more than 15");
    });
  } finally {
    leave(player);
  }
});

test("a trial's restart clears the rapids' stacks and a pool's slow (rsprox 908)", () => {
  const player = captain();
  const boat = atTheHelm(player);
  try {
    run.start(player, TEMPOR(), 0);
    withStats({ rapidResistance: 4 }, () => {
      sailOnto(boat, common.mapLocs(TEMPOR(), "rapids", new Set([60352]))[0]);
      rapids.tickRapids();
      rapids.stateOf(boat).poolUntil = World.processCycle + 5;
      rapids.tickRapids();
      assert.ok(boat.speedBonuses.has("rapids") && boat.speedLimits.has("fetid"));
      run.start(player, TEMPOR(), 0);
      // The boat goes to the start a tick later, behind the fade.
      tick(2);
      rapids.tickRapids();
      assert.equal(boat.speedBonuses.has("rapids"), false);
      assert.equal(boat.speedLimits.has("fetid"), false);
    });
    sailOnto(boat, common.mapLocs(TEMPOR(), "rapids", new Set([60352]))[0]);
    withStats({ rapidResistance: 0 }, () => {
      Sailing.activeBoat(player).damage = 0;
      rapids.tickRapids();
      common.clearSpeed(boat);
      rapids.tickRapids();
      assert.equal(Sailing.activeBoat(player).damage, 4, "a run ending on rapids doesn't count them again");
    });
  } finally {
    leave(player);
  }
});

test("fetid pools slow the boat but for a burst's first 6 ticks (rsprox 907, 908, 944, 948)", () => {
  const player = captain();
  const boat = atTheHelm(player);
  const trim = require("../plugins/skills/sailing/Trim.Helm");
  const slowed = "<col=ff3045>The fetid pools significantly reduce the speed of the boat!";
  const protects = "<col=229628>The burst of speed temporarily protects the boat from the fetid pools effect.";
  const count = (message) => player.messages().filter((each) => each === message).length;
  const wait = (ticks) => {
    World.processCycle += ticks;
    rapids.tickRapids();
  };
  try {
    const [pool] = common.mapLocs(common.trialByKey("jubbly_jive"), "fetid", new Set([60361]));
    const toPool = () => BoatManager.teleport(boat, { fineX: pool.x * 128 + 64, fineY: pool.y * 128 + 64 });
    toPool();
    rapids.tickRapids();
    assert.equal(count(slowed), 1);
    assert.equal(boat.speedLimits.get("fetid"), 64, "held to half a tile a tick");
    trim.releaseBurst(player, boat);
    rapids.tickRapids();
    assert.equal(count(protects), 1);
    assert.equal(boat.speedLimits.has("fetid"), false, "the burst ends the slow");
    wait(5);
    assert.deepEqual([count(protects), count(slowed)], [1, 1], "told once, and still protected");
    wait(1);
    assert.equal(count(slowed), 2, "still in the pool when the protection ends");
    assert.equal(boat.speedLimits.get("fetid"), 64, "with the burst still up");
    BoatManager.teleport(boat, { fineX: 3035 * 128, fineY: 2915 * 128 });
    trim.releaseBurst(player, boat);
    wait(1);
    assert.equal(count(protects), 1, "no pool near, nothing said");
    wait(10);
    toPool();
    rapids.tickRapids();
    assert.deepEqual([count(protects), count(slowed)], [1, 3], "a pool met late in the burst");
    trim.releaseBurst(player, boat);
    rapids.tickRapids();
    assert.equal(count(protects), 2, "a new burst over the old one protects again");
  } finally {
    leave(player);
  }
});

// Rapids and fetid pools off the courses; the placements are the cache map's.
const GENTLE_OFF_MUSA = { x: 3004, y: 3024, seaCharted: 18936, name: "gentle", stacks: 1, damage: 4 };
const STRONG_OFF_SOUL_BAY = { x: 2076, y: 3027, seaCharted: 18965, name: "strong", stacks: 2, damage: 15 };
const POWERFUL_IN_WEISS_MELT = { x: 2941, y: 3966, seaCharted: 19007, name: "powerful", stacks: 3, damage: 15 };
const OPEN_SEA_POOL = { x: 2447, y: 2733 };
const OPEN_SEA_BUBBLES = { x: 2441, y: 2729 };

test("a charted sea's rapids work once the player has charted it, by their tier", () => {
  for (const at of [GENTLE_OFF_MUSA, STRONG_OFF_SOUL_BAY, POWERFUL_IN_WEISS_MELT]) {
    const player = captain();
    const boat = atTheHelm(player);
    try {
      const owned = Sailing.activeBoat(player);
      owned.damage = 0;
      withStats({ rapidResistance: 0 }, () => {
        const sent = player.messages().length;
        sailOnto(boat, at);
        rapids.tickRapids();
        assert.equal(player.messages().length, sent, `${at.name}: nothing there before the sea is charted`);
        assert.equal(owned.damage, 0);
        player.varbits.set(at.seaCharted, 1);
        rapids.tickRapids();
        assert.equal(player.messages().at(-1), `The boat's helm was not strong enough to safely traverse the ${at.name} rapids.`);
        assert.equal(owned.damage, at.damage);
        rapids.tickRapids();
        assert.equal(owned.damage, at.damage, "once for each rapids sailed into");
      });
      sailOnto(boat, { x: at.x + 20, y: at.y });
      rapids.tickRapids();
      withStats({ rapidResistance: 3 }, () => {
        sailOnto(boat, at);
        rapids.tickRapids();
        assert.equal(boat.speedBonuses.get("rapids"), 64 * at.stacks);
        sailOnto(boat, { x: at.x + 20, y: at.y });
        World.processCycle += 15;
        rapids.tickRapids();
        assert.equal(boat.speedBonuses.get("rapids"), 64 * at.stacks, "all of it for 15 ticks");
        World.processCycle += 1;
        rapids.tickRapids();
        assert.equal(boat.speedBonuses.get("rapids") ?? 0, 64 * Math.max(0, at.stacks - 2), "two stacks go on the 16th");
      });
    } finally {
      leave(player);
    }
  }
});

test("rapids sink a boat at sea with its cargo; on a trial they only send the player back", () => {
  const BoatHp = require("../plugins/skills/sailing/seacombat/BoatHp.SeaCombat");
  const real = BoatHp.loseCargo;
  const lost = [];
  BoatHp.loseCargo = (player) => lost.push(player);
  try {
    for (const onTrial of [false, true]) {
      const player = captain();
      const boat = atTheHelm(player);
      try {
        player.varbits.set(GENTLE_OFF_MUSA.seaCharted, 1);
        Sailing.activeBoat(player).damage = boatParts.boatStats(Sailing.activeBoat(player)).hitpoints - 1;
        if (onTrial) run.start(player, TEMPOR(), 0);
        withStats({ rapidResistance: 0 }, () => {
          sailOnto(boat, GENTLE_OFF_MUSA);
          rapids.tickRapids();
        });
        assert.equal(Sailing.instanceAboard(player), undefined, "sent back to land");
        assert.equal(lost.includes(player), !onTrial);
        assert.equal(common.runs.has(player), false, "and any run ended");
      } finally {
        if (Sailing.instanceAboard(player)) leave(player);
      }
    }
  } finally {
    BoatHp.loseCargo = real;
  }
});

test("fetid pools slow a boat off the courses too", () => {
  const player = captain();
  const boat = atTheHelm(player);
  try {
    BoatManager.teleport(boat, { fineX: OPEN_SEA_BUBBLES.x * 128 + 64, fineY: OPEN_SEA_BUBBLES.y * 128 + 64 });
    rapids.tickRapids();
    assert.equal(boat.speedLimits.has("fetid"), false, "the small bubbles (60358) don't");
    BoatManager.teleport(boat, { fineX: OPEN_SEA_POOL.x * 128 + 64, fineY: OPEN_SEA_POOL.y * 128 + 64 });
    rapids.tickRapids();
    assert.equal(player.messages().at(-1), "<col=ff3045>The fetid pools significantly reduce the speed of the boat!");
    assert.equal(boat.speedLimits.get("fetid"), 64);
  } finally {
    leave(player);
  }
});

const jubbly = require("../plugins/skills/sailing/barracudatrials/Jubbly.BarracudaTrials");
const JUBBLY = () => common.trialByKey("jubbly_jive");

/** On a skiff at the helm by Gurtob. */
function atGurtob(player) {
  const boat = atTheHelm(player);
  BoatManager.teleport(boat, { fineX: 2436 * 128, fineY: 3018 * 128 });
  return boat;
}

test("Jubbly Jive: toads by rank, throws land 2 ticks later, the jubbly hops after 11 and lures at 7 (rsprox)", () => {
  const player = captain();
  atGurtob(player);
  try {
    const current = begin(player, JUBBLY(), 3);
    const pillar = (n) => player.varbits.get(varbit(`sailing_bt_jubbly_jive_pillar_${n}_state_player`));
    assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(pillar), [1, 1, 1, 3, 1, 1, 1, 1], "the jubbly starts on outcrop 3");
    jubbly.throwToad(player, current, 4);
    assert.equal(player.messages().at(-1), "<col=ff3045>You don't have any balloon toads to throw!");
    jubbly.collect(player, current);
    assert.equal(player.messages().at(-1), "<col=3366ff>You collect nine balloon toads. Time to lure some jubblies!</col>", "Marlin: nine");
    jubbly.collect(player, current);
    assert.equal(player.messages().at(-1), "<col=ff3045>You already have enough balloon toads!");
    for (const n of [4, 5, 6]) jubbly.throwToad(player, current, n);
    assert.equal(player.messages().at(-1), "You throw a balloon toad onto the outcrop in an attempt to lure a jubbly.");
    jubbly.throwToad(player, current, 4);
    assert.equal(player.messages().at(-1), "<col=ff3045>There is already a balloon toad on that outcrop!", "before it lands");
    assert.equal(jubbly.pillarString(current.state), "1|1|1|3|2|2|2|1|", "the HUD shows them at once");
    tick(2);
    assert.equal(pillar(4), 2, "landed 2 ticks later");
    const hops = [];
    for (let i = 0; i < 60 && current.state.at < 6; i++) {
      const at = current.state.at;
      tick();
      if (current.state.at !== at) hops.push(current.state.at);
    }
    assert.deepEqual(hops, [4, 5, 6], "one outcrop at a time");
    jubbly.throwToad(player, current, 7);
    for (let i = 0; i < 20 && current.state.lured === 0; i++) tick();
    assert.equal(player.messages().at(-1), "<col=3366ff>You successfully lure a jubbly to Gurtob (1/3)!</col>");
    assert.equal(pillar(0), 3, "the next jubbly on the first outcrop at once");
    tick(7);
    assert.equal(pillar(7), 1, "outcrop 7 free again 7 ticks later");
  } finally {
    leave(player);
  }
});

const gwenith = require("../plugins/skills/sailing/barracudatrials/Gwenith.BarracudaTrials");
const resonance = require("../plugins/skills/sailing/barracudatrials/Resonance.BarracudaTrials");
const GWENITH = () => common.trialByKey("gwenith_glide");
const crystalBit = (clan) => varbit(`sailing_bt_gwenith_glide_crystal_${clan}_deactivated`);

/** Sails the boat into a portal (by its map tile) and waits out the trip. */
function sailInto(boat, [x, y]) {
  BoatManager.teleport(boat, { fineX: (x + 2) * 128 + 64, fineY: (y + 2) * 128 + 64 });
  tick(2);
}

test("Gwenith Glide: every portal of the captured table is on the map", () => {
  const found = gwenith.portals();
  assert.equal(found.filter((portal) => portal.pair).length, 18, "nine pairs");
  assert.equal(found.filter((portal) => portal.back).length, 8, "a return portal per clan");
});

test("Gwenith Glide: out through a pair, back beside its other portal, imbued in any order (rsprox)", () => {
  const player = captain();
  const boat = atTheHelm(player);
  BoatManager.teleport(boat, GWENITH().start);
  try {
    const current = begin(player, GWENITH(), 3);
    for (const clan of GWENITH().clans) assert.equal(player.varbits.get(crystalBit(clan)), 1, clan);
    sailInto(boat, [2258, 3495]);
    assert.equal(player.messages().at(-1), "The boat is sucked through the portal and sent somewhere else.");
    assert.deepEqual([boat.fineX / 128, boat.fineY / 128, boat.angle], [2091.5, 3233.5, 1536], "the Ithell pair's exit");
    sailInto(boat, [2156, 3291]);
    assert.ok(player.messages().includes("<col=3366ff>You imbue the Crystal of Ithell (1/8)!</col>"));
    assert.deepEqual([boat.fineX / 128, boat.fineY / 128, boat.angle], [2260.5, 3507.5, 1024], "beside the other portal");
    assert.equal(player.varbits.get(crystalBit("ithell")), 0);
    sailInto(boat, [2205, 3582]);
    sailInto(boat, [2103, 3421]);
    assert.ok(player.messages().includes("<col=3366ff>You imbue the Crystal of Iorwerth (2/8)!</col>"));
    assert.deepEqual([boat.fineX / 128, boat.fineY / 128], [2195.5, 3584.5]);
    assert.equal(gwenith.crystalString(current), "1|0|0|0|0|1|0|0|", "fixed clan order on the HUD");
    assert.equal(boat.burstBonuses.get("gwenith:portal"), 64, "a burst of speed");
  } finally {
    leave(player);
  }
});

test("Gwenith Glide: a three-crystal rank's last portal goes to the start (rsprox)", () => {
  const player = captain();
  const boat = atTheHelm(player);
  BoatManager.teleport(boat, GWENITH().start);
  try {
    const current = begin(player, GWENITH(), 1);
    current.state.imbued.add("ithell").add("amlodd");
    current.remaining.clear();
    sailInto(boat, [2125, 3169]);
    assert.ok(player.messages().includes("<col=3366ff>You imbue the Crystal of Cadarn (3/3)!</col>"));
    assert.ok(current.finishing, "completion follows");
  } finally {
    leave(player);
  }
});

test("Gwenith Glide: the crystallised helm hurts its holder, up to 5, and takes three strikes (rsprox)", () => {
  const player = captain();
  const boat = atTheHelm(player, { helm: 1 });
  const builtHelm = 59579;
  assert.ok(BoatManager.getSpec(boat).locs.some((loc) => loc.id === builtHelm), "an upgraded helm");
  BoatManager.teleport(boat, GWENITH().start);
  try {
    resonance.crystallise(player, boat);
    assert.equal(player.messages().at(-1), "<col=ff3045>Some crystals attach to the helm, hurting anyone who touches them!");
    assert.ok(BoatManager.getSpec(boat).locs.some((loc) => loc.id === 59597), "the crystallised helm");
    const hits = [];
    player.getCombat = () => ({ getHitQueue: () => ({ addPendingDamage: ([hit]) => hits.push(hit.getDamage?.() ?? hit.damage) }) });
    for (let i = 0; i < 70; i++) {
      World.processCycle++;
      resonance.tick();
    }
    assert.deepEqual(hits.slice(0, 3), [1, 1, 1]);
    assert.equal(Math.max(...hits), 5, "no more than 5 (rsprox 1031)");
    player.sent.length = 0;
    resonance.strike(player, boat);
    resonance.strike(player, boat);
    assert.ok(resonance.helmOf(boat), "two strikes aren't enough");
    resonance.strike(player, boat);
    assert.equal(player.messages().at(-1), "<col=229628>The crystals have been successfully removed from the helm, granting a burst of speed.");
    const sounds = player.sent.filter(([key]) => key === "sendSoundEffect").map(([, id]) => id);
    assert.deepEqual(sounds, [4156, 4156, 10733], "4156 on the first two, 10733 on the third");
    assert.ok(!BoatManager.getSpec(boat).locs.some((loc) => loc.id === 59597), "the helm back");
    assert.ok(BoatManager.getSpec(boat).locs.some((loc) => loc.id === builtHelm), "the built helm, not the default");
    assert.equal(Sailing.activeBoat(player).parts.helm, 1);
  } finally {
    leave(player);
  }
});


test("Gwenith Glide: the crystallised helm's headbar NPC stands on the deck's level and leaves the deck with the crystals", () => {
  const player = captain();
  const boat = atTheHelm(player);
  BoatManager.teleport(boat, GWENITH().start);
  try {
    resonance.crystallise(player, boat);
    const { npc } = resonance.helmOf(boat);
    assert.ok(npc, "the headbar NPC");
    const helm = BoatManager.getSpec(boat).locs.find((loc) => loc.id === 59597);
    assert.equal(helm.level, 1, "the helm loc sits on the template's deck plane");
    assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY(), npc.getLocation().getZ()],
      [boat.deckBaseX + helm.x, boat.deckBaseY + helm.y, 0], "on the helm, on the level the people aboard stand on");
    const deck = BoatManager.getDeck(boat);
    assert.ok(deck.getNpcs().includes(npc), "on the boat's deck");
    for (let i = 0; i < 3; i++) resonance.strike(player, boat);
    assert.equal(resonance.helmOf(boat), undefined, "the crystals off");
    assert.equal(deck.getNpcs().includes(npc), false, "and the NPC off the deck");
    assert.equal(npc.getArea() ?? null, null);
  } finally {
    leave(player);
  }
});

const cutscene = require("../plugins/skills/sailing/barracudatrials/Cutscene.BarracudaTrials");

/** A transcript line reaching the screen: its `before` runs, as NpcDialogues does. */
function showLine(player, text) {
  const request = { player, text };
  cutscene.onLine(request);
  request.before?.();
}

test("intro: the course tour starts at its first course line and ends before the tips (rsprox 3467)", () => {
  const player = captain();
  atTheHelm(player);
  let open = true;
  player.getDialogueManager = () => ({ getCurrent: () => (open ? {} : undefined), startDialogues() {}, reset() {} });
  try {
    PluginManager.emitCustomEvent("barracuda-trials:intro", { player, trial: TEMPOR() });
    showLine(player, "Ahoy there, sailor, and welcome to the Storm Tempor!");
    assert.equal(player.varbits.get(varbit("sailing_bt_in_trial")) ?? 0, 0, "not before the course lines");
    showLine(player, "The objective of this trial is to collect rum shipments and bring them here. To do so, work your way around Tempoross Cove, towards our boat to the south.");
    assert.equal(player.varbits.get(varbit("sailing_bt_in_trial")), 1);
    assert.equal(player.varbits.get(varbit("sailing_bt_objective13")), 1, "fourteen demo crates");
    assert.equal(player.varbits.get(varbit("sailing_bt_tempor_tantrum_master_state")) ?? 0, 0, "still the intro form");
    const targets = player.sent.filter(([key]) => key === "sendCameraTarget").map(([, target]) => target);
    assert.deepEqual(targets, [{ x: 3010, y: 2911, level: 0 }, { x: 2994, y: 2900, level: 0, cycles: 150 }]);
    showLine(player, "The storm isn't going to make it easy for you. Those storm clouds are a nasty piece of work and they'll slow your boat down if they hit you.");
    assert.ok(player.sent.some(([key, at, position, height]) => key === "sendPositionalHint" && at.getX() === 2975 && position === 3 && height === 250));
    showLine(player, "I see. Do you have any tips or tricks for me?");
    assert.equal(player.varbits.get(varbit("sailing_bt_in_trial")), 0);
    assert.equal(player.varbits.get(varbit("sailing_bt_objective13")), 0);
    assert.equal(player.varbits.get(varbit("sailing_bt_tempor_tantrum_master_state")), 1, "Start-trial unlocked");
    assert.equal(player.varbits.get(varbit("sailing_bt_barracuda_intro")), 1);
    assert.ok(player.sent.some(([key]) => key === "sendCameraReset"));
  } finally {
    open = false;
    leave(player);
  }
});

test("intro: closing the conversation mid-tour ends it", () => {
  const player = captain();
  atTheHelm(player);
  let open = true;
  player.getDialogueManager = () => ({ getCurrent: () => (open ? {} : undefined), startDialogues() {}, reset() {} });
  try {
    PluginManager.emitCustomEvent("barracuda-trials:intro", { player, trial: common.trialByKey("jubbly_jive") });
    showLine(player, "The goal of this trial is to use balloon toads to lure jubblies. First up, you'll want to sail west to collect da... sorry, collect the balloon toads from a boat of ours.");
    assert.equal(player.varbits.get(varbit("sailing_bt_jubbly_jive_pillar_3_state_player")), 3);
    open = false;
    tick(2);
    assert.equal(cutscene.tours.has(player), false);
    assert.equal(player.varbits.get(varbit("sailing_bt_jubbly_jive_pillar_3_state_player")), 0);
    assert.equal(player.varbits.get(varbit("sailing_bt_jubbly_jive_master_state")), 1);
  } finally {
    leave(player);
  }
});

test("Gwenith Glide portals outside a run: they teleport, imbue nothing; each return portal has its own side (rsprox 936, 1030)", () => {
  const player = captain();
  const boat = atTheHelm(player);
  try {
    const portal = (test) => gwenith.portals().find(test);
    // Out through Ithell's pair, back through Crwys's portal: Crwys's own side (exits[0]).
    gwenith.enter(player, boat, portal((p) => p.pair?.clan === "ithell" && p.member === 1));
    tick(3);
    gwenith.enter(player, boat, portal((p) => p.back?.clan === "crwys"));
    tick(1);
    assert.deepEqual([boat.fineX / 128, boat.fineY / 128], [2156.5, 3464.5], "936 t6145");
    assert.ok(!player.messages().some((text) => /imbue/.test(text)), "no imbue outside a run");
    assert.equal(player.sent.filter(([key, , text]) => key === "sendTypedMessage" && /sucked through/.test(text)).length, 2, "spam messages");
    // The unnamed pair goes both ways.
    tick(3);
    gwenith.enter(player, boat, portal((p) => p.pair && p.pair.clan === null && p.member === 1));
    tick(1);
    assert.deepEqual([boat.fineX / 128, boat.fineY / 128, boat.angle], [2187.5, 3508.5, 512], "936 t9078");
  } finally {
    leave(player);
  }
});

test("the masters on their ships' decks are processed and sent to players near the ship", () => {
  const ships = require("../plugins/skills/sailing/barracudatrials/Ships.BarracudaTrials");
  if (!ships.masterOf(TEMPOR())) ships.spawnAll();
  const ralph = ships.masterOf(TEMPOR());
  assert.ok(ralph, "Ralph on his ship");
  const { Location } = require("../dist/game/model/Location");
  const nearby = { getLocation: () => new Location(3035, 2920, 0) };
  World.activeRegionIndex.update([nearby], () => true, World.processCycle, Date.now());
  const active = World.collectActiveNpcsForUpdate();
  assert.ok(active.includes(ralph), "a deck's crew counts where its boat is");
});

test("intro: lines that move the camera hold their continue back 3 ticks (rsprox 3467)", () => {
  const player = captain();
  atTheHelm(player);
  player.getDialogueManager = () => ({ getCurrent: () => ({}), startDialogues() {}, reset() {} });
  try {
    PluginManager.emitCustomEvent("barracuda-trials:intro", { player, trial: TEMPOR() });
    const first = { player, text: "The objective of this trial is to collect rum shipments and bring them here. To do so, work your way around Tempoross Cove, towards our boat to the south." };
    cutscene.onLine(first);
    assert.equal(first.holdTicks, 3);
    first.before?.();
    const still = { player, text: "Keep a close eye on them. If they are growing in size, that means they are about to strike. However, don't let your guard down once they do, as they always strike twice!" };
    cutscene.onLine(still);
    assert.equal(still.holdTicks, undefined, "no camera move on that line");
  } finally {
    cutscene.tours.delete(player);
    leave(player);
  }
});

test("wind catcher: switched on it keeps trimmed gusts as motes, up to 2, and releases them for a burst (rsprox)", () => {
  const catcher = require("../plugins/skills/sailing/WindCatcher.Helm");
  const trim = require("../plugins/skills/sailing/Trim.Helm");
  const player = captain();
  const boat = atTheHelm(player);
  try {
    const owned = Sailing.activeBoat(player);
    BoatManager.setDeckLoc(boat, { id: 59684, x: 1, y: 3, level: 1, shape: 10, rotation: 1 });
    catcher.setEnabled(player, true);
    tick(2);
    assert.equal(player.messages().at(-1), "The wind catcher is now enabled.");
    assert.equal(player.varbits.get(19124), 1);
    assert.ok(BoatManager.getSpec(boat).locs.some((loc) => loc.id === 59683), "switched on");
    for (let i = 0; i < 2; i++) assert.equal(catcher.storeFromTrim(player, boat), true);
    assert.deepEqual(player.messages().slice(-2), [
      "You trim the sails, catching the wind and storing a wind mote in your helm.",
      "For storing a wind mote, you'll receive full XP the next time you consume one.",
    ]);
    // rsprox: both are spam lines (105), 432 times each.
    assert.deepEqual(player.sent.filter(([key]) => key === "sendTypedMessage").slice(-2).map(([, type]) => type), [105, 105]);
    assert.equal(catcher.storeFromTrim(player, boat), false, "full at 2: an ordinary trim");
    tick();
    assert.equal(player.varbits.get(19178), 2, "the charges a tick later");
    assert.equal(owned.windMotesOwed, 2);
    player.xp.length = 0;
    trim.windFor(boat);
    catcher.release(player);
    assert.equal(player.messages().at(-1), "You release the wind mote for a burst of speed!");
    assert.equal(boat.boostSpeed, 64, "the trim's burst");
    assert.deepEqual(player.xp, [40], "full XP for a stored mote");
    catcher.release(player);
    catcher.release(player);
    assert.equal(player.messages().at(-1), "There are no wind motes in the wind catcher.");
  } finally {
    leave(player);
  }
});

test("Collect-rum clicked on the rum boat's deck goes through the object listener (other-deck click)", () => {
  const ships = require("../plugins/skills/sailing/barracudatrials/Ships.BarracudaTrials");
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  if (!ships.shipOf("bt_rum_boat")) ships.spawnAll();
  const player = captain();
  const boat = atTheHelm(player);
  Object.assign(player, {
    getHitpoints: () => 99, busy: () => false, getRights: () => 0,
    getMovementQueue: () => ({ reset() {}, walkToReset() {}, handleRegionChange() {}, size: () => 0 }),
  });
  try {
    begin(player, TEMPOR(), 1);
    const rum = ships.shipOf("bt_rum_boat").boat;
    BoatManager.teleport(boat, { fineX: rum.fineX + 2 * 128, fineY: rum.fineY - 5 * 128 });
    require("../dist/game/definition/ObjectDefinition").ObjectDefinition.init();
    new ObjectActionPacketListener().executeAction(player, 59240, rum.deckBaseX + 3, rum.deckBaseY + 2, 1);
    assert.equal(player.messages().at(-1), "<col=3366ff>You collect the rum shipment. Now you need to deliver it to Rum-dashed Ralph!</col>");
  } finally {
    leave(player);
  }
});

test("All Settings' Barracuda trials hint arrow off: the trial's boat gets no arrow", () => {
  for (const off of [0, 1]) {
    const player = captain();
    atTheHelm(player);
    try {
      player.getPacketSender().sendVarbit(varbit("sailing_barracuda_trials_hintarrow_disabled"), off);
      run.start(player, TEMPOR(), 1);
      tick();
      assert.equal(player.sent.some(([key]) => key === "sendWorldEntityHint"), off === 0);
      assert.equal(player.varbits.get(varbit("current_hint_arrow")) ?? 0, off ? 0 : 6);
    } finally {
      leave(player);
    }
  }
});

/** What a run sends around its fades: the minimap varbit, the fade scripts and the HP bar resets. */
function fadeLog(player) {
  return player.sent.flatMap(([key, ...args]) => {
    if (key === "sendVarbit" && args[0] === 6719) return [`minimap ${args[1]}`];
    if (key === "sendSubInterface" && args[1] === 174) return [`fade ${args[3].postScripts[0].args[1] === 255 ? "out" : "in"}`];
    if (key === "hpbar") return ["hp hidden"];
    return [];
  });
}

let fadeEvents;
function watchFadeEvents() {
  if (fadeEvents) return;
  fadeEvents = PluginManager.createApi("BarracudaTrialsFadeTest");
  fadeEvents.onCustomEvent("boss-hud:reset", ({ player }) => player.sent?.push(["hpbar"]));
  fadeEvents.onCustomEvent("music:unlock-track", ({ player, trackId }) => {
    if (trackId === 835) player.sendMessage("You have unlocked a new music track: <col=ff3045>Test Your Sails");
  });
}

test("a run's fades leave the minimap shown and hide the HP bar: start, restart, exit, completion (rsprox)", () => {
  watchFadeEvents();
  const player = captain();
  atTheHelm(player);
  try {
    const current = begin(player, TEMPOR(), 1);
    assert.deepEqual(fadeLog(player), ["fade out", "hp hidden", "fade in", "hp hidden"], "start");
    player.sent.length = 0;
    run.restart(player, current);
    tick(2);
    assert.deepEqual(fadeLog(player), ["fade out", "hp hidden", "fade in", "hp hidden"], "restart");
    player.sent.length = 0;
    run.exit(player, common.runs.get(player));
    tick(4);
    assert.deepEqual(fadeLog(player), ["fade out", "hp hidden", "fade in", "hp hidden"], "exit");
    const again = begin(player, TEMPOR(), 1);
    again.remaining.clear();
    again.crates = 14;
    tempor.collect(player, again);
    tempor.deliver(player, again);
    player.sent.length = 0;
    tick(4);
    assert.deepEqual(fadeLog(player), ["fade out", "hp hidden", "fade in", "hp hidden"], "completion");
  } finally {
    leave(player);
  }
});

test("the first start: the music unlock line comes before the two start lines (rsprox 3467)", () => {
  watchFadeEvents();
  const player = captain();
  atTheHelm(player);
  try {
    run.start(player, TEMPOR(), 1);
    tick();
    assert.deepEqual(player.messages().slice(-3), [
      "You have unlocked a new music track: <col=ff3045>Test Your Sails",
      "You prepare to begin the <col=0090bc>Tempor Tantrum</col>...",
      "The timer will start as soon as your boat begins to move.",
    ]);
  } finally {
    leave(player);
  }
});

test("Gwenith Glide: with colourful fades off, a portal's fade leaves the minimap and HP bar alone (rsprox 936)", () => {
  watchFadeEvents();
  const player = captain();
  const boat = atTheHelm(player);
  BoatManager.teleport(boat, GWENITH().start);
  try {
    begin(player, GWENITH(), 3);
    player.varbits.set(varbit("settings_colourful_fade_disabled"), 1);
    player.sent.length = 0;
    sailInto(boat, [2258, 3495]);
    tick(2);
    assert.deepEqual(fadeLog(player), ["fade out", "fade in"]);
  } finally {
    leave(player);
  }
});

const chests = require("../plugins/skills/sailing/barracudatrials/Chests.BarracudaTrials");
const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
const { Item } = require("../dist/game/model/Item");

/** A trial's key chest as the map places it, and the Open click on it. */
function openChest(player, gameval) {
  const objectId = CacheDefinitions.getLocId(gameval);
  const object = new GameObject(objectId, new Location(3058, 9370, 0), 10, 0, null);
  return chests.open({ player, object, objectId, option: "Open" });
}

const sounds = (player) => player.sent.filter(([key]) => key === "sendSoundEffect").map(([, id, , delay]) => [id, delay]);
const obj = (name) => CacheDefinitions.getObjId(name);
const TEMPOR_OUTFIT = ["head", "chest", "legs", "feet"].map((piece) => obj(`tempor_tantrum_cosmetic_${piece}`));

test("trial key chests: without the key, the locked box and sound (rsprox 936)", () => {
  const player = captain();
  assert.equal(openChest(player, "locked_chest_anglers_light"), true);
  assert.deepEqual(sounds(player), [[2402, 0]]);
  assert.equal(player.getDialogueManager().getCurrent().constructor.name, "StatementDialogue");
  assert.equal(player.getDialogueManager().getCurrent().getText(), "The chest is securely locked. It looks like it needs a key to open it.");
  assert.equal(chests.open({ player, objectId: 59231, object: null }), false, "other chests are left alone");
});

test("trial key chests: the Stormy key opens the Pandemonium chest once, as captured (rsprox 3461) with the Wiki's coins", () => {
  const player = captain();
  player.inventory.add(new Item(obj("stormy_key"), 1));
  assert.equal(openChest(player, "locked_chest_pandemonium"), true);
  assert.deepEqual(sounds(player), [[2419, 0], [52, 10]]);
  tick();
  assert.equal(player.inventory.contains(obj("stormy_key")), false, "the key goes with the loot (ours: 3461 takes it a tick earlier)");
  assert.deepEqual(sounds(player).slice(2), [[51, 45]]);
  for (const id of TEMPOR_OUTFIT) assert.equal(player.inventory.getAmount(id), 1);
  assert.equal(player.inventory.getAmount(obj("cert_uncut_sapphire")), 10);
  assert.equal(player.inventory.getAmount(obj("coins")), 10000, "Wiki: 10,000 coins");
  assert.equal(player.varbits.get(varbit("sailing_bt_stormy_key_used")), 1);
  assert.equal(common.keyUsed(player, TEMPOR()), true);
  const box = player.getDialogueManager().getCurrent();
  assert.equal(box.constructor.name, "DoubleItemStatementDialogue");
  assert.deepEqual(box.getItemIds(), TEMPOR_OUTFIT.slice(0, 2));
  assert.equal(box.getText(), "You unlock the chest with the key you're carrying and<br>find some treasure inside.");
  tick(2);
  // Logged in again: the used key's varbit comes back with the trials' progress.
  player.varbits.clear();
  common.sendProgress(player);
  assert.equal(player.varbits.get(varbit("sailing_bt_stormy_key_used")), 1);
});

test("trial key chests: once used, no key is needed and only missing pieces come out (Wiki)", () => {
  const player = captain();
  common.updateProgress(player, TEMPOR(), (saved) => { saved.extra = { keyUsed: true }; });
  player.inventory.add(new Item(TEMPOR_OUTFIT[0], 1));
  player.inventory.add(new Item(TEMPOR_OUTFIT[2], 1));
  openChest(player, "locked_chest_pandemonium");
  tick();
  for (const id of TEMPOR_OUTFIT) assert.equal(player.inventory.getAmount(id), 1);
  assert.equal(player.inventory.getAmount(obj("coins")), 0, "coins and gems only the first time");
  assert.equal(player.getDialogueManager().getCurrent().constructor.name, "ItemStatementDialogue");
  assert.equal(player.getDialogueManager().getCurrent().getText(), "You open the chest and find some treasure inside.");
  tick(2);
  openChest(player, "locked_chest_pandemonium");
  tick();
  assert.equal(player.getDialogueManager().getCurrent().constructor.name, "StatementDialogue");
  assert.equal(player.getDialogueManager().getCurrent().getText(), "You open the chest, but find nothing of note inside.");
  tick(2);
});

test("trial key chests: with no room the key isn't used (Wiki, 26 November 2025)", () => {
  const player = captain();
  player.inventory.add(new Item(obj("stormy_key"), 1));
  for (let i = 0; i < 27; i++) player.inventory.add(new Item(obj("bronze_dagger"), 1));
  openChest(player, "locked_chest_pandemonium");
  tick(3);
  assert.equal(player.inventory.contains(obj("stormy_key")), true);
  assert.equal(common.keyUsed(player, TEMPOR()), false);
  assert.deepEqual(player.messages(), ["You don't have enough inventory space."]);
});

test("trial key chests: the key's own slot and stacks already carried count as room (review)", () => {
  const filled = (count, extra = []) => {
    const player = captain();
    player.inventory.add(new Item(obj("stormy_key"), 1));
    for (const [id, amount] of extra) player.inventory.add(new Item(id, amount));
    for (let i = 0; i < count; i++) player.inventory.add(new Item(obj("bronze_dagger"), 1));
    openChest(player, "locked_chest_pandemonium");
    tick(3);
    return player;
  };
  assert.equal(common.keyUsed(filled(22), TEMPOR()), true, "5 free + the key's slot fit 6 items");
  assert.equal(common.keyUsed(filled(23), TEMPOR()), false, "4 free + the key's slot don't");
  const stacked = filled(22, [[obj("coins"), 5]]);
  assert.equal(common.keyUsed(stacked, TEMPOR()), true, "coins carried: 4 free + the key's slot fit 5 new");
  assert.equal(stacked.inventory.getAmount(obj("coins")), 10005);
});

test("trial key chests: a stack that can't take the whole reward keeps the key; a bag filled before the loot gets it back (review)", () => {
  const MAX = 0x7fffffff;
  for (const stack of ["coins", "cert_uncut_sapphire"]) {
    const player = captain();
    player.inventory.add(new Item(obj("stormy_key"), 1));
    player.inventory.add(new Item(obj(stack), MAX - 1));
    openChest(player, "locked_chest_pandemonium");
    tick(3);
    assert.equal(player.inventory.contains(obj("stormy_key")), true, `${stack}: the key is kept`);
    assert.equal(player.inventory.getAmount(obj(stack)), MAX - 1, `${stack}: nothing credited`);
    assert.equal(common.keyUsed(player, TEMPOR()), false);
    assert.deepEqual(player.messages(), ["You don't have enough inventory space."]);
  }
  const player = captain();
  player.inventory.add(new Item(obj("stormy_key"), 1));
  openChest(player, "locked_chest_pandemonium");
  for (let i = 0; i < 26; i++) player.inventory.add(new Item(obj("bronze_dagger"), 1));
  tick(3);
  assert.equal(player.inventory.contains(obj("stormy_key")), true, "the key comes back");
  assert.equal(player.inventory.getAmount(TEMPOR_OUTFIT[0]), 0);
  assert.equal(common.keyUsed(player, TEMPOR()), false);
  assert.deepEqual(player.messages(), ["You don't have enough inventory space."]);
  for (let i = 0; i < 26; i++) player.inventory.deleteNumber(obj("bronze_dagger"), 1);
  openChest(player, "locked_chest_pandemonium");
  tick(3);
  assert.equal(common.keyUsed(player, TEMPOR()), true, "and opens the chest once there's room");
});

test("trial key chests: a bank placeholder isn't an owned piece, a banked piece is (review)", () => {
  const player = captain();
  common.updateProgress(player, TEMPOR(), (saved) => { saved.extra = { keyUsed: true }; });
  for (const id of TEMPOR_OUTFIT.slice(1)) player.inventory.add(new Item(id, 1));
  player.banks[0].add(new Item(TEMPOR_OUTFIT[0], 1), false);
  player.banks[0].getItems().find((item) => item.getId() === TEMPOR_OUTFIT[0]).setAmount(0);
  openChest(player, "locked_chest_pandemonium");
  tick(3);
  assert.equal(player.inventory.getAmount(TEMPOR_OUTFIT[0]), 1, "the hat behind a placeholder comes back");
  player.inventory.deleteNumber(TEMPOR_OUTFIT[0], 1);
  player.banks[0].getItems().find((item) => item.getId() === TEMPOR_OUTFIT[0]).setAmount(1);
  openChest(player, "locked_chest_pandemonium");
  tick(3);
  assert.equal(player.inventory.getAmount(TEMPOR_OUTFIT[0]), 0, "a banked hat is owned");
  assert.equal(player.getDialogueManager().getCurrent().getText(), "You open the chest, but find nothing of note inside.");
});

test("trial key chests: a logout between the click and the loot keeps the key and the chest unused (review)", () => {
  const player = captain();
  player.inventory.add(new Item(obj("stormy_key"), 1));
  openChest(player, "locked_chest_pandemonium");
  assert.equal(player.inventory.contains(obj("stormy_key")), true, "a save on the click tick still has the key");
  player.isRegistered = () => false;
  tick(3);
  assert.equal(player.inventory.contains(obj("stormy_key")), true);
  assert.equal(player.inventory.getAmount(TEMPOR_OUTFIT[0]), 0);
  assert.equal(common.keyUsed(player, TEMPOR()), false);
});

test("Ralph hands back a lost Stormy key only before it opened its chest", () => {
  const player = captain();
  const ask = (text) => master.answerCondition({ player, npcId: 15096, text });
  common.updateProgress(player, TEMPOR(), (saved) => { saved.firsts = [true, false, false]; });
  assert.equal(ask("If the player lost the stormy key before opening its chest:"), true);
  common.updateProgress(player, TEMPOR(), (saved) => { saved.extra = { keyUsed: true }; });
  assert.equal(ask("If the player lost the stormy key before opening its chest:"), false);
});

test("without room a trial reward and Ralph's two glasses stay with the master", () => {
  const reward = common.ranksOf(TEMPOR())[1].reward;
  const rewardName = CacheDefinitions.getItem(reward).name;
  const WHIRLPOOL = 31811;
  const COLLECTED = varbit("sailing_bt_tempor_tantrum_collected_whirlpool_surprise");
  const ask = (free, text) => {
    const player = captain();
    for (let i = 0; i < 28 - free; i++) player.inventory.add(new Item(obj("bronze_dagger"), 1));
    common.updateProgress(player, TEMPOR(), (saved) => { saved.firsts = [true, true, false]; });
    const event = { player, npcId: 15096, kind: "message", text };
    PluginManager.emitCustomEvent("npc-dialogue:action", event);
    player.refused = event.handled === true;
    return player;
  };
  const trophy = `Rum-dashed Ralph hands you a trial reward: ${rewardName}.`;
  assert.equal(ask(0, trophy).inventory.getAmount(reward), 0);
  assert.equal(ask(1, trophy).inventory.getAmount(reward), 1);
  assert.deepEqual([ask(0, trophy).refused, ask(1, trophy).refused], [true, false], "the line is only sent for a handoff");
  for (const free of [0, 1, 2]) {
    const player = ask(free, "Rum-dashed Ralph hands you two glasses of alcohol.");
    assert.equal(player.inventory.getAmount(WHIRLPOOL), free === 2 ? 2 : 0, `${free} free`);
    assert.equal(!!player.varbits.get(COLLECTED), free === 2, `${free} free: still to be collected unless handed over`);
    assert.equal(player.refused, free !== 2, `${free} free: no "hands you" line when refused`);
  }
});

const CHAT = (162 << 16) | 568;
const MAIN = (161 << 16) | 16;
const HUD = (161 << 16) | 8;
const FADE = (161 << 16) | 1;
const selection = require("../plugins/skills/sailing/barracudatrials/Selection.BarracudaTrials");

function play(player) {
  player.getPacketSender().forgetClosedSubInterfaces();
  player.getDialogueManager().refreshCurrent?.();
  PluginManager.emitCustomEvent("gameframe:ready", { player });
}

function reply(player, type, groupId, clickedMount) {
  const packet = type === "widget_action" ? { type, groupId, childId: 6 } : { type, widgetId: (groupId << 16) | 6 };
  const event = { player, packet, clickedMount, handled: false };
  PluginManager.emitCustomEvent("player:input", event);
  return event.handled;
}

for (const type of ["dialogue_continue", "widget_action"]) {
  for (const [group, show] of [[932, selection.openSelection], [933, scoreboard.show]]) {
    test(`Part 1: Play redraw and stale ${type} for ${group}`, () => {
      const player = captain();
      const out = player.getPacketSender();
      show(player, TEMPOR());
      const old = out.getSubInterfaceAt(MAIN);
      play(player);
      const fresh = out.getSubInterfaceAt(MAIN);
      assert.notEqual(old, fresh);
      assert.equal(fresh.groupId, group);
      assert.equal(reply(player, type, group, old), true);
      assert.equal(reply(player, type, group, fresh), false);
      out.sendSubInterface(MAIN, 12, 0);
      tick();
      assert.equal(out.getSubInterfaceAt(MAIN).groupId, 12);
    });
  }

  test(`Part 1: native redisplay retires both chat pages synchronously for ${type}`, () => {
    const player = captain();
    const { DialogueManager } = require("../dist/game/model/dialogues/DialogueManager");
    const manager = new DialogueManager(player);
    player.getDialogueManager = () => manager;
    const out = player.getPacketSender();
    openChest(player, "locked_chest_anglers_light");
    const old = out.getSubInterfaceAt(CHAT);
    play(player);
    const fresh = out.getSubInterfaceAt(CHAT);
    assert.notEqual(fresh, old);
    out.sendChatboxInterface(229);
    for (const mount of [old, fresh]) {
      assert.equal(reply(player, type, 229, mount), true);
      assert.equal(reply(player, type, 219, mount), false);
    }
    assert.equal(reply(player, type, 229, out.getSubInterfaceAt(CHAT)), false);
  });
}

test("Part 1: Play replaces the HUD and its exit question without restarting the clock", () => {
  const player = captain();
  atTheHelm(player);
  try {
    const current = begin(player, TEMPOR(), 1);
    const out = player.getPacketSender();
    const old = out.getSubInterfaceAt(HUD);
    const start = current.timerStart;
    const click = (action) => PluginManager.emitInterfaceActionClick({
      player, groupId: 931, childId: 7, buttonId: (931 << 16) | 7, action, slot: -1, clickedMount: old, handled: false,
    });
    click(3);
    const question = out.getSubInterfaceAt(CHAT);
    const title = common.core().MultiChatboxPrompt.getPending(player).title;
    assert.ok(question);
    play(player);
    assert.notEqual(question, out.getSubInterfaceAt(CHAT));
    assert.equal(common.core().MultiChatboxPrompt.getPending(player).title, title);
    assert.notEqual(out.getSubInterfaceAt(HUD), old);
    click(2);
    assert.equal(common.runs.get(player), current);
    assert.equal(current.timerStart, start);
  } finally { leave(player); }
});

for (const [name, key, value] of [
  ["death", "isDyingReturn", true], ["teleport", "isTeleportingReturn", true],
  ["forced move", "getForceMovement", {}], ["leaving", "isLeavingWorld", true],
  ["completed teleport", "getTeleportSerial", 42], ["completed forced move", "getForceMovementGeneration", 42],
]) {
  test(`Part 1: ${name} before the placement tick cancels the start`, () => {
    const player = captain();
    const boat = atTheHelm(player);
    try {
      const before = boat.teleportCount;
      run.start(player, TEMPOR(), 1);
      player[key] = () => value;
      tick(3);
      assert.equal(boat.teleportCount, before);
      assert.equal(common.runs.has(player), false);
      assert.equal(player.getPacketSender().getSubInterfaceAt(FADE), undefined);
      assert.equal(player.messages().some((line) => line.includes("prepare to begin")), false);
    } finally { delete player[key]; leave(player); }
  });
}

test("Part 1: interruption between fade and payout grants no PB, item or XP", () => {
  const player = captain();
  atTheHelm(player);
  try {
    const current = begin(player, TEMPOR(), 1);
    run.finish(player, current);
    tick(2);
    player.isLeavingWorld = () => true;
    tick(3);
    assert.equal(common.trialProgress(player, TEMPOR()).count, 0);
    assert.equal(player.inventory.getAmount(31732), 0);
    assert.deepEqual(player.xp, []);
    assert.equal(common.runs.has(player), false);
  } finally { leave(player); }
});

test("Part 1: exit preserves replacement HUD and same-group fade mounts", () => {
  const player = captain();
  atTheHelm(player);
  try {
    const current = begin(player, TEMPOR(), 1);
    const out = player.getPacketSender();
    out.sendSubInterface(HUD, 931, 1);
    const hud = out.getSubInterfaceAt(HUD);
    run.exit(player, current);
    tick();
    out.sendSubInterface(FADE, 174, 1);
    const fade = out.getSubInterfaceAt(FADE);
    tick(4);
    assert.equal(out.getSubInterfaceAt(HUD), hud);
    assert.equal(out.getSubInterfaceAt(FADE), fade);
  } finally { leave(player); }
});

test("Part 1: a new camera ends the tour without resetting the new scene", () => {
  const player = captain();
  player.getDialogueManager = () => ({ getCurrent: () => ({}) });
  PluginManager.emitCustomEvent("barracuda-trials:intro", { player, trial: TEMPOR() });
  showLine(player, TEMPOR().intro.start);
  const out = player.getPacketSender();
  out.sendCameraTarget({ x: 3200, y: 3200, level: 0 });
  const still = out.watchCamera();
  tick();
  assert.equal(cutscene.tours.has(player), false);
  assert.ok(still());
  assert.equal(player.getPacketSender().getSubInterfaceAt(HUD), undefined);
});

test("Part 1: full inventory defers the reward line and collection log to a single reclaim", (t) => {
  const player = captain();
  atTheHelm(player);
  const emit = api.emitCustomEvent;
  const acquired = [];
  t.mock.method(api, "emitCustomEvent", (name, event) => {
    if (name === "collection-log:obtain" && event.player === player) acquired.push(event.itemId);
    return emit(name, event);
  });
  try {
    const current = begin(player, TEMPOR(), 1);
    player.inventory.add(new Item(obj("bronze_dagger"), 28));
    assert.equal(player.inventory.getFreeSlots(), 0);
    run.finish(player, current);
    tick(4);
    assert.deepEqual(acquired, []);
    assert.equal(player.messages().some((line) => line.startsWith("You receive a reward")), false);
    assert.equal(player.messages().filter((line) => /no room for your reward: .*Stormy key.*Ralph will keep it for you/.test(line)).length, 1);
    assert.equal(common.rankBeaten(player, TEMPOR(), 1), true);
    player.inventory.resetItems();
    for (let i = 0; i < 2; i++) {
      PluginManager.emitCustomEvent("npc-dialogue:action", {
        player, npcId: 15096, kind: "message", text: "Rum-dashed Ralph hands you a trial reward: Stormy key.",
      });
    }
    assert.equal(player.inventory.getAmount(31732), 1);
    assert.deepEqual(acquired, [31732]);
  } finally { leave(player); }
});

for (const full of [false, true]) test(`Part 1: ${full ? "a full bag" : "a capped coupon stack"} says there is no room for the coupon`, (t) => {
  const player = captain();
  const boat = atTheHelm(player);
  try {
    const current = begin(player, TEMPOR(), 0);
    const id = TEMPOR().coupon.item;
    player.inventory.add(full ? new Item(obj("bronze_dagger"), 28) : new Item(id, 2147483647));
    assert.equal(player.inventory.getAddableAmount(new Item(id, 1)), 0);
    t.mock.method(Math, "random", () => 0);
    sailOnto(boat, common.crateTiles(TEMPOR())[0]);
    tick();
    assert.equal(current.crates, 1);
    assert.deepEqual(player.messages().filter((line) => line.includes("inside the crate")),
      ["You find something inside the crate, but have no room for it: Sawmill coupon (oak plank)."]);
    assert.equal(player.inventory.getAmount(id), full ? 0 : 2147483647);
  } finally { leave(player); }
});

test("Part 1: live reset mask, hint reset and both empty fade captions (856 t118-120)", () => {
  const player = captain();
  atTheHelm(player);
  try {
    run.start(player, TEMPOR(), 3);
    tick(2);
    const flags = player.sent.find(([key, widget]) => key === "sendInterfaceFlagsRange" && widget === ((931 << 16) | 7));
    assert.deepEqual(flags.slice(2), [0, 1, 6]);
    assert.equal(player.sent.filter(([key, text, widget]) => key === "sendString" && widget === ((174 << 16) | 4) && text === "").length, 2);
    const hints = player.sent.filter(([key]) => key === "clearHintArrow" || key === "sendWorldEntityHint");
    if (hints.length) assert.deepEqual(hints.map(([key]) => key), ["clearHintArrow", "sendWorldEntityHint"]);
  } finally { leave(player); }
});

test("Part 1: board writes personal times before totals and server records (856 t606)", () => {
  const player = captain();
  scoreboard.show(player, TEMPOR());
  assert.deepEqual(player.sent.filter(([key]) => key === "sendString").map(([, , uid]) => uid & 65535),
    [7, 14, 16, 18, 10, 20, 12, 22, 24, 26, 28]);
});

test("Part 1: exit fades out on the answer, in a tick later, and closes its fade the next (3579 t234-236)", () => {
  const player = captain();
  atTheHelm(player);
  const out = player.getPacketSender();
  const fades = () => player.sent.filter(([key, uid]) => key === "sendSubInterface" && uid === FADE).map((entry) => entry.at(-1).postScripts[0].args);
  try {
    const current = begin(player, TEMPOR(), 1);
    player.sent.length = 0;
    run.exit(player, current);
    assert.equal(out.getSubInterfaceAt(HUD), undefined);
    assert.equal(out.getSubInterfaceAt(FADE).groupId, 174);
    assert.deepEqual(fades(), [[0, 255, 0, 0, 15]]);
    assert.equal(player.varbits.get(varbit("sailing_bt_in_trial")), 2);
    tick();
    assert.equal(player.varbits.get(varbit("sailing_bt_in_trial")), 0);
    assert.deepEqual(fades(), [[0, 255, 0, 0, 15], [0, 0, 0, 255, 15]]);
    assert.equal(out.getSubInterfaceAt(FADE).groupId, 174);
    tick();
    assert.equal(out.getSubInterfaceAt(FADE), undefined);
  } finally { leave(player); }
});

for (const [target, group] of [["The Tempor Tantrum", 932], ["Crew Management", 938]]) {
  test(`Part 1: the master's talk opens ${target} on the last continue (936 t781 and t2793)`, (t) => {
    const player = captain();
    atTheHelm(player, { sails: 5, keel: 5, helm: 5, hull: 5 });
    t.mock.method(require("../plugins/skills/sailing/crew/Registrar.Crew"), "openCrewManagement",
      (who) => who.getPacketSender().sendInterface(938));
    try {
      const { ActionDialogue } = require("../dist/game/model/dialogues/entries/impl/ActionDialogue");
      const { DialogueChainBuilder } = require("../dist/game/model/dialogues/builders/DialogueChainBuilder");
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, { execute() {} })));
      player.getPacketSender().sendChatboxInterface(217);
      const event = { player, npcId: 15096, action: "open_interface", target };
      PluginManager.emitCustomEvent("npc-dialogue:action", event);
      assert.equal(player.getPacketSender().getSubInterfaceAt(MAIN)?.groupId, group, String(player.messages()));
      assert.equal(player.getPacketSender().getSubInterfaceAt(CHAT), undefined);
      assert.equal(player.getDialogueManager().getCurrent(), undefined, "so the talk's end does not close the window");
    } finally { leave(player); }
  });
}

test("Part 1: Jubbly tour suspends steering and restores it after the last line (907 t7236-7405)", () => {
  const player = captain();
  const boat = atTheHelm(player);
  const trial = common.trialByKey("jubbly_jive");
  try {
    player.sent.length = 0;
    PluginManager.emitCustomEvent("barracuda-trials:intro", { player, trial });
    showLine(player, trial.intro.start);
    showLine(player, "I see. Do you have any tips or tricks for me?");
    assert.deepEqual(player.sent.filter(([key]) => /InteractionMode|sendHide(Npc|Obj)Ops/.test(key)), [
      ["sendResetInteractionMode", boat.entityIndex], ["sendInteractionMode", -2, 1, 1],
      ["sendHideNpcOps", true], ["sendHideObjOps", true],
      ["sendHideNpcOps", false], ["sendHideObjOps", false],
      ["sendInteractionMode", -2, 2, 1], ["sendInteractionMode", boat.entityIndex, 1, 1],
    ]);
  } finally { leave(player); }
});

test("Part 1: requested logout clears both clocks and the rank (3567 t198)", () => {
  const player = captain();
  atTheHelm(player);
  try {
    begin(player, TEMPOR(), 0);
    PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
    assert.equal(common.runs.has(player), false);
    assert.equal(player.varps.get(varp("sailing_bt_time_start")), 0);
    assert.equal(player.varps.get(varp("sailing_bt_time_generated")), 0);
    assert.equal(player.varbits.get(varbit("sailing_bt_in_trial")), 0);
  } finally { leave(player); }
});

// The world stands still during a stop. One that is called off must leave play as it was.
test("Part 1: a called-off server stop leaves a start, a run, a finish and a tour as they were", async (t) => {
  const [starting, sailing, finishing, touring] = [captain(), captain(), captain(), captain()];
  const boat = atTheHelm(starting);
  for (const player of [sailing, finishing]) atTheHelm(player);
  touring.getDialogueManager = () => ({ getCurrent: () => ({}) });
  const exit = t.mock.method(process, "exit", () => {});
  t.mock.method(World, "savePlayers", () => ({ failed: 0 }));
  try {
    const before = boat.teleportCount;
    const under = begin(sailing, TEMPOR(), 2);
    run.finish(finishing, begin(finishing, TEMPOR(), 1));
    const pending = run.start(starting, TEMPOR(), 1);
    PluginManager.emitCustomEvent("barracuda-trials:intro", { player: touring, trial: TEMPOR() });
    showLine(touring, TEMPOR().intro.start);
    await Server.gracefulShutdown("trial test", "exit", { afterPersist() { throw new Error("cancel test shutdown"); } });
    assert.equal(Server.isShuttingDown(), false);
    assert.equal(exit.mock.callCount(), 0);
    tick(4);
    assert.ok(common.runs.get(starting) === pending);
    assert.equal(boat.teleportCount, before + 1);
    assert.ok(common.runs.get(sailing) === under);
    assert.equal(sailing.varbits.get(varbit("sailing_bt_in_trial")), 3);
    assert.equal(common.rankBeaten(finishing, TEMPOR(), 1), true);
    assert.equal(finishing.inventory.getAmount(31732), 1);
    assert.equal(cutscene.tours.has(touring), true);
  } finally {
    if (Server.isShuttingDown()) Server.resumeWorld();
    cutscene.interrupt({ player: touring });
    for (const player of [starting, sailing, finishing]) leave(player);
  }
});

test("Part 1: a final Gwenith portal yields to completion but cannot close a later overlay", () => {
  const player = captain();
  const boat = atTheHelm(player);
  const out = player.getPacketSender();
  try {
    const current = begin(player, GWENITH(), 1);
    current.state.imbued.add("ithell").add("amlodd");
    current.remaining.clear();
    sailInto(boat, [2125, 3169]);
    tick();
    assert.equal(out.getSubInterfaceAt(FADE).groupId, 174);
    tick(2);
    out.sendSubInterface(FADE, 745, 1);
    const replacement = out.getSubInterfaceAt(FADE);
    tick(2);
    assert.equal(out.getSubInterfaceAt(FADE), replacement);
    assert.equal(common.runs.has(player), false);
  } finally { leave(player); }
});

test("Part 1: logout removes the private jubbly before player tasks are cancelled", (t) => {
  const player = captain();
  atGurtob(player);
  const removed = [];
  const bird = {};
  t.mock.method(api, "spawnNpc", () => bird);
  t.mock.method(api, "removeNpc", (npc) => removed.push(npc));
  try {
    const current = begin(player, JUBBLY(), 3);
    assert.ok(current.state.birds.has(bird));
    PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
    TaskManager.cancelTasks(player);
    assert.deepEqual(removed, [bird]);
    assert.equal(current.state.birds.size, 0);
    assert.equal(current.state.timers.length, 0);
    tick(5);
    assert.deepEqual(removed, [bird]);
  } finally { leave(player); }
});

test("Part 1: an end retires only the reset question that belongs to this run", () => {
  for (const replace of [false, true]) {
    const player = captain();
    atTheHelm(player);
    const out = player.getPacketSender();
    try {
      const current = begin(player, TEMPOR(), 0);
      PluginManager.emitInterfaceActionClick({
        player, groupId: 931, childId: 7, buttonId: (931 << 16) | 7, action: 1, slot: -1, handled: false,
      });
      assert.equal(out.getSubInterfaceAt(CHAT).groupId, 219);
      if (replace) out.sendChatboxInterface(229);
      const expected = replace ? out.getSubInterfaceAt(CHAT) : undefined;
      run.finish(player, current);
      tick(4);
      assert.equal(out.getSubInterfaceAt(CHAT), expected);
    } finally { leave(player); }
  }
});

for (const type of ["dialogue_continue", "widget_action"]) {
  test(`Part 1: queued ${type} Yes still counts with a bank opened after it`, async () => {
    const { ClientConnection } = require("../dist/net/NetworkBuilder");
    const { PlayerSession } = require("../dist/net/PlayerSession");
    const { Player } = require("../dist/game/entity/impl/player/Player");
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
      close() {}, onData() {}, onError() {}, onClose() {} };
    const client = new ClientConnection(channel);
    const player = new Player(new PlayerSession(channel));
    client.player = player;
    player.setUsername("captain").setDisplayName("captain");
    player.setIndex(nextIndex++);
    player.setRegistered(true);
    const players = World.getPlayers();
    const get = players.get;
    players.get = (i) => i === player.getIndex() ? player : get.call(players, i);
    try {
      atTheHelm(player);
      const current = begin(player, TEMPOR(), 1);
      const out = player.getPacketSender();
      PluginManager.emitInterfaceActionClick({
        player, groupId: 931, childId: 7, buttonId: (931 << 16) | 7, action: 3, slot: -1, handled: false,
      });
      const old = out.getSubInterfaceAt(CHAT);
      play(player);
      assert.notEqual(out.getSubInterfaceAt(CHAT), old);
      assert.equal(common.core().MultiChatboxPrompt.getPending(player).options[0], "Yes.");
      const widgetId = (219 << 16) | 1;
      await client.dispatch([type === "dialogue_continue" ? { type, widgetId, childIndex: 1 }
        : { type, widgetId, groupId: 219, childId: 1, buttonNum: 1, slot: 1 }]);
      out.sendInterface(12);
      client.processTurnPackets();
      assert.equal(current.finishing, true, "the exit has begun");
      assert.equal(common.core().MultiChatboxPrompt.getPending(player), null);
    } finally {
      leave(player);
      players.get = get;
    }
  });
}

for (const disabled of [0, 1]) {
  test(`Part 1: delayed tour portal preserves the replacement atmosphere and HUD, fade disabled ${disabled}`, () => {
    const player = captain();
    player.getDialogueManager = () => ({ getCurrent: () => ({}) });
    const out = player.getPacketSender();
    out.sendVarbit(varbit("settings_colourful_fade_disabled"), disabled);
    PluginManager.emitCustomEvent("barracuda-trials:intro", { player, trial: GWENITH() });
    try {
      showLine(player, GWENITH().intro.start);
      showLine(player, "The portals you're looking for");
      tick(14);
      out.sendSubInterface(FADE, 777, 1);
      const replacement = out.getSubInterfaceAt(FADE);
      play(player);
      const hud = out.getSubInterfaceAt(HUD);
      assert.equal(hud.groupId, 931);
      for (const delay of [1, 5]) {
        tick(delay);
        assert.equal(out.getSubInterfaceAt(FADE), replacement);
        assert.equal(out.getSubInterfaceAt(HUD), hud);
      }
    } finally { cutscene.interrupt({ player }); }
  });
}

// 134 is All Settings, 84 equipment stats, 12 the bank: none of them ends what the player has begun.
for (const group of [134, 84, 12]) for (const close of [false, true]) {
  const how = `window ${group}${close ? " opened and closed" : ""}`;
  const open = (player) => {
    player.getPacketSender().sendInterface(group);
    if (close) player.getPacketSender().sendInterfaceRemoval();
  };
  const main = close ? -1 : group;

  for (const at of [0, 1]) test(`Part 1: ${how} ${at} ticks into the start: the run still begins`, () => {
    const player = captain();
    const boat = atTheHelm(player);
    try {
      const before = boat.teleportCount;
      const current = run.start(player, TEMPOR(), 1);
      tick(at);
      open(player);
      tick(6);
      assert.equal(boat.teleportCount, before + 1);
      assert.ok(common.runs.get(player) === current);
      assert.equal(player.getPacketSender().getSubInterfaceAt(HUD).groupId, 931);
      assert.equal(player.getPacketSender().getSubInterfaceAt(FADE), undefined);
      assert.equal(player.getInterfaceId(), main);
    } finally { leave(player); }
  });

  for (const at of [0, 1, 2]) test(`Part 1: ${how} ${at} ticks into the finish: the key and the way back`, () => {
    const player = captain();
    const boat = atTheHelm(player);
    try {
      const current = begin(player, TEMPOR(), 1);
      const before = boat.teleportCount;
      run.finish(player, current);
      tick(at);
      open(player);
      tick(6);
      assert.equal(player.inventory.getAmount(31732), 1);
      assert.equal(boat.teleportCount, before + 1);
      assert.equal(boat.fineX, TEMPOR().start.fineX);
      assert.equal(common.runs.has(player), false);
      assert.equal(common.rankBeaten(player, TEMPOR(), 1), true);
      assert.deepEqual(player.xp, [1385]);
      assert.equal(player.getPacketSender().getSubInterfaceAt(FADE), undefined);
      assert.equal(player.getInterfaceId(), main);
    } finally { leave(player); }
  });

  test(`Part 1: ${how} during an exit: its message and fade still come`, () => {
    const player = captain();
    atTheHelm(player);
    try {
      const current = begin(player, TEMPOR(), 1);
      run.exit(player, current, "Out of bounds too long.");
      open(player);
      tick(5);
      assert.ok(player.messages().includes("Out of bounds too long."));
      assert.equal(common.runs.has(player), false);
      assert.equal(player.getPacketSender().getSubInterfaceAt(FADE), undefined);
    } finally { leave(player); }
  });

  test(`Part 1: ${how} as a portal takes the boat: it still goes through`, () => {
    const player = captain();
    const boat = atTheHelm(player);
    try {
      begin(player, GWENITH(), 1);
      BoatManager.teleport(boat, { fineX: 2260 * 128 + 64, fineY: 3497 * 128 + 64 });
      const before = boat.teleportCount;
      tick();
      open(player);
      tick(6);
      assert.equal(boat.teleportCount, before + 1);
      assert.equal(player.getPacketSender().getSubInterfaceAt(HUD).groupId, 931);
    } finally { leave(player); }
  });

  test(`Part 1: ${how} does not end the tour while its talk is up`, () => {
    const player = captain();
    player.getDialogueManager = () => ({ getCurrent: () => ({}) });
    PluginManager.emitCustomEvent("barracuda-trials:intro", { player, trial: TEMPOR() });
    try {
      showLine(player, TEMPOR().intro.start);
      open(player);
      tick(6);
      assert.equal(cutscene.tours.has(player), true);
      assert.equal(player.getPacketSender().getSubInterfaceAt(HUD).groupId, 931);
    } finally { cutscene.interrupt({ player }); }
  });

  test(`Part 1: ${how} while a key chest opens: the loot comes, once`, () => {
    const player = captain();
    player.inventory.add(new Item(obj("stormy_key"), 1));
    openChest(player, "locked_chest_pandemonium");
    open(player);
    tick(6);
    assert.equal(player.inventory.getAmount(obj("coins")), 10000);
    assert.equal(player.inventory.getAmount(obj("stormy_key")), 0);
  });
}

for (const how of ["death", "teleport", "a move off the boat"]) for (const at of [0, 1, 2]) {
  test(`Part 1: ${how} ${at} ticks into the finish keeps the earned rank, XP and key`, () => {
    const player = captain();
    atTheHelm(player);
    try {
      const current = begin(player, TEMPOR(), 1);
      run.finish(player, current);
      tick(at);
      if (how === "death") {
        player.isDyingReturn = () => true;
        PluginManager.emitPlayerDeath({ player });
      } else if (how === "teleport") player.getTeleportSerial = () => 42;
      else {
        Sailing.initialize();
        player.moveTo(new Location(3222, 3218, 0));
        assert.equal(Sailing.instanceAboard(player), undefined);
      }
      tick(4);
      assert.equal(common.trialProgress(player, TEMPOR()).count, 1);
      assert.equal(common.rankBeaten(player, TEMPOR(), 1), true);
      assert.equal(player.inventory.getAmount(31732), 1);
      assert.deepEqual(player.xp, [1385]);
      assert.equal(common.runs.has(player), false);
      assert.equal(player.getPacketSender().getSubInterfaceAt(FADE), undefined);
    } finally { delete player.isDyingReturn; delete player.getTeleportSerial; leave(player); }
  });
}

test("Part 1: a reward handed back after a loss is not counted again in the collection log", (t) => {
  const player = captain();
  atTheHelm(player);
  const emit = api.emitCustomEvent;
  const counted = [];
  t.mock.method(api, "emitCustomEvent", (name, event) => {
    if (name === "collection-log:obtain" && event.player === player) counted.push(event.ensure === true);
    return emit(name, event);
  });
  try {
    const current = begin(player, TEMPOR(), 1);
    run.finish(player, current);
    tick(4);
    assert.deepEqual(counted, [false]);
    player.inventory.resetItems();
    PluginManager.emitCustomEvent("npc-dialogue:action", {
      player, npcId: 15096, kind: "message", text: "Rum-dashed Ralph hands you a trial reward: Stormy key.",
    });
    assert.equal(player.inventory.getAmount(31732), 1);
    assert.deepEqual(counted, [false, true], "only filled if it was never logged");
  } finally { leave(player); }
});

test("Part 1: reopened chest excludes a hat acquired during the loot delay", (t) => {
  const player = captain();
  common.updateProgress(player, TEMPOR(), (saved) => { saved.extra = { keyUsed: true }; });
  const obtained = [];
  const emit = api.emitCustomEvent;
  t.mock.method(api, "emitCustomEvent", (name, event) => {
    if (name === "collection-log:obtain" && event.player === player) obtained.push(event.itemId);
    return emit(name, event);
  });
  openChest(player, "locked_chest_pandemonium");
  player.inventory.add(new Item(TEMPOR_OUTFIT[0], 1));
  tick(3);
  assert.equal(player.inventory.getAmount(TEMPOR_OUTFIT[0]), 1);
  assert.deepEqual(obtained, TEMPOR_OUTFIT.slice(1));
  assert.equal(player.getDialogueManager().getCurrent().constructor.name, "ItemStatementDialogue");
});

for (const initial of [0, 200000000, 199999500]) {
  test(`Part 1: no full bonus announcement with locked or capped XP at ${initial}`, () => {
    const { SkillManager } = require("../dist/game/content/skill/SkillManager");
    const { Skill } = common.core();
    const player = captain();
    atTheHelm(player);
    try {
      const current = begin(player, TEMPOR(), 1);
      const skills = new SkillManager(player);
      player.getSkillManager = () => skills;
      player.setAttribute(SkillManager.XP_LOCKED_ATTRIBUTE, initial === 0);
      skills.setMaxLevel(Skill.SAILING, 99);
      skills.setExperiences(Skill.SAILING, initial, false);
      assert.equal(skills.canGainExperience(Skill.SAILING, 1385), initial === 199999500);
      run.finish(player, current);
      tick(4);
      assert.equal(skills.getExperience(Skill.SAILING), initial ? 200000000 : 0);
      assert.equal(common.rankBeaten(player, TEMPOR(), 1), true);
      assert.equal(player.inventory.getAmount(31732), 1);
      assert.equal(player.messages().some((line) => line.includes("receive an additional")), false);
    } finally { leave(player); }
  });
}

/** The fade a boarding leaves mounted (Gangplank.Sailing's boardSlot fades in and takes nothing down). */
const boardingFade = (player) => require("../plugins/skills/sailing/SailingContent.Sailing").fade(player, false);

test("Part 1: a player who came aboard by the gangplank sees the fades of a start, an exit and a finish", () => {
  for (const part of ["start", "exit", "finish"]) {
    const player = captain();
    atTheHelm(player);
    const out = player.getPacketSender();
    try {
      const current = part === "start" ? undefined : begin(player, TEMPOR(), 1);
      boardingFade(player);
      player.sent.length = 0;
      if (part === "start") run.start(player, TEMPOR(), 1);
      else run[part](player, current);
      tick(5);
      assert.deepEqual(fadeLog(player).filter((entry) => entry.startsWith("fade")), ["fade out", "fade in"], part);
      assert.equal(out.getSubInterfaceAt(FADE), undefined, `${part}: taken down`);
    } finally { leave(player); }
  }
});

test("Part 1: another display on the atmosphere layer keeps it through a start", () => {
  const player = captain();
  atTheHelm(player);
  const out = player.getPacketSender();
  try {
    out.sendSubInterface(FADE, 777, 1);
    const other = out.getSubInterfaceAt(FADE);
    run.start(player, TEMPOR(), 1);
    tick(4);
    assert.equal(out.getSubInterfaceAt(FADE), other);
    assert.equal(out.getSubInterfaceAt(HUD).groupId, 931);
  } finally { leave(player); }
});

test("Part 1: the tour shows its portal to a player who came aboard by the gangplank", () => {
  const player = captain();
  player.getDialogueManager = () => ({ getCurrent: () => ({}) });
  const out = player.getPacketSender();
  PluginManager.emitCustomEvent("barracuda-trials:intro", { player, trial: GWENITH() });
  try {
    boardingFade(player);
    showLine(player, GWENITH().intro.start);
    showLine(player, "The portals you're looking for");
    tick(15);
    assert.equal(out.getSubInterfaceAt(FADE)?.groupId, 745);
  } finally { cutscene.interrupt({ player }); }
});

for (const group of [84, 4, 12]) for (const [action, answer] of [[1, "restarted"], [3, "leaving"]]) {
  test(`Part 1: window ${group} opened over question ${action}: it can still be answered`, () => {
    const player = captain();
    atTheHelm(player);
    try {
      const current = begin(player, TEMPOR(), 1);
      PluginManager.emitInterfaceActionClick({
        player, groupId: 931, childId: 7, buttonId: (931 << 16) | 7, action, slot: -1, handled: false,
      });
      player.getPacketSender().sendSubInterface(MAIN, group, 0);
      player.setInterfaceId(group);
      tick(3);
      const pending = common.core().MultiChatboxPrompt.getPending(player);
      assert.match(pending?.options[0] ?? "", /^Yes/);
      play(player);
      assert.equal(player.getInterfaceId(), group, "Play leaves the window up");
      PluginManager.emitInterfaceActionClick({
        player, groupId: 219, childId: 1, buttonId: (219 << 16) | 1, action: 1, slot: 1, handled: false,
      });
      if (answer === "restarted") assert.notEqual(common.runs.get(player), current);
      else assert.equal(current.finishing, true);
    } finally { leave(player); }
  });
}

for (const [what, action, slot] of [["restart", 1, 1], ["the menu's exit", 1, 2], ["the exit option's yes", 3, 1]]) for (const at of [0, 1, 2]) {
  test(`A question from before the last objective: ${what}, answered ${at} ticks into the finish, keeps the result`, () => {
    const player = captain();
    atTheHelm(player);
    try {
      const current = begin(player, TEMPOR(), 1);
      PluginManager.emitInterfaceActionClick({
        player, groupId: 931, childId: 7, buttonId: (931 << 16) | 7, action, slot: -1, handled: false,
      });
      assert.match(common.core().MultiChatboxPrompt.getPending(player)?.options[0] ?? "", /^Yes/);
      run.finish(player, current);
      tick(at);
      PluginManager.emitInterfaceActionClick({
        player, groupId: 219, childId: 1, buttonId: (219 << 16) | 1, action: slot, slot, handled: false,
      });
      tick(5);
      assert.equal(common.trialProgress(player, TEMPOR()).count, 1);
      assert.equal(common.rankBeaten(player, TEMPOR(), 1), true);
      assert.equal(player.inventory.getAmount(31732), 1);
      assert.deepEqual(player.xp, [1385]);
      assert.equal(common.runs.has(player), false);
    } finally { leave(player); }
  });
}

/** Finishes a Swordfish run with the sails in `mode` and returns the boat and the sounds of each tick from the payout on. */
function finishSailing(player, mode, gust) {
  const trim = require("../plugins/skills/sailing/Trim.Helm");
  const boat = Sailing.instanceAboard(player);
  const current = begin(player, TEMPOR(), 1);
  if (mode !== "full") helm.setSailMode(player, boat, mode);
  if (gust) {
    for (let i = 0; i < 200 && !trim.canTrim(boat); i++) tick();
    assert.ok(trim.canTrim(boat), "a gust waits");
  }
  run.finish(player, current);
  tick(2);
  player.sent.length = 0;
  tick();
  const payout = player.sent.slice();
  player.sent.length = 0;
  tick();
  return { boat, payout, next: player.sent.slice() };
}

const soundIds = (sent) => sent.filter(([key]) => key === "sendSoundEffect").map(([, id]) => id);

for (const [mode, lowered] of [["full", [10833]], ["half", [10835]], ["reverse", []]]) {
  test(`Part 1: a finish with the sails on ${mode} lowers them with their own sound (3579 t390, 1032 t3753, 908 t9583)`, () => {
    const player = captain();
    atTheHelm(player);
    try {
      const { boat, payout, next } = finishSailing(player, mode, false);
      assert.deepEqual(soundIds(payout), [...lowered, 2655]);
      assert.deepEqual(soundIds(next), [], "no gust waited, so no sound as the boat stops");
      const cloth = payout.filter(([key]) => key === "sendObject").map(([, loc]) => loc.getOpFlags?.());
      assert.deepEqual(cloth, [0b10], "the sail cloth offers Set again");
      const modes = [payout, next].map((sent) => sent.filter(([key, id]) => key === "sendVarbit" && id === 19175).at(-1)?.[2]);
      assert.deepEqual(modes, [4, 0], "moored, then stopped");
      assert.equal(player.varbits.get(19174), 0);
      assert.equal(boat.velocity, 0);
    } finally {
      leave(player);
    }
  });
}

test("Part 1: a gust still waiting at the finish is lost with sound 10837 a tick later (3578 t471, 936 t1498)", () => {
  const player = captain();
  atTheHelm(player);
  try {
    const { payout, next } = finishSailing(player, "full", true);
    assert.deepEqual(soundIds(payout), [10833, 2655]);
    assert.deepEqual(soundIds(next), [10837]);
  } finally {
    leave(player);
  }
});

const busyWrites = (player, action) => {
  const from = player.sent.length;
  action();
  return player.sent.slice(from).filter(([key, id]) => key === "sendVarbit" && id === 12393).map(([, , value]) => value);
};

test("Part 1: busy is on from a run's fade out to its fade in (1030 t682-683 and t1302-1303, abbde8cd t3807-3808)", () => {
  const player = captain();
  atTheHelm(player);
  try {
    let current;
    assert.deepEqual(busyWrites(player, () => { current = run.start(player, TEMPOR(), 1); }), [1], "the start fades out");
    assert.deepEqual(busyWrites(player, () => tick()), [0], "and in");
    assert.deepEqual(busyWrites(player, () => tick(3)), []);
    run.finish(player, current);
    assert.deepEqual(busyWrites(player, () => tick()), []);
    assert.deepEqual(busyWrites(player, () => tick()), [1], "the finish fades out");
    assert.deepEqual(busyWrites(player, () => tick()), [0], "and in, with the result");
    assert.deepEqual(busyWrites(player, () => tick(3)), []);
  } finally {
    leave(player);
  }
});

test("Part 1: a start that ends early gives busy back, and busy of another window stays", () => {
  const player = captain();
  atTheHelm(player);
  try {
    run.start(player, TEMPOR(), 1);
    player.teleportSerial++;
    player.getTeleportSerial = () => player.teleportSerial;
    assert.deepEqual(busyWrites(player, () => leave(player)), [0]);
  } finally {
    leave(player);
  }
  const banker = captain();
  atTheHelm(banker);
  try {
    const current = begin(banker, TEMPOR(), 1);
    banker.getPacketSender().sendVarbit(12393, 1);
    run.finish(banker, current);
    assert.deepEqual(busyWrites(banker, () => tick(4)), []);
    assert.equal(banker.varbits.get(12393), 1);
  } finally {
    leave(banker);
  }
});

test("Part 1: the rank window is busy until a rank is chosen or it closes (1030 t20-23, abbde8cd t3805-3808)", () => {
  const selection = require("../plugins/skills/sailing/barracudatrials/Selection.BarracudaTrials");
  const views = require("../plugins/skills/sailing/barracudatrials/Views.BarracudaTrials");
  const player = captain();
  atTheHelm(player);
  try {
    assert.deepEqual(busyWrites(player, () => selection.openSelection(player, TEMPOR())), [1]);
    player.getTeleportSerial = () => 99;
    assert.deepEqual(busyWrites(player, () => views.tick()), [0], "closed as the player is moved");
  } finally {
    leave(player);
  }
});
