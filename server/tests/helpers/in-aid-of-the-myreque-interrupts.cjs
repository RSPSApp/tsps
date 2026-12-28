// Ways to break off a talk or a scene of In Aid of the Myreque: what the in-aid-of-the-myreque-* packet tests share.
// Real players, packets, maps and every plugin.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");
require("./clean-hook-log.cjs");
// The ticks run far enough for a star to land: the noticeboard stays in memory and writes no save.
require("../../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
const { impliedVarbits, STAGE, VARBIT } = require("../../plugins/quests/inaid/State.InAidOfTheMyreque");

const VARS = "in-aid-of-the-myreque:varbits", SAVE_VERSION = "in-aid-of-the-myreque:save-version";
const LUMBRIDGE = [3222, 3218], RUN_VARP = 173, SPELLBOOK = 218, EMOTES = 216, PRAYERS = 541, THICK_SKIN = 9, FADE = 174;
const REGIONS = [LUMBRIDGE, [3490, 3230], [3520, 3215], [3490, 9630], [3506, 9838], [3560, 3335], [2836, 4578], [3432, 3484], [3440, 9896], [3354, 9902],
  [3491, 9876], [3423, 9890]];
const DONE = ["in_search_of_the_myreque", "nature_spirit", "priest_in_peril", "the_restless_ghost"];

async function setup() {
  h.key = "in_aid_of_the_myreque";
  await h.setup(REGIONS, { definitions: true });
}

/** A player at `stage` with what the quest has given them by then; `items` are ids or [id, amount]. */
function actor(t, { stage, vars = {}, at, items = [], attributes = {} }) {
  const f = h.actor(t, { stage, at, done: DONE, attributes: { ...attributes, [SAVE_VERSION]: 2, [VARS]: { ...impliedVarbits(stage), ...vars }, "account:onboarded": true } });
  // The harness's own stage change brings every varbit of the stage with it.
  f.player.setAttribute(VARS, { ...f.player.getAttribute(VARS), ...vars });
  const { Skill, Item, ItemIdentifiers: I } = h.core, skills = f.player.getSkillManager();
  for (const skill of [Skill.MAGIC, Skill.MINING, Skill.CRAFTING, Skill.AGILITY, Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.HITPOINTS]) {
    skills.setMaxLevels(skill, 60, false).setCurrentLevel(skill, 60, false);
  }
  for (const entry of items) f.player.getInventory().add(new Item(...[entry].flat()), false);
  // What the teleport spell and the tablet need.
  for (const [id, amount] of [[I.LUMBRIDGE_TELEPORT, 1], [I.LAW_RUNE, 10], [I.AIR_RUNE, 30], [I.EARTH_RUNE, 10]]) f.player.getInventory().add(new Item(id, amount), false);
  // What the harness's record leaves out.
  const sender = f.player.getPacketSender();
  for (const name of ["sendSound", "sendInterface", "sendInterfaceAnimation"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.calls.push({ tick: f.tick, name, args }); return original(...args); };
  }
  h.ticks(f, 2);
  return f;
}

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const home = (f) => Math.abs(at(f)[0] - LUMBRIDGE[0]) < 12 && Math.abs(at(f)[1] - LUMBRIDGE[1]) < 12;
const varbit = (f, id) => Number(f.player.getAttribute(VARS)?.[id]) || 0;
const held = (f, id) => f.player.getInventory().getAmount(id);

/** The packet, answered now rather than on the next tick's turn. */
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}

const widget = (group, child, extra = {}) => ({ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, ...extra });

const spells = new Map();
/** The widget of a spell of the standard book, by its name. */
function spellWidget(name) {
  for (let child = 0; !spells.has(name) && child < 400; child++) {
    const uid = (SPELLBOOK << 16) | child;
    if (h.core.CacheDefinitions.getSpellName(uid, -1)?.toLowerCase() === name) spells.set(name, uid);
  }
  assert.ok(spells.has(name), `no ${name}`);
  return spells.get(name);
}

/** Exits that end in Lumbridge. The death is the real one, and the spell and the tablet are the client's clicks. */
const AWAY = {
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a teleport spell": (f) => send(f, widget(SPELLBOOK, spellWidget("lumbridge teleport") & 0xffff)),
  "a teleport tablet": (f) => {
    const itemId = h.core.ItemIdentifiers.LUMBRIDGE_TELEPORT;
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
    return send(f, { type: "inventory_action", itemId, slot, widgetId: 3214, option: "Break" });
  },
  "a move": (f) => { f.player.moveTo(new h.core.Location(...LUMBRIDGE, 0)); },
};

/** Clicks that leave the player where they are, or a tile on. */
const CLICKS = {
  "a one-tile walk": (f) => send(f, { type: "move", worldX: at(f)[0], worldY: at(f)[1] + 1, modifierFlags: 0 }),
  Escape: (f) => send(f, { type: "interface_close" }),
  "the run orb": (f) => send(f, { type: "varp_transmit", varpId: RUN_VARP, value: f.player.isRunningReturn() ? 0 : 1 }),
  "an emote": (f) => send(f, widget(EMOTES, 2, { slot: 0 })),
  "a side tab": (f) => send(f, widget(PRAYERS, THICK_SKIN)),
};

/** The player leaves the game as the world's own logout does it: their area first, then every plugin. */
function logout(f) {
  const area = f.player.getArea();
  if (area) h.PM.callArea(area, "leave", f.player, true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
}

/** A forced move of three ticks to the tile north, as an obstacle or a trap makes it. */
function forcedMove(f) {
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = h.core;
  TaskManager.submit(new ForceMovementTask(f.player, 3, new ForceMovement(f.player.getLocation().clone(), new Location(0, 1, 0), 0, 90, 0, -1)));
  assert.ok(f.player.getForceMovement(), "under way");
}

const OTHER_TEXT = "An unrelated line.";
/** Boxes that have nothing to do with the quest, each replacing what is on screen without a close: 229, 231, 217, 219, 193 and a talk. */
const OTHER_BOXES = {
  "a statement": (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, OTHER_TEXT))),
  "a lone 229": (f) => h.core.StatementDialogue.send(f.player, OTHER_TEXT),
  "a lone 231": (f) => new h.core.NpcDialogue(0, h.core.NpcIdentifiers.HANS, OTHER_TEXT).send(f.player),
  "a lone 217": (f) => h.core.PlayerDialogue.send(f.player, OTHER_TEXT, 588),
  "a 219": (f) => h.PM.createApi("InAidOtherBox").sendMultiChatboxPrompt(f.player, OTHER_TEXT, "Yes.", () => { f.otherPicked = true; }, "No.", () => {}),
  "a 193": (f) => h.core.ItemStatementDialogue.send(f.player, h.core.ItemIdentifiers.CHISEL, OTHER_TEXT),
  "another talk": (f) => h.PM.createApi("InAidOtherTalk").emitCustomEvent("npc-dialogue:start", { player: f.player, npcId: h.core.NpcIdentifiers.HANS }),
};
/** What is on screen in the chatbox: the box and whose it is. */
const box = (f) => [f.player.getPacketSender().getChatboxGroupId(), f.player.getPacketSender().getChatboxOwner()];
/** The other box answered as its player would: it still does what it is there for. */
async function useBox(f, name, what) {
  const other = box(f);
  if (name === "a 219") {
    await send(f, answer(f, "Yes."));
    assert.equal(f.otherPicked, true, `${what}: the menu's answer`);
    return;
  }
  await send(f, answer(f));
  if (name === "another talk") return assert.notDeepEqual([box(f), h.shown(f)?.text], [other, OTHER_TEXT], `${what}: the talk goes on`);
  assert.equal(box(f)[0], -1, `${what}: continued`);
}

const mounted = (f, group) => f.player.getPacketSender().getOpenSubInterfaces().some(({ groupId }) => groupId === group);
/** What opens over a talk as the game's own features open it: each gives the check that it is still there and works. */
const WINDOWS = {
  "the bank": (f) => {
    f.player.getBank(0).open();
    return () => assert.ok(f.player.getInterfaceId() === 12 && mounted(f, 12), "the bank is closed");
  },
  "a book": (f) => {
    f.player.getPacketSender().sendInterface(392);
    return () => assert.ok(f.player.getInterfaceId() === 392 && mounted(f, 392), "the book is closed");
  },
  "a creation menu": (f) => {
    const { CreationMenu } = require("../../dist/game/model/menu/CreationMenu");
    let made = 0;
    const menu = new CreationMenu(OTHER_TEXT, [h.core.ItemIdentifiers.CHISEL], { execute: (id, amount) => { made = amount; } });
    f.player.getPacketSender().sendCreationMenu(menu);
    return async (use) => {
      assert.ok(f.player.getCreationMenu() === menu && mounted(f, 270), "the menu is closed");
      if (!use) return;
      await send(f, { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 2 });
      assert.equal(made, 2, "the menu's answer");
    };
  },
  "a prompt": (f) => {
    let typed = null;
    const action = { execute: (text) => { typed = text; } };
    f.player.setEnteredSyntaxAction(action);
    f.player.getPacketSender().sendEnterInputPrompt(OTHER_TEXT);
    return async (use) => {
      assert.equal(f.player.getEnteredSyntaxAction(), action, "the prompt is gone");
      if (!use) return;
      await send(f, { type: "dialogue_input", value: "Hans" });
      assert.equal(typed, "Hans", "the prompt's answer");
    };
  },
};

/** The client's continue on the box it has up, or the click on a menu's option. */
function answer(f, pick = null) {
  if (pick !== null) {
    const options = h.MultiChatboxPrompt.getPending(f.player)?.options ?? [];
    return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf(pick) + 1 };
  }
  const group = f.player.getPacketSender().getChatboxGroupId();
  return { type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : group === 231 || group === 217 ? 5 : 0), childIndex: -1 };
}

/** One actor's test scope: the actor leaves the world after `play`, so a sweep over every line stays quick. */
async function each(play) {
  const hooks = [];
  try { return await play({ after: (hook) => hooks.push(hook) }); } finally {
    for (const hook of hooks.reverse()) hook();
    h.core.World.getNpcs().releaseHeldSlots();
  }
}

/** Nothing of a scene is left on the player. */
function free(f, what) {
  const sender = f.player.getPacketSender();
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
  assert.equal(f.player.isUntargetable(), false, `${what}: untargetable`);
  assert.equal(sender.subInterfaceTargets.has(FADE), false, `${what}: the fade is up`);
  // Nested sends during interface open/close are absent from the harness's top-level call list.
  for (const id of [542, 6719, 12139, 12393]) assert.equal(sender.getVarbit(id), 0, `${what}: varbit ${id}`);
}

/** The tile of a loc on the map, by its id, near a tile. */
function tileOf(id, [x, y, z], range = 12) {
  for (let dx = -range; dx <= range; dx++) for (let dy = -range; dy <= range; dy++) {
    if (h.core.MapObjects.get(id, new h.core.Location(x + dx, y + dy, z), null)) return [x + dx, y + dy, z];
  }
  return assert.fail(`no loc ${id} near ${x},${y}`);
}

module.exports = { h, setup, actor, at, tileOf, home, varbit, held, send, widget, spellWidget, answer, AWAY, CLICKS, OTHER_BOXES, OTHER_TEXT, WINDOWS, forcedMove, useBox, box, logout, each, free, LUMBRIDGE, STAGE, VARBIT, VARS };
