// Ways to break off a talk, a crossing or a swing of Tears of Guthix: what the tears-of-guthix-* interrupt tests share.
// Real players, packets, maps and every plugin.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");
require("./clean-hook-log.cjs");
// The ticks run far enough for a star to land: the noticeboard stays in memory and writes no save.
require("../../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();

const LUMBRIDGE = [3222, 3218], CHASM = 2, BESIDE_JUNA = [3251, 9516, CHASM];
const JUNA = 3193, RUN_VARP = 173, INVENTORY = 149, SPELLBOOK = 218, EMOTES = 216, PRAYERS = 541, THICK_SKIN = 9;

const lumbridge = () => new h.core.Location(...LUMBRIDGE, 0);
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const home = (f) => Math.abs(at(f)[0] - LUMBRIDGE[0]) < 12 && Math.abs(at(f)[1] - LUMBRIDGE[1]) < 12;

/** The packet, answered now rather than on the next tick's turn. */
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}

const widget = (group, child, extra = {}) => ({ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, ...extra });

function spellChild(name) {
  for (let child = 0; child < 400; child++) {
    if (h.core.CacheDefinitions.getSpellName((SPELLBOOK << 16) | child, -1)?.toLowerCase() === name) return child;
  }
  return assert.fail(`no spell ${name}`);
}

/** Gives what the spell and the tablet need. */
function readyToTeleport(f) {
  const { Item, ItemIdentifiers: I, Skill } = h.core;
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 50, false).setCurrentLevel(Skill.MAGIC, 50, false);
  for (const [id, amount] of [[I.LUMBRIDGE_TELEPORT, 1], [I.LAW_RUNE, 10], [I.AIR_RUNE, 30], [I.EARTH_RUNE, 10]]) f.player.getInventory().add(new Item(id, amount), false);
}

/** Exits that end in Lumbridge. The death is the real one, and the spell and the tablet are the client's clicks. */
const AWAY = {
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a teleport spell": (f) => send(f, widget(SPELLBOOK, spellChild("lumbridge teleport"))),
  "a teleport tablet": (f) => {
    const itemId = h.core.ItemIdentifiers.LUMBRIDGE_TELEPORT;
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
    return send(f, { type: "inventory_action", itemId, slot, widgetId: 3214, option: "Break" });
  },
  "a move": (f) => { f.player.moveTo(lumbridge()); },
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

/** Boxes that have nothing to do with the quest: a talk of one line, a box sent on its own, a menu, an item box and another NPC's talk. */
const OTHER_BOXES = {
  "a statement": (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, OTHER_TEXT))),
  "a lone message box": (f) => h.core.StatementDialogue.send(f.player, OTHER_TEXT),
  "a menu": (f) => h.PM.createApi("TearsOfGuthixOtherBox").sendMultiChatboxPrompt(f.player, OTHER_TEXT, "Yes.", () => {}, "No.", () => {}),
  "an item box": (f) => h.core.ItemStatementDialogue.send(f.player, h.core.ItemIdentifiers.CHISEL, OTHER_TEXT),
  "another talk": (f) => h.PM.createApi("TearsOfGuthixOtherTalk").emitCustomEvent("npc-dialogue:start", { player: f.player, npcId: h.core.NpcIdentifiers.HANS }),
};
const OTHER_TEXT = "An unrelated line.";

/** What is on screen in the chatbox: the box and whose it is. */
const box = (f) => [f.player.getPacketSender().getChatboxGroupId(), f.player.getPacketSender().getChatboxOwner()];

/**
 * The client gone, as the world takes a player out: after a tick's tasks, once no death holds them (World.process).
 * Returns the tile they were on just before.
 */
function queuedLogout(f) {
  const { World, TaskManager } = h.core;
  for (let i = 0; i < 40; i++) {
    World.processCycle++;
    TaskManager.process();
    if (!f.player.readyToLeaveWorld()) continue;
    const from = at(f);
    f.player.onLogout();
    f.player.setRegistered(false);
    return from;
  }
  return assert.fail("still in the world");
}

/** One actor's test scope: the actor leaves the world after `play`, so a sweep over every line stays quick. */
async function each(play) {
  const hooks = [];
  try { return await play({ after: (hook) => hooks.push(hook) }); } finally {
    for (const hook of hooks.reverse()) hook();
    h.core.World.getNpcs().releaseHeldSlots();
  }
}

module.exports = { h, LUMBRIDGE, CHASM, BESIDE_JUNA, JUNA, INVENTORY, AWAY, CLICKS, at, home, send, widget, readyToTeleport, logout, queuedLogout, each, OTHER_BOXES, box };
