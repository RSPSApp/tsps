/**
 * Murky Matt (runes) at the Grand Exchange enchants ruby rings into rings of forging for 250 coins each, all of them at
 * once (Wiki: Ring of forging, Murky Matt (runes)). It is the one way to a ring of forging on a free-to-play world.
 * His talk: Transcript:Murky Matt (runes). His jewellery charges are GeDecanters.plugin.js.
 */
const PAGE = "Murky Matt (runes)";
const PRICE = 250;
/**
 * As the rings change hands he casts on them, in the same tick as his line (rsprox 232/03238 ticks 1374-1375, two rings):
 * human_cast_enchantring, enchant_ring at height 92 and the sound.
 */
const CAST_ANIMATION = 931, CAST_GRAPHIC = 238, CAST_HEIGHT = 92, CAST_SOUND = 146;
const PROMPT = "e8DRky", TAKE = "RG-ymT", HAND_OVER = "D6wP3j";

let core = null;
/** player -> how many rings they asked for. */
const amounts = new WeakMap();

const rings = (player) => player.getInventory().getAmount(core.ItemIdentifiers.RUBY_RING);
const coins = (player) => player.getInventory().getAmount(core.ItemIdentifiers.COINS);
const CONDITIONS = {
  bxY2PC: (player) => rings(player) === 0,
  qcZXMr: (player) => rings(player) > 0 && coins(player) < PRICE,
  CMRtgh: (player) => rings(player) > 0 && coins(player) >= PRICE,
  "59p38e": (player) => (amounts.get(player) ?? 0) === 0,
  X09WWP: (player) => (amounts.get(player) ?? 0) > 0,
};

function answer({ player, playing, stepId }) {
  return player && playing?.page === PAGE && Object.hasOwn(CONDITIONS, stepId ?? "") ? CONDITIONS[stepId](player) : null;
}

function onAction(event) {
  const { player, playing, step } = event;
  if (!player || playing?.page !== PAGE || event.handled) return;
  if (step?.id === PROMPT) {
    event.handled = true;
    amounts.delete(player);
    event.wait = (resume) => {
      player.setEnteredAmountAction({
        acceptsZero: true,
        execute: (value) => {
          // No more than the rings and the coins stretch to.
          const most = Math.min(rings(player), Math.floor(coins(player) / PRICE));
          amounts.set(player, Math.max(0, Math.min(most, Math.floor(Number(value) || 0))));
          resume();
        },
      });
      player.getPacketSender().sendEnterAmountPrompt(event.text);
    };
  } else if (step?.id === TAKE) {
    event.handled = true;
    const count = amounts.get(player) ?? 0, inventory = player.getInventory(), { RUBY_RING, RING_OF_FORGING, COINS } = core.ItemIdentifiers;
    amounts.delete(player);
    // The rings or the coins may have gone while the chatbox was open.
    if (count < 1 || rings(player) < count || coins(player) < count * PRICE) { event.end = true; return; }
    inventory.deleteNumber(COINS, count * PRICE);
    inventory.deleteNumber(RUBY_RING, count);
    inventory.adds(RING_OF_FORGING, count);
    event.npc?.performAnimation(new core.Animation(CAST_ANIMATION));
    event.npc?.performGraphic(new core.Graphic(CAST_GRAPHIC, 0, CAST_HEIGHT));
    player.getPacketSender().sendSound(CAST_SOUND, 1, 0);
    // The recorded message is for two rings; the words for one are ours.
    const [from, to] = count === 1 ? ["a ruby ring", "a ring of forging"] : [`${count} ruby rings`, `${count} rings of forging`];
    player.sendMessage(`You exchange ${from} and ${count * PRICE} coins for ${to}.`);
  } else if (step?.id === HAND_OVER) event.handled = true;
}

module.exports = {
  name: "MurkyMattRings",
  description: "Murky Matt at the Grand Exchange enchants ruby rings into rings of forging for 250 coins each.",
  register(api) {
    core = api.core;
    api.onNpcDialogueCondition(answer);
    api.onCustomEvent("npc-dialogue:action", onAction);
  },
};
