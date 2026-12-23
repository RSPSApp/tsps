// Run after `yarn build`: node --test tests/quest-areas-death-while-disconnected.test.cjs
//
// Quests with their own fight areas and scenes: a player who dies there ends at their respawn, with the connection up or
// lost, and stays there at a later logout or login. A logout inside is still saved at the area's own exit.
// Real Player and PlayerSession, the real plugins, cache and map; every tick is World.process. The way into each area
// is hours into its quest, so `OPENERS` adds a line to the plugin's source that calls its own entry code (or, for a few,
// builds the area as that code does). Nothing else in the plugins is changed.
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const { before, after, mock, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";

const HOME = [3200, 3205, 0], RESPAWN = [3222, 3218, 0];
const WHIP = 4151, COINS = 995;
const open = {};

/** [plugin, the line it goes before, opener name, opener]. */
const OPENERS = [
  ["bmr/Bridge.TheBloodMoonRises.js", "  class BridgeArea", "bridge", "(p)=>{const a=new BridgeArea(p);sessions.set(p,a);a.enter(p);p.moveTo(new Location(2975,7687,0));}"],
  ["crab/Ceremony.CrabQuest.js", "  class CeremonyArea", "ceremony", "(p)=>play(p,{enter(){},exitTile:{x:2560,y:3000},done(){}})"],
  ["quests/BelowIceMountain.Quest.js", "  function startTraining(", "guardian", "(p)=>{quest.setStage(p,STAGE_GUARDIAN);enterArena(p);spawnGuardian(p);}"],
  ["quests/BelowIceMountain.Quest.js", "  function startTraining(", "training", "(p)=>startTraining(p)"],
  ["quests/SongOfTheElves.Quest.js", "  class FragmentArea", "ardougne", "(p)=>startBattle(p,'west')"],
  ["valetotems/Scenes.ValeTotems.js", "  class SceneArea", "vale", "(p)=>play(p,'worship')"],
  ["quests/EthicallyAcquiredAntiquities.Quest.js", "  class EaaScene", "antiquities", "(p)=>{const l=p.getLocation(),s={player:p,actors:[],area:null};scenes.set(p,s);enterArea(p,s,[l.getX()-10,l.getX()+10,l.getY()-10,l.getY()+10]);}"],
  ["quests/BlackKnightsFortress.Quest.js", "  class SabotageScene", "fortress", "(p)=>{const s={area:new SabotageScene(p),returnTile:p.getLocation().clone(),returning:false};scenes.set(p,s);s.area.enter(p);p.moveTo(s.area.tile(10,10,0));}"],
  ["quests/DemonSlayer.Quest.js", "  class DemonSceneArea", "vision", "(p)=>{const s=new DemonSceneArea(p,true);visions.set(p,s);s.enter(p);p.moveTo(new Location(3225,3371,0));}"],
  ["quests/TheWritingsOnTheWall.Quest.js", "  // --- cache ids", "writings", "(p)=>{const s=Scenes.open(p,'x',[[3000,3020,3000,3020,0]]);s.returnTo=p.getLocation().clone();p.moveTo(new api.core.Location(3010,3010,0));}"],
  ["quests/TempleOfTheEye.Quest.js", "  function leaveIncantation", "incantation", "(p)=>{switchScene(p,'incantation');moveTo(p,INCANTATION_PLAYER_TILE);}"],
  ["quests/DesertTreasureII.Quest.js", "  function instanceExit", "warRoom", "(p)=>{const a=new WarRoomArea(p);p.setAttribute(ATTR_WAR_ROOM,a);p.setAttribute(INSTANCE_EXIT,[3411,9813,0]);a.enter(p);p.moveTo(a.tile(10,10,0));}"],
];

/**
 * [opener, name, where a logout there is saved]: the areas that put a player back themselves, and one of each other kind (an
 * area that moves them as they leave, a scene, and a quest that moves them once they are out of it).
 */
const AREAS = [
  ["bridge", "The Blood Moon Rises: the bridge", [3168, 7855, 1]],
  ["ceremony", "Crab Quest: the ceremony", [2560, 3000, 0]],
  ["ardougne", "Song of the Elves: the battle of Ardougne", [2537, 9745, 0]],
  ["vale", "Vale Totems: a scene", [1366, 3368, 0]],
  ["antiquities", "Ethically Acquired Antiquities: a scene", [3258, 3447, 0]],
  ["fortress", "Black Knights' Fortress: the sabotage", HOME],
  ["vision", "Demon Slayer: the vision", HOME],
  ["writings", "The Writings on the Wall: a scene", HOME],
  ["incantation", "Temple of the Eye: the incantation", [3102, 9570, 0]],
  ["warRoom", "Desert Treasure II: the war room", [3411, 9813, 0]],
];

const load = Module._extensions[".js"];
Module._extensions[".js"] = function (module, file) {
  const name = file.replace(/\\/g, "/");
  const mine = OPENERS.filter(([plugin]) => name.endsWith(`/plugins/quests/${plugin}`));
  if (mine.length) {
    const compile = module._compile.bind(module);
    module._compile = (source, at) => {
      for (const [plugin, line, key, opener] of mine) {
        const index = source.indexOf(`\n${line}`);
        assert.ok(index >= 0, `${plugin} still has "${line.trim()}"`);
        source = `${source.slice(0, index)}\nglobalThis.__questAreas.${key}=${opener};${source.slice(index)}`;
      }
      return compile(source, at);
    };
  }
  return load(module, file);
};
globalThis.__questAreas = open;

require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
let core, next = 0;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  const world = require("../dist/game/definition/WorldDefinition"), read = world.readWorldConfig;
  const noAdmin = mock.method(world, "readWorldConfig", (...args) => {
    const config = read(...args);
    return { ...config, plugins: { ...config.plugins, WorldAdmin: false } };
  });
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  noAdmin.mock.restore();
  core = PluginManager.getCoreApi();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PluginManager.emitServerStartup({});
});
after(() => {
  Module._extensions[".js"] = load;
  delete globalThis.__questAreas;
  PluginManager.emitServerShutdown({});
});

const tile = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };

/** A player in the area, as soon as it has them (Skrach's boat opens behind a fade). */
function inside(t, key) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), player = new Player(session);
  session.setPlayer(player);
  player.setUsername(`qarea${next++}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...HOME));
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setHitpoints(99);
  core.World.getPlayers().add(player);
  player.setNeedsPlacement(false);
  // A death keeps the three dearest items, the whip among them, and the rest goes to the grave.
  for (const [id, amount] of [[WHIP, 1], [COINS, 5000], [1127, 1], [1079, 1], [1163, 1], [1201, 1]]) player.getInventory().adds(id, amount);
  t.after(() => {
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    core.TaskManager.cancelTasks(player);
  });
  open[key](player);
  ticks(2);
  for (let i = 0; i < 6 && !player.getPrivateArea(); i++) ticks(1);
  assert.ok(player.getPrivateArea(), "in the area");
  return player;
}

/** A blow that kills; the connection is still up. */
function die(player) {
  PluginManager.emitCustomEvent("gravestones:met-death", { player });
  player.setHitpoints(1);
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(5, core.HitMask.RED)]);
  for (let i = 0; i < 8 && player.getHitpoints() > 0; i++) ticks(1);
  assert.equal(player.getHitpoints(), 0, "dying");
}

function leaveWorld(player) {
  player.requestLogout();
  for (let i = 0; i < 40 && player.isRegistered(); i++) ticks(1);
  assert.equal(player.isRegistered(), false, "out of the world");
}

/** Death's outcome, apart from the tile: hitpoints, what was kept, and the grave. */
function outcome(player) {
  const grave = player.getAttribute("gravestones:grave");
  return {
    hitpoints: player.getHitpoints(),
    kept: [WHIP, COINS].map((id) => player.getInventory().getAmount(id)),
    grave: grave ? [grave.x, grave.y, grave.z, grave.items.length] : null,
  };
}

for (const [key, name, exit] of AREAS) {
  test(`${name}: a death after the connection is lost is saved at the respawn`, (t) => {
    const connected = inside(t, key);
    die(connected);
    ticks(12);
    const expected = outcome(connected);
    assert.equal(expected.hitpoints, 99);
    assert.deepEqual(expected.kept, [1, 0]);
    assert.ok(expected.grave);

    const player = inside(t, key);
    die(player);
    leaveWorld(player);
    assert.deepEqual(tile(player), RESPAWN);
    assert.deepEqual(outcome(player), expected, "the same death as with the connection up");
  });

  test(`${name}: a logout is saved at its exit`, (t) => {
    const player = inside(t, key);
    leaveWorld(player);
    assert.deepEqual(tile(player), exit);
    assert.deepEqual(outcome(player), { hitpoints: 99, kept: [1, 5000], grave: null });
  });
}

// The battle is fought on Ardougne's own streets, which anyone can walk back to.
const STREET = [2540, 3300, 0];
for (const [how, out] of [["dying in", (player) => { die(player); ticks(12); }], ["teleporting out of", (player) => player.moveTo(new core.Location(...RESPAWN))]]) {
  test(`Song of the Elves: a logout after ${how} the battle is saved where the player is`, (t) => {
    for (const last of [RESPAWN, STREET]) {
      const player = inside(t, "ardougne");
      out(player);
      ticks(3);
      assert.deepEqual(tile(player), RESPAWN);
      if (last !== RESPAWN) player.moveTo(new core.Location(...last));
      ticks(2);
      leaveWorld(player);
      assert.deepEqual(tile(player), last);
    }
  });
}

for (const key of ["ceremony", "vale", "antiquities", "fortress", "vision"]) {
  test(`${AREAS.find(([area]) => area === key)[1]}: a death with the connection up stays at the respawn`, (t) => {
    const player = inside(t, key);
    die(player);
    ticks(12);
    assert.deepEqual(tile(player), RESPAWN);
  });
}

const login = (player) => PluginManager.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });

for (const [key, back] of [["guardian", null], ["training", [3075, 3440, 0]]]) {
  test(`Below Ice Mountain, ${key}: the next login leaves someone who died there at the respawn`, (t) => {
    const player = inside(t, key);
    die(player);
    leaveWorld(player);
    assert.deepEqual(tile(player), RESPAWN);
    login(player);
    assert.deepEqual(tile(player), RESPAWN);
    PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
  });

  test(`Below Ice Mountain, ${key}: the next login after a logout there goes on as before`, (t) => {
    const player = inside(t, key);
    leaveWorld(player);
    assert.ok(tile(player)[0] >= 8192, "saved in the private copy");
    login(player);
    if (back) assert.deepEqual(tile(player), back);
    else assert.equal(player.getPrivateArea()?.constructor.name, "GuardianArena");
    PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
  });
}
