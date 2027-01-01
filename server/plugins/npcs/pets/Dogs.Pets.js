"use strict";

/**
 * The shelter's puppies (A Ruff Situation) grow up: hunger, age and the dog each becomes.
 *
 * OSRS Wiki, Puppy: a puppy grows only while it follows its owner. 15 and 25 minutes after its last meal a red line warns
 * that it is hungry; at 30 it stops growing until it is fed, and it never runs away. About three hours of growth make a
 * dog. A transformed player's puppy doesn't age (the crate ring). A puppy is not lost on death, a dog is on an unsafe one (Pets.plugin.js).
 * The minutes are the client's own varbits, as Talk:Puppy ("Growth Information Gathered via New Varbits") read them:
 * puppy_growth_tracker is the age and puppy_fed_timer the time since the last meal, one more each a minute, both still
 * from 30 minutes unfed and across a logout, and feeding sets only the second back to 0.
 *
 * Saved as `pets:puppies`, { [puppy's item id]: { grown, fed } } in minutes: a player can own several puppies here (live
 * allows one), and two of one coat share the entry, as kittens share theirs. A missing or damaged number reads as 0.
 *
 * Ours: the line at the change, that the two varbits are 0 from then on, and that a minute cut short by picking the puppy
 * up or logging out is not counted (as for a kitten's 90 seconds).
 */
const { growthClock } = require("./GrowthClock.Pets");
const { duration } = require("./CatInteract.Pets");

const PUPPIES_ATTRIBUTE = "pets:puppies";
const MINUTE_TICKS = 100;
const GROWN_MINUTES = 180;
const STARVED_MINUTES = 30;
const AGE_VARBIT = 15900; // puppy_growth_tracker
const FED_VARBIT = 15901; // puppy_fed_timer

/** By minutes since the last meal; red (Wiki), in the tag this update's other red lines are recorded with (WanderingDogs). */
const WARNINGS = {
  15: "Your puppy is getting quite hungry.",
  25: "Your puppy is very hungry.",
  [STARVED_MINUTES]: "Your puppy has stopped growing. You'll need to feed it for it to continue doing so.",
};
const GREW_UP = "Your puppy has grown into a dog.";

/** The cache names a puppy `<breed>_<coat>_puppy` and its dog `<breed>_<coat>`, but for this one coat. */
const GROWN_NAMES = { labrador_choco: "labrador_brown" };

let api, services;
/** A puppy's item id -> the row of the dog it becomes. */
const grownOf = new Map();
const clock = growthClock(MINUTE_TICKS, minute, () => api?.core);

/** The dogs those puppies become, each with its own follower and item: rows for the pet table. */
function rows(puppies, cache) {
  grownOf.clear();
  const dogs = [];
  for (const puppy of puppies) {
    const coat = cache.getNpcNames().get(puppy.petId)?.replace(/_puppy$/, "");
    const name = GROWN_NAMES[coat] ?? coat;
    const petId = cache.getNpcId(name), itemId = cache.getObjId(`${name}_object`);
    if (!Number.isInteger(petId) || !Number.isInteger(itemId)) continue;
    const dog = { enumName: `SHELTER_DOG_${petId}`, petId, morphId: 0, itemId, dialogue: -1, reclaimable: false, dog: true };
    grownOf.set(puppy.itemId, dog);
    dogs.push(dog);
  }
  return dogs;
}

const minutes = (value, most) => (Number.isInteger(value) && value >= 0 && value <= most ? value : 0);

function savedPuppies(player) {
  const saved = player.getAttribute(PUPPIES_ATTRIBUTE);
  return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
}

/** { grown, fed }: how old this puppy is and how long ago it ate, in minutes. */
function ageOf(player, pet) {
  const saved = savedPuppies(player)[pet.itemId];
  return { grown: minutes(saved?.grown, GROWN_MINUTES - 1), fed: minutes(saved?.fed, STARVED_MINUTES) };
}

function show(player, { grown, fed }) {
  player.getPacketSender().sendVarbit(AGE_VARBIT, grown).sendVarbit(FED_VARBIT, fed);
}

function remember(player, pet, age) {
  player.setAttribute(PUPPIES_ATTRIBUTE, { ...savedPuppies(player), [pet.itemId]: age });
  show(player, age);
}

/** The puppy of this item is one no longer (grown, let go), or a new one starts afresh. */
function forget(player, pet) {
  const { [pet.itemId]: gone, ...others } = savedPuppies(player);
  player.setAttribute(PUPPIES_ATTRIBUTE, Object.keys(others).length ? others : null);
}

/** Grown or released: its age is gone, from the client's varbits too. */
function letGo(player, pet) {
  forget(player, pet);
  show(player, { grown: 0, fed: 0 });
}

/** A follower came out: a puppy's clock runs from here. */
function track(player, pet) {
  if (!pet.puppy) return;
  show(player, ageOf(player, pet));
  clock.start(player);
}

/** A minute at its owner's heels. One out of sight, or whose owner is dead or transformed, waits. */
function minute(player) {
  const npc = player.getAttribute(services.currentAttribute);
  const pet = npc ? services.getPetByNpcId(npc.getId()) : null;
  if (!pet?.puppy) return false;
  if (!npc.isRegistered() || !npc.isVisible() || services.removing(npc)
      || player.getHitpoints() <= 0 || player.getNpcTransformationId() !== -1) return true;
  const age = ageOf(player, pet);
  if (age.fed >= STARVED_MINUTES) return true;
  const next = { grown: age.grown + 1, fed: age.fed + 1 };
  if (next.grown >= GROWN_MINUTES) {
    growUp(player, npc, pet);
    return false;
  }
  remember(player, pet, next);
  if (WARNINGS[next.fed]) player.sendMessage(`@mes_hl_red@${WARNINGS[next.fed]}</col>`);
  return true;
}

function growUp(player, npc, pet) {
  const dog = grownOf.get(pet.itemId);
  letGo(player, pet);
  services.replaceFollowerNpc(player, npc, dog.petId, dog.itemId);
  player.sendMessage(GREW_UP);
}

/** A meal: the next half hour of growth. A grown dog needs none. */
function feed(player, pet) {
  if (pet.puppy) remember(player, pet, { ...ageOf(player, pet), fed: 0 });
}

/** "pets:puppy-age" { player, pet, age, left }: the puppy's age and the growth it has left, in words. */
function answerAge(request) {
  const { grown } = ageOf(request.player, request.pet);
  request.age = duration(grown);
  request.left = duration(GROWN_MINUTES - grown);
}

/** "pets:puppy-adopted" { player, pet }: before Chase hands it over. It starts afresh, unless one of its coat is still theirs. */
function onAdopted({ player, pet }) {
  if (!services.holdsPetItem(player, pet.itemId)) forget(player, pet);
}

function attach(pluginApi, helpers) {
  api = pluginApi;
  services = helpers;
  api.persistAttribute(PUPPIES_ATTRIBUTE, null);
  api.onCustomEvent("pets:puppy-age", answerAge);
  api.onCustomEvent("pets:puppy-adopted", onAdopted);
}

module.exports = { attach, rows, track, feed, letGo, stop: clock.stop };
