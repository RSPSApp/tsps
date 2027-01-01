// Run after `yarn build`: node --test tests/nightmare-combat-achievements.test.cjs
// The Combat Achievements the Nightmare's fight decides (cache task descriptions; Wiki, each task's page; rsprox 552,
// 553, 555, 1148, 1757, 1764 and 1875). Real engine: every plugin loaded, real logins, a real dream that counts down,
// wakes, is beaten phase by phase with real hits on her shield, the totems and her sleepwalkers, and dies; only the
// socket is fake. Her own turns are held (each test starts the attacks it is about, through the unit her turn would use)
// so that nothing else loses a task.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { ArceuusSpells } = require("../dist/game/content/combat/magic/ArceuusSpells");
const { MagicSpellbook } = require("../dist/game/model/MagicSpellbook");
const Common = require("../plugins/bosses/nightmare/Common.Nightmare");
const Progress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");
const TaskData = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
const Tutorial = require("../plugins/areas/tutorialisland/Common.TutorialIsland");

const RUN = Math.random().toString(36).slice(2, 6);
const FAILURE_NOTIFICATIONS = 12454; // ca_failure_notifications_enabled
const SOLO = ["Nightmare (Solo) Speed-Trialist", "Nightmare (Solo) Speed-Chaser", "Nightmare (Solo) Speed-Runner"];
const FIVE = ["Nightmare (5-Scale) Speed-Trialist", "Nightmare (5-Scale) Speed-Chaser", "Nightmare (5-Scale) Speed-Runner"];
const PHOSANI = ["Phosani's Speedchaser", "Phosani's Speedrunner"];
const units = {};
const names = [];
let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  PM.createApi("nightmare-ca-test").onCustomEvent("quest:is-complete", (request) => { request.complete = true; });
  for (const unit of ["Dream", "Fight", "Attacks", "Claws", "Flowers", "Surge", "Husks", "Parasites", "Spores", "Specials"]) {
    units[unit] = require(`../plugins/bosses/nightmare/${unit}.Nightmare`);
  }
});
after(async () => {
  for (const player of [...World.getPlayers()]) if (names.includes(player.getUsername())) World.getPlayers().remove(player);
  await GameConstants.PLAYER_PERSISTENCE.flush();
  for (const name of names) await GameConstants.PLAYER_PERSISTENCE.delete(name).catch(() => {});
  PM.emitServerShutdown({});
});

function login() {
  const name = `ca${RUN}${names.length}`;
  names.push(name);
  const socket = {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {}, close() {}, disconnect() {},
  };
  const connection = new ClientConnection(socket);
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  // Tutorial Island, where a new account starts, keeps a player from dying.
  player.setAttribute(Tutorial.PROGRESS_ATTRIBUTE, Tutorial.STEP.COMPLETED);
  for (const skill of ["HITPOINTS", "PRAYER"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  }
  player.getPacketSender().sendVarbit(FAILURE_NOTIFICATIONS, 1);
  const lines = [];
  const say = player.sendMessage.bind(player);
  player.sendMessage = (text) => {
    lines.push(String(text).replace(/<[^>]*>/g, ""));
    return say(text);
  };
  return { player, lines, name };
}

const has = ({ player }, task) => Progress.isComplete(player, TaskData.taskNamed(task).id);
const failures = ({ lines }, task) => lines.filter((line) => line.startsWith(`You have failed ${task}: `)).map((line) => line.slice(`You have failed ${task}: `.length));
const heal = (client) => client.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
const prayer = (client) => client.player.getSkillManager().getCurrentLevel(core.Skill.PRAYER);
const setPrayer = (client, points) => client.player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, points, false);
const pray = (client, name) => core.PrayerHandler.activatePrayerPrayerId(client.player, core.PrayerHandler[name]);
const stopPraying = (client) => core.PrayerHandler.deactivatePrayers(client.player, false);

/** A dream the team is in, asleep: `run` ticks the world with her own turns held; `wake` lets the countdown finish. */
function dreamOf(t, { phosani = false, team = 1 } = {}) {
  const dream = new units.Dream.Dream(phosani);
  const fight = units.Fight.open(dream);
  const clients = Array.from({ length: team }, (_, i) => {
    const client = login();
    const [x, y, z] = Common.data.arena.arrival;
    dream.addPlayer(client.player);
    client.player.moveTo(dream.tile([x + 3 + i, y - 4, z]));
    client.player.setArea(dream.area);
    dream.area.enter(client.player);
    return client;
  });
  t.after(() => {
    dream.end();
    for (const { player } of clients) if (World.getPlayerByName(player.getUsername()) === player) World.getPlayers().remove(player);
  });
  return sceneOf(dream, clients);
}

function sceneOf(dream, clients) {
  const { fight } = dream;
  const run = (ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      fight.nextAttackTick = Infinity;
      World.process();
    }
  };
  /** Ticks until `reached`, doing `each` before every one. */
  const until = (reached, each = null, limit = 200) => {
    for (let i = 0; i < limit; i++) {
      if (reached()) return;
      each?.();
      run();
    }
    assert.fail(`not reached in ${limit} ticks: ${reached}`);
  };
  const wake = () => {
    if (fight.state === "sleeping") for (const { player } of clients) fight.playerArrived(player);
    until(() => fight.stage === "shield");
  };
  return { dream, fight, clients, run, until, wake };
}

/** Hits from `client` that all land on their targets' next turn. */
function strike(client, targets, damage) {
  for (const npc of [targets].flat()) {
    const hit = new core.PendingHit(client.player, npc, Common.styleMethod("melee"), { damage, rollAccuracy: false, experience: false });
    core.CombatFactory.addPendingHit(hit);
  }
}

/** Beats her: each phase's shield, totems and sleepwalkers, Phosani's last stand, then her death scene to the reward. */
function kill(scene, { ticks = null, by = scene.clients[0] } = {}) {
  const { fight, until, clients } = scene;
  while (true) {
    until(() => fight.stage === "shield");
    until(() => fight.stage !== "shield", () => strike(by, fight.boss, 500));
    until(() => fight.stage === "totems");
    until(() => fight.stage !== "totems", () => strike(by, fight.totems.filter((totem) => !totem.charged).map((totem) => totem.npc), 300));
    until(() => fight.stage === "sleepwalkers" || fight.stage === "dead");
    if (fight.stage === "dead") break;
    until(() => fight.walkers.length > 0);
    strike(by, [...fight.walkers], 99);
    until(() => fight.stage !== "sleepwalkers");
    clients.filter(({ player }) => player.getHitpoints() > 0).forEach(heal);
    if (fight.stage !== "desperate") continue;
    until(() => fight.stage !== "desperate", () => strike(by, fight.boss, 200));
    break;
  }
  until(() => fight.deathTick != null);
  if (ticks != null) fight.startTick = fight.deathTick - ticks;
  until(() => fight.state === "slain");
}

/** Disturb on her body: she wakes for the next fight. */
function again(scene, client = scene.clients[0]) {
  scene.fight.disturbAgain(client.player);
  scene.wake();
}

// ------------------------------------------------------------------ alone, and by time

test("Sleep Tight and the solo speed tasks come with a fast kill alone, in live's order (rsprox 1148 tick 4426)", (t) => {
  const scene = dreamOf(t);
  const [client] = scene.clients;
  scene.wake();
  assert.equal(has(client, "Sleep Tight"), false, "nothing before the kill");
  kill(scene);
  for (const task of ["Sleep Tight", ...SOLO]) assert.ok(has(client, task), task);
  for (const task of [...FIVE, ...PHOSANI, "Can't Wake Up"]) assert.equal(has(client, task), false, task);
  const at = (part) => client.lines.findIndex((line) => line.includes(part));
  assert.ok(at("Your Nightmare kill count is") >= 0 && at("Your Nightmare kill count is") < at("Fight duration"));
  assert.ok(at("Fight duration") < at("Sleep Tight"));
  assert.ok(at("Sleep Tight") < at("Nightmare Adept"), "ahead of the kill count's own task");
  assert.ok(at("Nightmare Adept") < at(SOLO[0]) && at(SOLO[0]) < at(SOLO[1]) && at(SOLO[1]) < at(SOLO[2]));
});

for (const [ticks, earned] of [[1599, 3], [1600, 2], [1899, 2], [1900, 1], [2299, 1], [2300, 0]]) {
  test(`a solo kill in ${ticks} ticks gives ${earned} of the solo speed tasks (under 23, 19 and 16 minutes)`, (t) => {
    const scene = dreamOf(t);
    scene.wake();
    kill(scene, { ticks });
    assert.deepEqual(SOLO.map((task) => has(scene.clients[0], task)), SOLO.map((_, i) => i < earned));
    assert.ok(has(scene.clients[0], "Sleep Tight"));
  });
}

for (const [ticks, earned] of [[349, 3], [350, 2], [399, 2], [400, 1], [499, 1], [500, 0]]) {
  test(`a five-player kill in ${ticks} ticks gives everyone ${earned} of the 5-Scale speed tasks (under 5:00, 4:00 and 3:30)`, (t) => {
    const scene = dreamOf(t, { team: 5 });
    scene.wake();
    kill(scene, { ticks });
    for (const client of scene.clients) {
      assert.deepEqual(FIVE.map((task) => has(client, task)), FIVE.map((_, i) => i < earned));
      for (const task of ["Sleep Tight", "Terrible Parent", ...SOLO]) assert.equal(has(client, task), false, task);
      for (const task of ["Perfect Nightmare", "A Long Trip"]) assert.ok(has(client, task), `${task}, whatever the time`);
    }
  });
}

for (const team of [2, 4, 6]) {
  test(`a team of ${team} gets neither the solo nor the 5-Scale tasks, however fast (rsprox 1875 tick 19669)`, (t) => {
    const scene = dreamOf(t, { team });
    scene.wake();
    kill(scene, { ticks: 200 });
    for (const client of scene.clients) {
      for (const task of ["Sleep Tight", "Terrible Parent", ...SOLO, ...FIVE]) assert.equal(has(client, task), false, task);
      for (const task of ["Perfect Nightmare", "A Long Trip"]) assert.ok(has(client, task), `${task}, whatever the team`);
    }
  });
}

test("the team is counted as she wakes: a partner who leaves mid-fight doesn't make the kill a solo one", (t) => {
  const scene = dreamOf(t, { team: 2 });
  scene.wake();
  units.Dream.leave(scene.clients[1].player);
  scene.until(() => scene.fight.players().length === 1);
  kill(scene);
  for (const task of ["Sleep Tight", "Terrible Parent", ...SOLO]) assert.equal(has(scene.clients[0], task), false, task);
  again(scene);
  kill(scene);
  assert.ok(has(scene.clients[0], "Sleep Tight"), "the next fight, begun alone, is");
});

/** Disturb on her sleeping body, its warning long dismissed: on the way into the dream from this tick. */
function disturb({ player }, body) {
  player.setAttribute(Common.SHURA_INTRO_ATTRIBUTE, true);
  player.setAttribute(Common.SKIP_WARNING_ATTRIBUTE, true);
  const clickType = body.getCurrentDefinition().getActions().indexOf("Disturb") + 1;
  assert.ok(PM.emitNpcInteraction({ player, npc: body, npcId: body.getId(), clickType, handled: false }));
}

for (const [waiting, late, before] of [[1, 1, 1], [1, 1, 3], [1, 4, 2], [4, 1, 2]]) {
  test(`${late} who set out ${before} tick${before > 1 ? "s" : ""} before she wakes ${late > 1 ? "are" : "is"} in the team of ${waiting + late}`, (t) => {
    const clients = Array.from({ length: waiting + late }, login);
    const body = Common.api.spawnNpc({ id: 9460, x: 3806, y: 9757, z: 1, wanderRadius: 0 });
    t.after(() => {
      Common.api.removeNpc(body);
      for (const { player } of clients) units.Dream.dreamOf(player)?.end();
      for (const { player } of clients) World.getPlayers().remove(player);
    });
    disturb(clients[0], body);
    for (let i = 0; i < 5; i++) World.process();
    const dream = units.Dream.dreamOf(clients[0].player);
    const scene = sceneOf(dream, clients);
    const { fight } = dream;
    assert.equal(fight.state, "waiting");
    for (const client of clients.slice(1, waiting)) disturb(client, body);
    const wakes = Math.max(...fight.events.map((event) => event.tick));
    scene.until(() => fight.tick === wakes - before);
    assert.equal(fight.state, "waiting");
    for (const client of clients.slice(waiting)) disturb(client, body);
    scene.until(() => fight.stage === "shield");
    assert.equal(fight.players().length, waiting + late, "all of them are in it");
    assert.equal(fight.teamSize, waiting + late);
    kill(scene, { ticks: 300 });
    for (const client of clients) {
      for (const task of ["Sleep Tight", "Terrible Parent", ...SOLO]) assert.equal(has(client, task), false, task);
      for (const task of FIVE) assert.equal(has(client, task), waiting + late === 5, task);
    }
  });
}

test("five who start it get the 5-Scale tasks though one dies on the way, and the one who died gets none", (t) => {
  const scene = dreamOf(t, { team: 5 });
  scene.wake();
  const [dead, ...rest] = [...scene.clients].reverse();
  dead.player.setHitpoints(0);
  dead.player.appendDeath();
  scene.until(() => !units.Dream.dreamOf(dead.player));
  kill(scene, { ticks: 340 });
  for (const client of rest) for (const task of FIVE) assert.ok(has(client, task), task);
  for (const task of [...FIVE, "Perfect Nightmare", "A Long Trip"]) assert.equal(has(dead, task), false, task);
});

for (const [ticks, earned] of [[599, 2], [600, 1], [749, 1], [750, 0]]) {
  test(`a kill of Phosani's Nightmare in ${ticks} ticks gives ${earned} of her speed tasks (7:30 and 6:00)`, (t) => {
    const scene = dreamOf(t, { phosani: true });
    scene.wake();
    kill(scene, { ticks });
    assert.deepEqual(PHOSANI.map((task) => has(scene.clients[0], task)), PHOSANI.map((_, i) => i < earned));
    for (const task of ["Sleep Tight", "Terrible Parent", "Perfect Nightmare", "A Long Trip", ...SOLO]) {
      assert.equal(has(scene.clients[0], task), false, `${task} is The Nightmare's`);
    }
  });
}

// ------------------------------------------------------------------ Can't Wake Up

test("Can't Wake Up comes with the fifth kill in one dream of Phosani's", (t) => {
  const scene = dreamOf(t, { phosani: true });
  scene.wake();
  for (let kills = 1; kills <= 5; kills++) {
    if (kills > 1) again(scene);
    kill(scene);
    assert.equal(has(scene.clients[0], "Can't Wake Up"), kills === 5, `after ${kills}`);
  }
});

test("Can't Wake Up starts over in a new dream, and The Nightmare's kills don't count for it", (t) => {
  const first = dreamOf(t, { phosani: true });
  const [client] = first.clients;
  first.wake();
  for (let kills = 1; kills <= 4; kills++) {
    if (kills > 1) again(first);
    kill(first);
  }
  units.Dream.leave(client.player);
  for (let i = 0; i < 20 && !first.dream.ended; i++) World.process();
  assert.ok(first.dream.ended, "they left, and the dream with them");
  const second = dreamOf(t, { phosani: true });
  second.dream.addPlayer(client.player);
  client.player.moveTo(second.dream.tile(Common.data.arena.arrival));
  client.player.setArea(second.dream.area);
  second.dream.area.enter(client.player);
  units.Dream.leave(second.clients[0].player);
  second.until(() => second.fight.players().length === 1);
  second.fight.playerArrived(client.player);
  second.wake();
  kill(second, { by: client });
  assert.equal(client.player.getAttribute(Common.PHOSANI_KILLS_ATTRIBUTE), 5, "a fifth kill");
  assert.equal(has(client, "Can't Wake Up"), false);
  for (let kills = 2; kills <= 5; kills++) {
    assert.equal(has(client, "Can't Wake Up"), false, `after ${kills - 1} in this dream`);
    again(second, client);
    kill(second, { by: client });
  }
  assert.ok(has(client, "Can't Wake Up"), "five in this one");

  const normal = dreamOf(t);
  normal.wake();
  for (let kills = 1; kills <= 5; kills++) {
    if (kills > 1) again(normal);
    kill(normal);
  }
  assert.equal(has(normal.clients[0], "Can't Wake Up"), false);
});

// ------------------------------------------------------------------ Perfect Nightmare

/** Her standard attack of one style (melee takes a target in her reach), landing on a high damage roll or on none. */
function attack(t, scene, style, target, roll = 0.95) {
  const chosen = t.mock.method(Math, "random", () => ({ melee: 0, magic: 0.4, ranged: 0.9 }[style]));
  units.Attacks.attack(scene.fight, target.player);
  chosen.mock.restore();
  const rolled = t.mock.method(Math, "random", () => roll);
  scene.run(Common.data.attacks[style].hitTicks + 1);
  rolled.mock.restore();
}

/** Beside her, on the side she faces them. */
function standBeside(scene, client) {
  const [x, y, z] = Common.data.arena.centre;
  client.player.moveTo(scene.dream.tile([x + 5, y + 2, z]));
  scene.run(1);
}

test("Perfect Nightmare: her attacks through the right prayer don't lose it, and the whole team gets it", (t) => {
  const scene = dreamOf(t, { team: 2 });
  scene.wake();
  for (const [style, name] of [["magic", "PROTECT_FROM_MAGIC"], ["ranged", "PROTECT_FROM_MISSILES"]]) {
    for (const client of scene.clients) pray(client, name);
    for (let i = 0; i < 3; i++) attack(t, scene, style, scene.clients[0]);
    scene.clients.forEach(heal);
  }
  kill(scene);
  for (const client of scene.clients) {
    assert.ok(has(client, "Perfect Nightmare"));
    assert.deepEqual(failures(client, "Perfect Nightmare"), []);
  }
});

for (const [style, wrong] of [["magic", "PROTECT_FROM_MISSILES"], ["ranged", "PROTECT_FROM_MAGIC"], ["melee", "PROTECT_FROM_MAGIC"], ["magic", null]]) {
  test(`Perfect Nightmare: her ${style} at ${wrong ? "the wrong" : "no"} prayer loses it for everyone, said once (rsprox 552, 555)`, (t) => {
    const scene = dreamOf(t, { team: 2 });
    scene.wake();
    const [target, other] = scene.clients;
    if (style === "melee") standBeside(scene, target);
    pray(other, { magic: "PROTECT_FROM_MAGIC", ranged: "PROTECT_FROM_MISSILES", melee: "PROTECT_FROM_MELEE" }[style]);
    if (wrong) pray(target, wrong);
    for (let i = 0; i < 2; i++) {
      attack(t, scene, style, target);
      assert.ok(target.player.getHitpoints() < 99, "it hurt");
      scene.clients.forEach(heal);
    }
    const reason = `${target.player.getDisplayName()} got hit by a ${style} attack off prayer.`;
    for (const client of scene.clients) assert.deepEqual(failures(client, "Perfect Nightmare"), [reason]);
    kill(scene);
    for (const client of scene.clients) assert.equal(has(client, "Perfect Nightmare"), false);
    again(scene);
    kill(scene);
    for (const client of scene.clients) assert.ok(has(client, "Perfect Nightmare"), "the next fight starts clean");
  });
}

for (const style of ["magic", "ranged", "melee"]) {
  test(`Perfect Nightmare: her ${style} off prayer loses it though it does no damage (rsprox 555 tick 417)`, (t) => {
    const scene = dreamOf(t);
    const [client] = scene.clients;
    scene.wake();
    if (style === "melee") standBeside(scene, client);
    attack(t, scene, style, client, 0);
    assert.equal(client.player.getHitpoints(), 99);
    assert.deepEqual(failures(client, "Perfect Nightmare"), [`${client.player.getDisplayName()} got hit by a ${style} attack off prayer.`]);
    kill(scene);
    assert.equal(has(client, "Perfect Nightmare"), false);
  });
}

/** One tick in which `action` is the player's click: the session hands it over in their own turn, after hers. */
function clickOn(t, scene, client, action) {
  const session = client.player.getSession();
  const packets = session.processPackets.bind(session);
  const turn = t.mock.method(session, "processPackets", () => {
    packets();
    action(client);
  });
  scene.run(1);
  assert.equal(turn.mock.callCount(), 1);
  turn.mock.restore();
}

/** Her animation for `style`, with the ticks up to the one before its shot run. */
function beforeShot(t, scene, style, target) {
  const chosen = t.mock.method(Math, "random", () => ({ magic: 0.4, ranged: 0.9 }[style]));
  units.Attacks.attack(scene.fight, target.player);
  chosen.mock.restore();
  scene.run(Common.data.attacks[style].projectileTicks - 1);
}

for (const [style, right] of [["magic", "PROTECT_FROM_MAGIC"], ["ranged", "PROTECT_FROM_MISSILES"]]) {
  test(`Perfect Nightmare: her ${style} is judged on the tick it leaves her, the tick before it lands (rsprox 552 tick 20640, 553 tick 670)`, (t) => {
    const scene = dreamOf(t);
    const [client] = scene.clients;
    scene.wake();
    pray(client, right);
    beforeShot(t, scene, style, client);
    scene.run(1);
    clickOn(t, scene, client, stopPraying);
    assert.deepEqual(failures(client, "Perfect Nightmare"), [], "a prayer dropped the tick after it left her doesn't lose it");
    beforeShot(t, scene, style, client);
    clickOn(t, scene, client, () => pray(client, right));
    scene.run(1);
    assert.deepEqual(failures(client, "Perfect Nightmare"), [], "nor does one put on as it left");
    beforeShot(t, scene, style, client);
    assert.deepEqual(failures(client, "Perfect Nightmare"), []);
    clickOn(t, scene, client, stopPraying);
    assert.equal(failures(client, "Perfect Nightmare").length, 1, "dropped on the tick it leaves, it does");
    clickOn(t, scene, client, () => pray(client, right));
    assert.equal(failures(client, "Perfect Nightmare").length, 1, "once, though it lands off prayer too");
    kill(scene);
    assert.equal(has(client, "Perfect Nightmare"), false, "and praying again as it lands doesn't mend it");
  });
}

for (const [style, right] of [["magic", "PROTECT_FROM_MAGIC"], ["ranged", "PROTECT_FROM_MISSILES"]]) {
  test(`Perfect Nightmare: prayers that run out on the tick her ${style} leaves her don't stop the hit, and lose it as it lands`, (t) => {
    const scene = dreamOf(t);
    const [client] = scene.clients;
    scene.wake();
    pray(client, right);
    beforeShot(t, scene, style, client);
    setPrayer(client, 0);
    assert.ok(client.player.getPrayerActive().some(Boolean), "still on as the shot's tick begins");
    scene.run(1);
    assert.equal(client.player.getPrayerActive().some(Boolean), false, "and off as it ends");
    assert.deepEqual(failures(client, "Perfect Nightmare"), [], "on as it left her");
    scene.run(1);
    assert.deepEqual(failures(client, "Perfect Nightmare"), [`${client.player.getDisplayName()} got hit by a ${style} attack off prayer.`]);
    kill(scene);
    assert.equal(has(client, "Perfect Nightmare"), false);
  });
}

for (const [style, right] of [["magic", "PROTECT_FROM_MAGIC"], ["ranged", "PROTECT_FROM_MISSILES"], ["melee", "PROTECT_FROM_MELEE"]]) {
  test(`Perfect Phosani's Nightmare: her ${style} off prayer loses it though it does no damage, and the right prayer keeps it (rsprox 554 tick 15721, 1156 tick 28767)`, (t) => {
    const scene = dreamOf(t, { phosani: true });
    const [client] = scene.clients;
    scene.wake();
    if (style === "melee") standBeside(scene, client);
    attack(t, scene, style, client, 0);
    assert.equal(client.player.getHitpoints(), 99);
    assert.deepEqual(failures(client, "Perfect Phosani's Nightmare"), [`You got hit by a ${style} attack off prayer.`]);
    kill(scene);
    assert.equal(has(client, "Perfect Phosani's Nightmare"), false);
    again(scene);
    if (style === "melee") standBeside(scene, client);
    pray(client, right);
    attack(t, scene, style, client);
    assert.equal(client.player.getHitpoints(), 99);
    stopPraying(client);
    kill(scene);
    assert.ok(has(client, "Perfect Phosani's Nightmare"), "the next fight, on prayer, is perfect");
  });
}

test("Perfect Nightmare: a volley at two off prayer names the one it is sent to first, once", (t) => {
  const scene = dreamOf(t, { team: 2 });
  scene.wake();
  const sent = [];
  const original = Common.projectile;
  t.mock.method(Common, "projectile", (area, from, to, ...rest) => {
    sent.push(scene.clients.find(({ player }) => to.equals?.(player.getLocation())));
    return original(area, from, to, ...rest);
  });
  beforeShot(t, scene, "magic", scene.clients[1]);
  scene.run(1);
  assert.equal(sent.length, 2);
  for (const client of scene.clients) assert.deepEqual(failures(client, "Perfect Nightmare"), [`${sent[0].player.getDisplayName()} got hit by a magic attack off prayer.`]);
});

test("Perfect Nightmare: the hit off prayer that kills a player loses it for the ones left", (t) => {
  const scene = dreamOf(t, { team: 2 });
  scene.wake();
  const [client, dead] = scene.clients;
  pray(client, "PROTECT_FROM_MAGIC");
  dead.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 5, false);
  attack(t, scene, "magic", dead);
  assert.equal(dead.player.getHitpoints(), 0);
  assert.deepEqual(failures(client, "Perfect Nightmare"), [`${dead.player.getDisplayName()} got hit by a magic attack off prayer.`]);
  heal(client);
  kill(scene);
  assert.equal(has(client, "Perfect Nightmare"), false);
});

test("Perfect Nightmare: under her curse the shuffled prayer is the right one, and the clicked one isn't", (t) => {
  const scene = dreamOf(t);
  const [client] = scene.clients;
  scene.wake();
  units.Specials.curse(scene.fight);
  scene.until(() => scene.fight.curse.has(client.player));
  pray(client, "PROTECT_FROM_MELEE");
  for (let i = 0; i < 3; i++) attack(t, scene, "magic", client);
  assert.deepEqual(failures(client, "Perfect Nightmare"), []);
  heal(client);
  pray(client, "PROTECT_FROM_MAGIC");
  attack(t, scene, "magic", client);
  assert.equal(failures(client, "Perfect Nightmare").length, 1);
});

/** What a special does to `victim`, who stands where it hurts. */
const FORBIDDEN = {
  "a rift": {
    reason: "got hit by a rift.",
    act(t, scene, victim) {
      units.Claws.start(scene.fight);
      const here = scene.dream.arenaTile(victim.player.getLocation());
      scene.fight.claws.at(-1).tiles = new Set([here.join(",")]);
      scene.run(Common.data.claws.hitTicks + 1);
    },
  },
  "her body as the claws come up": {
    reason: "got hit by standing under the Nightmare.",
    act(t, scene, victim) {
      units.Claws.start(scene.fight);
      scene.fight.claws.at(-1).tiles.clear();
      scene.run(Common.data.claws.hitTicks - 1);
      victim.player.moveTo(scene.fight.boss.getLocation().transform(2, 2));
      scene.run(2);
    },
  },
  "her corpse flowers": {
    reason: "got hit by a corpse flower.",
    act(t, scene, victim) {
      units.Flowers.start(scene.fight);
      const [cx, cy] = Common.data.flowers.cross;
      const quadrants = { ne: [4, 4], nw: [-4, 4], se: [4, -4], sw: [-4, -4] };
      scene.until(() => scene.fight.flowers?.safe);
      const [dx, dy] = quadrants[Object.keys(quadrants).find((name) => name !== scene.fight.flowers.safe)];
      for (const { player } of scene.clients) {
        const [sx, sy] = player === victim.player ? [dx, dy] : quadrants[scene.fight.flowers.safe];
        player.moveTo(scene.dream.tile([cx + sx, cy + sy, Common.data.arena.plane]));
      }
      const lost = () => ["Perfect Nightmare", "Perfect Phosani's Nightmare"].some((task) => failures(victim, task).length > 0);
      scene.until(() => !scene.fight.flowers || lost());
    },
  },
  "her surge": {
    reason: "got hit by the Nightmare's surge.",
    act(t, scene, victim) {
      const random = t.mock.method(Math, "random", () => 0);
      units.Surge.start(scene.fight);
      random.mock.restore();
      const { surge } = Common.data;
      scene.run(surge.jumpTicks);
      victim.player.moveTo(scene.fight.boss.getLocation().transform(2, 2));
      scene.run(surge.surgeTicks);
    },
  },
  "a parasite nobody cured": {
    reason: "got hit by an un-cured parasite.",
    act(t, scene, victim) {
      infect(t, scene, victim);
      scene.run(Common.data.parasite.burstTicks + 1);
    },
  },
  "her spores": {
    reason: "got infected.",
    act(t, scene, victim) {
      units.Spores.start(scene.fight);
      scene.until(() => scene.fight.spores?.armed);
      const [x, y] = scene.fight.spores.locs[0].__sporeTile;
      victim.player.moveTo(scene.dream.tile([x, y, Common.data.arena.plane]));
      scene.run(3);
    },
  },
};

/** Her parasite takes hold of `victim`. */
function infect(t, scene, victim) {
  const shuffled = t.mock.method(Common, "shuffled", (list) => [...list].sort((a, b) => (b === victim.player) - (a === victim.player)));
  units.Parasites.start(scene.fight);
  shuffled.mock.restore();
  scene.until(() => scene.fight.parasites.has(victim.player));
}

for (const [what, { reason, act }] of Object.entries(FORBIDDEN)) {
  test(`Perfect Nightmare: ${what} loses it for the whole team`, (t) => {
    const scene = dreamOf(t, { team: 2 });
    scene.wake();
    const [other, victim] = scene.clients;
    act(t, scene, victim);
    t.mock.restoreAll();
    const line = failures(victim, "Perfect Nightmare");
    assert.equal(line.length, 1, "said once");
    assert.ok(line[0].endsWith(reason), line[0]);
    assert.deepEqual(failures(other, "Perfect Nightmare"), line, "and to their partner");
    scene.clients.forEach(heal);
    for (const npc of [...scene.fight.minions]) strike(other, npc, 99);
    kill(scene, { by: other });
    for (const client of scene.clients) assert.equal(has(client, "Perfect Nightmare"), false);
  });
}

for (const [what, { reason, act }] of Object.entries(FORBIDDEN)) {
  test(`Perfect Phosani's Nightmare: ${what} loses it, and she says so once (rsprox 553 tick 2672, 554 tick 16507)`, (t) => {
    const scene = dreamOf(t, { phosani: true });
    scene.wake();
    const [client] = scene.clients;
    act(t, scene, client);
    t.mock.restoreAll();
    const line = failures(client, "Perfect Phosani's Nightmare");
    assert.deepEqual(line, [`You ${reason}`]);
    assert.deepEqual(failures(client, "Perfect Nightmare"), [], "The Nightmare's own task is not hers to lose");
    // Out of the flowers: a hit from among the wrong ones heals her.
    scene.until(() => !scene.fight.flowers, () => heal(client));
    heal(client);
    for (const npc of [...scene.fight.minions]) strike(client, npc, 99);
    kill(scene);
    assert.equal(has(client, "Perfect Phosani's Nightmare"), false);
    assert.equal(failures(client, "Perfect Phosani's Nightmare").length, 1);
  });
}

test("Perfect Phosani's Nightmare: her spores lose it as they infect, though the player attacks nothing until it wears off (rsprox 554 tick 16507)", (t) => {
  const scene = dreamOf(t, { phosani: true });
  scene.wake();
  const [client] = scene.clients;
  FORBIDDEN["her spores"].act(t, scene, client);
  const [x, y, z] = Common.data.arena.arrival;
  client.player.moveTo(scene.dream.tile([x + 3, y - 4, z]));
  // Out of the way of the rifts she opens meanwhile.
  scene.until(() => !scene.fight.drowsy.has(client.player), () => scene.fight.claws.forEach((run) => run.tiles.clear()));
  assert.equal(client.player.getHitpoints(), 99, "nothing hurt them");
  kill(scene);
  assert.equal(has(client, "Perfect Phosani's Nightmare"), false);
});

/** Every "You have failed" line of `client`'s, with the ticks from now it came after. */
function failuresByTick({ lines }, run, ticks) {
  const told = [];
  for (let tick = 0; tick <= ticks; tick++) {
    if (tick > 0) run(1);
    for (const line of lines.splice(0)) if (/^You have failed (Crush|I Would|Dreamland)/.test(line)) told.push([tick, line]);
  }
  return told;
}

test("Crush Hour: the hit that leaves a husk or a parasite alive says so, once a fight (rsprox 553 tick 2812, 554 tick 15706)", (t) => {
  for (const minion of ["Husk", "Parasite"]) {
    const scene = dreamOf(t, { phosani: true });
    scene.wake();
    const [client] = scene.clients;
    let targets;
    if (minion === "Husk") targets = husks(scene).pair;
    else {
      infect(t, scene, client);
      scene.until(() => [...scene.fight.minions].some((npc) => npc.__nightmareParasite), () => heal(client));
      targets = [...scene.fight.minions].filter((npc) => npc.__nightmareParasite);
    }
    heal(client);
    strike(client, targets[0], 1);
    assert.deepEqual(failuresByTick(client, scene.run, 2), [[1, `You have failed Crush Hour: You didn't kill a ${minion} in one hit.`]]);
    strike(client, targets, 1);
    assert.deepEqual(failuresByTick(client, scene.run, 2), [], "once");
    strike(client, targets, 99);
    kill(scene);
    assert.equal(has(client, "Crush Hour"), false);
    // The next fight in the dream says it again.
    again(scene);
    strike(client, husks(scene).pair, 1);
    assert.equal(failuresByTick(client, scene.run, 2).length, 1);
  }
});

test("I Would Simply React: the prayer her attack switches off is told of a tick later, once a fight (rsprox 553 tick 3132, 1156 tick 29251)", (t) => {
  const scene = dreamOf(t, { phosani: true });
  scene.wake();
  const [client] = scene.clients;
  scene.fight.phase = 3;
  const attack = () => {
    pray(client, "PROTECT_FROM_MAGIC");
    const chosen = t.mock.method(Math, "random", () => 0.4); // magic
    units.Attacks.attack(scene.fight, client.player);
    chosen.mock.restore();
    assert.equal(core.PrayerHandler.isActivated(client.player, core.PrayerHandler.PROTECT_FROM_MAGIC), false);
  };
  attack();
  assert.deepEqual(failuresByTick(client, scene.run, 3), [[1, "You have failed I Would Simply React: Phosani's Nightmare disabled your prayer."]]);
  attack();
  assert.deepEqual(failuresByTick(client, scene.run, 3), []);
});

/** Phosani's desperation, on the tick she takes the first sleepwalker in, which `first` is; `said` gives the failures since it began. */
function takenIn(t) {
  const scene = dreamOf(t, { phosani: true });
  scene.wake();
  const { fight, until } = scene;
  const [client] = scene.clients;
  // Below every tile they rise on, so that each arrives.
  const [x, y, z] = Common.data.arena.arrival;
  client.player.moveTo(scene.dream.tile([x, y - 7, z]));
  fight.phase = fight.phaseCount;
  fight.blastForm(true);
  until(() => fight.stage === "desperate", () => { for (const npc of fight.walkers) npc.setHitpoints(0); heal(client); });
  client.lines.length = 0;
  until(() => fight.walkers.length > 0, () => heal(client));
  const [first] = fight.walkers;
  until(() => !fight.walkers.includes(first), () => heal(client));
  return { scene, fight, client, first, said: () => client.lines.filter((line) => line.startsWith("You have failed")) };
}

test("Dreamland Express: a sleepwalker that reaches her in her desperation is told of as it is gone (rsprox 1156 tick 29583)", (t) => {
  const { scene, client, first, said } = takenIn(t);
  assert.deepEqual([said(), first.isRegistered()], [[], true], "taken in");
  scene.run(2);
  assert.deepEqual([said(), first.isRegistered()], [["You have failed Dreamland Express: A sleepwalker reached Phosani's Nightmare during her desperation phase."], false]);
  for (let i = 0; i < 12; i++) { heal(client); scene.run(1); }
  assert.equal(said().length, 1, "once");
});

test("Dreamland Express: she dies a tick after she takes one in, before its petals: nothing is said and it is earned (rsprox 553 ticks 3325-3326)", (t) => {
  for (const [after, lost] of [[0, false], [2, true]]) {
    const { scene, fight, client, said } = takenIn(t);
    for (let i = 0; i < after; i++) { heal(client); scene.run(1); }
    strike(client, fight.boss, 500);
    scene.run(1);
    assert.equal(fight.stage !== "desperate", true, "she falls");
    scene.until(() => fight.state === "slain", () => heal(client));
    assert.deepEqual([said().length, has(client, "Dreamland Express")], [lost ? 1 : 0, !lost], `killed ${after + 1} ticks after`);
  }
});

test("Perfect Nightmare: a mistake by someone who then leaves still loses it", (t) => {
  const scene = dreamOf(t, { team: 2 });
  scene.wake();
  FORBIDDEN["her spores"].act(t, scene, scene.clients[1]);
  units.Dream.leave(scene.clients[1].player);
  scene.until(() => scene.fight.players().length === 1);
  kill(scene);
  assert.equal(failures(scene.clients[0], "Perfect Nightmare").length, 1);
  assert.equal(has(scene.clients[0], "Perfect Nightmare"), false);
});

test("Perfect Nightmare: a cured parasite, its shots, husks off prayer and her blast are allowed (rsprox 553 ticks 1771-1978, 2382)", (t) => {
  const scene = dreamOf(t);
  const [client] = scene.clients;
  scene.wake();
  infect(t, scene, client);
  units.Parasites.weaken(scene.fight, client.player);
  scene.run(Common.data.parasite.weakBurstTicks);
  let taken = 99 - client.player.getHitpoints();
  assert.ok(taken > 0, "the weakened parasite bit");
  for (let i = 0; i < 60 && client.player.getHitpoints() === 99 - taken; i++) scene.run();
  assert.ok(client.player.getHitpoints() < 99 - taken, "and shot them, off prayer");
  strike(client, [...scene.fight.minions], 99);
  scene.until(() => scene.fight.minions.size === 0);
  heal(client);
  units.Husks.start(scene.fight);
  scene.until(() => scene.fight.frozen.has(client.player));
  for (let i = 0; i < 40 && client.player.getHitpoints() === 99; i++) scene.run();
  assert.ok(client.player.getHitpoints() < 99, "a husk hit them, off prayer");
  heal(client);
  strike(client, scene.fight.frozen.get(client.player), 99);
  scene.until(() => scene.fight.frozen.size === 0);
  kill(scene);
  assert.deepEqual(failures(client, "Perfect Nightmare"), []);
  assert.ok(has(client, "Perfect Nightmare"));
});

test("Perfect Nightmare: what happens once she is dying, or to a player who is, doesn't lose it", (t) => {
  const scene = dreamOf(t, { team: 2 });
  scene.wake();
  const [client, dead] = scene.clients;
  dead.player.setHitpoints(0);
  dead.player.appendDeath();
  units.Claws.start(scene.fight);
  scene.fight.claws.at(-1).at = scene.fight.tick + 1;
  scene.fight.claws.at(-1).tiles = new Set([scene.dream.arenaTile(dead.player.getLocation()).join(",")]);
  scene.run(1);
  assert.ok(units.Dream.dreamOf(dead.player), "still lying there");
  assert.equal(scene.fight.claws.length, 0, "the claws have come up");
  assert.deepEqual(failures(client, "Perfect Nightmare"), []);
  scene.until(() => !units.Dream.dreamOf(dead.player));
  scene.fight.dying();
  units.Specials.makeDrowsy(scene.fight, client.player);
  scene.until(() => scene.fight.state === "slain");
  assert.ok(has(client, "Perfect Nightmare"));
});

// ------------------------------------------------------------------ A Long Trip

test("A Long Trip: a kill without a prayer point lost gives it to the whole team", (t) => {
  const scene = dreamOf(t, { team: 3 });
  scene.wake();
  kill(scene);
  for (const client of scene.clients) {
    assert.ok(has(client, "A Long Trip"));
    assert.deepEqual(failures(client, "A Long Trip"), []);
  }
});

test("A Long Trip: one point drained by one player's prayer loses it for all, and points put back don't mend it", (t) => {
  const scene = dreamOf(t, { team: 2 });
  scene.wake();
  const [praying, other] = scene.clients;
  pray(praying, "PROTECT_FROM_MELEE");
  scene.until(() => prayer(praying) < 99);
  stopPraying(praying);
  const line = [`${praying.player.getDisplayName()} was the first to lose a prayer point.`];
  assert.deepEqual(failures(praying, "A Long Trip"), [], "nothing is said on the tick the point goes");
  scene.run(1);
  assert.deepEqual(failures(praying, "A Long Trip"), line, "but on the next (rsprox 552 ticks 20530-20531)");
  assert.deepEqual(failures(other, "A Long Trip"), line);
  setPrayer(praying, 99);
  pray(other, "PROTECT_FROM_MELEE");
  scene.until(() => prayer(other) < 99);
  stopPraying(other);
  scene.run(2);
  assert.deepEqual(failures(other, "A Long Trip"), line, "only the first is named");
  kill(scene);
  for (const client of scene.clients) assert.equal(has(client, "A Long Trip"), false);
});

test("A Long Trip: points lost before she wakes are free (rsprox 553 ticks 76-85), and so are those after she dies", (t) => {
  const scene = dreamOf(t);
  const [client] = scene.clients;
  scene.fight.playerArrived(client.player);
  scene.run(2);
  pray(client, "PROTECT_FROM_MELEE");
  scene.until(() => prayer(client) < 97);
  assert.equal(scene.fight.state, "waiting", "she still sleeps");
  stopPraying(client);
  scene.until(() => scene.fight.stage === "shield");
  assert.deepEqual(failures(client, "A Long Trip"), []);
  scene.fight.dying();
  pray(client, "PROTECT_FROM_MELEE");
  const points = prayer(client);
  scene.until(() => scene.fight.state === "slain");
  assert.ok(prayer(client) < points, "points lost as she died");
  stopPraying(client);
  assert.ok(has(client, "A Long Trip"));
});

test("A Long Trip: a point lost after she wakes and before her first form loses it", (t) => {
  const scene = dreamOf(t);
  const [client] = scene.clients;
  scene.fight.playerArrived(client.player);
  scene.until(() => scene.fight.state === "fighting");
  assert.notEqual(scene.fight.stage, "shield");
  pray(client, "PROTECT_FROM_MELEE");
  scene.until(() => prayer(client) < 99);
  assert.notEqual(scene.fight.stage, "shield", "she hasn't taken her first form");
  scene.run(1);
  assert.equal(failures(client, "A Long Trip").length, 1);
});

test("A Long Trip: a death that takes boosted points with it doesn't lose it for the ones left", (t) => {
  const scene = dreamOf(t, { team: 2 });
  scene.wake();
  const [client, dead] = scene.clients;
  setPrayer(dead, 103);
  dead.player.setHitpoints(0);
  scene.until(() => !units.Dream.dreamOf(dead.player));
  assert.equal(prayer(dead), 99);
  assert.deepEqual(failures(client, "A Long Trip"), []);
  kill(scene);
  assert.ok(has(client, "A Long Trip"));
});

test("A Long Trip: a thrall's prayer cost doesn't lose it (Wiki, A Long Trip), but a drain on another tick does", (t) => {
  const scene = dreamOf(t);
  const [client] = scene.clients;
  const { player } = client;
  scene.wake();
  player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false).setCurrentLevel(core.Skill.MAGIC, 99, false);
  player.setSpellbook(MagicSpellbook.ARCEUUS);
  const { ItemIdentifiers, Item } = core;
  for (const [name, amount] of [["BOOK_OF_THE_DEAD", 1], ["BLOOD_RUNE", 100], ["FIRE_RUNE", 100], ["COSMIC_RUNE", 100]]) {
    player.getInventory().addItem(new Item(ItemIdentifiers[name], amount));
  }
  assert.ok(ArceuusSpells.handleSpell(player, "resurrect greater ghost"));
  scene.until(() => prayer(client) < 99);
  assert.equal(prayer(client), 93, "a greater thrall takes six points");
  scene.run(2);
  assert.deepEqual(failures(client, "A Long Trip"), []);
  pray(client, "PROTECT_FROM_MELEE");
  scene.until(() => prayer(client) < 93);
  scene.run(1);
  assert.equal(failures(client, "A Long Trip").length, 1);
});

test("A Long Trip: a point drained on the thrall's own tick is not part of its cost", (t) => {
  const scene = dreamOf(t);
  const [client] = scene.clients;
  scene.wake();
  const cycle = t.mock.method(World, "getProcessCycle", () => 5_000_000); // both on one tick
  Common.api.emitCustomEvent("magic:thrall-summoned", { player: client.player, npcId: -1 });
  setPrayer(client, 93);
  setPrayer(client, 92);
  cycle.mock.restore();
  scene.run(1);
  assert.equal(failures(client, "A Long Trip").length, 1);
});

// ------------------------------------------------------------------ thralls

/** Magic 99, the Arceuus book, and the book and runes for any greater thrall. */
function readyThralls({ player }) {
  player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false).setCurrentLevel(core.Skill.MAGIC, 99, false);
  player.setSpellbook(MagicSpellbook.ARCEUUS);
  const { ItemIdentifiers, Item } = core;
  for (const [name, amount] of [["BOOK_OF_THE_DEAD", 1], ["BLOOD_RUNE", 100], ["FIRE_RUNE", 100], ["COSMIC_RUNE", 100]]) {
    player.getInventory().addItem(new Item(ItemIdentifiers[name], amount));
  }
}

test("Crush Hour: a thrall's hit that leaves a husk alive loses it (Wiki)", (t) => {
  const scene = dreamOf(t, { phosani: true });
  const [client] = scene.clients;
  scene.wake();
  readyThralls(client);
  assert.ok(ArceuusSpells.handleSpell(client.player, "resurrect greater ghost"));
  scene.run(6);
  const [husk, other] = husks(scene).pair;
  const full = husk.getHitpoints();
  const three = t.mock.method(core.Misc, "getRandom", () => 3);
  client.lines.length = 0;
  // A miss of the player's own draws the thrall and loses nothing.
  const miss = () => {
    const hit = new core.PendingHit(client.player, husk, Common.styleMethod("melee"), { damage: 0, rollAccuracy: false, experience: false });
    hit.isAccurate = () => false;
    core.CombatFactory.addPendingHit(hit);
  };
  scene.until(() => husk.getHitpoints() < full, () => { heal(client); miss(); }, 40);
  three.mock.restore();
  assert.equal(husk.getHitpoints(), full - 3);
  assert.deepEqual(client.lines.filter((line) => line.startsWith("You have failed Crush")), ["You have failed Crush Hour: You didn't kill a Husk in one hit."]);
  strike(client, [husk, other], 99);
  kill(scene);
  assert.equal(has(client, "Crush Hour"), false);
});

const breakShield = ({ fight, until }, client) => until(() => fight.stage === "totems", () => fight.stage === "shield" && strike(client, fight.boss, 500));

/** Damage queued on `npc` from now on, each as { rolled, hit }: the hit holds what it did once it has landed. */
function damageOn(t, npc) {
  const queue = npc.getCombat().getHitQueue(), { addPendingDamage } = queue, queued = [];
  t.mock.method(queue, "addPendingDamage", function (hits) {
    for (const hit of hits) queued.push({ rolled: hit.getDamage(), hit });
    return addPendingDamage.call(this, hits);
  });
  return queued;
}

for (const [kind, factor] of [["ghost", 2], ["skeleton", 1], ["zombie", 1]]) {
  test(`a greater ${kind} thrall's hits come off her shield and charge a totem${factor > 1 ? " twice as fast" : ""}`, (t) => {
    const scene = dreamOf(t);
    const [client] = scene.clients, { player } = client, { fight } = scene;
    scene.wake();
    readyThralls(client);
    assert.ok(ArceuusSpells.handleSpell(player, `resurrect greater ${kind}`));
    scene.run(6);
    const hits = t.mock.method(core.Misc, "getRandom", () => 3);
    /** The thrall's first hit on `npc`, which its owner keeps hitting for nothing. */
    const thrallHit = (npc, value) => {
      const before = value();
      scene.until(() => value() !== before, () => strike(client, npc, 0), 40);
      return Math.abs(value() - before);
    };
    assert.equal(thrallHit(fight.boss, () => fight.shield), 3, "her shield");
    assert.equal(fight.contribution.get(player).shield, 3, "it is their damage");
    breakShield(scene, client);
    const [totem] = fight.totems;
    assert.equal(thrallHit(totem.npc, () => totem.charge), 3 * factor, "a totem");
    hits.mock.restore();
  });
}

test("a skeletal thrall's shot charges a totem once though a ghostly one has replaced it before it lands", (t) => {
  const scene = dreamOf(t);
  const [client] = scene.clients, { player } = client, { fight } = scene;
  scene.wake();
  readyThralls(client);
  breakShield(scene, client);
  const { npc } = fight.totems[0];
  const at = npc.getLocation(), centre = fight.dream.tile(Common.data.arena.centre);
  // Eight tiles from it, towards the middle: the thrall walks into its reach, 6, and shoots from there.
  const towards = (from, to) => (to > from ? npc.getSize() - 1 + 8 : -8);
  player.moveTo(at.transform(towards(at.getX(), centre.getX()), towards(at.getY(), centre.getY())));
  const attacks = [];
  PM.createApi("nightmare-recast-test").onCustomEvent("magic:thrall-attack", ({ player: owner, thrall, target }) => {
    if (owner === player) attacks.push({ tick: fight.tick, id: thrall.getId(), tiles: thrall.calculateDistance(target) });
  });
  const shots = damageOn(t, npc);
  const hits = t.mock.method(core.Misc, "getRandom", (most) => (most === 3 ? 3 : 0));
  const keepHitting = () => strike(client, npc, 0);
  assert.ok(ArceuusSpells.handleSpell(player, "resurrect greater skeleton"));
  scene.until(() => attacks.length > 0, keepHitting, 40);
  assert.equal(attacks[0].tiles, 6);
  player.setAttribute("arceuus:thrall-until", 0); // the 10 seconds between casts have passed
  assert.ok(ArceuusSpells.handleSpell(player, "resurrect greater ghost"));
  const thrallShots = () => shots.filter(({ hit }) => hit.getOrigin() === "thrall");
  scene.until(() => thrallShots().length > 0, keepHitting, 20);
  assert.notEqual(attacks.at(-1).id, attacks[0].id, "the ghostly thrall attacks as the skeletal one's shot lands");
  scene.until(() => thrallShots().length > 1, keepHitting, 20);
  scene.run(1);
  assert.deepEqual(thrallShots().map(({ rolled, hit }) => [rolled, hit.getDamage()]), [[3, 3], [3, 6]]);
  hits.mock.restore();
});

test("a Leagues Guardian's melee charges a totem once beside a ghostly thrall that has attacked", (t) => {
  const Guardian = require("../plugins/modes/leaguerelics/Guardian.LeagueRelics");
  const scene = dreamOf(t);
  const [client] = scene.clients, { player } = client, { fight } = scene;
  t.after(() => Guardian.dismiss(player));
  scene.wake();
  readyThralls(client);
  breakShield(scene, client);
  const [{ npc }] = fight.totems;
  player.moveTo(npc.getLocation().transform(-1, 1));
  const damage = damageOn(t, npc);
  assert.ok(ArceuusSpells.handleSpell(player, "resurrect greater ghost"));
  const thrall = () => damage.filter(({ rolled, hit }) => hit.getOrigin() === "thrall" && rolled > 0 && rolled <= 3);
  scene.until(() => thrall().length > 0, () => strike(client, npc, 0), 80);
  assert.ok(Guardian.summon(player));
  player.getCombat().attack(npc);
  const guardian = () => damage.filter(({ rolled, hit }) => hit.getOrigin() === "thrall" && rolled >= 5); // 5 to 13
  scene.until(() => guardian().length > 1, () => strike(client, npc, 0), 80);
  scene.run(1);
  assert.equal(Guardian.guardians.get(player).style, "melee", "what a totem is weakest to");
  for (const { rolled, hit } of guardian()) assert.equal(hit.getDamage(), rolled);
  for (const { rolled, hit } of thrall()) assert.equal(hit.getDamage(), rolled * 2, "the thrall's own is magic");
});

test("a Demonic Pacts Minion's hits come off her shield and charge a totem (Wiki: also where thralls can't hurt)", (t) => {
  const Minion = require("../plugins/modes/leaguerelics/Minion.LeagueRelics");
  const scene = dreamOf(t);
  const [client] = scene.clients, { player } = client, { fight } = scene;
  t.after(() => Minion.dismiss(player));
  scene.wake();
  Minion.summon(player);
  const minionsHit = (npc) => {
    player.moveTo(npc.getLocation().transform(-1, 1));
    const damage = damageOn(t, npc);
    const own = t.mock.method(core.CombatFactory, "addPendingHit", () => {}); // the player's own swings
    scene.until(() => damage.some(({ rolled }) => rolled > 0), () => player.getCombat().attack(npc), 60);
    scene.run(1);
    own.mock.restore();
    player.getCombat().reset();
    scene.run(3);
    return damage.reduce((sum, { rolled }) => sum + rolled, 0);
  };
  const dealt = minionsHit(fight.boss);
  assert.ok(dealt >= 3);
  assert.equal(fight.shieldMax - fight.shield, dealt, "her shield");
  assert.equal(fight.contribution.get(player).shield, dealt, "it is its owner's damage");
  breakShield(scene, client);
  const [totem] = fight.totems;
  const charged = minionsHit(totem.npc);
  assert.ok(charged >= 3);
  assert.equal(totem.charge, charged, "a totem, once: its melee is no magic");
});

// ------------------------------------------------------------------ Terrible Parent

/** A weakened parasite heals her `heals` times, `amount` at a time, on a shield with `missing` gone. */
function parasiteHeals(t, scene, { heals, amount, missing = 1000 }) {
  const { fight } = scene;
  const [client] = scene.clients;
  strike(client, fight.boss, missing);
  scene.run(2);
  assert.equal(fight.shieldMax - fight.shield, missing);
  infect(t, scene, client);
  units.Parasites.weaken(fight, client.player);
  const random = t.mock.method(Common, "randomInt", (min, max) => (min === Common.data.parasite.heal.amount[0] ? amount : max));
  const before = fight.shield;
  let healed = 0;
  let last = before;
  for (let i = 0; i < 100 && healed < heals; i++) {
    scene.run();
    if (fight.shield > last) healed++;
    last = fight.shield;
  }
  random.mock.restore();
  for (const npc of fight.minions) strike(client, npc, 99);
  scene.until(() => fight.minions.size === 0);
  heal(client);
  return fight.shield - before;
}

test("Terrible Parent: no parasites, or a hundred healed by them, still gives it", (t) => {
  const scene = dreamOf(t);
  scene.wake();
  assert.equal(parasiteHeals(t, scene, { heals: 2, amount: 50 }), 100);
  kill(scene);
  assert.ok(has(scene.clients[0], "Terrible Parent"));
});

test("Terrible Parent: more than a hundred healed loses it, and the next fight starts from nothing", (t) => {
  const scene = dreamOf(t);
  scene.wake();
  assert.ok(parasiteHeals(t, scene, { heals: 3, amount: 34 }) > 100);
  kill(scene);
  assert.equal(has(scene.clients[0], "Terrible Parent"), false);
  again(scene);
  kill(scene);
  assert.ok(has(scene.clients[0], "Terrible Parent"));
});

test("Terrible Parent: only what her shield took back counts, not what went over its full", (t) => {
  const scene = dreamOf(t);
  scene.wake();
  assert.equal(parasiteHeals(t, scene, { heals: 1, amount: 50, missing: 20 }), 20);
  assert.equal(scene.fight.shield, scene.fight.shieldMax);
  assert.ok(parasiteHeals(t, scene, { heals: 1, amount: 50, missing: 60 }) <= 60);
  kill(scene);
  assert.ok(has(scene.clients[0], "Terrible Parent"), "70 in all, of 100 thrown");
});

test("Terrible Parent: what her corpse flowers give back isn't the parasites'", (t) => {
  const scene = dreamOf(t);
  const [client] = scene.clients;
  scene.wake();
  strike(client, scene.fight.boss, 1000);
  scene.run(2);
  const before = scene.fight.shield;
  FORBIDDEN["her corpse flowers"].act(t, scene, client);
  scene.until(() => !scene.fight.flowers, () => heal(client));
  assert.ok(scene.fight.shield - before > 100, "they healed her for more than a hundred");
  heal(client);
  kill(scene);
  assert.ok(has(client, "Terrible Parent"));
});

// ------------------------------------------------------------------ Explosion!

/** Her husks hold the first player; the pair. */
function husks(scene) {
  units.Husks.start(scene.fight);
  scene.until(() => scene.fight.frozen.size > 0);
  const [[held, pair]] = scene.fight.frozen;
  return { held: scene.clients.find(({ player }) => player === held), pair };
}

test("Explosion!: two husks killed on one tick give it at once, to who killed them (rsprox 1875 tick 14640)", (t) => {
  const scene = dreamOf(t, { team: 2 });
  scene.wake();
  const { held, pair } = husks(scene);
  const other = scene.clients.find((client) => client !== held);
  strike(other, pair, 99);
  scene.run(1);
  assert.ok(pair.every((npc) => npc.getHitpoints() <= 0));
  assert.ok(has(other, "Explosion!"), "in the middle of the fight");
  assert.equal(has(held, "Explosion!"), false);
});

test("Explosion!: husks killed a tick apart, or one each by two players, don't give it", (t) => {
  const scene = dreamOf(t, { team: 2 });
  scene.wake();
  const apart = husks(scene);
  strike(apart.held, apart.pair[0], 99);
  scene.run(1);
  strike(apart.held, apart.pair[1], 99);
  scene.until(() => scene.fight.frozen.size === 0);
  const shared = husks(scene);
  strike(scene.clients[0], shared.pair[0], 99);
  strike(scene.clients[1], shared.pair[1], 99);
  scene.run(1);
  assert.ok(shared.pair.every((npc) => npc.getHitpoints() <= 0));
  for (const client of scene.clients) assert.equal(has(client, "Explosion!"), false);
  scene.until(() => scene.fight.frozen.size === 0);
  strike(scene.clients[0], husks(scene).pair, 99);
  scene.run(1);
  assert.ok(has(scene.clients[0], "Explosion!"), "the next pair together does");
});

test("Explosion!: the one whose hits kill both gets it, though a teammate hurt one of them more, or hits it after", (t) => {
  const scene = dreamOf(t, { team: 2 });
  scene.wake();
  const [killer, other] = scene.clients;
  const { pair } = husks(scene);
  strike(other, pair[0], pair[0].getHitpoints() - 2);
  scene.run(1);
  assert.equal(pair[0].getHitpoints(), 2);
  strike(killer, pair, 99);
  strike(other, pair[0], 1);
  scene.run(1);
  assert.ok(pair.every((npc) => npc.getHitpoints() <= 0));
  assert.ok(has(killer, "Explosion!"));
  assert.equal(has(other, "Explosion!"), false);
});

test("Explosion!: Phosani's husks don't count (Wiki, Explosion!)", (t) => {
  const scene = dreamOf(t, { phosani: true });
  scene.wake();
  const { held, pair } = husks(scene);
  strike(held, pair, 99);
  scene.run(1);
  assert.ok(pair.every((npc) => npc.getHitpoints() <= 0));
  assert.equal(has(held, "Explosion!"), false);
});
