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

test("with a guest to come it goes to the board without them, and in only once they have joined its party", async (t) => {
  const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
  const params = { ...fighter(1), guests: 1 };
  const guest = await scenario(t, { at: BOARD });
  const bot = await bossScenario(t, { at: BOARD, params });
  const within = () => Shared.inTheatre(bot.player.getLocation());
  t.after(() => Parties.partyOf(bot.player)?.dispose());
  let made = 0;
  await bot.runScript("boss_fighter", params, { maxTicks: 300, until: () => {
    const party = Parties.partyOf(bot.player);
    if (party && ++made === 60) {
      assert.equal(within(), false, "not without the guest");
      party.apply(guest.player);
    }
    return within();
  } });
  assert.ok(Parties.partyOf(bot.player)?.has(guest.player), "it let the guest in");
  assert.ok(within(), "and then went in");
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

test("another plan's bot and a guest too many get no place in the party, its own team and the guest do", async (t) => {
  const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
  const params = { ...fighter(2), guests: 1 };
  const [mate, guest, extra, otherBot] = await Promise.all(Array.from({ length: 4 }, () => scenario(t, { at: BOARD })));
  const bot = await bossScenario(t, { at: BOARD, params });
  t.after(() => Parties.partyOf(bot.player)?.dispose());
  const nameOf = ({ player }) => player.getUsername().toLowerCase();
  const briefing = { team: [nameOf(mate)], bots: [nameOf(mate), nameOf(otherBot), nameOf(bot)] };
  const within = () => Shared.inTheatre(bot.player.getLocation());
  let made = 0;
  await bot.runScript("boss_fighter", { ...params, briefing }, { maxTicks: 400, until: () => {
    const party = Parties.partyOf(bot.player);
    if (!party) return false;
    made += 1;
    if (made === 5) for (const { player } of [otherBot, guest]) party.apply(player);
    if (made === 60) {
      assert.deepEqual([party.has(guest.player), party.has(otherBot.player), within()], [true, false, false], "the guest is in, and it waits for its team");
      party.apply(extra.player);
    }
    if (made === 100) {
      assert.equal(party.has(extra.player), false, "the place left is its mate's");
      party.apply(mate.player);
    }
    return within();
  } });
  const party = Parties.partyOf(bot.player);
  assert.ok(within());
  assert.deepEqual([mate, guest, extra, otherBot].map(({ player }) => party.has(player)), [true, true, false, false]);
});

test("somebody else's party that does not let it in is passed over: with a guest to come it makes its own", async (t) => {
  const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
  const params = { ...fighter(1), guests: 1 };
  const stranger = await scenario(t, { at: BOARD });
  const theirs = Object.assign(Parties.create(stranger.player), { mode: "normal" });
  const bot = await bossScenario(t, { at: BOARD, params });
  t.after(() => { theirs.dispose(); Parties.partyOf(bot.player)?.dispose(); });
  let applied = false;
  await bot.runScript("boss_fighter", { ...params, briefing: { team: [], bots: [] } }, { maxTicks: 200, until: () => {
    applied ||= !!Parties.applicationOf(bot.player);
    return !!Parties.partyOf(bot.player);
  } });
  assert.ok(applied, "it could have been the guest's");
  assert.ok(Parties.partyOf(bot.player) && Parties.partyOf(bot.player) !== theirs);
});

test("when a guest leaves on the way to the door it goes back to the board, and in once they have joined again", async (t) => {
  const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
  const params = { ...fighter(1), guests: 1 };
  const guest = await scenario(t, { at: BOARD });
  const bot = await bossScenario(t, { at: BOARD, params });
  t.after(() => Parties.partyOf(bot.player)?.dispose());
  const within = () => Shared.inTheatre(bot.player.getLocation());
  const goTo = ([x, y]) => guest.player.moveTo(new guest.core.Location(x, y, 0));
  let left = 0;
  await bot.runScript("boss_fighter", { ...params, briefing: { team: [], bots: [] } }, { maxTicks: 500, until: () => {
    const party = Parties.partyOf(bot.player);
    if (party && !left && !party.has(guest.player)) party.apply(guest.player);
    if (party?.has(guest.player) && !left && bot.player.getLocation().getX() > BOARD[0] + 6) {
      goTo([3222, 3218]);
      left = 1;
    } else if (left && ++left === 80) {
      assert.deepEqual([within(), party.has(guest.player)], [false, false], "not without them");
      goTo(BOARD);
      party.apply(guest.player);
    }
    return within();
  } });
  assert.ok(left > 80 && within() && Parties.partyOf(bot.player).has(guest.player), `left ${left}`);
});
