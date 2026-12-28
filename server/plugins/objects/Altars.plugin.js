const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { MagicSpellbook } = require("../../src/main/typescript/elvarg/game/model/MagicSpellbook");
const { spellbookLockedRefusal } = require("../../src/main/typescript/elvarg/game/content/combat/magic/SpellbookLocks");
const { Sound } = require("../../src/main/typescript/elvarg/game/Sound");
const { Sounds } = require("../../src/main/typescript/elvarg/game/Sounds");
const { ChatType } = require("../../src/main/typescript/elvarg/net/protocol/ClientProtocol");
const { ObjectIds } = require("../../src/main/typescript/elvarg/util/IdEnums");

const PRAY_AT_ALTAR_ANIMATION = new Animation(645);
const EAST_ARDOUGNE_CHURCH_ALTAR = [2617, 3309, 0];
const ARDOUGNE_ALTAR_TASK = "use-the-altar-in-east-ardougne-s-church";
// The 1st floor (UK) altar of Varrock Palace (OSRS Wiki: Varrock Diary hard task 9).
const VARROCK_PALACE_ALTAR = { x: 3208, y: 3494, z: 1 };
const VARROCK_PALACE_ALTAR_TASK = "pray-at-the-altar-in-varrock-palace-with-smite-a";

const JALDRAOCHT_ALTAR_ID = 6552;
const JALDRAOCHT_ALTAR_TASK = "activate-ancient-magicks-at-the-altar-in-the-jal";
const KOUREND_CASTLE_ALTAR = { id: 18258, x: 1617, y: 3672, z: 2 };
const KOUREND_CASTLE_ALTAR_TASK = "pray-at-the-altar-in-kourend-castle";

// The easy Wilderness Diary's "Pray at the Chaos Altar in Western Wilderness.": the Chaos Temple
// (church) altar at level 38 (OSRS Wiki: Chaos Temple), not the Wilderness hut's.
const WESTERN_CHAOS_ALTAR = { x: 2947, y: 3820, z: 0 };

/**
 * The Yanille Agility Dungeon's chaos altar (412, `trappedchaosaltar`): praying "opens a trapdoor, damaging the player
 * and dropping them to the lower level of the dungeon" (Wiki: Chaos altar (Prayer), revision 15333851), for up to 15
 * (Yanille Agility Dungeon, 15440117). The landing is the agent transports.json's. No recording shows it. Ours: the
 * least damage, 1, since the Wiki has it hurt every time; the fall coming on the click, with no message, animation or
 * sound; and no Prayer restored, which the Wiki doesn't mention.
 */
const TRAPDOOR_ALTAR = { x: 2571, y: 9499, z: 0, to: [2588, 9573, 0], damage: { min: 1, max: 15 } };

// The Darkmeyer chancel's vampyric statue (loc darkm_altar, 39234). The Old School Museum's copy at
// 2985,9976 shares the id and, per the Wiki, doesn't damage; it is left to fall through.
const DARKMEYER_STATUE = { x: 3604, y: 3354, z: 0 };
// rsprox 3050 (rev 231) t61: the pray animation, synth 2674 and the spam line on the click's tick,
// then the hit with synth 518 (human_hit_1, delay 20) one tick later.
const DARKMEYER_STATUE_MESSAGE = "The statue takes a blood sacrifice from you as you recharge your Prayer points.";
const BLOOD_SACRIFICE_SOUND = 518;
// Wiki (Darkmeyer, Statue (Darkmeyer)): all Prayer for 1-3 Hitpoints, which can kill the player.
const BLOOD_SACRIFICE_DAMAGE = { min: 1, max: 3 };

let core = null;
let api = null;

// The occult altar shows its variant for the active spellbook, whose named options are the
// other three books; Venerate offers the same three in a menu.
const OCCULT_ALTAR_BOOKS = [
  { name: "Standard", book: () => MagicSpellbook.NORMAL },
  { name: "Ancient", book: () => MagicSpellbook.ANCIENT },
  { name: "Lunar", book: () => MagicSpellbook.LUNAR },
  { name: "Arceuus", book: () => MagicSpellbook.ARCEUUS },
];
const OCCULT_SWITCH_SOUND = new Sound(1097, 1, 0, 5);
const MAGIC_TAB = 6;

/** A switch to `spellbook` the player hasn't unlocked (core SpellbookLocks): refused with the line, and true (handled). */
function refuseLocked(player, spellbook) {
  const refusal = spellbookLockedRefusal(player, spellbook);
  if (refusal) player.sendMessage(refusal);
  return refusal !== null;
}

function handleAncientAltar(player) {
  if (player.getSpellbook() !== MagicSpellbook.ANCIENT && refuseLocked(player, MagicSpellbook.ANCIENT)) return true;
  player.performAnimation(PRAY_AT_ALTAR_ANIMATION);
  Sounds.sendSound(player, Sound.PRAYER_RECHARGE);
  MagicSpellbook.changeSpellbook(
    player,
    player.getSpellbook() === MagicSpellbook.ANCIENT
      ? MagicSpellbook.NORMAL
      : MagicSpellbook.ANCIENT
  );
  return true;
}

function handlePrayerAltar(player) {
  const skillManager = player.getSkillManager();
  const currentPrayer = skillManager.getCurrentLevel(Skill.PRAYER);
  const maxPrayer = skillManager.getMaxLevel(Skill.PRAYER);
  if (currentPrayer >= maxPrayer) {
    player.sendMessage("You already have full Prayer Points.");
    return true;
  }

  player.performAnimation(PRAY_AT_ALTAR_ANIMATION);
  Sounds.sendSound(player, Sound.PRAYER_RECHARGE);
  skillManager.setCurrentLevels(Skill.PRAYER, maxPrayer);
  skillManager.updateSkill(Skill.PRAYER);
  // Wiki: Prayer (5 April 2023) - praying at an altar resets the timer on Prayer point draining effects.
  player.setPrayerPointDrain(0);
  // Spam (filtered) chat: all 56 recorded recharges, revisions 227 to 237 (rsprox_transcripts/233/03242.txt:5471, a
  // normal world, after oploc1 on chaosaltar). "You already have full Prayer points." stays a game message (230/02850).
  // Live wrote "Prayer points" in both up to revision 237 and writes "Prayer Points" since 240 (240/911348, 241/900065).
  player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You recharge your Prayer Points.");
  return true;
}

function handleJaldraochtAltar(player) {
  // As the Ancient altar: the switch to the Ancients needs Desert Treasure I (core SpellbookLocks); refused first,
  // so the Prayer drain doesn't happen either.
  if (player.getSpellbook() !== MagicSpellbook.ANCIENT && refuseLocked(player, MagicSpellbook.ANCIENT)) return true;
  // The pyramid altar plays no animation or sound and sends only its own line.
  const skillManager = player.getSkillManager();
  skillManager.setCurrentLevels(Skill.PRAYER, 0);
  skillManager.updateSkill(Skill.PRAYER);
  if (player.getSpellbook() === MagicSpellbook.ANCIENT) {
    MagicSpellbook.changeSpellbook(player, MagicSpellbook.NORMAL, false, "You feel a strange drain upon your memory...");
  } else {
    const switched = MagicSpellbook.changeSpellbook(player, MagicSpellbook.ANCIENT, false, "You feel a strange wisdom fill your mind...");
    if (switched) api.emitCustomEvent("diary:task", {
      player,
      diary: "desert",
      task: JALDRAOCHT_ALTAR_TASK,
    });
  }
  return true;
}

function handleOccultAltar(player, spellbook) {
  // Choosing the book already in use needs no unlock check, as the Ancient altar's own toggle.
  if (player.getSpellbook() !== spellbook && refuseLocked(player, spellbook)) return true;
  player.performAnimation(PRAY_AT_ALTAR_ANIMATION);
  Sounds.sendSound(player, Sound.PRAYER_RECHARGE);
  MagicSpellbook.changeSpellbook(player, spellbook);
  return true;
}

/**
 * The Altar of the Occult's switch: the pray animation, the Magic tab, and its own sound. A named option says
 * "Your mind fills with knowledge."; a book picked from Venerate's menu says "...new knowledge." in a message box.
 */
function switchAtOccultAltar(player, spellbook, fromMenu = false) {
  if (player.getSpellbook() !== spellbook && refuseLocked(player, spellbook)) return true;
  const text = fromMenu ? "Your mind fills with new knowledge." : "Your mind fills with knowledge.";
  if (!MagicSpellbook.changeSpellbook(player, spellbook, false, fromMenu ? null : text)) return true;
  player.performAnimation(PRAY_AT_ALTAR_ANIMATION);
  player.getPacketSender().sendTab(MAGIC_TAB);
  Sounds.sendSound(player, OCCULT_SWITCH_SOUND);
  if (fromMenu) {
    const { DialogueChainBuilder, StatementDialogue } = core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
  }
  return true;
}

function ancientAltar({ player }) {
  return handleAncientAltar(player);
}

function lunarAltar({ player }) {
  return handleOccultAltar(player, player.getSpellbook() === MagicSpellbook.LUNAR ? MagicSpellbook.NORMAL : MagicSpellbook.LUNAR);
}

function darkAltar({ player, objectId }) {
  if (Number.isInteger(objectId) && objectId === core.ObjectIdentifiers?.DARK_ALTAR) {
    api.emitCustomEvent("runecrafting:dark-altar-venerate", { player });
    return true;
  }
  return handleOccultAltar(player, player.getSpellbook() === MagicSpellbook.ARCEUUS ? MagicSpellbook.NORMAL : MagicSpellbook.ARCEUUS);
}

function prayerAltar({ player, object }) {
  if (player.getHitpoints() <= 0 || player.isDyingReturn?.() === true) return false;
  if (object?.getId?.() === JALDRAOCHT_ALTAR_ID) return handleJaldraochtAltar(player);

  const skillManager = player.getSkillManager();
  const prayerBefore = skillManager.getCurrentLevel(Skill.PRAYER);
  const handled = handlePrayerAltar(player);
  const prayerAfter = skillManager.getCurrentLevel(Skill.PRAYER);

  if (object && prayerAfter > prayerBefore) {
    const location = object.getLocation();
    api.emitCustomEvent("altar:prayed", { player, objectId: object.getId(), location });
    // Content that credits praying by place (the Desert Diary's Sophanem altar) reads the gain.
    api.emitCustomEvent("altars:prayed", {
      player,
      location: { x: location.getX(), y: location.getY(), z: location.getZ() },
      restored: prayerAfter - prayerBefore,
    });
    api.emitCustomEvent("prayer:restored-at-altar", {
      player,
      objectId: object.getId(),
      location,
      prayerBefore,
      prayerAfter,
    });
  }

  // Leagues' "Pray at an altar in Molch while poisoned": any prayer altar prayed at, restoring or not (ours: no
  // recording has the task); the x/y and poisoned fields let a trigger pick the altar and the state.
  if (object && handled) {
    const at = object.getLocation();
    api.emitCustomEvent("altars:prayed-at", {
      player, objectId: object.getId(), location: at, x: at.getX(), y: at.getY(),
      restored: prayerAfter - prayerBefore,
      poisoned: (player.getPoisonDamage?.() ?? 0) > 0,
    });
  }
  // Varrock hard: praying at the palace altar while Smite is active, restoration or not.
  if (object && handled && object.getId() === ObjectIds.ALTAR) {
    const location = object.getLocation();
    const palace = VARROCK_PALACE_ALTAR;
    if (location.getX() === palace.x && location.getY() === palace.y && location.getZ() === palace.z
      && player.getPrivateArea?.() === null
      && player.getPrayerActive?.()?.[core.PrayerHandler.SMITE] === true) {
      api.emitCustomEvent("diary:task", { player, diary: "varrock", task: VARROCK_PALACE_ALTAR_TASK });
    }
  }

  if (object && prayerAfter > prayerBefore && player.getPrivateArea() === null) {
    const location = object.getLocation();
    if (object.getId() === ObjectIds.ALTAR) {
      const [x, y, z] = EAST_ARDOUGNE_CHURCH_ALTAR;
      if (location.getX() === x && location.getY() === y && location.getZ() === z) {
        api.emitCustomEvent("diary:task", {
          player,
          diary: "ardougne",
          task: ARDOUGNE_ALTAR_TASK,
        });
      }
    }
    if (object.getId() === KOUREND_CASTLE_ALTAR.id
      && location.getX() === KOUREND_CASTLE_ALTAR.x
      && location.getY() === KOUREND_CASTLE_ALTAR.y
      && location.getZ() === KOUREND_CASTLE_ALTAR.z) {
      api.emitCustomEvent("diary:task", {
        player,
        diary: "kourend",
        task: KOUREND_CASTLE_ALTAR_TASK,
      });
    }
  }

  return handled;
}

/**
 * Chaos altars pray as altars do (captured at the Chaos Temple: human_pray, synth 2674, the same
 * messages). The Yanille Agility Dungeon's drops the player instead.
 */
function prayAtChaosAltar({ player, objectId, location }) {
  if (player.getHitpoints?.() <= 0 || player.isDyingReturn?.() === true) return false;
  if (objectId === core.ObjectIdentifiers.CHAOS_ALTAR_3) return fallThroughTrapdoor(player, location);
  const handled = handlePrayerAltar(player);
  // Leagues' "Pray at the Southern / Western Chaos Temple": the chaos altar was prayed at, restoring or not (ours: no recording has the tasks).
  if (handled) api.emitCustomEvent("altars:prayed-at", { player, objectId, location });
  const west = WESTERN_CHAOS_ALTAR;
  if (handled && location?.x === west.x && location?.y === west.y && location?.z === west.z) {
    api.emitCustomEvent("diary:task", { player, diary: "wilderness", task: "pray-at-the-chaos-altar-in-western-wilderness" });
  }
  return handled;
}

/** The trapdoor under the Yanille Agility Dungeon's chaos altar opens: the player lands below, hurt. */
function fallThroughTrapdoor(player, at, random = Math.random) {
  const { x, y, z, to, damage: { min, max } } = TRAPDOOR_ALTAR;
  if (at?.x !== x || at.y !== y || at.z !== z) return false;
  player.moveTo(new core.Location(...to));
  const damage = min + Math.floor(random() * (max - min + 1));
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, core.HitMask.RED)]);
  return true;
}

/** The Nature Grotto's altar: restores Prayer as altars do, and reports the restored points. */
function natureAltar({ player }) {
  // Dead or dying (killed on the way): nothing, and answered here so Nature Spirit's own Pray-at hook can't restore.
  if (player.getHitpoints() <= 0 || player.isDyingReturn?.() === true) return true;
  const skills = player.getSkillManager();
  const before = skills.getCurrentLevel(Skill.PRAYER);
  const max = skills.getMaxLevel(Skill.PRAYER);
  const request = { player, handled: false };
  api.emitCustomEvent("altar:nature-quest-prayer", request);
  const handled = request.handled === true || handlePrayerAltar(player);
  // The diary requires restoring Prayer below its normal maximum, not just the quest bonus.
  if (handled && before < max && skills.getCurrentLevel(Skill.PRAYER) > before) {
    api.emitCustomEvent("altar:nature", { player });
  }
  return handled;
}

/**
 * Each player's accepted sacrifices: rolled on the click, taken the next tick, then cleared the tick
 * after (tasks run before logouts, so a sacrifice still listed has not reached the hit queue's turn).
 */
const pendingSacrifices = new Map();

function removeSacrifice(player, sacrifice) {
  const list = pendingSacrifices.get(player);
  if (!list) return;
  const index = list.indexOf(sacrifice);
  if (index >= 0) list.splice(index, 1);
  if (list.length === 0) pendingSacrifices.delete(player);
}

/**
 * The Darkmeyer statue: all Prayer for a blood sacrifice of 1-3 Hitpoints, taken the next tick,
 * which can kill. At full Prayer it only says so, as altars do (rsprox 3050 t43).
 */
function prayAtDarkmeyerStatue({ player, objectId, location: at }, random = Math.random) {
  if (objectId !== core.ObjectIdentifiers.STATUE_114 || !at) return false;
  if (at.x !== DARKMEYER_STATUE.x || at.y !== DARKMEYER_STATUE.y || at.z !== DARKMEYER_STATUE.z) return false;
  if (player.getHitpoints() <= 0 || player.isDyingReturn?.() === true) return true;
  const skills = player.getSkillManager();
  const before = skills.getCurrentLevel(Skill.PRAYER);
  const max = skills.getMaxLevel(Skill.PRAYER);
  if (before >= max) {
    player.sendMessage("You already have full Prayer Points.");
    return true;
  }
  player.performAnimation(PRAY_AT_ALTAR_ANIMATION);
  Sounds.sendSound(player, Sound.PRAYER_RECHARGE);
  skills.setCurrentLevels(Skill.PRAYER, max);
  skills.updateSkill(Skill.PRAYER);
  player.setPrayerPointDrain(0);
  player.getPacketSender().sendTypedMessage(ChatType.SPAM, DARKMEYER_STATUE_MESSAGE);
  api.emitCustomEvent("altars:prayed", { player, location: at, restored: max - before });
  const { min, max: most } = BLOOD_SACRIFICE_DAMAGE;
  const sacrifice = { damage: min + Math.floor(random() * (most - min + 1)) };
  if (!pendingSacrifices.has(player)) pendingSacrifices.set(player, []);
  pendingSacrifices.get(player).push(sacrifice);
  // Keyed on the sacrifice, not the player: another system's cancelTasks(player) mustn't strand it.
  core.TaskManager.submit(new core.CountdownTask(sacrifice, 1, () => {
    if (player.getHitpoints() <= 0 || player.isDyingReturn?.() === true) {
      removeSacrifice(player, sacrifice);
      return;
    }
    player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(sacrifice.damage, core.HitMask.RED)]);
    player.getPacketSender().sendSound(BLOOD_SACRIFICE_SOUND, 1, 20);
    core.TaskManager.submit(new core.CountdownTask(sacrifice, 1, () => removeSacrifice(player, sacrifice)));
  }));
  return true;
}

/** The Logout button waits for an accepted sacrifice to land, so it can still kill. */
function holdLogoutForSacrifice(event) {
  if (pendingSacrifices.has(event.player)) event.allow = false;
}

/**
 * A dropped connection with a sacrifice still to land: take it before the save, since the hit
 * queue drops an unregistered player's damage. Ours: it leaves at least 1 Hitpoint, as a saved
 * player can't die.
 */
function settleSacrificeOnLogout({ player }) {
  const list = pendingSacrifices.get(player);
  if (!list) return;
  pendingSacrifices.delete(player);
  for (const sacrifice of list) core.TaskManager.cancelTasks(sacrifice);
  if (player.getHitpoints() <= 0 || player.isDyingReturn?.() === true) return;
  const damage = list.reduce((total, sacrifice) => total + sacrifice.damage, 0);
  const skills = player.getSkillManager();
  skills.setCurrentLevel(Skill.HITPOINTS, Math.max(1, skills.getCurrentLevel(Skill.HITPOINTS) - damage), true);
}

/** Shrines restore Prayer as altars do. */
function prayAtShrine({ player }) {
  return handlePrayerAltar(player);
}

/** Venerate: a menu of the three books other than the current one, with the Magic tab opened. */
function venerateOccultAltar({ player }) {
  const current = player.getSpellbook();
  const pairs = OCCULT_ALTAR_BOOKS
    .filter((entry) => entry.book() !== current)
    .flatMap((entry) => [entry.name, (who) => {
      const chooser = who ?? player;
      // The book in use since the menu opened (another switch meanwhile): nothing to do.
      if (chooser.getSpellbook() !== entry.book()) switchAtOccultAltar(chooser, entry.book(), true);
    }]);
  player.getPacketSender().sendTab(MAGIC_TAB);
  api.sendMultiChatboxPrompt(player, "Select an option", ...pairs);
  return true;
}

function standardSpellbook({ player }) {
  return switchAtOccultAltar(player, MagicSpellbook.NORMAL);
}

function ancientSpellbook({ player }) {
  return switchAtOccultAltar(player, MagicSpellbook.ANCIENT);
}

function lunarSpellbook({ player }) {
  return switchAtOccultAltar(player, MagicSpellbook.LUNAR);
}

function arceuusSpellbook({ player }) {
  return switchAtOccultAltar(player, MagicSpellbook.ARCEUUS);
}

// Only the portable altar options are shared with free-placed Construction furniture.
const portableAltarOptions = new Map([
  ["Altar", new Set(["pray", "pray-at"])],
  ["Ancient Altar", new Set(["venerate"])],
  ["Lunar Altar", new Set(["venerate"])],
  ["Dark Altar", new Set(["venerate"])],
  ["Altar of the Occult", new Set(["venerate", "standard", "ancient", "lunar", "arceuus"])],
]);

function portableAltar(event) {
  if (event.handled || !portableAltarOptions.get(event.definition?.getName())?.has(event.option?.toLowerCase())) return;
  event.handled = api.dispatchObjectInteraction(event);
}

module.exports = {
  name: "Altars",
  description: "Altar actions: pray to restore Prayer points, switch spellbooks at Ancient, Lunar and Dark altars, the Chaos, Nature, Guthix and Occult altars, and the Darkmeyer statue's blood sacrifice.",
  register: (pluginApi) => {
    api = pluginApi;
    core = pluginApi.core;
    pluginApi.onObjectInteraction("Ancient Altar", { Venerate: ancientAltar });
    pluginApi.onObjectInteraction("Lunar Altar", { Venerate: lunarAltar });
    pluginApi.onObjectInteraction("Dark Altar", { Venerate: darkAltar });
    pluginApi.onObjectInteraction("Altar", { "Pray-at": prayerAltar, Pray: prayerAltar });
    pluginApi.onObjectInteraction("Altar of Guthix", { "Pray-at": prayerAltar });
    // Slepe's church (Wiki, Altar of Zamorak, oldid=15333857).
    pluginApi.onObjectInteraction("Altar of Zamorak", { "Pray-at": prayerAltar });
    pluginApi.onObjectInteraction("Chaos altar", { "Pray-at": prayAtChaosAltar });
    pluginApi.onObjectInteraction("Altar of nature", { "Pray-at": natureAltar });
    pluginApi.onObjectInteraction("Shrine", { "Pray-at": prayAtShrine });
    pluginApi.onObjectInteraction("Statue", { "Pray-at": prayAtDarkmeyerStatue });
    pluginApi.onCanLogout(holdLogoutForSacrifice);
    pluginApi.onPlayerLogout(settleSacrificeOnLogout);
    pluginApi.onObjectInteraction("Shrine of Ralos", { Bask: prayerAltar });
    pluginApi.onCustomEvent("construction:portable-furniture-action", portableAltar);
    pluginApi.onObjectInteraction("Altar of the Occult", {
      Venerate: venerateOccultAltar,
      Standard: standardSpellbook,
      Ancient: ancientSpellbook,
      Lunar: lunarSpellbook,
      Arceuus: arceuusSpellbook,
    });
  },
};
module.exports._test = { ancientAltar, lunarAltar, ancientSpellbook, lunarSpellbook, arceuusSpellbook, standardSpellbook, venerateOccultAltar, handleJaldraochtAltar, prayAtDarkmeyerStatue, holdLogoutForSacrifice, settleSacrificeOnLogout };
