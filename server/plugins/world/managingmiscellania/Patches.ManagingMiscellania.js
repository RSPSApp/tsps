"use strict";

/**
 * The gardens a regent can tend for approval (OSRS Wiki: Flax and Herbs (Miscellania), Weedy patch, Dry patch,
 * Barren patch). Each player has their own, on the cache's multiloc varbits: 0 is overgrown, parched or bare, and
 * each step of work adds 1.
 *
 * - Raking (flax and herbs on Miscellania, the weedy patch on Etceteria): 3 weeds, a roll of 64 to 255 in 256.
 * - Watering the dry patch: twice, one charge each.
 * - Composting the barren patch: once, with compost or supercompost.
 *
 * Each needs level 10 Farming and gives 0.1 experience and +1 approval ("miscellania:tended"). Etceteria's three need
 * Royal Trouble; EtceteriaQueensLand.plugin.js refuses until then. At full approval the subjects refuse: Farmer
 * Fromund's words are the Wiki transcript's, and Miner Magnus says the same in rsprox 1757 tick 16446 and 1835 tick
 * 6534 (chathead 568).
 *
 * The dry and barren patches fall back a step after 30 seconds (Wiki). A failed rake is tried again 4 ticks later
 * (Wiki). In rsprox 91 (Leagues V) another player at the flax plays the rake's animation 2273 at ticks 21179 and 21183.
 * The rake's first swing two ticks after the click and its sound, the pour's animation and sound, a full pack losing the
 * weed and the refusal without a rake are those recorded on ordinary farming patches (Patches.Farming.js).
 *
 * Ours, as no recording or Wiki page has them: weeds grow back a stage every 30 seconds too; Gunnhild refuses for
 * Miscellania's two in the same words; the low-level line; and "Nothing interesting happens." for watering or
 * composting a patch that needs no more.
 */

const Common = require("./Common.ManagingMiscellania");

const LEVEL = 10;
const EXPERIENCE = 0.1;
/** 30 seconds. */
const FADE_TICKS = 50;
const TICK_MS = 600;
const FADE_MS = FADE_TICKS * TICK_MS;
const FIRST_SWING_TICKS = 2;
const RAKE_TICKS = 4;
const POUR_TICKS = 2;
const RAKE_CHANCE = { low: 64, high: 255 };
const ANIMATION = { RAKE: 2273, WATER: 2293, COMPOST: 2283 };
const SOUND = { RAKE: 2442, COMPOST: 2427 };
/** Chathead of the refusal at full approval. */
const DECLINING = 568;
const STATE_ATTRIBUTE = "miscellania.patches";
const NOTHING = "Nothing interesting happens.";
const ENOUGH = "Don't trouble yourself further, Your Highness, you've already done so much!";
const OLD_FASHIONED = "No, I think I'd better compost it the old-fashioned way.";

/** By map loc: `max` steps of work, the subject who tends it, and its tiles (south-west and north-east). */
const PATCHES = new Map([
  { id: 15079, work: "rake", varbit: "misc_flax_multivar", max: 3, keeper: "Gardener Gunnhild", area: [2524, 3852, 2527, 3854] },
  { id: 15084, work: "rake", varbit: "misc_herb_multivar", max: 3, keeper: "Gardener Gunnhild", area: [2526, 3848, 2526, 3848] },
  { id: 15067, work: "rake", varbit: "misc_weedingpatch_multivar", max: 3, keeper: "Farmer Fromund", etceteria: true, area: [2581, 3862, 2582, 3863] },
  { id: 15071, work: "water", varbit: "misc_wateringpatch_multivar", max: 2, keeper: "Farmer Fromund", etceteria: true, area: [2577, 3858, 2584, 3861] },
  { id: 15074, work: "compost", varbit: "misc_compostpatch_multivar", max: 1, keeper: "Farmer Fromund", etceteria: true, area: [2579, 3864, 2586, 3867] },
].map((patch) => [patch.id, patch]));
const KEEPER_IDS = { "Gardener Gunnhild": 3656, "Farmer Fromund": 3659 };

// --- State: { [loc id]: [steps done, when that last changed] }, only for patches with work done

const stateOf = (player) => player.getAttribute(STATE_ATTRIBUTE) ?? {};
const doneOf = (player, patch) => stateOf(player)[patch.id]?.[0] ?? 0;
/** One fading task a player and patch. */
const fadeKeys = new WeakMap();

function fadeKey(player, patch) {
  let keys = fadeKeys.get(player);
  if (!keys) fadeKeys.set(player, keys = new Map());
  if (!keys.has(patch)) keys.set(patch, { player, patch });
  return keys.get(patch);
}

function setDone(player, patch, done) {
  const state = { ...stateOf(player) };
  if (done > 0) state[patch.id] = [done, Date.now()];
  else delete state[patch.id];
  player.setAttribute(STATE_ATTRIBUTE, state);
  show(player, patch);
  if (Common.onIslands(player)) redraw(player, patch);
  scheduleFade(player, patch);
}

/** The client rebuilds a multiloc on object updates, not on varbit updates (as Patches.Farming.js). */
function redraw(player, patch) {
  const { MapObjects, Location } = Common.getCore();
  const sender = player.getPacketSender();
  const [minX, minY, maxX, maxY] = patch.area;
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      const object = MapObjects.get(patch.id, new Location(x, y, 0), player.getPrivateArea());
      if (!object) continue;
      sender.sendObjectRemoval(object);
      sender.sendObject(object);
    }
  }
}

function show(player, patch) {
  player.getPacketSender().sendVarbit(Common.getCore().CacheDefinitions.getVarbitId(patch.varbit), doneOf(player, patch));
}

function scheduleFade(player, patch, ticks = FADE_TICKS) {
  const { Task, TaskManager } = Common.getCore();
  const key = fadeKey(player, patch);
  TaskManager.cancelTasks(key);
  if (doneOf(player, patch) <= 0) return;
  TaskManager.submit(new (class extends Task {
    execute() {
      this.stop();
      if (player.isRegistered()) setDone(player, patch, doneOf(player, patch) - 1);
    }
  })(ticks, key));
}

/**
 * Time away counts, part of a step too. Weeds that have started growing back are fully grown after a hop (Wiki: "If you world hop after
 * the weeds have grown to the first stage, they will reset to fully grown"). A patch raked only in part is at the same stage.
 */
function onLogin({ player }) {
  const state = {};
  for (const patch of PATCHES.values()) {
    const [done, at] = stateOf(player)[patch.id] ?? [0, 0];
    const faded = Math.max(0, Math.floor((Date.now() - at) / FADE_MS));
    const left = patch.work === "rake" && (faded > 0 || done < patch.max) ? 0 : done - faded;
    if (left > 0) state[patch.id] = [left, at + faded * FADE_MS];
  }
  player.setAttribute(STATE_ATTRIBUTE, state);
  for (const patch of PATCHES.values()) {
    show(player, patch);
    const since = state[patch.id] ? Date.now() - state[patch.id][1] : 0;
    scheduleFade(player, patch, Math.max(1, Math.ceil((FADE_MS - since) / TICK_MS)));
  }
}

function onLogout({ player }) {
  const { TaskManager } = Common.getCore();
  for (const key of fadeKeys.get(player)?.values() ?? []) TaskManager.cancelTasks(key);
}

// --- Work

function keeperRefuses(player, patch) {
  const { DialogueChainBuilder, NpcDialogue } = Common.getCore();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new NpcDialogue(0, KEEPER_IDS[patch.keeper], ENOUGH, undefined, DECLINING)));
}

const fullApproval = (player) => Common.favour(player) >= Common.DATA.favourMax;

/** Etceteria's patches before Royal Trouble, whose clicks EtceteriaQueensLand.plugin.js answers. */
const queensLand = (player, patch) => patch.etceteria === true && !(Common.ruler(player) && Common.royalTrouble(player));

/** Whether the player may work on the patch; says why not. */
function allowed(player, patch) {
  Common.catchUp(player);
  if (fullApproval(player)) {
    keeperRefuses(player, patch);
    return false;
  }
  if (player.getSkillManager().getCurrentLevel(Common.getCore().Skill.FARMING) < LEVEL) {
    player.sendMessage(`You need level ${LEVEL} Farming.`);
    return false;
  }
  return true;
}

/** One step done: the patch, the experience, and the word to approval and to Throne of Miscellania. */
function tended(player, patch) {
  setDone(player, patch, doneOf(player, patch) + 1);
  player.getSkillManager().addExperiences(Common.getCore().Skill.FARMING, EXPERIENCE);
  Common.getApi().emitCustomEvent("miscellania:tended", { player, work: patch.work, keeper: patch.keeper, etceteria: patch.etceteria === true });
}

/** An action the player's next click or step cancels, as their other actions: `step` returns the ticks to its next go. */
function work(player, ticks, step) {
  const { Task, TaskManager } = Common.getCore();
  const from = player.getLocation().clone();
  TaskManager.cancelTasks(player.getIndex());
  const submit = (delay) => TaskManager.submit(new (class extends Task {
    execute() {
      this.stop();
      if (!player.isRegistered() || player.getHitpoints() <= 0 || player.busy() || !player.getLocation().equals(from)) return;
      const again = step();
      if (again) submit(again);
    }
  })(delay, player.getIndex()));
  submit(ticks);
}

function rakeChance(level) {
  const capped = Math.max(1, Math.min(99, level));
  return (1 + Math.floor((RAKE_CHANCE.low * (99 - capped)) / 98 + (RAKE_CHANCE.high * (capped - 1)) / 98 + 0.5)) / 256;
}

function hasRake(player) {
  if (player.getInventory().contains(Common.items().RAKE)) return true;
  player.sendMessage("You need a rake to weed a farming patch.");
  return false;
}

function rake(player, patch) {
  if (doneOf(player, patch) >= patch.max) { player.sendMessage(NOTHING); return; }
  if (!allowed(player, patch) || !hasRake(player)) return;
  const { Skill, Item } = Common.getCore();
  let swung = false;
  work(player, FIRST_SWING_TICKS, () => {
    if (swung && Math.random() < rakeChance(player.getSkillManager().getCurrentLevel(Skill.FARMING))) {
      if (!player.getInventory().isFull()) player.getInventory().addItem(new Item(Common.items().WEEDS, 1));
      tended(player, patch);
    }
    if (doneOf(player, patch) >= patch.max || fullApproval(player) || !player.getInventory().contains(Common.items().RAKE)) return 0;
    swung = true;
    perform(player, ANIMATION.RAKE, SOUND.RAKE);
    return RAKE_TICKS;
  });
}

function perform(player, animation, sound) {
  player.performAnimation(new (Common.getCore().Animation)(animation));
  if (sound) player.getPacketSender().sendSound(sound, 1, 0);
}

function water(player, patch, slot) {
  if (doneOf(player, patch) >= patch.max) { player.sendMessage(NOTHING); return; }
  if (!allowed(player, patch)) return;
  const pour = { player, slot, used: false };
  Common.getApi().emitCustomEvent("farming:use-water", pour);
  if (!pour.used) { player.sendMessage("Your can is empty."); return; }
  perform(player, ANIMATION.WATER);
  tended(player, patch);
}

function compost(player, patch, itemId) {
  if (doneOf(player, patch) >= patch.max) { player.sendMessage(NOTHING); return; }
  if (!allowed(player, patch)) return;
  const { Item } = Common.getCore();
  const inventory = player.getInventory();
  perform(player, ANIMATION.COMPOST, SOUND.COMPOST);
  work(player, POUR_TICKS, () => {
    if (doneOf(player, patch) >= patch.max || !inventory.contains(itemId)) return 0;
    inventory.deleteNumber(itemId, 1);
    inventory.addItem(new Item(Common.items().BUCKET_EMPTY, 1));
    tended(player, patch);
    return 0;
  });
}

/** Full or empty, Gricoller's too. */
const WATERING_CAN = /^Watering can(\([1-8]\))?$|^Gricoller's can$/;

function onRake({ player, object }) {
  const patch = PATCHES.get(object.getId());
  if (patch?.work !== "rake" || queensLand(player, patch)) return false;
  rake(player, patch);
}

/** Ultracompost, a bottomless bucket and anything else fall through to "Nothing interesting happens." (Wiki). */
function onItemOnObject(event) {
  const { player, object, itemId } = event;
  const patch = PATCHES.get(object.getId());
  if (!patch || event.handled || queensLand(player, patch)) return;
  const items = Common.items();
  if (patch.work === "rake" && itemId === items.RAKE) rake(player, patch);
  else if (patch.work === "water" && WATERING_CAN.test(Common.getCore().CacheDefinitions.getItem(itemId)?.name ?? "")) water(player, patch, event.itemSlot);
  else if (patch.work === "compost" && (itemId === items.BUCKET_COMPOST || itemId === items.BUCKET_SUPERCOMPOST)) compost(player, patch, itemId);
  else return;
  event.handled = true;
}

/** Fertile Soil cast on the barren patch: the player's own words, and no runes spent (Wiki, Barren patch). */
function onSpellOnObject(event) {
  const { player, object, spellWidget, spellItemId } = event;
  if (event.handled || PATCHES.get(object.getId())?.work !== "compost") return;
  const { CacheDefinitions, DialogueChainBuilder, PlayerDialogue } = Common.getCore();
  if (CacheDefinitions.getSpellName(spellWidget, spellItemId)?.toLowerCase() !== "fertile soil") return;
  event.handled = true;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, OLD_FASHIONED)));
}

module.exports = function registerPatches(api) {
  Common.bind(api);
  api.persistAttribute(STATE_ATTRIBUTE, null);
  api.onPlayerLogin(onLogin);
  api.onPlayerLogout(onLogout);
  for (const name of ["Flax", "Herbs", "Weedy patch"]) api.onObjectInteraction(name, { Rake: onRake });
  api.onItemOnObject(onItemOnObject, { noted: false });
  api.onSpellOnObject(onSpellOnObject);
};

module.exports._test = { PATCHES, STATE_ATTRIBUTE, ENOUGH, OLD_FASHIONED, NOTHING, onLogin, rakeChance };
