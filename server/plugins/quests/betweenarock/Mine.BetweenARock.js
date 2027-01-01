/**
 * Between a Rock...: inside the rock, as the user's rsprox capture BetweenARock.bin (rev 242.1) has it
 * (plugins/quests/data/between-a-rock.json; docs/quests/between-a-rock/README.md).
 *
 * - The helmet's time: dwarfrock_inside_timeleft starts at 800 when the warning box is continued
 *   and normally drops by 25 every 25 ticks. A drop due mid-leap waits for landing. At 0 the
 *   helmet comes off.
 * - Taking the helmet off (or the time running out) ends the visit: "The world turns black...",
 *   the player is outside next to Dondakan, and quest ore is gone, with its box six
 *   ticks later if idle (3679, 5751-5757). A finishing talk defers it to scroll close.
 * - The Being speaks up while the player mines gold, the room shaking (cam_shake, demon_shakeroom),
 *   the camera back as its line goes (3381-3454). Ours: one in two gold ores.
 * - The gold rocks and veins come back after 9 ticks in here (3379-3388, 3389-3398).
 * - Wall of flame, Jump-through: a leap over it (human_longjump, fire_jump, "You close your eyes and
 *   leap through the flames! Ouch!"), held for 23 ticks, then 5 damage; the recorded jumps into the
 *   Being's ring pan the camera. The flames in the centre are "too hot"; Talk-to on them is the Being.
 * - After the Being's speech the Avatar appears at 2375,4951 with a hint arrow (3574). Killing it
 *   takes the player out at once with the quest at its next step; a helmet that does not fit the
 *   inventory is dropped there (5751).
 */
const { taken } = require("../../world/Landing");
const DATA = require("../data/between-a-rock.json");

const TIMER_VARBIT = 309; // dwarfrock_inside_timeleft
const BUSY_VARBIT = 12393;
const BANK_INTERFACE_ID = 12;
const TIMER_ATTRIBUTE = "quest.between_a_rock.helmet-time";
const TAUNT_CHANCE = 0.5;
const GOLD_ABSORBED_DELAY = 6;
const GOLD_ABSORBED = "You suddenly notice all the gold in your inventory has disappeared!<br>It must have been absorbed into the rock!";
const SUCKED_OUT = "The world turns black and you feel as if you're being sucked out of the rock.";
const HELMET_DROPPED = "You don't have any space in your inventory, so you drop your helmet.";
const ARZINIAN_MINE = { minX: 2300, maxX: 2431, minY: 4920, maxY: 5010, z: 0 };
const CENTRE_FLAMES = new Set(["dwarf_firewall_centre_straight", "dwarf_firewall_centre_diagonal"]);
const ROCKS = new Set(["Gold rocks", "Gold vein"]);
const TAUNT_EXPRESSION = 614;
const FIRE_JUMP_SOUND = 1407;
const HELMET_SOUND = 2240;

let api;
let core;
let ctx;
/** Players inside with the timer running -> { ticks }. */
const timers = new WeakMap();
/** Players mid-leap -> that leap (its tasks do nothing once it is not the player's current one). */
const leaping = new WeakMap();
let shutdowns = 0;

function shutdown() {
  shutdowns++;
}

// The room is shared by repeat visits. A teleport can start and finish on the
// same tile between two turns, and a new timer can replace the old one there.
// Walking during combat, unlike a placement, keeps the encounter alive. So does a leap through
// the walls of flame: its own placement and forced move are taken out of both counts.
function currentVisit(player) {
  const timer = timers.get(player);
  const placements = () => player.getTeleportSerial() - (timer?.leapPlacements ?? 0);
  const forces = () => player.getForceMovementGeneration() - (timer?.leapForces ?? 0);
  const serial = placements();
  const starts = player.getTeleportStarts();
  const force = forces();
  const stop = shutdowns;
  return () => timer !== undefined && timers.get(player) === timer && inside(player)
    && stop === shutdowns && !core.Server.isShuttingDown() && !player.isLeavingWorld?.()
    && serial === placements() && starts === player.getTeleportStarts()
    && force === forces();
}

/** Runs a leap's own step and counts the placement and forced moves it makes as part of the visit. */
function leapStep(player, timer, step) {
  const serial = player.getTeleportSerial(), force = player.getForceMovementGeneration();
  step();
  if (!timer) return;
  timer.leapPlacements = (timer.leapPlacements ?? 0) + player.getTeleportSerial() - serial;
  timer.leapForces = (timer.leapForces ?? 0) + player.getForceMovementGeneration() - force;
}

function inside(player) {
  const at = player.getLocation?.();
  if (!at) return false;
  return at.getZ() === ARZINIAN_MINE.z && at.getX() >= ARZINIAN_MINE.minX && at.getX() <= ARZINIAN_MINE.maxX
    && at.getY() >= ARZINIAN_MINE.minY && at.getY() <= ARZINIAN_MINE.maxY;
}

function questInside(player) {
  return ctx.stageOf(player) === ctx.stages.MINE && !ctx.quest.isComplete(player);
}

// ----------------------------------------------------------------------------
// The helmet's time
// ----------------------------------------------------------------------------

function startTimer(player) {
  timers.set(player, { ticks: 0 });
  player.setAttribute(TIMER_ATTRIBUTE, DATA.timer.start);
  const out = player.getPacketSender();
  out.sendVarbit(TIMER_VARBIT, DATA.timer.start);
  if (!out.getVarbit(BUSY_VARBIT)) out.sendVarbit(BUSY_VARBIT, 0);
}

function stopTimer(player) {
  endLeap(player);
  timers.delete(player);
  player.setAttribute(TIMER_ATTRIBUTE, 0);
}

function timeLeft(player) {
  return Number(player.getAttribute(TIMER_ATTRIBUTE)) || 0;
}

function tickTimer(player) {
  const timer = timers.get(player);
  if (!timer) return;
  timer.ticks++;
  // Both recordings decrement on landing. We infer a fresh interval and let a landing hit
  // queue before expiry. The Being's dialogue overlaps the next drop in both recordings.
  if (timer.ticks < DATA.timer.step || leaping.get(player)?.timer === timer) return;
  timer.ticks = 0;
  const left = Math.max(0, timeLeft(player) - DATA.timer.step);
  player.setAttribute(TIMER_ATTRIBUTE, left);
  player.getPacketSender().sendVarbit(TIMER_VARBIT, left);
  const message = DATA.timer.messages.find(([at]) => at === left);
  if (message) player.sendMessage(message[1]);
  if (left === 0) {
    player.sendMessage(DATA.timer.end);
    leave(player, { helmetOff: true });
  }
}

// ----------------------------------------------------------------------------
// Leaving
// ----------------------------------------------------------------------------

/**
 * Out of the rock: the helmet off (into the inventory, or dropped on the landing tile when it is
 * full), quest ore gone, outside next to Dondakan.
 */
function leave(player, { helmetOff = false, killed = false } = {}) {
  stopTimer(player);
  ctx.dondakan.cancelTalk(player);
  ctx.removeAvatar(player);
  const equipment = player.getEquipment();
  const [x, y] = killed ? DATA.exits.avatarKilled : DATA.exits.helmetOff;
  const landing = new core.Location(x, y, 0);
  let dropHelmet = false;
  if (ctx.wearingHelmet(player)) {
    equipment.setItem(core.Equipment.HEAD_SLOT, new core.Item(-1, 0));
    equipment.refreshItems?.();
    if (killed) player.getPacketSender().sendSound(HELMET_SOUND, 0, 0);
    player.getUpdateFlag?.().flag(core.Flag.APPEARANCE);
    if (player.getInventory().isFull()) {
      dropHelmet = true;
      player.sendMessage(HELMET_DROPPED);
    } else {
      player.getInventory().add(new core.Item(ctx.ids.goldHelmet, 1));
    }
  }
  player.sendMessage(SUCKED_OUT);
  // After the quest the mined ore is the player's to take to the Dwarven Boatman.
  const gold = questInside(player) ? player.getInventory().getAmount(ctx.ids.goldOre) : 0;
  if (gold > 0) player.getInventory().deleteNumber(ctx.ids.goldOre, gold);
  player.getMovementQueue().reset();
  player.moveTo(landing);
  if (dropHelmet) api.getItemOnGroundManager().registerLocation(player, new core.Item(ctx.ids.goldHelmet, 1), landing);
  ctx.left(player, { killed, gold });
  if (gold > 0) {
    const here = ctx.dondakan.stillHere(player);
    core.TaskManager.submit(new core.CountdownTask(player, GOLD_ABSORBED_DELAY, () => {
      if (here() && ctx.dondakan.available(player)) ctx.idleNotice(player, killed);
    }));
  }
}

// ----------------------------------------------------------------------------
// The Being's voice
// ----------------------------------------------------------------------------

function taunt(player) {
  if (!ctx.dondakan.available(player) || !ctx.wearingHelmet(player) || !questInside(player)
      || !inside(player) || !timers.has(player) || ctx.avatarKilled(player)) return;
  const options = ctx.transcriptSteps("between-a-rock-randomly-while-mining-gold", null, null)[0]?.options ?? [];
  const line = options[Math.floor(Math.random() * options.length)]?.steps?.[0];
  if (!line?.text) return;
  const chat = new core.NpcDialogue(0, ctx.ids.arzinianBeing, line.text, "Arzinian Being of Bordanzan", TAUNT_EXPRESSION);
  ctx.dondakan.box(player, chat, { shake: ctx.shake });
}

function minedGold({ player, itemId }) {
  if (itemId !== ctx.ids.goldOre || !inside(player) || !questInside(player) || ctx.avatarKilled(player)) return;
  const visit = timers.get(player);
  if (!visit || Math.random() >= TAUNT_CHANCE || !ctx.dondakan.available(player)) return;
  const here = ctx.dondakan.stillHere(player), camera = player.getPacketSender().watchCamera();
  const visiting = currentVisit(player);
  core.TaskManager.submit(new core.CountdownTask(player, 1, () => {
    if (visiting() && here() && camera()) taunt(player);
  }));
}

/** Gold rocks and veins in here come back after 9 ticks (3379-3388, 3389-3398). */
function respawnTicks(request) {
  if (!ROCKS.has(request.rock)) return;
  const at = request.object?.getLocation?.();
  if (!at || at.getZ() !== 0 || at.getX() < ARZINIAN_MINE.minX || at.getX() > ARZINIAN_MINE.maxX
    || at.getY() < ARZINIAN_MINE.minY || at.getY() > ARZINIAN_MINE.maxY) return;
  request.ticks = 9;
}

// ----------------------------------------------------------------------------
// The walls of flame
// ----------------------------------------------------------------------------

let centreFlameIds = new Set();
let longJump = -1;

function jumpThrough(event) {
  const { player, objectId } = event;
  const location = event.location ?? event.object?.getLocation?.();
  if (!location || leaping.has(player) || taken(player) || foreignBusy(player)
    || player.getForceMovement() || player.getPacketSender().getVarbit(BUSY_VARBIT)) return true;
  if (centreFlameIds.has(objectId)) {
    player.sendMessage(DATA.fireWalls.tooHot);
    return true;
  }
  const wall = [location.x ?? location.getX(), location.y ?? location.getY()];
  const from = [player.getLocation().getX(), player.getLocation().getY()];
  const recorded = DATA.fireWalls.jumps.find((jump) => jump.wall[0] === wall[0] && jump.wall[1] === wall[1]
    && jump.from[0] === from[0] && jump.from[1] === from[1]);
  // Ours: a wall the capture does not jump lands the player as far past it as they stood before it.
  const to = recorded?.to ?? [2 * wall[0] - from[0], 2 * wall[1] - from[1]];
  const angle = recorded?.angle ?? angleOf(to[0] - from[0], to[1] - from[1]);
  leap(player, from, to, angle, recorded);
  return true;
}

/** Client orientations 512 west, 1024 north, 1536 east; south is index 2 (a raw 0 is sent as north). */
function angleOf(dx, dy) {
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? 512 : 1536;
  return dy < 0 ? 2 : 1024;
}

function foreignBusy(player) {
  return player.getPacketSender().isBusyModal() || player.getInterfaceId() === BANK_INTERFACE_ID || player.isLocked();
}

function endLeap(player) {
  const jump = leaping.get(player);
  if (!jump) return;
  leaping.delete(player);
  const out = player.getPacketSender();
  const queue = player.getMovementQueue();
  if (jump.force && player.getForceMovement() === jump.force) leapStep(player, jump.timer, () => player.setForceMovement(null));
  if (queue.getBlockMovementGeneration() === jump.hold) queue.setBlockMovement(false);
  if (jump.busyWrites !== null && out.getBusyWrites() === jump.busyWrites) out.sendVarbit(BUSY_VARBIT, 0);
  if (jump.panned && jump.camera()) out.sendCameraReset();
}

// TeleportHandler has taken movement but has yet to set the cast's own busy bit.
function interactionCleared({ player, reason }) {
  if (reason === "teleport") endLeap(player);
}

function checkLeap(player, jump = leaping.get(player)) {
  if (!jump || leaping.get(player) !== jump) return false;
  if (player.isRegistered() && !player.isLeavingWorld?.() && !core.Server.isShuttingDown()
    && jump.shutdowns === shutdowns && player.getForceMovementGeneration?.() === jump.forceGeneration
    && inside(player) && !taken(player) && ctx.wearingHelmet(player)
    && timers.get(player) === jump.timer && player.getTeleportSerial() === jump.serial
    && player.getLocation().equals(jump.at) && player.getForceMovement() === jump.force
    && player.getMovementQueue().getBlockMovementGeneration() === jump.hold && !player.isLocked()) return true;
  endLeap(player);
  return false;
}

function leap(player, from, to, angle, { pan, placeAtTakeoff } = {}) {
  const { ForceMovement, Location, Animation, HitDamage, HitMask } = core;
  const out = player.getPacketSender();
  const timer = timers.get(player);
  player.getMovementQueue().reset().setBlockMovement(true);
  player.sendMessage(DATA.fireWalls.leap);
  // Both diagonal crossings send placement, exact movement and east/west facing together.
  if (placeAtTakeoff) {
    leapStep(player, timer, () => player.moveTo(new Location(to[0], to[1], 0)));
    player.setPositionToFace(new Location(to[0] + Math.sign(to[0] - from[0]), to[1], 0));
  }
  const force = new ForceMovement(new Location(from[0], from[1], 0), new Location(to[0] - from[0], to[1] - from[1]), 30, 60, angle, -1);
  leapStep(player, timer, () => player.setForceMovement(force));
  const jump = {
    force, busyWrites: null, timer, camera: out.watchCamera(), panned: false,
    hold: player.getMovementQueue().getBlockMovementGeneration(),
    serial: player.getTeleportSerial(), at: player.getLocation().clone(),
    shutdowns, forceGeneration: player.getForceMovementGeneration?.(),
  };
  leaping.set(player, jump);
  const current = () => checkLeap(player, jump);
  player.performAnimation(new Animation(longJump, 20));
  out.sendSound(FIRE_JUMP_SOUND, 0, 20);
  core.TaskManager.submit(new core.CountdownTask(player, 1, () => {
    // A modal can claim busy between takeoff and this first tick.
    if (!current() || out.getVarbit(BUSY_VARBIT)) return;
    out.sendVarbit(BUSY_VARBIT, 1);
    jump.busyWrites = out.getBusyWrites();
  }));
  core.TaskManager.submit(new core.CountdownTask(player, 2, () => {
    if (!current()) return;
    leapStep(player, timer, () => player.setForceMovement(null));
    jump.force = null;
    jump.forceGeneration = player.getForceMovementGeneration?.();
    if (!placeAtTakeoff) {
      leapStep(player, timer, () => player.moveTo(new Location(to[0], to[1], 0)));
      jump.serial = player.getTeleportSerial();
      jump.at = player.getLocation().clone();
    }
  }));
  for (const [at, move, look, move2] of pan ?? []) {
    core.TaskManager.submit(new core.CountdownTask(player, at, () => {
      if (!current()) return;
      if (!jump.camera()) return;
      jump.panned = true;
      if (move) out.sendCameraMoveTo(move[0], move[1], move[2], { rate: 232, rate2: 232 });
      if (look) out.sendCameraLookAt(look[0], look[1], look[2], { rate: move ? 232 : 2, rate2: move ? 232 : 2 });
      if (move2) out.sendCameraMoveTo(move2[0], move2[1], move2[2], { rate: 2, rate2: 2 });
      jump.camera = out.watchCamera();
    }));
  }
  core.TaskManager.submit(new core.CountdownTask(player, DATA.fireWalls.landTicks, () => {
    if (!current()) return;
    endLeap(player);
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(DATA.fireWalls.damage, HitMask.RED)]);
  }));
}

function attach(pluginApi, context) {
  api = pluginApi;
  core = api.core;
  ctx = context;
  centreFlameIds = new Set([...CENTRE_FLAMES].map((name) => core.CacheDefinitions.getLocId(name)).filter(Number.isInteger));
  longJump = core.CacheDefinitions.getSeqId("human_longjump");
  api.onServerShutdown(shutdown);
  api.onCustomEvent("player:interaction-cleared", interactionCleared);
  api.onCustomEvent("mining:success", minedGold);
  api.onCustomEvent("mining:respawn-ticks", respawnTicks);
  api.onObjectInteraction("Wall of flame", { "Jump-through": jumpThrough });
  api.persistAttribute(TIMER_ATTRIBUTE, 0);
}

module.exports = {
  GOLD_ABSORBED, attach, inside, checkLeap, startTimer, stopTimer, tickTimer, timeLeft, leave, taunt, jumpThrough, minedGold,
  currentVisit, timing: (player) => timers.has(player),
  leaping: player => leaping.has(player), TIMER_VARBIT,
};
