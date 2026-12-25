// Breaking off a talk, a scene or a timed step of The Fremennik Trials: what the fremennik-trials-stale-*,
// fremennik-trials-scene-interrupts and fremennik-trials-step-interrupts tests share. Real players, packets, maps and every plugin.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");

h.key = "fremennik_trials";
const LUMBRIDGE = [3222, 3218], RUN_VARP = 173, RELLEKKA = [2659, 3669, 0];
const KEY = "quest.fremennik_trials.";
const TRIAL = { REVELLER: 0, BARD: 1, MERCHANT: 2, NAVIGATOR: 3, SEER: 4, WARRIOR: 5, HUNTER: 6 };
const REGIONS = [[2659, 3669], [2631, 3667], [2664, 10093], [2644, 3657], [2631, 10004], [2665, 10037], [2626, 3598], [2772, 3623], [2738, 3638], [2710, 3471], LUMBRIDGE];

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const near = (f, [x, y]) => Math.abs(at(f)[0] - x) < 12 && Math.abs(at(f)[1] - y) < 12;
const lumbridge = () => new h.core.Location(...LUMBRIDGE, 0);

/** One actor's test scope: `each` runs `play` with it and takes the actor out of the world after, so a sweep stays quick. */
async function each(play) {
  const hooks = [];
  try { return await play({ after: (hook) => hooks.push(hook) }); } finally {
    for (const hook of hooks.reverse()) hook();
    h.core.World.getNpcs().releaseHeldSlots(); // as the world does at the end of a cycle
  }
}

const die = (f) => { f.player.setHitpoints(0); f.player.appendDeath(); };
const teleport = (type) => (f) => h.core.TeleportHandler.teleport(f.player, lumbridge(), h.core.TeleportType[type], false);
/** A forced move of `ticks` to `to`, Lumbridge or any other tile: the player stands where they were until it lands. */
function shove(f, to = LUMBRIDGE, ticks = 4) {
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = h.core, from = f.player.getLocation().clone();
  TaskManager.submit(new ForceMovementTask(f.player, ticks, new ForceMovement(from, new Location(to[0] - from.getX(), to[1] - from.getY(), 0), 0, 30, 0, -1)));
  assert.notEqual(f.player.getForceMovement(), null);
}
/** What takes the player away. The teleports have their own wind-up, and the forced move its way; the death is a real one. */
const INTERRUPTIONS = {
  death: die, teleport: teleport("NORMAL"), tablet: teleport("TELE_TAB"), move: (f) => f.player.moveTo(lumbridge()), "a forced move": (f) => shove(f),
};

/** The player leaves the game, as the world's own logout does it. */
function logout(f) {
  const area = f.player.getArea();
  if (area) h.PM.callArea(area, "leave", f.player, true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.core.TaskManager.cancelTasks(f.player.getIndex());
  h.core.TaskManager.cancelTasks(f.player);
}

/** Sends a packet and has it answered now, not on the next tick's turn. */
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}

const widget = (groupId, childId, extra = {}) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, ...extra });
const THICK_SKIN = [541, 9], HEAD_SLOT = [387, 15], SPELLBOOK = 218, EMOTES = 216, QUEST_LIST = [399, 7];
/** The spellbook's child with this spell. */
function spellChild(name) {
  for (let child = 0; child < 400; child++) {
    if (h.core.CacheDefinitions.getSpellName((SPELLBOOK << 16) | child, -1)?.toLowerCase() === name) return child;
  }
  return assert.fail(`no spell ${name}`);
}

/** What the clicks need to work: a worn cowl, a teleport tablet, and Varrock Teleport's level and runes. */
function equip(f) {
  const { Item, ItemIdentifiers: I, Equipment, Skill } = h.core, inventory = f.player.getInventory();
  f.player.getEquipment().setItem(Equipment.HEAD_SLOT, new Item(I.LEATHER_COWL, 1));
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 50, false).setCurrentLevel(Skill.MAGIC, 50, false);
  for (const [id, amount] of [[I.VARROCK_TELEPORT, 1], [I.LAW_RUNE, 10], [I.AIR_RUNE, 30], [I.FIRE_RUNE, 10]]) inventory.add(new Item(id, amount), false);
}

/** Everything a player can click while held, as packets. */
function clicks(f) {
  const [x, y] = at(f), orb = h.core.CacheDefinitions.getComponentId("orbs:prayerbutton"), itemId = h.core.ItemIdentifiers.VARROCK_TELEPORT;
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  return {
    "a walk": { type: "move", worldX: x + 1, worldY: y, modifierFlags: 0 },
    "Escape": { type: "interface_close" },
    "the run orb": { type: "varp_transmit", varpId: RUN_VARP, value: f.player.isRunningReturn() ? 0 : 1 },
    "a prayer": widget(...THICK_SKIN),
    "the quick prayers": widget(orb >>> 16, orb & 0xffff),
    "a worn item": widget(...HEAD_SLOT),
    "an emote": widget(EMOTES, 2, { slot: 0 }),
    "a quest list row": widget(...QUEST_LIST, { slot: 182, buttonNum: 2, option: "Read journal" }),
    "a teleport spell": widget(SPELLBOOK, spellChild("varrock teleport")),
    "a teleport tablet": { type: "inventory_action", itemId, slot, widgetId: 3214, option: "Break" },
  };
}

/** What those clicks would change. */
const state = (f) => ({
  at: at(f), line: h.shown(f)?.text ?? null, interface: f.player.getInterfaceId(), running: f.player.isRunningReturn(), teleporting: f.player.isTeleportingReturn(),
  prayers: [...f.player.getPrayerActive()], worn: f.player.getEquipment().getItems().map((item) => item?.getId()),
  carried: f.player.getInventory().getItems().map((item) => item?.getId()), blocked: f.player.getMovementQueue().isMovementBlocked(),
});

/** Sends each of them; none may change a thing, nor make an emote's movement. */
async function clicksDoNothing(f, what) {
  const before = state(f);
  for (const [name, packet] of Object.entries(clicks(f))) {
    const moves = f.animations.length;
    await send(f, packet);
    assert.deepEqual(state(f), before, `${name}, ${what}`);
    if (name === "an emote") assert.equal(f.animations.length, moves, `${name}, ${what}`);
  }
}

const bits = (trials) => Object.entries(trials).reduce((sum, [name, value]) => sum | (value << (TRIAL[name] * 3)), 0);
const trial = (f, name) => (Number(f.player.getAttribute(`${KEY}trials`)) >>> (TRIAL[name] * 3)) & 7;

/** A player on the quest: `trials` by name (1 started, 2 passed), `flags` the quest's bits, `items` ids or [id, amount]. */
function actor(t, { stage = 2, trials = {}, flags = 0, bard = 0, chain = 0, riddle = 3, items = [], at: tile = RELLEKKA, attributes = {} } = {}) {
  const f = h.actor(t, { stage, at: tile, done: [], attributes: {
    [`${KEY}trials`]: bits(trials), [`${KEY}flags`]: flags, [`${KEY}bard`]: bard, [`${KEY}merchant_chain`]: chain, [`${KEY}seer_riddle`]: riddle,
    "account:onboarded": true, ...attributes } });
  const { Skill, Item } = h.core, skills = f.player.getSkillManager();
  for (const skill of [Skill.WOODCUTTING, Skill.CRAFTING, Skill.FLETCHING, Skill.HITPOINTS, Skill.PRAYER]) skills.setMaxLevels(skill, 60, false).setCurrentLevel(skill, 60, false);
  for (const entry of items) {
    const [id, amount] = [].concat(entry);
    f.player.getInventory().add(new Item(id, amount ?? 1), false);
  }
  h.ticks(f, 2);
  return f;
}

/** Clicks an object's option, or uses a held item on it. */
const clickObject = (f, [id, x, y], clickType = 1) => send(f, { type: "object_option", id, x, y, clickType });
const useOnObject = (f, itemId, [id, x, y]) =>
  send(f, { type: "item_on_object", objectId: id, x, y, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: h.core.Inventory.INTERFACE_ID });
const useOnItem = (f, used, target) => send(f, { type: "inventory_use_on", itemId: used, slot: f.player.getInventory().getSlotForItemId(used),
  target: { kind: "inventory", slot: f.player.getInventory().getSlotForItemId(target) } });
/** The page and variant Talk-to picks. */
function startTalk(f, npcId, variant) {
  h.core.World.processCycle++;
  h.PM.emitCustomEvent("npc-dialogue:start", { player: f.player, npcId, ...(variant && { variant }) });
  h.tick(f);
}

/** What another plugin can lay over a talk's chatbox, by its interface: the chat heads' own two, a message box, an item box, a menu. */
const OVERLAYS = { "an NPC's line": 231, "a player's line": 217, "a message box": 229, "an item box": 193, "a menu": 219 };
/**
 * Lays one over the talk and has it continued on the same tick. Whether the talk was still under it: a scene ends as the box
 * opens, and then the box is on its own and closes with its continue.
 */
async function layOver(f, group) {
  const sender = f.player.getPacketSender();
  if (group === 193) h.core.ItemStatementDialogue.send(f.player, h.core.ItemIdentifiers.LOBSTER, "Another item.");
  else if (group === 219) h.MultiChatboxPrompt.showPrompt("test", f.player, "Another menu", ["One", () => {}, "Two", () => {}]);
  else sender.sendChatboxInterface(group).sendString("Another's words.", (group << 16) | 1);
  assert.equal(sender.getChatboxGroupId(), group);
  const under = group === 219 || f.player.getDialogueManager().isActive();
  if (group !== 219) await send(f, { type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : group === 193 ? 0 : 5), childIndex: -1 });
  return under;
}

const amount = (f, id) => f.player.getInventory().getAmount(id);
const itemsOf = (container) => container.getItems().filter((item) => item && item.getId() > 0 && item.getAmount() > 0).map((item) => `${item.getId()}x${item.getAmount()}`).sort();
const carried = (f) => itemsOf(f.player.getInventory());
const banked = (f) => [0, 1].flatMap((tab) => itemsOf(f.player.getBank(tab)));
const onGround = (f) => h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).map((lying) => lying.getItem().getId()).sort();
/** All that the quest keeps, and all it can pay. */
const saved = (f) => ({
  stage: h.stage(f),
  ...Object.fromEntries(["trials", "flags", "bard", "merchant_chain", "name"].map((key) => [key, f.player.getAttribute(KEY + key) ?? null])),
  xp: h.core.Skill.values().filter((skill) => skill.getIndex() >= 0).reduce((sum, skill) => sum + f.player.getSkillManager().getExperience(skill), 0),
  points: f.player.getAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE) ?? null,
  charges: f.player.getAttribute("enchanted-lyre:charges") ?? null,
});

module.exports = { h, KEY, TRIAL, LUMBRIDGE, RELLEKKA, REGIONS, INTERRUPTIONS, die, shove, at, near, each, logout, send, clicks, equip, state, clicksDoNothing, actor, trial, bits, clickObject, useOnObject, useOnItem, startTalk, OVERLAYS, layOver, amount, carried, banked, onGround, saved, widget };
