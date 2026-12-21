// Run after `yarn build`: node --test tests/boss-scene-payouts.test.cjs
// The Nightmare, Phosani's Nightmare and Nex reward everyone present when the boss dies (Wiki, The Nightmare,
// 14 April 2021: drops "factor in the total contribution that is present when the boss dies"), although
// the reward itself comes as her death scene ends. Real engine: every plugin loaded, real Players in the
// world, a real dream or private chamber, and the fight's own tick task; only the network is stubbed.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const NightmareCommon = require("../plugins/bosses/nightmare/Common.Nightmare");
const NexCommon = require("../plugins/bosses/nex/Common.Nex");

let core;
let Dream;
let NightmareFight;
let NightmareLoot;
let NexFight;
let NexInstance;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  Dream = require("../plugins/bosses/nightmare/Dream.Nightmare");
  NightmareFight = require("../plugins/bosses/nightmare/Fight.Nightmare");
  NightmareLoot = require("../plugins/bosses/nightmare/Loot.Nightmare");
  NexFight = require("../plugins/bosses/nex/Fight.Nex");
  NexInstance = require("../plugins/bosses/nex/Instance.Nex");
});
after(() => PM.emitServerShutdown({}));

const NIGHTMARE_PET = 24491;
let nextIndex = 14100;
let nextName = 0;

/** A player in the world: registered through the world's list, the network stubbed. */
function online(t, name = `scenepay${nextName++}`) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername(name);
  player.needsPlacement = false;
  assert.ok(core.World.getPlayers().add(player, false), "in the world");
  t.after(() => {
    if (core.World.getPlayers().contains?.(player) !== false) core.World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player);
  });
  return player;
}

/** What the kill handed out: rolls (npc-drops:roll), ground loot by owner, saves of players who have gone. */
function watch(t, common) {
  const rolls = [];
  const ground = [];
  const saves = [];
  const pets = new Set();
  const emit = common.api.emitCustomEvent.bind(common.api);
  t.mock.method(common.api, "emitCustomEvent", (name, payload) => {
    if (name === "npc-drops:roll-table" && pets.has(payload.player?.getUsername?.())) {
      emit(name, payload);
      payload.drops.push({ itemId: NIGHTMARE_PET, amount: 1 });
      return;
    }
    if (name === "npc-drops:roll") rolls.push({ name: payload.player.getUsername(), damagers: payload.damagers.map((p) => p.getUsername()) });
    if (name === "persistence:save") saves.push(payload.player);
    emit(name, payload);
  });
  const manager = common.api.getItemOnGroundManager();
  t.mock.method(manager, "registerLocation", (player, item, where) => {
    ground.push({ name: player.getUsername(), itemId: item.id ?? item.getId?.(), x: where.getX(), y: where.getY() });
  });
  return { rolls, ground, saves, pets };
}

const tick = (n = 1) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };

/** Out by a teleport: out of the area, still in the world. */
function teleportOut(area, player) {
  area.leave(player, false);
  player.setArea(null);
  player.setLocation(new core.Location(3222, 3218, 0));
}

/** Out by logging out: the area's logout leave, then out of the world's list. */
function logOut(area, player) {
  area.leave(player, true);
  player.setArea(null);
  core.World.getPlayers().remove(player);
}

// ------------------------------------------------------------------ The Nightmare and Phosani's

/** A dream mid-fight: `team` players, each having hurt her shield and the totems, as she dies. */
function nightmare(t, { phosani = false, team = 3 } = {}) {
  const dream = new Dream.Dream(phosani);
  t.after(() => dream.end());
  const fight = NightmareFight.open(dream);
  const players = [];
  const centre = NightmareCommon.data.arena.centre;
  for (let i = 0; i < team; i++) {
    const player = online(t);
    dream.addPlayer(player);
    player.setLocation(dream.tile([centre[0] + 3 + i, centre[1], centre[2]]));
    player.setArea(dream.area);
    dream.area.enter(player);
    NightmareLoot.credit(fight, player, "shield", 100 * (i + 1));
    NightmareLoot.credit(fight, player, "totems", 100 * (i + 1));
    players.push(player);
  }
  fight.state = "fighting";
  fight.teamSize = team;
  fight.startTick = 0;
  fight.tick = 100;
  return { dream, fight, players };
}

/** Ticks from her death to her reward: The Nightmare's 12, Phosani's 10 (nightmare.json kill and totems). */
const NIGHTMARE_DATA = require("../plugins/bosses/data/nightmare.json");
const NEX_DATA = require("../plugins/bosses/data/nex.json");
function nightmareScene(phosani) {
  const { kill, totems } = NIGHTMARE_DATA;
  const deathAt = phosani ? 1 : kill.deathTicks - totems.hitTicks;
  return deathAt + kill.lootTicks - kill.deathTicks;
}

const nightmareKills = (player, phosani) => player.getAttribute(phosani ? NightmareCommon.PHOSANI_KILLS_ATTRIBUTE : NightmareCommon.KILLS_ATTRIBUTE) ?? 0;

for (const phosani of [false, true]) {
  const boss = phosani ? "Phosani's Nightmare" : "The Nightmare";
  const scene = nightmareScene(phosani);
  const team = phosani ? 1 : 3;

  test(`${boss}: the reward comes ${scene} ticks after she dies, to everyone there`, (t) => {
    const watched = watch(t, NightmareCommon);
    const { fight, players } = nightmare(t, { phosani, team });
    fight.dying();
    tick(scene - 1);
    assert.equal(watched.rolls.length, 0, "nothing before the scene ends");
    tick(1);
    assert.deepEqual(watched.rolls.map((roll) => roll.name).sort(), players.map((p) => p.getUsername()).sort());
    for (const player of players) assert.equal(nightmareKills(player, phosani), 1, "the kill is counted");
    assert.equal(watched.saves.length, 0, "no one has gone: no extra save");
  });

  for (let leaveAt = 0; leaveAt < scene; leaveAt++) {
    test(`${boss}: a player who teleports out ${leaveAt} ticks into her death is still paid, on the tile they left`, (t) => {
      const watched = watch(t, NightmareCommon);
      const { dream, fight, players } = nightmare(t, { phosani, team });
      const gone = players[0];
      const tile = gone.getLocation().clone();
      fight.dying();
      tick(leaveAt);
      teleportOut(dream.area, gone);
      tick(scene - leaveAt);
      const names = players.map((p) => p.getUsername()).sort();
      assert.deepEqual(watched.rolls.map((roll) => roll.name).sort(), names, "one roll each, the one who left included");
      for (const roll of watched.rolls) assert.deepEqual([...roll.damagers].sort(), names, "the damage weighting counts everyone present at her death");
      assert.equal(nightmareKills(gone, phosani), 1, "their kill is counted");
      const theirs = watched.ground.filter((drop) => drop.name === gone.getUsername());
      assert.ok(theirs.length > 0, "their loot is on the floor as theirs");
      for (const drop of theirs) assert.deepEqual([drop.x, drop.y], [tile.getX(), tile.getY()], "on the tile they left");
    });
  }

  // Alone in the dream (Phosani's always), the logout ends it: the kill is paid as they leave the area, which the
  // logout does before it saves them. With others still there, it comes as her death ends, and their save is asked for.
  test(`${boss}: a player who logs out during her death is paid once, and their save takes it`, (t) => {
    const watched = watch(t, NightmareCommon);
    const { dream, fight, players } = nightmare(t, { phosani, team });
    const gone = players[players.length - 1];
    fight.dying();
    tick(2);
    const before = watched.rolls.length;
    logOut(dream.area, gone);
    if (team === 1) assert.equal(watched.rolls.length, before + 1, "paid as they leave, before the logout's save");
    tick(scene);
    assert.equal(watched.rolls.filter((roll) => roll.name === gone.getUsername()).length, 1, "one roll");
    assert.equal(nightmareKills(gone, phosani), 1, "the kill is on their character");
    if (team > 1) assert.ok(watched.saves.includes(gone), "their save is asked for");
  });

  test(`${boss}: a player who logs out and back in during her death is paid once`, (t) => {
    const watched = watch(t, NightmareCommon);
    const { dream, fight, players } = nightmare(t, { phosani, team });
    const gone = players[0];
    fight.dying();
    tick(1);
    logOut(dream.area, gone);
    tick(1);
    const back = online(t, gone.getUsername());
    tick(scene);
    assert.equal(watched.rolls.filter((roll) => roll.name === gone.getUsername()).length, 1, "one roll, not two");
    // Alone, they were paid as they left (their logout save carries it); otherwise on the new login.
    const [paid, other] = team === 1 ? [gone, back] : [back, gone];
    assert.equal(nightmareKills(paid, phosani), 1, "counted once");
    assert.equal(nightmareKills(other, phosani), 0, "not on the other object as well");
    assert.equal(watched.saves.length, 0, "no save of a stale object");
  });

  test(`${boss}: a player who dies during her death scene is still paid`, (t) => {
    const watched = watch(t, NightmareCommon);
    const { fight, players } = nightmare(t, { phosani, team });
    const dead = players[0];
    fight.dying();
    tick(1);
    dead.setHitpoints(0);
    dead.appendDeath();
    tick(scene + 8);
    assert.ok(!Dream.dreamOf(dead), "the death took them out of the dream");
    assert.equal(watched.rolls.filter((roll) => roll.name === dead.getUsername()).length, 1, "their roll");
    assert.equal(nightmareKills(dead, phosani), 1, "their kill is counted");
  });

  test(`${boss}: when the last player leaves during her death, the kill is paid as the dream ends`, (t) => {
    const watched = watch(t, NightmareCommon);
    const { dream, fight, players } = nightmare(t, { phosani, team });
    fight.dying();
    tick(2);
    for (const player of players) teleportOut(dream.area, player);
    assert.equal(dream.ended, true, "the dream is over");
    assert.equal(watched.rolls.length, players.length, "everyone's roll");
    for (const player of players) assert.equal(nightmareKills(player, phosani), 1);
    tick(scene);
    assert.equal(watched.rolls.length, players.length, "and only once");
  });
}

test("The Nightmare: a pet won by someone who logged out during her death is insured on their character, which is saved", (t) => {
  const watched = watch(t, NightmareCommon);
  const { dream, fight, players } = nightmare(t, { team: 2 });
  const gone = players[1];
  watched.pets.add(gone.getUsername());
  t.mock.method(Math, "random", () => 0); // the shared pet roll lands
  fight.dying();
  tick(1);
  logOut(dream.area, gone);
  tick(nightmareScene(false));
  assert.ok((gone.getAttribute("pets.owned") ?? []).includes(NIGHTMARE_PET), "insured, for Probita to return");
  assert.ok(watched.saves.includes(gone), "and saved");
});

// ------------------------------------------------------------------ Nex

/** A private chamber mid-fight: `team` players with damage on her, out of Wrath's reach, as she dies. */
function nex(t, team = 3) {
  const owner = online(t);
  const instance = new NexInstance.Instance(owner.getUsername());
  t.after(() => instance.end());
  const players = [owner];
  for (let i = 1; i < team; i++) players.push(online(t));
  const { box } = NexCommon.data.chamber;
  players.forEach((player, i) => {
    instance.addPlayer(player);
    player.setLocation(instance.tile([box.minX + 2 + i, box.minY + 2, 0]));
    player.setArea(instance.area);
    instance.area.enter(player);
  });
  const fight = NexFight.open(instance.arena());
  instance.fight = fight;
  assert.ok(fight.boss, "Nex is up");
  players.forEach((player, i) => fight.credit(player, 1000 * (i + 1)));
  fight.stage = "fighting";
  return { instance, fight, players };
}

const NEX_SCENE = () => NEX_DATA.wrath.damageTick;
const nexKills = (player) => player.getAttribute(NexCommon.KILLS_ATTRIBUTE) ?? 0;

test("Nex: the reward comes as Wrath lands, to everyone there", (t) => {
  const watched = watch(t, NexCommon);
  const { fight, players } = nex(t);
  fight.dying();
  tick(NEX_SCENE() - 1);
  assert.equal(watched.rolls.length, 0, "nothing before Wrath");
  tick(1);
  assert.deepEqual(watched.rolls.map((roll) => roll.name).sort(), players.map((p) => p.getUsername()).sort());
  for (const player of players) assert.equal(nexKills(player), 1);
});

for (let leaveAt = 0; leaveAt < NEX_DATA.wrath.damageTick; leaveAt++) {
  test(`Nex: a player who teleports out ${leaveAt} ticks into her death is still paid, and the shares stay as they were`, (t) => {
    const watched = watch(t, NexCommon);
    const { instance, fight, players } = nex(t);
    const gone = players[2];
    fight.dying();
    tick(leaveAt);
    teleportOut(instance.area, gone);
    tick(NEX_SCENE() - leaveAt);
    const names = players.map((p) => p.getUsername()).sort();
    assert.deepEqual(watched.rolls.map((roll) => roll.name).sort(), names, "one roll each, the one who left included");
    for (const roll of watched.rolls) assert.deepEqual([...roll.damagers].sort(), names, "everyone's damage still counts");
    assert.equal(nexKills(gone), 1, "their kill is counted");
    assert.ok(watched.ground.some((drop) => drop.name === gone.getUsername()), "their loot is under her, as theirs");
  });
}

test("Nex: a player who logs out and back in during her death is paid once, on the new login", (t) => {
  const watched = watch(t, NexCommon);
  const { instance, fight, players } = nex(t);
  const gone = players[1];
  fight.dying();
  tick(2);
  logOut(instance.area, gone);
  const back = online(t, gone.getUsername());
  tick(NEX_SCENE());
  assert.equal(watched.rolls.filter((roll) => roll.name === gone.getUsername()).length, 1, "one roll, not two");
  assert.equal(nexKills(back), 1, "counted on the new login");
  assert.equal(nexKills(gone), 0, "not on the old one as well");
});

test("Nex: a player who logs out during her death has it saved on their character", (t) => {
  const watched = watch(t, NexCommon);
  const { instance, fight, players } = nex(t);
  const gone = players[1];
  fight.dying();
  tick(3);
  logOut(instance.area, gone);
  tick(NEX_SCENE());
  assert.equal(nexKills(gone), 1);
  assert.ok(watched.saves.includes(gone), "their save is asked for");
});

test("Nex: a player who dies during her death scene is still paid", (t) => {
  const watched = watch(t, NexCommon);
  const { fight, players } = nex(t);
  const dead = players[1];
  fight.dying();
  tick(1);
  dead.setHitpoints(0);
  dead.appendDeath();
  tick(NEX_SCENE());
  assert.equal(watched.rolls.filter((roll) => roll.name === dead.getUsername()).length, 1, "their roll");
  assert.equal(nexKills(dead), 1, "their kill is counted");
});

test("Nex: someone who comes in after she died is not paid for her", (t) => {
  const watched = watch(t, NexCommon);
  const { instance, fight } = nex(t, 2);
  fight.dying();
  tick(1);
  const late = online(t);
  instance.addPlayer(late);
  const { box } = NexCommon.data.chamber;
  late.setLocation(instance.tile([box.maxX - 2, box.minY + 2, 0]));
  late.setArea(instance.area);
  instance.area.enter(late);
  tick(NEX_SCENE());
  assert.equal(watched.rolls.some((roll) => roll.name === late.getUsername()), false);
  assert.equal(nexKills(late), 0);
});

test("Nex: when everyone leaves the private chamber during her death, the kill is paid as it closes", (t) => {
  const watched = watch(t, NexCommon);
  const { instance, fight, players } = nex(t);
  fight.dying();
  tick(2);
  for (const player of players) teleportOut(instance.area, player);
  assert.equal(instance.ended, true, "the chamber is closed");
  assert.equal(watched.rolls.length, players.length, "everyone's roll");
  for (const player of players) assert.equal(nexKills(player), 1);
  tick(NEX_SCENE());
  assert.equal(watched.rolls.length, players.length, "and only once");
});
