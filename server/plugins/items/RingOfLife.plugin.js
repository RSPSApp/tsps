/**
 * Ring of life and Defence cape (https://oldschool.runescape.wiki/w/Ring_of_life).
 *
 * When a hit leaves the wearer at 10% or less of their maximum Hitpoints (but not dead), the ring
 * teleports them to their respawn point and crumbles; a worn Defence cape (or max cape) does the
 * same without being destroyed, unless its effect is toggled off, and goes to the Ardougne
 * marketplace when its respawn is set there (the Skillcapes plugin's "skillcape:ring-of-life").
 *
 * Which hits: any that lands ("combat:hit-landed"), whatever gave it (an attack, a boss's scripted hit,
 * a trap), judged on the Hitpoints it left. The Wiki counts a hit for 0 on a wearer already that low
 * (Passive effect) and self-inflicted damage (Ring of life: a rock cake, a locator orb; rsprox 224/01503, a
 * normal world, t531; 234/00832, a Grid Master world, t22). The rest of a multi-hit attack no longer lands
 * (Wiki: Sulphur Nagua), nor does the damage of other ordinary attacks due with it. Poison, venom, disease and the burns and
 * bleeds a player goes on carrying (`isStatusDamage`) don't set it off: no source says they do.
 *
 * The ring goes, and the line comes, as the wearer lands, three ticks after the hit (01503 t534, 00832 t25).
 * Someone the hit's script also moves or holds (a fall, a push) is judged once it lets go of them (ours). The hit
 * that set off an escape crystal (`isEscaped`) doesn't set off this too, nor does one called off because its fight
 * ended (`cancel`), such as a boss's last as it dies (ours); any other hit counts.
 *
 * The teleport works up to level 30 Wilderness, but Tele Block stops it and the effect never cures
 * poison. Where teleports are refused, "ring-of-life:can-escape" { player, allowed, refused } lets content
 * allow it anyway (Group Ironman: a Hardcore Group Ironman in the minigames of the 2 March 2022 update):
 * only the place, so a held player still isn't saved. `refused` keeps the effect off without
 * asking about the teleport (the Dream World), `hardcoreGroupOnly` for everyone but a Hardcore Group Ironman (the
 * same update: the replays of two quest bosses, and the Fight Cave). A refusal is silent (ours): the wearer asked for
 * nothing, and it would come back with every hit.
 *
 * The ring's own "Toggle-respawn" (Wiki): after the medium Ardougne Diary its teleport can be switched to East
 * Ardougne, the marketplace tile the Defence cape's option uses. The refusal line and option labels are TSPS wording.
 */
const Equipment = require("../../src/main/typescript/elvarg/game/model/container/impl/Equipment").Equipment;
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");

let core = null;
let pluginApi = null;
let ringIds = new Set();

const ARDOUGNE_ATTRIBUTE = "ring-of-life:ardougne-respawn";
const ARDOUGNE_MARKET = [2662, 3305, 0];
/** How long a hit waits for someone its script moves or holds (ours). */
const MOVED_TICKS = 5;

function ardougneDiaryDone(player) {
  const request = { player, diary: "ardougne", tier: "medium", complete: false };
  pluginApi.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

function toggleRespawn(event) {
  const { player } = event;
  if (!ringIds.has(event.itemId)) return false;
  event.handled = true;
  if (!ardougneDiaryDone(player)) {
    player.sendMessage("You need to complete the medium Ardougne Diary to change where your ring takes you.");
    return true;
  }
  pluginApi.sendMultiChatboxPrompt(player, "Choose a respawn destination.",
    "Ardougne", () => setArdougneRespawn(player, true),
    "Default", () => setArdougneRespawn(player, false));
  return true;
}

/**
 * Live's lines on choosing (rsprox_transcripts/224/01505.txt, 224/01506.txt, from the Defence cape's
 * matching prompt): a change is in red, keeping Ardougne says it was left. Keeping the default is not
 * recorded; its line follows the Ardougne one.
 */
function setArdougneRespawn(player, ardougne) {
  const changed = (player.getAttribute(ARDOUGNE_ATTRIBUTE) === true) !== ardougne;
  player.setAttribute(ARDOUGNE_ATTRIBUTE, ardougne);
  const place = ardougne ? "Ardougne" : "the default";
  player.sendMessage(changed
    ? `<col=dc143c>Your respawn location has now been changed to ${place}.</col>`
    : `Your respawn location has been left as ${place}.`);
}

/** "combat:hit-landed" { target, hit }: every hit that reached someone, once its damage is off their Hitpoints. */
function onHitLanded({ target, hit }) {
  if (!target?.isPlayer?.() || hit.isStatusDamage() || hit.isEscaped()) {
    return;
  }
  judge(target.getAsPlayer(), hit);
}

function judge(player, hit, waited = 0) {
  const skills = player.getSkillManager();
  const remaining = skills.getCurrentLevel(Skill.HITPOINTS);
  if (remaining <= 0 || remaining > Math.floor(skills.getMaxLevel(Skill.HITPOINTS) / 10)) {
    return;
  }

  // Decision approved 2026-11-15: a hit landing mid-teleport still counts (OSRS queued hits can), but it
  // starts no second teleport.
  if (player.isTeleportingReturn()) {
    return;
  }

  // A script that moves or holds the wearer as it hurts them (a fall, a push): nobody can teleport until it lets go.
  // Not after a 0: whatever moves or holds them may be their way out (an ectophial, a teleport), and it cost them nothing.
  if (player.isNeedsPlacement() || player.getForceMovement() != null || player.getMovementQueue().isMovementBlocked()) {
    if (waited < MOVED_TICKS && hit.getDamage() > 0) {
      pluginApi.getTaskManager().submit(new core.CountdownTask(player, 1, () => judge(player, hit, waited + 1)));
    }
    return;
  }

  // A phoenix necklace goes first, and the ring stays on (Wiki: Passive effect). It answers the same event, so it
  // has healed the wearer already or does so next.
  const phoenix = { player, remaining, active: false };
  pluginApi?.emitCustomEvent("phoenix-necklace:will-trigger", phoenix);
  if (phoenix.active) {
    return;
  }

  if (!saveFromDeath(player)) {
    return;
  }
  hit.dropAttack();
  player.getCombat().getHitQueue().dropDueAttacks();
}

/** Whether content that asked for `hardcoreGroupOnly` lets the effect work for this player. */
function inHardcoreGroup(player) {
  const query = { player, mode: "none" };
  pluginApi.emitCustomEvent("ironman:mode", query);
  return query.mode === "group-hardcore";
}

/** The player's respawn point (RespawnPoints.plugin.js), else the world's spawn. */
function respawnPoint(player) {
  const request = { player, location: null };
  pluginApi?.emitCustomEvent("respawn-point:location", request);
  return request.location ?? core.GameConstants.DEFAULT_LOCATION;
}

/**
 * Asks whether the wearer may teleport with the answer's line or box held back; they show only on a yes
 * (what leaving costs the player, such as an artefact).
 */
function askQuietly(player, question) {
  const held = [];
  const hold = (owner, method) => {
    const own = Object.getOwnPropertyDescriptor(owner, method);
    owner[method] = (...args) => {
      held.push(() => owner[method](...args));
      return owner;
    };
    return () => (own ? Object.defineProperty(owner, method, own) : delete owner[method]);
  };
  const release = [hold(player.getPacketSender(), "sendMessage"), hold(player.getDialogueManager(), "startDialogues")];
  let answer = false;
  try {
    answer = question();
  } finally {
    for (const restore of release) restore();
  }
  if (answer) for (const show of held) show();
  return answer;
}

/** The wearer has landed: the ring is used up. A death or a logout on the way never gets here, and keeps it. */
function landed(player, ringId) {
  if (!ringId) {
    player.sendMessage("Your cape saves you.");
    return;
  }
  player.getEquipment().deleteNumber(ringId, 1);
  player.getEquipment().refreshItems();
  player.sendMessage("Your ring of life saves you and is destroyed in the process.");
}

/**
 * The ring's (or a Defence cape's) escape once the hit has been judged dangerous: true when it
 * teleports the wearer. Wintertodt asks for it through "ring-of-life:activate" when warmth
 * drops below 10% (Wiki), as combat does at 10% Hitpoints.
 */
function saveFromDeath(player) {
  if (player.isTeleportingReturn()) return false;
  const ringId = player.getEquipment().get(Equipment.RING_SLOT)?.getId?.();
  const hasRing = ringIds.has(ringId);
  const cape = { player, active: false, destination: null };
  if (!hasRing) pluginApi?.emitCustomEvent("skillcape:ring-of-life", cape);
  const hasCape = cape.active === true;
  if (!hasRing && !hasCape) {
    return false;
  }

  if (!player.getCombat()?.getTeleblockTimer?.()?.finished?.()) {
    return false;
  }
  const tile = hasRing
    ? (player.getAttribute(ARDOUGNE_ATTRIBUTE) === true ? ARDOUGNE_MARKET : null)
    : cape.destination;
  const destination = tile ? new core.Location(tile[0], tile[1], tile[2] ?? 0) : respawnPoint(player);
  const escape = { player, allowed: false, refused: false, hardcoreGroupOnly: false };
  pluginApi?.emitCustomEvent("ring-of-life:can-escape", escape);
  if (escape.refused || (escape.hardcoreGroupOnly && !inHardcoreGroup(player))) return false;
  const free = askQuietly(player, () => {
    if (escape.allowed !== true && !core.TeleportHandler.destinationAllowed(player, destination, 30)) return false;
    // An open window doesn't stop it: an ordinary attack has closed it by now (CombatFactory.executeHit), a script's hit hasn't.
    if (player.busy() && !player.getMovementQueue().isMovementBlocked()) player.getPacketSender().sendInterfaceRemoval(true);
    return core.TeleportHandler.playerReqs(player, 30);
  });
  if (!free) {
    return false;
  }

  core.TeleportHandler.teleport(player, destination, core.TeleportType.NORMAL, false, () => landed(player, hasRing ? ringId : null));
  return true;
}

function onLowWarmth(request) {
  if (request?.player && saveFromDeath(request.player)) request.activated = true;
}

function describeTeleports({ player, list }) {
  list.push({ path: ["Jewellery", "Ring of life"], key: "respawn", name: "Respawn point", location: respawnPoint(player), resolve: respawnPoint },
    { path: ["Jewellery", "Ring of life"], key: "ardougne", name: "Ardougne marketplace", tile: [...ARDOUGNE_MARKET] });
}

module.exports = {
  name: "RingOfLife",
  description: "Teleports the wearer to their respawn point and breaks the ring when a hit leaves 10% Hitpoints or less, with the Defence cape doing the same.",
  members: true,
  _test: { onHitLanded, onLowWarmth, toggleRespawn, ARDOUGNE_ATTRIBUTE, ARDOUGNE_MARKET },
  register(api) {
    core = api.core;
    pluginApi = api;
    api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
    ringIds = new Set([core.ItemIdentifiers.RING_OF_LIFE]);
    api.persistAttribute(ARDOUGNE_ATTRIBUTE, false);
    api.onCustomEvent("combat:hit-landed", onHitLanded);
    api.onCustomEvent("ring-of-life:activate", onLowWarmth);
    api.onItemAction("Ring of life", { "Toggle-respawn": toggleRespawn });
  },
};
