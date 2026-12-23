// Run after `yarn build`: node --test tests/ds2-fleet-login.test.cjs
//
// Where the next login puts a player who left one of Dragon Slayer II's private areas or Tamayu's hunt: only one saved
// inside is moved back outside it. Real Player and PlayerSession, the real plugins, cache and map; every tick is
// World.process and the ways in are the quests' own.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, mock, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { S } = require("../plugins/quests/Progress.DragonSlayerII");

const RESPAWN = [3222, 3218, 0], VARROCK = [3213, 3424, 0], TORFINN = [2640, 3697, 0];
const MINE = [2845, 3040, 0], AT_TAMAYU = [2845, 3041, 0], HUNT = [2520, 4568, 0];
let core, quests, torfinn, next = 0;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  const world = require("../dist/game/definition/WorldDefinition"), read = world.readWorldConfig;
  const noAdmin = mock.method(world, "readWorldConfig", (...args) => {
    const config = read(...args);
    return { ...config, plugins: { ...config.plugins, WorldAdmin: false } };
  });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  noAdmin.mock.restore();
  core = PM.getCoreApi();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  quests = require("../plugins/quests/QuestRuntime").getRegisteredQuests();
  torfinn = PM.createApi("Ds2FleetLogin").spawnNpc({ id: 7504, x: TORFINN[0], y: TORFINN[1], z: 0, wanderRadius: 0 });
});
after(() => PM.emitServerShutdown({}));

const tile = (p) => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
const areaOf = (p) => p.getPrivateArea()?.constructor.name;
const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };
const setStage = (p, key, stage) => quests.find((quest) => quest.key === key).setStage(p, stage);
const click = (p, objectId, [x, y, z]) => PM.emitObjectInteraction({
  player: p, object: new core.GameObject(objectId, new core.Location(x, y, z), 10, 0, null), objectId, clickType: 1, location: { x, y, z }, handled: false,
});

function actor(t, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), player = new Player(session);
  session.setPlayer(player);
  player.setUsername(`ds2f${next++}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...at));
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setHitpoints(99);
  core.World.getPlayers().add(player);
  player.setNeedsPlacement(false);
  t.after(() => {
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    else PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
  });
  return player;
}

function die(player) {
  PM.emitCustomEvent("gravestones:met-death", { player });
  player.setHitpoints(1);
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(5, core.HitMask.RED)]);
  for (let i = 0; i < 8 && player.getHitpoints() > 0; i++) ticks(1);
  assert.equal(player.getHitpoints(), 0, "dying");
}

function logout(player) {
  player.requestLogout();
  for (let i = 0; i < 40 && player.isRegistered(); i++) ticks(1);
  assert.equal(player.isRegistered(), false, "out of the world");
}

const login = (player) => PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });

/** Somewhere else entirely, for long enough that the area has let them go. */
function travel(player) {
  player.moveTo(new core.Location(...VARROCK));
  ticks(3);
}

// ------------------------------------------------------------------ Dragon Slayer II

/** "I'm ready" to Torfinn at the first fight, and his Talk-to once Galvek is next. */
const FIGHTS = {
  fleet: (player) => {
    setStage(player, "dragon_slayer_ii", S.FLEET);
    PM.emitCustomEvent("npc-dialogue:action", { player, stepId: "lXAPbM" });
  },
  Galvek: (player) => {
    setStage(player, "dragon_slayer_ii", S.GALVEK);
    PM.emitNpcInteraction({ player, npc: torfinn, npcId: 7504, clickType: 1, handled: false });
  },
};

for (const [name, enter] of Object.entries(FIGHTS)) {
  const aboard = (t) => {
    const player = actor(t, TORFINN);
    enter(player);
    ticks(2);
    assert.equal(areaOf(player), "DragonSlayerIIArea");
    return player;
  };

  test(`Dragon Slayer II, ${name}: after a death there, a login somewhere else stays there`, (t) => {
    const player = aboard(t);
    die(player);
    ticks(12);
    assert.deepEqual(tile(player), RESPAWN);
    travel(player);
    logout(player);
    login(player);
    assert.deepEqual(tile(player), VARROCK);
  });

  test(`Dragon Slayer II, ${name}: a death with the connection lost logs in at the respawn`, (t) => {
    const player = aboard(t);
    die(player);
    logout(player);
    login(player);
    assert.deepEqual(tile(player), RESPAWN);
  });

  test(`Dragon Slayer II, ${name}: after teleporting out, a login somewhere else stays there`, (t) => {
    const player = aboard(t);
    travel(player);
    logout(player);
    login(player);
    assert.deepEqual(tile(player), VARROCK);
  });

  test(`Dragon Slayer II, ${name}: a logout aboard logs in beside Torfinn, who takes them back`, (t) => {
    const player = aboard(t);
    logout(player);
    login(player);
    assert.deepEqual(tile(player), TORFINN);
    enter(player);
    assert.equal(areaOf(player), "DragonSlayerIIArea");
  });
}

const COPIES = [
  ["the Karamjan temple", [2943, 2894, 0], [2942, 2892, 0], "DragonSlayerIIKaramjaArea", null],
  ["the Ungael laboratory", [2248, 4077, 0], [2248, 4077, 0], "DragonSlayerIIUngaelLabArea", "dragon-slayer-ii:vorkath-defeated"],
  ["the Shayzien Crypts", [1483, 3548, 0], [1483, 3548, 0], "DragonSlayerIIKourendCryptArea", "dragon-slayer-ii:kourend-crypt-ready"],
];
for (const [name, entrance, exit, area, needs] of COPIES) {
  const inside = (t) => {
    const O = core.ObjectIdentifiers;
    const id = { DragonSlayerIIKaramjaArea: O.CAVE_63, DragonSlayerIIUngaelLabArea: O.CAVE_62, DragonSlayerIIKourendCryptArea: O.CRYPT_ENTRANCE }[area];
    const player = actor(t, entrance);
    setStage(player, "dragon_slayer_ii", S.KEYS);
    if (needs) player.setAttribute(needs, true);
    assert.equal(click(player, id, entrance), true);
    ticks(1);
    assert.equal(areaOf(player), area);
    return player;
  };

  test(`Dragon Slayer II, ${name}: after teleporting out, a login somewhere else stays there`, (t) => {
    const player = inside(t);
    travel(player);
    logout(player);
    login(player);
    assert.deepEqual(tile(player), VARROCK);
  });

  test(`Dragon Slayer II, ${name}: a logout inside logs in at the way in`, (t) => {
    const player = inside(t);
    logout(player);
    login(player);
    assert.deepEqual(tile(player), exit);
  });
}

// ------------------------------------------------------------------ Tai Bwo Wannai Trio

/** "Lead the way.", continued: the hunt. */
function watch(t) {
  const player = actor(t, MINE);
  setStage(player, "tai_bwo_wannai_trio", 3);
  const event = { player, stepId: "cMkbX1", npc: null };
  PM.emitCustomEvent("npc-dialogue:action", event);
  let back = false;
  event.wait(() => { back = true; });
  ticks(3);
  assert.deepEqual(tile(player), HUNT);
  return { player, isBack: () => back };
}

test("Tamayu's hunt: a logout during it is saved where the player set off from", (t) => {
  const { player, isBack } = watch(t);
  logout(player);
  assert.deepEqual(tile(player), MINE);
  login(player);
  assert.deepEqual(tile(player), MINE);
  assert.equal(isBack(), false, "not watched to the end");
});

test("Tamayu's hunt: a death with the connection lost is saved at the respawn", (t) => {
  const { player } = watch(t);
  die(player);
  logout(player);
  assert.deepEqual(tile(player), RESPAWN);
});

test("Tamayu's hunt: a player already saved in the arena logs in beside Tamayu", (t) => {
  const player = actor(t, HUNT);
  login(player);
  assert.deepEqual(tile(player), AT_TAMAYU);
  assert.equal(core.RegionManager.blocked(player.getLocation(), null), false);
});
