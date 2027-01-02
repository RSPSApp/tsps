// Shared by tests/underground-pass-{stale-lines,boxes,scene-exits}.test.cjs: every way out of a talk, a box or a scene, each
// by the thing itself: the packet a client sends for a click, the real spell and tablet, a real death, forced move and
// logout, and the calls by which other features open their own windows. `f` is an actor of either quest harness.
const assert = require("node:assert/strict");
const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");

const TABLET = 8007; // Varrock teleport
const MAIN_TARGET = (161 << 16) | 16, FRIENDS_SETUP = 94, BANK = 12, MAKE_MENU = 270;
const LUMBRIDGE = [3222, 3218, 0];

module.exports = function exits(getCore) {
  const send = (f, packet) => f.connection.dispatch([packet]);
  const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
  const move = (dx, dy) => (f) => send(f, { type: "move", worldX: tile(f)[0] + dx, worldY: tile(f)[1] + dy, modifierFlags: 0, run: false });
  const slotOf = (f, id) => f.player.getInventory().getSlotForItemId(id);

  /** Runes and a tablet for LEAVE's own teleports, and the level to cast. */
  const FARE = [[563, 5], [554, 5], [556, 15], [TABLET, 2]];
  function fare(f) {
    const core = getCore();
    for (const [id, amount] of FARE) f.player.getInventory().add(new core.Item(id, amount), false);
    f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 60, false).setCurrentLevels(core.Skill.MAGIC, 60, false);
  }

  /** The teleports a player clicks. */
  const TELEPORTS = {
    "a teleport spell": (f) => {
      const { widgetId } = getCore().CacheDefinitions.getSpellByName("Varrock Teleport");
      return send(f, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 });
    },
    "a teleport tablet": (f) => send(f, { type: "inventory_action", itemId: TABLET, slot: slotOf(f, TABLET), widgetId: 149 << 16, option: "Break" }),
  };

  /** What takes the player out of it. */
  const LEAVE = {
    "moved away": (f) => f.player.moveTo(new (getCore().Location)(...LUMBRIDGE)),
    "moved to their own tile": (f) => f.player.moveTo(f.player.getLocation().clone()),
    "a teleport's cast": (f) => getCore().TeleportHandler.teleport(f.player, new (getCore().Location)(...LUMBRIDGE), getCore().TeleportType.NORMAL, false),
    "a forced move": (f) => {
      const { TaskManager, ForceMovementTask, ForceMovement, Location } = getCore();
      const task = new ForceMovementTask(f.player, 6, new ForceMovement(f.player.getLocation().clone(), new Location(0, -1, 0), 0, 170, 2, 0));
      TaskManager.submit(task);
      return task;
    },
    "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  };

  /** A player's own clicks. */
  const CLICKS = {
    "a one-tile walk": move(-1, 0),
    "a walk across the map": move(-9, 7),
    Escape: (f) => send(f, { type: "interface_close" }),
    "the run orb": (f) => send(f, { type: "varp_transmit", varpId: 173, value: 0 }),
    "an emote": (f) => send(f, { type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, buttonNum: 1, slot: 2 }),
    "a side tab": (f) => send(f, { type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1, slot: -1, itemId: -1 }),
  };

  /** Another feature's window, by its own call, and whether it is still up. */
  const WINDOWS = {
    "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === BANK && f.player.getPacketSender().isSubInterfaceOpen(BANK)],
    "a modal": [(f) => f.player.getPacketSender().sendSubInterface(MAIN_TARGET, FRIENDS_SETUP, 0),
      (f) => f.player.getPacketSender().getSubInterfaceAt(MAIN_TARGET)?.groupId === FRIENDS_SETUP],
    "a make menu": [(f) => f.player.getPacketSender().sendCreationMenu(new CreationMenu("What would you like to make?", [1985], { execute() {} })),
      (f) => f.player.getCreationMenu() != null && f.player.getPacketSender().isSubInterfaceOpen(MAKE_MENU)],
    "an amount prompt": [(f) => {
      f.player.setEnteredAmountAction({ execute() {} });
      f.player.getPacketSender().sendEnterAmountPrompt("How many?");
    }, (f) => f.player.getPacketSender().hasInputPrompt()],
  };
  /** A custom main interface that stays up through a click and that its player goes on playing under. */
  const PANEL = 30198;
  function openPanel(f) {
    const { CustomInterfaceRegistry } = getCore();
    if (!CustomInterfaceRegistry.get(PANEL)) {
      CustomInterfaceRegistry.register({ groupId: PANEL, widgets: [], lifecycle: { persistOnWorldInteraction: true, blocksGameplay: false } });
    }
    f.player.setInterfaceId(PANEL);
    f.player.getPacketSender().sendSubInterface(MAIN_TARGET, PANEL, 0);
  }
  const OTHER = "Another feature's box.";
  const otherBox = (f) => {
    getCore().StatementDialogue.send(f.player, OTHER);
    f.other = f.player.getPacketSender().getChatboxOwner();
  };
  /** Whether that box is the one that is up. */
  const otherUp = (f) => {
    const sender = f.player.getPacketSender();
    return sender.getChatboxGroupId() === 229 && sender.getChatboxOwner() === f.other;
  };

  return { openPanel, LEAVE, TELEPORTS, otherUp, CLICKS, WINDOWS, OTHER, otherBox, fare, tile, send, assert, LUMBRIDGE };
};
