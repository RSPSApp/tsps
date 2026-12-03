/**
 * Bardur, deep in the Waterbirth Island dungeon: a Fremennik helm, blade or shield used on him is
 * traded for a shark (https://oldschool.runescape.wiki/w/Bardur, Transcript:Bardur).
 * "bardur:traded" { player, itemId }.
 */
const BARDUR = 2263;
const FREMENNIK_GEAR = [3748, 3757, 3758];
const SHARK = 385;

let api;

function trade(event) {
  const { player, npcId, itemId } = event;
  if (event.handled || npcId !== BARDUR || !FREMENNIK_GEAR.includes(itemId)) return;
  event.handled = true;
  player.getInventory().deleteNumber(itemId, 1);
  player.getInventory().adds(SHARK, 1);
  api.emitCustomEvent("bardur:traded", { player, itemId });
}

module.exports = {
  name: "Bardur",
  description: "Trades a shark for Fremennik helms, blades and shields used on Bardur.",
  register(pluginApi) {
    api = pluginApi;
    api.onItemOnNpc(trade);
  },
};
