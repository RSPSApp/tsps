// Run after `yarn build`: node --test tests/session-leftovers-782.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { PlayerRelations } = require("../dist/game/model/PlayerRelations");
let core;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
});
after(() => PM.emitServerShutdown({}));

test("::timeplayed says the saved play time, not the account's age", () => {
  const said = [];
  const attributes = new Map([["account-summary:play-time", ((26 * 60 + 3) * 60 + 4) * 1000]]);
  const player = {
    getAttribute: (key) => attributes.get(key),
    getCreationDate: () => new Date(0),
    forceChat: (text) => said.push(text),
  };
  const handler = [];
  const { register } = require("../plugins/commands/PlayerCommands.plugin");
  register(new Proxy({ core, registerCommand: (name, fn) => { if (name === "timeplayed") handler.push(fn); },
    emitCustomEvent: (name, event) => PM.emitCustomEvent(name, event) }, {
    get: (target, key) => key in target ? target[key] : () => ({}),
  }));
  handler[0]({ player });
  assert.deepEqual(said, ["I've been playing for 1 day(s) : 2 hour(s) : 3 minute(s) : 4 second(s)."]);
});

test("a Nex instance knows a friend whose name is too long for a float", () => {
  const { _test } = require("../plugins/bosses/nex/Instance.Nex");
  const name = "Zezimazezima";
  const relations = new PlayerRelations({});
  const owner = { getRelations: () => relations };
  const visitor = { getUsername: () => name, getLongUsername: () => core.Misc.stringToLongBigInt(name) };
  assert.equal(_test.isFriendOf(owner, visitor), false);
  relations.friendList.push(core.Misc.stringToLongBigInt(name));
  relations.rebuildRelationSets();
  assert.equal(_test.isFriendOf(owner, visitor), true);
});
