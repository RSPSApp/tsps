// Shared by the Sleeping Giants tests: the quest-capture harness (real packets, dialogue, plugins, cache and map) set up on
// the Giants' Plateau and in the foundry, each tick the whole World.process.
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const PLATEAU = [3362, 3147, 0], FOUNDRY = [3367, 11485, 0];
const FADE_SCRIPT = 948, FADE_OVERLAY = 174;
const MAX_LINES = 120, MAX_IDLE = 40;
let core;

h.tick = function turn(f) {
  f.tick++;
  core.World.process();
  f.player.getSession().flushPackets?.();
};

async function setup() {
  h.key = "sleeping_giants";
  await h.setup([[3362, 3147], [3367, 11485], [3222, 3218]], { definitions: true });
  core = h.core;
}

/** A player with 60 Smithing at `stage`; everything the client is sent is kept from here on. */
function enter(t, { stage = 0, at = PLATEAU, items = [], attributes = {}, smithing = 60, name } = {}) {
  const f = h.actor(t, { stage, at, done: [], items: items.map((item) => core.ItemIdentifiers[item]), attributes });
  if (name) f.player.setUsername(name);
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(core.Skill.SMITHING, smithing);
  skills.setCurrentLevel(core.Skill.SMITHING, smithing, false);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.fades = [];
  f.heads = {};
  f.varbits = [];
  f.boxes = [];
  const sender = f.player.getPacketSender();
  const wrap = (method, note) => {
    const original = sender[method].bind(sender);
    sender[method] = (...args) => { note(...args); return original(...args); };
  };
  wrap("sendClientScript", (id, args) => { if (id === FADE_SCRIPT) f.fades.push({ tick: f.tick, out: args[1] === 255 }); });
  wrap("sendInterfaceAnimation", (uid, animation) => { f.heads[uid] = animation; });
  wrap("sendVarbit", (id, value) => f.varbits.push({ tick: f.tick, id, value }));
  core.World.refreshActiveRegions();
  h.ticks(f, 2);
  f.fades.length = f.varbits.length = f.messages.length = f.calls.length = f.animations.length = 0;
  return f;
}

const spot = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()].join();
const click = (f, ...packets) => f.connection.dispatch(packets);
const own = (f, ids) => [...core.World.getNpcs().stream()].find((npc) => npc && npc.getOwner?.() === f.player && ids.includes(npc.getId()));

/** Continues the open conversation, answering menus with `picks`, until `stop(line)` or it is over; the lines with their heads. */
async function play(f, picks = [], stop = () => false) {
  const queue = [...picks], lines = [];
  for (let i = 0, idle = 0; i < MAX_LINES && idle < MAX_IDLE;) {
    const line = h.shown(f);
    if (!line || (line.who !== "menu" && !line.text)) { idle++; h.tick(f); continue; }
    if (line.who === "menu") {
      if (!queue.length) return lines;
      await h.choose(f, queue.shift());
      continue;
    }
    idle = 0;
    i++;
    const raw = f.player.getDialogueManager().getCurrent().getText();
    lines.push({ ...line, raw, tick: f.tick, head: f.heads[((line.who === "PLAYER" ? 217 : 231) << 16) | 2] });
    if (stop(line)) return lines;
    await h.continueLine(f);
  }
  return lines;
}

/** Whether the player has their screen and controls back: no black overlay, no `busy`, and a step taken when asked for. */
async function assertFree(f, label) {
  assert.notEqual(f.fades.at(-1)?.out, true, `${label}: the screen is still black`);
  assert.equal(f.player.getPacketSender().getVarbit(12393), 0, `${label}: busy`);
  assert.equal(f.player.getPacketSender().getVarbit(6719), 0, `${label}: the minimap`);
  const from = spot(f), [x, y] = from.split(",").map(Number);
  for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
    await click(f, { type: "move", worldX: x + dx, worldY: y + dy, modifierFlags: 0, run: false });
    h.ticks(f, 3);
    if (spot(f) !== from) return;
  }
  assert.fail(`${label}: cannot walk from ${from}`);
}

module.exports = { h, PLATEAU, FOUNDRY, FADE_OVERLAY, setup, enter, spot, click, own, play, assertFree };
