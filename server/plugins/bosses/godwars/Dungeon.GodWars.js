"use strict";

/**
 * The dungeon itself, as one multi-combat Area: the essence overlay while inside, the way in and
 * out, essence from the gods' followers and the generals' kill counts.
 *
 * - Overlay: `godwars_overlay` at overlay_atmosphere draws the four counters from their varbits.
 * - Essence: one per follower of a god killed (generals and bodyguards count), at most 4,000; it
 *   is kept on logout and gone once the player leaves (cleared as captured, on the way back down).
 * - Aggression: every follower attacks whatever the player's level, unless the player wears
 *   something of its god; the generals and bodyguards attack regardless (Wiki).
 * - Shared chambers: once nobody is left in one, its general and bodyguards heal and their stats
 *   reset (Wiki).
 */
const agilityWaived = require("../../skills/AgilityWaiver");
const AtmosphereOverlay = require("../../world/AtmosphereOverlay");
const Common = require("./Common.GodWars");
const Combat = require("./Combat.GodWars");
const CombatAchievements = require("./CombatAchievements.GodWars");
const Rules = require("./Rules.GodWars");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { died } = require("../../world/Landing");

const TROLL_STRONGHOLD_STAGE_ATTRIBUTE = "quest.troll_stronghold.stage";
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
/**
 * The boulder (loc 26415, "Move", 60 Strength: Wiki, Boulder (God Wars Dungeon)) is 4x3 at 2898-2901,
 * 3716-3718 and blocks the whole pass (the cache's collision), so it is passed from either side: from
 * the south (y 3715 and below) to 2898,3719, the first open tile north of it, and back to 2898,3715.
 * It used to land on 2898,3718, inside the boulder, and step to whichever open tile was nearest, which
 * could be the side the player came from. No capture moves it (rsprox.net 801, 1461, 3279 only click
 * it and take the crack), so no animation is played.
 */
const BOULDER = { minY: 3716, maxY: 3718, north: [2898, 3719, 0], south: [2898, 3715, 0] };
const FADE_OVERLAY = 174;
const FADE_MESSAGE_UID = (FADE_OVERLAY << 16) | 4;
const FADE_SCRIPT = 948;
const FADE_OUT_ARGS = [0, 255, 0, 0, 50];
/**
 * The Little crack, ticks after the op (rsprox.net 224/01461 t167-174, 234/00801 t374-381 and
 * 234/03279 t1944-1951): fade out, the crawl, the teleport, the fade overlay closed.
 */
const CRACK_STEPS = Object.freeze({ fade: 1, crawl: 3, move: 6, close: 7 });

/** Faction key -> players standing in its shared chamber. */
const occupants = new Map(Common.factions.map((faction) => [faction.key, new Set()]));

function openOverlay(player) {
  const sender = player.getPacketSender();
  sender.sendSubInterface(OVERLAY_ATMOSPHERE_UID, Common.data.overlay.group, 1);
  Common.syncEssence(player);
}

/** Only its own: what took the player out of here may have its black over the screen (a drink of rum). */
function closeOverlay(player) {
  AtmosphereOverlay.hold(player, null, [Common.data.overlay.group]);
}

/** In the dungeon proper, one of its chamber instances, or an area that counts as part of it (the Ancient Prison). */
function inGodWars(player) {
  const area = player.getArea();
  return Common.inDungeon(player.getLocation()) || area?.isGodWarsInstance === true || area?.isGodWarsArea === true;
}

/** From one of its areas to the next the player is claimed before they are moved: a tick later, judge by where they ended up. */
function closeOverlayOutside(player) {
  Common.later(1, () => player.isRegistered() && !inGodWars(player) && closeOverlay(player));
}

/** Heals and resets the general and bodyguards of an empty shared chamber (health and every stat). */
function resetChamber(faction) {
  const { Skill } = Common.core;
  const ids = new Set([faction.general, ...faction.bodyguards]);
  const stats = [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC];
  Common.core.World.getNpcs().forEach((npc) => {
    if (!npc || !ids.has(npc.getId()) || npc.getPrivateArea() || npc.getHitpoints() <= 0) return;
    if (!Common.inBox(faction.room, npc.getLocation().getX(), npc.getLocation().getY(), npc.getLocation().getZ())) return;
    npc.getCombat().reset();
    CombatAchievements.forget(npc);
    npc.setHitpoints(npc.getMaxHitpoints());
    for (const skill of stats) npc.setCurrentLevels(skill, npc.getMaxLevel(skill));
  });
}

function leaveChambers(player, except = null) {
  for (const [key, players] of occupants) {
    if (key === except || !players.delete(player)) continue;
    if (players.size === 0) resetChamber(Common.factionByKey(key));
  }
}

/** Players in a god's shared chamber, for Peek and the Ironman rule. */
function chamberOccupants(faction) {
  return occupants.get(faction.key)?.size ?? 0;
}

let DungeonArea = null;

function dungeonArea() {
  if (DungeonArea) return DungeonArea;
  const { Area, Boundary } = Common.core;
  DungeonArea = class GodWarsDungeon extends Area {
    constructor() {
      const { dungeon } = Common.data;
      super(dungeon.planes.map((z) => new Boundary(dungeon.minX, dungeon.maxX, dungeon.minY, dungeon.maxY, z)));
    }

    getName() {
      return "God Wars Dungeon";
    }

    isMulti() {
      return true;
    }

    postEnter(mobile) {
      if (mobile.isPlayer()) openOverlay(mobile.getAsPlayer());
    }

    postLeave(mobile, logout) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      leaveChambers(player);
      if (!logout) closeOverlayOutside(player);
    }

    process(mobile) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      const faction = Common.factionForRoom(player.getLocation());
      leaveChambers(player, faction?.key ?? null);
      if (!faction) return;
      occupants.get(faction.key).add(player);
      Combat.engage(player, faction, player.getLocalNpcs());
    }

    canAttack(attacker, target, method) {
      // A general and his bodyguards fight only who is in their chamber.
      if (attacker.isNpc() && target.isPlayer() && Common.outsideChamber(attacker, target)) return false;
      return Combat.deniesMelee(attacker, target, method);
    }

    npcAggression(player, npc) {
      return Common.followerAggression(player, npc);
    }
  };
  return DungeonArea;
}

function trollStrongholdStage(player) {
  return Number(player.getAttribute(TROLL_STRONGHOLD_STAGE_ATTRIBUTE)) || 0;
}

function moveBoulder({ player }) {
  const { Skill } = Common.core;
  const skills = player.getSkillManager();
  const result = Rules.canMoveBoulder(trollStrongholdStage(player), skills.getCurrentLevel(Skill.STRENGTH));
  if (!result.ok) {
    player.sendMessage(result.reason);
    return true;
  }
  player.sendMessage("You roll the boulder aside and slip past.");
  const goingNorth = player.getLocation().getY() < BOULDER.minY;
  player.moveTo(Common.toLocation(goingNorth ? BOULDER.north : BOULDER.south));
  return true;
}

/** Which side of the crack was clicked: the route whose crack sits on the clicked tile, else the nearer one. */
function crackRoute(event) {
  const routes = Common.data.entrance.crackRoutes;
  const x = event.location?.x ?? event.player.getLocation().getX();
  const y = event.location?.y ?? event.player.getLocation().getY();
  const distance = ({ crack: [cx, cy] }) => Math.max(Math.abs(cx - x), Math.abs(cy - y));
  return routes.reduce((best, route) => (distance(route) < distance(best) ? route : best));
}

/** Still at the crack the crawl started from (it is a 1x1 loc). */
function besideCrack(player, { crack: [x, y, z] }) {
  const at = player.getLocation();
  return at.getZ() === z && Math.max(Math.abs(at.getX() - x), Math.abs(at.getY() - y)) <= 1;
}

/**
 * The Little crack (Wiki: 60 Agility, no XP), as captured from the south side: the screen fades
 * out a tick after the op (with the health overlay hidden), the crawl two ticks later, the player
 * is moved to the far side three ticks after that, and the fade overlay closes the next tick.
 * No message and no XP. Nobody captured the north side; it mirrors the south (Ours).
 */
function crawlThroughCrack(event) {
  const { player } = event;
  const { entrance } = Common.data;
  if (trollStrongholdStage(player) < Rules.TROLL_STRONGHOLD_DAD_STAGE) {
    player.sendMessage("You need to have helped the Troll Stronghold before venturing further.");
    return true;
  }
  if (player.getSkillManager().getCurrentLevel(Common.core.Skill.AGILITY) < entrance.crackAgility && !agilityWaived(Common.core, player)) {
    // Ours: no capture refuses the crack; this is live's wording for other Agility checks.
    player.sendMessage(`You need an Agility level of ${entrance.crackAgility} to do that.`);
    return true;
  }
  const route = crackRoute(event);
  const sender = player.getPacketSender();
  const movement = player.getMovementQueue();
  movement.reset().setBlockMovement(true);
  // An Agility shortcut: no run energy recovery from the op until the fade closes (Wiki: Energy;
  // rsprox_transcripts/224/01461.txt: no update_runenergy on t167-173, recovery again at t174).
  ObstacleRunner.holdAgilityCrossing(player, Common.core.World.getProcessCycle() + CRACK_STEPS.close);
  const alive = () => player.isRegistered?.() !== false;
  // Dead mid-crawl: the death task owns the animation and the movement block until the respawn.
  const living = () => alive() && player.getHitpoints() > 0;
  Common.later(CRACK_STEPS.fade, () => {
    if (!alive()) return;
    Common.api.emitCustomEvent("boss-hud:hide", { player, fade: false, afterTicks: 0 });
    // Live clears the fade's caption first (fade_overlay:message), then opens it.
    sender.sendString("", FADE_MESSAGE_UID);
    sender.sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args: FADE_OUT_ARGS }] });
  });
  Common.later(CRACK_STEPS.crawl, () => living() && player.performAnimation(new Common.core.Animation(entrance.crawlAnim)));
  Common.later(CRACK_STEPS.move, () => {
    if (!living()) return;
    movement.setBlockMovement(false);
    // A thrower troll can kill the player on the way in: no pull from the respawn point.
    if (!besideCrack(player, route)) return;
    player.moveTo(Common.toLocation(route.to));
  });
  Common.later(CRACK_STEPS.close, () => alive() && sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID));
  return true;
}

/**
 * The hole above the dungeon, as captured: "You climb down the rope." with the ladder animation,
 * the move a tick later; the essence is cleared on the way down. The first time the rope is tied.
 */
function climbDown({ player }) {
  const { entrance } = Common.data;
  const roped = player.getAttribute(Common.ENTRANCE_ROPE_ATTRIBUTE) === true;
  const hasRope = player.getInventory().contains(Common.core.ItemIdentifiers.ROPE);
  const result = Rules.canClimbEntrance(trollStrongholdStage(player), hasRope, roped);
  if (!result.ok) {
    player.sendMessage(result.reason);
    return true;
  }
  if (result.tiesRope) {
    player.getInventory().delete(Common.core.ItemIdentifiers.ROPE, 1);
    player.setAttribute(Common.ENTRANCE_ROPE_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(entrance.ropeVarbit, 1);
    player.performAnimation(new Common.core.Animation(entrance.climbAnim));
    player.sendMessage("You tie your rope to the hole.");
    return true;
  }
  if (!Common.keepsEssence(player)) Common.resetEssence(player);
  // rsprox: spam at the hole (230/02960.txt:14115, 224/01461.txt:6718).
  player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, "You climb down the rope.");
  player.performAnimation(new Common.core.Animation(entrance.climbAnim));
  player.getMovementQueue().reset();
  Common.later(1, () => player.isRegistered() && !died(player) && player.moveTo(Common.toLocation(entrance.landing)));
  return true;
}

function climbUp({ player }) {
  const { entrance } = Common.data;
  player.performAnimation(new Common.core.Animation(entrance.climbAnim));
  Common.later(1, () => player.isRegistered() && !died(player) && player.moveTo(Common.toLocation(entrance.surface)));
  return true;
}

/** Essence for the killer; the general's kill count too. */
function creditKill({ killer, npc }) {
  if (!killer?.isPlayer?.() || !npc) return;
  const player = killer.getAsPlayer();
  if (!inGodWars(player)) return;
  const faction = Common.factionForNpc(npc.getId());
  if (!faction) return;
  Common.setEssence(player, faction, Common.getEssence(player, faction) + 1);
  Common.api.emitCustomEvent("godwars:kill", { player, npcId: npc.getId(), faction: faction.key, godItems: Common.godItemCount(player, faction) });
  if (npc.getId() === faction.general) {
    Common.addGeneralKill(player, faction, npc.getCurrentDefinition().getName());
  }
}

function syncOnLogin({ player }) {
  const { entrance, crossings } = Common.data;
  const sender = player.getPacketSender();
  // The doors' "Open (private)" option, which OSRS unlocks with the Hard Combat Achievements.
  sender.sendVarbit(Common.data.privateDoorVarbit, 1);
  if (player.getAttribute(Common.ENTRANCE_ROPE_ATTRIBUTE) === true) sender.sendVarbit(entrance.ropeVarbit, 1);
  for (const rope of crossings.saradominRopes) {
    if (player.getAttribute(Common.ropeAttribute(rope.varbit)) === true) sender.sendVarbit(rope.varbit, 1);
  }
  Common.syncKills(player);
  if (inGodWars(player)) openOverlay(player);
}

/** ::essence [amount] [god]: sets one god's essence, or every god's (40 when no amount is given). */
function essenceCommand({ player, parts }) {
  const amount = parts[1] === undefined ? Common.data.essence.required : Number(parts[1]);
  const faction = parts[2] ? Common.factionByKey(String(parts[2]).toLowerCase()) : null;
  if (!Number.isFinite(amount) || (parts[2] && !faction)) {
    player.sendMessage("Usage: ::essence [amount] [bandos|armadyl|saradomin|zamorak|ancient]");
    return true;
  }
  for (const each of faction ? [faction] : Common.essenceGods) Common.setEssence(player, each, amount);
  player.sendMessage(`${faction ? faction.name : "All gods'"} essence set to ${Math.min(Math.max(0, Math.trunc(amount)), Common.data.essence.max)}.`);
  return true;
}

/** The generals and their bodyguards come back 150 ticks after they die (Wiki). */
function setRespawns() {
  for (const faction of Common.factions) {
    for (const id of [faction.general, ...faction.bodyguards]) {
      Common.core.NpcDefinition.forId(id).setRespawn(Common.data.respawnTicks);
    }
  }
}

/**
 * The four armies fight one another (Wiki, God Wars Dungeon). Each faction's followers are one
 * side; generals and bodyguards keep to their chambers, where no other army comes.
 */
function declareRivalries() {
  const followersOf = (faction) => faction.followers
    .flatMap(([lo, hi]) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i))
    .filter((id) => id !== faction.general && !faction.bodyguards.includes(id));
  Common.api.emitCustomEvent("npc-rivalries:add", { name: "God Wars Dungeon armies", sides: Common.factions.map(followersOf) });
}

/** "godwars:god-items" { player, god, count }: how many worn items are the god's ("bandos", "armadyl", "saradomin", "zamorak"; Lobby.HallowedSepulchre.js answers "guthix"). */
function godItemsQuery(request) {
  const faction = Common.factionByKey(String(request?.god ?? ""));
  if (request?.player && faction?.protection) request.count = Common.godItemCount(request.player, faction);
}

function attachDungeon(api) {
  const { entrance } = Common.data;
  for (const faction of Common.factions) api.persistAttribute(Common.killsAttribute(faction.key), 0);
  for (const god of Common.essenceGods) api.persistAttribute(Common.essenceAttribute(god.key), 0);
  api.persistAttribute(Common.ENTRANCE_ROPE_ATTRIBUTE);
  api.registerArea(new (dungeonArea())());
  api.onServerStartup(setRespawns);
  api.onServerStartup(declareRivalries);
  api.onObjectFirstClick(entrance.boulder, moveBoulder);
  api.onObjectFirstClick(entrance.crack, crawlThroughCrack);
  api.onObjectFirstClick(entrance.hole, climbDown);
  api.onObjectFirstClick(entrance.rope, climbUp);
  api.onNpcDeath(creditKill);
  api.onPlayerLogin(syncOnLogin);
  api.onCustomEvent("godwars:god-items", godItemsQuery);
  api.registerCommand("essence", essenceCommand, Common.core.PlayerRights.ADMINISTRATOR, "Set God Wars essence: ::essence [amount] [god]");
}

module.exports = { attachDungeon, openOverlay, closeOverlayOutside, inGodWars, chamberOccupants, resetChamber, _test: { moveBoulder, BOULDER } };
