// From server/: yarn build && node --test tests/rogues-den-entry.test.cjs
//
// The doorway leaves the player on 3056,4992 (the user's 2026-12-07 recording tick 46), a tile with
// a wall edge but nothing on it. This drives the production entry action and the real cache
// collision/pathfinder: the first contortion bars must be reachable from there.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const ROOT = path.resolve(__dirname, '..');
const ENTRY_TILE = [3056, 4992, 1];
const FIRST_OBSTACLE_APPROACH = [3050, 4997];

let core;
let Player;
let Location;
let Common;
let Lobby;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(ROOT);
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  RegionManager.init();

  ({ Player } = require('../dist/game/entity/impl/player/Player'));
  ({ Location } = require('../dist/game/model/Location'));
  const { PluginManager } = require('../dist/plugins/PluginManager');
  core = PluginManager.getCoreApi();
  require('../plugins/minigames/RoguesDen.plugin').register(
    PluginManager.createApi('RoguesDenEntryRegression'),
  );

  Common = require('../plugins/minigames/roguesden/Common.RoguesDen');
  Lobby = require('../plugins/minigames/roguesden/Lobby.RoguesDen');
});

function account() {
  const player = new Player(null);
  player.setIndex(1);
  player.setRegistered(true);
  const sender = new Proxy({}, {
    get: (target, key) => (key === 'sendMessage' ? () => {} : () => sender),
  });
  player.getPacketSender = () => sender;
  player.moveTo(new Location(3061, 4985, 1));
  player.setNeedsPlacement(false);
  player.getSkillManager().setMaxLevels(core.Skill.THIEVING, 50, false);
  player.getSkillManager().setMaxLevels(core.Skill.AGILITY, 50, false);
  player.getSkillManager().setCurrentLevel(core.Skill.THIEVING, 50);
  player.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 50);
  return player;
}

test('the maze entry lands on a walkable tile with a route to the first obstacle', () => {
  const player = account();
  Lobby.startEntry(player);

  player.moveTo(new Location(...Common.DATA.lobby.firstTile));
  const at = player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], ENTRY_TILE);
  assert.equal(Common.standable(...ENTRY_TILE), true, 'nothing stands on the entry tile');

  const route = new core.RsmodRouteFinding().findRoute({
    level: 1,
    srcX: at.getX(), srcY: at.getY(), srcSize: 1,
    destX: FIRST_OBSTACLE_APPROACH[0], destY: FIRST_OBSTACLE_APPROACH[1],
    privateArea: null, moveNear: false,
  });
  assert.equal(route.success, true, 'the first contortion bars are reachable from the entry');
});
