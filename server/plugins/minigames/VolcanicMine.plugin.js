/**
 * The Volcanic Mine on Fossil Island (https://oldschool.runescape.wiki/w/Volcanic_Mine), from
 * plugins/minigames/data/volcanic-mine.json and the rsprox recordings 1858 and 1854: Petrified
 * Pete and the fee, one game a world in an instance of the mine, its vents, chambers, gas holes and
 * lava, the boulder down the central channel, and the reward on the way out. Each part lives in
 * ./volcanicmine/, the hazards (lava beasts, earthquakes, meteors) and Pete's item retrieval among them,
 * and Nurmof's repair of the broken dragon pickaxe an ore pack can hold.
 */
const Common = require("./volcanicmine/Common.VolcanicMine");
const Capacity = require("./volcanicmine/Capacity.VolcanicMine");

/**
 * Showing Pete the broken dragon pickaxe from an ore pack (Wiki,
 * Transcript:Petrified Pete, "Using a dragon pickaxe (broken) on Pete").
 * The dump variant ends at an unresolved "continues" jump, so the lines
 * after "Woah, what is that you've got there?!" are played from the Wiki
 * transcript here; the pickaxe stays with the player.
 */
const PETE_LINES = [
  ["player", "Hi Pete, I found this in one of my ore packs..."],
  ["npc", "Woah, what is that you've got there?!"],
  ["player", "It's... a pickaxe, a broken one."],
  ["npc", "That's not just any broken pickaxe, it's a dragon one! They're really rare!"],
  ["npc", "I have no idea how that ended up in your ore pack, but you can keep it, it's broken anyway."],
  ["npc", "Maybe you can find someone to help you repair it! I've heard tales that some dwarves used to fix pickaxes."],
  ["npc", "One of them was called Nurmof. I think he used to reside in the Falador mines. If you're lucky, he could still be there."],
];

function showBrokenPickaxe(event) {
  const { player, itemId } = event;
  const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
  const { ItemIdentifiers: I, NpcIdentifiers: N } = Common.core;
  if (!player || event.handled || npcId !== N.PETRIFIED_PETE || itemId !== I.DRAGON_PICKAXE_BROKEN_) return;
  const chain = new Common.core.DialogueChainBuilder();
  PETE_LINES.forEach(([who, text], index) => {
    chain.add(who === "npc" ? new Common.core.NpcDialogue(index, npcId, text) : new Common.core.PlayerDialogue(index, text));
  });
  chain.add(new Common.core.EndDialogue(PETE_LINES.length));
  player.getDialogueManager().startDialogues(chain);
  event.handled = true;
}

module.exports = {
  name: "VolcanicMine",
  description: "Adds the Volcanic Mine on Fossil Island: Petrified Pete, vents, gas, lava, the boulder, hazards and the reward on exit.",
  members: true,
  register(api) {
    Common.init(api);
    require("./volcanicmine/Game.VolcanicMine").attachGame(api);
    require("./volcanicmine/Entry.VolcanicMine").attachEntry(api);
    api.persistAttribute(Capacity.CAPACITY_ATTRIBUTE, false);
    api.onCustomEvent("shop:buy-limit", Capacity.limitCapacityPurchase);
    api.onCustomEvent("shop:delivery", Capacity.captureCapacityDelivery);
    api.onCustomEvent("shop:purchase", Capacity.purchaseCapacity);
    api.onCustomEvent("shop:opened", Capacity.explainCapacityShop);
    require("./volcanicmine/Mine.VolcanicMine").attachMine(api);
    require("./volcanicmine/Boulder.VolcanicMine").attachBoulder(api);
    require("./volcanicmine/Hazards.VolcanicMine").attachHazards(api);
    require("./volcanicmine/Retrieval.VolcanicMine").attachRetrieval(api);
    require("./volcanicmine/OrePack.VolcanicMine").attachOrePack(api);
    require("./volcanicmine/Nurmof.VolcanicMine").attachNurmof(api);
    api.onItemOnNpc?.(showBrokenPickaxe);
  },
};
