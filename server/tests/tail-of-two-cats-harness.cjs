// What A Tail of Two Cats' tests share: the player with the catspeak amulet and a cat, a talk brought to one of its lines,
// and what the quest keeps. On quest-capture-harness.cjs: real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");
h.key = "a_tail_of_two_cats";

const ITEM = { AMULET: 4677, AMULET_E: 6544, HELL_KITTEN: 7583, DEATH_RUNE: 560, CHORES: 6545, PRESENT: 6542, MOUSE_TOY: 6541, LAMP: 6543, NURSE_HAT: 6548 };
/** World spawns; HILD's and GERTRUDE's as recorded. */
const NPC = { UNFERTH: 6202, HILD: 4112, BOB: 4113, GERTRUDE: 3500, RELDO: 4242, SPHINX: 4209, APOTHECARY: 5036, HELL_KITTEN: 5597 };
const HOUSE = [2919, 3557, 0], FAR = [3222, 3218, 0], REGIONS = [[2919, 3557], [3222, 3218]];

/** `cat`: "following", "carried" (in the pack) or null. */
function actor(t, stage, { at = HOUSE, cat = "following", amulet = ITEM.AMULET_E, items = [], attributes = {} } = {}) {
  h.core.World.getNpcs().releaseHeldSlots(); // World.process does this every tick; the harness's tick does not
  const f = h.actor(t, { stage, at, done: ["gertrudes_cat", "ictlharins_little_helper"], attributes });
  if (amulet) f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(amulet, 1));
  if (cat === "following") {
    const request = { player: f.player, itemId: ITEM.HELL_KITTEN, following: false };
    h.PM.emitCustomEvent("pets:summon", request);
    assert.equal(request.following, true);
  } else if (cat === "carried") f.player.getInventory().adds(ITEM.HELL_KITTEN, 1);
  for (const [id, amount = 1] of items) f.player.getInventory().adds(id, amount);
  f.heads = [];
  const sender = f.player.getPacketSender(), send = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (widget, id) => {
    if ([217, 231].includes(widget >> 16)) f.heads.push(id);
    return send(widget, id);
  };
  return f;
}

/** Talks to `npc`, spawned beside the player, up to the line that starts with `shows`; `picks` answer the menus. */
async function talkTo(f, npc, shows, picks = []) {
  const at = f.player.getLocation(), queue = [...picks];
  f.npc = h.spawn(f, npc, [at.getX() + 1, at.getY(), at.getZ()]);
  f.npc.getMovementQueue().setBlockMovement(true);
  await h.talk(f, f.npc);
  for (let i = 0; i < 200; i++) {
    const line = h.shown(f);
    if (!line) assert.fail(`the talk ended before "${shows}": ${JSON.stringify(f.said.slice(-3))}`);
    if (line.text.startsWith(shows)) return line;
    if (line.who === "menu") await h.choose(f, queue.shift() ?? line.text.split("|")[0]);
    else await h.continueLine(f);
  }
  return assert.fail(`never reached "${shows}"`);
}

const count = (f, id) => f.player.getInventory().getAmount(id);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const group = (f) => f.player.getPacketSender().getChatboxGroupId();
/** The quest's stage and attributes, and all the player carries. */
const kept = (f) => JSON.stringify([h.stage(f), ["flags", "chores", "hat"].map((name) => f.player.getAttribute(`quest.a_tail_of_two_cats.${name}`) ?? 0),
  f.player.getInventory().getItems().map((item) => [item?.getId() ?? -1, item?.getAmount() ?? 0])]);

/** What takes a player out of a talk or a scene. */
const WAYS_OUT = {
  "moved away": (f) => f.player.moveTo(new h.core.Location(...FAR)),
  "moved onto their own tile": (f) => f.player.moveTo(f.player.getLocation().clone()),
  "in a teleport": (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(...FAR), h.core.TeleportType.NORMAL, false),
  "in a forced move": (f) => h.core.TaskManager.submit(new h.core.ForceMovementTask(f.player, 5,
    new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 150, 1, 819))),
  dead: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
};
const MAIN_TARGET = (161 << 16) | 16, MODAL_GROUP = 94, MAKE_MENU = 270, BANK = 12;
/** The windows other features open over a chatbox, by their own calls, and whether each is still up. */
const WINDOWS = {
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getPacketSender().isSubInterfaceOpen(BANK)],
  "a main modal": [(f) => f.player.getPacketSender().sendSubInterface(MAIN_TARGET, MODAL_GROUP, 0), (f) => f.player.getPacketSender().getSubInterfaceAt(MAIN_TARGET)?.groupId === MODAL_GROUP],
  "a make menu": [(f) => {
    const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
    f.player.getPacketSender().sendCreationMenu(new CreationMenu("What would you like to make?", [ITEM.LAMP], { execute() {} }));
  }, (f) => f.player.getCreationMenu() != null && f.player.getPacketSender().isSubInterfaceOpen(MAKE_MENU)],
  "an amount prompt": [(f) => { f.player.setEnteredAmountAction({ execute() {} }); f.player.getPacketSender().sendEnterAmountPrompt("How many?"); }, (f) => f.player.getPacketSender().hasInputPrompt()],
  "a text prompt": [(f) => { f.player.setEnteredSyntaxAction({ execute() {} }); f.player.getPacketSender().sendEnterInputPrompt("Name?"); }, (f) => f.player.getPacketSender().hasInputPrompt()],
};

const walkTo = (x, y) => ({ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false });
const walk = (f, dx) => walkTo(f.player.getLocation().getX() + dx, f.player.getLocation().getY());
const tab = (widget, child) => ({ type: "widget_action", widgetId: (widget << 16) | child, groupId: widget, childId: child, buttonNum: 1, opId: 1, slot: -1, itemId: -1 });
/** Clicks that change nothing of the quest. */
const CLICKS = {
  Escape: () => ({ type: "interface_close" }),
  "a walk": (f) => walk(f, 1),
  "a walk onto their own tile": (f) => walk(f, 0),
  "the run orb": (f) => ({ type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }),
  "an emote": () => tab(216, 2),
  "a prayer": () => tab(541, 9),
  "worn equipment": () => tab(387, 1),
};

module.exports = { h, ITEM, NPC, HOUSE, FAR, REGIONS, actor, talkTo, count, varbit, group, kept, WAYS_OUT, WINDOWS, CLICKS, walkTo };
