/**
 * Primio and Regulus Cento's Travel between Varrock and Civitas illa Fortis, after Children of the
 * Sun, on Renu's captured flight (Renu.Quetzals.js) without a last destination.
 *
 * Outside Varrock's east gate both are multi-NPCs on vmq2_first_travel (spawns 13370 and 13371):
 * from Children of the Sun (1) Regulus has only Talk-to and Primio no option, and both gain Travel
 * at 2 (rec 1695). The first trip goes through Regulus's transcript: Talk-to plays it, "Sounds
 * good." moves 1 to 2 (rec 1695 tick 450), and the shorter retry menu follows once it has been
 * seen; Travel at 2 opens that retry menu. Its "Kectpl" action flies,
 * and the return fade records varlamore_visited and sets vmq2_first_travel 3. The welcome resumes after
 * Kectpl with Regulus in Fortis. Its last welcome line sets vmq2_first_travel 4, and so does starting
 * Twilight's Promise after landing without hearing it (3 -> 4 as the quest starts, rev 242 capture tick 1117).
 *
 * From then on Talk-to at either end asks whether to fly to the other. "Yes please." flies as Travel does, from the
 * click past "Then we will depart at once." (rsprox 243/923508: clicks at 169 and 1371, flights from 169 and 1372;
 * 243/923870: click at 4392, flight from 4393), unless the player can't use his Travel option just then.
 */
const Common = require("./Common.Quetzals");
const Boarding = require("./Boarding.Quetzals");
const Replies = require("./Replies.Quetzals");
const Renu = require("./Renu.Quetzals");
const { talkMaySetOff, tileOf } = require("../LastClick");

const { VARLAMORE_VISITED, FIRST_TRIP_STATE } = Common;
const CHILDREN_OF_THE_SUN = "children_of_the_sun";
const FIRST_TRIP_VARIANT = "talking-in-varrock-talking-to-take-the-first-trip";
const REPEAT_FIRST_TRIP_VARIANT = "talking-in-varrock-talking-again-before-taking-the-first-trip";
const FIRST_TRIP_ACTION = "Kectpl";
const WELCOME_END = "Why don't you head on over and introduce yourself?";
const AFTER_FIRST_TRIP_VARIANT = "talking-in-varrock-talking-after-taking-the-first-trip";
const FORTIS_VARIANT = "talking-in-varlamore-talking-after-being-told-about-the-tullus-twins";
const TRIP_AGREED = "Sounds good.";
const DEPARTING = "Then we will depart at once.";
const REGULUS_VARROCK_FIRST_ID = 12883; // vmq2_quetzal_keeper_1op, before the trip is agreed
const REGULUS_VARROCK_ID = 12884;
const REGULUS_FORTIS_ID = 12885;
const PRIMIO_VARROCK_ID = 12888;
const PRIMIO_FORTIS_ID = 12889;
// rsprox 226/01695.txt:41709, 234/03275.txt:91289 and :91595: the Varrock landing is (3280, 3412, 0).
const VARROCK_LANDING = { id: 0, x: 3280, y: 3412, z: 0 };
// Primio's landing, distinct from Renu's Fortis entry in the transport-system table.
const FORTIS_LANDING = { id: 1, x: 1700, y: 3141, z: 0 };

/** The tile each player asked for the first trip on: of Primio or Regulus, whichever they clicked. */
const askedOn = new WeakMap();

function startFirstTripMenu(player, firstTime) {
  askedOn.set(player, { at: tileOf(player), consume: Boarding.question(player) });
  Replies.start({
    player,
    npcId: REGULUS_VARROCK_ID,
    variant: firstTime ? FIRST_TRIP_VARIANT : REPEAT_FIRST_TRIP_VARIANT,
  });
}

/** The first-trip transcript after its Kectpl action: what Regulus says on landing. */
function firstTripArrivalTail(steps) {
  for (const step of steps ?? []) {
    if (step.type !== "choice") continue;
    for (const option of step.options ?? []) {
      const actionIndex = option.steps?.findIndex((entry) => entry.type === "action" && entry.id === FIRST_TRIP_ACTION) ?? -1;
      if (actionIndex >= 0) return option.steps.slice(actionIndex + 1);
    }
  }
  return [];
}

function arriveInFortis(player) {
  const stage = Common.varbit(player, FIRST_TRIP_STATE);
  Common.setVarbits(player, { [VARLAMORE_VISITED]: 1, [FIRST_TRIP_STATE]: Math.max(stage, 3) });
}

const FIRST_TRIP = { arrive: arriveInFortis, welcome };

function welcome(player) {
  if (Common.varbit(player, FIRST_TRIP_STATE) !== 3) return;
  return Replies.start({
    player,
    npcId: REGULUS_FORTIS_ID,
    variant: FIRST_TRIP_VARIANT,
    select: firstTripArrivalTail,
  });
}

function destinationForNpc(npcId) {
  if (npcId === PRIMIO_VARROCK_ID || npcId === REGULUS_VARROCK_ID) {
    return { site: FORTIS_LANDING, firstTrip: true };
  }
  if (npcId === PRIMIO_FORTIS_ID || npcId === REGULUS_FORTIS_ID) return { site: VARROCK_LANDING, firstTrip: false };
  return null;
}

function travel(event) {
  const { player, npcId } = event;
  const destination = destinationForNpc(npcId);
  if (!destination) return false;
  event.handled = true;
  if (!Boarding.reached(player)) return true;
  if (!Common.questComplete(player, CHILDREN_OF_THE_SUN)) {
    player.sendMessage(Common.message("childrenOfTheSun"));
    return true;
  }
  const firstTripState = Common.varbit(player, FIRST_TRIP_STATE);
  const firstTime = destination.firstTrip && Common.varbit(player, VARLAMORE_VISITED) === 0;
  if (firstTime && firstTripState < 3) {
    startFirstTripMenu(player, firstTripState < 2);
    return true;
  }
  Renu.fly(player, destination.site, { recordDestination: false, firstTrip: firstTime ? FIRST_TRIP : undefined });
  return true;
}

function acceptFirstTrip(event) {
  if (event.stepId !== FIRST_TRIP_ACTION || event.npcId !== REGULUS_VARROCK_ID) return;
  const question = askedOn.get(event.player);
  askedOn.delete(event.player);
  if (!talkMaySetOff(event, { from: question?.at })) return;
  event.handled = true;
  event.end = true;
  if (!question?.consume()) return;
  Renu.fly(event.player, FORTIS_LANDING, { recordDestination: false, firstTrip: FIRST_TRIP });
}

/** Regulus in Fortis outside the quests that have their own talk with him (their hooks load first): the way back. */
function selectVariant({ npcId }) {
  return npcId === REGULUS_FORTIS_ID ? FORTIS_VARIANT : null;
}

/** Varrock's Regulus: the first trip's transcript until it is taken, then his after-trip lines. Fortis's: an unfinished welcome. */
function talkToRegulus(event) {
  const { player, npcId } = event;
  // Landed, but not yet told about the Tullus twins: his transcript has the welcome until then.
  if (npcId === REGULUS_FORTIS_ID && Common.varbit(player, FIRST_TRIP_STATE) === 3) {
    event.handled = true;
    welcome(player);
    return true;
  }
  if (npcId === REGULUS_FORTIS_ID) {
    // Preserve the quest variant selected by the transcript runner.
    const request = { player, npc: event.npc, npcId };
    Replies.start(request);
    event.handled = !!request.handled;
    return event.handled;
  }
  if (npcId !== REGULUS_VARROCK_FIRST_ID && npcId !== REGULUS_VARROCK_ID) return false;
  event.handled = true;
  if (!Common.questComplete(player, CHILDREN_OF_THE_SUN)) {
    player.sendMessage(Common.message("childrenOfTheSun"));
    return true;
  }
  const firstTripState = Common.varbit(player, FIRST_TRIP_STATE);
  if (Common.varbit(player, VARLAMORE_VISITED) === 0 && firstTripState < 3) {
    startFirstTripMenu(player, firstTripState < 2);
    return true;
  }
  Replies.start({ player, npc: event.npc, npcId: REGULUS_VARROCK_ID, variant: AFTER_FIRST_TRIP_VARIANT });
  return true;
}

/** "Sounds good.": the trip is agreed and both of them can be asked to Travel (1 -> 2). */
function agreeToTrip(event) {
  if (event.npcId !== REGULUS_VARROCK_ID || String(event.text) !== TRIP_AGREED) return;
  const previous = event.after;
  event.after = () => {
    previous?.();
    if (Common.varbit(event.player, FIRST_TRIP_STATE) < 2) Common.setVarbits(event.player, { [FIRST_TRIP_STATE]: 2 });
  };
}

/** He can wander a tile or two while his last line is up, once somebody else has talked to him. */
const STILL_WITH_HIM = 3;

/**
 * The last click as one on his Travel option: it walks up to him if he has stepped aside, and a stun or a hold refuses
 * it in the same way. Ours: a player who has been moved further away isn't walked back, as Travel would do.
 */
function travelBeside(player, npc, npcId) {
  if (!npc || player.busy()) return;
  if (!player.getLocation().isWithinDistance(npc.getLocation(), STILL_WITH_HIM)) {
    player.sendMessage("I can't reach that!");
    return;
  }
  const current = Boarding.approach(player);
  player.getMovementQueue().walkToEntity(npc, () => {
    if (current() && !player.busy() && npc.isRegistered()) travel({ player, npcId });
  });
}

/** "Yes please." in his talk at either end, a quest's own menu included: the flight his Travel option gives. */
function departFromTalk(event) {
  const { player, npc, npcId } = event;
  if ((npcId !== REGULUS_VARROCK_ID && npcId !== REGULUS_FORTIS_ID) || String(event.text) !== DEPARTING) return;
  const current = Boarding.question(player);
  const previous = event.after;
  event.after = () => {
    previous?.();
    if (current()) travelBeside(player, npc, npcId);
  };
}

function finishWelcome(event) {
  if (event.npcId !== REGULUS_FORTIS_ID || !String(event.text).endsWith(WELCOME_END)) return;
  event.after = () => Common.setVarbits(event.player, { [FIRST_TRIP_STATE]: 4 });
}

/** Twilight's Promise has started: a first trip still waiting on its welcome (3) is done (4). */
function finishWelcomeOnQuestStart({ player }) {
  if (Common.varbit(player, FIRST_TRIP_STATE) === 3) Common.setVarbits(player, { [FIRST_TRIP_STATE]: 4 });
}

function attach(api) {
  Replies.attach(api);
  api.onNpcInteraction("Primio", { Travel: travel });
  api.onNpcInteraction("Regulus Cento", { Travel: travel, "Talk-to": talkToRegulus });
  api.onNpcDialogueVariant(selectVariant);
  api.onCustomEvent("npc-dialogue:action", acceptFirstTrip);
  api.onCustomEvent("npc-dialogue:line", finishWelcome);
  api.onCustomEvent("npc-dialogue:line", agreeToTrip);
  api.onCustomEvent("npc-dialogue:line", departFromTalk);
  api.onCustomEvent("quetzal:first-trip-welcomed", finishWelcomeOnQuestStart);
}

module.exports = { attach, travel, talkToRegulus, agreeToTrip, departFromTalk, acceptFirstTrip, finishWelcome, finishWelcomeOnQuestStart, firstTripArrivalTail };
