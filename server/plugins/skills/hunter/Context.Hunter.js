"use strict";

const Saws = require("../../items/Saws");
const { actionExperience } = require("../SkillActions");
const { rollBoost } = require("../RollBoost");
const H = { api: null, core: null, data: null, tick: 0, players: new Set(), traps: new Set(), actions: new Map(), reserved: new Map(), hidden: new Map() };
const ANIM = Object.freeze({ SET: 5208, TAKE: 5207, SMALL: 5212, NET: 6605, OLD_NET: 6606, HANDS: 782, IMPLING_HANDS: 7171, IMPLING_CAUGHT: 6615, FALCON: 5162, NOOSE: 5255, TEASE: 5236, JUMP: 3067, BIRDHOUSE: 7057, BIRDHOUSE_IMCANDO: 8916, KICK: 423, PICKUP: 827, HERBI_APPEAR: 7687, HERBI_STUN: 7688, HERBI_BURROW: 7690, CAT_FALL: 5234, ANTELOPE_FALL: 10928 });

const SPECIAL_HUNT_METHODS = new Set(["broav", "herbiboar-tracking", "moss-lizard", "raid-bat"]);

function level(player, skill = H.core.Skill.HUNTER) {
  return player.getSkillManager().getCurrentLevel(skill);
}

function requireLevel(player, required, skill = H.core.Skill.HUNTER) {
  if (level(player, skill) >= required) return true;
  player.sendMessage(`You need level ${required} ${skill.getName()} to do this.`);
  return false;
}

/** Live's refusal of a creature above the player's Hunter level, for the catches it is recorded on. */
function requireCatchLevel(player, required, what) {
  if (level(player) >= required) return true;
  player.sendMessage(`You need a Hunter level of at least ${required} to catch ${what}.`);
  return false;
}

function hasTool(player, id) {
  const I = H.core.ItemIdentifiers;
  // A saw: Saws.js's saws (Amy's saw in either hand), carried or worn like the rest.
  const ids = id === I.HAMMER ? [I.HAMMER, I.IMCANDO_HAMMER, I.IMCANDO_HAMMER_OFF_HAND_] : id === I.KNIFE ? [I.KNIFE, I.FLETCHING_KNIFE]
    : id === I.SAW ? Saws.sawIds(H.core) : [id];
  return ids.some(tool => Number.isInteger(tool) && (player.getInventory().contains(tool) || player.getEquipment().getItems().some(item => item?.getId() === tool)));
}

function distance(a, b) {
  if (a.getZ() !== b.getZ()) return Infinity;
  return Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
}

/** Distance to a loc's whole footprint (drift-net anchors are 5x2), rotated with its face. */
function footprintDistance(from, object) {
  const at = object.getLocation(), definition = object.getDefinition?.();
  if (from.getZ() !== at.getZ()) return Infinity;
  const sizeX = definition?.getSizeX?.() ?? 1, sizeY = definition?.getSizeY?.() ?? 1;
  const turned = object.getFace() % 2 === 1, width = turned ? sizeY : sizeX, length = turned ? sizeX : sizeY;
  const gap = (point, start, size) => Math.max(0, start - point, point - (start + size - 1));
  return Math.max(gap(from.getX(), at.getX(), width), gap(from.getY(), at.getY(), length));
}

function nearby(player, entity, range = 2) {
  if (player.getPrivateArea() !== entity.getPrivateArea()) return false;
  const reach = entity instanceof H.core.GameObject ? footprintDistance(player.getLocation(), entity) : distance(player.getLocation(), entity.getLocation());
  return reach <= range;
}

function active(player) {
  return player.isRegistered() && player.getHitpoints() > 0;
}

function available(npc) {
  return npc.isRegistered() && npc.isVisible() && npc.getHitpoints() > 0 && !npc.isDyingFunction()
    && !npc.untargetable && !H.reserved.has(npc) && !H.hidden.has(npc);
}

function roll(min, max = min) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

/**
 * How many times likelier content makes `itemId` from `source`: "drops:chance" { player, source,
 * rules } (a league's boosted drops) answers rules { pattern, multiplier } on the item's name. A
 * 1-in-n roll hits on `roll(1, n) <= dropMultiplier(...)`.
 */
function dropMultiplier(player, source, itemId) {
  const rules = [];
  H.api?.emitCustomEvent?.("drops:chance", { player, source, rules });
  const name = String(H.core.ItemDefinition.forId(itemId)?.getName?.() ?? "");
  return rules.reduce((value, rule) => (rule.pattern.test(name) ? value * rule.multiplier : value), 1);
}

function rewardItems(loot) {
  return loot.map(([id, min, max]) => [id, roll(min, max ?? min)]);
}

// Preflight the complete exchange, including stacks and slots freed by inputs.
// ItemContainer.addItems itself can partially add; Hunter must never consume a
// trap/jar/clockwork and then lose the reward because a later item does not fit.
/** The inventory slots the exchange leaves used, or null when it can't happen (a missing input, a bad item). */
function slotsAfter(player, remove, add) {
  const inv = player.getInventory();
  const counts = new Map();
  for (const item of inv.getItems()) {
    if (item && item.getId() > 0 && item.getAmount() > 0) counts.set(item.getId(), (counts.get(item.getId()) ?? 0) + item.getAmount());
  }
  for (const [id, amount] of remove) {
    if (!Number.isInteger(id) || !Number.isInteger(amount) || amount <= 0 || (counts.get(id) ?? 0) < amount) return null;
    counts.set(id, counts.get(id) - amount);
  }
  for (const [id, amount] of add) {
    if (!Number.isInteger(id) || !Number.isInteger(amount) || id <= 0 || amount <= 0) return null;
    const total = (counts.get(id) ?? 0) + amount;
    if (total > 2147483647) return null;
    counts.set(id, total);
  }
  let slots = 0;
  for (const [id, amount] of counts) {
    if (amount > 0) slots += H.core.ItemDefinition.forId(id).isStackable() ? 1 : amount;
  }
  return slots;
}

function exchange(player, remove, add, commit = true) {
  const slots = slotsAfter(player, remove, add);
  if (slots === null || slots > player.getInventory().capacity()) return false;
  if (commit) {
    const inv = player.getInventory();
    for (const [id, amount] of remove) inv.deleteNumber(id, amount);
    for (const [id, amount] of add) inv.adds(id, amount);
  }
  return true;
}

/**
 * rsprox captures (pyre-fur-and-smallpouch-3/-4, rev 242): a deadfall catch on a full inventory says
 * "You don't have enough inventory space. You need 3 more free slots." for its bones, fur and meat,
 * also with an open meat pouch that had room. The rsprox.net archive has it on bird snares and net
 * traps too, singular for one ("You need 1 more free slot.", rev 237 recordings 01102, 01108, 01115),
 * N being what the inventory is short of.
 */
function catchRefusal(player, remove, add) {
  const short = (slotsAfter(player, remove, add) ?? 0) - player.getInventory().capacity();
  if (short <= 0) { player.getInventory().full(); return; }
  player.sendMessage(`You don't have enough inventory space. You need ${short} more free slot${short === 1 ? "" : "s"}.`);
}

/**
 * `exchange` for a catch's loot. As live (rsprox captures pyre-fur-and-smallpouch-1/-4): the catch
 * needs inventory room for all of it, meat and fur included, whatever an open pouch holds; once it
 * fits, an open meat or fur pouch takes what it has room for (`storage:gather`, skill Hunter) and
 * the rest goes to the inventory.
 */
function catchExchange(player, remove, add, commit = true) {
  if (!exchange(player, remove, add, false)) return false;
  if (!commit) return true;
  const inv = player.getInventory();
  for (const [id, amount] of remove) inv.deleteNumber(id, amount);
  for (const [id, amount] of add) {
    const request = { player, itemId: id, amount, stored: 0, skill: H.core.Skill.HUNTER };
    H.api.emitCustomEvent("storage:gather", request);
    const left = amount - request.stored;
    if (left > 0) inv.adds(id, left);
  }
  return true;
}

function drop(player, items, location, area = player.getPrivateArea()) {
  for (const [id, amount] of items) {
    if (H.core.ItemDefinition.forId(id).isStackable()) {
      H.core.ItemOnGroundManager.registerLocation(player, new H.core.Item(id, amount), location.clone(), area);
    } else {
      for (let i = 0; i < amount; i++) H.core.ItemOnGroundManager.registerLocation(player, new H.core.Item(id, 1), location.clone(), area);
    }
  }
}

/** Only chinchompas roll the baby chinchompa (Wiki base chances). */
function chinchompaPetBase(npcId) {
  const N = H.core.NpcIdentifiers;
  if (npcId === N.CHINCHOMPA) return 131395;
  if (npcId === N.CARNIVOROUS_CHINCHOMPA) return 98373;
  if (npcId === N.BLACK_CHINCHOMPA) return 82758;
  return undefined;
}

function xp(player, amount, method, npcId, extra = {}) {
  const gained = SPECIAL_HUNT_METHODS.has(method) ? amount : actionExperience(H.api, player, "HUNTER", null, amount);
  player.getSkillManager().addExperiences(H.core.Skill.HUNTER, gained);
  H.api.emitCustomEvent("hunter:success", { player, skill: H.core.Skill.HUNTER, method, npcId, xp: amount, petBase: chinchompaPetBase(npcId), ...extra });
}

// OSRS Wiki Module:Skilling success chart: rounded interpolation on a 256-roll.
function probability(low, high, l) {
  return Math.max(0, Math.min(1, (Math.floor(low + (high - low) * (l - 1) / 98 + 0.5) + 1) / 256));
}

function outfit(player) {
  const I = H.core.ItemIdentifiers;
  return [I.GUILD_HUNTER_HEADWEAR, I.GUILD_HUNTER_TOP, I.GUILD_HUNTER_LEGS, I.GUILD_HUNTER_BOOTS]
    .every(id => player.getEquipment().getItems().some(item => item?.getId() === id));
}

/** The full outfit in the equipment effects panel (enum 3047). */
const OUTFIT_SET_TEXT = 47;

function addOutfitSetText(request) {
  const player = request?.player;
  if (H.core && player?.getEquipment && outfit(player)) request.setTexts?.push(OUTFIT_SET_TEXT);
}

/**
 * Wiki (Guild hunter outfit): each worn piece raises the catch rate, headwear 0.2%, top 0.8%, legs 0.6%, boots 0.4%,
 * and the whole set worn another 0.5% (2.5% in all).
 */
function outfitCatchBonus(player) {
  const I = H.core.ItemIdentifiers;
  const worn = (id) => player.getEquipment().getItems().some(item => item?.getId() === id);
  const pieces = [[I.GUILD_HUNTER_HEADWEAR, 0.002], [I.GUILD_HUNTER_TOP, 0.008], [I.GUILD_HUNTER_LEGS, 0.006], [I.GUILD_HUNTER_BOOTS, 0.004]];
  return pieces.reduce((sum, [id, bonus]) => sum + (worn(id) ? bonus : 0), 0) + (outfit(player) ? 0.005 : 0);
}

/** The catch roll, as content may raise it ("hunter:catch-chance", a league relic that never fails). */
function chance(player, creature, bonus = 0, required = creature.level) {
  const l = level(player);
  if (l < required) return false;
  const request = { player, npcId: creature.npc, chance: Math.min(1, probability(creature.low, creature.high, l + rollBoost(H.api, player, H.core.Skill.HUNTER)) + bonus + outfitCatchBonus(player)) };
  H.api.emitCustomEvent("hunter:catch-chance", request);
  return Math.random() < request.chance;
}

function choose(player, entries, entity = null) {
  player.getDialogueManager().startDialogues(new H.core.DialogueChainBuilder().add(new H.core.OptionDialogue(0, {
    // Options arrive one-based (the first is 1).
    executeOption(option) {
      player.getPacketSender().sendInterfaceRemoval();
      if (active(player) && (!entity || nearby(player, entity))) entries[Number(option) - 1]?.[1]();
    },
  }, ...entries.map(([text]) => text))));
}

function cancel(player) {
  const action = H.actions.get(player);
  if (!action) return;
  H.actions.delete(player);
  action.cancel?.();
  player.performAnimation(H.core.Animation.DEFAULT_RESET_ANIMATION);
}

/**
 * A timed Hunter action. It resets the player's animation when it finishes, unless `reset` is false:
 * live leaves the deadfall's setting-up, dismantling and baiting animation to play out (rsprox
 * captures pyre-fur-and-smallpouch-1, rev 242; rsprox.net 1105, 1108, 1757: no reset after 5212).
 */
function begin(player, ticks, animation, finish, onCancel, { reset = true, step = null } = {}) {
  if (!active(player) || player.busy() || H.actions.has(player)) return false;
  player.getSkillManager().stopSkillable();
  H.players.add(player);
  // step: { ticks, run } runs once, that many ticks in, if the action is still going.
  H.actions.set(player, { due: H.tick + ticks, location: player.getLocation().clone(), area: player.getPrivateArea(), finish, cancel: onCancel, reset,
    step: step ? { due: H.tick + step.ticks, run: step.run } : null });
  if (animation != null) player.performAnimation(new H.core.Animation(animation));
  return true;
}

function processActions() {
  for (const [player, action] of H.actions) {
    if (!active(player) || player.getPrivateArea() !== action.area || !player.getLocation().equals(action.location)
      || player.getCombat().getTarget() || player.getCombat().getAttacker()) {
      cancel(player);
    } else if (action.step && H.tick >= action.step.due && H.tick < action.due) {
      const { run } = action.step;
      action.step = null;
      run();
    } else if (H.tick >= action.due) {
      finish(player);
    }
  }
}

/** Ends the player's running action now and runs what it was for. */
function finish(player) {
  const action = H.actions.get(player);
  if (!action) return;
  H.actions.delete(player);
  if (action.reset !== false) player.performAnimation(H.core.Animation.DEFAULT_RESET_ANIMATION);
  action.finish();
}

function hide(npc, ticks = 10, animationTicks = 0) {
  H.reserved.delete(npc);
  const queue = npc.getMovementQueue();
  H.hidden.set(npc, { due: H.tick + ticks, blocked: queue.isMovementBlocked(), untargetable: npc.untargetable, hideAt: H.tick + animationTicks });
  queue.reset();
  queue.setBlockMovement(true);
  npc.getCombat().reset();
  npc.untargetable = true;
  if (!animationTicks) npc.setVisible(false);
}

function reveal(npc) {
  const state = H.hidden.get(npc);
  H.hidden.delete(npc);
  if (!state || !npc.isRegistered()) return;
  npc.moveTo(npc.getSpawnPosition());
  npc.getMovementQueue().setBlockMovement(state.blocked);
  npc.untargetable = state.untargetable;
  npc.setVisible(true);
}

function processHidden() {
  for (const [npc, state] of H.hidden) {
    if (H.tick >= state.due || !npc.isRegistered()) reveal(npc);
    else if (H.tick >= state.hideAt && npc.isVisible()) npc.setVisible(false);
  }
}

function removeObject(object) {
  H.core.ObjectManager.deregister(object, true);
  object.getPrivateArea()?.detach(object);
  // Runtime traps have no base-map counterpart to suppress on region reload.
  const removed = H.core.World.getRemovedObjects();
  const index = removed.indexOf(object);
  if (index !== -1) removed.splice(index, 1);
}

/** Can the player hold no more of the tier's clues, with `pending` of them already won in the same reward? */
function ownsClue(player, tier, pending = 0) {
  const request = { player, tier, pending, allowed: null };
  H.api?.emitCustomEvent?.("treasure-trails:can-receive", request);
  if (typeof request.allowed === "boolean") return !request.allowed;
  if (pending > 0) return true;
  const names = [`Clue scroll (${tier.toLowerCase()})`, `Clue bottle (${tier.toLowerCase()})`,
    `Clue nest (${tier.toLowerCase()})`, `Scroll box (${tier.toLowerCase()})`];
  const contains = container => container?.getItems?.().some(item => item?.getAmount() > 0
    && names.includes(H.core.ItemDefinition.forId(item.getId()).getName()));
  return contains(player.getInventory()) || Array.from({ length: H.core.Bank.TOTAL_BANK_TABS }, (_, tab) => player.getBank(tab)).some(contains);
}

/** The item a won clue comes as: `itemId`, or its tier's scroll box once boxes are unlocked ("treasure-trails:clue-item"). */
function clueItem(player, itemId) {
  const request = { player, itemId, box: false };
  H.api?.emitCustomEvent?.("treasure-trails:clue-item", request);
  return request.itemId;
}

function questComplete(player, key) {
  const request = { player, key, complete: null };
  H.api.emitCustomEvent("quest:is-complete", request);
  return typeof request.complete === "boolean" ? request.complete : questStage(player, key) >= 2;
}

function questStage(player, key) {
  const value = Number(player.getAttribute(`quest.${key}.stage`));
  return Number.isFinite(value) ? value : 0;
}

module.exports = { H, ANIM, level, requireLevel, requireCatchLevel, hasTool, distance, nearby, active, available, roll, dropMultiplier, rewardItems,
  footprintDistance, exchange, catchExchange, catchRefusal, drop, xp, probability, outfit, addOutfitSetText, outfitCatchBonus, chance, choose, cancel, begin, finish, processActions, hide, reveal, processHidden, removeObject, questComplete, questStage, ownsClue, clueItem };
