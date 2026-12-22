"use strict";

/**
 * Ugthanki dung (OSRS Wiki: Ugthanki dung 15359738, Red hot sauce, Dung (scenery), Al the Camel
 * 15013139, Camulet 15355566). Its two sources, at any quest state:
 *
 * - The Pollnivneach trough. Ali the Kebab seller (Isma'il after The Feud) gives a bottle of red hot
 *   sauce free to a player who has none in the inventory or bank. Sauce used on the camels' trough
 *   makes a camel drop dung beside it "a moment later"; the sauce "can be re-used indefinitely", so
 *   it is not used up. A bucket on the dung fills it; Pick-up without one only gives one of the five
 *   refusals the Wiki lists. Capture 328 (rsprox.net) has another player's trough dung, loc 6257
 *   shape 10 rotation 1: added at tick 4339, added again at 4351 and 4366, removed at 4465, so a pile
 *   stays 100 ticks after the last drop.
 * - The camels Al, Alice, Cam, Ollie, Elly and Neferti, talked to with the Camulet on. Their transcripts' Camulet
 *   variants ask for dung; the camel drops it under itself once the player continues past "close
 *   your eyes first". Al the Camel: once every 100 ticks per camel, the pile stays 25 ticks. The Wiki
 *   allows it from halfway through My Arm's Big Adventure and never during The Feud.
 *
 * The sauce's and the bucket's words, animations and ticks are recording 243/930113's (revision 243, t4312-4351). Pouring
 * emits "ugthanki-dung:sauce-poured" { player }, for The Feud's journal.
 *
 * Ours, for want of a source: "halfway through" My Arm's Big Adventure is the stage the farming
 * manual asks for camel dung (110); a player who does not meet the camel requirements gets the
 * camel's "ask me again later" branch; Al's first-time Camulet variant plays once per player; the
 * other camels share Al's 100/25 ticks; the green pile (2 in 25 on the Wiki) is not dropped. Al's
 * later Camulet chat plays its dung option as his first one does (see alAsksAgain), and its
 * "first time speaking to Al again" scene after a poem plays once per player.
 */

// Recording 243/930113 (revision 243), t4313-4339: the pouring, a camel eating, the message and at last the dung.
const POUR_ANIMATION = 1895; // feud_hot_sauce_poisoning
const CAMEL_EATS_ANIMATION = 1896; // camel_eats_from_trough
const CAMEL_EATS_TICKS = 5;
const POURED_TICKS = 6;
const SAUCE_DELAY_TICKS = 26;
const CAMEL_EATS_TILE = [3342, 2962]; // the camel at the trough
const SCOOP_ANIMATION = 895; // human_fillbucket_sandpit
const SCOOP_SOUND = 2584;
const TROUGH_DUNG_TICKS = 100;
const CAMEL_DUNG_TICKS = 25;
const CAMEL_COOLDOWN_TICKS = 100;
/**
 * Capture 328: the trough's pile (loc 6257) is at zone (48,96) tile (7,4) of build area 417,364, the
 * frame that puts the Pollnivneach bucket spawn on its 3346,2966. The Feud had placed it at 3342,2959.
 */
const TROUGH_DUNG_TILE = [3343, 2964, 0];
const TROUGH_DUNG_ROTATION = 1;
const DUNG_SHAPE = 10;

/** My Arm's Big Adventure stage 110, "fertiliser-talking-to-my-arm-after-being-told-to-fetch-camel-dung". */
const MY_ARM_DUNG_STAGE = 110;
/** 0: never talked with a Camulet; 1: Al's first Camulet chat played; 2: his "first time again" poem scene played too. */
const AL_TALKED_ATTRIBUTE = "camels:al-camulet-talked";
const AL_POEM_SCENE_PLAYED = 2;
/** Al's later Camulet chat, after each poem: the scene plays only the first time. */
const FIRST_TIME_AGAIN = /^If this is the first time speaking to Al again/i;
const SUBSEQUENT_VISITS = /^On subsequent visits/i;
const POEM_SCENE_LINE = "What does Elly think of your poems?";
/** Neferti's Camulet chat: "If the player has (not) completed Beneath Cursed Sands:". */
const BENEATH_CURSED_SANDS = /^If the player has (not )?completed Beneath Cursed Sands/i;

const CAMEL_NAMES = new Set([
  "Al the Camel", "Alice the Camel", "Cam the Camel", "Ollie the Camel", "Elly the Camel", "Neferti the Camel",
]);
/** Camels whose Camulet transcript has another key than CAMULET_VARIANT. */
const CAMULET_VARIANTS = new Map([["Neferti the Camel", "standard-dialogue-with-a-camulet"]]);
const AL_FIRST_VARIANT = "dialogue-whilst-wearing-a-camulet-first-time-speaking-to-al";
const AL_LATER_VARIANT = "dialogue-whilst-wearing-a-camulet-subsequent-conversations-with-al";
const CAMULET_VARIANT = "dialogue-whilst-wearing-a-camulet";
const DUNG_OPTION = "Ask the camel about its dung.";
const RECENTLY_PROVIDED = /^If .* has recently provided (?:his|her) dung/i;
const OTHERWISE = /^Otherwise/i;
const DROP_LINE = "Well, just you close your eyes first. I'm not doing it while you're watching me!";

/** Kebab seller transcript ids: the sauce hand-out and its two inventory conditions. */
const SAUCE_ACTION_ID = "ekGbm6";
const FULL_INVENTORY_ID = "Y8ytAH";
const ROOM_ID = "tNA2KV";

const POUR_MESSAGE = "You pour some hot kebab sauce in the trough.";
const SCOOP_MESSAGE = "You scoop up some camel dung into the bucket.";
/** Wiki (Ugthanki dung): the refusals for Pick-up without a bucket, as the page writes them. */
const REFUSALS = [
  "You're kidding me! I'm not picking that up.",
  "No way am I picking that up.",
  "Yuck! Im not touching that.",
  "I wouldn't pick that up for all the runes in Gielinor.",
  "I would rather wrestle a black dragon bare-handed.",
];
const BANK_TABS = 10;

let api;
let core;
let troughPile = null;
let troughGeneration = 0;
const camelsResting = new WeakSet();
const pouring = new WeakSet();

function ids() {
  const { ItemIdentifiers: I, ObjectIdentifiers: O } = core;
  return {
    dung: I.UGTHANKI_DUNG,
    sauce: I.RED_HOT_SAUCE,
    bucket: I.BUCKET,
    camulets: [I.CAMULET, I.CAMULET_2],
    troughs: [O.TROUGH_7, O.TROUGH_8],
    pile: O.DUNG,
  };
}

function owns(player, itemId) {
  if (player.getInventory().getAmount(itemId) > 0) return true;
  for (let tab = 0; tab < BANK_TABS; tab++) if (player.getBank?.(tab)?.contains?.(itemId)) return true;
  return false;
}

function questState(player, key) {
  const request = { player, key, stage: null, started: false, complete: false };
  api.emitCustomEvent("quest:get-stage", request);
  api.emitCustomEvent("quest:is-started", request);
  api.emitCustomEvent("quest:is-complete", request);
  return request;
}

function npcName({ npc, definition }) {
  return definition?.getName?.() ?? npc?.getDefinition?.()?.getName?.() ?? "";
}

function wearsCamulet(player) {
  const amulet = player.getEquipment().get(core.Equipment.AMULET_SLOT);
  return !!amulet && ids().camulets.includes(amulet.getId());
}

/** Wiki: from halfway through My Arm's Big Adventure, and never during The Feud. */
function mayAskForDung(player) {
  const feud = questState(player, "the_feud");
  if (feud.started && !feud.complete) return false;
  const myArm = questState(player, "my_arms_big_adventure");
  return myArm.complete || (Number(myArm.stage) || 0) >= MY_ARM_DUNG_STAGE;
}

function placePile([x, y, z], rotation) {
  const pile = new core.GameObject(ids().pile, new core.Location(x, y, z), DUNG_SHAPE, rotation, null);
  core.ObjectManager.register(pile, true);
  return pile;
}

/** A new drop on the trough's pile restarts its 100 ticks (capture 328). */
function dropAtTrough() {
  const generation = ++troughGeneration;
  troughPile ||= placePile(TROUGH_DUNG_TILE, TROUGH_DUNG_ROTATION);
  const pile = troughPile;
  core.TaskManager.submit(new core.CountdownTask(pile, TROUGH_DUNG_TICKS, () => {
    if (generation !== troughGeneration) return;
    troughPile = null;
    core.ObjectManager.deregister(pile, true);
  }));
}

function camelEats() {
  const [x, y] = CAMEL_EATS_TILE;
  for (const npc of core.World.getNpcs()) {
    const at = npc?.getLocation();
    if (at?.getX() === x && at.getY() === y && at.getZ() === 0) npc.performAnimation(new core.Animation(CAMEL_EATS_ANIMATION, 30));
  }
}

function sauceOnTrough(event) {
  const { player, objectId } = event;
  if (!ids().troughs.includes(objectId) || event.itemId !== ids().sauce) return false;
  event.handled = true;
  if (pouring.has(player)) return true;
  pouring.add(player);
  player.performAnimation(new core.Animation(POUR_ANIMATION));
  core.TaskManager.submit(new core.CountdownTask({}, CAMEL_EATS_TICKS, camelEats));
  core.TaskManager.submit(new core.CountdownTask({}, POURED_TICKS, () => {
    pouring.delete(player);
    player.sendMessage(POUR_MESSAGE);
    api.emitCustomEvent("ugthanki-dung:sauce-poured", { player });
  }));
  core.TaskManager.submit(new core.CountdownTask({}, SAUCE_DELAY_TICKS, dropAtTrough));
  return true;
}

function bucketOnDung(event) {
  const { player, objectId } = event;
  if (objectId !== ids().pile || event.itemId !== ids().bucket) return false;
  event.handled = true;
  const inventory = player.getInventory();
  if (inventory.getAmount(ids().bucket) < 1) return true;
  // A bucket is unstackable, so the dung takes its slot.
  inventory.deleteNumber(ids().bucket, 1);
  inventory.adds(ids().dung, 1);
  player.performAnimation(new core.Animation(SCOOP_ANIMATION, 7));
  player.getPacketSender().sendSound(SCOOP_SOUND, 1, 0);
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, SCOOP_MESSAGE)));
  return true;
}

function pickUpDung(event) {
  if (event.objectId !== ids().pile) return false;
  event.handled = true;
  event.player.sendMessage(REFUSALS[core.Misc.getRandom(REFUSALS.length - 1)]);
  return true;
}

/** The kebab seller's free bottle, only to a player with none in the inventory or bank. */
function giveSauce(action) {
  if (action.stepId !== SAUCE_ACTION_ID) return;
  const { player } = action;
  action.handled = true;
  if (owns(player, ids().sauce) || player.getInventory().getFreeSlots() < 1) return;
  player.getInventory().adds(ids().sauce, 1);
}

function camelVariant(event) {
  const name = npcName(event);
  if (!CAMEL_NAMES.has(name) || !wearsCamulet(event.player)) return null;
  if (name !== "Al the Camel") return CAMULET_VARIANTS.get(name) ?? CAMULET_VARIANT;
  if (Number(event.player.getAttribute(AL_TALKED_ATTRIBUTE)) >= 1) return AL_LATER_VARIANT;
  event.player.setAttribute(AL_TALKED_ATTRIBUTE, 1);
  return AL_FIRST_VARIANT;
}

function answerCondition(event) {
  if (event.stepId === FULL_INVENTORY_ID) return event.player.getInventory().getFreeSlots() < 1;
  if (event.stepId === ROOM_ID) return event.player.getInventory().getFreeSlots() >= 1;
  if (!CAMEL_NAMES.has(npcName(event))) return null;
  const text = String(event.text);
  const poemScenePlayed = Number(event.player.getAttribute(AL_TALKED_ATTRIBUTE)) >= AL_POEM_SCENE_PLAYED;
  if (FIRST_TIME_AGAIN.test(text)) return !poemScenePlayed;
  if (SUBSEQUENT_VISITS.test(text)) return poemScenePlayed;
  const sands = BENEATH_CURSED_SANDS.exec(text);
  if (sands) return questState(event.player, "beneath_cursed_sands").complete === !sands[1];
  const refused = (event.npc && camelsResting.has(event.npc)) || !mayAskForDung(event.player);
  if (RECENTLY_PROVIDED.test(text)) return refused;
  if (OTHERWISE.test(text)) return !refused;
  return null;
}

/**
 * Al's later Camulet chat writes its dung option as "same as above", which the dialogue runtime
 * takes to the page's first copy of that option: his no-Camulet one, which is only "unavailable".
 * The option plays as his first Camulet chat has it instead.
 */
function alAsksAgain(choice) {
  if (choice.playing?.variant !== AL_LATER_VARIANT || choice.option !== DUNG_OPTION) return;
  const request = {
    player: choice.player, npc: choice.npc, npcId: choice.npcId, variant: AL_FIRST_VARIANT, exact: true,
    select: (steps) => steps[0]?.options?.find((option) => option.text === DUNG_OPTION)?.steps,
  };
  api.emitCustomEvent("npc-dialogue:start", request);
  if (request.handled) choice.end = true;
}

/** Al's "first time again" poem scene has played once the player asks what Elly thinks. */
function alPoemScene(request) {
  if (request.playing?.variant !== AL_LATER_VARIANT || request.text !== POEM_SCENE_LINE) return;
  const { player } = request;
  const previous = request.after;
  request.after = () => {
    previous?.();
    player.setAttribute(AL_TALKED_ATTRIBUTE, AL_POEM_SCENE_PLAYED);
  };
}

/** The camel drops its dung under itself once the player has closed their eyes. */
function camelDrop(request) {
  alPoemScene(request);
  const { npc } = request;
  if (request.text !== DROP_LINE || !npc || !CAMEL_NAMES.has(npcName(request))) return;
  request.after = () => {
    if (camelsResting.has(npc)) return;
    camelsResting.add(npc);
    core.TaskManager.submit(new core.CountdownTask(npc, CAMEL_COOLDOWN_TICKS, () => camelsResting.delete(npc)));
    const at = npc.getLocation();
    const pile = placePile([at.getX(), at.getY(), at.getZ()], 0);
    core.TaskManager.submit(new core.CountdownTask(pile, CAMEL_DUNG_TICKS, () => core.ObjectManager.deregister(pile, true)));
  };
}

module.exports = {
  name: "UgthankiDung",
  description: "Ugthanki dung: the kebab seller's red hot sauce, the Pollnivneach trough's dung and the Camulet camels' dung.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(AL_TALKED_ATTRIBUTE, 0);
    api.onItemOnObject("Red hot sauce", "Trough", sauceOnTrough, { noted: false });
    api.onItemOnObject("Bucket", "Dung", bucketOnDung, { noted: false });
    api.onObjectInteraction("Dung", { "Pick-up": pickUpDung });
    api.onCustomEvent("npc-dialogue:action", giveSauce);
    api.onCustomEvent("npc-dialogue:line", camelDrop);
    api.onCustomEvent("npc-dialogue:choice", alAsksAgain);
    api.onNpcDialogueVariant(camelVariant);
    api.onNpcDialogueCondition(answerCondition);
  },
  _test: { REFUSALS, TROUGH_DUNG_TILE, TROUGH_DUNG_TICKS, CAMEL_DUNG_TICKS, CAMEL_COOLDOWN_TICKS, mayAskForDung },
};
