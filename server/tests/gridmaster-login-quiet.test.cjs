"use strict";
// A new Grid Master character's first login: the auto-completed quests come with their one line and nothing
// else (rsprox 3275 t0: "We've Auto-completed 30 quests for you!"; no per-quest, music or reward lines).
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();

const ROOT = path.resolve(__dirname, "..");
let PluginManager, core, Player;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(ROOT);
  ({ PluginManager } = require("../dist/plugins/PluginManager"));
  PluginManager.loadPluginSwitches = () => ({ switches: new Map() });
  const quiet = [console.log, console.info, console.debug, console.warn];
  console.log = console.info = console.debug = console.warn = () => {};
  try {
    PluginManager.pluginConfigCache = { "GridMaster:enabled": true };
    PluginManager.loadFromDirectory(path.join(ROOT, "plugins"));
    core = PluginManager.getCoreApi();
    core.RegionManager.init();
    try { PluginManager.emitServerStartup({ timestamp: Date.now() }); } catch {}
  } finally {
    [console.log, console.info, console.debug, console.warn] = quiet;
  }
  ({ Player } = require("../dist/game/entity/impl/player/Player"));
});

after(() => setImmediate(() => process.exit()));

test("the thirty start quests complete without a chat or music line each", () => {
  const player = new Player(null);
  player.setUsername("gmquiet");
  player.setProfile("gridmaster");
  player.setLocation(new core.Location(3221, 3219, 0));
  const lines = [];
  const sender = new Proxy({}, { get: (_, key) => (...args) => {
    if (key === "getVarbit" || key === "getVarp") return 0;
    if (key === "sendMessage") lines.push(args[0]);
    if (key === "sendTypedMessage") lines.push(args[1]);
    return sender;
  } });
  player.getPacketSender = () => sender;
  player.sendMessage = (text) => lines.push(text);
  PluginManager.emitPlayerLogin({ player, username: "gmquiet", isNewAccount: true, profile: "gridmaster" });
  for (let i = 0; i < 5; i++) core.TaskManager.process();
  const loud = lines.filter((text) => /completed a quest|unlocked a new music track|new Arceuus spells|Commander Fullore/.test(String(text)));
  assert.deepEqual(loud, [], "no per-quest, music or reward lines");
  assert.ok(lines.includes("We've Auto-completed 30 quests for you! Check your quest log for details"));
});

test("a Grid Master login sends the recorded Ironman varbit and chat icon (rsprox 234/03275)", () => {
  const player = new Player(null);
  player.setUsername("gmrecorded");
  player.setProfile("gridmaster");
  player.setLocation(new core.Location(3221, 3219, 0));
  const varbits = new Map();
  const ironmanValues = [];
  const sender = new Proxy({}, { get: (_, key) => (...args) => {
    if (key === "getVarbit" || key === "getVarp") return 0;
    if (key === "sendVarbit") {
      varbits.set(args[0], args[1]);
      if (args[0] === 1777) ironmanValues.push(args[1]);
    }
    return sender;
  } });
  player.getPacketSender = () => sender;
  player.sendMessage = () => {};
  PluginManager.emitPlayerLogin({ player, username: "gmrecorded", isNewAccount: true, profile: "gridmaster" });
  assert.ok(ironmanValues.length > 0 && ironmanValues.every((value) => value === 1), `the ironman varbit is 1 throughout, got ${ironmanValues}`);
  assert.equal(varbits.get(1777), 1, "the ironman varbit is 1, as in rsprox 234/03275 line 84 and 201 other Grid Master login captures");
  assert.equal(varbits.get(13677), 0, "no Group storage; live never sets bank_chest_access (13677)");
  assert.deepEqual(player.getChatIcons(), [2], "the Ironman chat icon on the login handshake, as the live client draws from varbit 1777 = 1");
  const mode = { player };
  PluginManager.emitCustomEvent("ironman:mode", mode);
  assert.equal(mode.mode, "ironman", "still an Ironman for the rules");
  const icon = { player, icon: null };
  PluginManager.emitCustomEvent("account:chat-icon", icon);
  assert.equal(icon.icon, 2, "account chat icon is the Ironman icon, as live shows");
});

test("a played quest that announces later keeps its music line and varp (review of #7038)", () => {
  const player = new Player(null);
  player.setUsername("gmplayed");
  player.setLocation(new core.Location(3221, 3219, 0));
  const lines = [], varps = [];
  const sender = new Proxy({}, { get: (_, key) => (...args) => {
    if (key === "getVarbit" || key === "getVarp") return 0;
    if (key === "sendMessage") lines.push(args[0]);
    if (key === "sendTypedMessage") lines.push(args[1]);
    if (key === "sendConfig") varps.push(args[0]);
    return sender;
  } });
  player.getPacketSender = () => sender;
  player.sendMessage = (text) => lines.push(text);
  const quest = require("../plugins/quests/QuestRuntime").questNamed("The General's Shadow");
  // As the quest does: the completion line and scroll come later, the rest at once.
  quest.complete(player, { scroll: false, announce: false });
  assert.ok(lines.some((text) => /unlocked a new music track.*Dogfight/.test(String(text))), `the track line: ${lines.join(" | ")}`);
  assert.ok(varps.includes(3418), "the track's varp is sent");
});
