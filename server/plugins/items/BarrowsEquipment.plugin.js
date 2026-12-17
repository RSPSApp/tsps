const { PrayerHandler } = require("../../src/main/typescript/elvarg/game/content/PrayerHandler");
const { Barrows } = require("../../src/main/typescript/elvarg/game/content/combat/Barrows");
const { Equipment } = require("../../src/main/typescript/elvarg/game/model/container/impl/Equipment");
const { Flag } = require("../../src/main/typescript/elvarg/game/model/Flag");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { Task } = require("../../src/main/typescript/elvarg/game/task/Task");
const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { CombatType } = require("../../src/main/typescript/elvarg/game/content/combat/CombatType");
const { PendingHit } = require("../../src/main/typescript/elvarg/game/content/combat/hit/PendingHit");
const { HitDamage } = require("../../src/main/typescript/elvarg/game/content/combat/hit/HitDamage");
const { HitMask } = require("../../src/main/typescript/elvarg/game/content/combat/hit/HitMask");
const { Graphic } = require("../../src/main/typescript/elvarg/game/model/Graphic");
const { WeaponInterfaceManager } = require("../../src/main/typescript/elvarg/game/content/combat/WeaponInterfaceManager");
const ValueWarning = require("../interface/ValueWarning");

const META_KEY = "barrows";
const MAX_DURABILITY = 1000;
const TICKS_PER_DEGRADE = 90;
const WORN_OPTION_PARAM = 451;
const FIRST_WORN_OPTION_CLICK = 2;
const REPAIR_COSTS = [60, 100, 90, 80]; // helm, weapon, body, legs
/** NpcIdentifiers.BLACKSMITH_3: the Civitas illa Fortis blacksmith other blacksmiths share the name with. */
const CIVITAS_BLACKSMITH = 13332;
const BARROWS_WEAPONS = new Set([4710, 4718, 4726, 4734, 4747, 4755]);
/** Each brother's full set in the equipment effects panel (enum 3047); with the amulet of the damned, 2000 higher. */
const SET_TEXTS = { ahrims: 1, dharoks: 2, guthans: 3, karils: 4, torags: 5, veracs: 6 };
const DAMNED_SET_TEXT_OFFSET = 2000;

function durability(item) {
  const id = item?.getId?.();
  const base = Barrows.baseItemId(id);
  if (base == null) return null;
  const saved = Number(item.getMetaValue?.(META_KEY)?.remaining);
  if (Number.isInteger(saved)) return Math.max(0, Math.min(MAX_DURABILITY, saved));
  const stage = Barrows.stageOf(id);
  if (stage == null) return null;
  return [MAX_DURABILITY, 750, 500, 250, 0][stage] ?? MAX_DURABILITY;
}

function addSetTexts(request) {
  const player = request?.player;
  if (!player || !Array.isArray(request.setTexts)) return;
  const offset = Barrows.hasDamnedAmulet(player) ? DAMNED_SET_TEXT_OFFSET : 0;
  for (const [set, id] of Object.entries(SET_TEXTS)) {
    if (Barrows.hasFullSet(player, set)) request.setTexts.push(id + offset);
  }
}

function stageFor(remaining) {
  return remaining > 750 ? 0 : remaining > 500 ? 1 : remaining > 250 ? 2 : remaining > 0 ? 3 : 4;
}

function setDurability(item, remaining) {
  const base = Barrows.baseItemId(item?.getId?.());
  if (base == null) return false;
  const value = Math.max(0, Math.min(MAX_DURABILITY, Math.floor(remaining)));
  const stage = stageFor(value);
  item.setId(Barrows.stageItemIdFor(item.getId(), stage));
  item.setMetaValue(META_KEY, { remaining: value });
  return true;
}

function baseName(item) {
  return String(item?.getDefinition?.()?.getName?.() ?? "Barrows equipment").replace(/ \d+$/, "");
}

// rsprox 2600, ticks 18/129: pristine and worn Check; percentages refer to the current quarter.
function checkDurability(event) {
  if (!Barrows.isBarrowsItem(event.itemId) || Barrows.isBroken(event.itemId)) return;
  const definition = pluginApi.core.CacheDefinitions.getItem(event.itemId);
  const worn = event.interfaceId === Equipment.INVENTORY_INTERFACE_ID;
  const option = worn
    ? event.option ?? definition.params?.get?.(WORN_OPTION_PARAM + event.clickType - FIRST_WORN_OPTION_CLICK)
    : definition.inventoryActions?.[event.clickType - 1];
  if (option !== "Check") return;
  const name = pieceName(event.item);
  const pristine = Barrows.isPristine(event.itemId);
  const percent = Math.ceil(((durability(event.item) - 1) % 250 + 1) * 100 / 250);
  event.player.sendMessage(pristine
    ? `${name}: This item is pristine.`
    : `${name}: ${percent}% remaining until the next degradation.`);
  event.handled = true;
}

/** The used amulet's durability: an amulet with no saved count has all of it (the full amulet's first use). */
function damnedAmuletRemaining(item) {
  return Math.max(0, Math.min(MAX_DURABILITY, Math.floor(Number(item?.getMetaValue?.(META_KEY)?.remaining) || MAX_DURABILITY)));
}

/**
 * Check on the used Amulet of the Damned, in the inventory and worn (Wiki infobox: options "Wear, Check, Destroy",
 * worn option "Check"). It "will degrade at the same rate as any other barrows armour, but once it fully degrades,
 * it will turn to dust", so it has one stage: the percentage is of its whole durability. Ours: the wording, after
 * the Barrows pieces' "<name>: N% remaining ..." line; no recording Checks the amulet.
 */
function checkDamnedAmulet({ player, item }) {
  if (item?.getId?.() !== Barrows.AMULET_OF_THE_DAMNED) return false;
  const percent = Math.ceil(damnedAmuletRemaining(item) * 100 / MAX_DURABILITY);
  player.sendMessage(`Amulet of the Damned: ${percent}% remaining until it crumbles to dust.`);
  return true;
}

/**
 * "<Brother>'s <part> has degraded slightly." in red, each time the item moves to its next stage, the first use's
 * pristine -> 100 included (rsprox_transcripts/227/00086.txt:294617-294622, 227/00551.txt:48949-48952): helmet (Ahrim's
 * hood, Karil's coif), body, legs ("have", platelegs) or skirt, weapon.
 */
function degradedLine(item) {
  const name = pieceName(item);
  return `<col=ef1020>${name} ${name.endsWith(" legs") ? "have" : "has"} degraded slightly.</col>`;
}

/**
 * "<Brother>'s <part>", as both the degrade line and Check name the piece: rsprox 2600/2601 Check "Torag's weapon" and
 * "Torag's legs", the degrade lines above "Torag's helmet" and "Torag's weapon". Ours: Check naming a head piece the
 * degrade line's way (hood, coif, helmet); no recording Checks a helm.
 */
function pieceName(item) {
  const name = baseName(item);
  const brother = name.split("'s")[0];
  const slot = item.getDefinition?.()?.getEquipmentType?.()?.getSlot?.();
  let part = "weapon";
  if (slot === Equipment.HEAD_SLOT) part = /hood/i.test(name) ? "hood" : /coif/i.test(name) ? "coif" : "helmet";
  else if (slot === Equipment.BODY_SLOT) part = "body";
  else if (slot === Equipment.LEG_SLOT) part = /skirt/i.test(name) ? "skirt" : "legs";
  return `${brother}'s ${part}`;
}

function sendDegradeMessage(player, item, stage) {
  if (stage === 4) {
    // Ours: no recording shows the last stage break.
    player.sendMessage(`Your ${baseName(item)} has fully degraded and can no longer be used.`);
  } else {
    player.sendMessage(degradedLine(item));
  }
}

function barrowsItems(player) {
  return [...player.getEquipment().getItems(), ...player.getInventory().getItems()]
    .filter((item) => Barrows.isBarrowsItem(item?.getId?.()));
}

function repairCost(item) {
  const base = Barrows.baseItemId(item?.getId?.());
  if (base == null) return 0;
  const index = [4708, 4710, 4712, 4714, 4716, 4718, 4720, 4722, 4724, 4726, 4728, 4730, 4732, 4734, 4736, 4738, 4745, 4747, 4749, 4751, 4753, 4755, 4757, 4759].indexOf(base);
  return index === -1 ? 0 : (MAX_DURABILITY - durability(item)) * REPAIR_COSTS[index % 4];
}

function refresh(player, weaponChanged = false) {
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
  player.getUpdateFlag()?.flag?.(Flag.APPEARANCE);
  BonusManager.update(player);
  if (weaponChanged) WeaponInterfaceManager.assign(player);
}

function degradeEquipment(player) {
  let changed = false;
  let weaponChanged = false;
  for (const item of player.getEquipment().getItems()) {
    if (!Barrows.isBarrowsItem(item?.getId?.())) continue;
    weaponChanged ||= BARROWS_WEAPONS.has(Barrows.baseItemId(item.getId()));
    const remaining = durability(item);
    const beforeId = item.getId();
    const next = Math.max(0, remaining - 1);
    changed = setDurability(item, next) || changed;
    if (item.getId() !== beforeId) sendDegradeMessage(player, item, stageFor(next));
  }

  const amulet = player.getEquipment().get(Equipment.AMULET_SLOT);
  if (amulet?.getId?.() === Barrows.AMULET_OF_THE_DAMNED_FULL || amulet?.getId?.() === Barrows.AMULET_OF_THE_DAMNED) {
    const remaining = damnedAmuletRemaining(amulet) - 1;
    if (remaining <= 0) {
      player.getEquipment().set(Equipment.AMULET_SLOT, new Item(-1));
      player.sendMessage("Your amulet of the damned crumbles to dust.");
    } else {
      amulet.setId(Barrows.AMULET_OF_THE_DAMNED);
      amulet.setMetaValue(META_KEY, { remaining });
    }
    changed = true;
  }
  if (changed) refresh(player, weaponChanged);
  return changed;
}

/**
 * Each player's current fight: `cycle`, when its first swing (theirs or one at them) started, and `seen`, once the
 * player was in combat after it. `outgoing` preserves a genuine first use when manual spell teardown clears the
 * target before the next task. Cleared when a seen fight ends.
 */
const engagedCycles = new WeakMap();
/**
 * How long a swing at a player keeps its record before the player is in combat. The defender only gets an attacker
 * when the hit lands (CombatFactory sets under-attack on impact), a turn or more after the swing, and their task can
 * run in between; ranged and magic hits land up to several ticks later. Ours: 10 ticks covers the longest of those.
 */
const PENDING_SWING_TICKS = 10;

function processCycle() {
  return Number(pluginApi?.core?.World?.getProcessCycle?.()) || 0;
}

/**
 * "combat:attack-started": a swing, the player's own or one at them, is what puts them in combat for their gear. A
 * target picked with Attack and still being run at is not (issue 6061): rsprox 2600 attacks an NPC (OpNpc) on tick
 * 2669, walks, swings (seq 2068) on 2671 and the pristine Torag's hammers turn 100 on 2672, the tick after the swing.
 */
function swingStarted({ attacker, target }) {
  for (const entity of [attacker, target]) {
    if (!entity?.isPlayer?.()) continue;
    let engaged = engagedCycles.get(entity);
    if (!engaged) {
      engaged = { cycle: processCycle(), seen: false, outgoing: false };
      engagedCycles.set(entity, engaged);
    }
    if (entity === attacker && !engaged.seen && !engaged.outgoing) {
      engaged.outgoing = true;
      engaged.cycle = processCycle();
    }
  }
}

function startDegradation(player, TaskManager, CombatFactory, tasks) {
  if (tasks.has(player)) return;
  let inCombat = false;
  let ticks = 0;
  const task = new (class extends Task {
    constructor() { super(1, player); }
    execute() {
      if (player.isRegistered?.() === false) {
        tasks.delete(player);
        this.stop();
        return;
      }
      const engaged = engagedCycles.get(player);
      // A hand-cast's real swing is already a use, even though MagicCombatMethod.finished resets its target.
      // Incoming-only records still wait for impact; this does not extend the existing combat-exit policy.
      const outgoingFirstUse = engaged?.outgoing && !engaged.seen && processCycle() > engaged.cycle;
      if (!CombatFactory.inCombat(player) && !outgoingFirstUse) {
        // A swing at the player whose hit has not landed yet keeps its record (PR 6072 review): only a fight they
        // were in, or a swing that never connected, ends here.
        if (engaged?.seen || (engaged && processCycle() - engaged.cycle > PENDING_SWING_TICKS)) engagedCycles.delete(player);
        inCombat = false;
        ticks = 0;
        return;
      }
      if (engaged === undefined || processCycle() <= engaged.cycle) return;
      engaged.seen = true;
      if (!inCombat) {
        inCombat = true;
        ticks = TICKS_PER_DEGRADE;
        degradeEquipment(player);
        return;
      }
      if (--ticks <= 0) {
        ticks = TICKS_PER_DEGRADE;
        degradeEquipment(player);
      }
    }
  })();
  tasks.set(player, task);
  TaskManager.submit(task);
}

/** This warning's name in "item:drop-warning"'s `answered`. */
const DROP_WARNING = "barrows-break";
/** Wiki (Dharok's helm, infobox): the drop warning's own words. */
const DROP_WARNING_TEXT = "If you drop this item it will break. Are you sure you want to drop it?";

/**
 * Wiki (Barrows equipment): "When dropped, any piece of Barrows equipment will automatically degrade to 0. Players who
 * attempt to drop Barrows equipment will receive a warning message about this." A broken piece has nothing left to
 * lose and drops at once. Ours: the dialogue's layout (item box, then the yes/no options), as the value warning's.
 */
function dropWarning(request) {
  const { player, item } = request ?? {};
  const id = item?.getId?.();
  if (!player || request.warned || request.answered?.includes(DROP_WARNING)) return;
  if (!Barrows.isBarrowsItem(id) || Barrows.isBroken(id)) return;
  request.warned = true;
  ValueWarning.confirm(pluginApi.core, player, {
    itemId: id,
    text: DROP_WARNING_TEXT,
    title: `${item.getDefinition().getName()}: Really drop it?`,
    yes: "Drop it.",
    no: "No, keep it.",
    proceed: () => request.proceed(DROP_WARNING),
  });
}

/**
 * "item:dropping": the piece breaks as it leaves the inventory, once every warning (this one, the value warning) is
 * answered. Breaking it in the drop policy, before the warnings, left a cancelled drop broken in the inventory and
 * made the confirmed one miss, as the slot no longer held the id that was clicked (issue 6061; the wiki's 8 January
 * 2025 changelog fixes the same "break prematurely ... with the 'valuable item' warning active" on live).
 */
function breakOnDrop({ item }) {
  if (Barrows.isBarrowsItem(item?.getId?.())) setDurability(item, 0);
}

/** Repairs every damaged piece; returns false when it refuses (nothing to fix, or too few coins). */
function repairAll(player, costMultiplier = 1, announce = true) {
  const items = barrowsItems(player);
  const cost = Math.floor(items.reduce((total, item) => total + repairCost(item), 0) * costMultiplier);
  if (cost <= 0) {
    player.sendMessage("You have no damaged Barrows equipment to repair.");
    return false;
  }
  if (player.getInventory().getAmount(995) < cost) {
    player.sendMessage(`You need ${cost.toLocaleString("en-US")} coins to repair your Barrows equipment.`);
    return false;
  }
  player.getInventory().deleteNumber(995, cost);
  let weaponChanged = false;
  for (const item of items) {
    const base = Barrows.baseItemId(item.getId());
    weaponChanged ||= BARROWS_WEAPONS.has(base);
    item.setId(base).setMetaValue(META_KEY, undefined);
  }
  refresh(player, weaponChanged);
  if (announce) player.sendMessage(`Your Barrows equipment has been repaired for ${cost.toLocaleString("en-US")} coins.`);
  return true;
}

function toragDefence(entity, effectiveDefence) {
  if (!entity?.isPlayer?.() || !Barrows.hasDamnedSet(entity.getAsPlayer(), "torags")) return effectiveDefence;
  const skills = entity.getAsPlayer().getSkillManager();
  const missingHitpoints = Math.max(0, skills.getMaxLevel(Skill.HITPOINTS) - skills.getCurrentLevel(Skill.HITPOINTS));
  return Math.floor(effectiveDefence * (100 + missingHitpoints * Barrows.damnedMultiplier(entity.getAsPlayer())) / 100);
}

function chance(probability = 0.25) {
  return Math.random() < probability;
}

/** Scales each splat's roll from before the hitpoints cap, so a rule cutting from that roll (the Slagilith) still has it. */
function applyAhrimDamage(hit, target) {
  let remaining = target.getHitpoints();
  for (const damage of hit.getHits()) {
    damage.multiplyDamage(1.3, remaining);
    remaining -= damage.getDamage();
  }
  hit.updateTotalDamage();
}

let BonusManager;

let pluginApi;

// Attackers whose current hit roll is a Defiler hit, until its damage is rolled.
const defilerHits = new WeakSet();

/**
 * Verac's set (Defiler, https://oldschool.runescape.wiki/w/Verac%27s_armour): a melee attack
 * has a 25% chance to hit for certain and through protection prayers.
 */
function defilerRoll(event) {
  defilerHits.delete(event.attacker);
  if (event.combatType !== CombatType.MELEE || !pluginApi.getCombatFactory().fullVeracs(event.attacker) || !chance(0.25 * Barrows.damnedMultiplier(event.attacker))) return;
  event.forceAccurate = true;
  event.bypassProtectionPrayer = true;
  defilerHits.add(event.attacker);
}

/** "When the effect activates against monsters, the attack will do 1 extra damage." */
function defilerDamage({ attacker, target, damage }) {
  if (!defilerHits.delete(attacker) || !target?.isNpc?.()) return;
  damage.incrementDamage(1);
}

/**
 * `barrows:repair` { player, itemId, costMultiplier }: a repair somewhere other than an NPC (a
 * player-owned house's armour repair stand, which charges less with Smithing).
 */
function repairElsewhere({ player, itemId, costMultiplier = 1 }) {
  if (!Barrows.isBarrowsItem(itemId)) return;
  const cost = Math.floor(barrowsItems(player).reduce((total, item) => total + repairCost(item), 0) * costMultiplier);
  if (cost <= 0) {
    player.sendMessage("You have no damaged Barrows equipment to repair.");
    return;
  }
  pluginApi.sendMultiChatboxPrompt(player, `Repair all Barrows equipment for ${cost.toLocaleString("en-US")} coins?`, "Repair", () => repairAll(player, costMultiplier), "Cancel", () => {});
}

/**
 * Wiki (Update: Bank Placeholders & PID, 14 April 2016): partially degraded Barrows items
 * share their family's placeholder, so a withdrawn 100/75/50/25 piece leaves the undegraded
 * item's placeholder and any stage goes back into that slot. The cache gives the pristine and
 * the broken ids their own placeholder but not the partial stages, so map those onto the
 * family's undegraded id. Broken pieces keep their own cache placeholder.
 */
function placeholderIdentity(event) {
  const id = event.itemId;
  if (!Barrows.isBarrowsItem(id) || Barrows.isBroken(id)) return;
  const pristine = Barrows.pristineItemId(id);
  if (pristine == null) return;
  const partial = [];
  for (let stage = 0; stage < 4; stage++) {
    const stageId = Barrows.stageItemIdFor(pristine, stage);
    if (stageId != null) partial.push(stageId);
  }
  // Families the cache gives a placeholder of their own per stage (Echo pieces) keep them.
  if (partial.some((stageId) => pluginApi.core.ItemDefinition.forId(stageId).getPlaceholderId() >= 0)) return;
  event.placeholderId = pristine;
  event.itemIds = [...new Set([pristine, ...partial])];
}

function repairEquipment(event) {
  const { player } = event;
  const cost = barrowsItems(player).reduce((total, item) => total + repairCost(item), 0);
  if (cost <= 0) {
    // Talk-to must fall through so the NPC apostrophe-s own dialogue (e.g. Troll Stronghold Dunstan) plays;
    // only the Repair option answers when there is nothing to fix.
    if (Number(event.clickType) <= 1) return false;
    player.sendMessage("You have no damaged Barrows equipment to repair.");
    event.handled = true;
    return true;
  }
  pluginApi.sendMultiChatboxPrompt(player, `Repair all Barrows equipment for ${cost.toLocaleString("en-US")} coins?`, "Repair", () => repairAll(player), "Cancel", () => {});
  event.handled = true;
  return true;
}

/**
 * The Civitas illa Fortis blacksmith (NPC 13332) repairs Barrows gear for coins; the same name
 * belongs to other blacksmiths, so this answers only that NPC. Wiki (Transcript:Blacksmith):
 * "Can you repair something for me?", with the fee filled into the transcript's "[x]".
 */
function blacksmithCost(player) {
  return barrowsItems(player).reduce((total, item) => total + repairCost(item), 0);
}

function isCivitasBlacksmith(npcId) {
  return npcId === CIVITAS_BLACKSMITH;
}

function blacksmithCondition({ player, npcId, text }) {
  if (!isCivitasBlacksmith(npcId)) return null;
  const cost = blacksmithCost(player);
  const coins = player.getInventory().getAmount(995);
  const value = String(text ?? "").toLowerCase();
  if (value.includes("no repairable equipment")) return cost <= 0;
  if (value.includes("has repairable equipment")) return cost > 0;
  if (value.includes("doesn't have enough coins")) return cost > 0 && coins < cost;
  if (value.includes("has enough coins")) return cost > 0 && coins >= cost;
  return null;
}

function blacksmithLine(request) {
  if (!isCivitasBlacksmith(request.npcId)) return;
  const text = String(request.text ?? "");
  if (!text.includes("[x]")) return;
  request.text = text.replace(/\[x\]/g, blacksmithCost(request.player).toLocaleString("en-US"));
}

function blacksmithMenu(notice) {
  if (!isCivitasBlacksmith(notice.npcId) || !Array.isArray(notice.options)) return;
  const cost = blacksmithCost(notice.player).toLocaleString("en-US");
  notice.options = notice.options.map((option) => {
    const text = String(option.text ?? "");
    return text.includes("[x]") ? { ...option, text: text.replace(/\[x\]/g, cost) } : option;
  });
}

/**
 * The repair row's steps are the Wiki's wording; the repair itself happens on the choice. The menu's
 * figure is the fee the player agreed to, so charge only that: the price can change while the menu is
 * open (a piece leaving or entering the bank) and a refused repair must not play the thank-you line.
 */
function blacksmithChoice(choice) {
  if (!isCivitasBlacksmith(choice.npcId) || !String(choice.option ?? "").startsWith("Repair that item:")) return;
  const quoted = Number(String(choice.option).replace(/\D/g, ""));
  if (blacksmithCost(choice.player) !== quoted || !repairAll(choice.player, 1, false)) choice.end = true;
}

/** The right-click Repair option, only on the Civitas blacksmith. */
function civitasRepair(event) {
  if (!isCivitasBlacksmith(event.npcId)) return false;
  return repairEquipment(event);
}

module.exports = {
  name: "BarrowsEquipment",
  description: "Barrows armour and weapons: durability that degrades over time, repairs, and the Dharok, Guthan, Verac, Torag and Karil set-effect combat modifiers.",
  members: true,
  _test: { addSetTexts, durability, setDurability, stageFor, degradeEquipment, repairAll, refresh, placeholderIdentity, dropWarning, breakOnDrop, swingStarted, pieceName, DROP_WARNING_TEXT,
    blacksmithCost, blacksmithCondition, blacksmithLine, blacksmithMenu, blacksmithChoice, civitasRepair, checkDamnedAmulet },
  register(api) {
    pluginApi = api;
    BonusManager = api.getBonusManager();
    const tasks = new WeakMap();
    const TaskManager = api.getTaskManager();
    const CombatFactory = api.getCombatFactory();

    api.registerBonusProvider({
      apply({ player, bonuses }) {
        if (Barrows.hasDamnedSet(player, "veracs")) bonuses[13] += 7 * Barrows.damnedMultiplier(player);
      },
    });
    api.registerMeleeDefenseModifier(toragDefence);
    api.registerRangedDefenseModifier(toragDefence);
    api.registerMagicDefenseModifier(toragDefence);

    api.registerMeleeHitModifier((attacker, maxHit) => {
      if (!attacker.isNpc() || !CombatFactory.fullVeracs(attacker)) return maxHit;
      const target = api.core.hitTargetOf(attacker);
      return target && PrayerHandler.isActivated(target, PrayerHandler.PROTECT_FROM_MELEE)
        ? Math.floor(maxHit * 2 / 3) : maxHit;
    });
    api.onCombatHitRoll(defilerRoll);
    api.onCombatHitDamage(defilerDamage);
    api.onPlayerDealtDamage(({ player, target, hit }) => {
      // A burst or barrage's caught victims (isPrimaryTarget false) carry no set effect: only the hit on the
      // target the spell was cast on.
      if (!hit.getHandleAfterHitEffects() || !hit.isPrimaryTarget() || !hit.isAccurate()) return;
      if (hit.getCombatType() === CombatType.MAGIC && Barrows.hasDamnedSet(player, "ahrims") && chance(0.25 * Barrows.damnedMultiplier(player))) {
        applyAhrimDamage(hit, target);
      }
      if (hit.getCombatType() === CombatType.RANGED && Barrows.hasDamnedSet(player, "karils") && chance(0.25 * Barrows.damnedMultiplier(player))) {
        const secondHit = new PendingHit(player, target, hit.getCombatMethod(), {
          delay: hit.getDelay() + 1,
          damage: Math.floor(hit.getTotalDamage() / 2),
          experience: false,
          handleAfterHitEffects: false,
          rollAccuracy: false,
        });
        api.getCombatFactory().addPendingHit(secondHit);
      }
    });
    api.onCombatHitResolved(({ attacker, target, hit }) => {
      // A burst or barrage's caught victims (isPrimaryTarget false) carry no set effect: only the hit on the
      // target the spell was cast on.
      if (!hit.getHandleAfterHitEffects() || !hit.isPrimaryTarget() || !hit.isAccurate()) return;
      const damage = hit.getTotalDamage();
      if (target.isPlayer?.() && damage > 0 && Barrows.hasDamnedSet(target.getAsPlayer(), "dharoks") && chance(0.25 * Barrows.damnedMultiplier(target.getAsPlayer()))) {
        attacker.getCombat().getHitQueue().addPendingDamage([new HitDamage(Math.floor(damage * 0.15), HitMask.RED).markReflected().setSource(target)]);
      }
      if (!chance((attacker.isNpc() && CombatFactory.fullAhrims(attacker) ? 0.2 : 0.25) * Barrows.damnedMultiplier(attacker))) return;
      const player = attacker.isPlayer() ? attacker.getAsPlayer() : null;
      if (CombatFactory.fullGuthans(attacker) && damage > 0) {
        target.performGraphic(new Graphic(398));
        const maximum = player
          ? player.getSkillManager().getMaxLevel(Skill.HITPOINTS) + (Barrows.hasDamnedSet(player, "guthans") ? 10 : 0)
          : attacker.getAsNpc().getDefinition().getHitpoints();
        attacker.setHitpoints(Math.min(maximum, attacker.getHitpoints() + damage));
      } else if (target.isPlayer?.() && hit.getCombatType() === CombatType.MAGIC && CombatFactory.fullAhrims(attacker)) {
        const skills = target.getAsPlayer().getSkillManager();
        skills.setCurrentLevels(Skill.STRENGTH, Math.max(0, skills.getCurrentLevel(Skill.STRENGTH) - 5));
      } else if (target.isPlayer?.() && hit.getCombatType() === CombatType.RANGED && CombatFactory.fullKarils(attacker)) {
        const skills = target.getAsPlayer().getSkillManager();
        skills.setCurrentLevels(Skill.AGILITY, Math.floor(skills.getCurrentLevel(Skill.AGILITY) * 0.8));
      } else if (target.isPlayer?.() && hit.getCombatType() === CombatType.MELEE && CombatFactory.fullTorags(attacker)) {
        const playerTarget = target.getAsPlayer();
        playerTarget.setRunEnergy(Math.floor(playerTarget.getRunEnergy() * 0.8));
      }
    });

    api.onPlayerLogin(({ player }) => startDegradation(player, TaskManager, CombatFactory, tasks));
    api.onPlayerLogout(({ player }) => tasks.delete(player));
    api.onCanEquip((event) => {
      if (Barrows.isBroken(event.item?.getId?.())) {
        event.allow = false;
        event.player.sendMessage("This Barrows item is broken and must be repaired before you can wear it.");
      }
    });
    api.onItemDropPolicy((event) => {
      if (event.item?.getId?.() === Barrows.AMULET_OF_THE_DAMNED) {
        event.item.setId(-1);
        event.handled = true;
      }
    });
    api.onPlayerDeathItemDrop((event) => {
      // Wiki (Items Kept on Death): an unprotected piece goes to the grave unbroken after a PvM death, and to the
      // PKer as its broken version; a protected piece is kept as it is. A PvP death is the one Death.BrokenItems
      // breaks items on: a player killer, in the Wilderness or PvP-world ground (Wilderness.isIn).
      const pvp = event.killer?.isPlayer?.() === true && event.killer !== event.player && api.core.Wilderness.isIn(event.player);
      if (Barrows.isBarrowsItem(event.item?.getId?.()) && !event.kept && pvp) setDurability(event.item, 0);
      if (event.item?.getId?.() === Barrows.AMULET_OF_THE_DAMNED) {
        event.item.setId(-1);
        event.handled = true;
      }
    });
    api.onCustomEvent("item:drop-warning", dropWarning);
    api.onCustomEvent("item:dropping", breakOnDrop);
    api.onCustomEvent("combat:attack-started", swingStarted);
    api.onItemAction(checkDurability);
    api.onItemAction("Amulet of the Damned", { Check: checkDamnedAmulet });
    api.onNpcInteraction("Bob", { Repair: repairEquipment });
    api.onNpcInteraction("Aneirin", { Repair: repairEquipment });
    api.onNpcInteraction("Dunstan", { "Talk-to": repairEquipment });
    api.onNpcInteraction("Tindel Marchant", { "Talk-to": repairEquipment });
    api.onNpcInteraction("Blacksmith", { Repair: civitasRepair });
    api.onNpcDialogueCondition(blacksmithCondition);
    api.onCustomEvent("npc-dialogue:line", blacksmithLine);
    api.onCustomEvent("npc-dialogue:menu", blacksmithMenu);
    api.onCustomEvent("npc-dialogue:choice", blacksmithChoice);
    api.onCustomEvent("barrows:repair", repairElsewhere);
    api.onCustomEvent("equipment:effects", addSetTexts);
    api.onCustomEvent(api.core.Bank.PLACEHOLDER_IDENTITY_EVENT, placeholderIdentity);
  },
};
