/**
 * Ava's Devices (cache interface 67): each row is a Buy-1/5/X/All button (ops 1-4, click mask 0x1e in the
 * cache) whose cost text beside it is filled in by the server (67:6, 67:11, 67:16; the capture opens it at
 * tick 3600 and buys an attractor for 999 coins at 3606, after which the three texts are sent again). The
 * cost text follows the Wiki's interface image (File:Ava's_Devices_interface.png): each part the player
 * can't pay is struck through, the "OR"/"AND" joins never are.
 */
function createDevices(api, common) {
  const { ItemIdentifiers, Skill } = api.core;
  const { STAGE, questComplete } = common;
  const STAGE_COMPLETE = STAGE.COMPLETE;
  const quest = { getStage: (player) => common.stage(player) };
  const AVAS_ATTRACTOR_ITEM_ID = ItemIdentifiers.AVAS_ATTRACTOR; // 10498
  const AVAS_ACCUMULATOR_ITEM_ID = ItemIdentifiers.AVAS_ACCUMULATOR; // 10499
  const STEEL_ARROW_ITEM_ID = ItemIdentifiers.STEEL_ARROW; // 886
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const AVAS_ASSEMBLER_ITEM_ID = ItemIdentifiers.AVAS_ASSEMBLER; // 22109
  const VORKATHS_HEAD_ITEM_ID = ItemIdentifiers.VORKATHS_HEAD; // 21907
  const MITHRIL_ARROW_ITEM_ID = ItemIdentifiers.MITHRIL_ARROW; // 888

  const DEVICES_INTERFACE = 67;
  const DEVICES_INTERFACE_NAME = "Ava's Devices";
  const DEVICE_OP = { ONE: 1, FIVE: 2, X: 3, ALL: 4 };
  const DEVICE_ROWS = [
    {
      button: 2, info: 6, itemId: AVAS_ATTRACTOR_ITEM_ID, name: "Ava's attractor",
      coins: 999, arrows: null, head: false, tradeIn: null,
      // Not in the capture (it only refuses the other two); written in their pattern.
      refusal: "You need <col=ef1020>999 coins</col>.",
    },
    {
      button: 7, info: 11, itemId: AVAS_ACCUMULATOR_ITEM_ID, name: "Ava's accumulator",
      coins: 999, arrows: STEEL_ARROW_ITEM_ID, head: false, tradeIn: AVAS_ATTRACTOR_ITEM_ID,
      arrowsName: "steel arrows", tradeInName: "Attractor",
      refusal: "You need either <col=ef1020>999 coins or an Attractor</col>, and also <col=ef1020>75 steel arrows</col>.",
      rangedLevel: 50, diary: true,
    },
    {
      button: 12, info: 16, itemId: AVAS_ASSEMBLER_ITEM_ID, name: "Ava's assembler",
      coins: 4999, arrows: MITHRIL_ARROW_ITEM_ID, head: true, tradeIn: AVAS_ACCUMULATOR_ITEM_ID,
      arrowsName: "mithril arrows", tradeInName: "Accumulator",
      refusal: "You need either <col=ef1020>4999 coins or an Accumulator, Vorkath's head and also 75 mithril arrows</col>.",
      quest: "dragon_slayer_ii", questName: "Dragon Slayer II", diary: true,
    },
  ];
  const DEVICE_BUTTONS = DEVICE_ROWS.map((row) => (DEVICES_INTERFACE << 16) | row.button);
  const DEVICE_ARROW_COST = 75;

  /** Only plain stacks pay: a preset (untradeable, unbankable) copy never buys a fresh device. */
  function restrictedItem(item) {
    return !!item && (item.isPresetItem?.() === true || item.isUntradeable?.() === true || item.isUnbankable?.() === true);
  }

  function plainSlots(inventory, itemId) {
    if (typeof inventory.getItems !== "function") return null; // a test stand-in has no slots (and no presets)
    return inventory.getItems()
      .map((item, slot) => (item?.getId() === itemId && !restrictedItem(item) ? slot : -1))
      .filter((slot) => slot >= 0);
  }

  function plainAmount(inventory, itemId) {
    const slots = plainSlots(inventory, itemId);
    if (!slots) return inventory.getAmount(itemId);
    return slots.reduce((total, slot) => total + inventory.getItems()[slot].getAmount(), 0);
  }

  function takePlain(inventory, itemId, amount) {
    const slots = plainSlots(inventory, itemId);
    if (!slots) {
      inventory.deleteNumber(itemId, amount);
      return;
    }
    let left = amount;
    for (const slot of slots) {
      if (left <= 0) break;
      const taken = Math.min(left, inventory.getItems()[slot].getAmount());
      inventory.deleteAtSlot(slot, taken);
      left -= taken;
    }
  }


  /** Opens the interface; before the quest is done the caller plays Ava's busy line instead. */
  function openDevices(player) {
    if (quest.getStage(player) < STAGE_COMPLETE) return false;
    player.getPacketSender().sendInterface(DEVICES_INTERFACE);
    // The device models are the cache's own (no model packets in the capture); only the cost text is sent.
    refreshDeviceCosts(player);
    return true;
  }

  /** The cost text for one row, striking through each part the player can't pay right now. */
  function deviceCostText(player, row) {
    // Without its quest the row is this line alone (capture AnimalMagnetism, tick 3655).
    if (row.quest && !questComplete(player, row.quest)) return `<col=ff0000>Requires completion of ${row.questName}</col>`;
    const inventory = player.getInventory();
    const part = (text, payable) => (payable ? text : `<str>${text}</str>`);
    const lines = [];
    let first = part(`${row.coins} coins`, plainAmount(inventory, COINS_ITEM_ID) >= row.coins);
    if (row.tradeIn) {
      first += ` OR an ${part(row.tradeInName, canTradeIn(inventory, row))}`;
    }
    lines.push(first);
    if (row.arrows) {
      lines.push(`AND ${part(`${DEVICE_ARROW_COST} ${row.arrowsName}`, plainAmount(inventory, row.arrows) >= DEVICE_ARROW_COST)}`);
    }
    if (row.head) {
      lines.push(`AND ${part("the head of Vorkath", plainAmount(inventory, VORKATHS_HEAD_ITEM_ID) >= 1)}`);
    }
    return lines.join(",<br>");
  }

  function refreshDeviceCosts(player) {
    if (player.getInterfaceId() !== DEVICES_INTERFACE) return;
    const sender = player.getPacketSender();
    for (const row of DEVICE_ROWS) {
      sender.sendString(deviceCostText(player, row), (DEVICES_INTERFACE << 16) | row.info);
    }
  }

  /** Why this device can't be bought at all right now, or null. */
  function deviceRefusal(player, row) {
    if (row.rangedLevel && player.getSkillManager().getMaxLevel(Skill.RANGED) < row.rangedLevel) {
      return `You need a Ranged level of at least ${row.rangedLevel} for ${row.name}.`;
    }
    if (row.quest && !questComplete(player, row.quest)) {
      return `You need to complete ${row.questName} before Ava can make ${row.name}.`;
    }
    return null;
  }

  function canTradeIn(inventory, row) {
    return !!row.tradeIn && plainAmount(inventory, row.tradeIn) > 0;
  }

  /** Why one more device can't be paid for, or null. */
  function deviceShortfall(player, row) {
    const inventory = player.getInventory();
    // Every payment, trade-ins included, comes only from plain stacks: a preset device is never
    // traded for a plain one, and preset coins never buy one. Consumption uses the same rule.
    // Any missing part gives the row's one fixed refusal line, whatever else is held.
    const tradeIn = canTradeIn(inventory, row);
    const missing = (row.head && plainAmount(inventory, VORKATHS_HEAD_ITEM_ID) < 1)
      || (row.arrows && plainAmount(inventory, row.arrows) < DEVICE_ARROW_COST)
      || (!tradeIn && plainAmount(inventory, COINS_ITEM_ID) < row.coins);
    if (missing) return row.refusal;
    // A traded-in device or a used-up head frees its slot; coins alone need a free one.
    if (!tradeIn && !row.head && inventory.getFreeSlots() < 1) {
      return "You don't have enough inventory space.";
    }
    return null;
  }

  function buyDevices(player, row, wanted) {
    if (player.getInterfaceId() !== DEVICES_INTERFACE || wanted <= 0) return;
    const refusal = deviceRefusal(player, row);
    if (refusal) {
      player.sendMessage(refusal);
      return;
    }
    const inventory = player.getInventory();
    let bought = 0;
    while (bought < wanted) {
      const shortfall = deviceShortfall(player, row);
      if (shortfall) {
        if (bought === 0) player.sendMessage(shortfall);
        break;
      }
      if (row.head) takePlain(inventory, VORKATHS_HEAD_ITEM_ID, 1);
      if (row.arrows) takePlain(inventory, row.arrows, DEVICE_ARROW_COST);
      if (canTradeIn(inventory, row)) takePlain(inventory, row.tradeIn, 1);
      else takePlain(inventory, COINS_ITEM_ID, row.coins);
      inventory.adds(row.itemId, 1);
      bought++;
    }
    if (bought === 0) return;
    // The capture shows no message for a purchase: the diary task (when it completes) and then
    // the refreshed cost text, in that order.
    if (row.diary) {
      api.emitCustomEvent("diary:task", {
        player,
        diary: "lumbridge",
        task: "purchase-an-upgraded-device-from-ava",
      });
    }
    refreshDeviceCosts(player);
  }

  function handleDevicesButton(event) {
    const { player } = event;
    const row = DEVICE_ROWS.find((candidate) => ((DEVICES_INTERFACE << 16) | candidate.button) === event.buttonId);
    if (!row || player.getInterfaceId() !== DEVICES_INTERFACE) return true;
    const op = event.opId ?? event.action;
    if (op === DEVICE_OP.X) {
      player.setEnteredAmountAction({
        execute: (amount) => buyDevices(player, row, Math.max(0, Math.trunc(Number(amount) || 0))),
      });
      player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
      return true;
    }
    buyDevices(player, row, op === DEVICE_OP.ONE ? 1 : op === DEVICE_OP.FIVE ? 5 : 28);
    return true;
  }

  return { DEVICES_INTERFACE, DEVICES_INTERFACE_NAME, DEVICE_BUTTONS, openDevices, handleDevicesButton };
}

module.exports = { createDevices };
