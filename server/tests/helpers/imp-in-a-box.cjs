// An imp-in-a-box used by a logged-in raider, clicked through the connection as the client sends it.
const FORM_INVENTORY = (478 << 16) | 3; // bank_deposit_imp:inventory
const WHIP = 4151;

/** `getCore()`: the plugin core, once it is loaded. `ticks(n)`: runs the world. */
module.exports = function impInABox(getCore, ticks) {
  const ONE = 10028, TWO = 10027, EMPTY = 10025; // Imp-in-a-box(1), Imp-in-a-box(2), Magic box

  async function run({ player }, id, box, act) {
    const inventory = player.getInventory();
    for (const old of [ONE, TWO, id]) if (inventory.getAmount(old)) inventory.delete(old, inventory.getAmount(old));
    const empty = inventory.getAmount(EMPTY);
    inventory.adds(id, 1);
    inventory.adds(box, 1);
    const lines = [];
    const { sendMessage } = player;
    player.sendMessage = (line) => { lines.push(line); return sendMessage.call(player, line); };
    try {
      await act(inventory.getSlotForItemId(id), inventory.getSlotForItemId(box));
    } finally {
      player.sendMessage = sendMessage;
    }
    return { kept: inventory.getAmount(id) === 1, charged: inventory.getAmount(box) === 1 && inventory.getAmount(EMPTY) === empty, lines };
  }

  return {
    /** The item on the box, or with `swapped` the box on the item; `now`: read in this tick, not the next. */
    use: (client, { id = WHIP, box = TWO, swapped = false, now = false } = {}) => run(client, id, box, async (itemSlot, boxSlot) => {
      await client.connection.dispatch([{
        type: "inventory_use_on", itemId: swapped ? box : id, slot: swapped ? boxSlot : itemSlot,
        target: { kind: "inventory", slot: swapped ? itemSlot : boxSlot },
      }]);
      if (now) client.connection.processTurnPackets();
      else ticks(1);
    }),
    /** The box's "Bank" option. Says whether the form opened. */
    async bankOption(client) {
      let opened = false;
      const result = await run(client, WHIP, TWO, async (itemSlot, slot) => {
        const option = getCore().CacheDefinitions.getItem(TWO).inventoryActions.indexOf("Bank") + 1;
        await client.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId: TWO, slot, option: "Bank", optionIndex: option }]);
        ticks(1);
        opened = client.player.getInterfaceId() === FORM_INVENTORY >> 16;
      });
      return { ...result, opened };
    },
  };
};
