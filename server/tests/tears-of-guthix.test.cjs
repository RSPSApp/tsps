// Run after `yarn build`: node --test tests/tears-of-guthix.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./helpers/clean-hook-log.cjs");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");

const Streams = require("../plugins/minigames/tearsofguthix/Streams.TearsOfGuthix");
const Cave = require("../plugins/minigames/tearsofguthix/Cave.TearsOfGuthix");
const Juna = require("../plugins/minigames/tearsofguthix/Juna.TearsOfGuthix");

const core = PluginManager.getCoreApi();
const events = [];
const api = {
  core,
  emitCustomEvent(name, payload) {
    events.push(name);
    if (name === "construction:owns-house") payload.owns = false;
    if (name === "diary:is-complete") payload.complete = false;
  },
};
Cave._test.setCore(core);
Cave._test.setApi(api);
Juna._test.setApi(api);

function seeded(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

test("three blue and three green streams flow at all times, each for 16 ticks", () => {
  const moves = [];
  const streams = Streams.createStreams({ random: seeded(7), onChange: (wall, colour) => moves.push({ wall, colour }) });
  const arrived = new Map();
  for (let tick = 1; tick <= 160; tick++) {
    moves.length = 0;
    streams.tick();
    const colours = Streams.WALLS.map((_, index) => streams.colourAt(index));
    assert.equal(colours.filter((colour) => colour === Streams.BLUE).length, 3);
    assert.equal(colours.filter((colour) => colour === Streams.GREEN).length, 3);
    assert.ok(moves.length <= 2, "streams move one after another");
    if (!moves.length) continue;
    const [left, landed] = moves;
    assert.equal(left.colour, Streams.NONE);
    assert.notEqual(landed.wall, left.wall, "a stream never lands back where it left");
    if (arrived.has(left.wall)) assert.equal(tick - arrived.get(left.wall), Streams.STREAM_TICKS);
    arrived.delete(left.wall);
    arrived.set(landed.wall, tick);
  }
});

test("the world's order of streams is fixed", () => {
  const streams = Streams.createStreams({ random: seeded(3) });
  const before = streams.sequence().join();
  for (let tick = 0; tick < 64; tick++) streams.tick();
  assert.equal(streams.sequence().join(), before);
});

test("each tear is worth min(60, 10 + floor(xp / 27) / 10)", () => {
  const { xpPerTear } = Cave._test;
  assert.equal(xpPerTear(0), 10);
  assert.equal(xpPerTear(100), 10.3);
  assert.equal(xpPerTear(13363), 59.4);
  assert.equal(xpPerTear(14000), 60);
});

function fakePlayer({ xp = {}, quests = {}, attributes = {}, equipment = {} } = {}) {
  const attrs = new Map(Object.entries(attributes));
  for (const [key, stage] of Object.entries(quests)) attrs.set(`quest.${key}.stage`, stage);
  const varbits = new Map([[451, 2]]);
  return {
    messages: [],
    sendMessage(message) { this.messages.push(message); },
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getSkillManager: () => ({
      getExperience: (skill) => xp[Object.keys(core.Skill).find((name) => core.Skill[name] === skill)] ?? 1000,
      getTotalExp: () => attrs.get("total-xp") ?? 0,
    }),
    getEquipment: () => ({ getSlot: (slot) => equipment[slot] ?? -1 }),
    getPacketSender: () => ({ getVarbit: (id) => varbits.get(id) ?? 0, sendVarbit: (id, value) => varbits.set(id, value) }),
  };
}

test("the tears go to the least-trained skill, Attack first on a tie", () => {
  const { lowestSkill } = Cave._test;
  assert.equal(lowestSkill(fakePlayer()).name, "ATTACK");
  assert.equal(lowestSkill(fakePlayer({ xp: { FISHING: 5 } })).name, "FISHING");
});

test("skills the player can't train yet are skipped", () => {
  const { lowestSkill } = Cave._test;
  const xp = { HERBLORE: 0, RUNECRAFTING: 0, CONSTRUCTION: 0, SAILING: 0, HUNTER: 10 };
  assert.equal(lowestSkill(fakePlayer({ xp })).name, "HUNTER");
  assert.equal(lowestSkill(fakePlayer({ xp, quests: { druidic_ritual: 4 } })).name, "HERBLORE");
  // Wiki: "Sailing requires completing the Pandemonium quest" - started (2) or part-way is not enough.
  const sailing = { ...xp, SAILING: 0, HUNTER: 10, HERBLORE: 20, RUNECRAFTING: 20, CONSTRUCTION: 20 };
  for (const stage of [2, 30, 49]) assert.equal(lowestSkill(fakePlayer({ xp: sailing, quests: { pandemonium: stage } })).name, "HUNTER", `stage ${stage}`);
  assert.equal(lowestSkill(fakePlayer({ xp: sailing, quests: { pandemonium: 50 } })).name, "SAILING");
});

test("Juna lets a player in once a week, after new adventures", () => {
  const { answerCondition } = Juna._test;
  const juna = core.NpcIdentifiers.JUNA;
  const ask = (player, stepId) => answerCondition({ npcId: juna, player, stepId, text: "" });
  const today = Cave.today();

  const first = fakePlayer();
  assert.equal(ask(first, "xCJjUs"), true, "the first visit is free");

  const recent = fakePlayer({ attributes: { "quest.points": 50, "total-xp": 0, [Cave.LAST_VISIT_ATTRIBUTE]: { day: today - 3, questPoints: 49, totalXp: 0 } } });
  assert.equal(ask(recent, "xCJjUs"), false);
  assert.equal(ask(recent, "ZcrLIs"), true, "come back in 4 days");

  const stale = fakePlayer({ attributes: { "quest.points": 50, "total-xp": 99999, [Cave.LAST_VISIT_ATTRIBUTE]: { day: today - 7, questPoints: 50, totalXp: 0 } } });
  assert.equal(ask(stale, "xCJjUs"), false, "no new quest point or 100,000 XP");
  assert.equal(ask(stale, "PlgV_M"), true);

  const ready = fakePlayer({ attributes: { "quest.points": 50, "total-xp": 100000, [Cave.LAST_VISIT_ATTRIBUTE]: { day: today - 7, questPoints: 50, totalXp: 0 } } });
  assert.equal(ask(ready, "xCJjUs"), true);

  const armed = fakePlayer({ equipment: { [core.Equipment.WEAPON_SLOT]: 4151 } });
  assert.equal(ask(armed, "xVIAF8"), true, "the bowl needs empty hands");
});

test("right-click Story plays only Juna's verdict", () => {
  const { verdictSteps } = Juna._test;
  const fs = require("node:fs");
  const path = require("node:path");
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/definitions/npc-dialogues.json"), "utf8"));
  const steps = verdictSteps(data.Juna.variants["standard-dialogue"]);
  assert.deepEqual(steps.map((step) => step.id), ["xVIAF8", "PlgV_M", "ZcrLIs", "gbeW2g", "OHiPEk", "xCJjUs"]);
});

function captureApi(overrides = {}) {
  const hooks = {};
  const captured = new Proxy({ ...api, ...overrides }, {
    get(target, name) {
      if (name in target) return target[name];
      return (...args) => { hooks[name] ??= []; hooks[name].push(args); };
    },
  });
  return { api: captured, hooks, event: (name) => hooks.onCustomEvent.find(([key]) => key === name)[1] };
}

test("Juna rechecks free hands and the weekly gate when the admission dialogue finishes", () => {
  const h = captureApi();
  Juna(h.api);
  const action = h.event("npc-dialogue:action");
  const equipment = {};
  const player = fakePlayer({ equipment });
  assert.equal(Juna._test.answerCondition({ npcId: core.NpcIdentifiers.JUNA, player, stepId: "xCJjUs" }), true);
  equipment[core.Equipment.SHIELD_SLOT] = 1187;
  action({ npcId: core.NpcIdentifiers.JUNA, player, stepId: "1SFGWK" });
  assert.equal(Cave.isPlaying(player), false);
  assert.match(player.messages.pop(), /both hands free/);
  delete equipment[core.Equipment.SHIELD_SLOT];
  player.setAttribute(Cave.LAST_VISIT_ATTRIBUTE, { day: Cave.today(), questPoints: 0, totalXp: 0 });
  action({ npcId: core.NpcIdentifiers.JUNA, player, stepId: "1SFGWK" });
  assert.equal(Cave.isPlaying(player), false);
  assert.match(player.messages.pop(), /not yet eligible/);
});

test("the journal shows both outstanding requirements and eligible reminders happen once per UTC day", () => {
  const h = captureApi();
  Juna(h.api);
  const player = fakePlayer({ attributes: {
    [Cave.LAST_VISIT_ATTRIBUTE]: { day: Cave.today() - 6, questPoints: 0, totalXp: 0 },
  } });
  const journal = { player, lines: [] };
  h.event("tears-of-guthix:journal")(journal);
  assert.match(journal.lines[0], /1 day/);
  assert.match(journal.lines[1], /1 Quest Point or 100,000 XP/);
  const login = h.hooks.onPlayerLogin[0][0];
  login({ player });
  assert.equal(player.messages.length, 0);
  player.setAttribute(Cave.LAST_VISIT_ATTRIBUTE, { day: Cave.today() - 7, questPoints: 0, totalXp: 0 });
  player.setAttribute("total-xp", 100000);
  login({ player });
  login({ player });
  assert.deepEqual(player.messages, ["<col=ef1020>You are eligible to drink from the Tears of Guthix.</col>"]);
  player.setAttribute("tears-of-guthix:last-reminder", Cave.today() - 1);
  login({ player });
  assert.equal(player.messages.length, 2);

  // On from the start: a player fresh from the quest is reminded, and offered to turn it off
  // (609f0313 t0 then 133b499a t18; d6035f9f t0 then 303ae327 t21).
  const fresh = fakePlayer();
  const ask = (text) => Juna._test.answerCondition({ npcId: core.NpcIdentifiers.JUNA, player: fresh, stepId: "", text });
  assert.equal(ask("If the player has turned on the weekly reminders:"), true);
  login({ player: fresh });
  assert.equal(fresh.messages.length, 1);
  h.event("npc-dialogue:choice")({ npcId: core.NpcIdentifiers.JUNA, player: fresh, option: "I don't want any messages reminding me to return here." });
  assert.equal(ask("If the player has turned off the weekly reminders:"), true);
  fresh.setAttribute("tears-of-guthix:last-reminder", Cave.today() - 1);
  login({ player: fresh });
  assert.equal(fresh.messages.length, 1, "turned off");
});

// rsprox local 1001964/1002071: nine tog_light_creature (401) drift over the chasm a tile a tick,
// inside x 3211-3239, y 9503-9531; a creature the crossing has taken over is left alone.
test("the chasm's light creatures are nine multinpc spawns that drift a tile a tick inside the chasm", () => {
  const Chasm = require("../plugins/minigames/tearsofguthix/Chasm.TearsOfGuthix");
  const spawns = require("../data/definitions/npc-spawns.json")
    .filter((spawn) => spawn.level === 2 && spawn.name === "Light creature" && spawn.x >= 3211 && spawn.x <= 3237 &&
      spawn.y >= 9505 && spawn.y <= 9529);
  assert.equal(spawns.length, 9, "nine creatures, as both recordings see");
  const TOG_LIGHT_CREATURE = 401; // gameval tog_light_creature (this file loads no cache)
  assert.ok(spawns.every((spawn) => spawn.id === TOG_LIGHT_CREATURE),
    "the multinpc the client resolves by varbit 451, not the always-Attract 5435");
  const moves = [];
  const npc = (x, y, scripted = false) => {
    let at = new core.Location(x, y, 2);
    return {
      getLocation: () => at,
      isScriptedMovement: () => scripted,
      exactMove(to) { moves.push([to.getX(), to.getY()]); at = to; },
    };
  };
  Chasm._test.setApi({ core });
  Chasm._test.setRandom(seeded(11));
  const drifting = npc(3239, 9531);
  const state = { heading: 1 }; // north-east, straight out of the corner
  for (let tick = 0; tick < 4000; tick++) Chasm._test.drift(drifting, state);
  assert.ok(moves.length > 3000, "it moves on most ticks");
  const reach = (axis) => [Math.min(...moves.map((move) => move[axis])), Math.max(...moves.map((move) => move[axis]))];
  assert.deepEqual([reach(0), reach(1)], [[3211, 3239], [9503, 9531]], "to the edges the recordings show");
  let last = [3239, 9531];
  for (const [x, y] of moves) {
    assert.ok(Math.abs(x - last[0]) <= 1 && Math.abs(y - last[1]) <= 1 && (x !== last[0] || y !== last[1]), "a tile a tick");
    assert.ok(x >= Chasm.BOUNDS.x0 && x <= Chasm.BOUNDS.x1 && y >= Chasm.BOUNDS.y0 && y <= Chasm.BOUNDS.y1, `inside the chasm: ${x},${y}`);
    last = [x, y];
  }
  moves.length = 0;
  Chasm._test.drift(npc(3225, 9515, true), { heading: 0 });
  assert.equal(moves.length, 0, "a creature carrying or coming for a player is left to the crossing");
  Chasm._test.setRandom(Math.random);
});

test("While Guthix Sleeps answers where the chasm's creatures go and only takes the one at the bottom itself", () => {
  const h = captureApi();
  let stage = 0, open = false;
  require("../plugins/quests/wgs/Chasm.WhileGuthixSleeps")({
    api: h.api, ATTRIBUTES: [], stage: () => stage, open: () => open, held: () => true, play: () => {},
  });
  const attract = h.hooks.onNpcInteraction.find(([name]) => name === "Light creature")[1].Attract;
  const player = { getLocation: () => new core.Location(3235, 9526, 2) };
  const npc = (y) => ({ getId: () => 5435, getLocation: () => new core.Location(3226, y, 2) });
  for (const y of [9518, 9525]) {
    assert.equal(attract({ player, npcId: 5435, npc: npc(y) }), false);
    const lantern = { player, itemId: 4702, target: npc(y) };
    h.hooks.onItemOnNpc[0][0](lantern);
    assert.equal(lantern.handled, undefined);
  }
  const ask = h.hooks.onCustomEvent.find(([name]) => name === "tears-of-guthix:journey")[1];
  const answer = (at, done = false) => {
    stage = at; open = done;
    const request = { player, menu: false, into: false, refusal: null };
    ask(request);
    return [request.menu, request.into, Boolean(request.refusal)];
  };
  assert.deepEqual(answer(690), [false, false, false], "before the ledge scene the crossing is Tears of Guthix's alone");
  assert.deepEqual(answer(700), [false, false, true], "Movario first");
  assert.deepEqual(answer(710), [false, true, false], "the first time straight down (226/1698, wgs 710)");
  assert.deepEqual(answer(720), [true, false, false]);
  assert.deepEqual(answer(0, true), [true, false, false], "the chasm open without the quest (227/910655)");
});

test("simultaneous visits share the cave and its streams and each cleans up on logout or reward", () => {
  const tasks = [];
  const drawn = [];
  const h = captureApi({ core: {
    ...core,
    TaskManager: { submit: (task) => tasks.push(task) },
    MapObjects: { get: () => null },
    ObjectManager: { register: (object) => drawn.push(object) },
  } });
  Cave(h.api);
  h.hooks.onServerStartup[0][0]();
  const area = h.hooks.registerArea[0][0];
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const makePlayer = (index) => {
    const player = new Player(null, new core.Location(3251, 9516, 2));
    player.setIndex(index);
    player.setRegistered(true);
    player.setAttribute("quest.points", 50);
    player.getPacketSender = () => new Proxy({}, { get: () => () => {} });
    player.getInventory().refreshItems = () => {};
    player.getEquipment().refreshItems = () => {};
    return player;
  };
  const first = makePlayer(1), second = makePlayer(2);
  Cave.enter(first);
  Cave.enter(second);
  assert.equal(first.getPrivateArea(), null);
  assert.equal(second.getPrivateArea(), null);
  for (let i = 0; i < 16; i++) tasks[0].execute();
  assert.equal(drawn.length, 12, "each of the six moves is drawn once: a wall left and a wall reached");
  assert.ok(drawn.every((object) => object.getPrivateArea() === null));

  h.hooks.onPlayerLogout[0][0]({ player: first });
  assert.equal(Cave.isPlaying(first), false);
  assert.equal(first.getAttribute(Cave.LAST_VISIT_ATTRIBUTE), undefined, "abandoning does not use the week");
  assert.equal(first.getEquipment().getSlot(core.Equipment.WEAPON_SLOT), -1);
  assert.equal(Cave.isPlaying(second), true);

  h.api.emitCustomEvent = (name, request) => { if (name === "diary:is-complete") request.complete = true; };
  Cave._test.games.get(second).tears = 10;
  Cave.finish(second);
  area.process(second); // outside Juna: schedules 3-tick delay before drinking
  tasks.at(-1).execute(); // 3 ticks after landing: startDrink (reopens tabs, schedules 2-tick reward)
  tasks.at(-1).execute(); // 2 ticks later: awards XP and cleans up
  assert.equal(Cave.isPlaying(second), false);
  assert.equal(second.getAttribute(Cave.LAST_VISIT_ATTRIBUTE).day, Cave.today());
  assert.equal(second.getAttribute("tears-of-guthix:personal-best"), 10);
  assert.equal(second.getSkillManager().getExperience(core.Skill.ATTACK), 110, "the hard diary adds exactly 10%");
  tasks.at(-1).execute();
  assert.equal(second.getSkillManager().getExperience(core.Skill.ATTACK), 110, "a delayed callback cannot pay twice");

  const third = makePlayer(3);
  third.setAttribute("quest.points", 2);
  Cave.enter(third);
  while (Cave._test.games.get(third).scriptedWalk.length) Cave._test.games.get(third).scriptedWalk.shift();
  third.setLocation(new core.Location(3257, 9517, 2));
  area.process(third); // arrival tick unlocks with full QP remaining
  assert.equal(Cave._test.games.get(third).started, true);
  assert.equal(Cave._test.games.get(third).leaving, false);
  area.process(third); // free control tick (no decrement, live t63)
  assert.equal(Cave._test.games.get(third).leaving, false);
  area.process(third); // tick 1 of 2
  assert.equal(Cave._test.games.get(third).leaving, false);
  area.process(third); // tick 2 of 2
  assert.equal(Cave._test.games.get(third).leaving, true, "one tick per quest point after grace tick");
  h.hooks.onPlayerBeforeDeath[0][0]({ player: third });
  assert.equal(Cave.isPlaying(third), false);
  assert.equal(third.getEquipment().getSlot(core.Equipment.WEAPON_SLOT), -1, "the bowl is removed before death item handling");
  assert.equal(third.getAttribute(Cave.LAST_VISIT_ATTRIBUTE), undefined, "death before drinking allows a retry");

  const fourth = makePlayer(4);
  Cave.enter(fourth);
  h.hooks.onServerShutdown[0][0]();
  assert.equal(Cave._test.games.size, 0);

  const fifth = makePlayer(5);
  Cave.enter(fifth);
  h.hooks.onPlayerDisconnect[0][0]({ player: fifth });
  assert.equal(Cave.isPlaying(fifth), false);
  assert.equal(fifth.getAttribute(Cave.LAST_VISIT_ATTRIBUTE), undefined);
});

// tog_juna_stories (452) is 1 on every recorded post-quest login once Juna has introduced herself.
test("Juna's introduction keeps tog_juna_stories at 1 or more across a relog", () => {
  const h = captureApi();
  Juna(h.api);
  const player = fakePlayer();
  const varbit = () => player.getPacketSender().getVarbit(452);
  Juna.markIntroHeard(player);
  assert.equal(Juna.introHeard(player), true);
  assert.equal(varbit(), 1);
  player.getPacketSender().sendVarbit(452, 0); // a fresh login's client
  const login = h.hooks.onPlayerLogin[0][0];
  login({ player });
  assert.equal(varbit(), 1, "login replays it");
  player.setAttribute("tears-of-guthix:stories", 2);
  login({ player });
  assert.equal(varbit(), 3, "one more than the last of her stories heard (effb0007 t20358)");
});

test("the walk in and out goes past Juna's tail (3253,9516), never through her body (#8247)", (t) => {
  const h = captureApi({ core: { ...core, TaskManager: { submit: () => {} }, MapObjects: { get: () => null },
    ObjectManager: { register() {} } } });
  Cave(h.api);
  h.hooks.onServerStartup[0][0]();
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const player = new Player(null, new core.Location(3251, 9516, 2));
  player.setIndex(8247);
  player.setRegistered(true);
  player.setAttribute("quest.points", 50);
  player.getPacketSender = () => new Proxy({}, { get: () => () => {} });
  player.getInventory().refreshItems = () => {};
  player.getEquipment().refreshItems = () => {};
  const movement = player.getMovementQueue();
  const walked = [];
  const stepHeld = movement.stepWhileHeld.bind(movement);
  t.mock.method(movement, "stepWhileHeld", (dx, dy) => {
    const next = player.getLocation().transform(dx, dy);
    walked.push([next.getX(), next.getY()]);
    player.setLocation(next);
    return stepHeld(dx, dy);
  });
  Cave.enter(player);
  const area = h.hooks.registerArea[0][0];
  for (let i = 0; i < 12 && !Cave._test.games.get(player).started; i++) area.process(player);
  assert.deepEqual(walked, [[3252, 9516], [3253, 9516], [3253, 9517], [3254, 9517], [3255, 9517], [3256, 9517], [3257, 9517]],
    "in: past her tail, as 1002637 ticks 1251-1258");
  walked.length = 0;
  Cave.finish(player);
  for (let i = 0; i < 12 && !player.getLocation().equals(new core.Location(3251, 9516, 2)); i++) area.process(player);
  assert.deepEqual(walked, [[3256, 9517], [3255, 9517], [3254, 9517], [3253, 9517], [3253, 9516], [3252, 9516], [3251, 9516]],
    "out the same way, as ticks 1264-1266");
  h.hooks.onPlayerLogout[0][0]({ player });
});
