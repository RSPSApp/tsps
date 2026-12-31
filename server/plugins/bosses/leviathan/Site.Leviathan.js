const Common = require('./Common.Leviathan');
const { Encounter } = require('./Encounter.Leviathan');
const Model = require('./Model.Leviathan');
const { died, landing, onTheWay } = require('../../world/Landing');
const Records = require('./Records.Leviathan');
// Revision241 cache locations, independently checked for Travel actions.
const CAMP_BOAT = 49212, ISLAND_BOAT = 49213, SCAR_STONE = 49209;
/** The stones between the camp's shore and the rest of the Scar. */
const STONES = { y: 6430, at: [2031, 2033], west: 2029, east: 2035, hop: { animation: 741, sound: 2461, soundDelay: 15, ticks: 2, startCycle: 30, endCycle: 45 } };
const MINIMAP_STATE_VARBIT = 6719, MINIMAP_OFF = 2;
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1, FADE_OVERLAY = 174, FADE_SCRIPT = 948, FADE_CYCLES = 50;
const sessions = new Map();
let AreaClass;
function areaClass() {
  if (AreaClass) return AreaClass;
  AreaClass = class LeviathanIsland extends Common.core.TemplatedInstanceArea {
    constructor() { super(Common.data.instance.width, Common.data.instance.height); }
    getName() { return "The Leviathan's island"; }
    /** Scar Tissue on the island; Colossus of the Deep from the fight's start until the kill is counted. */
    getMusicTrack() {
      const { music } = Common.data, fight = this.session?.fight;
      const fought = fight && !fight.stopped && !fight.rewarded && !this.session.ended
        && fight.boss?.isRegistered() && fight.player.getHitpoints() > 0;
      return fought ? music.fight : music.island;
    }
    allowSummonPet() { return false; }
    postLeave(mobile, logout) {
      const session = this.session;
      if (mobile === session?.player) {
        if (logout) mobile.setLocation(Common.location(Common.data.site.campReturn));
        session.end();
      }
      super.postLeave(mobile, logout);
    }
  };
  return AreaClass;
}
class Session extends Encounter {
  constructor(player) {
    super(player, new (areaClass())());
    this.perfectKills = 0; this.area.session = this;
    const { sourceChunkX, sourceChunkY, width, height, planes } = Common.data.instance;
    for (const z of planes) for (let x = 0; x < width; x++) for (let y = 0; y < height; y++)
      this.area.setChunk(z, x, y, { sourceChunkX: sourceChunkX + x, sourceChunkY: sourceChunkY + y, sourcePlane: z, rotation: 0 });
    this.spawnTails();
    // rsprox 227 (00100 tick 4743, 01751 tick 12491): on arrival the island rowboat is the
    // Escape/Quick-escape boat (49215); the kill turns it into the Travel boat (49214).
    Common.replaceLoc(this.area, Common.data.site.islandBoat, Common.ids.locs.boatEscape);
    // rsprox 243: every arrival adds the north-east wall's no-op handhold at 2091,6380 (shape 10, rotation 2).
    Common.replaceLoc(this.area, [2091, 6380], Common.ids.locs.climbNoop, 10);
  }
  killed() {
    if (!this.ended) Common.replaceLoc(this.area, Common.data.site.islandBoat, Common.ids.locs.boatLeave);
  }
  /**
   * Wiki (Handholds): "The south-western handholds disintegrate as you use them to enter the arena."
   * rsprox 01751 ticks 12518/12521: the handholds become wall 49224 once climbed, for the instance.
   */
  sealArena() {
    Common.replaceLoc(this.area, Common.data.site.handholds, Common.ids.locs.handholdsWall);
  }
  scheduleRespawn(fight) {
    Common.later(Common.data.inferred.respawnTicks, () => {
      if (!this.ended && this.fight === fight) this.start();
    });
  }
  end() {
    if (this.ended) return;
    this.ended = true; sessions.delete(this.player); this.fight?.stop();
    // A shove's slide ends in here. Kept through a teleport out on its tick, it leaves the client in the wrong place for good.
    if (this.player.getForceMovement()) this.player.setForceMovement(null);
    this.player.setNpcViewDistance(this.previousNpcViewDistance);
    for (const tail of this.tails) {
      if (tail.getPrivateArea() === this.area) this.area.remove(tail);
      Common.api.removeNpc(tail);
    }
    this.tails = [];
    this.player.setAttribute(Common.INSIDE_ATTRIBUTE, false);
    if (this.player.getPrivateArea() === this.area) this.area.remove(this.player);
    if (!this.area.isDestroyed()) this.area.destroy();
  }
}
const sessionOf = player => sessions.get(player) ?? null;
function complete(player) {
  const request = { player, key: Common.data.quest, complete: false };
  Common.api.emitCustomEvent('quest:is-complete', request);
  return request.complete === true;
}
function travel({ player, objectId }) {
  if (objectId === ISLAND_BOAT || objectId === Common.ids.locs.boatLeave) {
    if (!sessionOf(player)) return false;
    leave(player); return true;
  }
  if (objectId !== CAMP_BOAT || !complete(player)) return false;
  if (sessionOf(player)) return true;
  const session = new Session(player); sessions.set(player, session);
  rowOut(player, session);
  return true;
}
/** The overlay_atmosphere fade (cs2 948): to black going out, back from black coming in. */
function fade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, {
    postScripts: [{ scriptId: FADE_SCRIPT, args }],
  });
}
function setBusy(player, busy) {
  const id = Common.core.CacheDefinitions?.getVarbitId?.('busy');
  if (id != null) player.getPacketSender().sendVarbit(id, busy ? 1 : 0);
}
/** Holds the player still; returns the hold's generation for `release`. */
function hold(player) {
  const movement = player.getMovementQueue();
  movement.reset();
  movement.setBlockMovement(true);
  setBusy(player, true);
  return movement.getBlockMovementGeneration();
}
/** Lets go only of a hold nobody has taken since (a death's, say, stays until its respawn). */
function release(player, generation) {
  const movement = player.getMovementQueue();
  if (movement.getBlockMovementGeneration() === generation) movement.setBlockMovement(false);
  setBusy(player, false);
}
/**
 * rsprox 20261209T073937 ticks 124-132 (camp Travel), 550, 555 and 1750: "You row out to the island..."
 * with no continue over a fade out and busy, the minimap off at 1, the move to the island facing the
 * handholds at 2, the minimap back with the fade in and the box again with its continue at 4 (the
 * player may act from here), the fade overlay gone at 6.
 */
function rowOut(player, session) {
  const { message, face, minimapTicks, moveTicks, inTicks, closeTicks } = Common.data.site.rowOut;
  const { StatementDialogue } = Common.core, sender = player.getPacketSender();
  const current = () => player.isRegistered() && sessionOf(player) === session;
  const generation = hold(player);
  fade(player, true);
  StatementDialogue.send(player, message, false);
  Common.later(minimapTicks, () => current() && sender.sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_OFF));
  Common.later(moveTicks, () => {
    if (!player.isRegistered()) session.end(); // logged out on the way: never entered the island
    if (!current() || player.isDyingReturn()) return; // a death ends the session at its respawn
    session.area.enter(player);
    player.moveTo(session.tile(Common.data.site.islandArrival));
    player.setPositionToFace(session.tile(face));
    player.setAttribute(Common.INSIDE_ATTRIBUTE, true);
  });
  Common.later(inTicks, () => {
    if (!player.isRegistered()) return;
    // Undone even when the session ended on the way (a death), so the client isn't left without a minimap.
    release(player, generation);
    sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
    fade(player, false);
    if (current() && !player.isDyingReturn()) StatementDialogue.send(player, message, true);
  });
  Common.later(closeTicks, () => player.isRegistered() && sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID));
}
function climb({ player, objectId }) {
  const session = sessionOf(player);
  if (!session || ![Common.ids.locs.entry, Common.ids.locs.questEntry].includes(objectId)) return false;
  const at = session.sourceTile(player.getLocation());
  // One way in: the climbed handholds are a wall, so there is no climbing back out.
  if (session.climbing || at[0] >= Common.data.site.arenaArrival[0]) return true;
  if (!player.getInventory().contains(Common.ids.awakenerOrb)) return enterArena(session);
  // Wiki (Awakener's orb): the prompt comes up on the handholds. Wording: rsprox 788, 1751, 3285 (tick 17897).
  Common.api.sendMultiChatboxPrompt(player, "Consume the awakener's orb to awaken the Leviathan?", "Yes.", () => {
    player.getPacketSender().sendInterfaceRemoval();
    if (sessionOf(player) !== session || session.climbing || !player.getInventory().contains(Common.ids.awakenerOrb)) return;
    player.getInventory().delete(Common.ids.awakenerOrb, 1);
    session.awakened = true;
    enterArena(session);
  }, "No.", () => {
    player.getPacketSender().sendInterfaceRemoval();
    if (sessionOf(player) === session && !session.climbing) enterArena(session);
  });
  return true;
}
/**
 * rsprox 20261209T073937 ticks 136-142: the climb animation facing the handholds, then a tick later
 * the spam message and the move onto the arena floor; the Leviathan rises five ticks after that.
 */
function enterArena(session) {
  const { player } = session, { seq, message, moveTicks, spawnTicks } = Common.data.site.climb;
  session.climbing = true;
  const generation = hold(player);
  player.setPositionToFace(session.tile(Common.data.site.handholds));
  player.performAnimation(new Common.core.Animation(seq));
  Common.later(moveTicks, () => {
    if (player.isRegistered()) release(player, generation);
    if (session.ended || player.isDyingReturn()) return;
    player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, message);
    player.moveTo(session.tile(Common.data.site.arenaArrival));
    session.sealArena();
  });
  Common.later(spawnTicks, () => session.start());
  return true;
}
/** rsprox 227/00100 tick 4749: Escape asks "Are you sure you want to leave?" (Yes./No.); Quick-escape doesn't. */
function escape({ player, objectId }) {
  if (objectId !== Common.ids.locs.boatEscape || !sessionOf(player)) return false;
  Common.api.sendMultiChatboxPrompt(player, "Are you sure you want to leave?", "Yes.", () => leave(player), "No.", () => {});
  return true;
}
function quickEscape({ player, objectId }) {
  if (objectId !== Common.ids.locs.boatEscape || !sessionOf(player)) return false;
  leave(player); return true;
}
/**
 * The climbed handholds are a wall, so the arena has no walk back to the island boat. Wiki
 * (Handholds (The Leviathan)): "Players who wish to leave the Leviathan without teleporting out can
 * click the rowboat after killing it once." Live runs to the boat through the arena and leaves
 * once within ten tiles of its 3x2 footprint: clicking from (2082,6378) walked to (2076,6377) and
 * left the next tick, while from (2071,6372) it left at once (rsprox 243). The approach range
 * also stops a far click from teleporting out of the arena.
 */
const BOAT_REACH = 10;
function boatFromArena(event) {
  if (event.objectId !== Common.ids.locs.boatLeave) return;
  // The fight's own floor says who stands in the arena: its west side reaches further out than the tile climbed onto.
  const hazards = sessionOf(event.player)?.fight?.hazards;
  if (!hazards?.floor.has(Model.key(hazards.playerTile()))) return;
  event.approachRange = BOAT_REACH;
}
function leave(player) {
  const session = sessionOf(player);
  if (!session) return;
  player.moveTo(Common.location(Common.data.site.campReturn));
  session.end();
}
function guardian({ player }) {
  if (!complete(player) || sessionOf(player)) return false;
  player.moveTo(Common.location(Common.data.site.guardianArrival));
  return true;
}
/** Whether this is one of the two stones between the Scar's shores, for a player who has done with the quest that handles them until then. */
const scarStone = ({ player, objectId, location }) => objectId === SCAR_STONE && !!location && location.y === STONES.y && location.z === 0 &&
  STONES.at.includes(location.x) && complete(player);
/** Whether a player stands on one of the stones, in the water: where a crossing cut short leaves them. */
const onStone = (player) => {
  const at = player.getLocation();
  return at.getZ() === 0 && at.getY() === STONES.y && STONES.at.includes(at.getX());
};
/** The shore a player sets off from: neither stone can be walked to, so the click takes them to the last tile before the water. */
const shoreOf = (player) => (player.getLocation().getX() <= STONES.at[0] ? STONES.west : STONES.east);
function stonesFromShore(event) {
  const at = event.object?.getLocation?.();
  const location = at && { x: at.getX(), y: at.getY(), z: at.getZ() };
  if (scarStone({ ...event, location })) event.destination = { x: onStone(event.player) ? event.player.getLocation().getX() : shoreOf(event.player), y: STONES.y, z: 0 };
}
/**
 * rsprox 1703 ticks 5125 and 8248: one click hops 2029,6430 to 2035,6430 over both stones, two tiles every two ticks (seq 741,
 * sound 2461, exact move 30 to 45). Only one who stands on the stone hops on. A click from a stone hops back to the shore beside it.
 */
function cross({ player, objectId, location }) {
  if (!scarStone({ player, objectId, location })) return false;
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = Common.core;
  const at = player.getLocation(), from = shoreOf(player), stranded = onStone(player);
  if (!stranded && (at.getZ() !== 0 || at.getY() !== STONES.y || at.getX() !== from)) return false;
  const { animation, sound, soundDelay, ticks, startCycle, endCycle } = STONES.hop, dx = (from === STONES.west) !== stranded ? 2 : -2;
  const generation = hold(player);
  const hop = (left) => {
    const start = player.getLocation().clone(), landsAt = start.getX() + dx;
    player.getPacketSender().sendSoundEffect(sound, 1, soundDelay, 0);
    TaskManager.submit(landing(new ForceMovementTask(player, ticks,
      new ForceMovement(start, new Location(dx, 0, 0), startCycle, endCycle, dx > 0 ? 1 : 3, animation)), player, onTheWay(player)));
    Common.later(ticks, () => {
      if (left > 1 && !died(player) && player.getLocation().getX() === landsAt && player.getLocation().getY() === STONES.y) hop(left - 1);
      else if (player.isRegistered()) release(player, generation);
    });
  };
  hop(stranded ? 1 : Math.abs(STONES.east - STONES.west) / 2);
  return true;
}
/** One who logs out part way over is saved on the shore beside them: there is no way off a stone on foot. */
function ashore({ player }) {
  if (onStone(player) && complete(player)) player.moveTo(new Common.core.Location(shoreOf(player), STONES.y, 0));
}
function recover({ player }) {
  if (!player.getAttribute(Common.INSIDE_ATTRIBUTE) || sessionOf(player)) return;
  player.setAttribute(Common.INSIDE_ATTRIBUTE, false);
  player.moveTo(Common.location(Common.data.site.campReturn));
}
function grave(request) {
  if (!sessionOf(request.player)) return;
  const [x, y, z] = Common.data.site.campReturn;
  request.tile = { x, y, z };
  if (Common.normalKills(request.player) < 5) request.feeMultiplier = 0.25;
}
function death({ player }) {
  const session = sessionOf(player);
  if (!session) return;
  if (session.fight && !session.fight.awakened && !session.fight.over && !session.fight.stopped) Records.died(player);
  // As in OSRS, unprotected carried items use the outside grave; existing floor loot is lost.
  session.end();
}
function readScoreboard({ player, objectId }) {
  const locs = Common.ids.locs;
  if (![locs.scoreboard, locs.scoreboardNormal, locs.scoreboardAwakened].includes(objectId) || !complete(player)) return false;
  return Records.read(player);
}
function readScoreboardParent(event) {
  // Direct/native event producers may retain the map parent's null name.
  // Keep the fallback restricted to this parent and its normal Read option.
  if (event.objectId !== Common.ids.locs.scoreboard || event.clickType !== 1) return;
  if (readScoreboard(event)) event.handled = true;
}
function attach(api) {
  Records.attach(api);
  api.persistAttribute(Common.INSIDE_ATTRIBUTE, false, { boundToPlace: true });
  api.onObjectInteraction('Rowboat', { Travel: travel, Escape: escape, 'Quick-escape': quickEscape });
  api.onObjectRoute(boatFromArena);
  api.onObjectRoute(stonesFromShore);
  api.onObjectInteraction('Handholds', { Climb: climb });
  api.onObjectInteraction('Stepping Stone', { Cross: cross });
  api.onObjectInteraction('Scoreboard', { Read: readScoreboard });
  api.onBeforeObjectInteraction(readScoreboardParent);
  // Travel only: post-quest it shortcuts to the site, while Talk-to is the Guardian's own
  // conversation (DesertTreasureII's handler), quest page before completion, his standard
  // after-completion ride offer after it.
  api.onNpcInteraction('Catalytic Guardian', { Travel: guardian });
  // The quest talk's accepted ride after Desert Treasure II lands here, as Travel does.
  api.onCustomEvent('leviathan:guardian-arrival', ({ player }) => guardian({ player }));
  api.onPlayerLogin(recover);
  api.onPlayerLogout(ashore);
  api.onPlayerDeath(death);
  api.onCustomEvent('gravestones:grave-location', grave);
}
module.exports = { attach, Session, sessionOf, travel, climb, leave, cross, escape, quickEscape, boatFromArena, stonesFromShore, ashore };
