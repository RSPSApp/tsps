/**
 * One Vorkath crater per player, following the Elvarg private-area pattern: whoever walks
 * into the crater (teleport + ice-chunks climb, boat walk-ins, admin teleports) gets a
 * personal area with a personal sleeping Vorkath. Leaving the crater, logging out or
 * disconnecting destroys it; NPCs, pool objects and drops go with it.
 *
 * Outside it, everyone sees her asleep: one world Vorkath in her no-op form (8058) on her tile, as
 * live has from the shore. A player in their own crater no longer sees it (world NPCs aren't shown
 * inside a private area), which is live's swap to the instance's 8059 as they climb in.
 */
const Shared = require("./Shared.Vorkath");
const CombatAchievements = require("./CombatAchievements.Vorkath");
const Hud = require("./Hud.Vorkath");
const Specials = require("./Specials.Vorkath");

/** Crater interior: the wall line y=4053 stays outside so climbers arrive cleanly. */
const CRATER = { minX: 2258, maxX: 2286, minY: 4054, maxY: 4078 };

const ATTR_AREA = "vorkath:instance-area";
const QUEST_KEY = "dragon_slayer_ii";
const QUEST_FIGHT_STAGE = 8;
const QUEST_TRIP_ATTRIBUTE = "dragon-slayer-ii:ungael-trip";
const ACCESS_MESSAGE = "You need to complete Dragon Slayer II to fight Vorkath.";
/** Outside the rocks, where logging back in from inside the crater puts the player (live). */
const OUTSIDE_TILE = [2272, 4052, 0];

let api = null;
let core = null;
let VorkathPrivateArea = null;

function craterBoundary() {
  return new core.Boundary(CRATER.minX, CRATER.maxX, CRATER.minY, CRATER.maxY, 0);
}

function insideCrater(location) {
  if (!location || location.getZ?.() !== 0) return false;
  const x = location.getX();
  const y = location.getY();
  return x >= CRATER.minX && x <= CRATER.maxX && y >= CRATER.minY && y <= CRATER.maxY;
}

function canEnter(player) {
  const request = { player, key: QUEST_KEY, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  if (request.complete === true) return true;
  return Number(player?.getAttribute?.("quest.dragon_slayer_ii.stage") ?? 0) === QUEST_FIGHT_STAGE
    && player?.getAttribute?.(QUEST_TRIP_ATTRIBUTE) === true;
}

function defineAreaClass() {
  class VorkathArea extends core.PrivateArea {
    constructor(ownerName) {
      super([craterBoundary()]);
      this.ownerName = ownerName ?? "unknown";
    }

    /**
     * Live: what a kill leaves on this room's floor lasts 18,000 ticks, tradeable or not, a scroll box too
     * (rsprox_transcripts/234/00787.txt t4852). What a player drops by hand is {@link onItemDropPolicy}'s.
     */
    groundItemDespawnDelay() { return 18_000; }

    destroy() {
      if (this.isDestroyed?.() === true) {
        return;
      }
      const addQueue = core.World.getAddNPCQueue();
      const removeQueue = core.World.getRemoveNPCQueue();
      for (const entity of this.entities) {
        if (!entity?.isNpc?.() || !entity?.getAsNpc) {
          continue;
        }
        const npc = entity.getAsNpc();
        Specials.endFight(npc);
        for (let index = addQueue.indexOf(npc); index !== -1; index = addQueue.indexOf(npc)) {
          addQueue.splice(index, 1);
        }
        if (npc.isRegistered?.() && !removeQueue.includes(npc)) {
          removeQueue.push(npc);
        }
      }
      super.destroy();
    }

    /** Per tick, players in the crater only: what the Combat Achievements watch. */
    process(mobile) {
      if (mobile?.isPlayer?.()) CombatAchievements.tick(mobile.getAsPlayer());
    }

    postLeave(mobile, logout) {
      if (mobile?.isPlayer?.()) {
        CombatAchievements.left(mobile.getAsPlayer());
        destroyArea(mobile.getAsPlayer());
      }
      super.postLeave(mobile, logout);
    }

    /** Multi-way: fighters must switch to the zombified spawn while under attack. */
    isMulti() {
      return true;
    }
  }
  VorkathPrivateArea = VorkathArea;
}

function areaOf(player) {
  const area = player.getAttribute?.(ATTR_AREA);
  return area instanceof VorkathPrivateArea && area.isDestroyed?.() !== true ? area : null;
}

function clearArea(player, sourceArea) {
  if (!player) return;
  const assigned = player.getAttribute?.(ATTR_AREA);
  if (sourceArea == null || assigned === sourceArea || assigned?.isDestroyed?.() === true) {
    player.setAttribute?.(ATTR_AREA, null);
  }
}

function destroyArea(player) {
  Hud.dropFor(player);
  const area = player.getAttribute?.(ATTR_AREA);
  clearArea(player, area);
  if (area instanceof VorkathPrivateArea && area.isDestroyed?.() !== true) {
    area.destroy();
  }
}

function moveIntoArea(player, area) {
  const currentArea = player.getArea?.();
  if (currentArea && currentArea !== area) {
    currentArea.leave(player, false);
    currentArea.postLeave(player, false);
  }
  if (player.getArea?.() !== area) {
    area.enter(player);
  }
}

function ensureSleeper(area) {
  if (!area || area.isDestroyed?.() === true) return;
  const awake = (area.entities ?? []).some((entity) => {
    if (!entity?.isNpc?.() || !entity?.getAsNpc) return false;
    const id = entity.getAsNpc().getId?.();
    return id === Shared.SLEEPING_ID || id === Shared.WAKING_ID || Shared.isAwakeId(id);
  });
  if (awake) return;
  // Registered at once, not through the add queue: the player who has just entered no longer sees
  // the world's 8058, and live adds the instance's 8059 on that same tick (no tick without her).
  const [x, y, z] = Shared.SPAWN_TILE;
  const sleeper = api.spawnNpc({ id: Shared.SLEEPING_ID, x, y, z, wanderRadius: 0 });
  if (!sleeper) return;
  // The crater brings her back (here, as soon as she is gone, as captured); her own respawn
  // timer would add a second one.
  sleeper.__skipDefaultRespawn = true;
  sleeper.__vorkathCrater = area;
  area.add(sleeper);
}

/** The Vorkath seen from outside the crater (live: 8058, facing south, never moving). */
function spawnOutsideView() {
  const [x, y, z] = Shared.SPAWN_TILE;
  const npc = api.spawnNpc({ id: Shared.WAKING_ID, x, y, z, wanderRadius: 0 });
  if (!npc) return;
  npc.__skipDefaultRespawn = true;
  npc.getMovementQueue?.().setBlockMovement?.(true);
  npc.setFace?.(core.Direction.SOUTH);
}

/**
 * Logging back in inside the crater: the instance went with the logout, so the player comes back
 * outside the rocks, not into a new one (live, seen in game).
 */
function leaveOnLogin({ player }) {
  if (!player || !insideCrater(player.getLocation?.())) return;
  player.moveTo(new core.Location(OUTSIDE_TILE[0], OUTSIDE_TILE[1], OUTSIDE_TILE[2]));
}

function enterCrater({ player }) {
  if (!player) return;
  if (!insideCrater(player.getLocation?.())) {
    destroyArea(player);
    return;
  }
  if (!canEnter(player)) {
    destroyArea(player);
    player.sendMessage(ACCESS_MESSAGE);
    player.moveTo(new core.Location(2272, 4053, 0));
    return;
  }
  let area = areaOf(player);
  if (!area) {
    area = new VorkathPrivateArea(player.getUsername?.());
    player.setAttribute?.(ATTR_AREA, area);
  }
  moveIntoArea(player, area);
  ensureSleeper(area);
}

function leaveWorld({ player }) {
  if (!player) return;
  destroyArea(player);
}

/** Wiki "Guardian (Raging Echoes League)": the horn may enter, the guardian cannot be summoned there. */
function refuseGuardian(request) {
  if (insideCrater(request.player?.getLocation?.())) request.refused = true;
}

/** What a player drops by hand in the crater lies the ordinary 300 ticks (no live drop is recorded there: ours, as it was before); a stack with its own lifetime keeps it. */
function onItemDropPolicy(event) {
  if (!VorkathPrivateArea || !(event.player?.getPrivateArea?.() instanceof VorkathPrivateArea)) return;
  if (event.ground?.despawnDelay != null) return;
  event.ground = { ...event.ground, despawnDelay: 300 };
}

function attach(pluginApi) {
  api = pluginApi;
  pluginApi.onItemDropPolicy(onItemDropPolicy);
  core = pluginApi.core;
  defineAreaClass();
  pluginApi.onServerStartup(spawnOutsideView);
  pluginApi.onPlayerLogin(leaveOnLogin);
  pluginApi.onPlayerProcess(enterCrater);
  pluginApi.onPlayerLogout(leaveWorld);
  pluginApi.onPlayerDisconnect(leaveWorld);
}

module.exports = {
  CRATER,
  attach,
  OUTSIDE_TILE,
  insideCrater,
  refuseGuardian,
  canEnter,
  areaOf,
  ensureSleeper,
  destroyArea,
  onItemDropPolicy,
  _test: { insideCrater, canEnter, spawnOutsideView, leaveOnLogin, getAreaClass: () => VorkathPrivateArea },
};
