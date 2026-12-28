"use strict";

/**
 * The Great Guardian's Power-up: guardian stones become power, energy and Runecraft XP.
 *
 * rsprox captures: the click turns the player to the Guardian; two ticks later the
 * human_runecraft_walkmerge animation with the runecrafting spotanim (height 92) and sound 5369,
 * and a tick after that every stone leaves the inventory, the game's energy varbit rises and the
 * XP lands. The stones' energy is a stack's worth: 64 air, fire, nature or body stones gave 128.
 * Wiki: 2 energy per stone (3 for polyelemental and polycatalytic), 5 Runecraft XP per stone,
 * and 1% run energy per stone plus 1-11% with the special attack bar.
 *
 * Without stones, or while it rests between games, the Guardian answers from its transcript
 * ("standard-dialogue-interacting-with-the-great-guardian-without-any-type-of-guardian-stone").
 */

const Shared = require("./Shared.GuardiansOfTheRift");
const Game = require("./Game.GuardiansOfTheRift");
const Temple = require("./Temple.GuardiansOfTheRift");

const STONES = [
  { item: Shared.ITEM.ELEMENTAL_STONE, type: "elemental", energy: 2 },
  { item: Shared.ITEM.CATALYTIC_STONE, type: "catalytic", energy: 2 },
  { item: Shared.ITEM.POLYELEMENTAL_STONE, type: "elemental", energy: 3 },
  { item: Shared.ITEM.POLYCATALYTIC_STONE, type: "catalytic", energy: 3 },
];

const XP_PER_STONE = 5;
const POWER_UP_SOUND = 5369;
const PROJECTILE = "pyramid_waterstrike_travel";
const VARIANT_WITHOUT_STONES = "standard-dialogue-interacting-with-the-great-guardian-without-any-type-of-guardian-stone";
/** The transcript's three conditions, by step id. */
const STEP = { RESTING: "dKs1aF", NOT_FULL: "MTgChk", FULL: "m820hq" };

function isGreatGuardian(npcId) {
  return npcId === Shared.npc(Shared.NPC.GREAT_GUARDIAN);
}

function resting() {
  return !Game.isRunning();
}

function stonesHeld(player) {
  return STONES.map((stone) => ({ ...stone, count: Shared.count(player, stone.item) })).filter((stone) => stone.count > 0);
}

function powerUp(event) {
  const { player, npc, npcId } = event;
  if (!isGreatGuardian(npcId)) return false;
  const held = stonesHeld(player);
  if (held.length === 0 || resting() || !Game.isPlaying(player)) {
    Shared.npcSays(player, npcId, VARIANT_WITHOUT_STONES);
    return true;
  }
  player.getMovementQueue().reset();
  player.setPositionToFace?.(npc.getLocation());
  Shared.later(2, () => feed(player, npc));
  return true;
}

const IDLE_FLOURISH_TICKS = 50;
const IDLE_FLOURISH_SEQ = 9372;

/**
 * Rift-close power beam at C+29 (3 ticks before close; normal-world rev 242 captures 05fd6b26
 * t795, 62d9bedf t175, 2e9b54c6 t444, 97cd0690 t396): portal_guardian_surge (9371), area sound
 * 5406 at (3615, 9506, 0) range 15, 19 fx_beam_attack01 (2064) tiles north from y=9507..9525
 * (delay 109; heights 122, 182, then 242), and firewave_impact (157, delay 109, height 242) at
 * (3615, 9526, 0).
 */
const CLOSE_BEAM_SOUND = 5406;
const CLOSE_BEAM_SOUND_X = 3615;
const CLOSE_BEAM_SOUND_Y = 9506;
const CLOSE_BEAM_SOUND_RANGE = 15;
const CLOSE_BEAM_SPOTANIM = "fx_beam_attack01";
const CLOSE_IMPACT_SPOTANIM = "firewave_impact";
const CLOSE_BEAM_DELAY = 109;
const CLOSE_BEAM_X = 3615;
const CLOSE_BEAM_START_Y = 9507;
const CLOSE_BEAM_END_Y = 9525;
const CLOSE_IMPACT_Y = 9526;
/** Live OSRS delivers zone updates (map_anim / sound_area) within +/-3 8x8 zones of the viewer. */
const CLOSE_BEAM_ZONE_RADIUS = 3;

function tileInScene(player, x, y, z = 0) {
  const session = player.getSession?.();
  return typeof session?.isTileInScene === "function" ? session.isTileInScene(x, y, z) : true;
}

function inViewerZoneWindow(player, x, y, z = 0) {
  if (!tileInScene(player, x, y, z)) return false;
  const loc = player.getLocation?.();
  if (!loc || loc.getZ() !== z) return false;
  return Math.abs((loc.getX() >> 3) - (x >> 3)) <= CLOSE_BEAM_ZONE_RADIUS
    && Math.abs((loc.getY() >> 3) - (y >> 3)) <= CLOSE_BEAM_ZONE_RADIUS;
}

function closeBeam() {
  guardianAnimation("portal_guardian_surge");
  const { Graphic, Location } = Shared.core();
  const beamId = Shared.spotanim(CLOSE_BEAM_SPOTANIM);
  const impactId = Shared.spotanim(CLOSE_IMPACT_SPOTANIM);
  const beamGraphics = new Map([
    [122, Graphic.atHeight(beamId, 122, CLOSE_BEAM_DELAY)],
    [182, Graphic.atHeight(beamId, 182, CLOSE_BEAM_DELAY)],
    [242, Graphic.atHeight(beamId, 242, CLOSE_BEAM_DELAY)],
  ]);
  const impactGraphic = Graphic.atHeight(impactId, 242, CLOSE_BEAM_DELAY);
  const tiles = [];
  for (let y = CLOSE_BEAM_START_Y; y <= CLOSE_BEAM_END_Y; y++) {
    const height = y === CLOSE_BEAM_START_Y ? 122 : y === CLOSE_BEAM_START_Y + 1 ? 182 : 242;
    tiles.push({ y, loc: new Location(CLOSE_BEAM_X, y, 0), graphic: beamGraphics.get(height) });
  }
  tiles.push({ y: CLOSE_IMPACT_Y, loc: new Location(CLOSE_BEAM_X, CLOSE_IMPACT_Y, 0), graphic: impactGraphic });

  for (const player of Temple.inTemple()) {
    if (!player?.isRegistered?.() || player.getPrivateArea?.() != null) continue;
    const sender = player.getPacketSender();
    if (inViewerZoneWindow(player, CLOSE_BEAM_SOUND_X, CLOSE_BEAM_SOUND_Y, 0)) {
      sender.sendAreaSound?.(CLOSE_BEAM_SOUND, CLOSE_BEAM_SOUND_X, CLOSE_BEAM_SOUND_Y, 0, 1, 0, CLOSE_BEAM_SOUND_RANGE);
    }
    for (const tile of tiles) {
      if (inViewerZoneWindow(player, CLOSE_BEAM_X, tile.y, 0)) sender.sendGraphic?.(tile.graphic, tile.loc);
    }
  }
}

/**
 * Between games the Guardian sleeps (rsprox captures): portal_guardian_sleep 3 ticks after "The
 * Great Guardian successfully closed the rift!" and 1 tick after "The Great Guardian was
 * defeated!" (a loss has no death animation of its own), then portal_guardian_sleep_loop every
 * tick through the lobby, and portal_guardian_wakeup on the tick "The rift becomes active!".
 */
const SLEEP_LOOP_TICKS = 1;
const SLEEP_AFTER = { won: 3, lost: 1 };
/** The clock tick it fell asleep, or -1 while awake; the server starts in the lobby. */
let asleepAt = 0;

function guardianAnimation(name) {
  const npc = Game.greatGuardian();
  if (npc?.isRegistered()) npc.performAnimation(new (Shared.core().Animation)(Shared.seq(name)));
}

function fallAsleep({ won } = {}) {
  Shared.later(won ? SLEEP_AFTER.won : SLEEP_AFTER.lost, () => {
    if (Game.isRunning()) return;
    asleepAt = Game.clock();
    guardianAnimation("portal_guardian_sleep");
  });
}

function wakeUp() {
  asleepAt = -1;
  guardianAnimation("portal_guardian_wakeup");
}

/** Capture 1840: the Guardian's idle flourish every 50 ticks while a game runs (paused once charged, 05fd6b26). */
function idleFlourish() {
  const clock = Game.clock();
  if (asleepAt >= 0) {
    if (clock > asleepAt && (clock - asleepAt) % SLEEP_LOOP_TICKS === 0) guardianAnimation("portal_guardian_sleep_loop");
    return;
  }
  if (!Game.isRunning() || Game.phase() === Game.PHASE.CHARGED || clock === 0 || clock % IDLE_FLOURISH_TICKS !== 0) return;
  const npc = Game.greatGuardian();
  if (npc?.isRegistered()) npc.performAnimation(new (Shared.core().Animation)(IDLE_FLOURISH_SEQ));
}

function feed(player, npc) {
  if (!player.isRegistered() || !Game.isPlaying(player) || resting()) return;
  Shared.animate(player, "human_runecraft_walkmerge");
  Shared.graphic(player, "runecrafting", 92);
  Shared.sound(player, POWER_UP_SOUND);
  const { Projectile } = Shared.core();
  Projectile.createProjectile(player, npc, Shared.spotanim(PROJECTILE), 25, 35, 100, 146).sendProjectile();
  Shared.later(1, () => absorb(player));
}

function absorb(player) {
  if (!player.isRegistered() || !Game.isPlaying(player) || resting()) return;
  const held = stonesHeld(player);
  if (held.length === 0) return;
  const inventory = player.getInventory();
  let stones = 0;
  for (const stone of held) {
    inventory.delete(Shared.obj(stone.item), stone.count);
    Game.addEnergy(player, stone.type, stone.count * stone.energy);
    stones += stone.count;
  }
  inventory.refreshItems();
  Shared.addXp(player, "RUNECRAFTING", stones * XP_PER_STONE);
  restoreRunEnergy(player, stones);
  Game.addPower(stones);
}

/** Wiki: 1% per stone, plus 1% (empty special bar) to 11% (full). */
function restoreRunEnergy(player, stones) {
  const bonus = 1 + Math.floor(player.getSpecialPercentage() / 10);
  player.setRunEnergy(player.getRunEnergy() + stones + bonus);
  player.getPacketSender().sendRunEnergy();
}

function answerCondition({ npcId, stepId }) {
  if (!isGreatGuardian(npcId)) return null;
  if (stepId === STEP.RESTING) return resting();
  if (stepId === STEP.NOT_FULL) return Game.powerPercent() < 100;
  if (stepId === STEP.FULL) return Game.powerPercent() >= 100;
  return null;
}

module.exports = {
  attach(api) {
    api.onNpcInteraction("The Great Guardian", { "Power-up": powerUp });
    api.onNpcDialogueCondition(answerCondition);
    Game.on("tick", idleFlourish);
    Game.on("close-beam", closeBeam);
    Game.on("ended", fallAsleep);
    Game.on("open", wakeUp);
  },
};
