/**
 * Pennant (Tirannwn, 3292,6120): the crystal tree seedsman who trades crystal weapon, armour or tool seeds for
 * crystal acorns (Transcript:Pennant).
 *
 * The transcript spells the trade out: two prose conditions ("a suitable crystal seed in their inventory"), a
 * "Select an option" menu of "Offer <seed>." and "Cancel.", the "You are about to trade ..." box, "Are you sure you
 * wish to continue?" (Yes. / Yes, and don't ask again. / No.) and "Player receives a crystal acorn.". The plugin:
 *  - answers the two conditions by what the player carries,
 *  - lists one "Offer <seed>." per kind of seed carried (the Wiki writes out only the weapon seed's),
 *  - then plays the trade as the rev 234 recording does (local 00819, ticks 601-611 and 1911-1916): the menu closes,
 *    "How many seeds would you like to exchange? (0 - N)" asks how many, a plain message box says "You are about to
 *    trade N x <seed> for N x Crystal acorn.", and the confirm follows; "Yes, and don't ask again." skips the box and
 *    the confirm from then on (the second trade in that recording goes straight from the count to the acorns).
 *
 * The acorn's obtain is Pennant's own event ("pennant:crystal-acorn"), so the league's "Receive a Crystal Acorn from
 * Pennant" credits only his exchange, not a crystal impling's or the Elven Crystal Chest's acorn.
 */
const SEED_KEYS = ["CRYSTAL_WEAPON_SEED", "CRYSTAL_ARMOUR_SEED", "CRYSTAL_TOOL_SEED"];

/** The prose conditions by the id of the wiki `tcond` they guard. */
const NO_SEED_CONDITIONS = new Set(["6KNGTm"]);
const HAS_SEED_CONDITIONS = new Set(["pU5nt9"]);
/** The transcript's offer option ("Offer Crystal weapon seed."), which marks the seed menu. */
const OFFER_OPTION = /^Offer Crystal \w+ seed\.$/;
/** "Yes, and don't ask again.": later trades skip the box and the confirm. */
const SKIP_CONFIRM_ATTRIBUTE = "pennant:skip-confirm";

let api = null;

const name = (key) => String(api.core.CacheDefinitions.getItem(api.core.ItemIdentifiers[key])?.name ?? key);
const acorn = () => api.core.ItemIdentifiers.CRYSTAL_ACORN;
const isPennant = (definition) => definition?.getName?.() === "Pennant";

/** Every kind of crystal seed the player carries, in the transcript's order. */
function heldSeeds(player) {
  const inventory = player.getInventory();
  return SEED_KEYS.flatMap((key) => {
    const item = api.core.ItemIdentifiers[key];
    return item >= 0 && inventory.getAmount(item) > 0 ? [{ key, item, name: name(key) }] : [];
  });
}

function onCondition({ player, stepId }) {
  if (!player || (!NO_SEED_CONDITIONS.has(stepId) && !HAS_SEED_CONDITIONS.has(stepId))) return null;
  const has = heldSeeds(player).length > 0;
  return HAS_SEED_CONDITIONS.has(stepId) ? has : !has;
}

/** The seed menu: one "Offer <seed>." per seed carried, then the transcript's own "Cancel.". */
function onMenu(notice) {
  if (!notice.player || !isPennant(notice.definition)) return;
  const options = Array.isArray(notice.options) ? notice.options : [];
  if (!options.some((option) => OFFER_OPTION.test(String(option?.text ?? "")))) return;
  const others = options.filter((option) => !OFFER_OPTION.test(String(option?.text ?? "")));
  notice.options = [
    ...heldSeeds(notice.player).map((seed) => ({
      text: `Offer ${seed.name}.`,
      steps: [{ type: "action", action: "pennant-offer", seed: seed.key }, { type: "action", action: "pennant-confirm", seed: seed.key }],
    })),
    ...others,
  ];
}

/** The seed an action step names (the runtime puts the whole step on the event; a test may pass it directly). */
function offeredSeed(event) {
  const key = event.seed ?? event.step?.seed;
  return SEED_KEYS.includes(key) ? { key, item: api.core.ItemIdentifiers[key], name: name(key) } : null;
}

/** player -> the count asked for the seed being offered, until the confirm reads it. */
const counts = new WeakMap();

/** An offer: the chatbox closes and the count is asked, as the recording's meslayer prompt. */
function offer(event) {
  if (event.action !== "pennant-offer" || !event.player || event.handled) return;
  const seed = offeredSeed(event);
  if (!seed || seed.item < 0) return;
  event.handled = true;
  const player = event.player;
  counts.delete(player);
  event.wait = (resume) => {
    const held = player.getInventory().getAmount(seed.item);
    player.setEnteredAmountAction({
      acceptsZero: true,
      execute: (value) => {
        counts.set(player, { key: seed.key, count: Math.max(0, Math.min(held, Math.floor(Number(value) || 0))) });
        resume();
      },
    });
    player.getPacketSender().sendEnterAmountPrompt(`How many seeds would you like to exchange? (0 - ${held})`);
  };
}

/**
 * After the count: the message box and the confirm, unless the player said not to ask again (then the trade at once).
 * The box is a plain message box in the recording (messagebox 229), not an item box.
 */
function confirmSteps(event) {
  if (event.action !== "pennant-confirm" || !event.player || event.handled) return;
  const seed = offeredSeed(event);
  if (!seed || seed.item < 0) return;
  event.handled = true;
  const player = event.player;
  const asked = counts.get(player);
  counts.delete(player);
  const count = asked?.key === seed.key ? asked.count : 0;
  if (count < 1) { event.end = true; return; }
  if (player.getAttribute(SKIP_CONFIRM_ATTRIBUTE) === true) {
    trade(player, seed, count);
    event.end = true;
    return;
  }
  event.steps = [
    { type: "message", pennant: true, text: `You are about to trade ${count} x ${seed.name} for ${count} x ${name("CRYSTAL_ACORN")}.` },
    { type: "choice", prompt: "Are you sure you wish to continue?", options: [
      { text: "Yes.", steps: [{ type: "action", action: "pennant-trade", seed: seed.key, count }] },
      { text: "Yes, and don't ask again.", steps: [{ type: "action", action: "pennant-trade", seed: seed.key, count, skip: true }] },
      { text: "No.", steps: [{ type: "end" }] },
    ] },
  ];
}

/** The box above is the plugin's own message step: shown as a message box. */
function box(event) {
  if (event.kind === "message" && event.step?.pennant === true) event.box = { statement: true };
}

/** "Yes." / "Yes, and don't ask again.": the trade ("Player receives a crystal acorn."). */
function confirmTrade(event) {
  if (event.action !== "pennant-trade" || !event.player || event.handled) return;
  const seed = offeredSeed(event);
  if (!seed) return;
  event.handled = true;
  event.end = true;
  const step = event.step ?? event;
  if (step.skip === true) event.player.setAttribute(SKIP_CONFIRM_ATTRIBUTE, true);
  trade(event.player, seed, Number(step.count) || 0);
}

/**
 * The seeds are taken and the acorns given; each acorn's obtain is Pennant's own event. The transcript's line
 * ("Player receives a crystal acorn.") is an action, so nothing is said.
 */
function trade(player, seed, count) {
  const acornId = acorn();
  if (acornId < 0 || seed.item < 0) return false;
  const inventory = player.getInventory();
  // Seeds can leave the pack while the box is open; trade what is still there.
  const amount = Math.min(count, inventory.getAmount(seed.item));
  if (amount < 1) return false;
  // Acorns stack and the seeds do not, so taking the seeds always leaves room for the acorns.
  inventory.deleteNumber(seed.item, amount);
  inventory.adds(acornId, amount);
  for (let i = 0; i < amount; i++) api.emitCustomEvent("pennant:crystal-acorn", { player, itemId: acornId });
  return true;
}

module.exports = {
  name: "Pennant",
  description: "Pennant the seedsman trades crystal weapon, armour or tool seeds for crystal acorns.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute?.(SKIP_CONFIRM_ATTRIBUTE, false);
    api.onNpcDialogueCondition(onCondition);
    api.onCustomEvent("npc-dialogue:menu", onMenu);
    api.onCustomEvent("npc-dialogue:action", offer);
    api.onCustomEvent("npc-dialogue:action", confirmSteps);
    api.onCustomEvent("npc-dialogue:action", box);
    api.onCustomEvent("npc-dialogue:action", confirmTrade);
  },
  _test: {
    heldSeeds, onCondition, onMenu, offer, confirmSteps, box, confirmTrade, trade, SEED_KEYS, NO_SEED_CONDITIONS,
    HAS_SEED_CONDITIONS, SKIP_CONFIRM_ATTRIBUTE,
  },
};
