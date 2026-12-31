"use strict";

/**
 * Forthos Dungeon's temple key (OSRS Wiki: Temple key, Olbertus, Temple coin, Stone Relief, Sacred
 * Bone Burner). Leagues VI's "Obtain the Temple Key".
 *
 * The chain: Olbertus trades the temple coin for five unnoted dragonstones (his transcript, played by
 * NpcDialogues; this unit answers its dragonstone conditions and takes the stones on its message
 * line, and gives the coin again, as his reclaim transcript says); the coin used on the closed
 * Stone Relief opens it for good and is consumed; Travel on it crosses to the burner's chamber and
 * back; bones used on the Sacred Bone Burner raise the faith level (baby and regular dragon bones 1,
 * lava 2, superior 3), the burner gives 3x the Prayer experience from 100 points, and the 200th point
 * puts a temple key on the ground for that player. Demonic ashes use that same faith record: they do
 * not raise it, and from 100 points they pay 3x their scatter experience.
 *
 * Ours, for want of a recording: the Shaeded Beast fight (Olbertus' other branch, which curses the
 * Altar of the Sun and starts the faith at 1) is not here, so the faith starts at 100 as the dragonstone
 * trade's does; the lever and the gate south of the burner are not; the offering uses the bone altars'
 * loop (one bone every few ticks, the Wiki gives no pace); the Check-Faith wording is the Wiki's table.
 */

const { actionInterval, pauseForLevelUp } = require("../skills/SkillActions");
const ALTAR_OFFERING = require("../skills/data/bone-altars.json");

const KEY_ATTRIBUTE = "forthos:temple-key-received";
const TRADED_ATTRIBUTE = "forthos:olbertus-traded";
const RELIEF_ATTRIBUTE = "forthos:relief-open";
const FAITH_ATTRIBUTE = "forthos:faith";

/** Faith points the dragonstone trade starts at, and the points the key is offered at (Wiki). */
const TRADED_FAITH = 100;
const KEY_FAITH = 200;
const XP_FAITH = 100;
const DRAGONSTONES = 5;
const XP_SCALE = 3;

const GIVE_LINE = "You give Olbertus a dragonstone and receive a very worn coin in return.";
const COIN_LINE = "For some reason the coin returned to me. Here, take it before it corrupts me again!";
/** Wiki: each kind of draconic bone's faith points. */
const BONE_POINTS = { "Babydragon bones": 1, "Dragon bones": 1, "Lava dragon bones": 2, "Superior dragon bones": 3 };
const SITE = "hosdun_bone_burner";
/** Faith messages by the lowest points they show from (Wiki: Sacred bone burner, Faith level). */
const FAITH_MESSAGES = [
  [200, "The shrine is hot to the touch as it swells with Ralos' power."],
  [150, "The shrine is warm to the touch, Ralos' power is growing."],
  [100, "The shrine is smooth to the touch. You faintly sense Ralos' power."],
  [50, "The shrine is cold to the touch, you do not sense any divine presence."],
  [0, "The shrine is icy to the touch, you do not sense any divine presence."],
];
const BURNER_TILE = { x: 1810, y: 9951, z: 0 };
const CHAMBER_LANDING = [1810, 9954, 0];
const OUTSIDE_LANDING = [1810, 9960, 0];
const RELIEF_TILE = [1809, 9959, 0];
const PASSAGE_TILE = [1810, 9955, 0];
const RECLAIM_KEY_LINE = "The great Ralos foresaw this and presented me with the same key for safe-keeping should you lose it.";

let api;
let core;
let ids;

function resolved() {
  const { CacheDefinitions } = core;
  ids ||= {
    aimeri: [core.NpcIdentifiers.BROTHER_AIMERI, core.NpcIdentifiers.BROTHER_AIMERI_2],
    coin: CacheDefinitions.getObjId("hosdun_temple_coin"),
    key: CacheDefinitions.getObjId("hosdun_temple_key"),
    burner: CacheDefinitions.getLocId("hosdun_bone_burner"),
    olbertus: [CacheDefinitions.getNpcId("hosdun_olbertus_corrupted"), CacheDefinitions.getNpcId("hosdun_olbertus_restored"), CacheDefinitions.getNpcId("hosdun_olbertus_cutscene")],
  };
  return ids;
}

function faithOf(player) {
  return player.getAttribute(FAITH_ATTRIBUTE) ?? 0;
}

function faithMessage(points) {
  return FAITH_MESSAGES.find(([from]) => points >= from)[1];
}

function dragonstones(player) {
  return player.getInventory().getAmount(core.ItemIdentifiers.DRAGONSTONE);
}

/** Carried or banked (Bank.owns: a bank placeholder, the id at amount 0, holds nothing). */
function holds(player, itemId) {
  return core.Bank.owns(player, itemId);
}

/** Olbertus' transcript for the player's state: possessed until the trade, then freed (the coin again if it is lost). */
function selectVariant({ player, npcId }) {
  if (!resolved().olbertus.includes(npcId) || player.getAttribute(TRADED_ATTRIBUTE) !== 1) return null;
  return player.getAttribute(RELIEF_ATTRIBUTE) !== 1 && !holds(player, resolved().coin)
    ? "reclaiming-the-coin-if-the-player-traded-for-the-coin"
    : "after-being-freed-from-possession-if-the-player-traded-for-the-coin";
}

function answerCondition({ player, npcId, text }) {
  const key = String(text).replace(/:\s*$/, "");
  if (!resolved().olbertus.includes(npcId)) return null;
  if (key === "If the player has five dragonstones") return dragonstones(player) >= DRAGONSTONES;
  if (key === "If the player has less than five dragonstones") return dragonstones(player) < DRAGONSTONES;
  return null;
}

/** The trade's message line takes the stones and gives the coin; the reclaim line gives it again. */
function tradeLine(message) {
  if (!resolved().olbertus.includes(message.npcId)) return;
  const { player } = message;
  if (message.kind === "message" && message.text === GIVE_LINE) {
    if (dragonstones(player) < DRAGONSTONES) return;
    player.getInventory().delete(core.ItemIdentifiers.DRAGONSTONE, DRAGONSTONES);
    player.getInventory().adds(resolved().coin, 1);
    player.setAttribute(TRADED_ATTRIBUTE, 1);
    player.setAttribute(FAITH_ATTRIBUTE, Math.max(faithOf(player), TRADED_FAITH));
    player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("hosdun_olbertus_status"), 1);
  }
}

function reclaimLine(request) {
  if (!resolved().olbertus.includes(request.npcId) || request.text !== COIN_LINE) return;
  const { player } = request;
  request.after = () => {
    if (!holds(player, resolved().coin)) player.getInventory().adds(resolved().coin, 1);
  };
}

/** The coin on the closed relief opens it for good (the coin is spent). */
function useCoin(event) {
  const { player } = event;
  event.handled = true;
  if (player.getAttribute(RELIEF_ATTRIBUTE) === 1) return;
  player.getInventory().delete(resolved().coin, 1);
  player.setAttribute(RELIEF_ATTRIBUTE, 1);
  syncVarbits({ player });
}

/** Travel on an open relief, from either side, crosses the wall. */
function travel({ player, object }) {
  if (player.getAttribute(RELIEF_ATTRIBUTE) !== 1) return true;
  if (!object.getLocation().equals(new core.Location(...RELIEF_TILE))) return false;
  player.moveTo(new core.Location(...CHAMBER_LANDING));
  return true;
}

function leaveChamber({ player, object }) {
  if (!object.getLocation().equals(new core.Location(...PASSAGE_TILE))) return false;
  if (player.getAttribute(RELIEF_ATTRIBUTE) !== 1) return true;
  player.moveTo(new core.Location(...OUTSIDE_LANDING));
  return true;
}

function lostKey(request) {
  request.lost = request.player.getAttribute(KEY_ATTRIBUTE) === 1 && !holds(request.player, resolved().key);
}

function reclaimKeyLine(request) {
  if (!resolved().aimeri.includes(request.npcId) || request.text !== RECLAIM_KEY_LINE) return;
  const { player } = request;
  request.after = () => {
    if (player.getAttribute(KEY_ATTRIBUTE) !== 1 || holds(player, resolved().key)) return;
    if (player.getInventory().getFreeSlots() < 1) return player.getInventory().full();
    player.getInventory().adds(resolved().key, 1);
  };
}

function checkFaith({ player }) {
  player.sendMessage(faithMessage(faithOf(player)));
  return true;
}

const ashTasks = new WeakMap();
let offeringIds = null;

function offeringAnim() {
  if (offeringIds) return offeringIds;
  const { CacheDefinitions } = core;
  offeringIds = {
    seq: CacheDefinitions.getSeqId(ALTAR_OFFERING.seq),
    spotanim: CacheDefinitions.getSpotanimId(ALTAR_OFFERING.spotanim),
  };
  return offeringIds;
}

function ashFor(itemId) {
  const request = { itemId, ash: null };
  api.emitCustomEvent("prayer:ash", request);
  return request.ash;
}

function graphicTile(player, object) {
  const location = object.getLocation();
  const definition = object.getDefinition?.();
  const turned = (object.getFace?.() ?? 0) % 2 === 1;
  const sizeX = (turned ? definition?.sizeY : definition?.sizeX) ?? 1;
  const sizeY = (turned ? definition?.sizeX : definition?.sizeY) ?? 1;
  const at = player.getLocation();
  const clamp = (value, low, size) => Math.max(low, Math.min(low + size - 1, value));
  return new core.Location(clamp(at.getX(), location.getX(), sizeX), clamp(at.getY(), location.getY(), sizeY), location.getZ());
}

function stopAshes({ player }) {
  if (!player) return;
  ashTasks.get(player)?.stop();
  ashTasks.delete(player);
}

function pauseAshes(event) {
  pauseForLevelUp(event, ashTasks, (player) => stopAshes({ player }));
}

/** One ash: consumed, no faith, 3x scatter experience only from 100 points. The zealot robes do not save it. */
function offerAsh(player, object, origin, itemId, ash) {
  if (!player.getLocation().equals(origin)) return false;
  const inventory = player.getInventory();
  const slot = inventory.getSlotForItemId(itemId);
  if (slot < 0) return false;
  inventory.deleteAtSlot(slot, 1);
  const experience = faithOf(player) >= XP_FAITH ? ash.xp * XP_SCALE : 0;
  if (experience > 0) player.getSkillManager().addExperiences(core.Skill.PRAYER, experience);
  const tile = graphicTile(player, object);
  const { seq, spotanim } = offeringAnim();
  player.setPositionToFace(tile);
  player.performAnimation(new core.Animation(seq));
  player.getPacketSender().sendSound(ALTAR_OFFERING.sound, 1, 0).sendGlobalGraphic(new core.Graphic(spotanim), tile);
  return true;
}

function startAsh(player, object, itemId, ash) {
  const origin = player.getLocation().clone();
  let tick = 0;
  const interval = actionInterval(api, player, core.Skill.PRAYER, "offer", ALTAR_OFFERING.intervalTicks);
  const task = new (class extends core.Task {
    constructor() { super(1, player.getIndex(), false); }
    execute() {
      if (!player.isRegistered() || player.getHitpoints() <= 0) return this.stop();
      if (this.levelUpPaused) return;
      if (++tick % interval !== 0) return;
      if (!offerAsh(player, object, origin, itemId, ash)) this.stop();
    }
  })();
  ashTasks.set(player, task);
  core.TaskManager.submit(task);
  if (!offerAsh(player, object, origin, itemId, ash)) stopAshes({ player });
}

/** A bone used on the burner is offered by the bone altars' loop, with the burner's blessing. Ashes use the same loop here. */
function useBone(event) {
  const { player, object, itemId } = event;
  // No delayWalkedOffering: no recording pins the burner's walked-up first tick, so it offers
  // on the execution tick as before (the pending action only binds the noted click).
  if (object.getId() !== resolved().burner) return;
  const ash = ashFor(itemId);
  if (ash) {
    event.handled = true;
    api.emitCustomEvent("player:interaction-cleared", { player });
    startAsh(player, object, itemId, ash);
    return;
  }
  stopAshes({ player });
  // The offering is bound to this stance; teleports do not clear the usual click loop.
  const origin = player.getLocation().clone();
  const altar = {
    zealot: false,
    blessing: (bone, offeredId) => {
      if (!player.getLocation().equals(origin)) return null;
      const points = faithOf(player);
      const gain = BONE_POINTS[core.ItemDefinition.forId(offeredId)?.getName?.()] ?? 0;
      return { experience: points >= XP_FAITH ? bone.xp * XP_SCALE : 0, message: gain > 0 ? faithMessage(points + gain) : null, site: SITE };
    },
  };
  const request = { player, object, itemId, altar, action: event.action, handled: false };
  api.emitCustomEvent("bone-altars:offer", request);
  if (request.handled) event.handled = true;
}

/** One bone offered: its points, and the key at the 200th. */
function offered({ player, itemId, site }) {
  if (site !== SITE) return;
  const points = BONE_POINTS[core.ItemDefinition.forId(itemId)?.getName?.()] ?? 0;
  if (points <= 0) return;
  const before = faithOf(player);
  const after = before + points;
  player.setAttribute(FAITH_ATTRIBUTE, after);
  if (before >= KEY_FAITH || after < KEY_FAITH || player.getAttribute(KEY_ATTRIBUTE) === 1) return;
  const at = new core.Location(BURNER_TILE.x, BURNER_TILE.y, BURNER_TILE.z);
  core.ItemOnGroundManager.registerLocation(player, new core.Item(resolved().key, 1), at);
}

/** Taking the key off the ground: the first one is the one Aimeri's transcript asks about. */
function takeKey(event) {
  const { player, itemId, amount } = event;
  if (itemId !== resolved().key || amount < 1) return;
  if (player.getAttribute(KEY_ATTRIBUTE) !== 1) {
    player.setAttribute(KEY_ATTRIBUTE, 1);
    api.emitCustomEvent("forthos:temple-key-taken", { player });
  }
}

function syncVarbits({ player }) {
  const { CacheDefinitions } = core;
  const sender = player.getPacketSender();
  sender.sendVarbit(CacheDefinitions.getVarbitId("hosdun_olbertus_status"), player.getAttribute(TRADED_ATTRIBUTE) === 1 ? 1 : 0);
  sender.sendVarbit(CacheDefinitions.getVarbitId("hosdun_relief_status"), player.getAttribute(RELIEF_ATTRIBUTE) === 1 ? 1 : 0);
}

module.exports = {
  name: "ForthosTempleKey",
  description: "Forthos Dungeon's temple key: Olbertus' coin for dragonstones, the Stone Relief, the Sacred Bone Burner's faith, ashes and the key.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(KEY_ATTRIBUTE, 0);
    api.persistAttribute(TRADED_ATTRIBUTE, 0);
    api.persistAttribute(RELIEF_ATTRIBUTE, 0);
    api.persistAttribute(FAITH_ATTRIBUTE, 0);
    api.onPlayerLogin(syncVarbits);
    api.onNpcDialogueVariant(selectVariant);
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:action", tradeLine);
    api.onCustomEvent("npc-dialogue:line", reclaimLine);
    api.onCustomEvent("npc-dialogue:line", reclaimKeyLine);
    api.onCustomEvent("forthos:lost-temple-key", lostKey);
    api.onItemOnObject("Temple coin", "Stone Relief", useCoin);
    api.onItemOnObject(useBone, { noted: false });
    api.onObjectInteraction("Stone Relief", { Travel: travel });
    api.onObjectInteraction("Passage", { Travel: leaveChamber });
    api.onObjectInteraction("Sacred Bone Burner", { "Check-Faith": checkFaith });
    api.onCustomEvent("bone-altars:offered", offered);
    api.onCustomEvent("player:interaction-cleared", stopAshes);
    api.onCustomEvent("level-up:popup-opened", pauseAshes);
    api.onCustomEvent("ground-items:taken", takeKey);
  },
};
