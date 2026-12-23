const Common = require('./Common.Leviathan');
const { Fight } = require('./Fight.Leviathan');
const Records = require('./Records.Leviathan');
// Revision241 cache locations, independently checked for Travel actions.
const CAMP_BOAT = 49212, ISLAND_BOAT = 49213, SCAR_STONE = 49209;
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
class Session {
  constructor(player) {
    this.player = player; this.awakened = false; this.ended = false; this.fight = null; this.perfectKills = 0;
    this.previousNpcViewDistance = player.getNpcViewDistance();
    player.setNpcViewDistance(Math.max(this.previousNpcViewDistance, Common.data.npcViewDistance));
    this.area = new (areaClass())(); this.area.session = this;
    const { sourceChunkX, sourceChunkY, width, height, planes } = Common.data.instance;
    for (const z of planes) for (let x = 0; x < width; x++) for (let y = 0; y < height; y++)
      this.area.setChunk(z, x, y, { sourceChunkX: sourceChunkX + x, sourceChunkY: sourceChunkY + y, sourcePlane: z, rotation: 0 });
    this.tails = Common.data.tails.map(({ npc, tile, face }) => {
      const tail = this.spawn(Common.ids.npcs[npc], tile);
      if (tail) {
        tail.setScriptedMovement(true);
        tail.getMovementQueue().setBlockMovement(true);
        tail.setFace(Common.core.Direction[face]);
      }
      return tail;
    }).filter(Boolean);
    // rsprox 227 (00100 tick 4743, 01751 tick 12491): on arrival the island rowboat is the
    // Escape/Quick-escape boat (49215); the kill turns it into the Travel boat (49214).
    Common.replaceLoc(this.area, Common.data.site.islandBoat, Common.ids.locs.boatEscape);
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
  tile(tile) { return Common.tile(this.area, tile); }
  sourceTile(tile) { return Common.sourceTile(this.area, tile); }
  spawn(id, tile) {
    const at = this.tile(tile), npc = Common.api.spawnNpc({ id, x: at.getX(), y: at.getY(), z: at.getZ(), owner: this.player, ownerOnly: true, wanderRadius: 0 });
    if (npc) { npc.__skipDefaultRespawn = true; this.area.add(npc); }
    return npc;
  }
  biteTails() {
    for (const tail of this.tails) {
      const entry = Common.data.tails.find(entry => Common.ids.npcs[entry.npc] === tail.getId());
      if (tail.isRegistered() && entry) Common.animate(tail, entry.bite);
    }
  }
  start() {
    if (this.ended || this.fight && !this.fight.over) return;
    this.fight?.stop();
    const fight = new Fight(this); this.fight = fight; fight.start();
    const { Task, TaskManager } = Common.core;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, null, false); }
      execute() {
        if (fight.stopped || fight.session.ended || fight.session.fight !== fight) { this.stop(); return; }
        fight.process();
      }
    })());
  }
  scheduleRespawn(fight) {
    Common.later(Common.data.inferred.respawnTicks, () => {
      if (!this.ended && this.fight === fight) this.start();
    });
  }
  end() {
    if (this.ended) return;
    this.ended = true; sessions.delete(this.player); this.fight?.stop();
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
 * click the rowboat after killing it once." From the arena floor the boat's op runs where the
 * player stands instead of routing to a loc they can no longer reach.
 */
function boatFromArena(event) {
  if (event.objectId !== Common.ids.locs.boatLeave) return;
  const session = sessionOf(event.player);
  if (!session) return;
  const at = event.player.getLocation();
  if (session.sourceTile(at)[0] < Common.data.site.arenaArrival[0]) return;
  event.destination = { x: at.getX(), y: at.getY(), z: at.getZ() };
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
function cross({ player, objectId, location }) {
  if (objectId !== SCAR_STONE || location?.y !== 6430 || location.z !== 0 ||
      ![2031, 2033].includes(location.x) || !complete(player)) return false;
  const at = player.getLocation();
  if (at.getZ() !== 0 || Math.abs(at.getY() - 6430) > 2 || at.getX() < 2027 || at.getX() > 2037) return false;
  // Finish on the verified shore, never on the blocked water between the two stones.
  player.getMovementQueue().reset();
  player.moveTo(new Common.core.Location(at.getX() <= 2032 ? 2035 : 2029, 6430, 0));
  return true;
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
  api.onObjectInteraction('Handholds', { Climb: climb });
  api.onObjectInteraction('Stepping Stone', { Cross: cross });
  api.onObjectInteraction('Scoreboard', { Read: readScoreboard });
  api.onBeforeObjectInteraction(readScoreboardParent);
  api.onNpcInteraction('Catalytic Guardian', { 'Talk-to': guardian, Travel: guardian });
  api.onPlayerLogin(recover);
  api.onPlayerDeath(death);
  api.onCustomEvent('gravestones:grave-location', grave);
}
module.exports = { attach, Session, sessionOf, travel, climb, leave, cross, escape, quickEscape, boatFromArena };
