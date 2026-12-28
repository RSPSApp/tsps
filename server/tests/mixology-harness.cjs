// Mastering Mixology on the real engine: every plugin loaded, a real Player, real object_option packets, tick by
// tick, and the packets the client is sent decoded back. No client ran. Used by the mixology-*.test.cjs files.
const path = require("node:path");
if (!process.env.PLAYER_SAVE_DATABASE_PATH) require("./helpers/isolated-plugin-runtime.cjs")("mixology");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const Shared = require("../plugins/minigames/mixology/Shared.Mixology");

/** The packets read here, by their ids in src/main/typescript/elvarg/net/protocol/ServerPackets.ts (a const enum, so not exported). */
const ServerPacketId = { VARBIT: 42, PROJECTILES: 84, CHAT_MESSAGE: 120, SOUND: 131, LOC_ANIM: 136 };
const WORLD_SOUND = 1;
let next = 9400;

async function start() {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.getCoreApi().RegionManager.init();
  PM.emitServerStartup({});
}

const stop = () => PM.emitServerShutdown({});

const cString = (buffer, at) => buffer.toString("utf8", at, buffer.indexOf(0, at));

/** One frame as "kind values", or null for the kinds no test here reads. */
function decode(frame) {
  const { CacheDefinitions } = PM.getCoreApi();
  switch (frame[0]) {
    case ServerPacketId.VARBIT:
      return `varbit ${frame.readUInt16BE(1)}=${frame.readInt32BE(3)}`;
    case ServerPacketId.LOC_ANIM:
      return `loc ${CacheDefinitions.getSeqName(frame.readUInt16BE(9))} ${frame.readUInt16BE(3)},${frame.readUInt16BE(5)}`;
    case ServerPacketId.SOUND: {
      const at = frame.length - 8;
      return frame[at + 2] === WORLD_SOUND ? null : `sound ${frame.readUInt16BE(at)} ${frame.readUInt16BE(at + 4)}`;
    }
    case ServerPacketId.CHAT_MESSAGE: {
      const text = cString(frame, 3);
      return `chat ${frame[3 + Buffer.byteLength(text) + 1]} ${text}`;
    }
    case ServerPacketId.PROJECTILES: {
      const at = frame.length - 29;
      const xy = (from) => `${frame.readUInt16BE(at + from)},${frame.readUInt16BE(at + from + 2)}`;
      return `projectile ${frame.readUInt16BE(at)} ${xy(2)} ${xy(9)} heights ${frame.readUInt16BE(at + 7)},${frame.readUInt16BE(at + 14)}`
        + ` slope ${frame[at + 16]} progress ${frame.readUInt16BE(at + 17)} cycles ${frame.readUInt16BE(at + 19)},${frame.readUInt16BE(at + 21)}`;
    }
    default:
      return null;
  }
}

/** A player in the lab at `at` who has met Lalo; `f.seen` notes "TICK KIND VALUE" for what the client is sent. */
function actor(t, at, { vars = {}, items = [], level = 81 } = {}) {
  const core = PM.getCoreApi();
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("mixqa" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(at[0], at[1], 0));
  p.needsPlacement = false;
  const skills = p.getSkillManager();
  skills.setExperience(core.Skill.HERBLORE, core.SkillManager.getExperienceForLevel(level));
  skills.setMaxLevel(core.Skill.HERBLORE, level);
  skills.setCurrentLevel(core.Skill.HERBLORE, level, false);
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, items[slot] ?? new core.Item(-1, 0));
  Shared.set(p, Shared.VARBIT.MET_SUPERVISOR, 1);
  for (const [varbit, value] of Object.entries(vars)) Shared.set(p, Number(varbit), value);
  const c = new ClientConnection(channel);
  c.player = p;
  AreaManager.process(p);
  const f = { p, c, clock: 0, seen: [], online: true };
  const session = p.getSession();
  const send = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", (frame) => {
    const line = decode(frame);
    if (line) f.seen.push(`${f.clock} ${line}`);
    return send(frame);
  });
  const animate = p.performAnimation.bind(p);
  t.mock.method(p, "performAnimation", (animation) => {
    f.seen.push(`${f.clock} anim ${core.CacheDefinitions.getSeqName(animation.getId()) ?? animation.getId()}`);
    return animate(animation);
  });
  t.after(() => logout(f));
  return f;
}

function logout(f) {
  if (!f.online) return;
  f.online = false;
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  f.p.setRegistered(false);
  const core = PM.getCoreApi();
  core.TaskManager.cancelTasks(f.p.getIndex());
  core.TaskManager.cancelTasks(f.p);
}

/** One tick in World.process's order: tasks, then each player's packets, steps, reach and area. */
function tick(...fs) {
  const core = PM.getCoreApi();
  core.World.processCycle++;
  for (const f of fs) f.clock++;
  core.TaskManager.process();
  for (const f of fs) {
    if (!f.online) continue;
    const from = f.p.getLocation().clone();
    f.c.processTurnPackets();
    f.p.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.p.getIndex());
    AreaManager.process(f.p);
    const to = f.p.getLocation();
    if (!to.equals(from)) f.seen.push(`${f.clock} step ${to.getX()},${to.getY()}`);
  }
}

/** A first-option click on a loc of the lab. */
const click = (f, loc) => f.c.dispatch([{ type: "object_option", id: loc.id, x: loc.x, y: loc.y, clickType: 1 }]);
const walk = (f, x, y) => f.c.dispatch([{ type: "move", worldX: x, worldY: y }]);
const count = (f, id) => f.p.getInventory().getAmount(id);
const varbit = (f, id) => f.p.getPacketSender().getVarbit(id);

/** What tick `clock` sent, without the stations' idle loops. */
const at = (f, clock, kinds = /./) => f.seen.filter((line) => line.startsWith(`${clock} `))
  .map((line) => line.slice(line.indexOf(" ") + 1))
  .filter((line) => kinds.test(line) && !/(retort|agitator|alembic)01_idle01/.test(line));

module.exports = { start, stop, actor, logout, tick, click, walk, count, varbit, at, Shared, PM };
