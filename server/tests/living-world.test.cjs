// The Living World on BotScripts (plugins/bots/bot-scripts/living): its roster, its background
// simulation, where its jobs are and how they are played live, and that it is built on the player
// SDK alone. Run after `yarn build`: node --test tests/living-world.test.cjs

const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const SERVER = path.join(__dirname, "..");
require("./helpers/sdk-core.cjs"); // the build's core API, bound for the SDK as PlayerSdk does

const LIVING = path.join(SERVER, "plugins", "bots", "bot-scripts", "living");
const PLUGIN = path.join(SERVER, "plugins", "bots", "bot-scripts", "LivingWorld.plugin.js");
/** Its files: the folder and the plugin file beside the other scripts. */
const livingFiles = () => [...fs.readdirSync(LIVING).filter((name) => name.endsWith(".js")).map((name) => path.join(LIVING, name)), PLUGIN];
const D = require("../plugins/bots/bot-scripts/living/Data.LivingWorld");
const Roster = require("../plugins/bots/bot-scripts/living/Roster.LivingWorld");

/** `size` new accounts, as the plans' generator makes them (no file: they are saved players). */
const makeRoster = (size) => {
  const taken = new Set();
  return { bots: Array.from({ length: size }, () => Roster.newProfile(taken)) };
};
const W = require("../plugins/bots/bot-scripts/living/World.LivingWorld");
const { place } = require("../plugins/bots/bot-scripts/living/Places.LivingWorld");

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
  for (const file of livingFiles()) {
    const name = path.basename(file);
    const source = fs.readFileSync(file, "utf8");
    for (const [, spec] of source.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)) {
      if (spec.startsWith("node:")) continue;
      const target = path.resolve(path.dirname(file), spec);
      const allowed = [LIVING, PLUGIN, path.join(SERVER, "plugins", "player-sdk")].some((root) => target === root || target.startsWith(root + path.sep));
      if (!allowed) offenders.push(`${name}: ${spec}`);
    }
    if (/\bapi\.core\.(World|Player|RegionManager|ItemDefinition)\b/.test(source)) offenders.push(`${name}: reaches into the game`);
  }
  assert.deepEqual(offenders, []);
});

test("a roster: unique names of at most 12 characters, levels within each build's caps", () => {
  const roster = makeRoster(300);
  const names = new Set(roster.bots.map((profile) => profile.name.toLowerCase()));
  assert.equal(names.size, 300);
  for (const profile of roster.bots) {
    assert.ok(profile.name.length <= 12, profile.name);
    for (const skill of D.SKILLS) assert.ok(D.levelOf(profile.xp, skill) <= Math.max(Roster.capOf(profile, skill), skill === "hitpoints" ? 10 : 1), `${profile.name} ${skill}`);
    if (Roster.peaceful(profile)) assert.equal(D.levelOf(profile.xp, "attack"), 1);
    assert.ok(profile.items[D.COINS()] > 0);
  }
});

test("an account is a player's own levels and bank plus one attribute: setup and profile round-trip", () => {
  const profile = Roster.newProfile(new Set(), "fighter");
  assert.equal(profile.persona, "fighter");
  const setup = Roster.accountSetup(profile);
  assert.deepEqual(setup.attributes["bots:traits"], { persona: "fighter" });
  const extras = setup.attributes[Roster.PROFILE_ATTRIBUTE];
  assert.equal(extras.xp, undefined, "levels are the player's, not the attribute's");
  assert.equal(extras.items, undefined);
  const back = Roster.profileOf(profile.name, extras, profile.xp, profile.items);
  assert.deepEqual(back, profile);
  // The plans' generator names and sets up a new account.
  const made = require("../plugins/bots/bot-scripts/living/Account.LivingWorld").living({ persona: "skiller" }, { taken: () => false });
  assert.ok(made.name.length <= 12);
  assert.equal(made.setup.attributes["bots:traits"].persona, "skiller");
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
  const roster = makeRoster(60);
  const all = worldOf(roster.bots);
  for (const profile of roster.bots) assert.ok(W.pickJob(profile, Date.now(), all).kind);
});

test("a step plays an hour for the whole population within its budget", () => {
  const roster = makeRoster(100);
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
  assert.equal(profile.doing.live.script, "boss", "a boss trip plays the boss script");
  assert.equal(profile.doing.live.params.boss, "Giant Mole");
  profile.doing = { kind: "minigame", key: "pest_control", label: "Playing Pest Control", left: 10, xp: 0 };
  place(profile);
  assert.deepEqual(profile.doing.at, [2657, 2639, 0], "a minigame with a lobby is played there");
  assert.equal(profile.doing.live.script, "pest_control", "by its own script");
  profile.doing = { kind: "minigame", key: "wintertodt", label: "Playing Wintertodt", left: 10, xp: 0 };
  place(profile);
  assert.equal(profile.doing.live.script, "roam", "one with no script waits at its lobby");
  profile.doing = { kind: "slayer", key: "task", label: "On a Slayer task", left: 10, xp: 0 };
  place(profile);
  assert.equal(profile.doing.live.script, "slayer");
  profile.doing = { kind: "quest", key: "cooks_assistant", label: "Questing", left: 10, xp: 0 };
  place(profile);
  assert.deepEqual(profile.doing.live, { script: "quest", params: { quest: "cooks_assistant" } });
  profile.doing = { kind: "quest", key: "dragon_slayer_i", label: "Questing", left: 10, xp: 0 };
  place(profile);
  assert.equal(profile.doing.live.script, "roam", "a quest with no script is waited on at its first place");
  profile.doing = { kind: "minigame", key: "some_unlisted_game", label: "Playing it", left: 10, xp: 0 };
  place(profile);
  assert.equal(profile.doing.live.script, "roam", "a minigame without a lobby waits at a bank");
  profile.doing = { kind: "idle", key: "bank", label: "Standing at a bank", left: 10, xp: 0 };
  place(profile);
  assert.equal(profile.doing.live.script, "roam");
});

test("every routine the Living World plays live is a BotScripts skilling routine", () => {
  const { listRoutines } = require("../plugins/bots/bot-scripts/skilling/Routine.BotScripts");
  const routines = new Set(listRoutines().map((routine) => routine.id));
  for (const [product, entry] of Object.entries(D.file("live-jobs.json").routines)) assert.ok(routines.has(entry.routine), product);
});

test("the Living World uses nothing of the core API: it is a bot script", () => {
  for (const file of livingFiles()) {
    const code = fs.readFileSync(file, "utf8").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(code, /\bapi\.core\b|\.core\./, `${file} reaches the core API`);
    assert.doesNotMatch(code, /registerCommand|bots:service/, `${file} has its own command or service`);
  }
});

/** Runs `fn` as the bot's own turn, whose server is `server`. */
function withTurn(server, fn) {
  return require("../plugins/player-sdk/Server.PlayerSdk").asTurn(server, fn);
}

test("living_world: a director script that plays saved accounts' jobs and has no file of its own", () => {
  const { defineBotScript } = require("../plugins/player-sdk/Script.PlayerSdk");
  const LivingWorld = require("../plugins/bots/bot-scripts/LivingWorld.plugin");
  const registered = [];
  const listeners = new Map();
  const persisted = [];
  LivingWorld.register({ onCustomEvent: (name, fn) => listeners.set(name, fn), persistAttribute: (key) => persisted.push(key) });
  assert.deepEqual(persisted, [Roster.PROFILE_ATTRIBUTE], "its state is one saved player attribute");
  listeners.get("sdk:collect-scripts")({ register: (script) => registered.push(defineBotScript(script)) });
  const [script] = registered;
  assert.equal(script.id, "living_world");
  assert.equal(script.style, "director");
  assert.deepEqual(Object.keys(script.params), ["persona", "focus"]);
  assert.deepEqual(script.traits, ["persona"]);
  assert.equal(script.accounts, undefined, "who logs in is the plan's (a persistent row, a generated setup)");
  assert.throws(() => defineBotScript({ ...script, accounts() {} }), /does not say who logs in/);

  Object.assign(LivingWorld._state, { world: null, chat: null });
  LivingWorld._state.live.clear();
  // A fake saved account: its levels and bank are the player's own, its Living World state an attribute.
  const profile = Roster.newProfile(new Set(), "skiller");
  const name = profile.name;
  const attributes = { [Roster.PROFILE_ATTRIBUTE]: Roster.extrasOf(profile) };
  const applied = [];
  const S = require("../plugins/player-sdk/Server.PlayerSdk").worldServer();
  const real = { playerNamed: S.playerNamed, name: S.name, inventory: S.inventory, bankItems: S.bankItems, experience: S.experience, attribute: S.attribute, setAttribute: S.setAttribute };
  let pack = [];
  let bank = [{ id: 995, amount: 100 }];
  Object.assign(S, {
    playerNamed: () => ({}), name: () => name, inventory: () => pack, bankItems: () => bank, experience: (_, skill) => profile.xp[skill] ?? 0,
    attribute: (_, key) => attributes[key] ?? null,
    setAttribute: (_, key, value) => { applied.push({ [key]: value }); attributes[key] = value; return true; },
  });
  try {
    // next() reads the turn's server; here the world's is stand-in for it.
    const pick = withTurn(S, () => script.next({ username: name, isBot: true, previous: null, nowMs: Date.now() }));
    const LIVE = ["skilling", "roam", "pvp_fighter", "train_combat", "make", "quest", "slayer", "boss", "pest_control", "castle_wars", "soul_wars", "last_man_standing",
      "agility", "thieving", "hunter", "farming", "gather", "mahogany_homes", "sailing"];
    assert.ok(LIVE.includes(pick.script), pick.script);
    assert.ok(pick.forMs >= 60_000 && pick.forMs <= 30 * 60_000);
    assert.ok(pick.label);
    assert.equal(LivingWorld._state.live.size, 1);
    assert.ok(applied.length >= 1, "its state is saved on the account after each pick (levels and bank are the plan's setup, applied at login)");
    assert.equal(attributes[Roster.PROFILE_ATTRIBUTE].persona, "skiller");
    const live = LivingWorld._state.live.get(name.toLowerCase()).profile;
    const left = live.doing.left;
    withTurn(S, () => script.next({ username: name, isBot: true, previous: { ...pick, playedMs: 60_000 }, nowMs: Date.now() }));
    assert.ok(live.doing !== null);
    assert.ok(live.doing.left <= left, "the minutes played live are the job's");
    assert.equal(withTurn(S, () => script.next({ username: "A Real Player", isBot: false, previous: null, nowMs: Date.now() })), null);
    assert.equal(LivingWorld._state.live.has("a real player"), false, "a real player's account is never the Living World's");
    // Leaving writes nothing back: levels and bank are the saved player's own.
    const before = applied.length;
    script.leave({ username: name });
    assert.equal(applied.length, before);
    assert.equal(LivingWorld._state.live.has(name.toLowerCase()), false);
  } finally {
    Object.assign(S, real);
  }
});

test("living_world: a turn saves only its own account (a script acts on its own player, never on another)", () => {
  const LivingWorld = require("../plugins/bots/bot-scripts/LivingWorld.plugin");
  const S = require("../plugins/player-sdk/Server.PlayerSdk").worldServer();
  const real = { playerNamed: S.playerNamed, setAttribute: S.setAttribute, self: S.self, name: S.name, client: S.client };
  const saved = [];
  Object.assign(LivingWorld._state, { world: null, chat: null, chatAt: 0 });
  LivingWorld._state.live.clear();
  for (const name of ["Alpha", "Bravo"]) {
    LivingWorld._state.live.set(name.toLowerCase(), { profile: { ...Roster.newProfile(new Set([name.toLowerCase()])), name }, since: 0, fresh: false, syncedAt: 0 });
  }
  Object.assign(S, { playerNamed: (name) => ({ name }), setAttribute: (handle) => { saved.push(handle.name); return true; }, self: () => null, name: (handle) => handle.name });
  try {
    withTurn(S, () => script().turn({ username: "Alpha", nowMs: Date.now() }));
    assert.deepEqual(saved, ["Alpha"], "Bravo is saved on Bravo's own turn, not Alpha's");
    withTurn(S, () => script().turn({ username: "Bravo", nowMs: Date.now() }));
    assert.deepEqual(saved, ["Alpha", "Bravo"]);
  } finally {
    Object.assign(S, real);
    LivingWorld._state.live.clear();
  }
  function script() { return LivingWorld.script; }
});

test("a director outside a host plays its picks in turn, each for its time", async () => {
  const { defineBotScript, runScript } = require("../plugins/player-sdk/Script.PlayerSdk");
  let ticks = 0;
  const child = defineBotScript({ id: "counter", name: "Counter", tick() { ticks++; } });
  const picks = [];
  const director = defineBotScript({
    id: "chooser", name: "Chooser",
    next({ previous, username }) {
      picks.push({ previous: previous?.script ?? null, username });
      return picks.length <= 2 ? { script: "counter", forMs: 25 } : null;
    },
  });
  const sdk = { checkpoint: async () => {}, waitForTicks: () => new Promise((resolve) => setTimeout(resolve, 5)) };
  await runScript(director, { sdk, log() {}, state: {}, lookup: (id) => (id === "counter" ? child : null), username: "Tester" });
  assert.deepEqual(picks.map((entry) => entry.previous), [null, "counter", "counter"]);
  assert.equal(picks[0].username, "Tester");
  assert.ok(ticks >= 2, "each pick ran until its time was up");
});

test("focus: a kind of job is certain when the account can do it, whatever the persona", () => {
  const { World, profile, flush } = (() => {
    const LW = require("../plugins/bots/bot-scripts/LivingWorld.plugin");
    return { World: require("../plugins/bots/bot-scripts/living/World.LivingWorld"), profile: null, flush: LW };
  })();
  const D = require("../plugins/bots/bot-scripts/living/Data.LivingWorld");
  const Roster = require("../plugins/bots/bot-scripts/living/Roster.LivingWorld");
  const taken = new Set();
  const account = Roster.newProfile(taken);
  account.persona = "casual";
  account.build = "main"; // a build that fights (a new profile may be a peaceful one)
  for (const skill of D.SKILLS) account.xp[skill] = 13_034_431; // maxed: every gate is open
  account.items[D.COINS()] = 50_000_000;
  account.quests = [];
  const w = World.createWorld({ roster: { bots: [account] }, place: () => {}, isLive: () => false });
  // Picks are random (a boss with no supplies falls back to work): the focus must dominate, and
  // a focus never picks another kind of trip.
  const share = (focus, kind) => {
    const picks = Array.from({ length: 60 }, () => World.pickJob(account, Date.now(), w, focus).kind);
    assert.ok(picks.every((picked) => picked === kind || picked === "work" || picked === "idle"), `${focus} picked ${[...new Set(picks)]}`);
    return picks.filter((picked) => picked === kind).length / picks.length;
  };
  for (const [focus, kind] of [["pking", "pk"], ["minigames", "minigame"], ["bossing", "boss"], ["slayer", "slayer"], ["banking", "idle"]]) {
    assert.ok(share(focus, kind) >= 0.6, `${focus} mostly plays ${kind}`);
  }
  assert.equal(share("skilling", "work") + 0, share("skilling", "work"));
  assert.ok(flush.script.params.focus.choices.includes("minigames"));
});

test("work: a fight plays train_combat, a bank skill the make script, every make method exists", () => {
  const profile = Roster.newProfile(new Set());
  const fight = W.methods().find((method) => method.fight);
  profile.doing = { kind: "work", key: fight.key, trains: "attack", label: fight.activity, left: 10, xp: 0 };
  place(profile);
  assert.equal(profile.doing.live.script, "train_combat");
  const { METHODS } = require("../plugins/bots/bot-scripts/make/Methods.BotScripts");
  const jobs = D.file("live-jobs.json");
  for (const [skill, list] of Object.entries(jobs.make)) for (const [level, id] of list) assert.ok(METHODS.get(id)?.skill === skill && METHODS.get(id).level === level, id);
  const smith = W.methods().find((method) => method.skill === "smithing");
  profile.doing = { kind: "work", key: smith.key, trains: "smithing", label: smith.activity, left: 10, xp: 0 };
  place(profile);
  assert.equal(profile.doing.live.script, "make");
  assert.ok(METHODS.has(profile.doing.live.params.method));
  const { QUESTS } = require("../plugins/bots/bot-scripts/quests/Quests.BotScripts");
  assert.deepEqual([...jobs.quests].sort(), Object.keys(QUESTS).sort());
});

test("work: agility, thieving, hunter, farming and stall methods play their own scripts; Mahogany Homes and Sailing play live", () => {
  const jobs = D.file("live-jobs.json");
  const scripts = new Set(["agility", "thieving", "hunter", "farming", "gather"]);
  const methods = new Set(W.methods().map((method) => method.key));
  for (const [key, entry] of Object.entries(jobs.scripts)) {
    if (key.startsWith("_")) continue;
    assert.ok(methods.has(key), `${key} is a world method`);
    assert.ok(scripts.has(entry.script), `${key} plays ${entry.script}`);
    assert.ok(entry.at || entry.npc, `${key} has a place`);
  }
  const profile = Roster.newProfile(new Set());
  profile.doing = { kind: "work", key: "draynor-laps", label: "laps", left: 10, xp: 0 };
  place(profile);
  assert.deepEqual(profile.doing.live, { script: "agility", params: { course: "draynor" } });
  assert.deepEqual(profile.doing.at, [3103, 3279, 0]);
  for (const [key, script] of [["mahogany_homes", "mahogany_homes"], ["sailing", "sailing"]]) {
    profile.doing = { kind: "minigame", key, label: key, left: 10, xp: 0 };
    place(profile);
    assert.equal(profile.doing.live.script, script);
  }
});
