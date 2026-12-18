// Completing the Christmas event unlocks the Cosy cabin house style (xmas20_poh_wallkit).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { setWindow } = require("./helpers/event-window.cjs");
let core, House, next = 9800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/skills/Construction.plugin").register(PM.createApi("Construction"));
  setWindow(PM, "christmas-2025", true);
  core = PM.getCoreApi();
  House = require("../plugins/skills/construction/House.Construction");
});

const styleVarbit = () => core.CacheDefinitions.getVarbitId("xmas20_poh_wallkit");
const COSY = 9;

function player(name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername(name);
  p.setRegistered(true);
  p.setLocation(new core.Location(3222, 3218, 0));
  return p;
}

test("recording the Christmas completion unlocks Cosy cabin", () => {
  const p = player("cosy-complete");
  assert.equal(p.getPacketSender().getVarbit(styleVarbit()), 0);
  PM.emitCustomEvent("events:completion-recorded", { player: p, completion: "christmas-2025" });
  assert.ok(House.houseStateFor(p).unlockedStyles.includes(COSY));
  assert.equal(p.getPacketSender().getVarbit(styleVarbit()), 1);
});

test("a save that already completed Christmas unlocks Cosy cabin on login", () => {
  const p = player("cosy-login");
  p.setAttribute("events:completions", ["christmas-2025"]);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  assert.ok(House.houseStateFor(p).unlockedStyles.includes(COSY));
  assert.equal(p.getPacketSender().getVarbit(styleVarbit()), 1);
});

test("another holiday's completion leaves Cosy cabin locked", () => {
  const p = player("cosy-other");
  PM.emitCustomEvent("events:completion-recorded", { player: p, completion: "halloween-2025" });
  assert.equal(House.houseStateFor(p).unlockedStyles, undefined);
  assert.equal(p.getPacketSender().getVarbit(styleVarbit()), 0);
});
