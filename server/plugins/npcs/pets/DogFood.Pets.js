"use strict";

/**
 * Food used on a player's own puppy or dog.
 *
 * OSRS Wiki, Puppy (Hunger, Changes) and its talk page: they eat foods that heal, eggs, bones and Guthix rest, a pie with its
 * dish, and one cabbage at a time from a sack. Refused, each with its own line and the item kept: what upsets their
 * stomach (npcs/data/dog-food.json), potions and barbarian mixes, and everything else. Dog: the first line names a dog
 * too. Alan's bones: asked about first. The upset stomach's line is a dialogue box (Talk:Puppy), so the others are too.
 *
 * Ours, as no recording has a meal: the player reaches down as to pet the puppy, "You feed your puppy." (the opening of
 * the Alan's bones line), a sack of potatoes fed like the cabbages, and a grown dog eating to no effect ("no longer needs
 * food").
 */
const DATA = require("../data/dog-food.json");
const { bones } = require("../../skills/data/bones.json");
const Food = require("../../items/Food.plugin");

const REACH_SEQ = "human_pickupfloor";
const ALANS_BONES = "alan_bones";
const DOSES = / ?\(m?\d*\)$/;

const UPSET = new Set(Object.values(DATA.upset).flat());
const EATS = new Set([...DATA.eats, ...bones.filter((bone) => !bone.groundOnly).map((bone) => bone.obj)]);
const SACK = new RegExp(`^sack_(${DATA.sacks.join("|")})_(\\d+)$`);

let api, services;

const kindOf = (pet) => (pet?.puppy ? "puppy" : pet?.dog ? "dog" : null);

/** A food a player heals from; a drink is not one. */
function heals(itemId) {
  const food = Food.foodBite(itemId)?.food;
  return Boolean(food && food.option !== "Drink" && (food.heal || food.special || food.outcomes));
}

/** Why a dog won't eat the item, or null when it will. */
function refusal(itemId, kind) {
  const cache = api.core.CacheDefinitions, item = cache.getItem(itemId);
  const notKeen = `Your ${kind} doesn't seem too keen to eat that.`;
  if (item.noteTemplate >= 0) return notKeen;
  const name = item.name.replace(DOSES, "");
  if (UPSET.has(name)) return `Feeding the ${name.toLowerCase()} to your ${kind} would give them an upset stomach.`;
  const obj = cache.getObjNames().get(itemId);
  if (EATS.has(obj) || SACK.test(obj) || heals(itemId)) return null;
  if (DATA.potionCategories.includes(item.category) && item.inventoryActions?.includes("Drink")) {
    return "Magical potions are not famous for their nutritional substance. Try some proper food.";
  }
  return notKeen;
}

/** The player's own follower, still out. */
function isOut(player, npc) {
  return player.getAttribute(services.currentAttribute) === npc && npc.getOwner() === player
    && npc.isRegistered() && !services.removing(npc);
}

const isBeside = (player, npc) => npc.getPrivateArea() === player.getPrivateArea()
  && player.getLocation().isWithinDistance(npc.getLocation(), 2);

function show(player, ...entries) {
  const { DialogueChainBuilder, EndDialogue } = api.core;
  const chain = new DialogueChainBuilder();
  for (const entry of entries) chain.add(entry);
  player.getDialogueManager().startDialogues(chain.add(new EndDialogue(entries.length)));
}

/** One item leaves the slot it was used from: the whole food, or the top one of a sack. */
function eat(player, npc, pet, slot, itemId) {
  const { Animation, CacheDefinitions, Item } = api.core, inventory = player.getInventory();
  const [, filling, held] = CacheDefinitions.getObjNames().get(itemId)?.match(SACK) ?? [];
  if (filling) {
    const left = Number(held) - 1;
    inventory.setItem(slot, new Item(CacheDefinitions.getObjId(left ? `sack_${filling}_${left}` : DATA.emptySack), 1)).refreshItems();
  } else {
    inventory.deleteAtSlot(slot, 1);
  }
  player.setPositionToFace(npc.getLocation());
  player.performAnimation(new Animation(CacheDefinitions.getSeqId(REACH_SEQ)));
  services.feed(player, pet);
}

function askAboutAlan(player, npc, pet, slot, itemId) {
  const { ItemStatementDialogue } = api.core, kind = kindOf(pet), manager = player.getDialogueManager();
  show(player, new ItemStatementDialogue(0, pet.itemId, `Are you sure you wish to feed your ${kind} alan's bones?`, ["No.", "Yes."], (button) => {
    manager.advance();
    if (button === 0) return void player.sendMessage("It would feel wrong to do so");
    // By its id: a slot that was emptied keeps its Item, with another id.
    if (player.busy() || !isOut(player, npc) || !isBeside(player, npc) || player.getInventory().getItems()[slot]?.getId() !== itemId) return;
    eat(player, npc, pet, slot, itemId);
    show(player, new ItemStatementDialogue(0, pet.itemId, `You feed your ${kind} alan's bones. Something feels wrong about all of this.`));
  }));
}

function onItemOnDog(event) {
  const { player, target: npc, itemId, slot } = event;
  const pet = services.getPetByNpcId(npc.getId()), kind = kindOf(pet);
  if (event.handled || !kind || !isOut(player, npc)) return;
  event.handled = true;
  if (api.core.CacheDefinitions.getObjNames().get(itemId) === ALANS_BONES) return askAboutAlan(player, npc, pet, slot, itemId);
  const refused = refusal(itemId, kind);
  if (refused) return show(player, new api.core.ItemStatementDialogue(0, pet.itemId, refused));
  eat(player, npc, pet, slot, itemId);
  player.sendMessage(`You feed your ${kind}.`);
}

function attach(pluginApi, helpers) {
  api = pluginApi;
  services = helpers;
  api.onItemOnNpc(onItemOnDog, { fallback: true });
}

module.exports = { attach, _test: { refusal, UPSET, EATS } };
