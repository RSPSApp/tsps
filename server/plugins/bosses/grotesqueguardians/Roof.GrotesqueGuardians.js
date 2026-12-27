/**
 * The Slayer Tower roof (Wiki: Grotesque Guardians/Strategies), a private copy per player
 * (the engine's PrivateArea pattern, as Vorkath's crater). The entrance, bell and exit follow
 * rsprox recordings of the roof (the PR #976 review):
 * - the Roof Entrance on the tower's top floor is locked until a brittle key (slayer_roof_key) is
 *   used on it - absorbed by the gateway, which stays open for good (varbit gargboss_unlocked_roof);
 * - it refuses a player whose items the magical chest still holds (Retrieval.GrotesqueGuardians.js);
 * - going through needs a gargoyle or Guardians task; the passageway takes the player up with a
 *   fade, arriving 5 ticks after the click;
 * - ringing the Cloister Bell (Ring / Quick-start): the player strikes it, the bell swings with its
 *   sound, and the Guardians wake (Bell.GrotesqueGuardians.js); ringing again mid-fight:
 *   "Concentrate on your fight!";
 * - the Roof Exit (Escape / Quick-escape) takes the player down with a fade, 3 ticks after the
 *   click; a teleport, death or logging out ends the copy, and a player logging out on the roof
 *   comes back by the entrance;
 * - weapons: Dusk only takes melee, Dawn takes ranged, magic or a halberd's melee; neither can be
 *   hurt while the fight says so (Fight.GrotesqueGuardians.js);
 * - left idle (no fight) for five minutes the copy closes: warned with a minute and 30 seconds
 *   left, then "The instance has closed." and back to the tower's top floor; the timer runs from
 *   arriving or the statues going back after a kill, and the bell stops it (Wiki; rsprox
 *   227/910264, 910266).
 */
const { onTheWay } = require("../../world/Landing");
const Common = require("./Common.GrotesqueGuardians");
const Bell = require("./Bell.GrotesqueGuardians");
const CombatAchievements = require("./CombatAchievements.GrotesqueGuardians");
const { Fight } = require("./Fight.GrotesqueGuardians");
const { EchoFight, BOSS: ECHO_BOSS } = require("./EchoFight.GrotesqueGuardians");

const ROOF_ATTRIBUTE = "grotesque-guardians:roof";

let RoofClass = null;

class Roof {
  constructor(player, echo = null) {
    this.player = player;
    this.echo = echo;
    const [minX, maxX, minY, maxY] = Common.data.roof.floor;
    this.floor = { minX, maxX, minY, maxY };
    this.area = new RoofClass(this);
    this.fight = null;
    this.dusk = null;
    this.dawn = null;
    /** An Echo roof's bell, in its no-op form for the whole visit. */
    this.bell = null;
    /** The bell rung, the fight not begun yet. */
    this.waking = false;
    /** The fight's music, which Ring starts before the fight. */
    this.tempest = false;
    /** The cycle from which the Guardians go for the player. */
    this.engageAt = -1;
    this.dawnHeld = false;
    this.startedAt = -1;
    /** The fight Dusk was finished in, until his death has played (Kills). */
    this.finished = null;
    /** Kills this visit, and those in a row up to now with Perfect Grotesque Guardians (CombatAchievements). */
    this.kills = 0;
    this.perfectInARow = 0;
    this.idle();
  }

  /** The inactivity timer starts (again) now. */
  idle() {
    this.idleSince = Common.core.World.getProcessCycle();
    this.warned = 0;
  }

  /** No fight: the inactivity warnings, then the copy closes. */
  tickIdle() {
    if (this.waking || this.idleSince === null) return;
    const { warnings, closeTicks } = Common.data.inactivity;
    const elapsed = Common.core.World.getProcessCycle() - this.idleSince;
    if (elapsed >= closeTicks) {
      const player = this.player;
      this.idleSince = null;
      Common.box(player, Common.message("closed"));
      player.moveTo(Common.toLocation(Common.data.roof.outside));
      leaveRoof(player);
      return;
    }
    while (this.warned < warnings.length && elapsed >= warnings[this.warned][0]) {
      this.player.sendMessage(Common.message(warnings[this.warned][1]));
      this.warned += 1;
    }
  }

  /** Whether a tile is on the walkable roof (where hazards can fall). */
  contains(location) {
    const { minX, maxX, minY, maxY } = this.floor;
    const x = location.getX();
    const y = location.getY();
    return location.getZ() === 0 && x >= minX && x <= maxX && y >= minY && y <= maxY;
  }

  players() {
    return this.player.isRegistered?.() !== false && this.area.getPlayers().includes(this.player) ? [this.player] : [];
  }

  /** A Guardian on this roof; an Echo roof dresses it as `role`'s Echo form (EchoBosses). */
  spawn(id, tile, role, timeFromNow = false) {
    const { NPC, World } = Common.core;
    const npc = NPC.create(id, Common.toLocation(tile));
    npc.__skipDefaultRespawn = true;
    npc.__ggRoof = this;
    npc.setFlag?.("combat:no-regen");
    npc.getMovementCoordinator?.().setRadius?.(10);
    this.area.add(npc);
    World.getAddNPCQueue().push(npc);
    if (this.echo) this.dressEcho(npc, role, timeFromNow);
    return npc;
  }

  /** An Echo roof's Guardian takes the Echo form of `role` (EchoBosses); `timeFromNow` starts the encounter's time. */
  dressEcho(npc, role, timeFromNow = false) {
    if (npc.__ggRole === role) return;
    const request = { player: this.player, boss: ECHO_BOSS, role, npc, token: this.echo.token, configured: false, timeFromNow };
    Common.api.emitCustomEvent("echo-boss:configure", request);
    if (!request.configured) throw new Error(`Echo Guardians: ${role} could not be configured`);
    npc.__ggRole = role;
  }

  /** The statues gone, both Guardians in their place. */
  bringGuardians(duskTile, dawnTile) {
    const { ids } = Common;
    const sender = this.player.getPacketSender();
    sender.sendVarbit(ids.varbits.duskStatueHidden, 1);
    sender.sendVarbit(ids.varbits.dawnStatueHidden, 1);
    this.dusk = this.spawn(ids.npcs.duskPhase1, duskTile, "dusk");
    this.dawn = this.spawn(ids.npcs.dawnPhase1, dawnTile, "dawn");
  }

  /** Quick-start: both where their statues stood, looking to the player's tile. */
  standGuardians() {
    const { data, core } = Common;
    this.bringGuardians(data.roof.dusk, data.roof.dawn);
    this.dusk.setFace?.(core.Direction[data.bell.quick.duskFace]);
    this.dawn.setFace?.(core.Direction[data.bell.quick.dawnFace]);
    for (const npc of [this.dusk, this.dawn]) npc.faceTile?.(this.player.getLocation());
  }

  /** Ring: both beyond their plinths, in the forms they come in as until they have landed (formGuardians). */
  perchGuardians() {
    const { arena } = Common.data.echo;
    this.bringGuardians(arena.dndSpawn, arena.dawnSpawn);
    this.dusk.setNpcTransformationId(Common.echoIds.npcs.dndSpawn);
    this.dawn.setNpcTransformationId(Common.echoIds.npcs.dawnSpawn);
    Bell.perch(this.dusk, false, false);
    Bell.perch(this.dawn, true, false);
  }

  formGuardians() {
    this.dusk.setNpcTransformationId(Common.ids.npcs.duskPhase1);
    this.dawn.setNpcTransformationId(Common.ids.npcs.dawnPhase1);
  }

  /** The fight starts, the Guardians going for the player as `opening` has it (data.bell's quick or ring). */
  start(opening) {
    if (this.echo) return;
    const now = Common.core.World.getProcessCycle();
    this.waking = false;
    this.fight = new Fight(this, this.dusk, this.dawn);
    this.startedAt = now;
    this.idleSince = null;
    this.engageAt = now + (opening === Common.data.bell.quick ? opening.turnTicks : 0);
    // Not a step of her own until she has the player to go for.
    this.dawnHeld = this.engageAt > now;
    this.dawn.getMovementQueue?.().setBlockMovement?.(this.dawnHeld);
    this.dawn.getCombat().setAttackDelay(opening.dawnAttackTicks);
    this.dusk.getCombat().setAttackDelay(opening.duskWalkTicks);
    this.fight.duskWalks = opening.duskWalkTicks;
    this.fight.holdDusk();
  }

  fighting() {
    return Boolean(this.fight && !this.fight.stopped);
  }

  /**
   * The Echo: Dusk (Echo) is waiting in the roof's middle as the player arrives, with no bell to
   * ring (its no-op form), and the fight runs from that tick (EchoFight.GrotesqueGuardians.js).
   */
  startEcho() {
    const { GameObject, ObjectManager } = Common.core;
    const { arena } = Common.data.echo;
    const [bx, by] = arena.bell;
    this.bell = new GameObject(Common.echoIds.locs.bell, Common.toLocation([bx, by, 0]), arena.bellShape, arena.bellRotation, this.area);
    ObjectManager.register(this.bell, true);
    this.dusk = this.spawn(Common.echoIds.npcs.dusk, arena.dusk, "dusk", true);
    this.dusk.setFaceAngle?.(arena.duskFaceAngle);
    this.dusk.getMovementQueue?.().setBlockMovement?.(true);
    this.fight = new EchoFight(this, this.dusk);
    this.startedAt = Common.core.World.getProcessCycle();
    this.idleSince = null;
  }

  /**
   * A dying Echo gargoyle in its Echo death form (the death stubs' models, as live sends them);
   * a refusal leaves its last look rather than stopping the death.
   */
  redressEcho(npc, role) {
    if (!this.echo?.token || !npc) return;
    const request = { player: this.player, boss: ECHO_BOSS, role, npc, token: this.echo.token, configured: false };
    Common.api.emitCustomEvent("echo-boss:configure", request);
    if (request.configured) npc.__ggRole = role;
  }

  /** Every Guardian of this roof's fight, alive or dying. */
  guardians() {
    return [this.dusk, this.dawn, this.fight?.dawn, this.fight?.dnd].filter((npc, index, all) => npc && all.indexOf(npc) === index);
  }

  /** One Guardian out of the world (an Echo gargoyle that died with Dusk). */
  removeNpc(npc) {
    const addQueue = Common.core.World.getAddNPCQueue();
    const removeQueue = Common.core.World.getRemoveNPCQueue();
    for (let index = addQueue.indexOf(npc); index !== -1; index = addQueue.indexOf(npc)) addQueue.splice(index, 1);
    if (npc.isRegistered?.() && !removeQueue.includes(npc)) removeQueue.push(npc);
    this.area.detach?.(npc);
  }

  /**
   * The Echo encounter complete, 7 ticks after Dusk's death: EchoBosses' kill count, time and Echo
   * equipment, then, once it has accepted the completion, the Guardians' normal loot on his middle
   * tile; the statues come back. `leaving`: the player is on the way out and the roof about to close, so all of it goes
   * to the way up, or waits for the next login of one who leaves the world (NpcDrops' `exit`; ours).
   */
  completeEcho(fight, leaving = false) {
    if (this.fight !== fight || !this.dusk) return;
    const token = this.echo?.token;
    const dusk = this.dusk;
    // His middle tile: half his size in from his south-west corner.
    const half = Math.floor(Math.max(1, dusk.getSize?.() ?? 1) / 2);
    const location = dusk.getLocation().transform(half, half);
    const where = leaving ? { area: this.area, exit: Common.toLocation(Common.data.roof.outside) } : {};
    if (token) {
      // Timed to his death, as the fight's duration is.
      const completion = { player: this.player, boss: ECHO_BOSS, token, npcs: this.guardians(), location, ...where, endedAt: fight.downCycle,
        completed: false };
      Common.api.emitCustomEvent("echo-boss:completed", completion);
      // The Guardians' table only for a completion the Echo service accepted (not a player who
      // died, or whose encounter ended, in the ticks before it).
      if (completion.completed) {
        CombatAchievements.timed(this.player, fight.downCycle - this.startedAt);
        require("./Kills.GrotesqueGuardians").rollDrops(this.player, dusk, [], { location, ...where });
      }
      // Done with: the orb's next Yes claims a new encounter.
      Common.api.emitCustomEvent("echo-boss:release", { player: this.player, token });
      this.echo.token = null;
    }
    this.clearGuardians();
  }

  /** Both Guardians gone and the statues back (a refused bell, or after the kill). */
  clearGuardians() {
    const addQueue = Common.core.World.getAddNPCQueue();
    const removeQueue = Common.core.World.getRemoveNPCQueue();
    for (const npc of this.guardians()) {
      // Spawned this tick (a refused bell): still waiting to be added.
      for (let index = addQueue.indexOf(npc); index !== -1; index = addQueue.indexOf(npc)) addQueue.splice(index, 1);
      if (npc.isRegistered?.() && !removeQueue.includes(npc)) removeQueue.push(npc);
      this.area.detach?.(npc);
    }
    this.dusk = null;
    this.dawn = null;
    this.reset();
  }

  /** After the kill: the statues back on their plinths, ready for the bell. */
  reset() {
    this.fight?.stop();
    this.fight = null;
    this.tempest = false;
    this.idle();
    const sender = this.player.getPacketSender();
    sender.sendVarbit(Common.ids.varbits.duskStatueHidden, 0);
    sender.sendVarbit(Common.ids.varbits.dawnStatueHidden, 0);
  }

  destroy() {
    // Dusk (Echo) already down: leaving during his death still completes the encounter.
    if (this.fight instanceof EchoFight && this.fight.over) this.completeEcho(this.fight, true);
    this.fight?.stop();
    this.fight = null;
    this.waking = false;
    Bell.release(this);
    if (this.bell) Common.core.ObjectManager.deregister(this.bell, true);
    this.bell = null;
    if (this.echo?.token) Common.api.emitCustomEvent("echo-boss:release", { player: this.player, token: this.echo.token });
    this.area.destroy();
  }
}

function defineAreaClass() {
  const { PrivateArea, Boundary } = Common.core;
  RoofClass = class GuardiansRoof extends PrivateArea {
    constructor(roof) {
      const [minX, maxX, minY, maxY] = Common.data.roof.bounds;
      super([new Boundary(minX, maxX, minY, maxY, 0)]);
      this.roof = roof;
    }

    getName() {
      return "Grotesque Guardians";
    }

    /** Tempest from the Guardians waking until the statues are back after the kill; silence otherwise. */
    getMusicTrack() {
      return this.roof.fight || this.roof.tempest ? Common.data.music.fight : Common.core.Music.SILENCE_TRACK;
    }

    destroy() {
      if (this.isDestroyed?.() === true) return;
      const addQueue = Common.core.World.getAddNPCQueue();
      const removeQueue = Common.core.World.getRemoveNPCQueue();
      for (const entity of this.entities ?? []) {
        if (!entity?.isNpc?.()) continue;
        const npc = entity.getAsNpc();
        for (let index = addQueue.indexOf(npc); index !== -1; index = addQueue.indexOf(npc)) addQueue.splice(index, 1);
        if (npc.isRegistered?.() && !removeQueue.includes(npc)) removeQueue.push(npc);
      }
      super.destroy();
    }

    process(mobile) {
      const roof = this.roof;
      // The fight runs on the player's tick: an idle NPC isn't processed until something wakes it.
      if (mobile !== roof.player) return;
      if (!roof.fighting()) {
        roof.tickIdle();
        return;
      }
      const players = roof.players();
      // The Echo gargoyles attack on the fight's own tick, not the combat engine's.
      if (roof.echo) {
        roof.fight.tick(players);
        return;
      }
      const engaged = Common.core.World.getProcessCycle() >= roof.engageAt;
      if (engaged && roof.dawnHeld) {
        roof.dawnHeld = false;
        roof.dawn?.getMovementQueue?.().setBlockMovement?.(false);
      }
      for (const guardian of engaged ? [roof.dusk, roof.dawn] : []) {
        // Dawn in the sky (phase 2) doesn't chase the player round the roof.
        if (guardian === roof.dawn && roof.fight.phase === 2) continue;
        if (guardian && players[0] && guardian.getHitpoints() > 0 && guardian.getCombat().getTarget() !== players[0]) guardian.getCombat().attack(players[0]);
      }
      roof.fight.tick(players);
    }

    postLeave(mobile, logout) {
      if (mobile?.isPlayer?.() && mobile === this.roof.player) {
        if (logout) mobile.moveTo(Common.toLocation(Common.data.roof.outside));
        leaveRoof(mobile);
      }
      super.postLeave(mobile, logout);
    }

    canTeleport(player) {
      return Bell.isHeld(player) ? false : null;
    }

    isMulti() {
      return true;
    }
  };
}

function roofOf(player) {
  const roof = player.getAttribute?.(ROOF_ATTRIBUTE);
  return roof instanceof Roof && roof.area.isDestroyed?.() !== true ? roof : null;
}

function leaveRoof(player) {
  const roof = player.getAttribute?.(ROOF_ATTRIBUTE);
  player.setAttribute?.(ROOF_ATTRIBUTE, null);
  if (roof instanceof Roof) roof.destroy();
}

/**
 * The travel up or down: a message box, the screen fading out, the move `ticks` after the click,
 * and the fade back. The player can't walk off meanwhile.
 */
function travel(player, ticks, messageKey, move) {
  const movement = player.getMovementQueue?.();
  movement?.setBlockMovement?.(true)?.reset?.();
  Common.box(player, Common.message(messageKey));
  const onWay = onTheWay(player);
  Common.later(Math.max(1, ticks - 2), () => Common.fade(player, true));
  Common.later(ticks, () => {
    movement?.setBlockMovement?.(false);
    if (!player.isRegistered?.()) return;
    if (onWay()) move();
    Common.fade(player, false);
    Common.later(2, () => Common.closeFade(player));
  });
}

function goUp(player, echo = null) {
  leaveRoof(player);
  const roof = new Roof(player, echo);
  player.setAttribute(ROOF_ATTRIBUTE, roof);
  player.moveTo(Common.toLocation(Common.data.roof.arrive));
  const current = player.getArea?.();
  if (current && current !== roof.area) current.leave(player, false);
  roof.area.enter(player);
  if (echo) {
    try {
      roof.startEcho();
    } catch (error) {
      Common.api.log?.(`Echo Guardians could not start: ${error.message}`);
      player.moveTo(Common.toLocation(Common.data.roof.outside));
      leaveRoof(player);
      player.sendMessage(Common.message("echoFailed"));
      return null;
    }
  }
  return roof;
}

// --- The tower's top floor

function unlocked(player) {
  return player.getAttribute(Common.UNLOCKED_ATTRIBUTE) === true;
}

function sendUnlocked(player) {
  player.getPacketSender().sendVarbit(Common.ids.varbits.unlocked, unlocked(player) ? 1 : 0);
}

/** The Roof Entrance: locked until the key is used on it; then up, for a player on task. */
function entrance({ player, objectId }) {
  if (objectId !== Common.ids.locs.entrance) return false;
  if (!unlocked(player)) { player.sendMessage(Common.message("locked")); return true; }
  if (require("./Retrieval.GrotesqueGuardians").held(player)) { Common.box(player, Common.message("chestHolds")); return true; }
  // A league character carrying the echo orb is asked first ("echo-boss:entry"); its No comes later, so it asks again.
  const entry = { player, boss: "grotesque-guardians", enter: () => mayGoUp(player) && travel(player, Common.data.travel.upTicks, "goUp", () => goUp(player)), handled: false };
  Common.api.emitCustomEvent("echo-boss:entry", entry);
  if (!entry.handled) entry.enter();
  return true;
}

/** Whether the entrance lets this player up now: unlocked and on task, else the refusal. */
function mayGoUp(player) {
  if (!unlocked(player)) {
    player.sendMessage(Common.message("locked"));
    return false;
  }
  if (!Common.onTask(player)) {
    Common.box(player, Common.message("noTask"));
    return false;
  }
  return true;
}

/** The brittle key used on the Roof Entrance: absorbed by the gateway, which opens for good. */
function keyOnEntrance(event) {
  const { player } = event;
  const key = Common.ids.items.key;
  if (event.objectId !== Common.ids.locs.entrance || event.itemId !== key) return;
  event.handled = true;
  if (unlocked(player)) return;
  player.getInventory().deleteNumber(key, 1);
  player.setAttribute(Common.UNLOCKED_ATTRIBUTE, true);
  sendUnlocked(player);
  Common.box(player, Common.message("unlocked"), key);
}

// --- The roof

/**
 * The Cloister Bell: the player strikes it, the bell swings (a loc animation) with its sound, and
 * the Guardians wake, with their entrance for Ring and without it for Quick-start.
 */
function ringBell({ player, objectId, object, option }) {
  if (!Common.ids.locs.bell.includes(objectId)) return false;
  const roof = roofOf(player);
  if (!roof) return true;
  // An Echo visit's bell does nothing: a new Echo starts from the entrance.
  if (roof.echo) return true;
  if (roof.fighting()) {
    player.sendMessage(Common.message("concentrate"));
    return true;
  }
  if (roof.waking) return true;
  const { Animation } = Common.core;
  const { ids, data } = Common;
  const sender = player.getPacketSender();
  player.performAnimation?.(new Animation(ids.seqs.ringBell));
  if (object) sender.sendObjectAnimation(object, new Animation(ids.seqs.bell));
  sender.sendSound(data.bell.sound, 1, data.bell.soundDelay);
  // A real click's option comes lower-cased.
  Bell.wake(roof, option?.toLowerCase() === "quick-start");
  return true;
}

function escape({ player, objectId }) {
  if (objectId !== Common.ids.locs.exit || !roofOf(player)) return false;
  travel(player, Common.data.travel.downTicks, "goDown", () => {
    if (!roofOf(player)) return;
    player.moveTo(Common.toLocation(Common.data.roof.outside));
    leaveRoof(player);
  });
  return true;
}

// --- Hits

function isHalberd(player) {
  const { WeaponInterfaces } = Common.core;
  return Boolean(WeaponInterfaces) && player.getWeapon?.() === WeaponInterfaces.HALBERD;
}

/**
 * A hit being rolled at a guardian. Dusk: melee only; Dawn: ranged, magic or a halberd; neither while
 * protected. Echo gargoyles take every style (Wiki); only Dawn stays out of plain melee's reach.
 */
function guardianImmune(event) {
  const { npc, attacker, combatType } = event;
  const dusk = Common.isDusk(npc);
  if (!dusk && !Common.isDawn(npc)) return;
  const fight = npc.__ggFight;
  const echo = fight instanceof EchoFight;
  const player = attacker?.isPlayer?.() ? attacker.getAsPlayer() : null;
  const melee = combatType === Common.core.CombatType.MELEE;
  const sheltered = !fight || !fight.vulnerable(npc);
  // The eldritch nightmare staff's special does no more than its melee without an autocast spell (Wiki).
  const staysLow = melee || event.hit.getCombatMethod?.()?.reachesFlyers?.(player) === false;
  const outOfReach = player && staysLow && (echo ? npc === fight.dawn : !dusk) && !isHalberd(player);
  const armoured = player && !echo && dusk && !melee;
  if (!sheltered && !outOfReach && !armoured) return;
  event.immune = true;
  // Told as the attack is made. Protected, his wing takes any style (rsprox_transcripts/228/02217.txt, a bow).
  if (player && dusk && !echo && !event.hit.isStatusDamage?.()) player.sendMessage(Common.message(sheltered ? "wing" : "immuneRanged"));
}

/** `onCanAttack`: Dawn on her way up is out of the fight. */
function flownOff(event) {
  const fight = event.target?.__ggFight;
  if (!fight || fight instanceof EchoFight || event.target !== fight.dawn || fight.phase !== 2) return;
  event.allow = false;
  event.response = "INVALID_TARGET";
}

/** A hit landing: one rolled before its guardian was protected lands, as on Dawn already flying up (228/02202.txt). */
function guardianHit({ npc, hit }) {
  const dusk = Common.isDusk(npc);
  const dawn = Common.isDawn(npc);
  if ((!dusk && !dawn) || hit.getBlockedDamage?.() !== undefined) return;
  const fight = npc.__ggFight;
  const parts = hit.getHits?.() ?? [];
  const echo = fight instanceof EchoFight;
  if (!fight || (echo && !fight.vulnerable(npc))) {
    for (const part of parts) part.setDamage(0);
    hit.updateTotalDamage?.();
  }
  if (!fight || echo) return;
  // A hit stops at the phase's threshold: Dawn flies up, or Dusk turns defensive, at 225.
  const floor = (dawn && fight.phase === 1) || (dusk && fight.phase === 2) ? fight.phaseThreshold(npc) : 0;
  if (floor <= 0) return;
  let over = parts.reduce((sum, part) => sum + part.getDamage(), 0) - Math.max(0, npc.getHitpoints() - floor);
  for (const part of [...parts].reverse()) {
    if (over <= 0) break;
    const cut = Math.min(over, part.getDamage());
    part.setDamage(part.getDamage() - cut);
    over -= cut;
  }
  hit.updateTotalDamage?.();
}

function onRoof(location) {
  const [minX, maxX, minY, maxY] = Common.data.roof.bounds;
  const x = location.getX?.() ?? location.x;
  const y = location.getY?.() ?? location.y;
  return x >= minX && x <= maxX && y >= minY && y <= maxY;
}

/** The world's own Dusk on the roof stays out: each player gets theirs. */
function blockWorldSpawn(event) {
  if (!Common.isDusk({ getId: () => event.npcId }) || !event.location) return;
  if (onRoof(event.location)) event.allow = false;
}

function leaveWorld({ player }) {
  if (roofOf(player)) player.moveTo(Common.toLocation(Common.data.roof.outside));
  leaveRoof(player);
}

function onLogin({ player }) {
  sendUnlocked(player);
  // Saved up here by a server stop: their roof is gone, and its exit with it.
  if (!roofOf(player) && onRoof(player.getLocation())) player.moveTo(Common.toLocation(Common.data.roof.outside));
}

/** The magical chest keeps a death's items (Retrieval.GrotesqueGuardians.js); kept ones that don't fit lie by the roof entrance (ours). */
function graveOutside(request) {
  if (!roofOf(request.player)) return;
  const [x, y, z = 0] = Common.data.roof.outside;
  request.tile = { x, y, z };
}

function attach(api) {
  defineAreaClass();
  Bell.attach(api);
  api.persistAttribute(Common.UNLOCKED_ATTRIBUTE, false);
  api.onObjectInteraction("Roof Entrance", { Unlock: entrance, "Go-through": entrance });
  api.onItemOnObject(keyOnEntrance);
  api.onObjectInteraction("The Cloister Bell", { Ring: ringBell, "Quick-start": ringBell });
  api.onObjectInteraction("Roof Exit", { Escape: escape, "Quick-escape": escape });
  api.onNpcImmune([...Common.duskForms(), ...Common.dawnForms(), ...Object.values(Common.echoIds.npcs)], guardianImmune);
  api.onCanAttack(flownOff);
  api.onNpcHitModify(guardianHit);
  api.onCanSpawnNpc(blockWorldSpawn);
  api.onCustomEvent("gravestones:grave-location", graveOutside);
  api.onPlayerLogin(onLogin);
  api.onPlayerLogout(leaveWorld);
  api.onPlayerDisconnect(leaveWorld);
}

module.exports = { attach, Roof, roofOf, goUp, leaveRoof, entrance, keyOnEntrance, ringBell, escape, guardianImmune, guardianHit, flownOff, blockWorldSpawn, isHalberd, ROOF_ATTRIBUTE };
