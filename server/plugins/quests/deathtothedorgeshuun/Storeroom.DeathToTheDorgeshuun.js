/**
 * Death to the Dorgeshuun: the H.A.M. storerooms below the hideout.
 *
 * The snipe (stage 5) runs in the player's own copy of the storerooms: their quest guards (4516-4520, Talk-to
 * only) and Zanik, without the shared guards or other players. The cache keeps the quest guards apart from the
 * storeroom guards (4522-4526, Pickpocket, Attack and Talk-to), and the Wiki's quest-time guards "cannot be attacked
 * directly". Ours: each quest guard stands on the tile of the storeroom guard with its number, since no source
 * places them and the cache numbers the two sets alike (dttd_ham_guard_N, dttd_ham_guard_N_postquest). The cache's
 * extra guard (4521), presumably the arresting one, is not spawned: being caught at the listening door plays as
 * dialogue. The quest guards stand still.
 *
 * The storeroom guards are shared world spawns that patrol (Wiki, H.A.M. Storerooms 15302533: "While guards are
 * patrolling"). Each walks its own corridor from its spawn tile to the far end and back, a tile a tick, and stands
 * five ticks on each end tile (`ROUTES`; YouTube, 2021, 1:48-10:36, and YouTube, 2023, 2:53-3:20). Two corners are
 * end tiles of two rounds. Ours: a guard whose next tile is an end tile another guard or a player stands on turns one
 * tile short of it and stands there as if on it, since the 2023 video's west guard turns back at the south-west corner,
 * where the stopped south guard stands, and no recording shows the tile it turns on. Ours: a player on any other tile
 * of a round holds the guard until they move, as any NPC waits, since no recording shows a guard meeting a player in
 * its corridor. Ours: a guard whose next tile mid-round another NPC holds (a guard off its own round) turns back at
 * once without a stand, since a fight there would otherwise hold it as long as it lasts, and no recording shows two
 * guards meeting. Ours: a guard walking back onto its round or home walks through other guards, since in the one-tile
 * corridors no route leads around another guard; two guards may share a tile for a moment. Ours: a guard that steps off
 * a tile another guard still stands on raises that guard's NPC flag again (the engine's stacking rule lowers it then),
 * so a guard keeps its tile shut while it stands there; a player crossing a guard lowers its flag as the engine does
 * everywhere, and a guard fighting beside its target stays open, as the engine's captured rule leaves any NPC idle
 * beside its target (docs/entity-collision.md, "Stacking"). Wiki (H.A.M. Storerooms 15302533):
 * - A patrolling guard attacks a player who tries a storeroom door in its line of sight ("attempt to open doors"),
 *   saying "Hey! Get away from that door!" in a chathead first (YouTube, 2021, 1:54). Ours: Pick-lock counts as well as
 *   Open, as older revisions say a guard attacks when "you try to pick the locks"; only a try from the corridor counts,
 *   since from the room the door needs no picking. The engine's leash holds: a guard lets go of a player more than
 *   eight tiles from its spawn, so a guard that sees a try that far from its spawn warns, targets the player a tick,
 *   then walks home and the pick goes through, and no guard can hold the south-east room's door (its corridor tile
 *   2577,5192 is nine tiles from the east guard's spawn and eleven from the south guard's). The 2021 video's warnings
 *   without an attack (3:39.7 and 5:35.0) may be this: a frame reading puts them at that door.
 * - A guard a player failed to pickpocket stops patrolling, returns to its start position and attacks nobody any more:
 *   it finishes its round to its spawn tile and stands there (YouTube, 2026, 27:45-27:51). It stays calm until it
 *   respawns (a respawned guard patrols at once: YouTube, 2021, 2:02) or until a Talk-to, after whose dialogue it
 *   patrols again (RuneNation 2016: "after the dialogue the guard will resume patrolling"). Ours: a calm guard still
 *   walking home counts as stopped for the Talk-to, since the guide names no exception.
 * - A guard spoken to without H.A.M. robes attacks. The full set counts, as the Wiki's older text says ("fully
 *   equipped with full H.A.M. Robes"); with it the transcript's dialogue plays, and "Make me!" makes him attack (older
 *   revisions, for example 14830065: "will not become hostile unless you say \"Make me!\""). Ours: the attack comes
 *   without a line, since no source records one.
 * Ours: a guard that fights stops patrolling, and once the fight ends walks back to the nearest tile of its round and
 * goes on from there the way it went, since no source shows a guard after a fight; one the engine sends home from a
 * fight (its target out of range) walks to its spawn first, as any monster does.
 * Ours: a calm guard, or one already fighting someone else, answers a robe-less Talk-to with the dialogue and ends it
 * on "Make me!", since the Wiki's "will no longer attack" has no exception for a Talk-to and a guard fights one player
 * at a time. Ours: a guard already fighting the talker says nothing and fights on, since a guard mid-fight does not
 * chat. Ours: a guard in its death (0 hitpoints) answers no Talk-to, as it answers no door try.
 * Pickpocketing them (pickpocketing.json `ham_storeroom_guard`) needs the snipe done. Ours: internal stage 6, the stage
 * after the snipe, as the Wiki's "progressed at least halfway" (H.A.M. Hideout) names no step and the transcript puts
 * the storeroom guards' dialogue after the capture.
 *
 * The videos: 2021 https://www.youtube.com/watch?v=HTsAXRUkAhU, 2023 https://www.youtube.com/watch?v=m8FpSbzquxo and
 * 2026 https://www.youtube.com/watch?v=DV69LjVXl60. RuneNation 2016:
 * https://runenation.org/runescapeguides/osrs/osrs-merchanting/683-ironman-deadman-mode-osrs-old-school-money-making-guide-death-to-dorgeshuun
 */

/** Every storeroom guard's spawn tile (npc-spawns.json), in id order from 4522; the quest guard of each number too. */
const GUARD_TILES = Object.freeze([[2566, 5189], [2566, 5201], [2567, 5195], [2577, 5201], [2567, 5202]]);
/** Each storeroom guard's round: its spawn tile and the far end of its corridor (YouTube, 2021, 1:48-10:36). */
const ROUTES = Object.freeze({
  4522: [[2566, 5189], [2577, 5189]],
  4523: [[2566, 5201], [2566, 5189]],
  4524: [[2567, 5195], [2576, 5195]],
  4525: [[2577, 5201], [2577, 5189]],
  4526: [[2567, 5202], [2576, 5202]],
});
/** The ticks a guard stands on each end tile of its round. */
const END_TICKS = 5;
const DOOR_WARNING = "Hey! Get away from that door!";

/** Back onto the round at its tile nearest `at`, going on the way it went (inwards from an end tile). */
function rejoin(state, at) {
  const off = ([x, y]) => Math.abs(x - at.getX()) + Math.abs(y - at.getY());
  state.index = state.tiles.reduce((best, tile, index) => (off(tile) < off(state.tiles[best]) ? index : best), 0);
  if (state.index === 0) state.step = 1;
  if (state.index === state.tiles.length - 1) state.step = -1;
}

/** The tiles of a straight round, one a tick, from its first end to its second. */
function roundTiles([from, to]) {
  const tiles = [];
  let [x, y] = from;
  for (;;) {
    tiles.push([x, y]);
    if (x === to[0] && y === to[1]) return tiles;
    x += Math.sign(to[0] - x);
    y += Math.sign(to[1] - y);
  }
}

/**
 * `zone`: the storerooms, every corridor and room; `snipeDone(player)`: the quest is past the snipe;
 * `guardsShot(player)`: the quest guards already shot (bit i for guard 4516 + i); `wearingRobes(player)`: the full
 * H.A.M. robes worn.
 */
module.exports = function attachStoreroom(api, { zone, snipeDone, guardsShot, wearingRobes }) {
  const core = api.core;
  const inStoreroom = (location) => location.getZ() === 0
    && location.getX() >= zone.minX && location.getX() <= zone.maxX
    && location.getY() >= zone.minY && location.getY() <= zone.maxY;
  const { NpcIdentifiers: N } = core;
  const QUEST_GUARD_IDS = Object.freeze([N.GUARD_65, N.GUARD_66, N.GUARD_67, N.GUARD_68, N.GUARD_69]);
  const STOREROOM_GUARD_IDS = new Set([N.GUARD_71, N.GUARD_72, N.GUARD_73, N.GUARD_74, N.GUARD_75]);
  /** Storeroom guards a player failed to pickpocket: they walk home, stand there and attack nobody. */
  const calm = new WeakSet();
  /** Each guard's place on its round; a respawned guard is a new NPC and starts from its spawn tile. */
  const patrols = new WeakMap();
  /** Calm guards a player talked to: they patrol again once that player's dialogue ends. */
  const restarts = new WeakMap();
  /** Each player's copy of the storerooms during the snipe. */
  const snipes = new Map();

  function createSnipe(player) {
    return new (class StoreroomSnipe extends core.PrivateArea {
      constructor() {
        super([new core.Boundary(zone.minX, zone.maxX, zone.minY, zone.maxY, 0)]);
        this.owner = player;
        this.guards = new Set();
      }
      postLeave(mobile, logout) {
        if (mobile === this.owner) snipes.delete(this.owner);
        super.postLeave(mobile, logout);
      }
      destroy() {
        if (this.isDestroyed()) return;
        // Only the guards end with the copy; Zanik follows the player out.
        for (const entity of [...this.entities]) {
          if (entity === this.owner || this.guards.has(entity) || entity?.isNpc?.() !== true) continue;
          this.detach(entity);
          entity.setArea(null);
        }
        super.destroy();
      }
    })();
  }

  /** Puts a stage-5 player who is in the storerooms in their own copy, with the quest guards not yet shot. */
  function enterSnipe(player) {
    if (snipes.has(player)) return snipes.get(player);
    const area = createSnipe(player);
    snipes.set(player, area);
    area.enter(player);
    const shot = guardsShot(player);
    for (let i = 0; i < QUEST_GUARD_IDS.length; i++) {
      if (shot & (1 << i)) continue;
      const [x, y] = GUARD_TILES[i];
      const guard = api.spawnNpc({ id: QUEST_GUARD_IDS[i], x, y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
      if (!guard) continue;
      area.guards.add(guard);
      area.add(guard);
    }
    return area;
  }

  /** Brings an NPC of the player's (Zanik) into their copy of the storerooms, so they still see it. */
  function adopt(player, npc) {
    const area = snipes.get(player);
    if (area && !area.isDestroyed() && npc && npc.getArea?.() !== area) area.add(npc);
  }

  /** Whether `npc` is one of the player's own quest guards. */
  const isSnipeGuard = (player, npc) => snipes.get(player)?.guards.has(npc) === true;

  /** The engine's flag for an NPC that steps onto other NPCs (players still stop it). */
  const THROUGH_NPCS = core.NPC?.WALK_THROUGH_NPCS_FLAG ?? "movement:walk-through-npcs";

  /** Whether another NPC stands on the tile (x, y), as the NPC flag that stops `npc`'s steps. */
  const npcOn = ([x, y], npc) =>
    core.World.isNpcOccupyingTile(new core.Location(x, y, 0), npc, 1, npc.getPrivateArea(), true);

  const attacks = (npc) => npc.isRegistered() && npc.getHitpoints() > 0 && !calm.has(npc) && !npc.getCombat().getTarget();

  /** `npc` attacks `player`: the engine walks it while it fights. */
  function fight(npc, player) {
    npc.setScriptedMovement(false);
    npc.getMovementQueue().reset();
    npc.getCombat().attack(player);
  }

  function startPatrol(npc) {
    const ends = ROUTES[npc.getId()];
    if (!ends) return null;
    const at = npc.getLocation();
    const state = {
      tiles: roundTiles(ends), index: 0, step: 1, wait: 0, away: false, rejoined: false,
      // The tile it stood on at the patrol's last tick, for the guards it leaves behind there.
      tile: [at.getX(), at.getY(), at.getZ()],
      // A new NPC's movement coordinator is home; one the engine sends home from a fight is not.
      home: npc.getMovementCoordinator().getCoordinateState(),
    };
    patrols.set(npc, state);
    npc.setScriptedMovement(true);
    npc.getMovementQueue().reset();
    return state;
  }

  /**
   * Whether `npc` walks back onto its round (after a fight, the engine's walk home included, or any move off it) or
   * home (calm, to its spawn tile), with the engine walking it or a step of that walk queued. Ours: meanwhile it walks
   * through other guards, since in the one-tile corridors no route leads around another guard; two guards may share a
   * tile for a moment.
   */
  function walkingBack(npc, state) {
    if (npc.getHitpoints() <= 0 || npc.getCombat().getTarget()) return false;
    if (state.away && npc.getMovementCoordinator().getCoordinateState() !== state.home) {
      return !npc.getLocation().equals(npc.getSpawnPosition());
    }
    return (state.away || (calm.has(npc) && state.index !== 0)) && npc.getMovementQueue().size() > 0;
  }

  /**
   * One tick of a storeroom guard's patrol, after the NPC has moved this tick: notes the step it took and queues the
   * next one. A calm guard stops on its spawn tile; the engine walks one that fights, and once the fight is over (and
   * any walk home the engine gives it) the guard walks back onto its round. Only a guard walking back or home holds
   * the walk-through flag, and only while the engine walks it or a step is queued, so the engine keeps processing it
   * until the walk ends.
   */
  function patrol(npc) {
    const state = patrols.get(npc) ?? startPatrol(npc);
    if (!state) return;
    walkRound(npc, state);
    npc.setFlag(THROUGH_NPCS, walkingBack(npc, state));
    raiseLeftBehind(npc, state);
  }

  /**
   * After `npc` has stepped off a tile, raises the NPC flag of every storeroom guard still standing there, which the
   * engine's stacking rule (docs/entity-collision.md, "Stacking") lowers as it leaves. Ours: a guard keeps its tile shut
   * while it stands there, so a stack with another guard does not leave it open to others; a player crossing it lowers
   * its flag as the engine does everywhere. A guard with a target is left to the engine, which leaves one idle beside
   * its target open (recordings 3323, 90, 1453, 821 and local 1002451).
   */
  function raiseLeftBehind(npc, state) {
    const at = npc.getLocation();
    const [x, y, z] = state.tile;
    state.tile = [at.getX(), at.getY(), at.getZ()];
    if (x === at.getX() && y === at.getY() && z === at.getZ()) return;
    for (const other of core.World.getNpcsNear(new core.Location(x, y, z), 0, npc.getPrivateArea())) {
      if (other !== npc && STOREROOM_GUARD_IDS.has(other.getId()) && !other.getCombat().getTarget()) {
        core.World.raiseNpcFlags(other);
      }
    }
  }

  function walkRound(npc, state) {
    const talker = restarts.get(npc);
    if (talker && !(talker.isRegistered() && talker.getDialogueManager().isActive())) {
      restarts.delete(npc);
      calm.delete(npc);
      state.wait = 0;
    }
    if (npc.getHitpoints() <= 0) return;
    const queue = npc.getMovementQueue();
    if (npc.getCombat().getTarget()) {
      if (npc.isScriptedMovement()) {
        npc.setScriptedMovement(false);
        queue.reset();
      }
      Object.assign(state, { away: true, rejoined: false, wait: 0 });
      return;
    }
    // A guard that fought: `fight` hands its walk to the engine.
    if (!npc.isScriptedMovement()) Object.assign(state, { away: true, rejoined: false });
    const at = npc.getLocation();
    const isAt = ([x, y]) => at.getX() === x && at.getY() === y;
    const last = state.tiles.length - 1;
    if (!state.away) {
      const next = state.index + state.step;
      if (next >= 0 && next <= last && isAt(state.tiles[next])) {
        state.index = next;
        if (next === 0 || next === last) {
          state.wait = END_TICKS;
          state.step = -state.step;
          return;
        }
      }
      if (queue.size() > 0) {
        const end = next === 0 || next === last;
        const blocked = queue.wasBlockedByDynamicOccupancy();
        if (!end && blocked && state.index > 0 && state.index < last && npcOn(state.tiles[next], npc)) {
          // Another NPC on the tile ahead mid-round (a guard off its own round, fighting there): the guard turns back
          // at once, without a stand.
          queue.reset();
          state.step = -state.step;
        } else {
          // Another guard or a player on the end tile ahead (the corners are shared): the guard turns one tile short
          // of it, as if there; a calm guard, which walks through guards, waits for a player there to move.
          if (!end || !blocked || (calm.has(npc) && next === 0)) return;
          queue.reset();
          state.wait = END_TICKS;
          state.step = -state.step;
          return;
        }
      }
      // Moved off its round by something else: back onto it.
      if (!isAt(state.tiles[state.index])) state.away = true;
    }
    if (state.away) {
      if (npc.getMovementCoordinator().getCoordinateState() !== state.home) return;
      if (!state.rejoined) {
        npc.setScriptedMovement(true);
        queue.reset();
        rejoin(state, at);
        state.rejoined = true;
      }
      const [x, y] = state.tiles[state.index];
      if (!isAt(state.tiles[state.index])) {
        if (queue.size() === 0) core.PathFinder.calculateWalkRoute(npc, x, y, true);
        return;
      }
      state.away = false;
      state.rejoined = false;
    }
    if (calm.has(npc) && state.index === 0) return;
    if (state.wait > 0 && --state.wait > 0) return;
    const [x, y] = state.tiles[state.index + state.step];
    queue.walkStep(x - at.getX(), y - at.getY());
  }

  /** The storerooms: their guards walk their rounds while the region is active. */
  class StoreroomPatrols extends core.Area {
    constructor() {
      super([new core.Boundary(zone.minX, zone.maxX, zone.minY, zone.maxY, 0)]);
    }
    process(mobile) {
      if (mobile.isNpc() && STOREROOM_GUARD_IDS.has(mobile.getId())) patrol(mobile.getAsNpc());
    }
    postLeave(mobile, logout) {
      // A guard taken out of the storerooms is walked no more, so it walks back nowhere.
      if (mobile.isNpc() && STOREROOM_GUARD_IDS.has(mobile.getId())) mobile.setFlag(THROUGH_NPCS, false);
      super.postLeave(mobile, logout);
    }
  }

  /** A patrolling storeroom guard that sees a player try a door warns them and attacks; the nearest, when several do. */
  function doorTried({ player }) {
    const at = player.getLocation();
    if (!inStoreroom(at)) return;
    const area = player.getPrivateArea();
    const span = Math.max(zone.maxX - zone.minX, zone.maxY - zone.minY);
    const distance = (npc) => Math.max(Math.abs(npc.getLocation().getX() - at.getX()),
      Math.abs(npc.getLocation().getY() - at.getY()));
    const guard = core.World.getNpcsNear(at, span, area)
      .filter((npc) => STOREROOM_GUARD_IDS.has(npc.getId()) && attacks(npc)
        && core.RegionManager.canProjectileAttackBounds(npc.getLocation(), at, npc.getSize(), npc.getSize(), 1, 1, area))
      .sort((a, b) => distance(a) - distance(b))[0];
    if (!guard) return;
    const { DialogueChainBuilder, NpcDialogue } = core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, guard.getId(), DOOR_WARNING)));
    fight(guard, player);
  }

  /** `thieving:failure`: a storeroom guard a player failed to pickpocket stops attacking and goes home. */
  function caughtPickpocket({ method, npcId, npc }) {
    if (method !== "pickpocket" || !npc || !STOREROOM_GUARD_IDS.has(npcId)) return;
    calm.add(npc);
    restarts.delete(npc);
  }

  /**
   * `thieving:pickpocket-target`: no pickpocketing before the snipe is done. The `quest` field would ask for the whole
   * quest, so the stage is checked here. A player in the snipe sees only the quest guards, which have no Pickpocket,
   * so this only refuses one who reaches the storeroom guards some other way; the click is then left unanswered.
   */
  function pickpocketTarget(request) {
    if (request.target && STOREROOM_GUARD_IDS.has(request.npcId) && !snipeDone(request.player)) {
      request.target = null;
    }
  }

  /**
   * Talk-to on a storeroom guard: without the robes he attacks; with them, or when calm or fighting someone else (Ours,
   * as the module header says), he sends the player away. A calm guard patrols again once the dialogue ends. Ours: a
   * guard already fighting the talker says nothing and fights on, since a guard mid-fight does not chat; a guard in its
   * death says nothing and attacks nobody, as it answers no door try.
   */
  function talkGuard({ player, npcId, npc }) {
    if (!STOREROOM_GUARD_IDS.has(npcId) || !npc) return false;
    if (npc.getHitpoints() <= 0) return true;
    const stopped = calm.has(npc);
    if (npc.getCombat().getTarget() === player) {
      calm.delete(npc);
      return true;
    }
    if (!wearingRobes(player) && attacks(npc)) fight(npc, player);
    else sendAway(player, npc, npcId);
    if (stopped) restarts.set(npc, player);
    return true;
  }

  /**
   * The transcript's "Talking to a guard below the trapdoor". "Make me!" makes him attack when he can (older Wiki
   * revisions). Ours: "What's down here?" ends the chat, as the transcript records no reply to it.
   */
  function sendAway(player, npc, npcId) {
    const { DialogueChainBuilder, NpcDialogue, OptionDialogue, PlayerDialogue } = core;
    const dialogues = player.getDialogueManager();
    const answer = (option) => {
      if (Number(option) !== 1) {
        player.getPacketSender().sendInterfaceRemoval();
        if (Number(option) === 2 && attacks(npc)) fight(npc, player);
        return;
      }
      dialogues.startDialogues(new DialogueChainBuilder().add(
        new PlayerDialogue(0, "All right."),
        new NpcDialogue(1, npcId, "Run along then. If I catch you again you're in trouble!"),
      ));
    };
    dialogues.startDialogues(new DialogueChainBuilder().add(
      new NpcDialogue(0, npcId, "Ordinary members aren't allowed down here! You should get back upstairs."),
      new OptionDialogue(1, { executeOption: answer }, "All right", "Make me!", "What's down here?"),
    ));
  }

  api.registerArea(new StoreroomPatrols());
  api.onCustomEvent("thieving:locked-door", doorTried);
  api.onCustomEvent("thieving:failure", caughtPickpocket);
  api.onCustomEvent("thieving:pickpocket-target", pickpocketTarget);

  return { enterSnipe, adopt, isSnipeGuard, talkGuard };
};

module.exports._test = { ROUTES, END_TICKS, roundTiles, rejoin };
