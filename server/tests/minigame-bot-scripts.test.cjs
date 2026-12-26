// Run after `yarn build`: node --test tests/minigame-bot-scripts.test.cjs
// The five minigame bot scripts (plugins/bots/bot-scripts/minigames), their plans' triggers, the
// Castle Wars route data, and the rule that the minigames themselves know nothing about bots.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();

const SERVER = path.join(__dirname, "..");
const DIR = "../plugins/bots/bot-scripts/minigames/";
const LMS = require(DIR + "LastManStanding.BotScripts");
const BH = require(DIR + "BountyHunter.BotScripts");
const SW = require(DIR + "SoulWars.BotScripts");
const PC = require(DIR + "PestControl.BotScripts");
const PC_LANDERS = require("../plugins/player-sdk/data/server.json").bossFights["Pest Control"].landers;
const CW = require(DIR + "CastleWars.BotScripts");
const { ROUTES, stepFloor, stepTiles } = require(DIR + "data/CastleWarsRoutes.BotScripts");

const inside = (tile, [x0, y0, x1, y1], z) =>
  tile.x >= x0 && tile.x <= x1 && tile.y >= y0 && tile.y <= y1 && (z == null || (tile.z ?? 0) === z);

require("../plugins/bots/Startup.Bots").configureDeployment(); // the shipped plans and triggers
require("../plugins/bots/Control.Bots"); // the host sdk.plan asks
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
const Triggers = require("../plugins/player-sdk/plan/Triggers.PlayerSdk");

const centre = ([x0, y0, x1, y1], z = 0) => ({ x: (x0 + x1) >> 1, y: (y0 + y1) >> 1, z });

/**
 * The trigger of a default plan over a fixed world: players ({ name, x, y, z, bot }), the bots the
 * trigger logged in so far (entries), what it deployed, removed and asked.
 */
function world({ planId, players = [], ask = false, variables = null, answer = null }) {
  const plan = Plans.DEFAULTS.find((entry) => entry.id === planId);
  const values = Plans.resolveVariables(plan, variables ?? {});
  const rows = plan.rows.map((row) => Plans.substitute(row, values));
  // The run of the plan the trigger decides for (Plans.triggered): castle-wars_1, with the bots it logged in.
  const run = { name: `${planId}_1`, plan: planId, trigger: { id: plan.trigger.id, ask }, rows, record: { bots: [], rowOf: new Map() } };
  const w = { players, entries: [], deployed: [], removed: [], asked: [], pending: new Map(), busy: new Set() };
  const byName = (name) => w.players.find((player) => player.name === name) ?? null;
  const S = {
    realPlayers: () => w.players.filter((player) => !player.bot),
    allPlayers: () => w.players,
    location: (player) => ({ x: player.x, y: player.y, z: player.z ?? 0 }),
    name: (player) => player.name,
    isBot: (player) => !!player.bot,
    playerNamed: (name) => byName(name),
    online: (player) => !!player,
    instance: () => null,
    config: () => undefined,
    log: () => {},
  };
  w.deps = {
    S,
    running: () => [run],
    entries: () => w.entries,
    deployBots: (args) => {
      const name = `${args.prefix}${w.deployed.length + 1}`;
      w.deployed.push(args);
      w.entries.push({ username: name, source: args.source, player: { getAttribute: () => args.params } });
      return { spawned: [name] };
    },
    removeBot: (name) => {
      w.removed.push(name);
      w.entries = w.entries.filter((entry) => entry.username !== name);
    },
    ask: (name, question, answers) => {
      if (w.busy.has(name)) return false;
      w.asked.push({ name, question });
      w.pending.set(name, answers);
      if (answer) answers.find((option) => option.label === answer)?.then();
      return true;
    },
    activityOf: (script) => `activity:${script}`,
  };
  w.tick = () => Triggers.tick(w.deps);
  w.answer = (name, label) => w.pending.get(name).find((option) => option.label === label).then();
  return w;
}

const WAITING_SPOTS = {
  "castle-wars": centre(CW.TEAMS.saradomin.waiting),
  "soul-wars": centre(SW.WAITING),
  "pest-control": centre(PC_LANDERS.novice.deck),
  "last-man-standing": centre(LMS.MODES.casual.waiting, LMS.MODES.casual.plane),
  "bounty-hunter": centre(BH.ARENA),
};

test("every minigame plan's trigger logs a bot in while a real player waits, and its idle bots out when none does", () => {
  for (const [planId, spot] of Object.entries(WAITING_SPOTS)) {
    Triggers.reset();
    const w = world({ planId, players: [{ name: "Real", ...spot, bot: false }] });
    w.tick();
    // Castle Wars logs up to 5 bots in a tick for each team (a row for each team); the others one a tick.
    const expected = planId === "castle-wars" ? 10 : 1;
    assert.equal(w.deployed.length, expected, `${planId}: its bots a tick while a real player waits`);
    assert.equal(w.deployed[0].source, `trigger:${planId}_1`);
    assert.match(w.deployed[0].activity, /^activity:/, `${planId}: the world's bot settings know the deploy by its script`);
    assert.equal(w.removed.length, 0);
    w.players.length = 0;
    w.tick();
    assert.deepEqual(w.removed, w.deployed.map((args, index) => `${args.prefix}${index + 1}`), `${planId}: its bots leave with no real player`);
  }
});

test("a trigger fills from the plan's rows: script, params, place, team and role", () => {
  Triggers.reset();
  const one = { doormen: 1, guards: 1, runners: 1, attackers: 1 };
  const w = world({ planId: "castle-wars", players: [{ name: "Real", ...WAITING_SPOTS["castle-wars"], bot: false }], variables: one });
  for (let i = 0; i < 6; i++) w.tick();
  const deployed = (team) => w.deployed.filter((args) => args.params.team === team).map((args) => args.params.role);
  // Each team fills to its rows' counts together (the real player is one of Saradomin's 4), least filled row first.
  assert.deepEqual(deployed("saradomin"), ["doorman", "guard", "flag"]);
  assert.deepEqual(deployed("zamorak"), ["doorman", "guard", "flag", "attacker"]);
  for (const args of w.deployed) {
    assert.equal(args.script, "castle_wars");
    assert.deepEqual(args.location, { x: 2440, y: 3089, z: 0 });
  }
  // The rows share a team out by their counts; a row of 0 is left out.
  Triggers.reset();
  const big = world({ planId: "castle-wars", players: [{ name: "Real", ...WAITING_SPOTS["castle-wars"], bot: false }], variables: { doormen: 0, guards: 2, runners: 2, attackers: 6 } });
  for (let i = 0; i < 6; i++) big.tick();
  const roles = big.deployed.filter((args) => args.params.team === "zamorak").map((args) => args.params.role);
  assert.equal(roles.length, 10);
  assert.deepEqual(["doorman", "guard", "flag", "attacker"].map((role) => roles.filter((entry) => entry === role).length), [0, 2, 2, 6]);
  Triggers.reset();
  const pc = world({ planId: "pest-control", players: [{ name: "Real", ...centre(PC_LANDERS.veteran.deck), bot: false }] });
  pc.tick();
  assert.equal(pc.deployed[0].params.lander, "veteran", "the lander a real player waits on is the one filled");
  Triggers.reset();
  const none = world({ planId: "pest-control", players: [{ name: "Real", ...centre(PC_LANDERS.veteran.deck), bot: false }], variables: { veteran: 0 } });
  none.tick();
  assert.equal(none.deployed.length, 0, "a row of 0 leaves its lander alone");
});

test("two runs of one plan fill side by side, each logging in and noting its own bots", () => {
  Triggers.reset();
  const w = world({ planId: "soul-wars", players: [{ name: "Real", ...WAITING_SPOTS["soul-wars"], bot: false }] });
  const [first] = w.deps.running();
  const second = { ...first, name: "soul-wars_2", record: { bots: [], rowOf: new Map() } };
  w.deps.running = () => [first, second];
  w.tick();
  assert.deepEqual(w.deployed.map((args) => args.source), ["trigger:soul-wars_1", "trigger:soul-wars_2"], "each run's bots carry the run's own name");
  assert.equal(first.record.bots.length, 1);
  assert.equal(second.record.bots.length, 1);
  assert.notDeepEqual(first.record.bots, second.record.bots);
  // Stopping one run (its source) logs out only its own bots.
  assert.deepEqual(Triggers.stop("soul-wars_1", { entries: w.deps.entries, removeBot: w.deps.removeBot }), first.record.bots);
  assert.equal(w.entries.length, 1);
});

test("a plan that asks first logs no bot in until a waiting player says yes, and asks once a wait", () => {
  Triggers.reset();
  const real = { name: "Real", ...WAITING_SPOTS["castle-wars"], bot: false };
  const w = world({ planId: "castle-wars", players: [real], ask: true });
  w.tick();
  w.tick();
  assert.equal(w.asked.length, 1, "asked once, not every tick");
  assert.match(w.asked[0].question, /Castle Wars/);
  assert.equal(w.deployed.length, 0, "nothing logs in before the answer");
  w.answer("Real", Triggers.YES);
  w.tick();
  assert.equal(w.deployed.length, 10, "yes: bots log in (up to 5 a tick for each team)");

  Triggers.reset();
  const no = world({ planId: "castle-wars", players: [{ ...real }], ask: true, answer: Triggers.NO });
  for (let i = 0; i < 3; i++) no.tick();
  assert.equal(no.deployed.length, 0, "no: players only");
  assert.equal(no.asked.length, 1);
  no.players.length = 0;
  no.tick();
  no.players.push({ ...real });
  no.tick();
  assert.equal(no.asked.length, 2, "a new wait asks again");

  Triggers.reset();
  const busy = world({ planId: "castle-wars", players: [{ ...real }], ask: true });
  busy.busy.add("Real");
  busy.tick();
  assert.equal(busy.asked.length, 0, "a player with something open is not interrupted");
  busy.busy.clear();
  busy.tick();
  assert.equal(busy.asked.length, 1, "asked once their screen is free");
});

test("a bot does not count as a real player for any trigger, and is never asked", () => {
  for (const [planId, spot] of Object.entries(WAITING_SPOTS)) {
    Triggers.reset();
    const w = world({ planId, players: [{ name: "Bot", ...spot, bot: true }], ask: true });
    w.tick();
    assert.equal(w.deployed.length + w.asked.length, 0, planId);
  }
});

test("no minigame script carries trigger logic: when bots come is a plan's business", () => {
  for (const script of [LMS.lastManStanding, BH.bountyHunter, SW.soulWars, PC.pestControl, CW.castleWars]) {
    assert.equal(script.fill, undefined, `${script.id} has no fill rule`);
    assert.equal(script.trigger, undefined, `${script.id} has no trigger`);
  }
  for (const plan of Plans.DEFAULTS.filter((entry) => entry.trigger)) {
    assert.ok(Triggers.triggerById(plan.trigger.id), `${plan.id}: trigger ${plan.trigger.id} exists`);
  }
});

// The minigame kits are the plan's draw (sdk.plan rollKit with `game`, plan/pvp/Minigames.PlanPvp.js), not the script's.
test("the top Bounty Hunter band leaves room for coffer coins, draws eligible builds and honours an explicit index", async t => {
  require("./helpers/sdk-core.cjs");
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(SERVER);
  const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
  const { rows } = require("../plugins/bots/plans/bounty-hunter.json");
  const row = rows.find(row => row.params.band === "121-126");
  const roll = t.mock.method(Math, "random", () => 0);
  function build(style, random, index = row.params.index) {
    roll.mock.mockImplementation(() => random);
    const { setup, params } = Plan.rollKit({ game: "bounty_hunter", band: row.params.band, profile: "tier", style, index });
    assert.ok((setup.inventory ?? []).length < 28, "the plan adds coffer coins after the PvP kit");
    return { kit: params.fighter.kit, gear: setup.equipment };
  }
  assert.notEqual(build("hybrid", 0).kit, build("hybrid", 0.99).kit);
  assert.equal(build("hybrid", 0, 0).kit, build("hybrid", 0.99, 0).kit);
  for (const style of ["melee", "range"]) {
    assert.notDeepEqual(build(style, 0.4).gear, build(style, 0.99).gear);
  }
});

test("Bounty Hunter follows distant targets and only picks a free rogue in range", () => {
  const here = { x: 3422, y: 4119, z: 0 };
  const hint = { kind: "tile", x: 3372, y: 4098, z: 0 };
  const next = { x: 3411, y: 4118, z: 0 };
  let assigned = "Away";
  const flat = {
    self: () => "Me", location: () => here, healthRatio: () => 1, dying: () => false,
    equipment: () => [{ id: 1 }], target: () => null, attacker: () => null, moving: () => false,
    getWidgetText: () => assigned, getHintArrow: () => hint, playerNamed: name => name === "Away" ? null : name,
    findPath: (x, y) => {
      assert.deepEqual([x, y], [hint.x, hint.y]);
      return { waypoints: [next] };
    },
    getPlayer: () => ({ combatLevel: 114 }),
    getNearbyPlayers: () => [
      { ...here, name: "Too low", combatLevel: 108 },
      { ...here, name: "Busy", combatLevel: 115 },
      { ...here, name: "Free", combatLevel: 119 },
    ],
    canAttack: (_, other) => other !== "Busy",
    getInventory: () => Array.from({ length: 8 }, () => ({ id: 385 })),
    isPlayer: () => true, online: () => true,
  };
  const sdk = require("./helpers/grouped.cjs")(flat);
  sdk.data = { isFood: () => true };
  const ctx = { sdk, params: {}, minigame: { memo: {} } };
  assert.deepEqual(BH._test.play(ctx, 0), { do: "walk", x: next.x, y: next.y, run: true });
  assigned = "";
  assert.equal(BH._test.play(ctx, 3000).target, "Free");
  assigned = "Too low";
  assert.equal(BH._test.play(ctx, 6000).target, "Too low", "assigned fights ignore the rogue range");
  flat.location = () => centre(BH.FORT);
  flat.equipment = () => [];
  assert.equal(BH._test.play(ctx, 9000), "stop", "a respawn ends the round before trying to re-gear");
});

test("Bounty Hunter lets a retreat reach the exit click and finish the round", () => {
  let here = { x: 3423, y: 4052, z: 0 };
  const flat = {
    self: () => 1, location: () => here, healthRatio: () => 1, dying: () => false,
    equipment: () => [{ id: 1 }], getNearbyLocs: () => [{ id: 47344, name: "Arena", options: ["Exit"], x: 3423, y: 4053 }],
  };
  const ctx = { sdk: require("./helpers/grouped.cjs")(flat), minigame: { memo: { entered: true, retreat: here } } };
  assert.equal(BH._test.play(ctx, 0)[1].option, "Exit");
  here = centre(BH.FORT);
  assert.equal(BH._test.play(ctx, 3000), "stop");
});

test("Castle Wars kits leave food, headgear and capes out", async () => {
  require("./helpers/sdk-core.cjs");
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(SERVER);
  const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
  const data = require("../plugins/player-sdk/plan/pvp/World.PlanPvp").data();
  const { setup } = Plan.rollKit({ game: "castle_wars", tier: "novice" });
  assert.ok(setup.equipment.length > 0);
  assert.ok(setup.equipment.every(([id]) => ![data.slots.head, data.slots.cape].includes(data.item(id).equipSlot)));
  assert.ok(setup.inventory.every(([id]) => !data.isFood(id)));
});

test("Castle Wars roles leave spawn using only the player's visible surroundings", () => {
  for (const [team, { cloak, spawn }] of Object.entries(CW.TEAMS)) {
    const flat = {
      self: () => 1, location: () => centre(spawn, 1), healthRatio: () => 1, dying: () => false,
      data: { slots: { cape: 1, weapon: 3 } }, equipment: () => [null, { id: cloak }],
      target: () => null, attacker: () => null, nearbyPlayers: () => [1, 2],
      isPlayer: () => true, online: () => true, canAttack: () => false,
    };
    const sdk = { ...require('./helpers/grouped.cjs')(flat), data: { server: flat.data } };
    for (const role of ["guard", "flag", "attacker", "doorman"]) {
      const order = CW._test.play({ sdk, params: { role }, minigame: { memo: {} } }, 1000);
      const [x, y] = (role === "guard" ? ROUTES[team].guardUp : ROUTES[team].flagOut)[0].stand;
      assert.deepEqual([order.do, order.x, order.y], ["walk", x, y], team + " " + role);
    }
  }
});

test("Castle Wars routes lead to the right flag stands", () => {
  const end = (route) => [...stepTiles(route.at(-1)).at(-1).slice(0, 2), stepFloor(route.at(-1))];
  const at = (tile, stand) => tile[0] === stand.x && tile[1] === stand.y && tile[2] === stand.z;
  for (const [team, enemy] of [["saradomin", "zamorak"], ["zamorak", "saradomin"]]) {
    const routes = ROUTES[team];
    assert.ok(at(end(routes.flagOut), CW.TEAMS[enemy].stand), `${team} flagOut ends at the enemy stand`);
    for (const attacker of routes.attackers) assert.ok(at(end(attacker.raid), CW.TEAMS[enemy].stand), `${team} raid ends at the enemy stand`);
    assert.ok(at(end(routes.flagHome), CW.TEAMS[team].stand), `${team} flagHome ends at its own stand`);
    assert.ok(at(end(routes.carryHome), CW.TEAMS[team].stand), `${team} carryHome ends at its own stand`);
    assert.ok(at(end(routes.guardUp), CW.TEAMS[team].stand), `${team} guardUp ends at its own stand`);
  }
});

test("the minigames that bot scripts play know nothing about bots", () => {
  const roots = ["lms", "bountyhunter", "soulwars", "pestcontrol", "castlewars"].map((dir) => path.join(SERVER, "plugins", "minigames", dir));
  const plugins = ["LastManStanding", "BountyHunter", "SoulWars", "PestControl", "CastleWars"].map((name) => path.join(SERVER, "plugins", "minigames", `${name}.plugin.js`));
  const files = [...plugins, ...roots.flatMap((dir) => fs.readdirSync(dir).filter((name) => name.endsWith(".js")).map((name) => path.join(dir, name)))];
  const offenders = [];
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    if (/^Bots\./.test(path.basename(file))) offenders.push(`${path.relative(SERVER, file)}: a bot brain`);
    for (const pattern of [/isPlayerBot/, /bot-turn/, /bots:control/, /BotScripts/, /seedBots/, /BOT_KEY/]) {
      if (pattern.test(source)) offenders.push(`${path.relative(SERVER, file)}: ${pattern}`);
    }
  }
  assert.deepEqual(offenders, []);
});

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(dir, entry.name);
  return entry.isDirectory() ? walk(full) : entry.name.endsWith(".js") ? [full] : [];
});

test("no minigame checks whether a player is a bot", () => {
  const offenders = walk(path.join(SERVER, "plugins", "minigames"))
    .filter((file) => /isPlayerBot|bot-fight-counts/.test(fs.readFileSync(file, "utf8")))
    .map((file) => path.relative(SERVER, file));
  assert.deepEqual(offenders, []);
});

test("a plugin that asks whether a player can answer leaves bots to the bots plugin", () => {
  const asking = walk(path.join(SERVER, "plugins"))
    .map((file) => [path.relative(SERVER, file), fs.readFileSync(file, "utf8")])
    .filter(([, source]) => /emit(?:CustomEvent)?\(["']player:can-answer["']/.test(source));
  assert.ok(asking.length > 0);
  assert.deepEqual(asking.filter(([, source]) => /isPlayerBot/.test(source)).map(([file]) => file), []);
});

test("plugins freed of bot checks stay free of them", () => {
  const files = ["plugins/interface/RunAutoEnable.plugin.js"];
  const offenders = files.filter((file) => /isPlayerBot/.test(fs.readFileSync(path.join(SERVER, file), "utf8")));
  assert.deepEqual(offenders, []);
});

test("the host's prompt asks with the game's chatbox options, and never over something open", () => {
  const Host = require("../plugins/bots/Host.Bots");
  const Prompt = require("../plugins/player-sdk/plan/Prompt.PlayerSdk");
  const saved = Host.host.api;
  const shown = [];
  let blocking = false;
  const player = { hasBlockingInterface: () => blocking, busy: () => false };
  Host.host.api = {
    core: { World: { getPlayerByName: (name) => (name === "Real" ? player : null) }, MultiChatboxPrompt: { getPending: () => null } },
    sendMultiChatboxPrompt: (target, title, ...pairs) => (shown.push({ target, title, pairs }), true),
  };
  try {
    let answer = null;
    assert.equal(Prompt.ask("Real", "Bots?", [{ label: Triggers.YES, then: () => (answer = "yes") }, { label: Triggers.NO, then: () => (answer = "no") }]), true);
    assert.equal(shown[0].title, "Bots?");
    assert.deepEqual(shown[0].pairs.filter((value) => typeof value === "string"), [Triggers.YES, Triggers.NO]);
    shown[0].pairs[1]();
    assert.equal(answer, "yes");
    blocking = true;
    assert.equal(Prompt.ask("Real", "Bots?", [{ label: "A", then() {} }, { label: "B", then() {} }]), false, "a dialogue or interface open: asked later");
    assert.equal(Prompt.ask("Gone", "Bots?", [{ label: "A", then() {} }, { label: "B", then() {} }]), false);
    assert.equal(shown.length, 1);
  } finally {
    Host.host.api = saved;
  }
});

test("every trigger's question fits one line of the chatbox", () => {
  for (const trigger of [{ id: "default", question: Triggers.QUESTION }, ...Triggers.list()]) {
    assert.ok(trigger.question.length <= 40, `${trigger.id}: "${trigger.question}" is ${trigger.question.length} characters (40 at most)`);
  }
});
