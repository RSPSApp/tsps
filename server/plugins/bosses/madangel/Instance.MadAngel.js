/**
 * The Mad Angel's cathedral, one per player, as captured: climbing the pew copies the 13x13-chunk
 * scene around Ardeaglais into an instance (every plane, unturned) and puts the player in it,
 * with the angel dormant on its spot. Leaving by the pew, teleporting, dying or logging out ends
 * it; logging back in puts the player outside the pew.
 *
 * Fallen From Grace asks for its own variant (`madangel:instance-variant`): the quest's angel
 * (16311 waking, 16309 fighting, 16312 dead), or, once the quest's angel is dead but the quest
 * isn't finished (`defeated`), its corpse with the climbable pew as the way out.
 */
const Common = require("./Common.MadAngel");
const Achievements = require("./CombatAchievements.MadAngel");

const CHUNK = 8;
const PLANES = 4;

/** Per player: their cathedral while they are in it. */
const sessions = new Map();

let AreaClass = null;

function areaClass() {
  if (AreaClass) return AreaClass;
  const { TemplatedInstanceArea } = Common.core;
  AreaClass = class MadAngelCathedral extends TemplatedInstanceArea {
    constructor() {
      const { chunks } = Common.data.instance;
      super(chunks, chunks);
      this.session = null;
    }

    getName() {
      return "Ardeaglais";
    }

    allowSummonPet() {
      return false;
    }

    /** In the player's own turn, after their clicks: the prayer the fight's next smite compares. */
    process(mobile) {
      if (mobile.isPlayer?.() && this.session?.player === mobile.getAsPlayer()) this.session.fight?.samplePrayer();
    }

    /** The angel and its corpse go with it. */
    destroy() {
      if (this.isDestroyed()) return;
      for (const entity of [...this.entities]) {
        if (!entity.isNpc?.()) continue;
        this.detach(entity);
        Common.api.removeNpc(entity);
      }
      super.destroy();
    }

    /**
     * Leaving, teleporting, dying or logging out ends the cathedral. Logging out puts the player
     * back outside the pew before they're saved, so they never log in to a cathedral that's gone.
     */
    postLeave(mobile, logout) {
      const player = mobile.isPlayer?.() && this.session?.player === mobile.getAsPlayer() ? mobile.getAsPlayer() : null;
      if (player && logout) player.setLocation(Common.toLocation(Common.data.pew.outside));
      if (player) this.session.end();
      super.postLeave(mobile, logout);
    }
  };
  return AreaClass;
}

class Session {
  constructor(player, variant, defeated = false) {
    this.player = player;
    this.variant = variant;
    /** The quest's angel is already dead: its corpse lies there and nothing wakes. */
    this.defeated = variant === "quest" && defeated;
    this.npcs = variant === "quest" ? (Common.data.questNpcs ?? Common.data.npcs) : Common.data.npcs;
    this.area = new (areaClass())();
    this.area.session = this;
    const { sourceChunkX, sourceChunkY, chunks } = Common.data.instance;
    for (let plane = 0; plane < PLANES; plane++) {
      this.area.copySquare(chunks, sourceChunkX, sourceChunkY, plane, 0, 0, plane, 0);
    }
    this.boss = null;
    this.fight = null;
    this.ended = false;
    /** This visit, for the Combat Achievements: kills since the player came in, and when that was. */
    this.kills = 0;
    this.enteredCycle = 0;
  }

  /** As captured, the copy's broken pew is the way out (Exit, Quick-exit) rather than the way in. */
  placeExitPew() {
    this.placePew(Common.data.pew.exitId);
  }

  /**
   * As captured (Fallen From Grace, rsprox P2 tick 431): when the quest's angel dies the copy's
   * pew turns back into the climbable one (62250), which then takes the player straight out.
   */
  placeClimbPew() {
    this.placePew(Common.data.pew.climbId);
  }

  placePew(id) {
    const { GameObject, ObjectManager } = Common.core;
    const { pew } = Common.data;
    ObjectManager.register(new GameObject(id, this.tile(pew.tile), pew.exitShape, pew.exitRotation, this.area), true);
  }

  /** The instance's copy of a cathedral tile. */
  tile([x, y, z]) {
    const { sourceChunkX, sourceChunkY } = Common.data.instance;
    return this.area.tile(x - sourceChunkX * CHUNK, y - sourceChunkY * CHUNK, z ?? 0);
  }

  /** The cathedral tile an instance tile copies. */
  worldTile(location) {
    const { sourceChunkX, sourceChunkY } = Common.data.instance;
    return [location.getX() - this.area.getBaseX() + sourceChunkX * CHUNK, location.getY() - this.area.getBaseY() + sourceChunkY * CHUNK];
  }

  /** The dormant angel on its spot: the fighting angel, shown asleep until woken. */
  spawnAngel() {
    const { spawn } = Common.data;
    const at = this.tile(spawn.tile);
    const id = this.defeated ? this.npcs.dead : this.variant === "quest" ? this.npcs.dormant : this.npcs.fighting;
    const npc = Common.api.spawnNpc({ id, x: at.getX(), y: at.getY(), z: at.getZ(), owner: this.player, wanderRadius: 0, face: spawn.direction });
    if (!npc) return null;
    npc.__skipDefaultRespawn = true;
    npc.__madAngel = this;
    npc.setNpcTransformationId(this.defeated ? this.npcs.dead : this.npcs.dormant);
    this.area.add(npc);
    this.boss = npc;
    return npc;
  }

  end() {
    if (this.ended) return;
    this.ended = true;
    sessions.delete(this.player);
    this.fight?.hideHud(false);
    this.fight?.stop();
    this.player.setAttribute(Common.INSIDE_ATTRIBUTE, null);
    if (!this.area.isDestroyed()) this.area.destroy();
  }
}

const sessionOf = (player) => sessions.get(player) ?? null;

/**
 * Lets the owning quest answer whether this instance is its quest variant, and whether the
 * quest's angel is already dead (`defeated`).
 */
function instanceVariant(player) {
  const request = { player, variant: null, defeated: false };
  Common.api.emitCustomEvent?.("madangel:instance-variant", request);
  return { variant: request.variant === "quest" ? "quest" : "normal", defeated: request.defeated === true };
}

/** Starts the player's cathedral: the instance and the dormant angel, ready for the move in. */
function open(player) {
  sessionOf(player)?.end();
  const { variant, defeated } = instanceVariant(player);
  const session = new Session(player, variant, defeated);
  sessions.set(player, session);
  session.spawnAngel();
  return session;
}

/** Moves the player into their cathedral (the fade's landing tick). */
function enter(session) {
  const { pew } = Common.data;
  const { player } = session;
  session.area.enter(player);
  player.moveTo(session.tile(pew.inside));
  player.setPositionToFace(session.tile([...pew.insideFace, 0]));
  if (session.defeated) session.placeClimbPew();
  else session.placeExitPew();
  player.setAttribute(Common.INSIDE_ATTRIBUTE, true);
  Achievements.entered(session);
}

/** Moves the player back outside the pew; the area's postLeave ends the cathedral. */
function leave(player) {
  const { pew } = Common.data;
  player.moveTo(Common.toLocation(pew.outside));
  player.setPositionToFace(Common.toLocation([...pew.outsideFace, 0]));
  sessionOf(player)?.end();
}

/** A player saved inside (the server stopped, or they logged out there) comes back outside the pew. */
function recoverOnLogin({ player }) {
  if (!player.getAttribute(Common.INSIDE_ATTRIBUTE) || sessionOf(player)) return;
  player.setAttribute(Common.INSIDE_ATTRIBUTE, null);
  player.moveTo(Common.toLocation(Common.data.pew.outside));
}

/** A death leaves the grave outside the pew (Wiki, Instance: "outside instance entrance"). */
function graveOutside(request) {
  if (!sessionOf(request.player)) return;
  const [x, y, z = 0] = Common.data.pew.outside;
  request.tile = { x, y, z };
}

function attachInstance(api) {
  api.persistAttribute(Common.INSIDE_ATTRIBUTE, undefined, { boundToPlace: true });
  api.onPlayerLogin(recoverOnLogin);
  api.onCustomEvent("gravestones:grave-location", graveOutside);
}

module.exports = { attachInstance, open, enter, leave, sessionOf };
