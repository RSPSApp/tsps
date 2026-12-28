/**
 * Making dynamite (Wiki: Dynamite pot 15187324, Dynamite 15256675): a pot, saltpetre, juniper charcoal and volcanic
 * sulphur make a dynamite pot, and a ball of wool makes it dynamite, 3 ticks each, for no XP and at no level (the pages
 * list neither). No recording shows it. Ours: any two of the four ingredients start a pot, the usual make-how-many menu
 * when there is more than one to make, and no animation, sound or message.
 */
const { MENU, repeat } = require("./PoisonDynamite.Firemaking");

const TICKS = 3;

function attach(api) {
  const { CreationMenu, Item, ItemIdentifiers: I, WorldDefinition } = api.core;
  const recipes = [
    { product: I.DYNAMITE_POT, from: [I.POT, I.SALTPETRE, I.JUNIPER_CHARCOAL, I.VOLCANIC_SULPHUR] },
    { product: I.DYNAMITE, from: [I.DYNAMITE_POT, I.BALL_OF_WOOL] },
  ];

  api.onItemOnItem((event) => {
    const { player, usedItemId, usedWithItemId } = event;
    if (usedItemId === usedWithItemId || !WorldDefinition.isMembersWorld()) return;
    const recipe = recipes.find(({ from }) => from.includes(usedItemId) && from.includes(usedWithItemId));
    if (!recipe) return;
    const inventory = player.getInventory();
    const { from, product } = recipe;
    const most = () => Math.min(...from.map((id) => inventory.getAmount(id)));
    if (most() <= 0) return; // an ingredient is missing: the game's own reply to a use that does nothing
    event.handled = true;
    const makeOne = () => {
      if (most() <= 0) return false;
      for (const id of from) inventory.deleteNumber(id, 1);
      inventory.addItem(new Item(product, 1));
      api.emitCustomEvent("items:made", { player, itemId: product, amount: 1 });
      return true;
    };
    const make = (amount) => repeat(api, player, { amount: Math.min(amount, most()), first: TICKS, ticks: TICKS, makeOne });
    if (most() === 1) make(1);
    else player.getPacketSender().sendCreationMenu(new CreationMenu(MENU.title, [product],
      { execute: (_itemId, amount) => make(amount) }, { mode: MENU.mode, maxAmount: most(), lastAmount: most() }));
  }, { noted: false });
}

module.exports = { attach };
