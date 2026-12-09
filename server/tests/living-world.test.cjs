// The Living World on ScriptBots (plugins/scriptbots/living): its roster, its background
// simulation, where its jobs are and how they are played live, and that it is built on the player
// SDK alone. Run after `yarn build`: node --test tests/living-world.test.cjs

const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const SERVER = path.join(__dirname, "..");
require("./helpers/sdk-core.cjs"); // the build's core API, bound for the SDK as PlayerSdk does

const LIVING = path.join(SERVER, "plugins", "scriptbots", "living");
const D = require("../plugins/scriptbots/living/Data.LivingWorld");
const Roster = require("../plugins/scriptbots/living/Roster.LivingWorld");
const W = require("../plugins/scriptbots/living/World.LivingWorld");
const { place } = require("../plugins/scriptbots/living/Places.LivingWorld");

before(async () => {
  const log = console.log;
  console.log = () => {};
  try {
    await require("../dist/game/cache/CachePipeline").CachePipeline.initialize();
  } finally {
    console.log = log;
  }
});

function withRandom(values, fn) {
  const random = Math.random;
  let index = 0;
  Math.random = () => values[index++ % values.length];
  try {
    return fn();
  } finally {
    Math.random = random;
  }
}

const worldOf = (bots) => W.createWorld({ roster: { bots }, place });

test("the Living World requires only itself, the player SDK and Node built-ins", () => {
  const offenders = [];
  for (const name of fs.readdirSync(LIVING).filter((file) => file.endsWith(".js"))) {
    const source = fs.readFileSync(path.join(LIVING, name), "utf8");
    for (const [, spec] of source.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)) {
      if (spec.startsWith("node:")) continue;
      const target = path.resolve(LIVING, spec);
      const allowed = [LIVING, path.join(SERVER, "plugins", "sdk")].some((root) => target === root || target.startsWith(root + path.sep));
      if (!allowed) offenders.push(`${name}: ${spec}`);
    }
    if (/\bapi\.core\.(World|Player|RegionManager|ItemDefinition)\b/.test(source)) offenders.push(`${name}: reaches into the game`);
  }
  assert.deepEqual(offenders, []);
});

test("a roster: unique names of at most 12 characters, levels within each build's caps", () => {
  const roster = Roster.createRoster(300);
  const names = new Set(roster.bots.map((profile) => profile.name.toLowerCase()));
  assert.equal(names.size, 300);
  for (const profile of roster.bots) {
    assert.ok(profile.name.length <= 12, profile.name);
    for (const skill of D.SKILLS) assert.ok(D.levelOf(profile.xp, skill) <= Math.max(Roster.capOf(profile, skill), skill === "hitpoints" ? 10 : 1), `${profile.name} ${skill}`);
    if (Roster.peaceful(profile)) assert.equal(D.levelOf(profile.xp, "attack"), 1);
    assert.ok(profile.items[D.COINS()] > 0);
  }
  const grown = Roster.grow(roster, 310);
  assert.equal(grown.bots.length, 310);
});

test("a roster is saved whole and read back", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "living-")), "saves", "living-world.json");
  const roster = Roster.createRoster(20);
  Roster.save(file, roster);
  assert.deepEqual(Roster.load(file, 20), roster);
  assert.equal(Roster.load(file, 25).bots.length, 25, "a bigger population grows the roster");
});

test("the background methods resolve to this server's items", () => {
  const methods = W.methods();
  assert.ok(methods.length > 300, `only ${methods.length} methods resolved`);
  const willows = methods.find((method) => method.outputKey === "WILLOW_LOGS");
  assert.equal(willows.skill, "woodcutting");
  assert.ok(willows.tools.length > 0);
});

test("work: XP and products by the minute, inputs used up, the time played", () => {
  const profile = Roster.newProfile(new Set());
  profile.persona = "skiller";
  profile.build = "skiller";
  profile.xp.woodcutting = D.xpFor(35);
  const willows = W.methods().find((method) => method.outputKey === "WILLOW_LOGS");
  profile.doing = { kind: "work", key: willows.key, trains: "woodcutting", label: willows.activity, left: 20, xp: 0 };
  const world = worldOf([profile]);
  const before = profile.xp.woodcutting;
  W.play(profile, 10, Date.now(), world);
  assert.ok(profile.xp.woodcutting > before, "it gained woodcutting XP");
  assert.ok((profile.items[willows.output] ?? 0) > 0, "it kept the logs");
  assert.ok(profile.doing.left < 11 && profile.doing.left > 9);
});

test("a capped skill stays under its cap; a profile short of inputs cannot work the method", () => {
  const profile = Roster.newProfile(new Set());
  profile.build = "range-pure";
  profile.xp.defence = D.xpFor(1);
  W.addXp(profile, "defence", 10_000_000);
  assert.equal(D.levelOf(profile.xp, "defence"), Roster.capOf(profile, "defence"));
  profile.mode = "ironman";
  profile.items = {};
  const needsInputs = W.methods().filter((method) => method.inputs.length);
  const choices = W.workChoices(profile, worldOf([profile])).flatMap((choice) => choice.methods);
  assert.ok(!choices.some((method) => needsInputs.includes(method)), "an ironman with an empty bank works nothing that uses inputs");
});

test("job choice: a PKer goes PKing, a quester quests, everyone has a job", () => {
  const pker = Roster.newProfile(new Set());
  Object.assign(pker, { persona: "pker", build: "main" });
  for (const skill of D.COMBAT_SKILLS) pker.xp[skill] = D.xpFor(70);
  const world = worldOf([pker]);
  assert.equal(withRandom([0.01], () => W.pickJob(pker, Date.now(), world)).kind, "pk");
  const quester = Roster.newProfile(new Set());
  Object.assign(quester, { persona: "quester", build: "main", quests: [] });
  const job = withRandom([0.01], () => W.pickJob(quester, Date.now(), worldOf([quester])));
  assert.equal(job.kind, "quest");
  assert.equal(job.key, "learning_the_ropes");
  const roster = Roster.createRoster(60);
  const all = worldOf(roster.bots);
  for (const profile of roster.bots) assert.ok(W.pickJob(profile, Date.now(), all).kind);
});

test("a step plays an hour for the whole population within its budget", () => {
  const roster = Roster.createRoster(100);
  const world = W.createWorld({ roster, place });
  const totals = roster.bots.map((profile) => D.totalOf(profile.xp));
  let now = Date.now();
  world.settings.budgetMs = 50;
  for (let tick = 0; tick < 3000; tick++) world.step((now += 1200));
  assert.ok(world.stats.played > 500);
  roster.bots.forEach((profile, index) => assert.ok(D.totalOf(profile.xp) >= totals[index]));
  assert.ok(roster.bots.every((profile) => profile.doing), "everyone is doing something");
  assert.ok(roster.bots.some((profile) => profile.doing.live), "some jobs can be played live");
});

test("places: a skilling routine's job plays the skilling script there, a PK trip pvp_fighter at the ditch", () => {
  const profile = Roster.newProfile(new Set());
  const willows = W.methods().find((method) => method.outputKey === "WILLOW_LOGS");
  profile.doing = { kind: "work", key: willows.key, trains: "woodcutting", label: willows.activity, left: 10, xp: 0 };
  place(profile);
  assert.equal(profile.doing.live.script, "skilling");
  assert.equal(profile.doing.live.params.routine, "willow_trees");
  assert.deepEqual(profile.doing.at, [3087, 3235, 0]);
  profile.doing = { kind: "pk", key: "edgeville", label: "PKing", left: 10, xp: 0 };
  place(profile);
  assert.equal(profile.doing.live.script, "pvp_fighter");
  profile.doing = { kind: "boss", key: "giant_mole", label: "Killing Giant Mole", left: 10, xp: 0 };
  place(profile);
  assert.equal(profile.doing.live, null, "a boss trip is played on paper only");
  profile.doing = { kind: "idle", key: "bank", label: "Standing at a bank", left: 10, xp: 0 };
  place(profile);
  assert.equal(profile.doing.live.script, "roam");
});

test("every routine the Living World plays live is a ScriptBots skilling routine", () => {
  const { listRoutines } = require("../plugins/scriptbots/scripts/skilling/Routine.ScriptBots");
  const routines = new Set(listRoutines().map((routine) => routine.id));
  for (const [product, entry] of Object.entries(D.file("live-jobs.json").routines)) assert.ok(routines.has(entry.routine), product);
});

test("the Living World uses nothing of the core API: it is a ScriptBots service", () => {
  for (const file of fs.readdirSync(LIVING).filter((name) => name.endsWith(".js"))) {
    const code = fs.readFileSync(path.join(LIVING, file), "utf8").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(code, /\bapi\.core\b|\.core\./, `${file} reaches the core API`);
  }
});

test("as a service: registered with ScriptBots, turned on, ticked, asked and turned off through script-bots:control", () => {
  const Services = require("../plugins/scriptbots/Services.ScriptBots");
  const Control = require("../plugins/scriptbots/Control.ScriptBots");
  const LivingWorld = require("../plugins/scriptbots/living/LivingWorld.plugin");
  const listeners = new Map();
  const commands = new Map();
  const deploys = [];
  const api = {
    core: { PlayerRights: { ADMINISTRATOR: "admin" } },
    onCustomEvent: (name, fn) => listeners.set(name, [...(listeners.get(name) ?? []), fn]),
    emitCustomEvent: (name, event) => {
      if (name === "script-bots:control" && event.action === "deploy") {
        deploys.push(event);
        event.result = { ok: true, spawned: event.names };
        return;
      }
      for (const fn of listeners.get(name) ?? []) fn(event);
    },
    registerCommand: (name, fn, rights) => commands.set(name, { fn, rights }),
    onServerStartup() {}, onServerShutdown() {}, onPlayerLogout() {},
    getPluginConfig: (key, fallback) => fallback,
    log() {},
  };
  Services._services.clear();
  Control.registerControl(api);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "living-")), "living-world.json");
  LivingWorld._state.file = file;
  LivingWorld.register({ ...api, onCustomEvent: api.onCustomEvent });
  const control = (action, args = {}) => {
    const event = { action, ...args };
    api.emitCustomEvent("script-bots:control", event);
    if (event.error) throw new Error(event.error);
    return event.result;
  };
  assert.equal(commands.get("lw")?.rights, "admin", "ScriptBots registers ::lw for admins");
  assert.deepEqual(control("services").map((service) => [service.id, service.running]), [["living", false]]);
  const started = control("service", { id: "living", op: "start", params: { population: 20 } });
  assert.equal(started.running, true);
  assert.equal(started.values.population, 20, "it starts with the parameters given, like a bot script");
  assert.deepEqual(started.params.map((param) => param.key), ["population", "near", "maxLive", "radius", "membersLevel"]);
  assert.throws(() => control("service", { id: "living", op: "params", params: { maxLive: 9999 } }), /at most 500/);
  assert.equal(control("service", { id: "living", op: "params", words: ["maxLive", "7"] }).values.maxLive, 7);
  assert.equal(LivingWorld._state.near.options.maxLive, 7, "a running world takes new parameters at once");
  assert.equal(LivingWorld.config, undefined, "Living World has no world config");
  Services.tick(Date.now());
  assert.ok(LivingWorld._state.ticks >= 1, "ScriptBots' tick reaches the service");
  const status = control("service", { id: "living", op: "status" });
  assert.match(status.summary, /20 accounts/);
  const name = LivingWorld._state.roster.bots[0].name;
  const who = control("service", { id: "living", op: "command", words: ["who", name.replace(/ /g, "_")] });
  assert.match(who.lines[0], new RegExp(name));
  const said = [];
  commands.get("lw").fn({ player: { sendMessage: (text) => said.push(text) }, parts: ["lw", "off"] });
  assert.match(said[0], /Living World off/);
  assert.equal(LivingWorld._state.running, false);
  assert.ok(fs.existsSync(file), "turning it off saves the roster");
});
