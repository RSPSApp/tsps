/**
 * Laidee Gnonock and Ghommal change the look of a Slayer helmet for whoever has claimed the elite (TzTok-Jad), master
 * (Verzik Vitur) or grandmaster (TzKal-Zuk, Laidee's only) Combat Achievement rewards
 * (https://oldschool.runescape.wiki/w/Transcript:Laidee_Gnonock, /w/Ghommal, /w/Tztok_slayer_helmet,
 * /w/Vampyric_slayer_helmet, /w/Tzkal_slayer_helmet). A talk and a helmet used on them play Laidee's transcript;
 * SlayerHelmet.plugin.js changes the helmet ("slayer-helmet:customise").
 *
 * A helmet with one of these looks goes on only while its tier's rewards are held: when new tasks raise the threshold
 * past the player's points, the rewards "are disabled and become unequippable until the new point requirement is met"
 * (https://oldschool.runescape.wiki/w/Combat_Achievements). One already worn turns into the helmet it was made from at
 * the next login and stays on, with a message (/w/Tzkal_slayer_helmet_(i): "reverted to a standard imbued Slayer helmet
 * (which remains equipped)"). One in the inventory or the bank keeps its look.
 *
 * Ours, as no recording shows it:
 * - The menu has only the looks the player has claimed the rewards for: the transcript gives every look, the item pages
 *   one tier each.
 * - The helmet changes as "There you go." opens, as the tier rewards do in the recorded claims.
 * - Of several plain helmets in the inventory, a talk changes the first; one used on him is the one that changes.
 * - Ghommal speaks Laidee's words: he "will also offer to create certain cosmetic variants" after the elite and master
 *   rewards (Wiki, Ghommal), but his transcript has no words for it. His option stands where Laidee's does.
 * - While a tier waits to be claimed, both have only the claim talk, so the option follows its one option there.
 * - The refusal is the line the Wiki quotes for Ghommal's hilt 5 (GhommalsHilts.plugin.js); none is known for a helmet.
 * - The Wiki has a worn helmet turn back only for the imbued Tzkal one, as new tasks release. The other forms do too, and
 *   the login is where a player first meets a raised threshold here.
 * - A helmet with no look to offer (none claimed, or it already has a colour) is "any other item" to them.
 */
const Data = require("./Data.CombatAchievements");
const Progress = require("./Progress.CombatAchievements");
const { stillWith } = require("./Rewards.CombatAchievements");

const LAIDEE = "Laidee Gnonock";
const GHOMMAL = "Ghommal";
const GRANDMASTER = 6;
/** The menu's options: the helmet's colour (its item name's prefix) and the tier whose rewards bring it. */
const LOOKS = new Map([
  ["TzTok-Jad", { colour: "Tztok", tier: 4 }],
  ["Verzik Vitur", { colour: "Vampyric", tier: 5 }],
  ["TzKal-Zuk", { colour: "Tzkal", tier: GRANDMASTER }],
]);
/** A helmet with a look, plain or imbued by any of the three: "Tzkal slayer helmet (i)". */
const LOOK_HELMET = /^(\w+) slayer helmet( \(i\))?$/i;
const WEAR_REFUSAL = (tier) => `You need to have completed the ${tier} tier of Combat Achievement rewards to use this item.`;
const REVERTED = "As you were no longer eligible to wear your helm, it was reverted to its default state.";
const CUSTOMISE = "I'd like you to customize my Slayer helmet.";
const CLAIM = "I think I've completed a combat tier!";
const LEAVE = "I have to go.";
const HAS_LOOKS = "If the player has claimed the elite, master, or grandmaster rewards:";
const WITHOUT_HELMET = "Without a Slayer helmet:";
const WITH_HELMET = "With a Slayer helmet:";
const HELMET_GIVEN = "selected Slayer helmet";
const LAIDEES_TALK = { page: LAIDEE, variant: "standard-dialogue" };
const CLAIM_VARIANT = "combat-achievement-rewards";
const HELMET_VARIANT = { page: LAIDEE, variant: "using-a-slayer-helmet-on-him" };
const OTHER_ITEM = new Map([
  [LAIDEE, "using-any-other-item-on-him"],
  [GHOMMAL, "using-an-item-other-than-a-slayer-helm-on-ghommal"],
]);

let api;
/** Player -> the helmet used on the NPC, for the menu that follows. */
const used = new WeakMap();
/** Player -> what follows picking a look in the menu shown. */
const bodies = new WeakMap();
/** Player -> whether the look just picked went onto a helmet. */
const changed = new WeakMap();

const ofLaidee = (playing) => playing?.page === LAIDEE;
const isGhommal = (definition) => definition?.getName?.() === GHOMMAL;

/** Whether the player has claimed a tier's rewards and still has its points (Wiki: without them the rewards are disabled). */
function hasRewards(player, tier) {
  return Progress.claimedTiers(player).has(tier)
    && Progress.points(player) >= Progress.thresholdFor(player, Data.tiers()[tier - 1]);
}

/** The look a helmet has, whose tier's rewards the player does not hold; null for any other item. */
function lostLook(player, item) {
  const colour = LOOK_HELMET.exec(item?.getDefinition?.()?.getName?.() ?? "")?.[1]?.toLowerCase();
  const look = colour && [...LOOKS.values()].find((each) => each.colour.toLowerCase() === colour);
  return look && !hasRewards(player, look.tier) ? look : null;
}

/** onCanEquip: a helmet with a tier's look stays off while that tier's rewards aren't held. */
function refuseLostLook(event) {
  if (event.allow === false) return;
  const look = lostLook(event.player, event.item);
  if (!look) return;
  event.allow = false;
  event.player.sendMessage(WEAR_REFUSAL(Data.tiers()[look.tier - 1].name));
}

/**
 * "player:bootstrap-complete": a worn helmet whose look's tier was lost turns back. It comes after every login hook, so
 * the points are there and a minigame has already given the player's own gear back.
 */
function revertLostLook({ player }) {
  const item = player.getEquipment().getItems()[api.core.Equipment.HEAD_SLOT];
  if (!lostLook(player, item)) return;
  const request = { player, item, done: false };
  api.emitCustomEvent("slayer-helmet:revert", request);
  if (request.done) player.sendMessage(REVERTED);
}

/** The menu's options this doorman (his NPC definition) has for the player. */
function claimedLooks(player, definition) {
  return [...LOOKS].filter(([, look]) => hasRewards(player, look.tier) && !(isGhommal(definition) && look.tier === GRANDMASTER))
    .map(([option]) => option);
}

/** Laidee's own talk has the option and what follows it. */
const hasOption = (playing) => ofLaidee(playing) && playing.variant !== CLAIM_VARIANT;

function condition({ player, definition, text, playing }) {
  if (!ofLaidee(playing)) return null;
  if (text === HAS_LOOKS) return claimedLooks(player, definition).length > 0;
  if (text === WITH_HELMET) return changed.get(player) === true;
  if (text === WITHOUT_HELMET) return changed.get(player) !== true;
  return null;
}

/** Ghommal's Combat Achievements menu gets Laidee's option, and so does either's while a tier waits to be claimed. */
function offerCustomising(menu) {
  if (!OTHER_ITEM.has(menu.playing?.page) || hasOption(menu.playing)) return;
  const at = (text) => menu.options.findIndex((option) => option.text === text);
  const place = at(CLAIM) >= 0 ? at(CLAIM) + 1 : at(LEAVE);
  if (place < 0 || !claimedLooks(menu.player, menu.definition).length) return;
  menu.options = menu.options.toSpliced(place, 0, { text: CUSTOMISE, steps: [] });
}

function customiseSteps(steps) {
  for (const step of steps ?? []) {
    for (const option of step.options ?? []) {
      const found = option.text === CUSTOMISE ? option.steps : customiseSteps(option.steps);
      if (found) return found;
    }
  }
  return null;
}

function offerClaimedLooks(menu) {
  if (!ofLaidee(menu.playing) || !menu.options.some((option) => LOOKS.has(option.text))) return;
  const claimed = new Set(claimedLooks(menu.player, menu.definition));
  // The Wiki writes the first look out and "same as above" for the others.
  const [first] = LOOKS.keys();
  bodies.set(menu.player, menu.options.find((option) => option.text === first)?.steps);
  menu.options = menu.options.filter((option) => !LOOKS.has(option.text) || claimed.has(option.text));
}

/** The helmet takes its look here, a line before the transcript hands it over. */
function pickLook(choice) {
  const { player, npc, npcId, definition } = choice;
  if (choice.option === CUSTOMISE && !hasOption(choice.playing)) {
    const request = { player, npc, npcId, exact: true, handled: false, select: customiseSteps, variant: LAIDEES_TALK };
    api.emitCustomEvent("npc-dialogue:start", request);
    choice.end = request.handled;
    return;
  }
  if (!ofLaidee(choice.playing)) return;
  const look = LOOKS.get(choice.option);
  if (!look) return;
  const helmet = used.get(player);
  used.delete(player);
  if (!stillWith(player, npc)) {
    choice.end = true;
    return;
  }
  const request = { player, colour: look.colour, item: helmet, done: false };
  if (claimedLooks(player, definition).includes(choice.option)) api.emitCustomEvent("slayer-helmet:customise", request);
  changed.set(player, request.done);
  choice.steps = bodies.get(player);
  // The helmet used on him is gone from the inventory: nothing to hand over.
  if (helmet && !request.done) choice.end = true;
}

function handOver(action) {
  if (ofLaidee(action.playing) && action.step?.text === HELMET_GIVEN) action.handled = true;
}

function useOnDoorman(event) {
  const { player, item } = event;
  const name = event.definition?.getName?.();
  if (!OTHER_ITEM.has(name)) return;
  const query = { player, item, plain: false };
  api.emitCustomEvent("slayer-helmet:is-plain", query);
  const helmet = query.plain && claimedLooks(player, event.definition).length > 0;
  if (helmet) used.set(player, item);
  else used.delete(player);
  const request = {
    player, npc: event.target, npcId: event.npcId, exact: true, handled: false,
    variant: helmet ? HELMET_VARIANT : { page: name, variant: OTHER_ITEM.get(name) },
  };
  api.emitCustomEvent("npc-dialogue:start", request);
  event.handled = request.handled;
  // As a talk does: he faces the player and stays, instead of wandering off with the menu open.
  if (request.handled) event.target.setMobileInteraction(player);
}

function forget({ player }) {
  for (const held of [used, bodies, changed]) held.delete(player);
}

function bind(pluginApi) {
  api = pluginApi;
}

module.exports = function attachSlayerHelmets(pluginApi) {
  bind(pluginApi);
  api.onNpcDialogueCondition(condition);
  api.onCanEquip(refuseLostLook);
  api.onCustomEvent("player:bootstrap-complete", revertLostLook);
  api.onCustomEvent("npc-dialogue:menu", offerCustomising);
  api.onCustomEvent("npc-dialogue:menu", offerClaimedLooks);
  api.onCustomEvent("npc-dialogue:choice", pickLook);
  api.onCustomEvent("npc-dialogue:action", handOver);
  // After any content that takes an item of its own (a master clue's, a quest's).
  api.onItemOnNpc(useOnDoorman, { fallback: true });
  api.onBeforeNpcInteraction(forget);
  api.onPlayerLogout(forget);
};
