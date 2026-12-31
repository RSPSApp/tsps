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
/** player -> { npc, set, ticks } while their armour is being animated or is alive. */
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
  const items = player.getInventory().getItems();
  const slots = set.slice(0, 3).map((itemId) => items.findIndex((item) => item?.getId() === itemId && !restricted(item)));
  return slots.every((slot) => slot >= 0) ? slots : null;
}

function hasSet(player, set) {
  return plainSet(player, set) !== null;
}

/** Every piece is held, but some only as preset copies. */
function onlyPresetSet(player, set) {
  return !hasSet(player, set) && set.slice(0, 3).every((itemId) => player.getInventory().contains(itemId));
}

function animate(player, set, animator, animatorObject) {
  if (animated.has(player)) {
    player.sendMessage("You've already summoned an animated armour.");
    return;
  }
  const inventory = player.getInventory();
  const slots = plainSet(player, set);
  if (!slots) return;
  for (const slot of slots) inventory.deleteAtSlot(slot, 1);
  const state = { npc: null, set, ticks: 0 };
  animated.set(player, state);
  const current = () => animated.get(player) === state;
  const sender = player.getPacketSender();
  player.getMovementQueue().reset();
  player.delayFor(ATTACK_TICK);
  player.getCombat().setAnimationStall(ATTACK_TICK);
  player.performAnimation(new Guild.core.Animation(PLACE_ANIMATION));
  sender.sendSound(PLACE_SOUND, 255, 10);
  // Live's first box has an empty second line: its chat line ends in two spaces.
  messageBox(player, `${PLACED_TEXT}<br> `);
  const { x, y, z } = animator;
  Guild.later(player, HUM_TICK, () => {
    if (!current()) return;
    messageBox(player, `${PLACED_TEXT}<br>${HUM_TEXT}`);
    sender.sendSound(HUM_SOUND, 255, 0);
    stepBack(player);
  });
  Guild.later(player, ALIVE_SOUND_TICK, () => {
    if (!current()) return;
    sender.sendSound(ALIVE_SOUND, 255, 0);
    // Seen by everyone nearby, as live sends it to the zone.
    animatorObject?.performAnimation(new Guild.core.Animation(ANIMATOR_ANIMATION));
  });
  Guild.later(player, SPAWN_TICK, () => {
    if (!current()) return;
    const npc = Guild.spawnFor(player, set[3], Guild.tile(x, y, z));
    state.npc = npc;
    npc.performAnimation(new Guild.core.Animation(RISE_ANIMATION));
    sender.sendEntityHint(npc);
  });
  Guild.later(player, ALIVE_TICK, () => {
    if (!current() || !state.npc) return;
    state.npc.moveTo(Guild.tile(x, y + 1, z));
    state.npc.forceChat("I'm ALIVE!");
    sender.sendInterfaceRemoval();
  });
  Guild.later(player, ATTACK_TICK, () => {
    if (current() && state.npc?.isRegistered()) state.npc.getCombat().attack(player);
  });
}

/** A message box without "Click here to continue", as both of the animator's are. */
function messageBox(player, text) {
  player.getDialogueManager().reset();
  Guild.core.StatementDialogue.send(player, text, false);
}

/** Back 1-3 tiles, walking backwards while facing the animator: on the end tile at once, drawn sliding there. */
function stepBack(player) {
  const { ForceMovement, Location } = Guild.core;
  const from = player.getLocation().clone();
  const tiles = Guild.random(STEP_BACK_MIN_TILES, STEP_BACK_MAX_TILES);
  player.moveTo(Guild.tile(from.getX(), from.getY() + tiles, from.getZ()));
  const slide = new ForceMovement(from, new Location(0, tiles), 0, STEP_BACK_CYCLES, FACING_SOUTH, STEP_BACK_ANIMATION);
  player.setForceMovement(slide);
  Guild.later(player, STEP_BACK_CYCLES / 30, () => {
    if (player.getForceMovement() === slide) player.setForceMovement(null);
  });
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
  animate(event.player, set, event.location, event.object);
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
  animated.delete(player);
  const killer = state.npc?.isDyingFunction?.() === true ? state.killer : null;
  const ownerLeftFirst = leaving && killer === player && state.deathCycle === Guild.core.World.getProcessCycle();
  // The owner's own logout hook runs after they are unregistered (MobileList.remove), so their registration says
  // nothing here: only whether the task has already taken them (ownerLeftFirst) does.
  const killerCounts = (leaving && killer === player) || killer?.isRegistered?.() === true;
  const dropCertain = killer != null && killerCounts && !ownerLeftFirst;
  if (state.npc) Guild.despawn(state.npc);
  player.getPacketSender().sendEntityHintRemoval(false);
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

function tickArmour({ player }) {
  const state = animated.get(player);
  if (state?.npc && ++state.ticks >= LIFETIME_TICKS) abandon(player);
}

function armourKilled({ npc }) {
  const owner = npc.getOwner?.();
  const state = owner ? animated.get(owner) : null;
  if (!state || state.npc !== npc) return;
  animated.delete(owner);
  owner.getPacketSender().sendEntityHintRemoval(false);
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
  api.persistAttribute(LOST_ARMOUR_ATTRIBUTE);
  api.onObjectInteraction("Magical Animator", { Animate: useAnimator });
  api.onItemOnObject(useItemOnAnimator);
  api.onPlayerProcess(tickArmour);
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
module.exports._test = { useAnimator, animated };
