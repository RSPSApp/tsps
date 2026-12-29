// What Regicide's exit tests share (regicide-exits, regicide-window-exits): the actor, the ways out of a scene, what other
// features open over it, and whether anything of it still holds the player.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");
const { CreationMenu } = require("../../dist/game/model/menu/CreationMenu");

const BITS = "quest.regicide.varp329", HAD_TAR = 1 << 4, GIVEN_RABBIT = 1 << 3, DOWN_WELL = 1 << 1;
const AT = { swamp: [2262, 3128, 0], still: [2928, 3212, 0], furnace: [2975, 3369, 0], catapult: [2183, 3188, 0], cave: [2311, 3216, 0],
  forest: [2234, 3149, 0], leaves: [2269, 3204, 0], sticks: [2238, 3182, 0], wire: [2220, 3152, 0], log: [2202, 3237, 0], pit: [2314, 9657, 0],
  road: [2603, 3297, 0], footprints: [2240, 3149, 0], inCave: [2314, 9624, 0], lathas: [2580, 3292, 1], tent: [2314, 4550, 0], lumbridge: [3222, 3218, 0], varrock: [3213, 3424, 0] };
const NPC = { LAZY_GUARD: 1114, IDRIS: 3414, ESSYLLT: 3415, MORVRAN: 3416, FOREST_GUARD: 639, MESSENGER: 3439, ARIANWYN: 3432, LATHAS: 9228 };
const DEATH = 9855;
const ITEM = { BARREL: 3216, TAR: 3220, NAPHTHA: 3221, FUSED: 3219, SULPHUR: 3209, SULPHUR_DUST: 3215, LIMESTONE: 3211, QUICKLIME: 3213, PESTLE: 233,
  TINDERBOX: 590, RABBIT: 3228, COAL: 453, BOOK: 3230, KINGS_MESSAGE: 3206, IORWERTHS_MESSAGE: 3207, COINS: 995, LAW: 563, AIR: 556, FIRE: 554, TABLET: 8007 };
const BANK = 12, LETTER = 463, STILL = 286, SCROLL = 153, MAKE_MENU = 270, FRIENDS_SETUP = 94, INDEXED_BOOK = 680;
const MAIN_TARGET = (161 << 16) | 16, ATMOSPHERE = (161 << 16) | 1, BUSY = 12393;
let core;

async function setup() {
  h.key = "regicide";
  await h.setup(Object.values(AT).map(([x, y]) => [x, y]));
  core = h.core;
}

function actor(t, where, { stage = 11, items = [], bits = 0 } = {}) {
  const f = h.actor(t, { stage, at: AT[where], items, done: ["underground_pass"], attributes: { [BITS]: bits } });
  for (const skill of ["AGILITY", "CRAFTING", "HITPOINTS", "MAGIC"]) {
    f.player.getSkillManager().setMaxLevels(core.Skill[skill], 60);
    f.player.getSkillManager().setCurrentLevel(core.Skill[skill], 60, false);
  }
  for (const [id, amount] of [[ITEM.LAW, 1], [ITEM.AIR, 3], [ITEM.FIRE, 1], [ITEM.TABLET, 1]]) f.player.getInventory().add(new core.Item(id, amount), false);
  return f;
}
const sender = (f) => f.player.getPacketSender();
const slot = (f, id) => f.player.getInventory().getSlotForItemId(id);
const count = (f, id) => f.player.getInventory().getAmount(id);
const said = (f, text) => f.messages.filter((message) => String(message.text).startsWith(text)).length;
const bits = (f) => Number(f.player.getAttribute(BITS)) | 0;
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const move = (f, to) => f.player.moveTo(new core.Location(...to));
const mine = (f, ...ids) => Array.from(core.World.getNpcs()).filter((npc) => npc && ids.includes(npc.getId()) && npc.getOwner?.() === f.player);
const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
const logout = (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
const until = (f, done, ticks = 20) => { for (let i = 0; i < ticks && !done(); i++) h.tick(f); assert.ok(done(), String(done)); };
const press = (f, widgetId, slotAt = -1) => f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: slotAt, itemId: -1, buttonNum: 1, opId: 1 }]);
const click = (f, [id, x, y], clickType = 1) => h.dispatch(f, { type: "object_option", id, x, y, clickType });
const useOnLoc = (f, item, [id, x, y]) => h.dispatch(f, { type: "inventory_use_on", slot: slot(f, item), itemId: item, target: { kind: "loc", id, x, y } });

/** Ways out that take the player from the scene. */
const LEAVE = {
  "moved far": (f) => move(f, AT.varrock),
  "a teleport spell": (f) => press(f, core.CacheDefinitions.getSpellByName("Varrock Teleport").widgetId),
  "a teleport tablet": (f) => f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: slot(f, ITEM.TABLET), itemId: ITEM.TABLET, option: "Break" }]),
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
};
/** What a player may do on the spot. */
const STAY = {
  "Escape": (f) => f.connection.dispatch([{ type: "interface_close" }]),
  "the run orb": (f) => f.connection.dispatch([{ type: "varp_transmit", varpId: 173, value: 1 }]),
  "an emote": (f) => f.connection.dispatch([{ type: "emote", index: 0, loop: false }]),
  "a side tab": (f) => press(f, (161 << 16) | 59),
  "a one-tile walk": (f) => { const [x, y] = tile(f); return f.connection.dispatch([{ type: "move", worldX: x + 1, worldY: y, modifierFlags: 0, run: false }]); },
};
const forced = (f) => core.TaskManager.submit(new core.ForceMovementTask(f.player, 3,
  new core.ForceMovement(f.player.getLocation().clone(), new core.Location(1, 0, 0), 0, 90, 0, -1)));
/** What other features open, by their own calls, and whether it is still up. */
const COVER = {
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === BANK && sender(f).isSubInterfaceOpen(BANK)],
  "a main modal": [(f) => sender(f).sendSubInterface(MAIN_TARGET, FRIENDS_SETUP, 0), (f) => sender(f).getSubInterfaceAt(MAIN_TARGET)?.groupId === FRIENDS_SETUP],
  "a make menu": [(f) => sender(f).sendCreationMenu(new CreationMenu("What would you like to make?", [ITEM.BOOK], { execute() {} })),
    (f) => f.player.getCreationMenu() != null && sender(f).isSubInterfaceOpen(MAKE_MENU)
      && f.calls.filter(({ name, args }) => name === "sendSubInterface" && args[1] === MAKE_MENU).length === 1],
  "an amount prompt": [(f) => { f.player.setEnteredAmountAction({ execute() {} }); sender(f).sendEnterAmountPrompt("How many?"); }, (f) => f.player.getEnteredAmountAction() != null],
  "a text prompt": [(f) => { f.player.setEnteredSyntaxAction({ execute() {} }); sender(f).sendEnterInputPrompt("Whose?"); }, (f) => f.player.getEnteredSyntaxAction() != null],
  "another's box": [(f) => core.StatementDialogue.send(f.player, "Another matter."), (f) => sender(f).getChatboxGroupId() === 229 && sender(f).getChatboxOwner() === undefined],
};

/** Nothing of a scene holds the player any more. */
function free(f, what) {
  assert.ok(!(sender(f).getVarbit(BUSY) > 0), `${what}: busy is off`);
  assert.equal(sender(f).getSubInterfaceAt(ATMOSPHERE), undefined, `${what}: no overlay`);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: free to walk`);
  assert.ok(!f.player.getDialogueManager().isActive() || h.shown(f), `${what}: no talk without a box`);
}

module.exports = { setup, AT, NPC, ITEM, BITS, HAD_TAR, GIVEN_RABBIT, DOWN_WELL, DEATH, BANK, LETTER, STILL, SCROLL, INDEXED_BOOK, ATMOSPHERE, BUSY, actor, sender, slot, count, said, bits, tile, move, mine, login, logout, until, press, click, useOnLoc, LEAVE, STAY, COVER, forced, free };
