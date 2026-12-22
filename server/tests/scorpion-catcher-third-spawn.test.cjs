// Run after `yarn build`: node --test tests/scorpion-catcher-third-spawn.test.cjs
// The Edgeville Monastery's quest scorpion, from its own row in npc-spawns.json, wanders everywhere the recordings
// show it (docs/npc-spawns.md): the bedroom's far wall, and through the open door to the room with the ladder.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const rows = require("../data/definitions/npc-spawns.json");

const SCORPION = 5230;
const DOOR = 1535;
/** Tiles it was recorded on in the bedroom (rsprox 232/03131), and past the door (243/920598, 243/923357). */
const BEDROOM = ["3056,3488", "3059,3486", "3057,3490", "3059,3492"];
const LADDER_ROOM = ["3059,3485", "3055,3484"];

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  core.RegionManager.loadMapFiles(3058, 3488, true);
});
after(() => PM.emitServerShutdown({}));

test("it reaches the bedroom's far wall and, with the door open, the ladder's room", (t) => {
  const row = rows.filter((each) => each.id === SCORPION);
  assert.equal(row.length, 1);
  const { x, y, level, wanderRadius } = row[0];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("scorpionwatch");
  player.setAttribute("bot-skip-persistence", true);
  player.getSession().setPlayer(player);
  player.setLocation(new core.Location(3050, 3484, level));
  core.World.getAddPlayerQueue().push(player);
  core.World.process();
  const npc = PM.spawnNpc({ id: SCORPION, x, y, z: level, wanderRadius });
  t.after(() => { PM.removeNpc(npc); player.setRegistered(false); });

  const at = new core.Location(3058, 3485, level);
  const openDoor = () => {
    const object = core.MapObjects.get(DOOR, at, null);
    if (object) PM.emitObjectInteraction({ player, object, objectId: DOOR, option: "Open", clickType: 1, location: { x: 3058, y: 3485, z: level }, handled: false });
  };
  const unreached = (tiles, eachTick) => {
    const missing = new Set(tiles);
    for (let i = 0; i < 60000 && missing.size > 0; i++) {
      eachTick?.();
      core.World.process();
      missing.delete(`${npc.getLocation().getX()},${npc.getLocation().getY()}`);
    }
    return [...missing];
  };
  assert.deepEqual([...unreached(BEDROOM), ...unreached(LADDER_ROOM, openDoor)], []);
});
