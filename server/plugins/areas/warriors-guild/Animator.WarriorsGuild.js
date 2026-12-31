/**
 * Warriors' Guild: Shanomi's animation room. A plain full helm, platebody and platelegs of one
 * metal placed on a magical animator come alive as animated armour, which drops tokens and
 * (most of) the armour when killed. Armour left alive for five minutes, or that outlives its
 * owner, is kept by Shanomi until claimed. Behaviour is the Wiki's. The summoning follows live,
 * from rsprox recording 3276 (rev 234), whose recorder animated mithril armour four times (ticks
 * 1765, 1804, 1895 and 1938); the armour fought each time until it died, never retreating. The
 * step back's distance and the animator's own animation were checked against 247 summons in rev
 * 242/243 recordings in the review of RSPSApp/tsps#8120.
 */
const Guild = require("./Common.WarriorsGuild");

const { gone } = require("../../world/ScopedTalks");
const { OVERLAY_ATMOSPHERE_UID } = require("../../world/AtmosphereOverlay");

// Normal world 513, e9407be0 t1893-1897 and t1932. Busy ends with the box, the metal lasts until the drop.
const BUSY = 12393;
const ARMOUR_TYPE = 2251;
const boxes = new WeakSet();
let chatTarget;

const PLACE_ANIMATION = 827; // human_pickupfloor
const STEP_BACK_ANIMATION = 820; // human_walk_b
const RISE_ANIMATION = 4166; // warguild_animate
const ANIMATOR_ANIMATION = 4161; // warguild_arm_anim, played by the animator loc
const PLACE_SOUND = 2234; // equip_body, 10 client cycles in
const HUM_SOUND = 1909; // warguild_animate
const ALIVE_SOUND = 1904; // warguild_animate_alive
const PLACED_TEXT = "You place your armour on the platform where it disappears...";
const HUM_TEXT = "The animator hums; something appears to be working...";
/**
 * Ticks from the click. 1: the box's second line, a hum, and the player steps back. 2: another
 * sound, and the animator animates. 3: the armour rises on the animator. 4: it steps off ("I'm
 * ALIVE!") and the box closes.
 * 5: it attacks. Live holds the player until then: in summon 4 food clicked from tick 2 was eaten
 * on tick 5.
 */
const HUM_TICK = 1;
const ALIVE_SOUND_TICK = 2;
const SPAWN_TICK = 3;
const ALIVE_TICK = 4;
const ATTACK_TICK = 5;
/**
 * The player slides back 1, 2 or 3 tiles at random over two ticks, still facing the animator
 * (south), walking backwards; the slide ends on the landing tile. The review's 247 summons landed
 * 1, 2 and 3 tiles back 82, 84 and 81 times; 3276's four landed 2, 2, 1 and 1 tiles back.
 */
const STEP_BACK_MIN_TILES = 1;
const STEP_BACK_MAX_TILES = 3;
const STEP_BACK_CYCLES = 60;
const FACING_SOUTH = 2;
/** "It will despawn if not defeated within five minutes." */
const LIFETIME_TICKS = 500;
const LOST_ARMOUR_ATTRIBUTE = "warriors-guild:lost-armour";
const SHANOMI_LOST_VARIANT = "standard-dialogue-if-the-animated-armour-despawns-after-5-minutes-of-not-being-killed";
const SHANOMI_WRONG_ITEM_VARIANT = "using-any-item-that-isn-t-a-standard-metal-full-helm-platebody-or-platelegs-on-the-animator";

let api;
/** [helm, platebody, platelegs, animated armour npc], bronze to rune. */
let SETS = [];
/** player -> { npc, set, expiry } while their armour is being animated or is alive. */
const animated = new Map();

function buildSets() {
  const Items = Guild.core.ItemIdentifiers;
  const Npcs = Guild.core.NpcIdentifiers;
  return ["BRONZE", "IRON", "STEEL", "BLACK", "MITHRIL", "ADAMANT", "RUNE"].map((metal) => [
    Items[`${metal}_FULL_HELM`], Items[`${metal}_PLATEBODY`], Items[`${metal}_PLATELEGS`], Npcs[`ANIMATED_${metal}_ARMOUR`],
  ]);
}

/** Not captured: the shared powered-staff wording for a preset copy. */
const PRESET_TEXT = "Preset items cannot be used for this.";

/** A preset copy (untradeable, unbankable) is never animated: Shanomi and the armour's drop hand back plain armour. */
function restricted(item) {
  return item.isPresetItem?.() === true || item.isUntradeable?.() === true || item.isUnbankable?.() === true;
}

/** The slots of one plain copy of each piece, or null. */
function plainSet(player, set) {
  const inventory = player.getInventory();
  const items = inventory.getItems();
  const slots = set.slice(0, 3).map((itemId) => items.findIndex((item, slot) =>
    item?.getId() === itemId && inventory.isSlotOccupied(slot) && !restricted(item)));
  return slots.every((slot) => slot >= 0) ? slots : null;
}

function hasSet(player, set) {
  return plainSet(player, set) !== null;
}

/** Every piece is held, but some only as preset copies. */
function onlyPresetSet(player, set) {
  return !hasSet(player, set) && set.slice(0, 3).every((itemId) => player.getInventory().contains(itemId));
}

/**
 * Use-on-object keeps the clicked item across the walk, but checks only its id on arrival.
 * A moved piece or another copy in that slot is not the one offered. Never substitute a
 * plain piece for an offered preset, or consume an earlier duplicate of the same metal.
 */
function offeredSet(player, set, offer) {
  const slots = plainSet(player, set);
  if (!offer) return slots;

  const { item, itemId, itemSlot } = offer;
  const inventory = player.getInventory();
  if (!Number.isInteger(itemSlot) || itemSlot < 0 || itemSlot >= inventory.capacity()) return null;
  const current = inventory.getItems()[itemSlot];
  if (!current || current !== item || current.getId() !== itemId || !inventory.isSlotOccupied(itemSlot)) return null;
  if (restricted(current)) {
    player.sendMessage(PRESET_TEXT);
    return null;
  }

  const piece = set.slice(0, 3).indexOf(itemId);
  if (!slots || piece < 0) return null;
  slots[piece] = itemSlot;
  return slots;
}

function animate(player, set, animator, animatorObject, offer) {
  if (animated.has(player)) {
    player.sendMessage("You've already summoned an animated armour.");
    return;
  }
  const sender = player.getPacketSender();
  if (unavailable(player) || sender.hasInputPrompt()
      || sender.getVarbit(BUSY) || player.getMovementQueue().isMovementBlocked()) return;
  const inventory = player.getInventory();
  const slots = offeredSet(player, set, offer);
  if (!slots) return;
  for (const slot of slots) inventory.deleteAtSlot(slot, 1);
  const state = { npc: null, set, summoning: true };
  animated.set(player, state);
  player.getMovementQueue().reset();
  player.delayFor(ATTACK_TICK);
  player.getCombat().setAnimationStall(ATTACK_TICK);
  player.performAnimation(new Guild.core.Animation(PLACE_ANIMATION));
  sender.sendVarbit(BUSY, 1);
  state.busyWrite = sender.getBusyWrites();
  sender.sendSound(PLACE_SOUND, 255, 10);
  player.getDialogueManager().reset();
  messageBox(player, state, PLACED_TEXT + "<br> ");
  checkpoint(player, state);
  let tick = 0;
  Guild.every(player, () => {
    if (animated.get(player) !== state || !state.summoning) return true;
    // Once dying, the death task decides the drop. Do not move or make a dying actor attack.
    if (state.npc?.isDyingFunction()) {
      state.summoning = false;
      releaseBox(player, state);
      return true;
    }
    if (!current(player, state)) {
      abandon(player, player.isLeavingWorld?.());
      return true;
    }
    summon(player, state, ++tick, animator, animatorObject);
    return !state.summoning;
  });
}

/** Only placement and the animator's own backwards step may establish a new starting point. */
function checkpoint(player, state) {
  const sender = player.getPacketSender();
  state.tile = player.getLocation().clone();
  state.serial = player.getTeleportSerial();
  state.starts = player.getTeleportStarts();
  state.force = player.getForceMovementGeneration();
  state.block = player.getMovementQueue().getBlockMovementGeneration();
  state.animation = player.getAnimationGeneration();
  state.interfaces = player.getInterfaceOpens();
  state.opens = sender.getInterruptibleInterfaceOpens();
  state.overlay = sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID);
  state.hint ??= sender.getHintArrowGeneration();
}

function unavailable(player, ownedMove) {
  if (gone(player, { ownedMove }) || player.isLeavingWorld?.()) return true;
  const channel = player.getSession()?.getChannel();
  const open = typeof channel?.isOpen === "function" ? channel.isOpen() : channel?.isOpen;
  return open === false || channel?.connected === false
    || Guild.core.Server.isShuttingDown();
}

function current(player, state) {
  const sender = player.getPacketSender();
  if (state.slide && player.getForceMovement() !== state.slide) return false;
  return !unavailable(player, state.slide)
    && state.tile.equals(player.getLocation()) && state.serial === player.getTeleportSerial()
    && state.starts === player.getTeleportStarts() && state.force === player.getForceMovementGeneration()
    && state.block === player.getMovementQueue().getBlockMovementGeneration()
    && state.animation === player.getAnimationGeneration()
    && state.interfaces === player.getInterfaceOpens() && state.opens === sender.getInterruptibleInterfaceOpens()
    && state.busyWrite === sender.getBusyWrites() && !sender.hasInputPrompt()
    && state.overlay === sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID)
    && state.mount === sender.getSubInterfaceAt(chatTarget)
    && (!state.mount || sender.getChatboxOwner() === state)
    && (!state.npc || (state.npc.getOwner() === player
      && (state.npc.isRegistered() || Guild.core.World.getAddNPCQueue().includes(state.npc))));
}

function summon(player, state, tick, animator, animatorObject) {
  const sender = player.getPacketSender();
  const { x, y, z } = animator;
  if (tick === HUM_TICK) {
    messageBox(player, state, PLACED_TEXT + "<br>" + HUM_TEXT);
    sender.sendSound(HUM_SOUND, 255, 0);
    state.slide = stepBack(player);
    checkpoint(player, state);
  } else if (tick === ALIVE_SOUND_TICK) {
    sender.sendSound(ALIVE_SOUND, 255, 0);
    animatorObject?.performAnimation(new Guild.core.Animation(ANIMATOR_ANIMATION));
  } else if (tick === SPAWN_TICK) {
    endSlide(player, state);
    const npc = Guild.spawnFor(player, state.set[3], Guild.tile(x, y, z));
    state.npc = npc;
    // The old player-process counter counted the rise tick itself as the first of the 500.
    state.expiry = Guild.later(player, LIFETIME_TICKS - 1, () => {
      if (animated.get(player) === state && !npc.isDyingFunction()) abandon(player);
    });
    npc.performAnimation(new Guild.core.Animation(RISE_ANIMATION));
    // The cache's three bits hold the bronze-to-rune ordinal, with zero for no armour.
    state.metal = SETS.indexOf(state.set) + 1;
    sender.sendVarbit(ARMOUR_TYPE, state.metal);
    if (state.hint === sender.getHintArrowGeneration()) {
      sender.sendEntityHint(npc);
      state.arrow = sender.getHintArrowGeneration();
    }
  } else if (tick === ALIVE_TICK) {
    state.npc.moveTo(Guild.tile(x, y + 1, z));
    state.npc.forceChat("I'm ALIVE!");
    releaseBox(player, state);
  } else if (tick === ATTACK_TICK) {
    state.summoning = false;
    if (state.npc.isRegistered()) state.npc.getCombat().attack(player);
  }
}

function messageBox(player, state, text) {
  const sender = player.getPacketSender();
  sender.withChatboxOwner(state, () => Guild.core.StatementDialogue.send(player, text, false));
  state.mount = sender.getSubInterfaceAt(chatTarget);
  boxes.add(state.mount);
}

function endSlide(player, state) {
  if (state.slide && player.getForceMovement() === state.slide) player.setForceMovement(null);
  state.slide = null;
}

function releaseBox(player, state) {
  const sender = player.getPacketSender();
  if (state.mount) sender.closeChatboxFor(state, state.mount);
  state.mount = undefined;
  if (state.busyWrite === sender.getBusyWrites() && !sender.isBusyModal() && sender.getVarbit(BUSY)) {
    sender.sendVarbit(BUSY, 0);
    state.busyWrite = sender.getBusyWrites();
  }
}

function retire(player, state) {
  animated.delete(player);
  state.expiry?.stop();
  const sender = player.getPacketSender();
  if (state.summoning) {
    endSlide(player, state);
    releaseBox(player, state);
  }
  if (state.metal && sender.getVarbit(ARMOUR_TYPE) === state.metal) sender.sendVarbit(ARMOUR_TYPE, 0);
  if (state.arrow === sender.getHintArrowGeneration()) sender.sendEntityHintRemoval(false);
}

// A held box has no reply. A click queued against it must not advance a replacement statement.
function animatorInput(input) {
  const { player, packet, clickedMount } = input;
  if (packet.type === "dialogue_continue" || packet.type === "widget_action") {
    const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
    if (boxes.has(clickedMount) && group === clickedMount.groupId) input.handled = true;
  }
  if (animated.get(player)?.summoning && (packet.type === "dialogue_amount" || packet.type === "dialogue_input")) {
    if (player.getPacketSender().hasInputPrompt()) interrupt(input);
  }
}

function interrupt({ player }) {
  if (animated.get(player)?.summoning) abandon(player);
}

function shutdown() {
  for (const player of animated.keys()) interrupt({ player });
}

/** Back 1-3 tiles, walking backwards while facing the animator: on the end tile at once, drawn sliding there. */
function stepBack(player) {
  const { ForceMovement, Location } = Guild.core;
  const from = player.getLocation().clone();
  const tiles = Guild.random(STEP_BACK_MIN_TILES, STEP_BACK_MAX_TILES);
  player.moveTo(Guild.tile(from.getX(), from.getY() + tiles, from.getZ()));
  const slide = new ForceMovement(from, new Location(0, tiles), 0, STEP_BACK_CYCLES, FACING_SOUTH, STEP_BACK_ANIMATION);
  player.setForceMovement(slide);
  return slide;
}

function useAnimator({ player, location, object }) {
  const set = SETS.find((candidate) => hasSet(player, candidate));
  if (!set && SETS.some((candidate) => onlyPresetSet(player, candidate))) {
    player.sendMessage(PRESET_TEXT);
    return;
  }
  if (!set) {
    Guild.talk(player, [{ statement: "You need a suitable platebody, legs and full helm of the same type to activate the armour animator." }]);
    return;
  }
  animate(player, set, location, object);
}

function useItemOnAnimator(event) {
  if (event.objectId !== Guild.core.ObjectIdentifiers.MAGICAL_ANIMATOR) return;
  event.handled = true;
  const set = SETS.find((candidate) => candidate.slice(0, 3).includes(event.itemId));
  if (!set) {
    Guild.playTranscript(api, event.player, Guild.NPCS.SHANOMI, SHANOMI_WRONG_ITEM_VARIANT);
    return;
  }
  if (onlyPresetSet(event.player, set)) {
    event.player.sendMessage(PRESET_TEXT);
    return;
  }
  if (!hasSet(event.player, set)) {
    Guild.talk(event.player, [{ statement: "You need a suitable platebody, legs and full helm of the same type to activate the armour animator." }]);
    return;
  }
  animate(event.player, set, event.location, event.object, event);
}

// --- Shanomi keeps armour that was never killed.

function lostSets(player) {
  const sets = player.getAttribute(LOST_ARMOUR_ATTRIBUTE);
  return Array.isArray(sets) ? sets : [];
}

/**
 * The armour goes back to Shanomi: it outlived its five minutes, or its owner died or left. Armour already dying drops
 * its set instead, but only once its death finds a logged-in killer (NPCDeathTask, a tick on): Shanomi keeps nothing
 * only when that drop is certain, or the set was both dropped and kept. `leaving` is the owner logging out: in the
 * death's own cycle the task hasn't looked yet and won't find them, but from the next tick on it has already taken them
 * as its killer, and drops the set whether they stay or not.
 */
function abandon(player, leaving = false) {
  const state = animated.get(player);
  if (!state) return;
  retire(player, state);
  const killer = state.npc?.isDyingFunction?.() === true ? state.killer : null;
  const ownerLeftFirst = leaving && killer === player && state.deathCycle === Guild.core.World.getProcessCycle();
  // The owner's own logout hook runs after they are unregistered (MobileList.remove), so their registration says
  // nothing here: only whether the task has already taken them (ownerLeftFirst) does.
  const killerCounts = (leaving && killer === player) || killer?.isRegistered?.() === true;
  const dropCertain = killer != null && killerCounts && !ownerLeftFirst;
  if (state.npc?.getOwner() === player) Guild.despawn(state.npc);
  if (!dropCertain) player.setAttribute(LOST_ARMOUR_ATTRIBUTE, [...lostSets(player), state.set.slice(0, 3)]);
}

function abandonArmour({ player }) {
  abandon(player);
}

function logoutArmour({ player }) {
  abandon(player, true);
}

/** "persistence:snapshot": a save made while the armour is up leaves the set with Shanomi, as a logout then would. */
function savedArmour({ player, save }) {
  const state = animated.get(player);
  if (state) save.attributes = { ...save.attributes, [LOST_ARMOUR_ATTRIBUTE]: [...lostSets(player), state.set.slice(0, 3)] };
}

/**
 * The armour's killer, as its death will find it. With none (no player's damage counted), its death drops nothing and
 * the set goes to Shanomi now, so the owner isn't held as "already summoned" for the rest of its five minutes.
 */
function armourDying({ npc }) {
  const owner = npc?.getOwner?.();
  const state = owner ? animated.get(owner) : null;
  if (!state || state.npc !== npc) return;
  state.killer = npc.getCombat?.()?.getKiller?.(false) ?? null;
  state.deathCycle = Guild.core.World.getProcessCycle();
  if (state.killer == null) abandon(owner);
}

function armourKilled({ npc }) {
  const owner = npc.getOwner?.();
  const state = owner ? animated.get(owner) : null;
  if (!state || state.npc !== npc) return;
  retire(owner, state);
}

/** Only tokens from the owner's own animated armour receive the achievement bonus. */
function bonusArmourTokens({ player, npc, npcId, drops }) {
  if (!player || npc?.getOwner?.() !== player || !SETS.some((set) => set[3] === npcId) || !Array.isArray(drops)) return;
  const multiplier = Guild.tokenMultiplier(player);
  if (multiplier === 1) return;
  for (const drop of drops) {
    if (drop.itemId === Guild.ITEMS.TOKEN) drop.amount *= multiplier;
  }
}

function shanomiVariant({ player, npcId }) {
  return npcId === Guild.NPCS.SHANOMI && lostSets(player).length > 0 ? SHANOMI_LOST_VARIANT : null;
}

function shanomiCondition({ player, npcId, text }) {
  if (npcId !== Guild.NPCS.SHANOMI) return null;
  if (text === "If the player does not have inventory space:") return player.getInventory().getFreeSlots() < 3;
  if (text === "If the player has inventory space:") return player.getInventory().getFreeSlots() >= 3;
  return null;
}

function returnLostArmour(event) {
  if (event.npcId !== Guild.NPCS.SHANOMI || event.text !== "the set of lost armour") return;
  const [set, ...rest] = lostSets(event.player);
  if (set && event.player.getInventory().getFreeSlots() >= set.length) {
    for (const itemId of set) event.player.getInventory().adds(itemId, 1);
    event.player.setAttribute(LOST_ARMOUR_ATTRIBUTE, rest);
  }
  event.handled = true;
}

module.exports = function attachAnimator(pluginApi) {
  api = pluginApi;
  SETS = buildSets();
  chatTarget = Guild.core.CacheDefinitions.getComponentId("chatbox:chatmodal");
  api.onCustomEvent("player:input", animatorInput);
  api.onCustomEvent("gameframe:ready", interrupt);
  api.onServerShutdown(shutdown);
  api.persistAttribute(LOST_ARMOUR_ATTRIBUTE);
  api.onObjectInteraction("Magical Animator", { Animate: useAnimator });
  api.onItemOnObject(useItemOnAnimator);
  api.onNpcDeath(armourKilled);
  api.onCustomEvent("npc-drops:roll", bonusArmourTokens);
  api.onPlayerDeath(abandonArmour);
  api.onPlayerLogout(logoutArmour);
  api.onCustomEvent("persistence:snapshot", savedArmour);
  api.onNpcBeforeDeath(armourDying);
  api.onNpcDialogueVariant(shanomiVariant);
  api.onNpcDialogueCondition(shanomiCondition);
  api.onCustomEvent("npc-dialogue:action", returnLostArmour);
};

/** Animated armour, like the guild's cyclopes, can only be hurt in melee. */
module.exports.ANIMATED_ARMOUR_IDS = () => SETS.map((set) => set[3]);
Object.assign(module.exports, { ATTACK_TICK });
module.exports._test = { useAnimator, animated, shutdown, logoutArmour };
