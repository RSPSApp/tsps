// What the another-slice-of-ham-exits-* tests share: the quest's players, and its talks clicked through with real packets.
const assert = require("node:assert/strict");
const X = require("./in-aid-of-the-myreque-interrupts.cjs");
const { h, send } = X;

const KEY = "quest.another_slice_of_ham.";
const I = { TROWEL: 676, BRUSH: 670, COINS: 995, MACE: 11061, SPHERE: 10972, DIRTY: 11049, CLEAN: 11048, LANTERN: 4550 };
const QUEST_ITEMS = [...Object.values(I), 11050, 11058];
const FOLLOWING = { "zanik-following": true }, MACED = { "received-mace": true };
const HOLE = [3171, 9569, 0], BY_GENERALS = [2957, 3512, 0], BY_TEGDAK = [2512, 5568, 0];
let core;

async function setup() {
  h.key = "another_slice_of_ham";
  await h.setup([X.LUMBRIDGE, [2730, 5360], [2700, 5280], [2510, 5560], [2510, 5600], [2960, 3500], [2440, 5420], [3170, 3172], [3170, 9570], [2400, 5540], [2540, 5510], [2480, 5540], [2480, 5515]], { definitions: true });
  core = h.core;
}

const go = (f, count = 1) => { for (let i = 0; i < count; i++) { f.tick++; core.World.process(); } };
function until(f, done, what, limit = 30) { for (let i = 0; i < limit; i++) { if (done()) return; go(f); } assert.fail(`${what} within ${limit} ticks`); }
const chat = (f) => f.player.getPacketSender().getChatboxGroupId();
const menu = (f) => h.MultiChatboxPrompt.getPending(f.player);
const copy = (f) => (f.player.getArea() instanceof core.TemplatedInstanceArea ? f.player.getArea() : null);
const put = (f, x, y, z = 0) => f.player.moveTo(copy(f).sourceTile(x, y, z));
const climb = (f, objectId) => h.PM.emitCustomEvent("ladders:climb", { player: f.player, object: new core.GameObject(objectId, f.player.getLocation().clone(), 10, 0, null), objectId, clickType: 1, handled: false });
const state = (f) => [h.stage(f), ...QUEST_ITEMS.map((id) => f.player.getInventory().getAmount(id)), f.player.getSkillManager().getExperience(core.Skill.MINING)];

function player(t, { at, stage, items = [], attributes = {}, coins = 0 }) {
  const f = h.actor(t, { at, stage, done: ["death_to_the_dorgeshuun", "giant_dwarf", "the_dig_site"], attributes: { "account:onboarded": true, ...Object.fromEntries(Object.entries(attributes).map(([key, value]) => [KEY + key, value])) } });
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.DEFENCE, core.Skill.HITPOINTS, core.Skill.MAGIC, core.Skill.PRAYER]) skills.setMaxLevels(skill, 90, false).setCurrentLevels(skill, 90, false);
  const ids = core.ItemIdentifiers;
  for (const [id, amount] of [...items.map((id) => [id, 1]), [ids.LUMBRIDGE_TELEPORT, 1], [ids.LAW_RUNE, 10], [ids.AIR_RUNE, 30], [ids.EARTH_RUNE, 10]]) f.player.getInventory().add(new core.Item(id, amount), false);
  if (coins) f.player.getInventory().adds(I.COINS, coins);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  go(f, 2);
  return f;
}

async function begin(t, talk) {
  const f = player(t, talk);
  f.picks = [...(talk.picks ?? [])];
  f.npc = h.spawn(f, talk.npc, talk.by);
  f.npc.getMovementQueue().setBlockMovement(true);
  go(f);
  await send(f, { type: "npc_option", index: f.npc.getIndex(), clickType: 1 });
  until(f, () => chat(f) >= 0, "the first box");
  return f;
}
/** The click that goes on with what is up. */
function next(f) {
  const options = menu(f)?.options;
  return X.answer(f, options ? options.find((text) => f.picks[0]?.test(text)) ?? options[0] : null);
}
async function onward(f) {
  const click = next(f);
  if (menu(f)) f.picks.shift();
  await send(f, click);
  go(f);
  for (let i = 0; i < 4 && chat(f) < 0; i++) go(f);
}
/** As the world does it: their area first, then every plugin, then out of the world. */
function logout(f) {
  f.player.getArea()?.leave(f.player, true);
  f.player.setArea(null);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  core.World.getPlayers().remove(f.player);
}
/** The NPCs of the quest's scenes that are still the player's. */
const actorsOf = (f) => [...core.World.getNpcs()].filter((npc) => npc?.isRegistered() && npc.getOwner?.() === f.player && npc.getId() >= 5139 && npc.getId() <= 5162).map((npc) => npc.getId());
const quiet = (f) => { X.free(f, "free"); };


// ---- into the quest's scenes ----

/** Reads on until a line that starts so is up. */
async function readTo(f, words) {
  for (let i = 0; i < 90; i++) {
    if (h.shown(f)?.text?.startsWith(words)) return f;
    if (chat(f) >= 0) await send(f, next(f));
    go(f);
  }
  return assert.fail(`never "${words}"`);
}
const generals = (t) => begin(t, { npc: 670, by: [2958, 3511, 0], at: [2957, 3511, 0], stage: 5, attributes: FOLLOWING });
const tower = async (t) => {
  const f = player(t, { at: [2960, 3500, 0], stage: 6 });
  until(f, () => copy(f), "the fight");
  put(f, 2441, 5417);
  go(f, 2);
  climb(f, 23531);
  go(f, 4);
  return f;
};
const kidnap = async (t) => {
  const f = await tower(t);
  for (const npc of [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && [5157, 5158].includes(npc.getId()))) { npc.setHitpoints(0); core.World.getNpcs().remove(npc); }
  until(f, () => chat(f) >= 0, "the kidnapping");
  return f;
};
const tunnel = async (t) => {
  const f = player(t, { at: HOLE, stage: 9, attributes: MACED });
  climb(f, 23282);
  until(f, () => chat(f) >= 0, "the guard's line");
  go(f, 3);
  return f;
};
const sneaking = async (t) => { const f = await tunnel(t); for (let i = 0; i < 4; i++) { await send(f, next(f)); go(f); } go(f, 2); return f; };
const tracks = async (t) => {
  const f = await sneaking(t);
  put(f, 2413, 5527);
  climb(f, 23376);
  until(f, () => chat(f) >= 0, "Sigmund's speech");
  return f;
};
const fight = async (t) => {
  const f = player(t, { at: HOLE, stage: 9, attributes: { ...MACED, "sigmund-exposed": true } });
  climb(f, 23282);
  until(f, () => copy(f), "the tracks");
  go(f, 6);
  return f;
};
const opening = async (t) => {
  const f = player(t, { at: HOLE, stage: 10, attributes: { ...MACED, "sigmund-exposed": true, "mace-special-used": true } });
  climb(f, 23282);
  until(f, () => copy(f), "the tracks");
  go(f, 6);
  put(f, 2543, 5512);
  go(f);
  const tile = copy(f).sourceTile(2542, 5512, 0);
  await send(f, { type: "object_option", id: 23284, x: tile.getX(), y: tile.getY(), clickType: 1 });
  until(f, () => chat(f) >= 0, "the opening", 60);
  return f;
};

module.exports = { X, h, send, setup, get core() { return core; }, I, FOLLOWING, MACED, HOLE, BY_GENERALS, BY_TEGDAK, go, until, chat, menu, copy, put, climb, state, player, begin, next, onward, quiet, logout, actorsOf, readTo, generals, tower, kidnap, tunnel, sneaking, tracks, fight, opening };
