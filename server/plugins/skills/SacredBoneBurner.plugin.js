/**
 * Sacred bone burner in the Crypt of the Moon (Wiki: Sacred Bone Burner, Cursed Altar).
 * Bones and demonic ashes are used on it. Draconic bones raise faith. The first 100 faith
 * points pay no Prayer experience; later offerings pay three times burying or scattering,
 * and Zealot's robes do not save the remains. A curse (Olbertus fought) pays nothing until
 * 200 points, which also leaves a temple key on the burner for the player to take.
 *
 *   "sacred-bone-burner:cursed" { player } -> Olbertus was fought: faith counts as 1 bone
 *     already offered, and the altar stays cursed until 200 points.
 *   "sacred-bone-burner:bribed" { player } -> five dragonstones were given: faith counts as
 *     100 bones already offered, and the altar is not cursed.
 */
const DATA = require("./data/sacred-bone-burner.json");
const { pauseForLevelUp, actionInterval } = require("./SkillActions");

const FAITH_ATTRIBUTE = "sacred-bone-burner:faith";
const CURSED_ATTRIBUTE = "sacred-bone-burner:cursed";
const KEY_SPAWNED_ATTRIBUTE = "sacred-bone-burner:key-spawned";
const BURNER_NAME = "Sacred Bone Burner";

let api = null;
let core = null;
let ids = null;
const offerings = new WeakMap();
const lastOffering = new WeakMap();

function resolved() {
  if (ids) return ids;
  const { CacheDefinitions } = core;
  const id = (kind, name, lookup) => {
    const value = lookup(name);
    if (!Number.isInteger(value)) throw new Error(`[SacredBoneBurner] unknown ${kind} gameval ${name}`);
    return value;
  };
  const faith = new Map();
  for (const row of DATA.faith) faith.set(id("obj", row.obj, (name) => CacheDefinitions.getObjId(name)), row.points);
  ids = {
    burner: id("loc", DATA.loc, (name) => CacheDefinitions.getLocId(name)),
    key: id("obj", DATA.key, (name) => CacheDefinitions.getObjId(name)),
    favour: id("varbit", DATA.favourVarbit, (name) => CacheDefinitions.getVarbitId(name)),
    seq: id("seq", DATA.seq, (name) => CacheDefinitions.getSeqId(name)),
    spotanim: id("spotanim", DATA.spotanim, (name) => CacheDefinitions.getSpotanimId(name)),
    faith,
  };
  return ids;
}

function faithOf(player) {
  const points = player.getAttribute(FAITH_ATTRIBUTE);
  return Number.isFinite(points) ? points : 0;
}

function cursed(player) {
  return player.getAttribute(CURSED_ATTRIBUTE) === true;
}

function shrineMessage(points) {
  return DATA.bands.find((band) => points >= band.at)?.text ?? DATA.bands[DATA.bands.length - 1].text;
}

function say(player, text) {
  player.sendMessage(text);
}

function sendFavour(player) {
  const points = Math.max(0, Math.min(DATA.favourCap, faithOf(player)));
  player.getPacketSender().sendVarbit(resolved().favour, points | 0);
}

function boneFor(itemId) {
  const request = { itemId, bone: null };
  api.emitCustomEvent("prayer:bone", request);
  return request.bone;
}

function ashFor(itemId) {
  const request = { itemId, ash: null };
  api.emitCustomEvent("prayer:ash", request);
  return request.ash;
}

function isBurner(event) {
  const id = event.objectId ?? event.object?.getId?.();
  if (id === resolved().burner) return true;
  const definition = event.object?.getDefinition?.();
  return (definition?.getName?.() ?? definition?.name) === BURNER_NAME;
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

/** The temple key appears on the burner once, for this player to take. It is not replaced. */
function spawnKey(player, object) {
  if (player.getAttribute(KEY_SPAWNED_ATTRIBUTE) === true) return;
  const manager = api.getItemOnGroundManager?.();
  const position = object?.getLocation?.();
  if (!manager?.registerLocation || !position) return;
  manager.registerLocation(
    player,
    new core.Item(resolved().key, 1),
    position,
    player.getPrivateArea?.() ?? null,
    { goesGlobal: false, despawnDelay: DATA.keyDespawnTicks },
  );
  player.setAttribute(KEY_SPAWNED_ATTRIBUTE, true);
}

function offerOne(player, object, itemId, row, points) {
  const inventory = player.getInventory();
  const slot = inventory.getSlotForItemId(itemId);
  if (slot < 0) return false;
  if (row.level && player.getSkillManager().getMaxLevel(core.Skill.PRAYER) < row.level) {
    say(player, `You need a Prayer level of ${row.level} to offer these bones.`);
    return false;
  }
  const before = faithOf(player);
  const wasCursed = cursed(player);
  // The first 100 points, and every offering while the altar is cursed, pay nothing.
  const experience = !wasCursed && before >= DATA.xpFrom ? row.xp * DATA.xpScale : 0;
  inventory.deleteAtSlot(slot, 1);
  if (points > 0) {
    const after = before + points;
    player.setAttribute(FAITH_ATTRIBUTE, after);
    sendFavour(player);
    say(player, shrineMessage(after));
    if (wasCursed && after >= DATA.curseLiftsAt) {
      player.setAttribute(CURSED_ATTRIBUTE, false);
      say(player, DATA.curseLifted);
    }
    if (before < DATA.keyAt && after >= DATA.keyAt) spawnKey(player, object);
  }
  if (experience > 0) player.getSkillManager().addExperiences(core.Skill.PRAYER, experience);
  const tile = graphicTile(player, object);
  player.setPositionToFace(tile);
  player.performAnimation(new core.Animation(resolved().seq));
  player.getPacketSender().sendSound(DATA.sound, 1, 0).sendGlobalGraphic(new core.Graphic(resolved().spotanim), tile);
  lastOffering.set(player, core.World.getProcessCycle());
  return true;
}

function keepOffering(player, object, itemId, row, points) {
  let tick = 0;
  const interval = actionInterval(api, player, core.Skill.PRAYER, "sacred-bone-burner", DATA.intervalTicks);
  const task = new (class extends core.Task {
    constructor() { super(1, player.getIndex(), false); }
    execute() {
      if (!player.isRegistered() || player.getHitpoints() <= 0) return this.stop();
      if (this.levelUpPaused) return;
      if (++tick % interval !== 0) return;
      if (!offerOne(player, object, itemId, row, points)) this.stop();
    }
  })();
  offerings.set(player, task);
  core.TaskManager.submit(task);
}

function stopOffering({ player }) {
  offerings.get(player)?.stop();
  offerings.delete(player);
}

function pauseOffering(event) {
  pauseForLevelUp(event, offerings, (player) => stopOffering({ player }));
}

function useOnBurner(event) {
  if (!isBurner(event)) return;
  const { player, object, itemId } = event;
  const bone = boneFor(itemId);
  const ash = bone ? null : ashFor(itemId);
  const row = bone ?? ash;
  if (!row) return;
  event.handled = true;
  const points = bone ? (resolved().faith.get(itemId) ?? 0) : 0;
  stopOffering({ player });
  keepOffering(player, object, itemId, row, points);
  if (lastOffering.get(player) === core.World.getProcessCycle()) return;
  if (!offerOne(player, object, itemId, row, points)) stopOffering({ player });
}

function checkFaith({ player }) {
  say(player, shrineMessage(faithOf(player)));
  return true;
}

function login({ player }) {
  sendFavour(player);
}

/** Olbertus was fought: one bone is already counted, and the altar gives no Prayer experience until 200. */
function curse({ player }) {
  if (!player) return;
  player.setAttribute(CURSED_ATTRIBUTE, true);
  if (faithOf(player) < 1) player.setAttribute(FAITH_ATTRIBUTE, 1);
  sendFavour(player);
}

/** Five dragonstones were given: faith already counts as 100, and the altar is not cursed. */
function bribe({ player }) {
  if (!player) return;
  player.setAttribute(CURSED_ATTRIBUTE, false);
  if (faithOf(player) < DATA.xpFrom) player.setAttribute(FAITH_ATTRIBUTE, DATA.xpFrom);
  sendFavour(player);
}

/**
 * Praying while the altar is cursed empties Prayer and deals 1 damage per point lost, at least 5
 * and at most 30, and the hit can kill (Wiki: Cursed Altar). Once the curse has lifted the same
 * object recharges Prayer, with the lines captured for an ordinary altar.
 */
function prayAtCursedAltar({ player }) {
  const skills = player.getSkillManager();
  if (cursed(player)) {
    const drained = skills.getCurrentLevel(core.Skill.PRAYER);
    skills.setCurrentLevel(core.Skill.PRAYER, 0, true);
    const damage = Math.min(DATA.curseDamageMax, Math.max(DATA.curseDamageMin, drained));
    player.addTickHit(player.decrementHealth(new core.HitDamage(damage, core.HitMask.RED)));
    return true;
  }
  const current = skills.getCurrentLevel(core.Skill.PRAYER);
  const max = skills.getMaxLevel(core.Skill.PRAYER);
  if (current >= max) {
    player.sendMessage("You already have full Prayer points.");
    return true;
  }
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("human_pray")));
  core.Sounds.sendSound(player, core.Sound.PRAYER_RECHARGE);
  skills.setCurrentLevel(core.Skill.PRAYER, max, true);
  player.setPrayerPointDrain?.(0);
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, "You recharge your Prayer points.");
  return true;
}

module.exports = {
  name: "SacredBoneBurner",
  description: "Offering bones and demonic ashes at the Forthos sacred bone burner for faith and 300% Prayer experience.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    pluginApi.persistAttribute(FAITH_ATTRIBUTE, 0);
    pluginApi.persistAttribute(CURSED_ATTRIBUTE, false);
    pluginApi.persistAttribute(KEY_SPAWNED_ATTRIBUTE, false);
    pluginApi.onPlayerLogin(login);
    pluginApi.onItemOnObject(useOnBurner, { noted: false });
    pluginApi.onObjectInteraction(BURNER_NAME, { "Check-Faith": checkFaith });
    pluginApi.onObjectInteraction("Cursed Altar", { "Pray-at": prayAtCursedAltar });
    pluginApi.onCustomEvent("level-up:popup-opened", pauseOffering);
    pluginApi.onCustomEvent("player:interaction-cleared", stopOffering);
    pluginApi.onCustomEvent("sacred-bone-burner:cursed", curse);
    pluginApi.onCustomEvent("sacred-bone-burner:bribed", bribe);
  },
};
