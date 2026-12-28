/**
 * The Alchemical Hydra's test chamber in Karuulm Slayer Dungeon (Wiki: Alchemical Hydra/Strategies),
 * one private copy per player, following the engine's PrivateArea pattern (as Vorkath's crater):
 * - the Alchemical door from the observation room takes the player into their own chamber, with
 *   their own Hydra; the world's spawn of it there stays out. Orrvor quo Maten warns a player whose items he still
 *   holds first (Retrieval.AlchemicalHydra.js);
 * - the doors are jammed while the Hydra lives ("The door is jammed."); teleporting out still works;
 * - its three vents erupt together every 8 ticks of the world's clock while the player is in the
 *   chamber, between Hydras too, and go off 5 ticks later (rsprox); Fight.eruptVents judges them
 *   2 ticks after each eruption;
 * - an attack on it while it changes form is refused; a player's hit on its shield shows
 *   "The Alchemical Hydra's defences partially absorb your attack!" with the swing (rsprox);
 * - the logout button is refused in the chamber (Wiki: "Players cannot log themselves out of the
 *   test chamber either"); in combat the usual 10-second combat refusal shows, otherwise the
 *   engine's own "You can't log out right now.";
 * - leaving the chamber (the door after a kill, a teleport, death, a dropped connection) ends it,
 *   the Hydra and its pools, currents and fires with it; a player whose connection drops inside
 *   comes back outside;
 * - the Hydra only takes damage from a player on a hydra Slayer task;
 * - the dungeon's extreme heat burns in the chamber too, without the boots or the diary's reward (Wiki).
 */
const Common = require("./Common.AlchemicalHydra");
const { Fight, logHitpointsChange } = require("./Fight.AlchemicalHydra");

const LAIR_ATTRIBUTE = "alchemical-hydra:lair";
// RSProx rev 227 captures 1000471, 1000473, 1000480 and 1000497 show bar 20 in every phase.
const HEALTH_BAR = Object.freeze({ id: 20, width: 120 });
/** The engine's Combat.CLOSE_IN_DISTANCE_ATTRIBUTE: how near an NPC walks in while attacking from range. */
const CLOSE_IN_DISTANCE_ATTRIBUTE = "combat:close-in-distance";

let LairClass = null;

class Lair {
  constructor(player) {
    this.player = player;
    const [minX, maxX, minY, maxY] = Common.data.room.bounds;
    this.bounds = { minX, maxX, minY, maxY };
    this.area = new LairClass(this);
    this.hydra = null;
    this.fight = null;
    /** Hydras killed since the player came in (Working Overtime): leaving ends the lair. */
    this.killed = new WeakSet();
    this.kills = 0;
  }

  /** Counts a Hydra's death once, whoever asks first; returns the kills this visit. */
  recordKill(npc) {
    if (npc && !this.killed.has(npc)) {
      this.killed.add(npc);
      this.kills += 1;
    }
    return this.kills;
  }

  contains(location) {
    const { minX, maxX, minY, maxY } = this.bounds;
    const x = location.getX();
    const y = location.getY();
    return location.getZ() === 0 && x >= minX && x <= maxX && y >= minY && y <= maxY;
  }

  players() {
    return this.player.isRegistered?.() !== false && this.area.getPlayers().includes(this.player) ? [this.player] : [];
  }

  hydraAlive() {
    return Boolean(this.hydra && this.hydra.getHitpoints() > 0 && !this.hydra.isDyingFunction?.());
  }

  spawnHydra() {
    const { NPC, World } = Common.core;
    const hydra = NPC.create(Common.ids.npcs.serpentine, Common.toLocation(Common.data.room.spawn));
    hydra.setHealthBar(HEALTH_BAR);
    hydra.__skipDefaultRespawn = true;
    hydra.__hydraLair = this;
    hydra.setFlag?.("combat:no-regen");
    hydra.getMovementCoordinator?.().setRadius?.(0);
    // It attacks from range while it walks in to 4 tiles of the player (rsprox, issue 6284).
    hydra.setAttribute?.(CLOSE_IN_DISTANCE_ATTRIBUTE, Common.data.combat.closeInDistance);
    this.area.add(hydra);
    World.getAddNPCQueue().push(hydra);
    this.hydra = hydra;
    this.fight = new Fight(this, hydra);
    return hydra;
  }

  /** The chamber's tick, on the player's turn (after the Hydra has moved): the vents, then the fight. */
  tick() {
    const players = this.players();
    if (players.length === 0) return;
    const { every, offAfter, checkAfter } = Common.data.vents;
    const phase = ((Common.worldTick() % every) + every) % every;
    if (phase === 0) this.animateVents(players, Common.ids.seqs.geyser, true);
    else if (phase === offAfter) this.animateVents(players, Common.ids.seqs.geyserOff, false);
    else if (phase === checkAfter && this.fight && this.hydraAlive()) this.fight.eruptVents(players);
    this.fight?.tick(players);
  }

  animateVents(players, seq, erupting) {
    const { locs } = Common.ids;
    for (const [colour, key] of [["blue", "ventBlue"], ["red", "ventRed"], ["green", "ventGreen"]]) {
      const tile = Common.toLocation(Common.data.vents[colour]);
      Common.animateLoc(players, locs[key], tile, seq);
      if (erupting) Common.areaSound(players, "geyser", tile);
    }
  }

  /** After a kill, another Hydra comes back in this chamber: sooner on a league world (data.kill). */
  respawnLater() {
    const { respawnTicks, leagueRespawnTicks } = Common.data.kill;
    const timing = { npc: this.hydra, ticks: respawnTicks, leagueTicks: leagueRespawnTicks };
    Common.api.emitCustomEvent("npc:respawn-ticks", timing);
    Common.later(timing.ticks, () => {
      if (this.area.isDestroyed?.() === true || this.hydraAlive()) return;
      if (this.players().length === 0) return;
      this.spawnHydra();
    });
  }

  destroy() {
    this.fight?.stop();
    this.fight = null;
    this.area.destroy();
    this.hydra = null;
  }
}

function defineAreaClass() {
  const { PrivateArea, Boundary } = Common.core;
  LairClass = class HydraLair extends PrivateArea {
    constructor(lair) {
      const [minX, maxX, minY, maxY] = Common.data.room.bounds;
      super([new Boundary(minX, maxX, minY, maxY, 0)]);
      this.lair = lair;
    }

    getName() {
      return "Alchemical Hydra";
    }

    destroy() {
      if (this.isDestroyed?.() === true) return;
      const addQueue = Common.core.World.getAddNPCQueue();
      const removeQueue = Common.core.World.getRemoveNPCQueue();
      for (const entity of this.entities ?? []) {
        if (!entity?.isNpc?.()) continue;
        const npc = entity.getAsNpc();
        npc.__hydraFight?.stop();
        for (let index = addQueue.indexOf(npc); index !== -1; index = addQueue.indexOf(npc)) addQueue.splice(index, 1);
        if (npc.isRegistered?.() && !removeQueue.includes(npc)) removeQueue.push(npc);
      }
      super.destroy();
    }

    process(mobile) {
      if (mobile === this.lair.player) {
        this.lair.tick();
        // The dungeon's hot floor (KaruulmSlayerDungeon.plugin.js) runs on in here.
        Common.api.emitCustomEvent("karuulm-dungeon:heat", { player: mobile.getAsPlayer() });
        return;
      }
      if (mobile !== this.lair.hydra) return;
      const fight = this.lair.fight;
      const players = this.lair.players();
      if (fight && !fight.stopped && players.length > 0 && mobile.getCombat().getTarget() !== players[0] && !fight.transitioning() && !fight.busy()) {
        mobile.getCombat().attack(players[0]);
      }
    }

    postLeave(mobile, logout) {
      if (mobile?.isPlayer?.() && mobile === this.lair.player) {
        if (logout) mobile.moveTo(Common.toLocation(Common.data.room.outside));
        leaveLair(mobile);
      }
      super.postLeave(mobile, logout);
    }

    isMulti() {
      return false;
    }

    /** `slayer:task-only` (Tasks.Slayer.js): what canAttack refuses for want of a task, asked without a word to the player. */
    refusesOffTask(player, npc) {
      return npc === this.lair.hydra && !Common.onTask(player, npc);
    }

    canAttack(attacker, target) {
      if (!attacker?.isPlayer?.() || target !== this.lair.hydra) return null;
      if (this.refusesOffTask(attacker.getAsPlayer(), target)) {
        attacker.sendMessage(Common.message("noTask"));
        return false;
      }
      if (this.lair.fight?.transitioning()) {
        attacker.sendMessage(Common.message("changingForm"));
        return false;
      }
      return null;
    }
  };
}

function lairOf(player) {
  const lair = player.getAttribute?.(LAIR_ATTRIBUTE);
  return lair instanceof Lair && lair.area.isDestroyed?.() !== true ? lair : null;
}

function leaveLair(player) {
  const lair = player.getAttribute?.(LAIR_ATTRIBUTE);
  player.setAttribute?.(LAIR_ATTRIBUTE, null);
  if (lair instanceof Lair) lair.destroy();
}

function enterLair(player, entry = Common.toLocation(Common.data.room.entry)) {
  leaveLair(player);
  const lair = new Lair(player);
  player.setAttribute(LAIR_ATTRIBUTE, lair);
  player.moveTo(entry);
  const current = player.getArea?.();
  if (current && current !== lair.area) current.leave(player, false);
  lair.area.enter(player);
  lair.spawnHydra();
  return lair;
}

/** The door's row (y) the player is on, of the two door tiles; the lower one otherwise. */
function doorRow(player) {
  const rows = Common.data.room.doorTiles.map(([, y]) => y);
  const y = player.getLocation().getY();
  return rows.includes(y) ? y : rows[rows.length - 1];
}

/** The door's sounds as it lets the player through (rsprox: 4129, then 4102 two ticks in). */
function doorSounds(player, y) {
  const [x] = Common.data.room.doorTiles[0];
  const tile = new Common.core.Location(x, y, 0);
  Common.areaSound([player], "door", tile);
  Common.areaSound([player], "doorClose", tile);
}

/** From the observation room, a tile through the door into the player's own chamber. */
function goThroughDoor(player) {
  const y = doorRow(player);
  const [doorX] = Common.data.room.doorTiles[0];
  // His warning leaves time to be elsewhere.
  if (lairOf(player) || player.getHitpoints() <= 0 || !player.getLocation().isWithinDistance(new Common.core.Location(doorX, y, 0), 2)) return;
  enterLair(player, new Common.core.Location(doorX + 1, y, 0));
  doorSounds(player, y);
}

/**
 * The Alchemical door: through it a tile into the chamber from the observation room, or a tile out
 * once the Hydra is dead (rsprox: the player steps across the door's own row).
 */
function openDoor({ player, objectId }) {
  if (!Common.ids.locs.door.includes(objectId)) return false;
  const [minX, maxX, minY, maxY] = Common.data.room.bounds;
  const at = player.getLocation();
  const inside = at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY;
  const y = doorRow(player);
  const [doorX] = Common.data.room.doorTiles[0];
  if (!inside) {
    if (!require("./Retrieval.AlchemicalHydra").warn(player)) goThroughDoor(player);
    return true;
  }
  const lair = lairOf(player);
  if (lair?.hydraAlive()) {
    player.sendMessage(Common.message("doorLocked"));
    return true;
  }
  player.moveTo(new Common.core.Location(doorX, y, 0));
  doorSounds(player, y);
  leaveLair(player);
  return true;
}

/** "combat:hit-queued": the swing's hit on its shield shows the absorb line at once (rsprox). */
function absorbedHit({ player, target, hit }) {
  if (!player || !Common.isHydra(target)) return;
  const fight = target.__hydraFight;
  if (!fight || !fight.shielded || fight.enraged || fight.transitioning()) return;
  if ((hit?.getTotalDamage?.() ?? 0) <= 0) return;
  Common.spam(player, Common.message("absorbed"));
}

/** The world's own Hydra in the chamber stays out: each player gets theirs. */
function blockWorldSpawn(event) {
  if (event.npcId !== Common.ids.npcs.serpentine || !event.location) return;
  const [minX, maxX, minY, maxY] = Common.data.room.bounds;
  const x = event.location.getX?.() ?? event.location.x;
  const y = event.location.getY?.() ?? event.location.y;
  if (x >= minX && x <= maxX && y >= minY && y <= maxY) event.allow = false;
}

/** A hit on the Hydra: off task it does nothing; shielded it does a quarter; past a threshold it changes phase. */
function hydraHit({ npc, hit }) {
  if (!Common.isHydra(npc)) return;
  const fight = npc.__hydraFight;
  const attacker = hit.getAttacker?.();
  const parts = hit.getHits?.() ?? [];
  const offTask = attacker?.isPlayer?.() && !Common.onTask(attacker.getAsPlayer(), npc);
  for (const part of parts) part.setDamage(offTask || !fight ? (offTask ? 0 : part.getDamage()) : fight.reduce(part.getDamage()));
  hit.updateTotalDamage?.();
  if (fight && !fight.enraged) {
    const total = parts.reduce((sum, part) => sum + part.getDamage(), 0);
    // All due hits are resolved before their queued damage is applied.
    const queued = npc.getCombat().getHitQueue().getQueuedDamage();
    const room = Math.max(0, npc.getHitpoints() - queued - 1);
    if (total > room) {
      let over = total - room;
      for (const part of [...parts].reverse()) {
        const cut = Math.min(over, part.getDamage());
        part.setDamage(part.getDamage() - cut);
        over -= cut;
      }
      hit.updateTotalDamage?.();
    }
  }
}

/**
 * `combat:damage-apply`: a thrall's, recoil's or vengeance's hit skips hydraHit, so its shield
 * applies as the hit lands (Wiki, Alchemical Hydra/Strategies: it "reduces incoming damage by 75%").
 * The pre-enrage death guard already covers these hits (Kills.AlchemicalHydra.js).
 */
function directHydraHit({ target, hit }) {
  if (!hit?.getOrigin?.() || !Common.isHydra(target)) return;
  const fight = target.__hydraFight;
  if (fight) hit.setDamage(fight.reduce(hit.getDamage()));
}

/** The Flask of Fervour's explosion is halted by the shield too (Wiki: normal damage once it is lured over the correct vent). */
function flaskOnHydra(blast) {
  if (Common.isHydra(blast.npc)) blast.damage = blast.npc.__hydraFight?.reduce(blast.damage) ?? blast.damage;
}

/** The logout button in the chamber: refused (Wiki); the combat refusal, when it applies, is left to show. */
function holdLogout(event) {
  const { player } = event;
  const lair = lairOf(player);
  if (!lair || !lair.contains(player.getLocation())) return;
  if (player.inLogoutCombat?.() === true) return;
  event.allow = false;
}

function leaveWorld({ player }) {
  if (lairOf(player)) player.moveTo(Common.toLocation(Common.data.room.outside));
  leaveLair(player);
}

/** Orrvor quo Maten keeps a death's items (Retrieval.AlchemicalHydra.js); kept ones that don't fit lie by the door (ours). */
function graveOutside(request) {
  if (!lairOf(request.player)) return;
  const [x, y, z = 0] = Common.data.room.outside;
  request.tile = { x, y, z };
}

function attach(api) {
  defineAreaClass();
  api.onObjectInteraction("Alchemical door", { Open: openDoor, "Quick-open": openDoor });
  api.onCanSpawnNpc(blockWorldSpawn);
  api.onCustomEvent("gravestones:grave-location", graveOutside);
  api.onNpcHitModify(hydraHit);
  api.onCustomEvent("combat:damage-apply", directHydraHit);
  api.onCustomEvent("league:flask-of-fervour-damage", flaskOnHydra);
  api.onCustomEvent("combat:hit-queued", absorbedHit);
  api.onCustomEvent("skills:current-level-changed", logHitpointsChange);
  api.onCanLogout(holdLogout);
  api.onPlayerLogout(leaveWorld);
  api.onPlayerDisconnect(leaveWorld);
}

module.exports = { attach, Lair, lairOf, enterLair, leaveLair, openDoor, goThroughDoor, blockWorldSpawn, hydraHit, absorbedHit, holdLogout, LAIR_ATTRIBUTE };
