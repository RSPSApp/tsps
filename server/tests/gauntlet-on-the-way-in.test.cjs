// Run after `yarn build`: node --test tests/gauntlet-on-the-way-in.test.cjs
// The Gauntlet: from the click on Enter until the maze the player is still in the lobby. Whoever dies there, is taken elsewhere
// or logs out isn't let in (plugins/world/Landing.js), whether their things are being saved or the screen is fading: the death
// is one like any other in the lobby, and nothing they carry is touched. The Echo's way in is the same. Every plugin loaded,
// real logins and clicks, World ticks, hits through the hit queue and the real save.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
const { HitMask } = require("../dist/game/content/combat/hit/HitMask");
const Gravestones = require("../plugins/world/gravestones/Storage.Gravestones");
const Run = require("../plugins/minigames/gauntlet/RunState.Gauntlet");
const Equipment = require("../plugins/minigames/gauntlet/Equipment.Gauntlet");
const Sessions = require("../plugins/modes/echobosses/Sessions.EchoBosses");
const Quests = require("../plugins/quests/QuestRuntime");
const Orbs = require("../plugins/modes/data/league-echo-orbs.json");

const LOBBY = [3032, 6127, 1];
const ENTRANCE = [3032, 6128, 1];
const VARROCK = [3213, 3424, 0];
/** The league area Prifddinas lies in. */
const TIRANNWN = 7;
/** Whip, godsword, chestplate, tassets and fury: two more than a death keeps. */
const ITEMS = [4151, 11802, 11832, 11834, 6585];
/** Ticks from the killing blow until the player is up again, with some to spare. */
const DEATH = 12;
let next = 0;

before(async () => {
  await cox.start();
  cox.core.RegionManager.loadMapFiles(LOBBY[0], LOBBY[1], true);
  cox.core.RegionManager.loadMapFiles(VARROCK[0], VARROCK[1], true);
});

const kept = ({ player }) => ITEMS.filter((id) => player.getInventory().getAmount(id) > 0).length;
const strike = ({ player }) => player.getCombat().getHitQueue().addPendingDamage([new HitDamage(120, HitMask.RED)]);
const place = (at) => new cox.core.Location(...at);
/** A tick, and time for a save to be written. */
const tick = async (n = 1) => { for (let i = 0; i < n; i++) { cox.ticks(1); await new Promise((resolve) => setTimeout(resolve, 5)); } };

/** Someone in the lobby who may enter, with five items; a league character with the orb for the Echo. */
async function visitor(t, { echo = false } = {}) {
  const client = cox.login(`gntway${next++}`);
  await new Promise(setImmediate); // a new account's character designer opens after the login
  const { player } = client;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.setAttribute("account:onboarded", true); // Death has met them: a grave, not his office
  player.setAttribute("gauntlet:spoken-to-bryn", true);
  player.setAttribute("quest.song_of_the_elves.stage", Quests.questNamed("Song of the Elves").completionValue);
  const skills = player.getSkillManager();
  for (const skill of cox.core.Skill.values()) skills.setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  player.getInventory().resetItems();
  for (const id of ITEMS) cox.give(client, id);
  if (echo) {
    player.setProfile("league");
    player.setAttribute("league:type", 6);
    player.setAttribute("league:areas", [TIRANNWN]);
    cox.give(client, cox.core.ItemIdentifiers[Orbs.orbs["corrupted-hunllef"].item]);
  }
  cox.place(client, place(LOBBY));
  t.after(() => { if (World.getPlayerByName(client.name)) client.socket.close(); cox.ticks(DEATH); });
  return client;
}

/** The click on Enter, and for the Echo the yes to its question. */
async function enter(client, { echo = false } = {}) {
  const entrance = MapObjects.getObjectsAt(place(ENTRANCE), null).find((object) =>
    cox.core.ObjectDefinition.forPlayer(object.getId(), client.player).getInteractions()?.includes("Enter"));
  await cox.clickObject(client, entrance, "Enter");
  if (echo) {
    cox.ticks(1);
    await client.connection.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 }]);
  }
  cox.ticks(1);
  const run = Run.runOf(client.player);
  assert.ok(run?.stage === "entering", "on the way in");
  assert.equal(run.echo != null, echo);
  return run;
}

/** Until the end, one tick at a time; whether the player was ever in the maze. */
async function wasLetIn(run, client, ticks = DEATH) {
  let seen = false;
  for (let i = 0; i < ticks; i++) {
    await tick();
    seen ||= client.player.getArea?.() === run.map;
  }
  return seen;
}

/** Nothing of a run is left on them, and they can move and act. */
function assertNoRun({ player }, run, message) {
  assert.equal(Run.runOf(player) === null, true, `${message}: no run`);
  assert.equal(run.map.isDestroyed(), true, `${message}: its maze is gone`);
  assert.equal(Equipment.has(player), false, `${message}: nothing put aside`);
  assert.equal(player.getAttribute(Run.ATTR_RUN) ?? null, null, message);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, `${message}: free to walk`);
  assert.equal(player.getCombat().isHeldStall(), false, `${message}: free to act`);
  assert.equal(Sessions.sessions.has(player), false, `${message}: no Echo waits`);
}

/** They died in the lobby: a grave where they fell, and no death on the Gauntlet's count. */
function assertFellInLobby(client, message) {
  const { player } = client;
  assert.ok(player.getHitpoints() > 0, `${message}: up again`);
  const { x, y, z } = Gravestones.grave(player).deathCoord;
  assert.deepEqual([x, y, z], LOBBY, `${message}: the grave stands where they fell`);
  assert.equal(kept(client), 3, `${message}: three items kept`);
  assert.deepEqual(Run.statsOf(player).deaths, { regular: 0, corrupted: 0 }, `${message}: not a death in the Gauntlet`);
}

/** The next saves of an entry end when the test says so: `finish()`, or `finish(error)`. */
function holdSave(t) {
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  const flush = persistence.flush.bind(persistence);
  let finish = null;
  const mock = t.mock.method(persistence, "flush", (player, ...rest) => {
    if (!player || finish) return flush(player, ...rest);
    return new Promise((resolve, reject) => {
      finish = (error) => { mock.mock.restore(); if (error) reject(error); else flush(player).then(resolve, reject); };
    });
  });
  return async (error) => { finish(error); await tick(4); };
}

test("dying on any tick before the maze is a death in the lobby", async (t) => {
  for (const wait of [0, 1, 2]) {
    const client = await visitor(t);
    const run = await enter(client);
    await tick(wait);
    strike(client);
    assert.equal(await wasLetIn(run, client), false, `struck after ${wait}: never in the maze`);
    assertNoRun(client, run, `struck after ${wait}`);
    assertFellInLobby(client, `struck after ${wait}`);
  }
});

test("whoever died on the way in can walk in again", async (t) => {
  const client = await visitor(t);
  const first = await enter(client);
  strike(client);
  assert.equal(await wasLetIn(first, client), false);
  assertFellInLobby(client, "the first time");
  cox.place(client, place(LOBBY));
  const second = await enter(client);
  assert.equal(await wasLetIn(second, client, 4), true, "the maze lets them in");
  assert.equal(second.stage, "prep");
});

test("a death in the maze is the run's, from the tick they are let in", async (t) => {
  const client = await visitor(t);
  const run = await enter(client);
  for (let i = 0; i < 10 && client.player.getArea?.() !== run.map; i++) await tick();
  assert.ok(client.player.getArea?.() === run.map, "in the maze");
  strike(client);
  await tick(DEATH);
  assert.equal(Run.runOf(client.player) === null, true);
  assert.deepEqual([kept(client), Run.statsOf(client.player).deaths.regular, cox.at(client)], [ITEMS.length, 1, LOBBY]);
});

test("a death on the way to the Echo is one in the lobby too, and the Echo is free again", async (t) => {
  for (const wait of [0, 1]) {
    const client = await visitor(t, { echo: true });
    const run = await enter(client, { echo: true });
    await tick(wait);
    strike(client);
    assert.equal(await wasLetIn(run, client), false, `struck after ${wait}: never in the maze`);
    assertNoRun(client, run, `struck after ${wait}`);
    assertFellInLobby(client, `struck after ${wait}`);
  }
});

test("whoever is taken elsewhere on the way in stays there, with everything", async (t) => {
  for (const [what, take] of [
    ["moved", ({ player }) => player.moveTo(place(VARROCK))],
    ["teleported", ({ player }) => TeleportHandler.teleport(player, place(VARROCK), TeleportType.NORMAL, false)],
  ]) {
    for (const wait of [0, 1, 2]) {
      const client = await visitor(t);
      const run = await enter(client);
      await tick(wait);
      take(client);
      assert.equal(await wasLetIn(run, client), false, `${what} after ${wait}: never in the maze`);
      assertNoRun(client, run, `${what} after ${wait}`);
      assert.equal(kept(client), ITEMS.length, `${what} after ${wait}: everything carried`);
      assert.deepEqual(cox.at(client), VARROCK, `${what} after ${wait}: where that took them`);
    }
  }
});

test("a save that ends after the player has died takes nothing back and moves nobody", async (t) => {
  for (const error of [undefined, new Error("the disk is full")]) {
    t.mock.method(console, "warn", () => {});
    const finish = holdSave(t);
    const client = await visitor(t);
    const run = await enter(client);
    strike(client);
    await tick(DEATH);
    const message = error ? "a failed save" : "a late save";
    assertFellInLobby(client, message);
    const up = cox.at(client);
    assert.notDeepEqual(up, LOBBY);
    await finish(error);
    assertNoRun(client, run, message);
    assert.deepEqual([kept(client), cox.at(client)], [3, up], `${message}: as the death left them`);
    assert.equal(client.lines.some((line) => /Gauntlet/.test(line)), false, `${message}: no word of a run`);
  }
});

test("a logout on the way in keeps everything, however late the save ends", async (t) => {
  for (const [what, dies] of [["alive", false], ["after a death", true]]) {
    const finish = holdSave(t);
    const client = await visitor(t);
    const run = await enter(client);
    if (dies) {
      strike(client);
      await tick(DEATH);
    }
    const [carried, at] = [kept(client), cox.at(client)];
    client.player.getForcedLogoutTimer().start(0);
    client.socket.close();
    cox.until(() => !World.getPlayerByName(client.name));
    await finish();
    await GameConstants.PLAYER_PERSISTENCE.flush();
    assert.equal(run.map.isDestroyed(), true, `${what}: the maze is gone`);
    const back = cox.login(client.name);
    t.after(() => { if (World.getPlayerByName(back.name)) back.socket.close(); cox.ticks(DEATH); });
    await tick(4);
    assertNoRun(back, run, what);
    assert.deepEqual([kept(back), cox.at(back)], [carried, at], `${what}: as they logged out`);
    assert.equal(carried, dies ? 3 : ITEMS.length);
  }
});
