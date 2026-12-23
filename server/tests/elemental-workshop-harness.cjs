// Elemental Workshop I on the real engine, for the elemental-workshop-i-*.test.cjs files: every plugin loaded, a real
// Player, real packets, World.process ticks, and what the client is sent decoded back. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
if (!process.env.PLAYER_SAVE_DATABASE_PATH) require("./helpers/isolated-plugin-runtime.cjs")("elemental-workshop");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

/** The packets read here, by their ids in src/main/typescript/elvarg/net/protocol/ServerPackets.ts (a const enum, so not exported). */
const PACKET = { VARP_SMALL: 40, VARP_LARGE: 41, VARBIT: 42, CHAT_MESSAGE: 120, SOUND: 131 };
const WORLD_SOUND = 1;
/** varp 299, as the client has it. */
const BIT = {
  book: 1 << 1, key: 1 << 2, gate1: 1 << 3, gate2: 1 << 4, water: 1 << 5, bellows: 1 << 6, fire: 1 << 7, air: 1 << 9,
  stairs: 1 << 13, leather: 1 << 14, wall: 1 << 16, finished: 1 << 20,
};
const h = { PM, BIT, core: null };
let next = 1;

/** The server's boot order: plugins register, the NPC definitions load, then the startup hooks run. */
h.start = async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  new NpcDefinitionLoader().load();
  h.core = PM.getCoreApi();
  h.core.ObjectDefinition.init();
  h.core.RegionManager.init();
  h.core.RegionManager.loadMapFiles(2709, 3495);
  h.core.RegionManager.loadMapFiles(2720, 9888);
  PM.emitServerStartup({});
};
h.stop = () => PM.emitServerShutdown({});

/** One frame as "kind values", or null for the kinds no test here reads. */
function decode(frame) {
  switch (frame[0]) {
    case PACKET.VARP_SMALL: return `varp ${frame.readUInt16BE(1)}=${frame[3]}`;
    case PACKET.VARP_LARGE: return `varp ${frame.readUInt16BE(1)}=${frame.readInt32BE(3)}`;
    case PACKET.VARBIT: return `varbit ${frame.readUInt16BE(1)}=${frame.readInt32BE(3)}`;
    case PACKET.CHAT_MESSAGE: return `chat ${frame.toString("latin1", 3, frame.indexOf(0, 3))}`;
    case PACKET.SOUND: {
      const at = frame.length - 8;
      return frame[at + 2] === WORLD_SOUND ? null : `sound ${frame.readUInt16BE(at)}`;
    }
    default: return null;
  }
}

/** A player at `at` with the levels the quest asks for; `f.seen` notes [tick, "kind value"] for what the client is sent. */
h.actor = (t, at, { stage = 0, items = [] } = {}) => {
  const { core } = h;
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session);
  session.setPlayer(p);
  p.setUsername("elemental" + next++);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(at[0], at[1], 0));
  p.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(p), true);
  const connection = new ClientConnection(channel);
  connection.player = p;
  connection.sendPlayerBootstrap();
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  const f = { p, connection, clock: 0, seen: [] };
  const note = (line) => f.seen.push([f.clock, line]);
  t.mock.method(session, "sendClientPacket", (frame) => { const line = decode(frame); if (line) note(line); });
  const animate = p.performAnimation.bind(p);
  t.mock.method(p, "performAnimation", (animation) => { note(`anim ${animation.getId()}`); return animate(animation); });
  const skills = p.getSkillManager();
  for (const skill of [core.Skill.MINING, core.Skill.SMITHING, core.Skill.CRAFTING, core.Skill.DEFENCE, core.Skill.HITPOINTS]) {
    skills.setMaxLevels(skill, 40, false).setExperience(skill, core.SkillManager.getExperienceForLevel(40)).setCurrentLevels(skill, 40, false);
  }
  h.quest().setStage(p, stage);
  for (const [id, amount = 1] of items) p.getInventory().adds(id, amount);
  t.after(() => h.logout(f));
  h.tick(f, 3);
  return f;
};

h.quest = () => QuestRuntime.getRegisteredQuests().findLast((quest) => quest.key === "elemental_workshop_i");
h.stage = (f) => h.quest().getStage(f.p);
h.logout = (f) => {
  if (!f.p.isRegistered()) return;
  h.core.World.getPlayers().remove(f.p);
  f.p.onLogout?.();
  if (h.core.World.getPlayers().contains?.(f.p)) h.core.World.getPlayers().remove(f.p);
};

/** `count` whole server ticks; the player's steps are noted too. */
h.tick = (f, count = 1) => {
  for (let i = 0; i < count; i++) {
    const from = f.p.getLocation().clone();
    f.clock++;
    h.core.World.process();
    const to = f.p.getLocation();
    if (!to.equals(from)) f.seen.push([f.clock, `at ${to.getX()},${to.getY()}`]);
  }
};
/** Ticks until `line` is seen (at most `most`); returns that tick. */
h.until = (f, line, most = 15) => {
  for (let i = 0; i < most; i++) {
    h.tick(f);
    if (f.seen.some(([tick, seen]) => tick === f.clock && seen.startsWith(line))) return f.clock;
  }
  return assert.fail(`no "${line}" in ${most} ticks: ${JSON.stringify(f.seen.slice(-12))}`);
};
/** What the client was sent, as ["+ticks since `from`", line], for the kinds asked. */
h.since = (f, from, kinds = /./) => f.seen.filter(([tick, line]) => tick >= from && kinds.test(line)).map(([tick, line]) => `${tick - from} ${line}`);

h.click = (f, id, x, y, clickType = 1) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
h.walk = (f, x, y) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);
h.use = (f, itemId, id, x, y) => f.connection.dispatch([{
  type: "inventory_use_on", slot: f.p.getInventory().getSlotForItemId(itemId), itemId, target: { kind: "loc", id, x, y, level: 0 },
}]);
h.count = (f, id) => f.p.getInventory().getAmount(id);
h.at = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY()];

module.exports = h;
