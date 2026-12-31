// The Tombs of Amascut as the boss fighter plays them: how it works out each puzzle, held against the rooms' own code.
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { bossScenario } = require("./helpers/seeded-fights.cjs");
const Akkha = require("../plugins/bots/bot-scripts/boss-fighter/tombs/Akkha.BotScripts");
const Apmeken = require("../plugins/bots/bot-scripts/boss-fighter/tombs/Apmeken.BotScripts");
const BaBa = require("../plugins/bots/bot-scripts/boss-fighter/tombs/BaBa.BotScripts");
const Het = require("../plugins/bots/bot-scripts/boss-fighter/tombs/Het.BotScripts");
const Scabaras = require("../plugins/bots/bot-scripts/boss-fighter/tombs/Scabaras.BotScripts");
const Volleys = require("../plugins/bots/bot-scripts/boss-fighter/tombs/Volleys.BotScripts");

let core;
let rooms;
let HetContent;

test.before(async () => {
  core = await boot();
  HetContent = require("../plugins/minigames/toa/Het.TombsOfAmascut");
  rooms = require("../plugins/minigames/toa/Facts.TombsOfAmascut").bossFight(core).tombs.rooms;
});

test("the plates it steps on light the whole ring, from whatever is lit", () => {
  for (let mask = 0; mask < 256; mask++) {
    const lit = Array.from({ length: 8 }, (_, i) => !!((mask >> i) & 1));
    for (const plate of Scabaras.presses(lit)) for (const i of [plate + 7, plate, plate + 1]) lit[i % 8] = !lit[i % 8];
    assert.ok(lit.every(Boolean), `from ${mask}`);
  }
});

/** The room's own beam over a floor with the bot's mirrors on it and what it mines and cleans gone: whether it reaches the shield. */
function beamReaches(things, way) {
  const layout = new Map();
  for (const [at, { kind, rotation }] of things) if (kind === "solid" || kind === "fixed") layout.set(at, { id: kind === "fixed" ? HetContent.MIRROR_FIXED : HetContent.SOLID_RISING - 1, rotation });
  for (const { x, y, rotation } of way.mirrors) layout.set(`${x},${y}`, { id: HetContent.MIRROR, rotation });
  const { HetPuzzleRoom } = HetContent._test;
  const room = { weakenPending: false, turn: HetPuzzleRoom.prototype.turn, areaSound() {}, beamHits() {}, beamGraphic() {}, blockerAt: (x, y) => layout.get(`${x},${y}`) ?? null };
  HetPuzzleRoom.prototype.fireBeam.call(room);
  return room.weakenPending;
}

test("the light goes the way it works out, by the room's own beam", () => {
  const { floor, stops, shield } = rooms.het;
  let seed = 7;
  const random = (below) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * below); };
  const within = (box, x, y) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
  let solved = 0;
  for (let round = 0; round < 60; round++) {
    const things = new Map();
    for (let n = 0; n < 45; n++) {
      const [x, y] = [floor.minX + random(21), floor.minY + random(21)];
      if ([...stops, shield].some((box) => within(box, x, y))) continue;
      things.set(`${x},${y}`, { kind: ["solid", "solid", "breakable", "fixed"][random(4)], x, y, rotation: random(4) });
    }
    const way = Het.wayOf({ room: rooms.het }, { things, blocked: () => false });
    if (!way) continue;
    solved += 1;
    assert.ok(way.mirrors.length <= rooms.het.carries, "no more mirrors than there are");
    assert.ok(beamReaches(things, way), `round ${round}: ${JSON.stringify(way.mirrors)}`);
  }
  assert.ok(solved >= 40, `only ${solved} of 60 floors had a way`);
});

/** A raider on `at` (its number in a team of three) with a mirror in hand or not, and what it clicks of a way of these mirrors. */
function atTheMirrors({ slot = 0, at, things = [], holds = false, way }) {
  const clicked = [];
  const known = {};
  const me = { ...at, z: 0 };
  const room = { ...rooms.het, raiders: [0, 1, 2], slot };
  const locs = things.map((thing) => ({ options: ["Pick-up", "Rotate-clockwise", "Rotate-anticlockwise"], ...thing }));
  const write = { walk: (x, y) => clicked.push(["walk", x, y]), interactLoc: (x, y, _id, option) => clicked.push([option, x, y]), useItem: () => clicked.push(["Place"]) };
  // Against a wall there is no step that brings it nearer.
  const queries = { tileBlocked: () => true, canStep: () => false, attackDelay: () => 0 };
  const stage = { room, me, known, locs, own: null, npcs: [], graphics: [], players: [], write, queries, tick: 100, read: { self: () => 1, specialActive: () => false, getInventory: () => (holds ? [{ id: rooms.het.mirrors.item, slot: 3 }] : []) } };
  const floor = { things: new Map(things.map((thing) => [`${thing.x},${thing.y}`, { kind: "loose", ...thing }])) };
  return { tick() { Het.work(stage, floor, { mirrors: [], breaks: [], cleans: [], takes: [], ...way }); stage.tick += 1; }, clicked, me };
}

test("a mirror that stands the wrong way is turned by one of the party, not by all at once", () => {
  const things = [{ id: 1, x: 3675, y: 5280, rotation: 1 }, { id: 1, x: 3682, y: 5288, rotation: 1 }];
  const way = { mirrors: [{ x: 3675, y: 5280, rotation: 0 }, { x: 3682, y: 5288, rotation: 2 }] };
  const turned = [0, 1, 2].map((slot) => {
    const raider = atTheMirrors({ slot, at: { x: 3676, y: 5280 }, things, way });
    raider.tick();
    return raider.clicked;
  });
  assert.deepEqual(turned, [[["Rotate-anticlockwise", 3675, 5280]], [["Rotate-clockwise", 3682, 5288]], []]);
});

test("with a mirror in hand and a wall in between it clicks the tile it goes to, which leads around", () => {
  const raider = atTheMirrors({ at: { x: 3673, y: 5282 }, holds: true, way: { mirrors: [{ x: 3675, y: 5280, rotation: 1 }] } });
  for (let n = 0; n < 12; n++) raider.tick();
  assert.deepEqual(raider.clicked.filter(([, x, y]) => x === 3675 && y === 5280)[0], ["walk", 3675, 5280]);
  Object.assign(raider.me, { x: 3675, y: 5280 });
  raider.tick();
  assert.deepEqual(raider.clicked.at(-1), ["Place"]);
});

test("Akkha's quadrants are the room's", () => {
  const { AkkhaRoom } = require("../plugins/minigames/toa/Akkha.TombsOfAmascut")._test;
  for (const [x, y] of [[3681, 5408], [3680, 5408], [3681, 5407], [3680, 5407], [3690, 5400], [3672, 5415]]) {
    assert.equal(Akkha.quadrantOf({ x, y }, rooms.akkha), AkkhaRoom.prototype.quadrantOf(new core.Location(x, y, 0)), `${x},${y}`);
  }
});

test("cover from Ba-Ba's rock is beside a body, never at its corner", () => {
  const body = { x: 10, y: 10 };
  assert.ok(BaBa.beside({ x: 9, y: 11 }, body, 2));
  assert.ok(BaBa.beside({ x: 10, y: 12 }, body, 2));
  assert.ok(!BaBa.beside({ x: 9, y: 9 }, body, 2));
  assert.ok(!BaBa.beside({ x: 10, y: 10 }, body, 2), "nor inside it");
});

test("a fault in Apmeken's room is known by what the seer is shown or says, until it is mended or judged", () => {
  const chat = [];
  const say = (tick, text, from = "", type = from ? "public" : "game") => chat.push({ serial: chat.length, tick, text, from, type });
  const known = { since: 0 };
  const stage = (tick) => ({ read: { getChat: ({ types }) => chat.filter(({ type }) => types.includes(type)) }, room: rooms.apmeken, known, me: { name: "One" }, players: [{ name: "Two" }], tick });
  const { hazards, judged } = rooms.apmeken;
  assert.equal(Apmeken.trouble(stage(1)), null);
  say(2, hazards[1].says, "Two", "clan");
  say(2, hazards[1].says, "Two", "private");
  say(2, hazards[1].says, "Someone");
  say(2, `You sense ${hazards[1].shown}.`, "Two");
  say(3, "What a room", "Two");
  assert.equal(Apmeken.trouble(stage(4)), null, "only a call aloud, by someone of the party");
  say(5, hazards[0].says, "Two");
  assert.deepEqual([Apmeken.trouble(stage(6)).kind, Apmeken.trouble(stage(6)).seer.name], [hazards[0].kind, "Two"]);
  say(8, `<col=229628>${hazards[0].mended} coming from the hole.`);
  assert.equal(Apmeken.trouble(stage(9)), null, "its own part is done");
  say(40, `<col=a53fff>You sense ${hazards[1].shown}.`);
  const mine = Apmeken.trouble(stage(41));
  assert.deepEqual([mine.kind, mine.mine, mine.seer.name], [hazards[1].kind, true, "One"]);
  assert.equal(Apmeken.trouble(stage(40 + judged)), null, "it has been judged");
});

const BOARD = [3358, 9117];
const fighter = (party) => ({ boss: "tombs-of-amascut", skill: "expert", kills: 1, party });
const content = (...files) => files.map((file) => require(`../plugins/minigames/toa/${file}.TombsOfAmascut`));
/** Some invocations on this board of them, so that its raid level is no longer 0. */
function harder(settings) {
  const [{ KEYS }] = content("Invocations");
  for (const key of KEYS) if (settings.raidLevel === 0) settings.toggle(key);
  assert.ok(settings.raidLevel > 0);
}

test("whoever leads goes on without those who have not come, when it is asked", () => {
  const { Raid } = require("../plugins/minigames/toa/RaidState.TombsOfAmascut");
  const Shared = require("../plugins/minigames/toa/Shared.TombsOfAmascut");
  const { yes } = require("../plugins/minigames/toa/Facts.TombsOfAmascut").bossFight(core).tombs;
  let options = [];
  const { options: ask } = Shared;
  Shared.options = (_player, _title, ...pairs) => { options = pairs.filter((pair) => typeof pair === "string"); };
  try { Raid.prototype.abandonPrompt.call({ room: null }, { sendMessage() {} }, "Go on", () => {}); } finally { Shared.options = ask; }
  assert.deepEqual(options.filter((option) => yes.includes(option)), ["Yes, abandon any stragglers."]);
});

test("it applies to a party without invocations, past one with some on the same board", async (t) => {
  const [Parties] = content("Parties");
  const parties = [];
  for (const invoked of [true, false, true]) {
    const party = Parties.createParty((await scenario(t, { at: BOARD })).player);
    if (invoked) harder(party.settings);
    parties.push(party);
  }
  const bot = await bossScenario(t, { at: BOARD, params: fighter(3) });
  await bot.runScript("boss_fighter", fighter(3), { maxTicks: 80, until: () => !!Parties.stateOf(bot.player).applied });
  assert.equal(parties.indexOf(Parties.stateOf(bot.player).applied), 1);
});

test("a party it makes itself has none, whatever its leader played last", async (t) => {
  const [Parties] = content("Parties");
  const bot = await bossScenario(t, { at: BOARD, params: fighter(3) });
  for (let n = 0; n < 2; n++) await scenario(t, { at: BOARD });
  harder(Parties.settingsOf(bot.player));
  const levels = [];
  await bot.runScript("boss_fighter", fighter(3), { maxTicks: 200, until: () => { levels.push(Parties.stateOf(bot.player).current?.settings.raidLevel); return levels.at(-1) === 0; } });
  assert.ok(levels.some((level) => level > 0), "it began with its leader's");
  assert.equal(levels.at(-1), 0);
});

test("whoever leads waits outside while a guest who is in its party is still away", async (t) => {
  const [Parties, Shared] = content("Parties", "Shared");
  const params = { ...fighter(1), guests: 1 };
  const guest = await scenario(t, { at: [3222, 3218] });
  const bot = await bossScenario(t, { at: BOARD, params });
  const { minX, maxX, minY, maxY } = Shared.TOMBS_REGION;
  const inside = () => { const at = bot.player.getLocation(); return at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY; };
  let ticks = 0;
  await bot.runScript("boss_fighter", params, { maxTicks: 300, until: () => {
    const party = Parties.stateOf(bot.player).current;
    if (party && ++ticks === 5) party.addPlayer(guest.player);
    if (ticks === 80) {
      assert.equal(party.players.length, 2);
      assert.equal(inside(), false, "not without the guest");
      guest.player.moveTo(new core.Location(...BOARD, 0));
    }
    return inside();
  } });
  assert.ok(ticks > 80 && inside(), "and in once they are there");
});

test("a guest who leaves while the warning at the way in is open is waited for all the same", async (t) => {
  const [Parties, Shared] = content("Parties", "Shared");
  const params = { ...fighter(1), guests: 1 };
  const guest = await scenario(t, { at: BOARD });
  const bot = await bossScenario(t, { at: BOARD, params });
  bot.player.setAttribute("toa:entry-warned", 0);
  const { minX, maxX, minY, maxY } = Shared.TOMBS_REGION;
  const inside = () => { const at = bot.player.getLocation(); return at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY; };
  let party;
  let left = 0;
  await bot.runScript("boss_fighter", { ...params, briefing: { team: [], bots: [] } }, { maxTicks: 500, until: () => {
    party ??= Parties.stateOf(bot.player).current;
    if (party && !left && !party.players.includes(guest.player)) party.addPlayer(guest.player);
    if (!left && bot.sdk.client.read.getDialog()?.text?.includes("not a safe area")) {
      party.leave(guest.player, true);
      left = 1;
    } else if (left && ++left === 60) {
      assert.equal(inside(), false, "not without the guest");
      party.addPlayer(guest.player);
    }
    return inside();
  } });
  assert.ok(left > 60 && inside(), `left ${left}`);
});

test("a member goes in after its leader only when the raid is still without invocations", async (t) => {
  const [Parties, Raid, Lobby, Shared] = content("Parties", "RaidState", "Lobby", "Shared");
  const inside = ({ player }) => { const at = player.getLocation(), { minX, maxX, minY, maxY } = Shared.TOMBS_REGION; return at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY; };
  for (const invoked of [false, true]) {
    const [leader, other] = [await scenario(t, { at: BOARD }), await scenario(t, { at: BOARD })];
    const party = Parties.createParty(leader.player);
    party.addPlayer(other.player);
    const bot = await bossScenario(t, { at: BOARD, params: fighter(3) });
    const press = (slot) => Lobby.clickManagementButton({ player: leader.player, slot });
    Parties.stateOf(leader.player).viewing = party;
    let raid = null;
    let ticks = 0;
    const run = await bot.runScript("boss_fighter", fighter(3), { maxTicks: 200, until: () => {
      if (party.applicants.includes(bot.player)) press(Lobby.MANAGEMENT.ACCEPT_FIRST);
      if (party.players.includes(bot.player)) ticks += 1;
      if (ticks === 10 && invoked) press(Lobby.MANAGEMENT.INVOCATION_FIRST);
      if (ticks === 20) {
        assert.equal(inside(bot), false, "nobody goes ahead of the leader");
        raid = Raid.begin(leader.player);
        raid.enterRoom(leader.player, "MAIN_HALL", { leaderOnly: true });
      }
      return inside(bot);
    } });
    assert.ok(raid, "the party was whole");
    assert.equal(party.settings.raidLevel > 0, invoked);
    const wentIn = inside(bot);
    raid.dispose?.();
    for (const s of [leader, other, bot]) s.leaveWorld();
    assert.equal(wentIn, !invoked);
    if (!wentIn) assert.deepEqual([run.status, run.logs.some((line) => line.includes("another mode"))], ["finished", true], run.why);
  }
});

/** A bot in this room of its own raid, whose client has been there from the start of it. */
async function inRoom(t, key) {
  const [Raid, Parties] = content("RaidState", "Parties");
  const s = await bossScenario(t, { at: BOARD, params: fighter(1) });
  s.sdk.client.read.getChat();
  Parties.createParty(s.player);
  const raid = Raid.begin(s.player);
  raid.enterRoom(s.player, "MAIN_HALL", { leaderOnly: true });
  await s.ticks(8);
  raid.enterRoom(s.player, key, { leaderOnly: false });
  await s.ticks(8);
  return { s, raid, room: raid.roomFor(s.player) };
}

test("Zebak's volleys are prayed against by their own flight", () => {
  const { volleys } = rooms.zebak;
  const { VOLLEY_FLIGHT, PROJECTILE } = require("../plugins/minigames/toa/Zebak.TombsOfAmascut");
  assert.equal(volleys.lands, VOLLEY_FLIGHT.splitTicks + VOLLEY_FLIGHT.hitTicks);
  const stage = { room: rooms.zebak, known: { volley: "magic" }, tick: 100, projectiles: [{ id: PROJECTILE.RANGED, tick: 99 }] };
  assert.equal(Volleys.style(stage), "ranged");
  const { DataServer } = require("../plugins/player-sdk/data/DataServer.PlayerSdk");
  assert.equal(DataServer.bossFight("Tumeken's Warden").tombs.rooms.zebak.volleys.lands, volleys.lands, "and so it is exported");
});

test("started in the middle of the Wardens' fight it strikes the obelisk, with the start in its chat or long out of it", async (t) => {
  for (const heard of [true, false]) {
    const { s, room } = await inRoom(t, "WARDENS_P1");
    if (heard) room.begin();
    else room.start();
    await s.ticks(16);
    const full = room.obelisk.getHitpoints();
    await s.runScript("boss_fighter", fighter(1), { maxTicks: 40 });
    assert.ok(room.obelisk.getHitpoints() < full, `heard: ${heard}`);
  }
});

test("started in a room that is won it goes on to the next", async (t) => {
  const { s, raid, room } = await inRoom(t, "CRONDIS_PUZZLE");
  room.start();
  for (const player of raid.players) player.sendMessage(`Challenge started: ${room.challengeName()}.`);
  await s.ticks(4);
  room.complete();
  await s.ticks(20);
  await s.runScript("boss_fighter", fighter(1), { maxTicks: 150, until: () => raid.roomFor(s.player)?.key === "CRONDIS_BOSS" });
  assert.equal(raid.roomFor(s.player)?.key, "CRONDIS_BOSS");
});

/** A raider in the burial chamber with this in their chest, `full` when neither bank nor bag takes any. */
async function inVault(t, { full }) {
  const [Raid, Parties, Loot, Shared] = content("RaidState", "Parties", "Loot", "Shared");
  const s = await bossScenario(t, { at: BOARD, params: fighter(1) });
  const bag = s.player.getInventory();
  if (full) while (bag.getFreeSlots() > 0) bag.addItem(new core.Item(385, 1));
  s.sdk.client.read.tick();
  Parties.createParty(s.player);
  const raid = Raid.begin(s.player);
  raid.enterRoom(s.player, "MAIN_HALL", { leaderOnly: true });
  await s.ticks(8);
  raid.enterRoom(s.player, "REWARD");
  await s.ticks(8);
  // Instead of what the room rolled.
  Loot.setLoot(s.player, [{ id: 560, amount: 500 }]);
  if (full) t.mock.method(core.Bank, "takesDeliveries", () => false);
  const run = await s.runScript("boss_fighter", fighter(1), { maxTicks: 200 });
  return { run, left: Loot.lootOf(s.player).map(({ id, amount }) => ({ id, amount })), inside: Shared.inTombs(s.player.getLocation()), counted: run.logs.some((line) => line.startsWith("Kill 1:")) };
}

test("the raid counts, and is left, once the chest in the burial chamber is empty", async (t) => {
  const { run, ...after } = await inVault(t, { full: false });
  assert.deepEqual({ status: run.status, ...after }, { status: "finished", left: [], inside: false, counted: true }, `${run.why} ${run.error} ${run.logs.join("|")}`);
});

test("rewards neither the bank nor the bag takes keep the player there, and nothing is counted", async (t) => {
  const { run, ...after } = await inVault(t, { full: true });
  assert.match(String(run.error), /still in the chest/, `${run.why} ${run.logs.join("|")}`);
  assert.deepEqual(after, { left: [{ id: 560, amount: 500 }], inside: true, counted: false });
});
