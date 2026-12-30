"use strict";

/**
 * The Gnome Ball pitch at the Tree Gnome Stronghold
 * (https://oldschool.runescape.wiki/w/Gnome_Ball).
 *
 * Sessions live here; Referee.GnomeBall.js hands the ball over through `beginGame`.
 * The Wiki's three mechanics:
 * - Shoot: d = min(distance to the goal, 11); low = 48 - 2d, high = 278 - 3d;
 *   P = (round(low * (99 - Ranged) / 98 + high * (Ranged - 1) / 98) + 1) / 256,
 *   clamped to 0-1 (Wiki Module:Skilling_success_chart). A goal scores a point
 *   and gives 4/5/6/7 XP in Ranged and Agility on goals 1-4 and 30 XP on goal 5 (that 30
 *   carries the 25-XP win bonus; 52 XP per skill per won game). The fifth goal resets the
 *   score. Hit or miss, the ball is lost and a new one must be asked from the referee.
 * - Tackle: a successful player tackle knocks a baller out for a few seconds;
 *   P = lerp(31/256, 201/256, (Agility - 1) / 98), or 221/256 against a yellow or orange baller holding the
 *   ball. A successful tackle transfers the held ball back to the player.
 *   A baller that tackles the carrier deals damage (the Wiki says 1-2; the capture shows 1)
 *   and takes the ball. Ballers chase carriers within eight tiles and check for a tackle
 *   every two ticks on contact. The chosen roll is 50% at level 1 falling to 20% at 99.
 *   Checks pause after a Shoot click, so a shot
 *   cannot be pre-empted by the tackle that the shot itself triggered.
 * - Pass: wingers catch the ball, hold it a few seconds, then throw it back.
 *
 * Dropping a gnome ball never puts one on the floor: it "magically returns to the ref".
 *
 * From RSProx (rev 234 Grid Master unless noted):
 * - Through the gate, the weapon and shield go to the inventory and the Gnome Ball HUD (139)
 *   opens in the overlay slot; it closes on leaving the pitch.
 * - Normal worlds, revision 243: rsprox.com 36efc1fd t1990-1994 and 2371751f t1348-1352
 *   show a four-tile goal. The latter also misses at t1314-1318. Both release at cycle 41.
 *   Only the goal has sound 1575 at release and jingle 3 on arrival.
 * - Tackle: 778 and sound 1571 with the baller going down (203) on a hit, 780 and 1572 with
 *   the baller dodging (204) on a miss; no message. A baller already down answers "That gnome
 *   is being tackled.". A baller tackling the carrier plays 210, the player falls (779,
 *   sounds 1574 and 518) and takes 1 damage.
 */

const { staying } = require("../../world/Landing");
const { settleAtShutdown } = require("../../quests/QuestShutdown");

const BALLER_NAME = "Gnome baller";
const WINGER_NAME = "Gnome winger";
const BUSY = 12393;
const GOAL_NAME = "Gnome goal";
const GNOMEBALL = 751; // ItemIdentifiers.GNOMEBALL
const PITCH = { minX: 2383, maxX: 2408, minY: 3481, maxY: 3496, plane: 0 };
// shortcut: throws reach across the pitch, narrow this if live captures establish a shorter range.
const PITCH_THROW_RANGE = Math.max(PITCH.maxX - PITCH.minX, PITCH.maxY - PITCH.minY);
const MAX_SHOT_DISTANCE = 11;
const GOALS_PER_GAME = 5;
/** Goals 1-5: the Wiki's 4/5/6/7 and the 30 that carries the win bonus. */
const GOAL_XP = [4, 5, 6, 7, 30];
const TACKLE_MIN = 31 / 256;
const TACKLE_MAX = 201 / 256;
const TACKLE_HOLDING_MAX = 221 / 256;
// shortcut: the restored 50%-20% tackle roll is undocumented, replace with captures when available.
const BALLER_TACKLE_AT_1 = 0.5;
const BALLER_TACKLE_AT_99 = 0.2;
const TACKLE_KNOCKOUT_TICKS = 5; // "knocking them out for a few seconds"
const BALLER_TACKLE_CHECK_TICKS = 2;
const BALLER_TACKLE_RANGE = 1;
const BALLER_CHASE_RANGE = 8;
const BALLER_HIT_STUN_TICKS = 3;
/** The baller's damage on the carrier, as captured (the Wiki says 1-2). */
const BALLER_TACKLE_DAMAGE = 1;
/** A Shoot click pauses baller checks for this many ticks so the shot resolves first. */
const SHOT_GRACE_TICKS = 3;
/** gnome_human_tackle, gnome_tackled and gnome_dodge_tackle on the ballers (captured). */
const BALLER_TACKLE_ANIMATION = 210;
const BALLER_DOWN_ANIMATION = 203;
const BALLER_DODGE_ANIMATION = 204;
const PLAYER = Object.freeze({
  TACKLE: 778, TACKLE_FAIL: 780, TACKLED: 779, CATCH: 782, THROW: 783,
});
const SOUND = Object.freeze({
  TACKLE: 1571, TACKLE_FAIL: 1572, TACKLED: 1574, TACKLED_THUD: 518, THROW: 1576,
});
const BALL_PROJECTILE = 55;
const BALL_THROW_HEIGHT = 40;
const PASS_RELEASE_CYCLES = 49;
const SHOT_RELEASE_CYCLES = 41;
const SHOT_HEIGHT = 163;
const MISS_HEIGHT = 10;
const GOAL_SOUND = 1575;
const GOAL_JINGLE = 3;
const GOAL_JINGLE_MS = 3530;
const WINGER_CATCH_ANIMATION = 200; // cache: gnome_catch
const WINGER_THROW_ANIMATION = 201; // cache: gnome_throw
// shortcut: five ticks stands in for the Wiki's "a few seconds", use captures for exact timing.
const WINGER_RETURN_TICKS = 5;
/** The Gnome Ball HUD, in the toplevel's overlay slot (as Corp's). */
const HUD_INTERFACE = 139;
const GATE_SOUND = 62;
const gateSteps = new WeakSet();
const hudMounts = new WeakMap();
const SCORE_VARBIT = 8387; // HUD scripts 574/882 read this; 2533 watches its backing varp 143.
const OVERLAY_HUD_UID = (161 << 16) | 8;
const DIARY = Object.freeze({ diary: "western", task: "score-a-goal-in-a-gnomeball-match" });
/** The player had no room for a ball the referee owed them; give it on login. */
const OWED_BALL_ATTRIBUTE = "gnomeball:owed-ball";
const IN_PLAY_BALL_META = "gnomeball:in-play";
const BALL_RETURNS_MESSAGE = "The ball magically returns to the ref as you put it down.";
const NO_BALL_MESSAGE = "You need a ball in your hand to throw.";
const THROW_MESSAGE = "You throw the ball at the goal...";
const MISS_MESSAGE = "... and miss.";
const BEING_TACKLED_MESSAGE = "That gnome is being tackled.";

let api;
let core;
let ballerHoldingIds;
let missedForms;
let downForms;
let random = Math.random;

/** player -> { goals, won, broughtBall, heldBall, ticks } */
const sessions = new Map();
// A cancelled stop can discard the game before the winner walks off the pitch.
const pendingWins = new WeakSet();

const tile = (x, y, z) => new core.Location(x, y, z);

function isCarrying(player) {
  return player.getEquipment().getSlot(core.Equipment.WEAPON_SLOT) === GNOMEBALL;
}

function isCarryingGameBall(player) {
  return isCarrying(player)
    && player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getMetaValue(IN_PLAY_BALL_META) === true;
}

function personalBallSlot(player) {
  if (sessions.get(player)?.broughtBall) return -1;
  return player.getInventory().getItems().findIndex(item =>
    item.getId() === GNOMEBALL && item.getMetaValue(IN_PLAY_BALL_META) !== true);
}

// Wielding another weapon puts the displaced game ball in the clicked inventory slot.
function reclaimGameBalls(player) {
  const pack = player.getInventory();
  pack.getItems().forEach((item, slot) => {
    if (item.getId() === GNOMEBALL && item.getMetaValue(IN_PLAY_BALL_META) === true) {
      pack.deleteAtSlot(slot, 1);
    }
  });
}

function isPlaying(player) {
  return sessions.has(player);
}

/** Wiki Gnome goal bounds with Module:Skilling_success_chart's rounded inclusive roll. */
function shotChance(distance, rangedLevel) {
  const d = Math.min(distance, MAX_SHOT_DISTANCE);
  const low = 48 - 2 * d;
  const high = 278 - 3 * d;
  const threshold = Math.floor(low * (99 - rangedLevel) / 98 + high * (rangedLevel - 1) / 98 + 0.5) + 1;
  return Math.min(1, Math.max(0, threshold / 256));
}

/** Wiki: lerp(31/256, 201/256, (Agility - 1) / 98); 221/256 only for yellow and orange carriers (Wiki: Gnome baller). */
function tackleChance(agilityLevel, carrierBonus = false) {
  const top = carrierBonus ? TACKLE_HOLDING_MAX : TACKLE_MAX;
  const t = Math.max(0, Math.min(1, (agilityLevel - 1) / 98));
  return TACKLE_MIN + (top - TACKLE_MIN) * t;
}

/** Baller -> carrier: the restored chosen roll falls with Agility. */
function ballerTackleChance(agilityLevel) {
  const t = Math.max(0, Math.min(1, (agilityLevel - 1) / 98));
  return BALLER_TACKLE_AT_1 + (BALLER_TACKLE_AT_99 - BALLER_TACKLE_AT_1) * t;
}

function inPitch(actor) {
  const at = actor.getLocation();
  return at.getZ() === PITCH.plane
    && at.getX() >= PITCH.minX && at.getX() <= PITCH.maxX
    && at.getY() >= PITCH.minY && at.getY() <= PITCH.maxY;
}

function sessionHoldingBall(npc) {
  for (const session of sessions.values()) {
    if (session.ballHolder === npc) return session;
  }
  return null;
}

function clearNpcBall(session) {
  delete session.pass;
  session.passTask?.stop();
  delete session.passTask;
  session.ballHolder?.setNpcTransformationId(-1);
  delete session.ballHolder;
  delete session.possession;
}

function sessionFor(player) {
  let session = sessions.get(player);
  if (!session) {
    session = { goals: 0, won: false, broughtBall: false, heldBall: false, ticks: 0, shotGrace: 0 };
    sessions.set(player, session);
  }
  return session;
}

function flagAppearance(player) {
  player.getUpdateFlag().flag(core.Flag.APPEARANCE);
}

/** Wiki: weapons are automatically unequipped; the capture moves the shield too. */
function gearSlots(player) {
  const equipment = player.getEquipment();
  return [core.Equipment.WEAPON_SLOT, core.Equipment.SHIELD_SLOT].filter((slot) => {
    const id = equipment.getSlot(slot);
    return id > 0 && !(slot === core.Equipment.WEAPON_SLOT && isCarryingGameBall(player));
  });
}

function unequipWeapon(player, checkOnly = false) {
  const slots = gearSlots(player);
  return !slots.length || core.EquipPacketListener.unequipSlots(player, slots, checkOnly);
}

function finishGateStep(player) {
  if (gateSteps.delete(player)) player.getPacketSender().sendSoundEffect(GATE_SOUND, 1, 0);
}

function equipBall(player) {
  finishShot(player, sessions.get(player));
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT,
    new core.Item(GNOMEBALL, 1).setMetaValue(IN_PLAY_BALL_META, true));
  player.getEquipment().refreshItems();
  flagAppearance(player);
}

function clearCarriedBall(player) {
  const equipment = player.getEquipment();
  if (!isCarryingGameBall(player)) return;
  equipment.setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  equipment.refreshItems();
  flagAppearance(player);
}

/** The referee hands over a ball; a ball the player brought is kept until they leave. */
function beginGame(player) {
  if (isCarryingGameBall(player)) {
    player.sendMessage("You already have a ball in play.");
    return false;
  }
  reclaimGameBalls(player);
  if (!unequipWeapon(player)) return false;
  const session = sessionFor(player);
  clearNpcBall(session);
  const slot = personalBallSlot(player);
  if (slot >= 0) {
    // An earlier return can keep this ball in the pack. It still rules out a prize.
    session.broughtBall = true;
    if (!owedBalls(player)) {
      player.getInventory().deleteAtSlot(slot, 1);
      session.heldBall = true;
    }
  }
  equipBall(player);
  return true;
}

// Existing saves use true for one ball. Separate full-pack wins can owe more.
function owedBalls(player) {
  const raw = player.getAttribute(OWED_BALL_ATTRIBUTE);
  if (raw === true) return 1;
  if (typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0) return raw;
  return 0;
}

function setOwedBalls(player, count) {
  player.setAttribute(OWED_BALL_ATTRIBUTE, count === 1 ? true : count);
}

/** Puts a gnomeball in the inventory, or owes it if there is no room (never lose it). */
function giveBall(player) {
  if (player.getInventory().getFreeSlots() > 0) {
    player.getInventory().addItem(new core.Item(GNOMEBALL, 1));
    return true;
  }
  const owed = owedBalls(player);
  if (owed < Number.MAX_SAFE_INTEGER) setOwedBalls(player, owed + 1);
  player.sendMessage("You don't have room for a gnome ball; the referee keeps it for you.");
  return false;
}

/** Ends the session: the carried ball goes back to the referee. */
function endSession(player, { reward = false, shutdown = false } = {}) {
  const session = sessions.get(player);
  const pending = !shutdown && pendingWins.delete(player);
  if (!session) {
    if (reward && pending) giveBall(player);
    return;
  }
  if (shutdown) {
    if (session.won && !session.broughtBall) pendingWins.add(player);
    player.getPacketSender().sendVarbit(SCORE_VARBIT, 0);
  }
  clearNpcBall(session);
  finishShot(player, session);
  sessions.delete(player);
  clearCarriedBall(player);
  reclaimGameBalls(player);
  if (session.heldBall) giveBall(player);
  if (reward && (pending || (session.won && !session.broughtBall))) giveBall(player);
}

/** A Shoot click on the goal buys the shot a few ticks before ballers may tackle. */
function routeShot(event) {
  if (event.definition?.getName?.() !== GOAL_NAME) return;
  const option = event.definition.getInteractions?.()?.[event.clickType - 1];
  if (option && option !== "Shoot") return;
  if (!inPitch(event.player) || !inPitch(event.object)) return;
  // Repeated clicks after releasing the ball must not start a walk to the goal either.
  event.destination = event.sourceLocation;
  const session = sessions.get(event.player);
  if (session && isCarryingGameBall(event.player)) session.shotGrace = SHOT_GRACE_TICKS;
}

function routePass(event) {
  if (event.definition?.getName?.() !== WINGER_NAME) return;
  if (event.definition.getActions?.()?.[event.clickType - 1] !== "Pass-to") return;
  if (!inPitch(event.player) || !inPitch(event.npc)) return;
  event.range = PITCH_THROW_RANGE;
}

/** Runs `action` after `ticks` game ticks. */
function later(ticks, action, current = null) {
  const { Task } = core;
  const task = new (class extends Task {
    constructor() {
      super(ticks);
    }
    execute() {
      this.stop();
      if (!current || current()) action();
    }
    onTick() {
      if (current && !current()) this.stop();
    }
  })();
  api.getTaskManager().submit(task);
  return task;
}

/** Animation, sound, and a ball flying at a goal or winger. Returns its travel ticks. */
function throwBall(player, goal, target = null, scored = false) {
  // `gnomeball:thrown` { player }: a ball thrown, at the goal or to a winger (Grid Master's tile).
  api.emitCustomEvent("gnomeball:thrown", { player });
  const from = player.getLocation();
  const release = target ? PASS_RELEASE_CYCLES : SHOT_RELEASE_CYCLES;
  const flight = release + 5 * Math.max(1, from.getDistance(goal));
  // PacketSender takes quarter heights. A miss lands low, two tiles north in the one recorded miss.
  const startHeight = target ? BALL_THROW_HEIGHT : SHOT_HEIGHT / 4;
  const endHeight = target || scored ? startHeight : MISS_HEIGHT / 4;
  const to = target || scored ? goal : tile(goal.getX(), goal.getY() + 2, goal.getZ());
  player.performAnimation(new core.Animation(PLAYER.THROW));
  player.getPacketSender()
    .sendAreaSound(SOUND.THROW, from.getX(), from.getY(), from.getZ(), 1, 10, 5)
    .sendProjectile(from, to, 0, flight, BALL_PROJECTILE, startHeight, endHeight, target, release, 15, 11);
  if (scored) player.getPacketSender().sendSoundEffect(GOAL_SOUND, 1, 0);
  return Math.ceil(flight / 30);
}

// Both goals and the miss cut to the net on acceptance. Only a goal pans to the stands.
function startShotCamera(sender, shot, goal) {
  if (sender.getCameraState().mode !== "follow") return;
  const snap = { rate: 100, rate2: 100 };
  sender.sendCameraMoveTo(goal.getX() + 3, goal.getY(), 300, snap)
    .sendCameraLookAt(goal.getX() - 4, goal.getY(), 250, snap);
  shot.ownsCamera = sender.watchCamera();
}

function finishShot(player, session) {
  const shot = session.shot;
  delete session.shot;
  if (shot?.ownsCamera?.()) player.getPacketSender().sendCameraReset();
}

function showGoal(player, shot) {
  const pan = { rate: 10, rate2: 20 };
  const sender = player.getPacketSender();
  if (shot.ownsCamera?.()) {
    sender.sendCameraMoveTo(2399, 3490, 300, pan).sendCameraLookAt(2397, 3493, 250, pan);
    shot.ownsCamera = sender.watchCamera();
  }
  for (const npc of player.getLocalNpcs()) {
    if (npc?.getRealId() === core.NpcIdentifiers.CHEERLEADER && inPitch(npc) && npc.isRegistered()) {
      npc.forceChat("GOAL");
    }
  }
}

function shootGoal(event) {
  const { player } = event;
  const session = sessions.get(player);
  if (!session || !isCarryingGameBall(player)) {
    player.sendMessage(NO_BALL_MESSAGE);
    return true;
  }
  const sender = player.getPacketSender();
  const movement = player.getMovementQueue();
  const present = staying(player);
  if (session.shot || !present() || movement.isMovementBlocked() || sender.getVarbit(BUSY)
    || player.isLeavingWorld() || player.getForceMovement?.()) return true;
  player.getTimers().cancel(core.TimerKey.STUN);
  const goal = tile(event.location.x, event.location.y, event.location.z);
  const distance = player.getLocation().getDistance(goal);
  const ranged = player.getSkillManager().getCurrentLevel(core.Skill.RANGED);
  const scored = random() < shotChance(distance, ranged);
  const opens = sender.getInterruptibleInterfaceOpens();
  const hold = movement.getBlockMovementGeneration();
  const starts = player.getTeleportStarts();
  const busy = sender.getBusyWrites();
  const animation = player.getAnimationGeneration();
  const weapon = () => player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
  const shot = { ball: weapon() };
  session.shot = shot;
  // A prompt or hold can come and go before the next tick.
  const current = () => {
    if (sessions.get(player) !== session || session.shot !== shot) return false;
    if (inPitch(player) && present() && player.isRegistered?.() !== false && !player.isLeavingWorld()
      && player.getForceMovement?.() == null && !player.getUpdateFlag().flagged?.(core.Flag.FORCED_MOVEMENT)
      && player.getTeleportStarts() === starts && movement.getBlockMovementGeneration() === hold
      && sender.getBusyWrites() === busy && sender.getInterruptibleInterfaceOpens() === opens
      && (!shot.ball || (shot.ball === weapon() && isCarryingGameBall(player)
        && player.getAnimationGeneration() === animation))) return true;
    if (shot.ball && shot.ball === weapon()) clearCarriedBall(player);
    finishShot(player, session);
    return false;
  };
  sender.sendTypedMessage(core.ChatType.SPAM, THROW_MESSAGE);
  startShotCamera(sender, shot, goal);
  later(1, () => {
    delete shot.ball;
    clearCarriedBall(player);
    const travelTicks = throwBall(player, goal, null, scored);
    later(travelTicks, () => {
      if (scored) {
        showGoal(player, shot);
        scoreGoal(player, session);
      } else sender.sendTypedMessage(core.ChatType.SPAM, MISS_MESSAGE);
      later(4, () => finishShot(player, session), current);
    }, current);
  }, current);
  return true;
}

function scoreGoal(player, session) {
  session.goals += 1;
  const xp = GOAL_XP[session.goals - 1];
  player.getSkillManager().addExperiences(core.Skill.RANGED, xp);
  player.getSkillManager().addExperiences(core.Skill.AGILITY, xp);
  api.emitCustomEvent("diary:task", { player, ...DIARY });
  // `gnomeball:goal` { player }: a goal scored (a league's "Score a Goal in Gnomeball").
  api.emitCustomEvent("gnomeball:goal", { player });
  if (session.goals >= GOALS_PER_GAME) {
    session.goals = 0;
    session.won = true;
    player.sendMessage("You win the game!");
  } else {
    player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, "... and score!");
  }
  player.getPacketSender().sendVarbit(SCORE_VARBIT, session.goals).sendJingle(GOAL_JINGLE, GOAL_JINGLE_MS);
  return true;
}

/** Pass-to throws to the winger; each pending step is cancelled on leaving or a new ball. */
function passToWinger({ player, npc }) {
  const session = sessions.get(player);
  if (!session) {
    player.sendMessage("Talk to the gnome ball referee first.");
    return true;
  }
  if (!isCarryingGameBall(player)) {
    player.sendMessage("You need a gnome ball to pass.");
    return true;
  }
  if (session.shot) return true;
  if (!npc || !inPitch(player) || !inPitch(npc)) return true;
  if (sessionHoldingBall(npc)) {
    player.sendMessage("That gnome winger already has a ball in play.");
    return true;
  }
  session.ballHolder = npc;
  player.getTimers().cancel(core.TimerKey.STUN);
  player.setPositionToFace(npc.getLocation());
  clearCarriedBall(player);
  player.sendMessage("You pass the ball to the gnome winger.");
  const travelTicks = throwBall(player, npc.getLocation(), npc);
  const present = staying(player);
  const canReturn = () => {
    if (sessions.get(player) !== session || session.pass !== pass) return false;
    if (present() && player.isRegistered?.() !== false && inPitch(player)
      && player.getForceMovement?.() == null && !player.getUpdateFlag().flagged?.(core.Flag.FORCED_MOVEMENT)
      && player.getEquipment().getSlot(core.Equipment.WEAPON_SLOT) < 0) return true;
    clearNpcBall(session);
    return false;
  };
  const pass = {};
  session.pass = pass;
  session.passTask = later(travelTicks, () => {
    npc.setNpcTransformationId(core.NpcIdentifiers.GNOME_WINGER_2);
    npc.setPositionToFace(player.getLocation());
    npc.performAnimation(new core.Animation(WINGER_CATCH_ANIMATION));
    session.passTask = later(WINGER_RETURN_TICKS, () => {
      const from = npc.getLocation();
      const to = player.getLocation();
      const flight = 41 + 5 * Math.max(1, from.getDistance(to));
      npc.setPositionToFace(to);
      npc.performAnimation(new core.Animation(WINGER_THROW_ANIMATION));
      npc.setNpcTransformationId(-1);
      delete session.ballHolder;
      player.getPacketSender().sendProjectile(from, to, 0, flight, BALL_PROJECTILE, BALL_THROW_HEIGHT, BALL_THROW_HEIGHT, player, 41, 15, 11);
      session.passTask = later(Math.ceil(flight / 30), () => {
        delete session.passTask;
        delete session.pass;
        player.performAnimation(new core.Animation(PLAYER.CATCH));
        equipBall(player);
        player.sendMessage("The gnome winger passes the ball back to you.");
      }, canReturn);
    }, canReturn);
  }, canReturn);
  return true;
}

function checkEquipment({ player }) {
  const session = sessions.get(player);
  if (!session) return;
  reclaimGameBalls(player);
  if (session.pass && player.getEquipment().getSlot(core.Equipment.WEAPON_SLOT) >= 0) clearNpcBall(session);
}

// Eight missed lunges across all three teams last six ticks (36efc1fd t1971,
// 1986; 2371751f t1271, 1309, 1311, 1341, 1347, 1348). The five recovered
// orange carriers instead stay down for eleven ticks after changing form.
const stoodUp = new WeakMap();
function fall(npc, form, ticks, rise) {
  npc.setNpcTransformationId(form);
  const animation = npc.getAnimationGeneration();
  later(ticks, () => {
    if (!npc.isRegistered() || npc.getNpcTransformationId() !== form) return;
    npc.setNpcTransformationId(-1);
    stoodUp.set(npc, core.World.getProcessCycle());
    if (npc.getAnimationGeneration() === animation) npc.performAnimation(new core.Animation(rise));
  });
}

// Keep possession on the carrier until the delayed tackle animation connects.
// A replacement game, equipment change or new movement owner wins the race.
function recoverBall(player, session, holder, npc) {
  const sender = player.getPacketSender();
  const movement = player.getMovementQueue();
  const hold = movement.getBlockMovementGeneration();
  const starts = player.getTeleportStarts();
  const busy = sender.getBusyWrites();
  const opens = sender.getInterruptibleInterfaceOpens();
  const present = staying(player);
  const weapon = () => player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
  const original = weapon();
  const animation = npc.getAnimationGeneration();
  const shield = player.getEquipment().getItems()[core.Equipment.SHIELD_SLOT];
  const ball = holder.possession;
  later(1, () => {
    if (sessions.get(player) !== session || holder.ballHolder !== npc || holder.possession !== ball
      || !npc.isRegistered() || npc.getId() !== ballerHoldingIds.get(npc.getRealId())
      || npc.getAnimationGeneration() !== animation || !inPitch(npc) || !inPitch(player)
      || !present() || player.isLeavingWorld() || !player.isRegistered() || player.getForceMovement?.()
      || player.getUpdateFlag().flagged?.(core.Flag.FORCED_MOVEMENT) || movement.isMovementBlocked()
      || movement.getBlockMovementGeneration() !== hold || player.getTeleportStarts() !== starts
      || sender.getBusyWrites() !== busy || sender.getInterruptibleInterfaceOpens() !== opens
      || player.getEquipment().getItems()[core.Equipment.SHIELD_SLOT] !== shield
      || weapon() !== original || isCarryingGameBall(player) || !unequipWeapon(player)) return;
    clearNpcBall(holder);
    if (session !== holder) clearNpcBall(session);
    equipBall(player);
    fall(npc, downForms.get(npc.getRealId()), 11, 206);
  });
}

/** Tackle knocks a baller down; a held ball changes hands, with no XP or score. */
function tackleBaller(event) {
  const { player, npc } = event;
  if (!npc) return true;
  if (npc.getTimers().has(core.TimerKey.STUN) || npc.getId() === missedForms.get(npc.getRealId())
    || npc.getId() === downForms.get(npc.getRealId())) {
    player.sendMessage(BEING_TACKLED_MESSAGE);
    return true;
  }
  const holderSession = sessionHoldingBall(npc);
  const playerSession = sessions.get(player);
  if (holderSession && !playerSession) {
    player.sendMessage("Talk to the gnome ball referee first.");
    return true;
  }
  if (holderSession && isCarryingGameBall(player)) {
    player.sendMessage("You already have a ball in play.");
    return true;
  }
  player.setPositionToFace(npc.getLocation());
  npc.setPositionToFace(player.getLocation());
  const agility = player.getSkillManager().getCurrentLevel(core.Skill.AGILITY);
  const team = npc.getRealId();
  const carrierBonus = holderSession !== null
    && (team === core.NpcIdentifiers.GNOME_BALLER || team === core.NpcIdentifiers.GNOME_BALLER_5);
  if (random() < tackleChance(agility, carrierBonus)) {
    if (holderSession && !unequipWeapon(player, true)) return true;
    player.performAnimation(new core.Animation(PLAYER.TACKLE, 33));
    player.getPacketSender().sendSoundEffect(SOUND.TACKLE, 1, 0);
    npc.performAnimation(new core.Animation(BALLER_DOWN_ANIMATION, 30));
    npc.getTimers().registers(core.TimerKey.STUN, TACKLE_KNOCKOUT_TICKS);
    if (holderSession) recoverBall(player, playerSession, holderSession, npc);
  } else {
    player.performAnimation(new core.Animation(PLAYER.TACKLE_FAIL, 33));
    player.getPacketSender().sendSoundEffect(SOUND.TACKLE_FAIL, 1, 0);
    npc.performAnimation(new core.Animation(BALLER_DODGE_ANIMATION, 33));
  }
  return true;
}

/** Pursue the carrier using the existing NPC movement queue. */
function stepToward(npc, target) {
  const at = npc.getLocation();
  if (at.getDistance(target.getLocation()) > BALLER_CHASE_RANGE) return;
  const movement = npc.getMovementQueue?.();
  if (!movement?.getMobility?.().canMove()) return;
  npc.setPositionToFace(target.getLocation());
  movement.setPursuitCheckpoint(core.PathFinder.naiveEntityDestination(npc, target));
}

function ballerTackle(player, ballers) {
  const agility = player.getSkillManager().getCurrentLevel(core.Skill.AGILITY);
  const baller = ballers[Math.floor(random() * ballers.length)];
  if (random() >= ballerTackleChance(agility)) {
    baller.setPositionToFace(null);
    baller.performAnimation(new core.Animation(207));
    fall(baller, missedForms.get(baller.getRealId()), 6, 209);
    return;
  }
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(BALLER_TACKLE_DAMAGE, core.HitMask.RED)]);
  player.getTimers().registers(core.TimerKey.STUN, BALLER_HIT_STUN_TICKS);
  baller.performAnimation(new core.Animation(BALLER_TACKLE_ANIMATION));
  player.performAnimation(new core.Animation(PLAYER.TACKLED));
  player.getPacketSender().sendSoundEffect(SOUND.TACKLED, 1, 0).sendSoundEffect(SOUND.TACKLED_THUD, 1, 20);
  clearCarriedBall(player);
  sessions.get(player).ballHolder = baller;
  sessions.get(player).possession = {};
  baller.setNpcTransformationId(ballerHoldingIds.get(baller.getRealId()));
}

function createPitch() {
  class GnomeBallPitch extends core.Area {
    /** The ballers try a tackle every few ticks. */
    runsEveryTurnForBots() { return true; }

    process(mobile) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      const session = sessions.get(player);
      if (!session || !isCarryingGameBall(player)) return;
      // A just-clicked Shoot resolves before any baller may tackle.
      if (session.shot?.ball) return;
      if (session.shotGrace > 0) {
        session.shotGrace--;
        return;
      }
      if (++session.ticks % BALLER_TACKLE_CHECK_TICKS !== 0) return;
      const here = player.getLocation();
      // Static ballers may never enter the area NPC index; the player's local list has them.
      const ballers = player.getLocalNpcs().filter((npc) => {
        if (!npc || !npc.getHitpoints || npc.getHitpoints() <= 0) return false;
        if (npc.getDefinition?.()?.getName?.() !== BALLER_NAME) return false;
        if (npc.getTimers?.().has?.(core.TimerKey.STUN)) return false;
        if (npc.getId() !== npc.getRealId() || stoodUp.get(npc) === core.World.getProcessCycle()) return false;
        if (!ballerHoldingIds.has(npc.getRealId()) || sessionHoldingBall(npc)) return false;
        return inPitch(npc);
      });
      for (const npc of ballers) stepToward(npc, player);
      const adjacent = ballers.filter((npc) => npc.getLocation().isWithinDistance(here, BALLER_TACKLE_RANGE));
      if (adjacent.length) ballerTackle(player, adjacent);
    }

    postEnter(mobile) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      unequipWeapon(player);
      const sender = player.getPacketSender();
      if (!sender.getSubInterfaceAt(OVERLAY_HUD_UID)) {
        sender.sendVarbit(SCORE_VARBIT, sessions.get(player)?.goals ?? 0);
        hudMounts.set(player, sender.mountSubInterface(OVERLAY_HUD_UID, HUD_INTERFACE, 1));
      }
      finishGateStep(player);
    }

    postLeave(mobile, logout) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      const mount = hudMounts.get(player);
      hudMounts.delete(player);
      if (!logout) {
        player.getPacketSender().sendVarbit(SCORE_VARBIT, 0);
        if (mount) player.getPacketSender().closeSubInterfaceMount(mount);
        finishGateStep(player);
      } else gateSteps.delete(player);
      // A win pays out only when the player walks off the pitch, not on logout.
      endSession(player, { reward: !logout });
    }
  }
  return new GnomeBallPitch([new core.Boundary(PITCH.minX, PITCH.maxX, PITCH.minY, PITCH.maxY, PITCH.plane)]);
}

/** A dropped gnome ball returns to the referee; no ground item is left behind. */
function dropBall(event) {
  if (event.itemId !== GNOMEBALL) return false;
  const { player } = event;
  const pack = player.getInventory();
  const slot = event.slot ?? pack.getItems().findIndex(item => item.getId() === GNOMEBALL);
  if (pack.getItems()[slot]?.getId() !== GNOMEBALL) return false;
  pack.deleteAtSlot(slot, 1);
  player.sendMessage(BALL_RETURNS_MESSAGE);
  return true;
}

function dropPolicy(event) {
  if (event.itemId !== GNOMEBALL) return;
  dropBall(event);
  event.handled = true;
  event.dropToGround = false;
}

function endOnShutdown(player) {
  endSession(player, { shutdown: true });
}

function endOnLogout({ player }) {
  if (player) endSession(player);
}

function endOnDeath({ player }) {
  if (player) endSession(player);
}

function login({ player }) {
  if (!player) return;
  reclaimGameBalls(player);
  // Recover only marked game balls; an equipped reward belongs to the player.
  if (isCarryingGameBall(player)) {
    if (inPitch(player)) sessionFor(player);
    else clearCarriedBall(player);
  }
  // Clear legacy null and malformed balances even when the pack is full.
  const owed = owedBalls(player);
  if (owed === 0) setOwedBalls(player, 0);
  const returned = Math.min(owed, player.getInventory().getFreeSlots());
  if (returned > 0) {
    for (let i = 0; i < returned; i++) giveBall(player);
    setOwedBalls(player, owed - returned);
  }
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  const N = core.NpcIdentifiers;
  ballerHoldingIds = new Map([
    [N.GNOME_BALLER, N.GNOME_BALLER_2],
    [N.GNOME_BALLER_5, N.GNOME_BALLER_6],
    [N.GNOME_BALLER_9, N.GNOME_BALLER_10],
  ]);
  missedForms = new Map([
    [N.GNOME_BALLER, N.GNOME_BALLER_4],
    [N.GNOME_BALLER_5, N.GNOME_BALLER_8],
    [N.GNOME_BALLER_9, N.GNOME_BALLER_12],
  ]);
  downForms = new Map([
    [N.GNOME_BALLER, N.GNOME_BALLER_3],
    [N.GNOME_BALLER_5, N.GNOME_BALLER_7],
    [N.GNOME_BALLER_9, N.GNOME_BALLER_11],
  ]);
  api.persistAttribute(OWED_BALL_ATTRIBUTE, 0);
  api.registerArea(createPitch());
  api.onObjectInteraction(GOAL_NAME, { Shoot: shootGoal });
  api.onObjectRoute(routeShot);
  api.onNpcInteraction(BALLER_NAME, { Tackle: tackleBaller });
  api.onNpcInteraction(WINGER_NAME, { "Pass-to": passToWinger });
  api.onNpcRoute(routePass);
  api.onItemAction("Gnomeball", { Drop: dropBall });
  api.onItemDropPolicy(dropPolicy);
  api.onPlayerLogout(endOnLogout);
  api.onPlayerDisconnect(endOnLogout);
  api.onCustomEvent("equipment:changed", checkEquipment);
  settleAtShutdown(api, endOnShutdown);
  api.onPlayerDeath(endOnDeath);
  api.onPlayerLogin(login);
}

module.exports = {
  attach,
  inPitch,
  canHoldPersonalBall: player => !owedBalls(player) && personalBallSlot(player) >= 0,
  unequipWeapon,
  gateSteps,
  scoreGoal,
  isCarrying,
  isCarryingGameBall,
  isPlaying,
  beginGame,
  endSession,
  BALLER_NAME,
  GOAL_NAME,
  GOALS_PER_GAME,
  PITCH,
  SCORE_VARBIT,
  GNOMEBALL,
  OWED_BALL_ATTRIBUTE,
  BALL_RETURNS_MESSAGE,
  _test: {
    sessions,
    shotChance,
    tackleChance,
    ballerTackleChance,
    routeShot,
    routePass,
    shootGoal,
    scoreGoal,
    throwBall,
    passToWinger,
    tackleBaller,
    dropBall,
    dropPolicy,
    createPitch,
    endOnLogout,
    endOnDeath,
    login,
    beginGame,
    endSession,
    setCore: (value) => {
      core = value;
    },
    setApi: (value) => {
      api = value;
    },
    setRandom: (value) => {
      random = value;
    },
    resetRandom: () => {
      random = Math.random;
    },
  },
};
