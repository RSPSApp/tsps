// A client can only click what it shows. The side tabs go when a scene closes them or a bank, shop or trade
// panel covers them, but the server would still act on a click sent for one.

const TOPLEVEL = 161;
/** Where a bank, shop, trade or exchange mounts its own side panel, over the tabs. */
const SIDE_MODAL_UID = (TOPLEVEL << 16) | 74;
/**
 * Each side tab: the toplevel child it is mounted at, its name, the groups mounted there, and the groups
 * shown inside those.
 */
const SIDE_TABS = [
  [76, "combat options", [593]],
  [77, "skills", [320]],
  // The journal's content container (629:43) holds its pages: the default diary, quest-list and
  // summary pages, the custom summary and the Leagues panels. The Adventure Paths panel (644)
  // also mounts as a side modal, so it is left to the mount chain.
  [78, "quest journal", [629], [259, 399, 712, 30015, 656, 736]],
  [79, "inventory", [149]],
  [80, "worn equipment", [387]],
  [81, "prayer book", [541]],
  [81, "quick prayers", [77]],
  [82, "spellbook", [218]],
  [83, "chat channel", [707], [7, 76, 701, 702]],
  [83, "chat channel", [727], [7, 76, 701, 702]],
  [84, "account", [109]],
  [85, "friends", [429]],
  [85, "ignore list", [432]],
  [86, "log out", [182]],
  [87, "settings", [116]],
  [88, "emotes", [216]],
  [89, "music", [239]],
];
/** Clicked group -> its slot, its name and the groups one of which has to be mounted at the slot. */
const TABS = new Map();
for (const [slot, name, mounted, inside = []] of SIDE_TABS) {
  for (const group of mounted) TABS.set(group, { slot, name, holders: [group] });
  for (const group of inside) TABS.set(group, { slot, name, holders: [...(TABS.get(group)?.holders ?? []), ...mounted] });
}
const COMBAT = 593;
const INVENTORY = 149;
const EMOTES = 216;
/**
 * The combat tab's special attack bars. The minimap orb does the same with no tab shown, so the click is
 * one a client can still make.
 */
const SPECIAL_ATTACK_CHILDREN = new Set([41, 57, 67]);
/** The varps a client transmits for a click on the combat tab: the attack style and auto retaliate. */
const COMBAT_VARPS = new Set([43, 172]);
/** The inventory container the wire packet's fixed widget id names. */
const INVENTORY_WIDGET_ID = 3214;
/** The worn-equipment container. No client sends it for inventory_move; the switch handler accepts it
 * and swaps backpack slots, so it needs the inventory tab too. */
const EQUIPMENT_WIDGET_ID = 1688;
/** The bank side panel's copy of the inventory container. */
const BANK_INVENTORY_WIDGET_ID = 5064;
/** The widget ids an inventory_move swaps inventory slots for. */
const INVENTORY_MOVE_WIDGET_IDS = new Set([undefined, INVENTORY_WIDGET_ID, EQUIPMENT_WIDGET_ID]);

/** The side tab groups a client has to show to send `message`. */
function tabsClicked(message, sender) {
  const group = (widgetId) => widgetId >>> 16;
  switch (message.type) {
    // The server takes these from the backpack whatever widget id they carry.
    case "inventory_action":
    case "inventory_use_on":
    case "item_on_player":
    case "item_on_npc":
    case "item_on_object":
    case "item_on_ground": return [INVENTORY];
    case "inventory_move":
      if (message.widgetId === BANK_INVENTORY_WIDGET_ID) return sender.getSubInterfaceAt?.(SIDE_MODAL_UID) ? [] : [INVENTORY];
      return INVENTORY_MOVE_WIDGET_IDS.has(message.widgetId) ? [INVENTORY] : [];
    case "widget_action": {
      const clicked = message.groupId ?? group(message.widgetId);
      const child = message.childId ?? (message.widgetId & 0xffff);
      return clicked === COMBAT && SPECIAL_ATTACK_CHILDREN.has(child) ? [] : [clicked];
    }
    case "widget_drag": return [group(message.sourceWidgetId), group(message.targetWidgetId)];
    case "widget_target": return [group(message.sourceWidgetId), group(message.targetWidgetId)];
    case "spell_on_npc":
    case "spell_on_player":
    case "spell_on_object":
    case "spell_on_ground": return [group(message.spellWidget)];
    case "varp_transmit": return COMBAT_VARPS.has(message.varpId) ? [COMBAT] : [];
    case "emote": return [EMOTES];
    default: return [];
  }
}

/**
 * The side tab a clicked group belongs to: one listed above, or a page mounted inside a tab's content
 * container (a journal panel at 629:43, say), found by walking its mount chain up to the tab's group.
 */
function tabOf(sender, group) {
  const listed = TABS.get(group);
  if (listed) return listed;
  const mounts = sender.getOpenSubInterfaces?.();
  if (!mounts) return undefined;
  const seen = new Set();
  let current = group;
  while (!seen.has(current)) {
    seen.add(current);
    const mount = mounts.find((candidate) => candidate.groupId === current);
    if (!mount) return undefined;
    const holder = mount.targetUid >>> 16;
    const tab = TABS.get(holder);
    if (tab) return tab;
    current = holder;
  }
  return undefined;
}

function shown(sender, { slot, holders }) {
  if (sender.getSubInterfaceAt?.(SIDE_MODAL_UID)) return false;
  const target = (TOPLEVEL << 16) | slot;
  const mounted = sender.getSubInterfaceAt?.(target);
  return mounted ? holders.includes(mounted.groupId) : !sender.isSubInterfaceClosed?.(target);
}

/** Throws if `message` clicks a side tab `player`'s client does not show. */
function assertTabShown(player, message) {
  const sender = player.getPacketSender?.();
  if (!sender) return;
  for (const group of tabsClicked(message, sender)) {
    const tab = tabOf(sender, group);
    if (tab && !shown(sender, tab)) {
      throw new Error(`The ${tab.name} tab is hidden (closed, or covered by another panel), so it cannot be clicked`);
    }
  }
}

module.exports = { assertTabShown };
