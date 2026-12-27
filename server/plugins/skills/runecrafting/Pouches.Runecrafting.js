"use strict";

/**
 * Essence pouches: small, medium, large, giant and colossal.
 *
 * rsprox captures (rev 241, Guardians of the Rift and the index):
 * - A pouch holds one kind of essence at a time. Each pouch's count and kind are varbits
 *   (`<size>_essence_pouch`, `<size>_essence_pouch_type`: 1 rune, 2 pure, 3 daeyalt,
 *   4 guardian), cleared to 0 when it empties.
 * - Fill with the pouch full, or with nothing to fill it with, empties it instead (the
 *   left-click swaps between Fill and Empty, Wiki: 8 January 2025).
 * - Messages: "You do not have any essence to fill your pouch with.", "The pouch contains pure
 *   essence, so you can fill it only with more pure essence.", "There is no essence in this
 *   pouch.", "There are forty guardian essences in this pouch.", "Your pouch has decayed
 *   through use."
 * - Empty with a full inventory is a message box with synth 2277 (rsprox capture 1840): "Your
 *   inventory is too full to hold any more essence.", the colossal pouch naming its essence
 *   ("... any more guardian essence.").
 * Wiki: capacities 3/6/9/12; the colossal pouch holds 8/16/27/40 at 25/50/75/85 Runecraft. Pouches
 * decay with essence stored (medium ~270, large ~261, giant ~120, colossal ~320), never while a
 * Runecraft or max cape is worn; a decayed pouch holds 3/7/9/35, less and less as it is used on, and
 * vanishes in the end unless it is repaired (`decays`).
 *
 * The abyssal needle (Wiki): used on any of the four pouches with all of them, undecayed, in the
 * inventory, it stitches them into a colossal pouch: "You attempt to stitch together all of the
 * pouches.", 1,000 Crafting XP; 56 Crafting and 25 Runecraft, unboosted ("You need level 56 Crafting
 * to even attempt stitching these together."). The capacity line and the refusal for pouches that
 * still hold essence are ours.
 *
 * Other plugins: "runecrafting:remove-guardian-essence" { player } empties guardian essence from
 * every pouch (it can't leave Guardians of the Rift), and "runecrafting:repair-pouches"
 * { player, banked, repaired } repairs every decayed pouch.
 */

const { stillTalking } = require("../../npcs/StillTalking");

const POUCHES_ATTRIBUTE = "runecrafting:pouches";

const ESSENCES = [
  { type: 1, item: "blankrune", name: "rune essence" },
  { type: 2, item: "blankrune_high", name: "pure essence" },
  { type: 3, item: "blankrune_daeyalt", name: "daeyalt essence" },
  { type: 4, item: "gotr_guardian_essence", name: "guardian essence", bankable: false },
];
const GUARDIAN_ESSENCE_TYPE = 4;
const SOUND_INVENTORY_FULL = 2277;
const BANK_FILL_OP = 9; // bankside's cache param-595 action: Fill.

/**
 * `decays`: [essence stored since the last repair, what the pouch holds from then on]; 0 is a pouch that is gone.
 * The steps are the Wiki's table (Essence pouch, Degrading, revision 15365726). The colossal pouch's are its counts as
 * they stand: 7, 6, 5, 4, 3, 2 and 1 full uses. The other pouches' are counts that rise by 0 to 3 an essence, turned
 * into essence at the rate that puts the first step at the Wiki's 270, 261 and 120 essence.
 */
const POUCHES = [
  { key: "small", item: "rcu_pouch_small", level: 1, capacity: 3, varbit: "small_essence_pouch", typeVarbit: "small_essence_pouch_type" },
  {
    key: "medium", item: "rcu_pouch_medium", degraded: "rcu_pouch_medium_degrade", level: 25, capacity: 6,
    varbit: "medium_essence_pouch", typeVarbit: "medium_essence_pouch_type",
    decayVarp: "rcu_pouch_degradation_med", decays: [[270, 3], [540, 0]],
  },
  {
    key: "large", item: "rcu_pouch_large", degraded: "rcu_pouch_large_degrade", level: 50, capacity: 9,
    varbit: "large_essence_pouch", typeVarbit: "large_essence_pouch_type",
    decayVarp: "rcu_pouch_degradation_large", decays: [[261, 7], [392, 5], [522, 3], [653, 0]],
  },
  {
    key: "giant", item: "rcu_pouch_giant", degraded: "rcu_pouch_giant_degrade", level: 75, capacity: 12,
    varbit: "giant_essence_pouch", typeVarbit: "giant_essence_pouch_type",
    decayVarp: "rcu_pouch_degradation_giant", decays: [[120, 9], [180, 8], [240, 7], [360, 6], [480, 5], [600, 3], [720, 0]],
  },
  {
    key: "colossal", item: "rcu_pouch_colossal", degraded: "rcu_pouch_colossal_degrade", level: 25,
    capacityByLevel: [[85, 40], [75, 27], [50, 16], [25, 8]], namesEssence: true,
    varbit: "colossal_essence_pouch", typeVarbit: "colossal_essence_pouch_type",
    decayVarbit: "rcu_pouch_degradation_colossal",
    decays: [[320, 35], [565, 30], [745, 25], [870, 20], [950, 15], [995, 10], [1015, 5], [1020, 0]],
  },
];

const NUMBERS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty"];

let core;
let pluginApi;
const ids = new Map();

function objId(name) {
  if (!ids.has(name)) ids.set(name, core.CacheDefinitions.getObjId(name));
  return ids.get(name);
}

function varbitId(name) {
  if (!ids.has(`varbit:${name}`)) ids.set(`varbit:${name}`, core.CacheDefinitions.getVarbitId(name));
  return ids.get(`varbit:${name}`);
}

function varpId(name) {
  if (!ids.has(`varp:${name}`)) ids.set(`varp:${name}`, core.CacheDefinitions.getVarpId(name));
  return ids.get(`varp:${name}`);
}

/** "forty", "twenty-seven": live writes the count out (rsprox: "There are forty guardian essences"). */
function words(count) {
  if (count < 20) return NUMBERS[count];
  const tens = TENS[Math.floor(count / 10)];
  return count % 10 === 0 ? tens : `${tens}-${NUMBERS[count % 10]}`;
}

function pouchFor(itemId) {
  return POUCHES.find((pouch) => objId(pouch.item) === itemId || (pouch.degraded && objId(pouch.degraded) === itemId)) ?? null;
}

function essenceOfType(type) {
  return ESSENCES.find((essence) => essence.type === type) ?? null;
}

function runecraftLevel(player) {
  return player.getSkillManager().getMaxLevel(core.Skill.RUNECRAFTING);
}

function isDegraded(player, pouch) {
  return Boolean(pouch.degraded) && player.getInventory().contains(objId(pouch.degraded))
    && !player.getInventory().contains(objId(pouch.item));
}

function intactCapacity(player, pouch) {
  if (!pouch.capacityByLevel) return pouch.capacity;
  const level = runecraftLevel(player);
  return pouch.capacityByLevel.find(([required]) => level >= required)?.[1] ?? 0;
}

function capacity(player, pouch) {
  const whole = intactCapacity(player, pouch);
  if (!isDegraded(player, pouch)) return whole;
  const held = decayedCapacity(pouch, stateOf(player, pouch).decay);
  if (!pouch.capacityByLevel) return held;
  // Wiki (Essence pouch): the colossal pouch's table is for 85 Runecraft, and its quantities "linearly scale downward"
  // below it. Rounded down (ours): 7 where the intact pouch holds 8.
  return Math.floor(held * whole / pouch.capacityByLevel[0][1]);
}

/** What a decayed pouch holds after `stored` essence. One that is decayed has made the first step, whatever its count says. */
function decayedCapacity(pouch, stored) {
  return pouch.decays.findLast(([after], step) => step === 0 || (stored ?? 0) >= after)[1];
}

// ------------------------------------------------------------------ state

/**
 * { small: { amount, type, decay }, ... }. Saves from before essence kinds (an array of
 * { pouch: { itemId }, runeEssenceAmt, pureEssenceAmt }) load as rune or pure essence.
 */
function states(player) {
  const raw = player.getAttribute(POUCHES_ATTRIBUTE);
  if (raw && !Array.isArray(raw) && typeof raw === "object") return raw;
  const migrated = {};
  for (const pouch of POUCHES) migrated[pouch.key] = { amount: 0, type: 0, decay: 0 };
  for (const entry of Array.isArray(raw) ? raw : []) {
    const pouch = pouchFor(entry?.pouch?.itemId ?? -1);
    if (!pouch) continue;
    const pure = Math.max(0, Number(entry.pureEssenceAmt) || 0);
    const rune = Math.max(0, Number(entry.runeEssenceAmt) || 0);
    migrated[pouch.key] = pure > 0
      ? { amount: pure, type: 2, decay: 0 }
      : { amount: rune, type: rune > 0 ? 1 : 0, decay: 0 };
  }
  player.setAttribute(POUCHES_ATTRIBUTE, migrated);
  return migrated;
}

function stateOf(player, pouch) {
  const all = states(player);
  if (!all[pouch.key]) all[pouch.key] = { amount: 0, type: 0, decay: 0 };
  return all[pouch.key];
}

function save(player, pouch, state) {
  if (state.amount <= 0) {
    state.amount = 0;
    state.type = 0;
  }
  player.setAttribute(POUCHES_ATTRIBUTE, { ...states(player), [pouch.key]: state });
  sync(player, pouch, state);
}

function sync(player, pouch, state) {
  const sender = player.getPacketSender();
  sender.sendVarbit(varbitId(pouch.varbit), state.amount);
  sender.sendVarbit(varbitId(pouch.typeVarbit), state.type);
  if (pouch.decayVarp) sender.sendConfig(varpId(pouch.decayVarp), state.decay ?? 0);
  if (pouch.decayVarbit) sender.sendVarbit(varbitId(pouch.decayVarbit), Math.min(1023, state.decay ?? 0));
}

// ------------------------------------------------------------------ fill, check, empty

function essenceToFill(player, state) {
  const inventory = player.getInventory();
  if (state.type) {
    const kind = essenceOfType(state.type);
    return inventory.getAmount(objId(kind.item)) > 0 ? kind : null;
  }
  return ESSENCES.find((essence) => inventory.getAmount(objId(essence.item)) > 0) ?? null;
}

function hasAnyEssence(player) {
  return ESSENCES.some((essence) => player.getInventory().getAmount(objId(essence.item)) > 0);
}

function fill(event) {
  const pouch = pouchFor(event.itemId);
  if (!pouch) return false;
  const { player } = event;
  if (runecraftLevel(player) < pouch.level) {
    player.sendMessage(`You need a Runecrafting level of at least ${pouch.level} to use this.`);
    return true;
  }
  const state = stateOf(player, pouch);
  const room = capacity(player, pouch) - state.amount;
  const kind = essenceToFill(player, state);
  if (state.amount > 0 && (room <= 0 || !hasAnyEssence(player))) {
    empty(event);
    return true;
  }
  if (!kind) {
    if (state.type && hasAnyEssence(player)) {
      const held = essenceOfType(state.type).name;
      player.sendMessage(`The pouch contains ${held}, so you can fill it only with more ${held}.`);
    } else {
      player.sendMessage("You do not have any essence to fill your pouch with.");
    }
    return true;
  }
  const inventory = player.getInventory();
  const moved = Math.min(room, inventory.getAmount(objId(kind.item)));
  inventory.delete(objId(kind.item), moved);
  inventory.refreshItems();
  state.amount += moved;
  state.type = kind.type;
  decay(player, pouch, state, moved);
  save(player, pouch, state);
  // "runecrafting:pouch-filled" { player, itemId, amount }: essence put into the pouch.
  if (moved > 0) pluginApi.emitCustomEvent("runecrafting:pouch-filled", { player, itemId: event.itemId, amount: moved });
  return true;
}

function fillFromBank(event) {
  if (event.handled || event.op !== BANK_FILL_OP || !(event.depositBox || core.Bank.isOpen(event.player))) return;
  if (event.player.getInventory().forSlot(event.slot) !== event.item) return;
  if (!pouchFor(event.item.getId())) return;
  // The bank's side op skips the item check the inventory's Fill has (ItemActionPacketListener): ask it here, so
  // FreeToPlay refuses the members pouch on a free world with its own line.
  if (core.PluginManager.emitCanUseItem(event.player, event.item.getId(), "action", "Fill") === false) {
    event.handled = true;
    return;
  }
  event.handled = fill({ player: event.player, itemId: event.item.getId() });
}

function check(event) {
  const pouch = pouchFor(event.itemId);
  if (!pouch) return false;
  const state = stateOf(event.player, pouch);
  if (state.amount <= 0) {
    event.player.sendMessage("There is no essence in this pouch.");
    return true;
  }
  const name = essenceOfType(state.type)?.name ?? "essence";
  event.player.sendMessage(state.amount === 1
    ? `There is one ${name} in this pouch.`
    : `There are ${words(state.amount)} ${name}s in this pouch.`);
  return true;
}

function empty(event) {
  const pouch = pouchFor(event.itemId);
  if (!pouch) return false;
  const { player } = event;
  const state = stateOf(player, pouch);
  if (state.amount <= 0) {
    player.sendMessage("There is no essence in this pouch.");
    return true;
  }
  const inventory = player.getInventory();
  const space = inventory.getFreeSlots();
  if (space <= 0) {
    const essence = pouch.namesEssence ? essenceOfType(state.type)?.name ?? "essence" : "essence";
    player.getPacketSender().sendSound(SOUND_INVENTORY_FULL, 1, 0);
    const { DialogueChainBuilder, StatementDialogue } = core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new StatementDialogue(0, `Your inventory is too full to hold any more ${essence}.`)));
    return true;
  }
  const moved = Math.min(space, state.amount);
  inventory.adds(objId(essenceOfType(state.type).item), moved);
  state.amount -= moved;
  save(player, pouch, state);
  return true;
}

function bankEmptyContainers({ player }) {
  const { Bank, Item } = core;
  if (!Bank.isOpen(player)) return;
  const processed = new Set();
  let moved = 0;
  for (const container of player.getInventory().getValidItems()) {
    const pouch = pouchFor(container.getId());
    if (!pouch || processed.has(pouch)) continue;
    processed.add(pouch);
    const state = stateOf(player, pouch);
    const essence = essenceOfType(state.type);
    if (!essence || essence.bankable === false || !Number.isSafeInteger(state.amount) || state.amount <= 0) continue;
    if (core.PluginManager.emitCanUseItem(player, container.getId(), "action", "Empty") === false) continue;
    const id = objId(essence.item);
    if (id == null) continue;
    const item = new Item(id, state.amount);
    if (pluginApi.emitCanBankItem(player, item, { quiet: true }) === false) continue;
    const bank = player.getBank(Bank.getTabForItem(player, id));
    const accepted = bank.getAddableAmount(item);
    if (accepted <= 0) continue;
    bank.add(item.setAmount(accepted), false);
    save(player, pouch, { ...state, amount: state.amount - accepted });
    moved += accepted;
  }
  if (moved > 0) player.getBank(player.getCurrentBankTab()).refreshItems();
}

// ------------------------------------------------------------------ decay and repair

function wearsRunecraftCape(player) {
  const request = { player, skill: "RUNECRAFTING", result: false };
  pluginApi.emitCustomEvent("skillcape:has-perk", request);
  return request.result === true;
}

/** A worn Redwood-lit abyssal lantern prevents pouch degradation, including outside the Rift. */
function wearsRedwoodLantern(player) {
  const shield = player.getEquipment?.()?.getItems?.()?.[core.Equipment.SHIELD_SLOT];
  const lantern = objId("abyssal_lantern_redwood");
  return Number.isInteger(lantern) && shield?.getId?.() === lantern;
}

/**
 * Wiki: pouches decay with stored essence; a worn Runecraft cape or Redwood lantern stops it. Each step says the line
 * rsprox shows for the first one; the line for a pouch that is gone is ours.
 */
function decay(player, pouch, state, stored) {
  if (!pouch.degraded || stored <= 0 || wearsRunecraftCape(player) || wearsRedwoodLantern(player)) return;
  const [firstStep] = pouch.decays[0];
  const wasDecayed = isDegraded(player, pouch);
  const before = wasDecayed ? Math.max(state.decay ?? 0, firstStep) : state.decay ?? 0;
  state.decay = before + stored;
  if (state.decay < firstStep) return;
  const holds = decayedCapacity(pouch, state.decay);
  if (wasDecayed && holds === decayedCapacity(pouch, before)) return;
  const inventory = player.getInventory();
  const essence = objId(essenceOfType(state.type).item);
  inventory.delete(objId(wasDecayed ? pouch.degraded : pouch.item), 1);
  if (holds > 0) inventory.adds(objId(pouch.degraded), 1);
  const kept = holds > 0 ? Math.min(state.amount, capacity(player, pouch)) : 0;
  const excess = state.amount - kept;
  state.amount = kept;
  if (holds === 0) state.decay = 0;
  // Wiki: return the excess only when all of it fits; stored excess is otherwise lost.
  if (excess > 0 && inventory.getFreeSlots() >= excess) inventory.adds(essence, excess);
  inventory.refreshItems();
  player.sendMessage(holds > 0 ? "Your pouch has decayed through use." : "Your pouch has decayed completely and falls apart.");
}

/** The player's bank tabs, without the search results' copy. */
const bankTabs = (player) => player.getBanks().filter((bank, tab) => bank && tab !== core.Bank.BANK_SEARCH_TAB_INDEX);

/** The decayed pouches of one kind in the bank. */
function bankedDecayed(player, pouch) {
  return bankTabs(player).flatMap((bank) => bank.getItems().filter((item) => item?.getId() === objId(pouch.degraded) && item.getAmount() > 0));
}

/** A decayed pouch in the bank is whole where it lies, or in its own placeholder if the bank has one, in any tab. */
function repairBanked(player, pouch) {
  const whole = objId(pouch.item);
  const kept = bankTabs(player).find((bank) => bank.getItems().some((held) => held?.getId() === whole && held.getAmount() === 0));
  let repaired = 0;
  for (const bank of bankTabs(player)) {
    for (const item of [...bank.getItems()]) {
      if (item?.getId() !== objId(pouch.degraded) || item.getAmount() <= 0) continue;
      repaired += item.getAmount();
      if (kept) {
        bank.removeSlot(bank.getItems().indexOf(item));
        kept.add(new core.Item(whole, item.getAmount()), false);
      } else {
        item.setId(whole);
      }
    }
  }
  return repaired;
}

/** "runecrafting:repair-pouches" { player, banked }: every decayed pouch the player carries is whole again (`banked`: or has in the bank). */
function repairPouches(request) {
  const { player } = request;
  const inventory = player.getInventory();
  let repaired = 0;
  for (const pouch of POUCHES) {
    if (!pouch.degraded) continue;
    const state = stateOf(player, pouch);
    const decayed = inventory.getAmount(objId(pouch.degraded));
    if (decayed > 0) {
      inventory.delete(objId(pouch.degraded), decayed);
      inventory.adds(objId(pouch.item), decayed);
      repaired += decayed;
    }
    if (request.banked) repaired += repairBanked(player, pouch);
    if (decayed > 0 || state.decay) {
      state.decay = 0;
      save(player, pouch, state);
    }
  }
  if (repaired > 0) inventory.refreshItems();
  request.repaired = repaired;
}

// ------------------------------------------------------------------ the Dark Mage's repairs

/**
 * The Dark Mage in the Abyss repairs decayed pouches for free, those in the bank too (Wiki). Talk-to: rsprox_transcripts/227/01840.txt and
 * 227/01850.txt update the inventory on his "Fine. A simple transfiguration spell..." line. Repairs plays his
 * transcript's right-click variant: the repair happens on its action step (ulwHnr), and the condition picks it.
 */
const DARK_MAGE_REPAIR_LINE = /^Fine\. A simple transfiguration spell/;
const DARK_MAGE_REPAIR_VARIANT = "standard-dialogue-when-using-the-right-click-repair-option";
const DARK_MAGE = { HAS_DECAYED: "LQdAzp", NONE_DECAYED: "zxR0BW", REPAIR: "ulwHnr" };

function isDarkMage(npcId) {
  return npcId === core.NpcIdentifiers.DARK_MAGE;
}

function hasDecayed(player) {
  const inventory = player.getInventory();
  return POUCHES.some((pouch) => pouch.degraded
    && (inventory.contains(objId(pouch.degraded)) || bankedDecayed(player, pouch).length > 0));
}

function darkMageRepairs({ player, npcId, npc }) {
  if (!isDarkMage(npcId)) return false;
  const request = { player, npcId, npc, variant: DARK_MAGE_REPAIR_VARIANT, handled: false };
  pluginApi.emitCustomEvent("npc-dialogue:start", request);
  return request.handled === true;
}

function darkMageCondition({ player, npcId, stepId }) {
  if (!isDarkMage(npcId)) return null;
  if (stepId === DARK_MAGE.HAS_DECAYED) return hasDecayed(player);
  if (stepId === DARK_MAGE.NONE_DECAYED) return !hasDecayed(player);
  return null;
}

function darkMageMends({ player, npc }) {
  if (stillTalking(player, npc)) repairPouches({ player, banked: true, repaired: 0 });
}

function darkMageAction(action) {
  if (isDarkMage(action.npcId) && action.stepId === DARK_MAGE.REPAIR) darkMageMends(action);
}

/** The repair is done as he says it, not while the player is still asking. */
function darkMageLine(line) {
  if (!isDarkMage(line.npcId) || !DARK_MAGE_REPAIR_LINE.test(line.text ?? "")) return;
  line.before = () => darkMageMends(line);
}

/** "runecrafting:remove-guardian-essence": guardian essence can't leave the minigame. */
function removeGuardianEssence({ player }) {
  for (const pouch of POUCHES) {
    const state = stateOf(player, pouch);
    if (state.type !== GUARDIAN_ESSENCE_TYPE) continue;
    state.amount = 0;
    save(player, pouch, state);
  }
}

// ------------------------------------------------------------------ the abyssal needle

const STITCHED = ["small", "medium", "large", "giant"];
const STITCH_CRAFTING = 56;
const STITCH_RUNECRAFT = 25;
const STITCH_XP = 1000;

function stitch(event) {
  const { player } = event;
  const inventory = player.getInventory();
  const pouches = STITCHED.map((key) => POUCHES.find((pouch) => pouch.key === key));
  if (!pouches.every((pouch) => inventory.contains(objId(pouch.item)))) return false;
  const skills = player.getSkillManager();
  if (skills.getMaxLevel(core.Skill.CRAFTING) < STITCH_CRAFTING || runecraftLevel(player) < STITCH_RUNECRAFT) {
    player.sendMessage("You need level 56 Crafting to even attempt stitching these together.");
    return true;
  }
  if (pouches.some((pouch) => stateOf(player, pouch).amount > 0)) {
    player.sendMessage("You should empty your pouches before stitching them together.");
    return true;
  }
  for (const pouch of pouches) inventory.delete(objId(pouch.item), 1);
  const colossal = POUCHES.find((pouch) => pouch.key === "colossal");
  inventory.adds(objId(colossal.item), 1);
  inventory.refreshItems();
  // A new pouch starts unworn, whatever became of an earlier one.
  save(player, colossal, { ...stateOf(player, colossal), decay: 0 });
  skills.addExperiences(core.Skill.CRAFTING, STITCH_XP);
  player.sendMessage("You attempt to stitch together all of the pouches.");
  player.sendMessage(`Your colossal pouch can hold ${capacity(player, colossal)} essence.`);
  pluginApi.emitCustomEvent("runecrafting:pouches-stitched", { player });
  return true;
}

function login({ player }) {
  for (const pouch of POUCHES) sync(player, pouch, stateOf(player, pouch));
}

/**
 * A death that empties the pouches (the storage items' death hook decides when) takes the
 * essence out of each carried pouch.
 */
const deathContainer = {
  holds: (item) => pouchFor(item.getId()) !== null,
  varbit: "emptyondeath_essencepouch",
  empty(player, item) {
    const pouch = pouchFor(item.getId());
    const state = stateOf(player, pouch);
    const essence = essenceOfType(state.type);
    if (!essence || state.amount <= 0) return [];
    const contents = [{ id: objId(essence.item), amount: state.amount }];
    save(player, pouch, { ...state, amount: 0 });
    return contents;
  },
};

function attach(api) {
  core = api.core;
  pluginApi = api;
  api.onPlayerLogin(login);
  api.onCustomEvent(core.Bank.INVENTORY_OP_EVENT, fillFromBank);
  api.onItemAction("Small pouch", { Fill: fill, Check: check, Empty: empty });
  api.onItemAction("Medium pouch", { Fill: fill, Check: check, Empty: empty });
  api.onItemAction("Large pouch", { Fill: fill, Check: check, Empty: empty });
  api.onItemAction("Giant pouch", { Fill: fill, Check: check, Empty: empty });
  api.onItemAction("Colossal pouch", { Fill: fill, Check: check, Empty: empty });
  api.onCustomEvent("runecrafting:remove-guardian-essence", removeGuardianEssence);
  api.onItemOnItem("Abyssal needle", "Small pouch", stitch);
  api.onItemOnItem("Abyssal needle", "Medium pouch", stitch);
  api.onItemOnItem("Abyssal needle", "Large pouch", stitch);
  api.onItemOnItem("Abyssal needle", "Giant pouch", stitch);
  api.onCustomEvent("runecrafting:repair-pouches", repairPouches);
  api.onCustomEvent("bank:empty-containers", bankEmptyContainers);
  api.onCustomEvent("storage:death-containers", (query) => query.containers.push(deathContainer));
  api.onNpcInteraction("Dark Mage", { Repairs: darkMageRepairs });
  api.onNpcDialogueCondition(darkMageCondition);
  api.onCustomEvent("npc-dialogue:action", darkMageAction);
  api.onCustomEvent("npc-dialogue:line", darkMageLine);
}

module.exports = { attach, hasDecayed, words, POUCHES_ATTRIBUTE, _test: { states, capacity, pouchFor } };
