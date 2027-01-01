// The Theatre of Blood as the boss fighter plays it: what each room tells it, and where it stands for that.
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { bossScenario } = require("./helpers/seeded-fights.cjs");
const Theatre = require("../plugins/bots/bot-scripts/boss-fighter/Theatre.BotScripts");
const Fight = require("../plugins/bots/bot-scripts/boss-fighter/Fight.BotScripts");
const Verzik = require("../plugins/bots/bot-scripts/boss-fighter/theatre/Verzik.BotScripts");
const Xarpus = require("../plugins/bots/bot-scripts/boss-fighter/theatre/Xarpus.BotScripts");
const { shareOut } = require("../plugins/bots/bot-scripts/boss-fighter/raid/Stage.BotScripts");

let core;
let rooms;
let boss;
let Room;
let Shared;
test.before(async () => {
  core = await boot();
  Room = require("../plugins/minigames/tob/Xarpus.TheatreOfBlood");
  boss = require("../plugins/minigames/tob/Facts.TheatreOfBlood").bossFight(core);
  ({ rooms } = boss.theatre);
  Shared = require("../plugins/minigames/tob/Shared.TheatreOfBlood");
});

test("Xarpus' quarters are the content's own, tile by tile", () => {
  for (let x = Room.ARENA.minX; x <= Room.ARENA.maxX; x++) {
    for (let y = Room.ARENA.minY; y <= Room.ARENA.maxY; y++) {
      const [name] = Object.entries(Room.QUADRANTS).find(([, { inside }]) => inside({ x, y })) ?? [];
      assert.equal(Xarpus.quarter(rooms.xarpus.centre, { x, y }), name, `${x},${y}`);
    }
  }
  for (const [name, { look }] of Object.entries(Room.QUADRANTS)) {
    assert.equal(Xarpus.quarter(rooms.xarpus.centre, { x: Room.CENTRE.x + look.x, y: Room.CENTRE.y + look.y }), name, "and where it looks names the same one");
  }
});

test("while it stares, a blow is struck only from where it is not looking and lands before it turns", () => {
  const { first, every } = rooms.xarpus.stare;
  const waiting = { staring: null, first, every, from: 100 };
  assert.equal(Xarpus.safeBlow(waiting, "NE", 101), true, "it has yet to look anywhere");
  assert.equal(Xarpus.safeBlow(waiting, "NE", 100 + first - 1), false, "it is about to");
  const looking = { staring: "NE", turned: 108, first, every, from: 100 };
  assert.equal(Xarpus.safeBlow(looking, "NE", 109), false);
  assert.equal(Xarpus.safeBlow(looking, "SW", 109), true);
  assert.equal(Xarpus.safeBlow(looking, "SW", 108 + every - 1), false, "it may turn there next");
});

test("a pillar shelters what lies behind it from her throne, and a fallen one nothing", () => {
  const { pillars } = rooms.verzik;
  const throne = { x: 3166, y: 4323, size: 5 };
  const standing = pillars.tiles.map((tile) => ({ ...tile, size: pillars.size }));
  const behind = ({ x, y }) => {
    const [dx, dy] = [Math.sign(x - 3167), Math.sign(y - 4325)];
    return { x: x + 1 + dx * 2, y: y + 1 + dy * 2 };
  };
  const spots = standing.map((pillar) => ({ pillar, spot: behind(pillar) })).filter(({ pillar, spot }) => Verzik.sheltered(pillars, [pillar], throne, spot.x, spot.y));
  assert.ok(spots.length > 0, "a tile away from her on the far side of a pillar is covered");
  for (const { pillar, spot } of spots) {
    assert.equal(Verzik.sheltered(pillars, [], throne, spot.x, spot.y), false, `nothing stands before ${pillar.x},${pillar.y} any more`);
  }
  assert.equal(Verzik.sheltered(pillars, standing, throne, 3168, 4322), false, "in front of her there is no cover");
});

test("each of the party takes a spot of its own, the nearest first, and all agree who goes where", () => {
  const spots = [{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 30, y: 10 }];
  const party = [{ index: 1, x: 29, y: 10 }, { index: 2, x: 11, y: 10 }, { index: 3, x: 12, y: 10 }];
  const taken = party.map((me) => shareOut(me, party.filter((other) => other !== me), spots));
  assert.deepEqual(taken, [spots[2], spots[0], spots[1]]);
});

/** One tick of the script for a player on `at`: what it clicked. */
function clicks({ at, chat = [], locs = [], npcs = [], visit = {} }) {
  const clicked = [];
  const read = {
    tick: () => 500, getPlayer: () => ({ z: 0, hitpoints: 99, maxHitpoints: 99, index: 1, name: "Raider", ...at }), getDialog: () => null, getVarbit: () => 1,
    getChat: () => chat, getNearbyLocs: () => locs, getNearbyNpcs: () => npcs, getNearbyPlayers: () => [], getInventory: () => [], getEquipment: () => [],
    getActivePrayers: () => [], getWidgetText: () => "", isInterfaceOpen: () => false, getProjectiles: () => [], getGraphics: () => [], self: () => 1,
  };
  const write = new Proxy({}, { get: (_, name) => (...args) => { clicked.push([name, ...args]); } });
  const state = { visit: { ...Fight.newVisit(), ...visit }, diedAt: 480 };
  const fight = { ...Fight, pray() {}, clickDue: () => true };
  Theatre.turn({ sdk: { client: { read, write, queries: { attackReach: () => ({ style: null, distance: 1 }) }, actions: {} }, data: {} }, state, params: { party: 1 }, log() {} }, boss, { eatAtRatio: 0.5 }, fight);
  return clicked;
}
const winOf = (key, tick) => ({ tick, text: `Wave '${Shared.ROOMS[key].name}' (Normal Mode) complete!<br>Duration: 8:25.80` });
const treasure = () => ({ id: Shared.OBJECT.TREASURE_ROOM, x: rooms.verzik.on.x, y: rooms.verzik.on.y + 2, options: ["Enter"] });

test("whoever died waits in its cell, without a click, until the others have won the room", () => {
  for (const [name, room] of Object.entries(rooms).filter(([id]) => id !== "rewards")) {
    assert.equal(room.cells.length, Shared.ROOMS[name.toUpperCase()].jails.length);
    for (const cell of room.cells) assert.deepEqual(clicks({ at: { ...cell, z: room.box.z } }), [], `${name} ${cell.x},${cell.y}`);
  }
  const [first] = clicks({ at: rooms.verzik.cells[0], chat: [winOf("VERZIK", 500)], locs: [treasure()] });
  assert.ok(first, "and then goes on");
});

test("a script started in a room that has been won goes on, by the last win told of", () => {
  const at = Shared.ROOMS.VERZIK.getUp;
  const onward = (options) => clicks({ at, locs: [treasure()], ...options }).some(([name, , , id]) => name === "interactLoc" && id === Shared.OBJECT.TREASURE_ROOM);
  assert.equal(onward({ chat: [winOf("XARPUS", 300), winOf("VERZIK", 400)] }), true);
  assert.equal(onward({ chat: [winOf("VERZIK", 100), winOf("XARPUS", 400)] }), false, "the win of a raid before this one");
  assert.equal(onward({ chat: [winOf("VERZIK", 400)], npcs: [{ id: rooms.verzik.forms.waiting, index: 5, options: ["Talk-to"], ...rooms.verzik.on }] }), false, "she is still there");
  assert.equal(onward({ chat: [winOf("VERZIK", 400)], visit: { cameIn: true } }), false, "one that came in itself saw every win");
});

const BOARD = [3662, 3217];
const fighter = (party) => ({ boss: "theatre-of-blood", skill: "expert", kills: 1, party });

test("it applies to a party of the mode it plays, past one of another on the same board", async (t) => {
  const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
  const parties = [];
  for (const mode of ["entry", "normal", "hard"]) parties.push(Object.assign(Parties.create((await scenario(t, { at: BOARD })).player), { mode }));
  const bot = await bossScenario(t, { at: BOARD, params: fighter(3) });
  t.after(() => parties.forEach((party) => party.dispose()));
  await bot.runScript("boss_fighter", fighter(3), { maxTicks: 80, until: () => !!Parties.applicationOf(bot.player) });
  assert.equal(Parties.applicationOf(bot.player)?.mode, "normal");
});

test("a party it makes itself is of that mode, whatever its leader plays otherwise", async (t) => {
  const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
  const bot = await bossScenario(t, { at: BOARD, params: fighter(3) });
  // It waits for its team before it goes to the board.
  for (let n = 0; n < 2; n++) await scenario(t, { at: BOARD });
  bot.player.setAttribute(Parties.DEFAULT_MODE_ATTRIBUTE, "entry");
  t.after(() => Parties.partyOf(bot.player)?.dispose());
  const modes = new Set();
  await bot.runScript("boss_fighter", fighter(3), { maxTicks: 200, until: () => { modes.add(Parties.partyOf(bot.player)?.mode); return modes.has("normal"); } });
  assert.deepEqual([...modes].filter(Boolean), ["entry", "normal"]);
});

test("a member goes in after its leader only when the raid is of the mode it joined for", async (t) => {
  const [Parties, Raid, Lobby] = ["Parties", "RaidState", "Lobby"].map((file) => require(`../plugins/minigames/tob/${file}.TheatreOfBlood`));
  for (const mode of ["normal", "entry", "hard"]) {
    const [leader, other] = [await scenario(t, { at: BOARD }), await scenario(t, { at: BOARD })];
    const party = Parties.create(leader.player);
    party.apply(other.player);
    party.accept(other.player);
    const bot = await bossScenario(t, { at: BOARD, params: fighter(3) });
    let raid = null;
    let ticks = 0;
    const run = await bot.runScript("boss_fighter", fighter(3), { maxTicks: 200, until: () => {
      // On the leader's own screen: that is what tells the others who is in.
      if (party.applicants.includes(bot.player)) {
        Lobby.openInformation(leader.player, party);
        Lobby.clickInformation({ player: leader.player, slot: Lobby.INFO_BUTTON.ACCEPT_FIRST });
      }
      // Whoever leads thinks again once everybody is in, takes a while, and goes.
      if (party.has(bot.player) && ++ticks === 10) party.mode = mode;
      if (ticks === 20) {
        assert.equal(Shared.inTheatre(bot.player.getLocation()), false, "nobody goes ahead of the leader");
        raid = Raid.begin(leader.player);
        raid.enter(leader.player);
      }
      return Shared.inTheatre(bot.player.getLocation());
    } });
    assert.ok(raid, "the party was whole");
    const wentIn = Shared.inTheatre(bot.player.getLocation());
    raid.dispose();
    for (const s of [leader, other, bot]) s.leaveWorld();
    assert.equal(wentIn, mode === "normal", mode);
    if (!wentIn) assert.deepEqual([run.status, run.logs.some((line) => line.includes("another mode"))], ["finished", true], run.why);
  }
});

test("started in a party that is there already, it goes by its own leader's raid, not by what the chat still tells of others", async (t) => {
  const [Parties, Raid, Lobby] = ["Parties", "RaidState", "Lobby"].map((file) => require(`../plugins/minigames/tob/${file}.TheatreOfBlood`));
  for (const mode of ["normal", "entry"]) {
    const [stranger, leader, other] = [await scenario(t, { at: BOARD }), await scenario(t, { at: BOARD }), await scenario(t, { at: BOARD })];
    const bot = await bossScenario(t, { at: BOARD, params: fighter(3) });
    const say = (who, of) => bot.player.sendMessage(`${Shared.partyDisplayName(who.player)} has entered the Theatre of Blood ${Shared.MODES[of].tag}. Step inside to join him...`);
    const party = Parties.create(leader.player);
    // The client keeps what it is sent from its first look on.
    bot.sdk.client.read.getChat();
    bot.sdk.client.read.getWidgetText(boss.theatre.party.names);
    for (const { player } of [other, bot]) {
      party.apply(player);
      party.accept(player);
    }
    for (const { player } of [leader, other, bot]) Lobby.refreshHud(player);
    // What the raids before this one said, its leader's own and another's, each of the mode this one is not.
    for (const who of [leader, stranger]) say(who, mode === "normal" ? "entry" : "normal");
    party.mode = mode;
    await bot.ticks(20);
    let raid = null;
    let ticks = 0;
    const run = await bot.runScript("boss_fighter", fighter(3), { maxTicks: 120, until: () => {
      if (++ticks === 20) {
        assert.equal(Shared.inTheatre(bot.player.getLocation()), false, "nobody goes ahead of the leader");
        raid = Raid.begin(leader.player);
        raid.enter(leader.player);
      }
      return Shared.inTheatre(bot.player.getLocation());
    } });
    assert.ok(raid, `it waits for its leader: ${run.logs.join(", ")}`);
    const wentIn = Shared.inTheatre(bot.player.getLocation());
    raid.dispose();
    for (const s of [stranger, leader, other, bot]) s.leaveWorld();
    assert.equal(wentIn, mode === "normal", mode);
    if (!wentIn) assert.ok(run.logs.some((line) => line.includes("another mode")), run.logs.join(", "));
  }
});

/** A player at the end of a raid with this in their chest, `full` when neither bank nor bag takes any. */
async function inVault(t, { full }) {
  const [Raid, Parties, Rewards] = ["RaidState", "Parties", "Rewards"].map((file) => require(`../plugins/minigames/tob/${file}.TheatreOfBlood`));
  const s = await bossScenario(t, { at: BOARD, params: fighter(3) });
  const bag = s.player.getInventory();
  if (full) while (bag.getFreeSlots() > 0) bag.add(385, 1);
  // The client keeps what it is sent from its first look on: which chest is the player's comes as they go in.
  s.sdk.client.read.tick();
  s.sdk.client.read.getVarbit(rooms.rewards.chests[0].varbit);
  Parties.create(s.player);
  const raid = Raid.begin(s.player);
  // Whoever went in has a chest: so into the first room, and on to the last.
  for (const room of ["MAIDEN", "REWARDS"]) {
    raid.buildRoom(room);
    raid.enter(s.player);
    await s.ticks(4);
  }
  t.after(() => raid.dispose());
  await s.ticks(8);
  Rewards.setLoot(s.player, [{ id: 560, amount: 500 }]);
  if (full) t.mock.method(core.Bank, "takesDeliveries", () => false);
  const run = await s.runScript("boss_fighter", fighter(3), { maxTicks: 200 });
  return { run, left: Rewards.lootOf(s.player).map(({ id, amount }) => ({ id, amount })), inside: Shared.inTheatre(s.player.getLocation()), counted: run.logs.some((line) => line.startsWith("Kill 1:")) };
}

test("the raid counts, and is left, once the chest in the vault is empty", async (t) => {
  const { run, ...after } = await inVault(t, { full: false });
  assert.deepEqual({ status: run.status, ...after }, { status: "finished", left: [], inside: false, counted: true });
});

test("rewards neither the bank nor the bag takes keep the player in the vault, and nothing is counted", async (t) => {
  const { run, ...after } = await inVault(t, { full: true });
  assert.match(String(run.error), /still in the chest/);
  assert.deepEqual(after, { left: [{ id: 560, amount: 500 }], inside: true, counted: false });
});

test("Sotetseg's maze: its runner stays on the path, and the others know it all from the tiles that lit up", () => {
  const { inOrder, longer, stride } = require("../plugins/bots/bot-scripts/boss-fighter/theatre/Sotetseg.BotScripts");
  const { MAZE, generatePath, toReal } = require("../plugins/minigames/tob/Sotetseg.TheatreOfBlood");
  assert.deepEqual([rooms.sotetseg.maze, typeof rooms.sotetseg.red], [MAZE, "number"], "the bots know both");
  const inMaze = ({ y }) => y >= MAZE.minY && y <= MAZE.maxY;
  let most = 0;
  for (let n = 0; n < 500; n++) {
    const path = generatePath().map(toReal).map(({ x, y }) => ({ x, y }));
    const on = new Set(path.map(({ x, y }) => `${x},${y}`));
    assert.deepEqual(inOrder([...path].reverse(), MAZE.minY), path);
    let at = { x: path[0].x, y: MAZE.minY - 1 };
    let seen = [];
    let tick = 0;
    for (; at.y <= MAZE.maxY && tick < 40; tick++) {
      const to = stride(path, at, MAZE);
      for (let step = 0; step < 2; step++) {
        at = { x: at.x + Math.sign(to.x - at.x), y: at.y + Math.sign(to.y - at.y) };
        if (inMaze(at)) assert.ok(on.has(`${at.x},${at.y}`), `${at.x},${at.y} is off the path`);
      }
      if (inMaze(at)) seen = longer(seen, at, MAZE.minY);
    }
    assert.ok(at.y > MAZE.maxY, "across");
    // Running, they may step right over the last row.
    assert.deepEqual([seen, path.length - seen.length <= 1], [path.slice(0, seen.length), true]);
    most = Math.max(most, tick);
  }
  assert.ok(most <= 25, `${most} ticks`);
});

test("Sotetseg's maze: beside it they wait until they know the way, and for each other", () => {
  const { turn } = require("../plugins/bots/bot-scripts/boss-fighter/theatre/Sotetseg.BotScripts");
  const Supplies = require("../plugins/bots/bot-scripts/boss-fighter/Supplies.BotScripts");
  const { maze, red, dark, waiting, tornado } = rooms.sotetseg;
  const known = {};
  const kept = { ...Supplies };
  for (const name of Object.keys(kept)) if (typeof kept[name] === "function") Supplies[name] = () => true;
  const next = (tick, me, lit, { mates = [], npcs = [] } = {}) => {
    const walked = [];
    turn({
      sdk: { client: {} }, state: { visit: {} }, visit: {}, room: rooms.sotetseg, known, skill: {}, tick, fight: { pray() {}, clickDue: () => true }, write: { walk: (x, y) => walked.push([x, y]) },
      me: { hitpoints: 99, maxHitpoints: 99, z: 0, ...me }, players: mates, npcs: [{ id: waiting }, ...npcs], graphics: [], projectiles: [],
      locs: [...Array(4).fill({ id: dark, x: maze.minX, y: maze.minY }), ...(lit ? [{ id: red, ...lit }] : [])],
    });
    return walked;
  };
  const start = { x: 3274, y: maze.minY - 1 };
  const x = 3280;
  try {
    assert.deepEqual(next(1, start, null), [], "nothing is lit yet");
    assert.deepEqual(next(2, start, { x, y: maze.minY }), [[x, maze.minY - 1]], "to where it begins");
    const there = { x, y: maze.minY - 1 };
    for (let y = maze.minY + 2; y < maze.maxY - 1; y += 2) assert.deepEqual(next(3 + y - maze.minY, there, { x, y }), []);
    assert.deepEqual(next(30, there, { x, y: maze.maxY - 1 }), [], "the runner is still on it");
    assert.deepEqual(next(31, there, null, { mates: [{ x: 3274, y: maze.minY - 3 }] }), [], "one isn't there yet");
    assert.deepEqual(next(32, there, null, { mates: [there], npcs: [{ id: tornado }] }), [], "a tornado is on the way");
    assert.deepEqual(next(33, there, null, { mates: [there] }), [[x, maze.maxY + 2]], "and off, as far as it is straight");
  } finally { Object.assign(Supplies, kept); }
});
