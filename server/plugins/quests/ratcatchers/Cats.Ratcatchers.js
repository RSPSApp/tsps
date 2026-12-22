/** The player's cats, asked of the Pets plugin, and the head and voice they talk with. */
const GROWN = new Set(["cat", "hellcat", "overgrown", "overgrown_hellcat", "wily", "wily_hellcat", "lazy", "lazy_hellcat"]);
const OVERGROWN = new Set(["overgrown", "overgrown_hellcat"]);
const SPEAKERS = new Set(["Cat", "Kitten", "Hellcat", "Hell-kitten", "Overgrown cat", "Overgrown hellcat", "Wily cat", "Wily hellcat", "Lazy cat", "Lazy hellcat"]);

module.exports = function createCats(api) {
  const { Equipment, ItemDefinition, NpcIdentifiers } = api.core;

  /** Every cat with the player, the follower first: { stage, npc } or { stage, itemId, npcId }. */
  function cats(player) {
    const request = { player, cats: [] };
    api.emitCustomEvent("pets:cats", request);
    return request.cats;
  }

  const follower = (player) => cats(player).find((cat) => cat.npc)?.npc ?? null;
  const headId = (player) => {
    const [cat] = cats(player);
    return cat?.npc?.getId?.() ?? cat?.npcId ?? NpcIdentifiers.CAT;
  };

  const wearing = (player, slot, name) =>
    (ItemDefinition.forId(player.getEquipment().get(slot)?.getId?.() ?? -1)?.getName?.() ?? "").toLowerCase().startsWith(name);

  function questComplete(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  return {
    cats, follower, headId, questComplete,
    /** Its call through the wall and back: a cat's in 1003249 (ticks 4103 and 4260), a hellcat's in 1003250 (ticks 5157 and 5353). */
    mew: (stage) => (String(stage).includes("hell") ? "Miaooow!" : "Meeeew!"),
    hasGrown: (player) => cats(player).some((cat) => GROWN.has(cat.stage)),
    hasOvergrown: (player) => cats(player).some((cat) => OVERGROWN.has(cat.stage)),
    isSpeaker: (definition) => SPEAKERS.has(definition?.getName?.()),
    /** The amulet, or Dragon Slayer II's own gift (Wiki, Ratcatchers, Trivia). */
    understands: (player) => wearing(player, Equipment.AMULET_SLOT, "catspeak amulet") || questComplete(player, "dragon_slayer_ii"),
    wearsCharos: (player) => wearing(player, Equipment.RING_SLOT, "ring of charos(a)"),
  };
};
