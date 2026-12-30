"use strict";

/**
 * Castle Wars areas - the lobby, the two waiting rooms and the game itself - and the rules that
 * hold inside them: the arena is multi-combat, team colours stay on, no friendly fire, no
 * teleporting out, deaths respawn in the team's start room, and anyone logging in inside is sent
 * back to the lobby stripped of game items.
 */

let game;
let core;
let data;

/**
 * Wiki (Castle Wars, 2013 update): "Your prayer points and other stats are now restored when you leave Castle Wars".
 * (2015): "Active prayers will now be disabled upon leaving a game of Castle Wars". Runs on leaving a waiting room and
 * the game. Drained skills, Hitpoints and Prayer back to their resting levels (a permanent boost such as a League one
 * included, as natural restoration has it) and run energy full, prayers off; a boost stays.
 */
function restoreStats(player) {
  const skills = player.getSkillManager();
  for (const skill of core.Skill.values()) {
    const resting = skills.getRestingLevel(skill);
    if (skills.getCurrentLevel(skill) < resting) skills.setCurrentLevel(skill, resting, true);
  }
  player.setRunEnergy(100);
  core.PrayerHandler.deactivatePrayers(player);
}

function playerOf(character) {
  return character.getAsPlayer?.() ?? null;
}

function defineAreas() {
  class CastleWarsLobbyArea extends core.Area {
    constructor() {
      super(data.LOBBY_BOUNDS);
    }

    getName() {
      return "Castle Wars Lobby";
    }
  }

  class CastleWarsWaitingArea extends core.Area {
    constructor(teamId) {
      super(game.getTeamData(teamId).waitingBounds);
      this.teamId = teamId;
    }

    getName() {
      return `${game.getTeamData(this.teamId).name} waiting room`;
    }

    hidesFollowers() {
      return true;
    }

    followerRefusal = "You can't take non-combat items into the arena.";

    postEnter(character) {
      const player = playerOf(character);
      if (!player) {
        return;
      }
      game.setTeamId(player, this.teamId);
      game.equipTeamColours(player, this.teamId);
      game.applyWaitingForm?.(player);
      player.getPacketSender().sendSubInterface(data.OVERLAY_HUD_UID, data.WAITING_ROOM_INTERFACE, 1);
      game.beginStartCountdown();
      const secondsLeft = game.startSecondsLeft();
      player.sendMessage(secondsLeft > 0 ? `Next game begins in ${secondsLeft} seconds.` : "Waiting for players to join the other team.");
    }

    postLeave(character, logout) {
      const player = playerOf(character);
      if (!player) {
        return;
      }
      game.clearWaitingForm?.(player);
      if (logout) {
        game.returnToLobby(player);
      }
      if (player.getAttribute(game.TRANSITION_KEY) === true) {
        return;
      }
      // Leaving takes back the game's items and team and restores stats (Wiki), but not the player's own skull,
      // Tele Block, poison, antifire or boosts: a full resetAttributes cleared those for free.
      game.clearCastleWarsItems(player);
      restoreStats(player);
      game.setTeamId(player, null);
      game.closeOverlay(player);
      game.checkStartCountdown();
    }

    process(character) {
      const player = playerOf(character);
      if (player) {
        game.setVar(player, data.TIMER_VARP, game.startSecondsLeft());
      }
    }

    canAttack(attacker) {
      return game.isWaitingTransformed?.(attacker) ? false : null;
    }

    canTeleport(player) {
      return game.isWaitingTransformed?.(player) ? false : null;
    }

    canTrade(player, target) {
      if (!game.isWaitingTransformed?.(player) && !game.isWaitingTransformed?.(target)) return null;
      player.sendMessage("You can't trade while transformed in the Castle Wars waiting room.");
      return false;
    }
  }

  class CastleWarsGameArea extends core.Area {
    /** The respawn room gives two minutes, and a door is hit every few ticks. */
    runsEveryTurnForBots() { return true; }

    constructor() {
      super(data.GAME_BOUNDS);
    }

    getName() {
      return "Castle Wars";
    }

    hidesFollowers() {
      return true;
    }

    followerRefusal = "You can't take non-combat items into the arena.";

    /**
     * The whole arena (both castles on every floor, the field and the tunnels) is a
     * multi-combat zone, as the Wiki's Multicombat area list has it; the lobby and the
     * waiting rooms stay out of it, since nobody fights there.
     */
    isMulti() {
      return true;
    }

    postEnter(character) {
      const player = playerOf(character);
      if (!player) {
        return;
      }
      if (game.getPhase() !== game.PHASE.ACTIVE || !game.getTeamId(player)) {
        game.returnToLobby(player);
        return;
      }
      game.startParticipation(player);
      player.setAttribute(game.TRANSITION_KEY, false);
      player.getPacketSender().sendSubInterface(data.OVERLAY_HUD_UID, data.STATUS_OVERLAY_INTERFACE[game.getTeamId(player)], 1);
      sendGameVars(player, game.getTeamId(player));
      player.getPacketSender().sendPlayerOption(data.ATTACK_OPTION_SLOT, "Attack", true);
      player.getPacketSender().sendPlayerOption(data.TAKE_FROM_OPTION_SLOT, "Take-from", false);
    }

    postLeave(character, logout) {
      const player = playerOf(character);
      if (!player) {
        return;
      }
      player.getPacketSender().sendPlayerOption(data.ATTACK_OPTION_SLOT, "", false);
      player.getPacketSender().sendPlayerOption(data.TAKE_FROM_OPTION_SLOT, "", false);
      game.closeOverlay(player);
      player.getPacketSender().sendEntityHintRemoval(true);
      // A carrier leaving any way (logout, disconnect) drops the flag as a death or an unequip does, before the banner is
      // stripped: it stayed "carried" by a gone player, so no one could take it from the stand for the rest of the game.
      game.dropCarriedFlag(player);
      game.clearCastleWarsItems(player);
      game.clearBraceletEffect(player);
      restoreStats(player);
      if (logout) {
        game.returnToLobby(player);
      }
      game.setTeamId(player, null);
      game.checkTeamsRemain();
    }

    process(character) {
      const player = playerOf(character);
      const teamId = player ? game.getTeamId(player) : null;
      if (!teamId) {
        return;
      }
      sendGameVars(player, teamId);
      ejectIdlersFromSpawn(player, teamId);
      for (const processor of game.inGameProcessors) {
        processor(player);
      }
    }

    canAttack(attacker, target) {
      return friendlyFireVerdict(attacker, target);
    }

    canTrade(player, target) {
      if (player?.getArea?.() !== game.gameArea || target?.getArea?.() !== game.gameArea) return null;
      const team = game.getTeamId(player);
      const other = game.getTeamId(target);
      if (!team || !other || team === other) return null;
      player.sendMessage("You can't trade with the opposing team in Castle Wars.");
      return false;
    }

    canTeleport(player) {
      player.sendMessage("You can't leave just like that!");
      return false;
    }
  }

  const { SARADOMIN, ZAMORAK } = data.TEAM;
  return {
    lobbyArea: new CastleWarsLobbyArea(),
    waitingAreas: { [SARADOMIN]: new CastleWarsWaitingArea(SARADOMIN), [ZAMORAK]: new CastleWarsWaitingArea(ZAMORAK) },
    gameArea: new CastleWarsGameArea(),
  };
}

function sendGameVars(player, teamId) {
  const { SARADOMIN, ZAMORAK } = data.TEAM;
  for (const team of [SARADOMIN, ZAMORAK]) {
    game.setVar(player, data.SCORE_VARBIT[team], game.score[team], true);
    game.setVar(player, data.FLAG_VARBIT[team], game.flagStatus[team], true);
    game.setVar(player, data.TEAM_PLAYING_VARBIT[team], team === teamId ? 1 : 0, true);
  }
  for (const [status, varbit] of Object.entries(data.TEAM_VARBIT)) {
    game.setVar(player, data.TEAM_HUD_VARBIT[teamId][status], game.getTeamVar(teamId, varbit), true);
  }
  game.setVar(player, data.STANDARD_WORLD_VARBIT, 0, true);
  const count = game.teamBarricadeCount(teamId);
  const limit = game.getBarricadeLimit?.() ?? data.MAX_BARRICADES;
  game.setVar(player, data.BARRICADE_COUNT_VARBIT, count, true);
  // Native scripts hardcode /10; only a configured practice cap needs server-owned text.
  player.getPacketSender().sendString(`${count}/${limit} Barricades`, data.BARRICADE_TEXT_UID[teamId], limit !== data.MAX_BARRICADES);
  game.setVar(player, data.TIMER_VARP, game.gameMinutesLeft());
}

function formatTicks(ticks) {
  const totalSeconds = Math.max(0, Math.floor((ticks | 0) * 0.6));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function ejectIdlersFromSpawn(player, teamId) {
  const inSpawn = game.getTeamData(teamId).respawnBounds.inside(player.getLocation());
  let idleTicks = player.getAttribute(game.IDLE_TICKS_KEY) | 0;
  player.getPacketSender().sendString(
    inSpawn ? `You have ${formatTicks(idleTicks)} to leave the respawn room.` : "",
    data.EJECT_TEXT_UID[teamId]
  );
  if (!inSpawn) {
    game.resetIdleTicks(player);
    return;
  }
  if (idleTicks > 0) {
    player.setAttribute(game.IDLE_TICKS_KEY, --idleTicks);
  }
  if (idleTicks <= 0) {
    player.sendMessage("You idled too long in the respawn room.");
    game.returnToLobby(player);
  }
}

function registerAreas(api) {
  const areas = defineAreas();
  Object.assign(game, areas, {
    castleWarsAreas: new Set([areas.gameArea, ...Object.values(areas.waitingAreas)]),
    // Per-tick work for players in the game, added by the other unit files; the game area
    // runs it, so nobody outside Castle Wars pays for it.
    inGameProcessors: [],
  });
  for (const area of [areas.lobbyArea, ...Object.values(areas.waitingAreas), areas.gameArea]) {
    api.registerArea(area);
  }
}

function setUpCastle() {
  for (const [id, [x, y, z], face] of data.ALTAR_SPAWNS) {
    core.ObjectManager.register(new core.GameObject(id, new core.Location(x, y, z), 10, face, null), true);
  }
  game.resetMatchState();
}

function restoreLoginInsideCastleWars({ player }) {
  const location = player.getLocation();
  if (![...game.castleWarsAreas].some((area) => game.AreaManager.inside(location, area))) {
    return;
  }
  game.clearCastleWarsItems(player);
  game.setTeamId(player, null);
  game.returnToLobby(player);
}

function protectTeamColours(event) {
  if (!game.castleWarsAreas.has(event.player?.getArea?.()) || !data.TEAM_COLOUR_SLOTS.has(event.slot)) {
    return;
  }
  event.player.sendMessage("You can't remove your team's colours.");
  event.allow = false;
}

/** Inside the game only the other team is fair game; null leaves anyone else to other rules. */
function friendlyFireVerdict(attackerMobile, targetMobile) {
  const attacker = attackerMobile?.getAsPlayer?.();
  const target = targetMobile?.getAsPlayer?.();
  if (attacker?.getArea?.() !== game.gameArea || target?.getArea?.() !== game.gameArea) {
    return null;
  }
  if (game.getTeamId(attacker) === game.getTeamId(target)) {
    attacker.sendMessage("You can't attack your own team in Castle Wars.");
    return false;
  }
  return true;
}

/**
 * Players whose death began in a Castle Wars area. The game ending during the death animation moves them to the lobby,
 * which is not one, and the death then dropped their items there: a Castle Wars death is safe (as LMS guards).
 */
const dyingInCastleWars = new WeakSet();

/** Every death starts here, so one begun outside drops a mark an earlier death left (handled first, or never finished). */
function rememberDying(event) {
  if (game.castleWarsAreas.has(event.player?.getArea?.())) dyingInCastleWars.add(event.player);
  else if (event.player) dyingInCastleWars.delete(event.player);
}

function respawnInStartRoom(event) {
  const { player } = event;
  const diedInCastleWars = dyingInCastleWars.delete(player);
  const area = player?.getArea?.();
  const teamId = area === game.gameArea ? game.getTeamId(player) : null;
  if (!teamId) {
    // The game ended while they were dying: they are in the lobby already, and stay there. When it ended on this very tick
    // they have no team any more, but their area is still the game's until areas are next processed.
    if (diedInCastleWars && (area === game.gameArea || !game.castleWarsAreas.has(area))) event.handled = true;
    return;
  }
  game.dropCarriedFlag(player);
  game.clearCastleWarsItems(player, data.DEATH_REMOVE_ITEM_IDS);
  game.resetIdleTicks(player);
  player.smartMoves(game.getTeamData(teamId).respawnBounds);
  event.handled = true;
}

function keepItemsOnDeath(event) {
  // A relic may have called off the death that left the mark, so a preview goes by the place alone.
  if (game.castleWarsAreas.has(event.player?.getArea?.()) || !event.preview && dyingInCastleWars.has(event.player)) {
    event.shouldDrop = false;
  }
}

function preventBonesOnDeath(event) {
  // The bones roll at tick 0, before the respawn hook forgets a death begun in the game (ended mid-death).
  if (game.castleWarsAreas.has(event.player?.getArea?.()) || dyingInCastleWars.has(event.player)) {
    event.allow = false;
  }
}

function allowBountyHunterWeapons(event) {
  if (event.attacker?.getArea?.() === game.gameArea && event.target?.getArea?.() === game.gameArea) event.allowed = true;
}

/** A fact about these opponents' protected game, never permission to start combat. */
function describeSafePvp(event) {
  if (event.attacker?.getArea?.() !== game.gameArea || event.target?.getArea?.() !== game.gameArea) return;
  if (!game.inGameBounds(event.attacker.getLocation()) || !game.inGameBounds(event.target.getLocation())) return;
  const team = game.getTeamId(event.attacker), other = game.getTeamId(event.target);
  if (game.getTeamData(team) && game.getTeamData(other) && team !== other) Object.assign(event, { safe: true, place: "Castle Wars" });
}

/** Wiki (Boost Potion Share): this spell is disabled during Castle Wars. */
function refuseBoostPotionShare(event) {
  const { player, spellId } = event;
  if (!game.isPlaying(player) || player.getArea() !== game.gameArea) return;
  if (spellId !== core.CacheDefinitions.getSpellByName("Boost Potion Share")?.widgetId) return;
  event.disabled = true;
  player.sendMessage("You don't want to help your enemies");
}

module.exports = function attachCastleWarsAreas(api, castleWars) {
  game = castleWars;
  core = api.core;
  data = castleWars.data;
  registerAreas(api);
  api.onCustomEvent("bounty-hunter:weapon-area", allowBountyHunterWeapons);
  api.onCustomEvent("combat:safe-pvp", describeSafePvp);
  api.onCustomEvent("player:death-bones", preventBonesOnDeath);
  api.onServerStartup(setUpCastle);
  api.onPlayerLogin(restoreLoginInsideCastleWars);
  api.onCanEquip(protectTeamColours);
  api.onCanUnequip(protectTeamColours);
  api.onSpellDisabled(refuseBoostPotionShare);
  api.onPlayerBeforeDeath(rememberDying);
  api.onPlayerDeath(respawnInStartRoom);
  api.onShouldDropItemsOnDeath(keepItemsOnDeath);
};
