/**
 * The Judge of Yama, A Kingdom Divided's fight on the pier (two RSProx recordings, rev 243: fight A, ticks
 * 2818-3162, from his last line until the player dies, and fight B, ticks 3936-4181, from the portal until he does).
 *
 * - The pier is a copy of the map from 1616,5888. He stands on 1658,5918 with invisible blocking locs under him,
 *   turned to the player, and never moves; the player starts on 1676,5920. His hitpoints show on the boss bar.
 * - After his last line the player is thrown there and can act at once. By the portal the screen fades out, the
 *   player is there 3 ticks later and can act 2 ticks after that, and the bar comes with his first wave.
 * - His first turn is 2 ticks after the player can act. Beside him (as the player ended the tick before) he swings and
 *   turns again 4 ticks later; otherwise he sends a wave and turns again 6 ticks later.
 * - A wave is three fires on the pier's four rows, one row left out at random. They appear at x 1663, move a tile
 *   east each tick to x 1688, play their end a tick after that and are gone the next.
 * - A fire burns a player who ends a tick on its tile, or who passes through it on its row, the tick after: 16-20
 *   through Protect from Melee (the only prayer on in either fight; that no other prayer stops it is ours), then five
 *   ticks of 1 or 2, which a new hit starts again. The burn's sound is sent a tick ahead: with the hit and with every
 *   burn but the last, on a dying player too. The same fire can hit twice. For a run through the wall, the row that
 *   counts is the one the first step reached: ours, from the three passes recorded.
 * - He is in the player's view from their arrival, 18 tiles away, as every NPC on the pier is (the large NPC update).
 * - Three times he throws the player back up the pier: on his turn he casts (69, sound 201), and a tick later the player
 *   is on x 1676, on any of the four rows, their attack over. His next turn is 3 ticks after the cast. He does it on his
 *   first turn at 75%, 50% and 25% of his hitpoints or less, not counting a hit that lands on that same tick (fight A
 *   tick 3134, fight B ticks 3993 and 4058: he still swings). The quarters are fitted: all six recorded throws bound
 *   them, to 189-211, 129-134 and 64-67 of 260.
 * - Ours: one throw for a hit that passes two of them, the same throw for a player who isn't beside him, fires already
 *   on the pier going on, and no throw when either of them is dead, or the player gone, by the tick it would land.
 */
const JUDGE = 10938; // akd_judge_of_yama_combat
const WAVE = 10939; // akd_judge_wave
const BLOCKER = 26209; // invisible_type8_blocking
const NO_RETALIATE_FLAG = "combat:no-retaliate";

const PIER = Object.freeze({ sourceChunk: [202, 736], size: 13, rows: [5918, 5919, 5920, 5921] });
const COPY = Object.freeze([1616, 1719, 5888, 5991, 0]);
const JUDGE_TILE = Object.freeze([1658, 5918, 0]);
const JUDGE_SIZE = 4;
const START_TILE = Object.freeze([1676, 5920, 0]);
/** From the pier's east end (x 1690) to his tile is 32 tiles; the usual 15 would not show him from START_TILE. */
const NPC_VIEW_DISTANCE = 32;
const FIRST_TURN = 2;
const PORTAL = Object.freeze({ arrive: 3, held: 2 });
const SWING_EVERY = 4;
const WAVE_EVERY = 6;
/** The parts of his hitpoints he throws the player at, and the ticks from that cast to the player's move and to his next turn. */
const THROW = Object.freeze({ at: [0.75, 0.5, 0.25], lands: 1, next: 3 });
const FIRE = Object.freeze({ fromX: 1663, toX: 1688, moveSeq: 7878, endSeq: 7879, endDelay: 10, damage: [16, 20], burnTicks: 5, burn: [1, 2] });
const SEQ = Object.freeze({ cast: 69 }); // demon_casting
const SPOT_ARRIVE = 1911; // akd_judge_teleport
const SOUND = Object.freeze({ arrive: 198, throwCast: 201, swing: 5018, cast: 5007, fire: 5020, burn: 4827 });
const BURN_SOUND_DELAY = 30;
const MUSIC = 696; // judgeofyama

module.exports = function createJudgeFight(api, { scenes, exit, onSpawn }) {
  const { Animation, Graphic, HitDamage, HitMask, MeleeCombatMethod, CombatFactory, World } = api.core;
  const between = ([min, max]) => min + Math.floor(Math.random() * (max - min + 1));
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSoundEffect(id, 1, delay);
  const sourceTile = (player) => {
    const at = scenes.toSource(player);
    return [at.getX(), at.getY()];
  };

  /** Players in the portal's dark: a second Yes meanwhile is nothing. */
  const entering = new WeakSet();

  /** In by the portal: into the dark first. `ready` is asked again before the move. */
  function enterByPortal(player, ready) {
    if (entering.has(player)) return;
    entering.add(player);
    scenes.controls(player, true);
    scenes.fade(player, true);
    scenes.later(player, PORTAL.arrive, () => {
      entering.delete(player);
      if (ready()) return start(player, true);
      scenes.controls(player, false);
      scenes.closeFade(player);
    });
  }

  function start(player, byPortal = false) {
    const fight = {
      player, began: World.getProcessCycle(), nextTurn: FIRST_TURN + (byPortal ? PORTAL.held : 0), dark: byPortal,
      fires: [], burn: 0, throws: 0, thrownAt: null, hitpoints: 0, at: null, passed: null, judge: null, barShown: false,
      viewDistance: player.getNpcViewDistance(),
    };
    const scene = scenes.open(player, "judge-of-yama", [COPY], {
      canTeleport: () => null, // no recording has a teleport tried here: the normal checks decide
      multi: true,
      musicTrack: MUSIC,
      process: (mobile) => {
        if (mobile === player) stepped(fight);
        else if (mobile === fight.judge) turn(fight);
      },
      beforeEnd: () => {
        if (fight.dark) scenes.closeFade(player);
        player.setNpcViewDistance(fight.viewDistance);
        releaseDying(fight);
        api.emitCustomEvent("boss-hud:hide", { player });
      },
    }, { instance: PIER, at: START_TILE, exit });
    fight.scene = scene;
    player.setNpcViewDistance(Math.max(fight.viewDistance, NPC_VIEW_DISTANCE));
    for (let dx = 0; dx < JUDGE_SIZE; dx++) for (let dy = 0; dy < JUDGE_SIZE; dy++) {
      scenes.loc(scene, { id: BLOCKER, x: JUDGE_TILE[0] + dx, y: JUDGE_TILE[1] + dy });
    }
    const judge = fight.judge = scenes.actor(scene, JUDGE, JUDGE_TILE, [JUDGE_TILE[0] + JUDGE_SIZE, JUDGE_TILE[1]]);
    judge.setFlag(NO_RETALIATE_FLAG, true);
    judge.getMovementQueue().setBlockMovement(true);
    judge.setFlag("interaction:keep", true);
    judge.setMobileInteraction(player);
    onSpawn(judge);
    fight.hitpoints = judge.getHitpoints();
    fight.at = sourceTile(player);
    if (byPortal) {
      scenes.controls(player, true);
      scenes.later(scene, PORTAL.held, () => {
        fight.dark = false;
        scenes.controls(player, false);
        scenes.fade(player, false);
      });
      return;
    }
    arrive(player);
    showBar(fight);
  }

  /** Dying, he is his death task's to take out of the world: the scene ends without him. */
  function releaseDying({ scene, judge }) {
    if (!judge?.isDyingFunction()) return;
    scene.actors.splice(scene.actors.indexOf(judge), 1);
    judge.getArea()?.remove(judge);
  }

  function showBar(fight) {
    const { player, judge } = fight;
    fight.barShown = true;
    api.emitCustomEvent("boss-hud:show", { player, npcId: JUDGE, current: judge.getHitpoints(), maximum: judge.getMaxHitpoints() });
  }

  /** The player's own turn, after their steps: where they went, for the fires to be judged against. */
  function stepped(fight) {
    const { player } = fight;
    const from = fight.at;
    fight.at = sourceTile(player);
    const walked = player.getMovementQueue().didMoveThisCycle();
    fight.passed = walked ? { fromX: from[0], row: from[1] + player.getWalkingDirection().getY() } : null;
  }

  /** His turn comes before the player's, so the player is where they ended the tick before. */
  function turn(fight) {
    const { player, judge, scene } = fight;
    if (scenes.get(player) !== scene) return;
    // A teleport, a respawn or any other move out earlier in this tick: the scene ends on the player's own turn.
    if (!scene.area.contains(player.getLocation())) return;
    const tick = World.getProcessCycle() - fight.began;
    burn(fight);
    moveFires(fight);
    const before = fight.hitpoints;
    fight.hitpoints = judge.getHitpoints();
    if (player.getHitpoints() <= 0 || judge.getHitpoints() <= 0) return;
    if (tick === fight.thrownAt) return landThrow(fight);
    if (tick < fight.nextTurn) return;
    if (!fight.barShown) showBar(fight);
    const throws = THROW.at.filter((part) => before <= judge.getMaxHitpoints() * part).length;
    if (throws > fight.throws) {
      fight.throws = throws;
      fight.thrownAt = tick + THROW.lands;
      fight.nextTurn = tick + THROW.next;
      judge.performAnimation(new Animation(SEQ.cast));
      return sound(player, SOUND.throwCast);
    }
    const [x, y] = fight.at;
    const beside = x === JUDGE_TILE[0] + JUDGE_SIZE && y >= JUDGE_TILE[1] && y < JUDGE_TILE[1] + JUDGE_SIZE;
    fight.nextTurn = tick + (beside ? SWING_EVERY : WAVE_EVERY);
    if (beside) swing(fight);
    else sendWave(fight);
  }

  /** The throw itself, a tick after its cast: back to the start's column, where nothing goes on by itself. */
  function landThrow({ player, scene }) {
    player.getCombat().reset();
    player.getMovementQueue().reset();
    player.moveTo(scenes.tileFor(scene, [START_TILE[0], PIER.rows[Math.floor(Math.random() * PIER.rows.length)], 0]));
    arrive(player);
  }

  function arrive(player) {
    player.performGraphic(new Graphic(SPOT_ARRIVE));
    sound(player, SOUND.arrive);
  }

  function swing({ judge, player }) {
    const method = new MeleeCombatMethod();
    method.start(judge, player);
    sound(player, SOUND.swing);
    for (const hit of method.hits(judge, player)) CombatFactory.addPendingHit(hit);
  }

  function sendWave(fight) {
    const { player, judge, scene } = fight;
    judge.performAnimation(new Animation(SEQ.cast));
    sound(player, SOUND.cast);
    const gap = PIER.rows[Math.floor(Math.random() * PIER.rows.length)];
    for (const row of PIER.rows) {
      if (row === gap) continue;
      const npc = scenes.actor(scene, WAVE, [FIRE.fromX, row, 0], [FIRE.fromX + 1, row]);
      npc.setFlag(NO_RETALIATE_FLAG, true);
      npc.setScriptedMovement(true);
      npc.performAnimation(new Animation(FIRE.moveSeq));
      fight.fires.push({ npc, row, x: FIRE.fromX, fromX: null, ending: false });
    }
  }

  /** Whether a fire and the player met in the tick just ended. */
  function met(fight, fire) {
    const [x, y] = fight.at;
    if (x === fire.x && y === fire.row) return true;
    if (fire.fromX === null || fight.passed?.row !== fire.row) return false;
    return Math.sign(fight.passed.fromX - fire.fromX) * Math.sign(x - fire.x) < 0;
  }

  function burn(fight) {
    const { player, judge } = fight;
    const hits = [];
    if (fight.burn > 0) {
      fight.burn--;
      hits.push(new HitDamage(between(FIRE.burn), HitMask.RED).markMonsterHit().markStatusDamage());
    }
    if (fight.fires.some((fire) => !fire.ending && met(fight, fire))) {
      fight.burn = FIRE.burnTicks;
      hits.push(new HitDamage(between(FIRE.damage), HitMask.RED).markMonsterHit());
      sound(player, SOUND.fire);
    }
    if (fight.burn > 0) sound(player, SOUND.burn, BURN_SOUND_DELAY);
    // Recorded: a dying player still hears them (fight A, ticks 3156-3161), and takes nothing.
    if (!hits.length || player.getHitpoints() <= 0) return;
    const combat = player.getCombat();
    // His fire and its burn count as combat, as his swings do.
    for (const hit of hits) hit.onApplied(() => combat.markHeldHit(judge));
    combat.getHitQueue().addPendingDamage(hits);
  }

  function moveFires(fight) {
    fight.fires = fight.fires.filter((fire) => {
      if (fire.ending) {
        scenes.removeActor(fight.scene, fire.npc);
        return false;
      }
      fire.fromX = fire.x;
      if (fire.x === FIRE.toX) {
        fire.ending = true;
        fire.npc.performAnimation(new Animation(FIRE.endSeq, FIRE.endDelay));
        return true;
      }
      fire.npc.teleportInView(scenes.tileFor(fight.scene, [++fire.x, fire.row, 0]));
      return true;
    });
  }

  /** The boss bar follows every hit he takes, the last one too. */
  api.onCustomEvent("combat:damage-applied", ({ target }) => {
    const player = target?.getId?.() === JUDGE ? target.__questSceneOwner : null;
    if (player) api.emitCustomEvent("boss-hud:update", { player, npcId: JUDGE, current: target.getHitpoints() });
  });

  /** Whether the player is on the pier, alive, in the fight `npc` belongs to. */
  function standing(player, npc) {
    const scene = scenes.get(player);
    return scene !== null && npc.getArea() === scene.area && player.getHitpoints() > 0 && !player.isDyingReturn();
  }

  return { start, enterByPortal, standing };
};
