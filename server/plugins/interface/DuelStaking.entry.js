const { FLAG_OP1, TYPE_GRAPHIC, TYPE_TEXT, createWidgetGroup } = require("./widgetGroup");
const { EQUIPMENT_SLOTS, addEquipmentWidgets } = require("../modes/pvp/PresetsWidget.PvpMode");
const OPTIONS = 30011;
const CACHE_OPTIONS = 755;
const CACHE_ACCEPT = 86;
const COINS = 995;
const CACHE_HIDDEN = [2, 3, 5, 29, 42, 70, 82, 83, 84, 88, 98]
  .map(component => (CACHE_OPTIONS << 16) | component);
const MAIN_MODAL_UID = (161 << 16) | 16;
const SIDE_MODAL_UID = (161 << 16) | 74;
/** The inventory beside the staking window (interface.equipment_side), with the options that stake from it. */
const STAKE_SIDE = 85;
const STAKE_OPTIONS = ["Stake-1", "Stake-5", "Stake-10", "Stake-All", "Stake-X"];
const STAKE_EVENTS = 1180734;
const uid = (group, child) => (group << 16) | child;

function createStaking({ sessionFor, snapshot, showOptions, setRules, allowStake, opponentOf }, api) {
  const { World, DuelRule, PlayerStatus } = api.core;
  const UI = {
    ROOT: 0, TITLE: 6,
    YOUR_STAKE_LABEL: 10, OPPONENT_STAKE_LABEL: 11,
    YOUR_ITEMS: 12, YOUR_SCROLLBAR: 13, OPPONENT_ITEMS: 14, OPPONENT_SCROLLBAR: 15,
  };
  const EQUIPMENT_UI = { backgroundStart: 100, placeholderStart: 120, itemStart: 140 };
  const RULE_ROWS = [
    [30, DuelRule.NO_RANGED, "No Ranged", 15, 164],
    [31, DuelRule.NO_MELEE, "No Melee", 15, 186],
    [32, DuelRule.NO_MAGIC, "No Magic", 15, 208],
    [33, DuelRule.NO_SPECIAL_ATTACKS, "No Sp. Atk", 15, 230],
    [34, DuelRule.FUN_WEAPONS, "Fun Weapons", 15, 252],
    [35, DuelRule.NO_FORFEIT, "No Forfeit", 15, 274],
    [36, DuelRule.NO_POTIONS, "No Drinks", 364, 171],
    [37, DuelRule.NO_FOOD, "No Food", 364, 193],
    [38, DuelRule.NO_PRAYER, "No Prayer", 364, 215],
    [39, DuelRule.NO_MOVEMENT, "No Movement", 364, 237],
    [40, DuelRule.LOCK_WEAPON, "No Weapon Switching", 364, 259],
    [41, DuelRule.SHOW_INVENTORIES, "Show Inventories", 364, 281],
  ].map(([component, rule, text, x, y]) => ({ component, rule, text, x, y }));
  const OPTION_RULE_BUTTONS = new Map(RULE_ROWS.map(({ component, rule }) => [component, rule]));
  const RULE_ICON_START = 220;
  const RULE_CHECK_START = 240;
  const RULE_LABEL_START = 260;
  for (const [index, { rule }] of RULE_ROWS.entries()) {
    for (const component of [RULE_ICON_START + index, RULE_CHECK_START + index, RULE_LABEL_START + index]) {
      OPTION_RULE_BUTTONS.set(component, rule);
    }
  }
  function buildDuelInterface() {
    const { widgets, add } = createWidgetGroup(OPTIONS);
    const root = add(UI.ROOT, -1, {
      rawWidth: 0, rawHeight: 0, widthMode: 1, heightMode: 1,
      width: 508, height: 330, xPositionMode: 1, yPositionMode: 1,
    });

    const text = (component, x, y, width, value, overrides = {}) => add(component, root, {
      type: TYPE_TEXT, rawX: x, rawY: y, rawWidth: width, rawHeight: 16,
      width, height: 16, text: value, fontId: 494, textColor: 0xffff00,
      textShadowed: true, yTextAlignment: 1, ...overrides,
    });
    text(UI.TITLE, 9, 8, 440, "Dueling with:", { textColor: 0xffb83f });
    const panel = (labelComponent, title, view, scrollbar, x, width) => {
      text(labelComponent, x + 4, 35, width - 8, title);
      const viewWidth = width - 22;
      add(view, root, {
        rawX: x + 2, rawY: 54, rawWidth: viewWidth, rawHeight: 102,
        width: viewWidth, height: 102, scrollWidth: viewWidth, scrollHeight: 252,
      });
      add(scrollbar, root, {
        rawX: x + width - 18, rawY: 36, rawWidth: 16, rawHeight: 122,
        width: 16, height: 122, noClickThrough: true,
      });
    };
    panel(UI.YOUR_STAKE_LABEL, "Your Stake:", UI.YOUR_ITEMS, UI.YOUR_SCROLLBAR, 5, 158);
    panel(UI.OPPONENT_STAKE_LABEL, "Opponents Stake:", UI.OPPONENT_ITEMS, UI.OPPONENT_SCROLLBAR, 334, 152);

    addEquipmentWidgets(add, root, 178, 35, {
      ...EQUIPMENT_UI, columnPitch: 56, rowPitch: 40,
    });

    for (const widget of widgets) {
      if ([113, 133, 153].includes(widget.fileId)) widget.rawX -= 16;
    }

    for (const [index, row] of RULE_ROWS.entries()) {
      add(RULE_ICON_START + index, root, {
        type: TYPE_GRAPHIC, rawX: row.x + 4, rawY: row.y + 1, rawWidth: 16, rawHeight: 16,
        width: 16, height: 16, spriteId: 697, actions: ["Toggle"], flags: FLAG_OP1,
      });
      add(RULE_CHECK_START + index, root, {
        type: TYPE_GRAPHIC, rawX: row.x + 4, rawY: row.y + 1, rawWidth: 16, rawHeight: 16,
        width: 16, height: 16, spriteId: 699, isHidden: true, hidden: true,
        actions: ["Toggle"], flags: FLAG_OP1,
      });
      text(RULE_LABEL_START + index, row.x + 24, row.y + 2, 112, row.text, {
        actions: ["Toggle"], flags: FLAG_OP1,
      });
    }

    return {
      groupId: OPTIONS,
      widgets,
      scroll: [
        { viewComponent: UI.YOUR_ITEMS, scrollbarComponent: UI.YOUR_SCROLLBAR, contentHeight: 252 },
        { viewComponent: UI.OPPONENT_ITEMS, scrollbarComponent: UI.OPPONENT_SCROLLBAR, contentHeight: 252 },
      ],
    };
  }

  // The cache-native duel controls retain their textured backing and hover behaviour.
  function renderAccept(player, accepted = false) {
    player.getPacketSender().sendInterfaceScript(2425, [
      accepted ? "<col=9f9f9f>Accepted</col>" : "<col=00ff00>Accept</col>", uid(CACHE_OPTIONS, CACHE_ACCEPT), 495, 0,
    ]);
  }
  function stakeText(player) {
    const amounts = new Map();
    for (const item of sessionFor(player).offers.get(player).values()) {
      const name = item.getDefinition().getName();
      amounts.set(name, (amounts.get(name) ?? 0) + item.getAmount());
    }
    return [...amounts].map(([name, amount]) => `${name} x ${amount.toLocaleString("en-US")}`).join(", ") || "Nothing";
  }
  function renderStakes(player, session) {
    for (const [component, owner, inventoryId] of [
      [UI.YOUR_ITEMS, player, 2001],
      [UI.OPPONENT_ITEMS, session.players.find(p => p !== player), 2002],
    ]) {
      const own = owner === player;
      const slots = [...session.offers.get(owner).values()].map((item, slot) =>
        ({ slot, itemId: item.getId(), quantity: item.getAmount() }));
      player.getPacketSender().sendInterfaceScript(149,
        [uid(OPTIONS, component), inventoryId, 4, 7, 1, -1,
          ...["Remove-1", "Remove-5", "Remove-10", "Remove-All", "Remove-X"].map(action => own ? action : "")],
        undefined, undefined, { [inventoryId]: { capacity: 28, slots } })
        .sendInterfaceFlagsRange(uid(OPTIONS, component), 0, 27, own ? STAKE_EVENTS : 0);
    }
  }
  /**
   * The inventory slots an amount is staked from or taken back from, as a trade picks them (Trading.moveItems): a stack
   * only from the clicked slot; anything else from there and on through the others with the same item, each with its own data.
   */
  function stakeSlots(player, offer, clicked, removing) {
    const items = player.getInventory().getItems();
    const item = items[clicked];
    if (item.getDefinition().isStackable()) return [clicked];
    const others = removing ? [...offer.keys()] : items.map((_, slot) => slot).filter(slot => items[slot].isTradeable());
    return [clicked, ...others.filter(slot => slot !== clicked && items[slot].getId() === item.getId())];
  }
  function handleStake(event) {
    event.handled = true;
    const { player, buttonId, itemId, slot } = event;
    const session = sessionFor(player);
    if (!session || session.stage !== "options" || player.getInterfaceId() !== OPTIONS) return;
    if (session.players.some((p, i) => snapshot(p) !== session.snapshots[i])) {
      return showOptions(session, "Items changed. Please review the duel again.");
    }
    if (!Number.isInteger(slot) || slot < 0 || slot >= 28) return;
    const removing = buttonId === uid(OPTIONS, UI.YOUR_ITEMS);
    // Removing is always allowed: a stake that is already offered must be takeable back.
    if (!removing && !allowStake(player, session)) return;
    const offer = session.offers.get(player);
    const inventorySlot = removing ? [...offer.keys()][slot] : slot;
    const item = removing ? offer.get(inventorySlot) : player.getInventory().getItems()[slot];
    if (!item?.isValid() || item.getId() !== itemId) return;
    if (item.getId() !== COINS && !item.isTradeable()) {
      player.sendMessage("You cannot stake that item.");
      return;
    }
    const action = event.opId ?? event.action;
    if (![1, 2, 3, 4, 5].includes(action)) return;
    const snapshots = session.players.map(snapshot);
    const revision = session.revision;
    const change = amount => {
      if (sessionFor(player) !== session || session.revision !== revision || session.stage !== "options"
          || player.getInterfaceId() !== OPTIONS || session.offers.get(player) !== offer
          || session.players.some((p, i) => snapshot(p) !== snapshots[i])) return;
      if (!Number.isSafeInteger(amount) || amount <= 0) return;
      let left = amount;
      for (const from of stakeSlots(player, offer, inventorySlot, removing)) {
        const held = player.getInventory().getItems()[from];
        const previous = offer.get(from)?.getAmount() ?? 0;
        const moved = Math.min(left, removing ? previous : held.getAmount() - previous);
        if (moved === 0) continue;
        left -= moved;
        const quantity = removing ? previous - moved : previous + moved;
        if (quantity) offer.set(from, held.clone().setAmount(quantity));
        else offer.delete(from);
      }
      if (left === amount) return;
      setRules(session, session.mask);
      session.changedAt = World.getProcessCycle();
      session.snapshots = session.players.map(snapshot);
      for (const viewer of session.players) renderStakes(viewer, session);
    };
    if (action === 5) {
      player.setEnteredAmountAction({ execute: change });
      player.getPacketSender().sendEnterAmountPrompt(removing ? "Remove how many?" : "Stake how many?");
    } else change([0, 1, 5, 10, 2147483647][action]);
  }

  function renderEquipment(player) {
    const sender = player.getPacketSender();
    const equipment = player.getEquipment().getItems();
    for (const slot of EQUIPMENT_SLOTS) {
      const item = equipment[slot];
      const valid = item?.isValid?.() ?? item?.getId?.() > 0;
      sender.sendItemOnInterfaces(uid(OPTIONS, EQUIPMENT_UI.itemStart + slot), valid ? item.getId() : -1, valid ? item.getAmount() : 1);
      sender.sendInterfaceDisplayState(uid(OPTIONS, EQUIPMENT_UI.placeholderStart + slot), valid);
    }
  }

  function renderRules(player, mask) {
    for (const [index, row] of RULE_ROWS.entries()) {
      const checked = (mask & row.rule.getConfigId()) !== 0;
      player.getPacketSender().sendInterfaceDisplayState(uid(OPTIONS, RULE_CHECK_START + index), !checked);
    }
  }

  /** This server's staking window over the cache's frame, and beside it the inventory the stakes come from. */
  function showStaking(player, session, info) {
    player.setInterfaceId(OPTIONS);
    player.getPacketSender()
      .sendSubInterface(MAIN_MODAL_UID, CACHE_OPTIONS, 0, {
        hiddenUids: CACHE_HIDDEN,
        postScripts: [{ scriptId: 227, args: [uid(CACHE_OPTIONS, 1), ""] }],
      })
      .sendSubInterface(uid(CACHE_OPTIONS, 0), OPTIONS, 1)
      .sendSubInterface(SIDE_MODAL_UID, STAKE_SIDE, 0)
      .sendInterfaceScript(149, [uid(STAKE_SIDE, 0), 93, 4, 7, 1, -1, ...STAKE_OPTIONS])
      .sendInterfaceFlagsRange(uid(STAKE_SIDE, 0), 0, 27, STAKE_EVENTS)
      .sendString(`Dueling with: ${opponentOf(session, player).getDisplayName()}`, uid(OPTIONS, UI.TITLE));
    player.setStatus(PlayerStatus.DUELING);
    if (info) player.sendMessage(info);
    renderStakes(player, session);
    renderEquipment(player);
    renderRules(player, session.mask);
  }

  api.registerCustomInterface(buildDuelInterface());
  return {
    groupId: OPTIONS, rules: OPTION_RULE_BUTTONS, renderRules, renderAccept, showStaking, stakeText, handleStake,
    ownsClick({ buttonId, player }) {
      return buttonId === uid(STAKE_SIDE, 0) && !!sessionFor(player) || buttonId === uid(OPTIONS, UI.YOUR_ITEMS);
    },
  };
}

module.exports = {
  name: "DuelStaking",
  description: "Adds item staking and an offer window to legacy duels.",
  dependsOn: ["DuelArena"],
  register(api) {
    const request = { create: arena => createStaking(arena, api), installed: false };
    api.emitCustomEvent("duelarena:register-staking", request);
    if (!request.installed) throw new Error("DuelStaking requires a DuelArena with staking support");
  },
};
