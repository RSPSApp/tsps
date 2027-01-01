// Run after `yarn build`: node --test tests/amoxliatl-left-early.test.cjs
// A player who leaves Amoxliatl's chamber on any tick after her last hitpoint has the kill, its duration and its loot like
// one who stays (docs/npc-drops.md, "Leaving a private room"). Every plugin is loaded, the door and the way out are
// clicked and the world ticks. Supplied, not played: the account and her last hit.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, beforeEach, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const { sessionOf } = require("../plugins/bosses/amoxliatl/Chamber.Amoxliatl");
const Scoreboard = require("../plugins/bosses/amoxliatl/Scoreboard.Amoxliatl");
const { areaAt } = require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks");

const DOOR = 55355, DOOR_TILE = [1601, 9630], EXIT = 54282, OUTSIDE = [1602, 9631, 0], WHIP = 4151;
/** Longer than her death, her loot, and the ticks a hit holds a player who logs out; shorter than her next rising. */
const SETTLED = 24;

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});
// The world's own scoreboard file is neither read nor written.
beforeEach((t) => {
  const own = fs.mkdtempSync(path.join(os.tmpdir(), "amoxliatl-left-early-"));
  Scoreboard._useFile(path.join(own, "scoreboard.json"));
  t.after(() => fs.rmSync(own, { recursive: true, force: true }));
});

/** In the chamber, a few ticks into the fight, with her last hit to come. Her `echo` is fought with 59 of them behind, the next sure to give the tecpatl. */
async function visit(t, { echo = false } = {}) {
  const v = await bossVisit(t, { at: OUTSIDE, quests: { all: "complete" } });
  if (echo) {
    v.player.setProfile("league");
    v.player.setAttribute("league:type", 6);
    v.player.setAttribute("league:areas", [areaAt(6, ...DOOR_TILE)]);
    v.player.getInventory().add(new v.core.Item(v.core.ItemIdentifiers.VARLAMORE_ECHO_ORB, 1));
    v.player.setAttribute("echo-boss:loot", { version: 1, kills: { amoxliatl: 59 }, received: {} });
    v.input(() => v.PM.emitCustomEvent("echo-boss:start", { player: v.player, boss: "amoxliatl", handled: false })); // Yes to the orb's question.
  } else v.input(() => v.clickObject(DOOR, DOOR_TILE, "Pass-through"));
  v.until(() => sessionOf(v.player)?.boss, 20, "Amoxliatl rises");
  Object.assign(v, { session: sessionOf(v.player), room: v.player.getPrivateArea(), rolls: 0, counted: 0 });
  v.boss = v.session.boss;
  const observer = v.PM.createApi(`AmoxliatlLeftEarly-${v.username}`);
  observer.onCustomEvent("npc-drops:add", (event) => {
    if (event.player !== v.player) return;
    v.rolls++;
    event.drops.push({ itemId: WHIP, amount: 1 }); // Whatever her table gave, this is among it.
  });
  observer.onCustomEvent("combat-achievements:kill", (event) => { if (event.player === v.player) v.counted++; });
  v.ticks(5);
  const lastHit = (mobile, damage) => mobile.getCombat().getHitQueue().addPendingDamage([new v.core.HitDamage(damage, v.core.HitMask.RED)]);
  v.kill = () => {
    v.boss.getCombat().addDamage(v.player, v.boss.getHitpoints() - 1);
    lastHit(v.boss, v.boss.getHitpoints());
  };
  v.die = () => {
    v.survives = false;
    v.player.setHitpoints(99);
    lastHit(v.player, 99);
  };
  v.quickExit = () => {
    const exit = v.session.tile(require("../plugins/bosses/data/amoxliatl.json").exits.tiles[0].slice(0, 3));
    v.stand(exit.clone().add(1, 0));
    v.input(() => v.clickObject(EXIT, exit, "Quick-exit"));
  };
  v.piles = (id) => [...v.core.World.getItems()].filter((item) => item.getItem().getId() === id
    && item.getOwner() === v.player.getUsername() && !item.isPendingRemoval());
  v.whips = () => v.piles(WHIP);
  v.waiting = (wanted = WHIP) => (v.player.getAttribute("inventory:window-items") ?? []).filter(({ id }) => id === wanted).length;
  return v;
}

const told = (v, pattern) => v.lines.filter(({ text }) => pattern.test(text)).map(({ text }) => text);

/** One kill, counted, timed and rolled once. */
function assertKill(v, duration, what) {
  assert.equal(v.counted, 1, `${what}: counted once`);
  assert.equal(v.player.getAttribute("amoxliatl:kills"), 1, `${what}: saved`);
  assert.deepEqual(told(v, /kill count is/), ["Your Amoxliatl kill count is: 1."], what);
  assert.deepEqual(told(v, /^Fight duration/), [duration], `${what}: as long as for one who stays`);
  assert.equal(v.rolls, 1, `${what}: one roll`);
}

/** The duration line of a player who stays: every visit here kills her on the same tick of the fight. */
async function stays(t) {
  const v = await visit(t);
  v.kill();
  v.ticks(SETTLED);
  assert.equal(v.player.getPrivateArea() === v.room, true, "still in the chamber");
  const [duration] = told(v, /^Fight duration/);
  assertKill(v, duration, "stays");
  const [whip] = v.whips();
  assert.equal(whip.getPrivateArea() === v.room, true, "her loot lies in the chamber");
  return duration;
}

test("a player who takes Quick-exit after any tick has the kill, and its loot outside the door", async (t) => {
  const duration = await stays(t);
  let before = 0;
  for (let ticks = 0; ticks <= 4; ticks++) {
    const v = await visit(t);
    v.kill();
    v.ticks(ticks);
    v.quickExit();
    v.until(() => v.player.getPrivateArea() !== v.room, 6, "out");
    if (v.rolls === 0) before++;
    v.ticks(SETTLED);
    assertKill(v, duration, `${ticks} ticks`);
    assert.ok(v.room.isDestroyed(), `${ticks} ticks: the chamber is gone`);
    assert.deepEqual(v.whips().map((item) => [item.getPrivateArea() === null, item.getPosition().toString()]),
      [[true, new v.core.Location(...OUTSIDE).toString()]], `${ticks} ticks: the loot, once`);
    assert.equal(v.waiting(), 0, `${ticks} ticks: none waits as well`);
  }
  assert.ok(before > 0, "some were out before the loot fell");
});

test("a player who is out on the tick of her last hitpoint, or the next, has the kill and its loot outside", async (t) => {
  const duration = await stays(t);
  for (const ticks of [1, 2]) {
    const v = await visit(t);
    v.kill();
    v.ticks(ticks);
    assert.equal(v.rolls, 0, "before the loot");
    v.player.moveTo(new v.core.Location(3222, 3218, 0)); // The landing of a teleport begun before the hit.
    v.ticks(SETTLED);
    assertKill(v, duration, `${ticks} ticks`);
    assert.deepEqual(v.whips().map((item) => [item.getPrivateArea() === null, item.getPosition().toString()]),
      [[true, new v.core.Location(...OUTSIDE).toString()]], `${ticks} ticks`);
    assert.ok(![...v.core.World.getNpcs()].some((npc) => npc?.__amoxliatl === v.session), `${ticks} ticks: she doesn't rise again`);
  }
});

test("a player who logs out in those ticks has the kill, and its loot at the next login", async (t) => {
  const duration = await stays(t);
  for (const ticks of [1, 2, 3]) {
    const v = await visit(t);
    v.kill();
    v.ticks(ticks);
    v.player.requestLogout();
    v.ticks(SETTLED);
    assert.equal(v.player.isRegistered(), false, `${ticks} ticks: gone`);
    assertKill(v, duration, `${ticks} ticks`);
    assert.equal(v.waiting(), 1, `${ticks} ticks: it waits`);
    assert.equal(v.whips().length, 0, `${ticks} ticks: none of it lies anywhere as well`);
  }
});

test("a player who dies with her has the kill, but its loot does not come outside", async (t) => {
  const duration = await stays(t);
  const v = await visit(t);
  v.die();
  v.kill();
  v.ticks(SETTLED);
  assertKill(v, duration, "dies");
  assert.ok(v.room.isDestroyed());
  assert.equal(v.whips().length + v.waiting(), 0);
});

test("a player who leaves before her last hitpoint has no kill", async (t) => {
  const v = await visit(t);
  v.quickExit();
  v.ticks(SETTLED);
  assert.ok(v.room.isDestroyed());
  assert.deepEqual([v.counted, v.rolls, told(v, /kill count is|^Fight duration/)], [0, 0, []]);
});

test("her Echo is won by a player who leaves with her down, and both kinds of loot come outside", async (t) => {
  const outside = (v) => [true, new v.core.Location(...OUTSIDE).toString()];
  const at = (item) => [item.getPrivateArea() === null, item.getPosition().toString()];
  const tecpatl = (v) => v.core.ItemIdentifiers.INFERNAL_TECPATL;
  const echoes = (v) => v.player.getAttribute("echo-boss:loot").kills.amoxliatl;
  const leave = {
    "Quick-exit": (v) => v.quickExit(),
    "a teleport's landing": (v) => v.player.moveTo(new v.core.Location(1681, 3132, 0)), // Varlamore: a league player's others are locked.
  };
  for (const [way, go] of Object.entries(leave)) for (const ticks of [1, 2, 3]) {
    const v = await visit(t, { echo: true });
    v.kill();
    v.ticks(ticks);
    assert.equal(v.player.getPrivateArea() === v.room, true);
    go(v);
    v.until(() => v.player.getPrivateArea() !== v.room, 6, `${way}, ${ticks} ticks: out`);
    v.ticks(SETTLED);
    assert.equal(echoes(v), 60, `${way}, ${ticks} ticks: counted once`);
    assert.equal(v.player.getAttribute("amoxliatl:kills") ?? 0, 0, `${way}, ${ticks} ticks: not her own kill`);
    assert.deepEqual(v.piles(tecpatl(v)).map(at), [outside(v)], `${way}, ${ticks} ticks: the tecpatl`);
    assert.deepEqual(v.whips().map(at), [outside(v)], `${way}, ${ticks} ticks: her normal loot`);
  }
});

test("her Echo has the same time for a player who leaves with her down as for one who stays", async (t) => {
  /** The time she counts with, and the lines the player reads. `ticks`: when they leave after her last hitpoint. */
  const fought = async (ticks) => {
    const v = await visit(t, { echo: true });
    v.player.setAttribute("amoxliatl:best-ticks", 66); // the normal boss's, which her line is set against
    let time = null;
    v.PM.createApi(`AmoxliatlEchoTime-${v.username}`).onCustomEvent("echo-boss:credited", (event) => { if (event.player === v.player) time = event.ticks; });
    v.kill();
    if (ticks) v.ticks(ticks);
    if (ticks) v.quickExit();
    v.ticks(SETTLED);
    return [time, told(v, /Fight duration/)];
  };
  const staying = await fought(0);
  assert.ok(staying[0] > 0 && staying[1].length === 1, `control: a time is told: ${JSON.stringify(staying)}`);
  for (const ticks of [1, 2, 3]) assert.deepEqual(await fought(ticks), staying, `${ticks} ticks`);
});

/** Her Echo isn't won: nothing counted, nothing marked as received, no tecpatl anywhere. */
function notWon(v, what) {
  const tecpatl = v.core.ItemIdentifiers.INFERNAL_TECPATL;
  assert.deepEqual(v.player.getAttribute("echo-boss:loot"), { version: 1, kills: { amoxliatl: 59 }, received: {} }, what);
  assert.equal(v.piles(tecpatl).length + v.waiting(tecpatl), 0, what);
}

test("her Echo isn't won by a player who dies before her death has ended, whenever she falls", async (t) => {
  for (let later = 0; later <= 8; later++) {
    const v = await visit(t, { echo: true });
    v.die();
    v.ticks(later);
    v.kill();
    v.ticks(SETTLED);
    notWon(v, `she falls ${later} ticks after them`);
  }
});

// The last test: the server doesn't start again.
test("her Echo isn't won when the server stops before her death has ended, so she is fought again", async (t) => {
  for (const ticks of [1, 2, 3]) {
    const v = await visit(t, { echo: true });
    v.kill();
    v.ticks(ticks);
    assert.equal(v.session.fight.over, true, "control: she is down");
    await v.PM.emitServerShutdown({});
    notWon(v, `${ticks} ticks`);
    assert.equal(v.player.getLocation().toString(), new v.core.Location(...OUTSIDE).toString());
  }
});
