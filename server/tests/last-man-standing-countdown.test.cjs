// Run after `yarn build`: node --test tests/last-man-standing-countdown.test.cjs
//
// Casual's wait and countdown, and Lisa's other calls, played with client clicks in a headless world (helpers/scenario.cjs). Wiki (news of
// 6 and 13 June 2019): 60 seconds from the fourth player, at once with 24. The maintainer's own recording 20261026T161730 has the calls from
// 30 seconds on and their ticks (596, 605, 613, 621, 629, 637, 645), over Lisa's head, with 0/4 or 1/4 waiting, and no other call of hers meanwhile.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Lms = require("../plugins/minigames/lms/Common.LastManStanding");
const Lobby = require("../plugins/minigames/lms/Lobby.LastManStanding");
const Match = require("../plugins/minigames/lms/Match.LastManStanding");

const LUMBRIDGE = [3222, 3218, 0];
const RESPAWN = LUMBRIDGE;
const CASUAL = "br_casual_entrance";
const FIRST = "A casual game will start in the next 30 seconds!";
const LAST = "A casual game is starting!";
/** Each line by its tick, from the first. */
const LINES = [[0, 30], [9, 25], [17, 20], [25, 15], [33, 10], [41, 5]]
  .map(([tick, seconds]) => [tick, `A casual game will start in the next ${seconds} seconds!`]).concat([[49, LAST]]);
/** The wait, 60 seconds, and the tick of it that the first line comes on. */
const START = 100;
const CALLED = 50;
/** The lobby's tick comes before the players' steps, so it sees who stepped in a tick later. */
const SEEN = 1;
/** The world's tick: its clock goes by the ticks stepped (helpers/scenario.cjs). */
const now = () => Math.round(Date.now() / 600);

/** Lisa, and what she says with the tick she says it on. The modes' wizards stand by and say nothing. */
async function floor(t) {
  const core = await boot();
  for (const dx of [-64, 0]) core.RegionManager.loadMapFiles(3141 + dx, 3636);
  const f = { core, said: [], people: [] };
  for (const [name, ...at] of [["br_host", 3141, 3636, 0], ["br_wizard_competitive", 3143, 3637, 0], ["br_wizard_casual", 3142, 3641, 1], ["br_wizard_highstakes", 3143, 3638, 2]]) {
    const npc = core.NPC.create(Lms.npcId(name), new core.Location(...at));
    core.World.getNpcs().add(npc);
    t.after(() => core.World.getNpcs().remove(npc));
    t.mock.method(npc, "forceChat", (text) => { f.said.push([now(), name === "br_host" ? text : `${name}: ${text}`]); });
  }
  f.ticks = async (count) => { await f.people[0].ticks(count); };
  f.until = async (done, what, limit = 150) => {
    for (let n = 0; n < limit; n++) { await f.ticks(1); if (done()) return; }
    return assert.fail(`${what}; said: ${JSON.stringify(f.said)}`);
  };
  /** A player on the first floor, outside the barrier. */
  f.visitor = async () => {
    const s = await scenario(t, { at: LUMBRIDGE });
    f.people.push(s);
    s.player.setAttribute(Lms.ATTRIBUTES.tutorial, true);
    s.sdk.client.read.getDialog(); // what the client is sent is followed from its first read
    s.player.moveTo(new core.Location(3141, 3637, 1));
    await f.ticks(2);
    return s;
  };
  f.waits = (s) => Lobby.waitingMode(s.player)?.key === "casual";
  f.plays = (s) => Match.gameOf(s.player) != null;
  f.barrier = (s) => {
    const loc = s.sdk.client.read.getNearbyLocs().find((found) => found.id === Lms.locId(CASUAL));
    s.sdk.client.write.interactLoc(loc.x, loc.y, loc.id, 1);
  };
  f.enter = async (s) => { f.barrier(s); await f.until(() => f.waits(s), "in through the barrier", 12); };
  f.leave = async (s) => {
    const { read, write } = s.sdk.client;
    f.barrier(s);
    await f.until(() => read.getDialog()?.options?.includes("Yes."), "the barrier asks", 12);
    write.clickDialog(read.getDialog().options.indexOf("Yes."));
    await f.until(() => !f.waits(s), "out through the barrier", 5);
  };
  /** So many in the waiting area. */
  f.queue = async (count) => {
    const all = [];
    for (let n = 0; n < count; n++) { const s = await f.visitor(); await f.enter(s); all.push(s); }
    return all;
  };
  f.counts = () => f.said.filter(([, text]) => text.startsWith("A casual game"));
  /** The countdown's lines from the last "30 seconds" on, by their tick from it. */
  f.lines = () => {
    const counts = f.counts(), from = counts.findLastIndex(([, text]) => text === FIRST);
    return from < 0 ? [] : counts.slice(from).map(([tick, text]) => [tick - counts[from][0], text]);
  };
  /** Her other calls. */
  f.calls = () => f.said.filter(([, text]) => !text.startsWith("A casual game"));
  return f;
}
const coinsFor = (f, s, amount) => s.player.getInventory().add(new f.core.Item(f.core.ItemIdentifiers.COINS, amount));
const coins = (f, s) => s.player.getInventory().getAmount(f.core.ItemIdentifiers.COINS);

test("the fourth player starts 60 seconds: the last 30 are called, each line on its tick, over Lisa's head only, then the game", async (t) => {
  const f = await floor(t);
  const three = await f.queue(3);
  assert.deepEqual(f.counts(), [], "three are too few");
  const fourth = await f.visitor();
  await f.enter(fourth);
  const began = now();
  await f.until(() => f.plays(fourth), "the game");
  assert.deepEqual(f.lines(), LINES);
  assert.equal(f.counts()[0][0] - began, SEEN + CALLED, "nothing is called in the first 30 seconds");
  assert.deepEqual(f.calls().filter(([tick]) => tick > began && tick < now()), [], "she calls nothing else, and nobody else calls");
  assert.equal(now() - began, SEEN + START);
  assert.deepEqual([...three, fourth].map(f.plays), [true, true, true, true]);
  for (const s of f.people) assert.equal(s.sdk.client.read.getChat().some((entry) => /casual game/.test(entry.text ?? entry.message)), false, "not in the chat box");
  await f.ticks(20);
  assert.equal(f.counts().length, LINES.length, "nothing counts on with nobody waiting");
});

test("who joins during the countdown plays too, and does not start it again", async (t) => {
  const f = await floor(t);
  await f.queue(4);
  await f.ticks(70);
  const fifth = await f.visitor();
  await f.enter(fifth);
  await f.until(() => f.plays(fifth), "the game");
  assert.deepEqual(f.lines(), LINES);
  assert.equal(f.counts().length, LINES.length);
  assert.ok(f.people.every(f.plays));
});

test("one of four walks out: the countdown runs out (20261026T161730 t593-645), no game starts, and the next fourth gets a whole wait", async (t) => {
  const f = await floor(t);
  const four = await f.queue(4);
  const began = now();
  await f.until(() => f.lines().length === 4, "15 seconds");
  coinsFor(f, four[3], 5);
  await f.leave(four[3]);
  await f.ticks(began + SEEN + START + 35 - now());
  assert.deepEqual(f.lines().slice(0, LINES.length), LINES, "to its last line, with three there");
  assert.equal(f.counts().length, LINES.length, "once");
  assert.ok(f.people.every((s) => !f.plays(s)));
  assert.deepEqual(f.calls().filter(([, text]) => /casual/.test(text)), [], "and no call for another");
  assert.equal(coins(f, four[3]), 5);
  await f.enter(four[3]);
  const again = now();
  await f.until(() => f.plays(four[3]), "the game");
  assert.deepEqual([f.lines(), now() - again], [LINES, SEEN + START]);
});

test("two leave at tick 60 and come back before the end: the game starts at the end of the same wait", async (t) => {
  const f = await floor(t);
  const four = await f.queue(4);
  const began = now();
  await f.ticks(60);
  await f.leave(four[0]);
  await f.leave(four[1]);
  await f.enter(four[0]);
  await f.enter(four[1]);
  assert.ok(now() - began < START, "back in time");
  await f.until(() => f.plays(four[0]), "the game");
  assert.deepEqual([f.lines(), f.counts().length, now() - began], [LINES, LINES.length, SEEN + START]);
  assert.ok(four.every(f.plays));
});

test("everybody leaves: Lisa counts to the end for nobody, and nothing starts", async (t) => {
  const f = await floor(t);
  const four = await f.queue(4);
  await f.ticks(10);
  for (const s of four) await f.leave(s);
  await f.ticks(START + 20);
  assert.deepEqual([f.lines(), f.counts().length], [LINES, LINES.length]);
  assert.equal(four.some(f.plays), false);
});

test("one of five walks out: four are enough, and the countdown goes on", async (t) => {
  const f = await floor(t);
  const five = await f.queue(5);
  await f.ticks(20);
  await f.leave(five[0]);
  await f.until(() => f.plays(five[1]), "the game");
  assert.deepEqual(f.lines(), LINES);
  assert.deepEqual(five.map(f.plays), [false, true, true, true, true]);
});

/** Kills a waiting player as a hit does. */
const kill = (s) => { s.player.setHitpoints(0); s.player.appendDeath(); };

for (const at of [20, 88, 94, 97, START]) {
  test(`a death ${at} ticks into the wait: back in Lumbridge with their own things, the countdown runs out, and no game for three`, async (t) => {
    const f = await floor(t);
    const three = await f.queue(3);
    const fourth = await f.visitor();
    coinsFor(f, fourth, 5);
    await f.enter(fourth);
    await f.ticks(at);
    kill(fourth);
    await f.ticks(START + 20);
    assert.equal(f.plays(fourth), false);
    assert.equal(fourth.player.getLocation().toString(), new f.core.Location(...RESPAWN).toString());
    assert.equal(coins(f, fourth), 5);
    assert.ok(three.every((s) => f.waits(s) && !f.plays(s)));
    assert.deepEqual([f.lines().slice(0, LINES.length), f.counts().length], [LINES, LINES.length]);
  });
}

test("with five waiting, a game that starts during a death leaves the dying player out of it", async (t) => {
  const f = await floor(t);
  const five = await f.queue(5);
  await f.until(() => f.said.at(-1)?.[1] === LAST, "the last line");
  kill(five[4]);
  await f.ticks(20);
  assert.deepEqual(five.map(f.plays), [true, true, true, true, false]);
  assert.equal(five[4].player.getLocation().toString(), new f.core.Location(...RESPAWN).toString());
});

test("the same in a mode without a countdown: who is dying as the last player comes is not counted", async (t) => {
  const f = await floor(t);
  const mode = Lms.data.modes.find((found) => found.key === "casual"), { countdown } = mode;
  delete mode.countdown;
  t.after(() => { mode.countdown = countdown; });
  const three = await f.queue(3);
  const fourth = await f.visitor();
  kill(three[0]);
  await f.enter(fourth);
  await f.ticks(15);
  assert.equal(f.people.some(f.plays), false);
  assert.equal(three[0].player.getLocation().toString(), new f.core.Location(...RESPAWN).toString());
});

test("a player who leaves the world: the countdown runs out, and no game for three", async (t) => {
  const f = await floor(t);
  const four = await f.queue(4);
  await f.ticks(70);
  four[3].player.requestLogout();
  await f.until(() => !four[3].player.isRegistered(), "logged out", 30);
  await f.ticks(START + 5);
  assert.equal(f.counts().length, LINES.length);
  assert.ok(four.slice(0, 3).every((s) => f.waits(s) && !f.plays(s)));
});

test("a second four during a game get a countdown of their own, one line a tick at most", async (t) => {
  const f = await floor(t);
  const first = await f.queue(4);
  await f.until(() => f.plays(first[0]), "the first game");
  const second = await f.queue(4);
  await f.until(() => f.plays(second[0]), "the second game");
  assert.deepEqual(f.lines(), LINES);
  assert.equal(f.counts().length, 2 * LINES.length);
  assert.equal(new Set(f.said.map(([tick]) => tick)).size, f.said.length);
  assert.notEqual(Match.gameOf(first[0].player) === Match.gameOf(second[0].player), true);
});

test("twenty-four start at once, and a twenty-fifth waits on", async (t) => {
  const f = await floor(t);
  const people = [];
  for (let n = 0; n < 25; n++) people.push(await f.visitor());
  const inside = Lms.data.modes.find((mode) => mode.key === "casual").waiting;
  for (const s of people.slice(0, 23)) s.player.moveTo(new f.core.Location(inside[0], inside[1], 1)); // through the barrier it is one at a time
  await f.ticks(10);
  assert.equal(people.filter(f.plays).length, 0);
  for (const s of people.slice(23)) s.player.moveTo(new f.core.Location(inside[0], inside[1], 1));
  await f.ticks(1);
  assert.deepEqual([people.filter(f.plays).length, people.filter(f.waits).length], [24, 1]);
  const said = f.counts().length;
  await f.ticks(START);
  assert.equal(f.counts().length, said, "one alone counts nothing down");
});

test("twenty-four with one of them dying are not full: the wait goes on", async (t) => {
  const f = await floor(t);
  const people = [];
  for (let n = 0; n < 24; n++) people.push(await f.visitor());
  const inside = Lms.data.modes.find((mode) => mode.key === "casual").waiting;
  const go = (s) => s.player.moveTo(new f.core.Location(inside[0], inside[1], 1));
  people.slice(0, 23).forEach(go);
  await f.ticks(5);
  kill(people[0]);
  go(people[23]);
  await f.ticks(15);
  assert.equal(people.filter(f.plays).length, 0);
  await f.until(() => f.plays(people[23]), "the game at the end of the wait");
  assert.deepEqual([people.filter(f.plays).length, f.lines()], [23, LINES]);
});

/** A player in each of these modes' waiting areas. */
async function waitIn(f, ...keys) {
  for (const key of keys) {
    const s = await f.visitor(), { waiting, plane } = Lms.data.modes.find((mode) => mode.key === key);
    s.player.setAttribute(Lms.ATTRIBUTES.coffer, 1000000);
    s.player.moveTo(new f.core.Location(waiting[0] + 1, waiting[1] + 2, plane));
  }
}
const need = (competitive, highStakes) => [`Come on, we need ${competitive} more competitive participants!`, `Come on, we need ${highStakes} more High Stakes participants!`];

// 20261026T161730, as the maintainer read it: 15 ticks apart and in turn, "24 more" with 0/24 on the overlay, High Stakes struck through in the menu (t60).
for (const [what, keys, open, lines] of [
  ["nobody waiting and High Stakes closed", [], false, need(24, 24)],
  ["nobody waiting and High Stakes open", [], true, need(24, 24)],
  ["one in Casual, for whom she never calls", ["casual"], false, need(24, 24)],
  ["one in Competitive", ["competitive"], false, need(23, 24)],
  ["one in Competitive and one in High Stakes", ["competitive", "highstakes"], true, need(23, 23)],
]) {
  test(`Lisa calls for Competitive and High Stakes in turn, every 15 ticks: ${what}`, async (t) => {
    const f = await floor(t);
    const read = PluginManager.getPluginConfig.bind(PluginManager);
    t.mock.method(PluginManager, "getPluginConfig", (key, fallback) => (key === "LastManStanding:highStakes" ? open : read(key, fallback)));
    await f.visitor();
    await waitIn(f, ...keys);
    f.said.length = 0;
    await f.ticks(95);
    const said = f.said.map(([, text]) => text);
    assert.deepEqual(said.slice(0, 2).sort(), [...lines].sort());
    assert.ok(said.length >= 6 && said.every((text, n) => n < 2 || text === said[n - 2]), "in turn");
    assert.ok(f.said.every(([tick], n) => n === 0 || tick - f.said[n - 1][0] === 15), "15 ticks apart");
  });
}

test("while Casual counts down Lisa calls for no other mode, and then she does again (20261026T161730 t596-648)", async (t) => {
  const f = await floor(t);
  await f.visitor();
  await f.ticks(20);
  const four = await f.queue(4);
  const began = now();
  await f.until(() => f.plays(four[0]), "the game");
  const ended = now();
  await f.ticks(35);
  const calls = f.calls().map(([tick]) => tick);
  assert.ok(calls.some((tick) => tick <= began), "before");
  assert.deepEqual(calls.filter((tick) => tick > began && tick < ended), []);
  assert.ok(calls.filter((tick) => tick >= ended).length >= 2, "after");
  assert.deepEqual(f.lines(), LINES);
});

test("as a Competitive game starts on her tick she calls for High Stakes, and then they take turns again", async (t) => {
  const f = await floor(t);
  const read = PluginManager.getPluginConfig.bind(PluginManager);
  let least = 24;
  t.mock.method(PluginManager, "getPluginConfig", (key, fallback) => (key === "LastManStanding:minPlayers" ? least : read(key, fallback)));
  await f.visitor();
  await waitIn(f, "competitive", "competitive");
  f.said.length = 0; // a call heard before this is no start of her 15 ticks
  await f.until(() => /High Stakes/.test(f.said.at(-1)?.[1]), "High Stakes' turn", 40);
  await f.ticks(14);
  least = 2; // on her next tick two are enough
  f.said.length = 0;
  await f.ticks(1);
  assert.deepEqual([f.people.slice(1).every(f.plays), f.said.map(([, text]) => text)], [true, ["Come on, we need 2 more High Stakes participants!"]]);
  await f.ticks(30);
  assert.deepEqual(f.said.slice(1).map(([, text]) => text), ["Come on, we need 2 more competitive participants!", "Come on, we need 2 more High Stakes participants!"]);
});
