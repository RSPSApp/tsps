// Every way out of a talk, a menu or a scene of Enakhra's Lament, for enakhras-lament-stale-lines and
// enakhras-lament-interruptions. Real players, packets, maps and every plugin.
const assert = require('node:assert/strict');
const h = require('../quest-capture-harness.cjs');

const LUMBRIDGE = [3222, 3218, 0], VARROCK = [3213, 3424, 0];
const INVENTORY = 149, WORN = 387, PRAYERS = 541, EMOTES = 216, RUN_VARP = 173;

const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const near = (f, [x, y, z], reach = 12) => {
  const at = where(f);
  return at[2] === z && Math.max(Math.abs(at[0] - x), Math.abs(at[1] - y)) <= reach;
};
/** Has a packet answered now, not on the next tick's turn. */
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}
const widget = (groupId, childId, extra = {}) => ({ type: 'widget_action', widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, slot: -1, itemId: -1, ...extra });
const slotOf = (f, itemId) => f.player.getInventory().getSlotForItemId(itemId);

/** What the clicks below need: a worn cape, one to put on, a teleport tablet, and Varrock Teleport's level and runes. */
function equip(f) {
  const { Item, ItemIdentifiers: I, Equipment, Skill } = h.core;
  f.player.getEquipment().setItem(Equipment.CAPE_SLOT, new Item(I.BLACK_CAPE, 1));
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 99, false).setCurrentLevels(Skill.MAGIC, 99, false);
  for (const [id, amount] of [[I.VARROCK_TELEPORT, 1], [I.LAW_RUNE, 10], [I.AIR_RUNE, 30], [I.FIRE_RUNE, 10], [I.LEATHER_BOOTS, 1]]) {
    assert.ok(f.player.getInventory().add(new Item(id, amount), false), 'room for it');
  }
}

/** Every click a player can still make, as packets. */
const CLICKS = {
  'a walk': (f) => ({ type: 'move', worldX: where(f)[0], worldY: where(f)[1] + 1, modifierFlags: 0, run: false }),
  Escape: () => ({ type: 'interface_close' }),
  'the run orb': (f) => ({ type: 'varp_transmit', varpId: RUN_VARP, value: f.player.isRunningReturn() ? 0 : 1 }),
  'a prayer': () => widget(PRAYERS, 9),
  'a worn item': () => widget(WORN, 16),
  'an item to wear': (f) => widget(INVENTORY, 0, { buttonNum: 3, slot: slotOf(f, h.core.ItemIdentifiers.LEATHER_BOOTS), itemId: h.core.ItemIdentifiers.LEATHER_BOOTS }),
  'an item dropped': (f) => ({ type: 'inventory_action', widgetId: 3214, option: 'Drop', optionIndex: 5, itemId: h.core.ItemIdentifiers.LEATHER_BOOTS, slot: slotOf(f, h.core.ItemIdentifiers.LEATHER_BOOTS) }),
  'an emote': () => widget(EMOTES, 2, { slot: 0 }),
};
/** And the two teleports, which start from any of the quest's places. */
const TELEPORTS = {
  'a teleport tablet': (f) => ({ type: 'inventory_action', widgetId: 3214, option: 'Break', itemId: h.core.ItemIdentifiers.VARROCK_TELEPORT, slot: slotOf(f, h.core.ItemIdentifiers.VARROCK_TELEPORT) }),
  'a teleport spell': () => {
    const { widgetId } = h.core.CacheDefinitions.getSpellByName('Varrock Teleport');
    return widget(widgetId >>> 16, widgetId & 0xffff);
  },
};

const moveTo = (f, tile) => f.player.moveTo(new h.core.Location(...tile));
function die(f) { f.player.setHitpoints(0); f.player.appendDeath(); }
/** The player leaves the game as the world's own logout does it: their area first, then every plugin. */
function logout(f) {
  const area = f.player.getArea();
  if (area) h.PM.callArea(area, 'leave', f.player, true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
}

/** One actor's own test scope: it leaves the world as soon as `play` is over, so that a sweep over every line stays quick. */
async function each(play) {
  const hooks = [];
  try { return await play({ after: (hook) => hooks.push(hook) }); } finally {
    for (const hook of hooks.reverse()) hook();
    h.core.World.getNpcs().releaseHeldSlots(); // as the world does at the end of a cycle
  }
}

module.exports = { h, LUMBRIDGE, VARROCK, CLICKS, TELEPORTS, where, near, send, equip, moveTo, die, logout, each };
