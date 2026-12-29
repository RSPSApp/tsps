/**
 * The Fremennik Isles: the militia's muster behind the eastern cave mouth, and the battle that follows it.
 *
 * The words are the Wiki's transcript ("entering the eastern cave"). The ticks, tiles, cameras' look heights, flags and music
 * are rsprox capture 243/970784's (not public), ticks 7303-7397, as decoded in the review of PR 9412. Live footage shows the
 * same scene, and gave the cameras' tiles and glide rates: https://www.youtube.com/watch?v=lN7lmxbMYfQ (25:29-25:57),
 * https://www.youtube.com/watch?v=HcZR9PLnh_s (20:55-21:06, sped up). In ticks:
 *
 * - From the click: +0 the screen fades out; +3 the copy, with the minimap and side tabs gone; +5 the player's first line, over
 *   black.
 * - From that line's end: +2 the screen fades in on the waiting guards; +4 Bork speaks.
 * - From his third line's end: +2 the player runs in and he greets them.
 * - From the guard's "supplies" line's end: +2 the talk goes on and the camera glides closer.
 * - From "Ready, men?": +0 a guard and Bork answer over their heads; +2 "Warriors, advance!".
 * - From that line's end: +0 "Charge!", the outer guards and the player head south, and the camera drops in front of them; +2 the
 *   screen fades out; +4 the player stands in the real cave, minimap and tabs back, still in black; +7 the screen fades in and
 *   the cave's music starts.
 *
 * After the quest the caves have caved in: a completed player clicking the trapdoor is refused
 * (rsprox 3026 t1595, fris_quest 340 at login) and stays outside.
 *
 * Ours, for want of a source: a player who has seen the scene through, or already killed a troll, goes straight in too; one
 * who logs out during it comes back outside and sees it again.
 */
const { createQuestScenes } = require("../QuestScenes");
const { loadTranscripts, startTranscript } = require("../QuestRuntime");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const PAGE = "The Fremennik Isles";
const VARIANT = "facing-the-trolls-entering-the-eastern-cave";
/** The transcript's steps, [from, to) for each stretch of chatbox lines and one index for each line over a head. */
const TALK = { lost: [0, 1], waiting: [1, 4], greeting: [4, 9], orders: [9, 18], advance: [20, 21] };
const OVERHEAD = { guard: 18, bork: 19, charge: 21 };

const PLANE = 1;
/**
 * The 13 x 13 chunks round the player's, of this plane alone, on the copy's ground: the video shows neither the upper cliffs nor
 * the exit's light (planes 2 and 0), and its ground is the one a client makes up for a copy's own ground floor (landmarks 3 px
 * off, against 30 on the cave's or on flat ground).
 */
const INSTANCE = { sourceChunk: [293, 1281], plane: PLANE };
const BOUNDS = [[2344, 2447, 10248, 10351, PLANE]];
/** The exits' own side, where the entrance leads without the scene, and the snow outside them. */
const LANDING = [2394, 10300, PLANE];
const OUTSIDE = [2401, 3888, 0];
const AFTER_CHARGE = [2393, 10295, PLANE];

/** The player's tiles: behind the militia, a tick's run in to the middle of it, then on with the charge. */
const ENTRANCE = [2393, 10299, PLANE];
const RUN_IN = [2394, 10297, PLANE];
const CHARGE = [2394, 10294, PLANE];
/** The militia; `charge` is each one's way on "Charge!", a tile a tick. The guard who answered only steps out and back. */
const BORK = [2395, 10295, PLANE];
const GUARDS = [
  { id: 2981, at: [2392, 10296, PLANE], charge: [[2392, 10292, PLANE]] }, // frisd_brg_grd1; speaks for the guards
  { id: 2981, at: [2393, 10295, PLANE], charge: [[2393, 10294, PLANE], [2393, 10295, PLANE]] }, // answers over his head
  { id: 2982, at: [2396, 10296, PLANE], charge: [[2396, 10292, PLANE]] }, // frisd_brg_grd2
];
/** Bork's own two steps, by their tick after "Charge!". */
const BORK_STEPS = [[1, [2396, 10295, PLANE]], [3, BORK]];

/** Heights are over the tile's ground. */
const CAMERA = {
  waiting: { at: [2386, 10292, 550], look: [2394, 10297, 300] },
  orders: { at: [2390, 10292, 450], look: [2394, 10297, 200], rates: { rate: 2, rate2: 0 } },
  charge: { at: [2394, 10292, 300], look: [2394, 10297, 150], rates: { rate: 4, rate2: 4 } },
};

/** Ticks from the click, then from the end of the talk before each. */
const TICKS = {
  copy: 3, lost: 5,
  fadeIn: 2, waiting: 4,
  greeting: 2,
  orders: 2,
  advance: 2,
  fadeOut: 2, cave: 4, show: 7,
};

/**
 * The cave's own fight, from RSProx 3026 (ticks 2925-3120) and the Wiki (Ice Troll Caves: "Six Honour guards can be found
 * fighting ice trolls in the northern most cave"). Who fights whom is npc-rivalries.json's; the guards have no entry in the
 * monster dump, so their hit is set here: Strength 100 with no bonus is 11, the most any of their 69 recorded hits did.
 */
const CAVE_GUARD_COMBAT = { maxHit: 11 };

const SEEN_ATTRIBUTE = "quest.the_fremennik_isles.cave-scene";

module.exports = function createCaveEntry(api, { trollKills, isOver, isComplete = () => false, onSeen, onOpen = () => {} }) {
  const { Location, NpcDefinition, NpcIdentifiers, PlayerSession } = api.core;
  const scenes = createQuestScenes(api, { onEnd, recoveryAttribute: "fremennik-isles:cave-mouth" });
  /** Players between the click and the copy. */
  const entering = new WeakSet();
  api.persistAttribute(SEEN_ATTRIBUTE, 0);
  ObstacleRunner.init(api);
  api.onCustomEvent("npc-dialogue:line", onLine);
  api.onServerStartup(() => Object.assign(NpcDefinition.forId(NpcIdentifiers.HONOUR_GUARD_4), CAVE_GUARD_COMBAT));

  /** While it is on, the music of wherever the player came from plays on. */
  const holdMusic = (player, on) => player.setAttribute(PlayerSession.MUSIC_HOLD_ATTRIBUTE, on);
  const held = (player, on) => player.getMovementQueue().reset().setBlockMovement(on);
  const seen = (player) => isOver(player) || trollKills(player) > 0 || Number(player.getAttribute(SEEN_ATTRIBUTE)) === 1;

  /** The eastern cave mouth, for a player the quest lets in. */
  function enter(player) {
    if (entering.has(player) || scenes.get(player)) return;
    if (isComplete(player)) {
      player.sendMessage("The caves appear to have caved in after your great troll battle. You cannot get in!");
      return;
    }
    if (seen(player)) {
      player.moveTo(new Location(...LANDING));
      return;
    }
    const from = player.getLocation();
    entering.add(player);
    held(player, true);
    player.getCombat().reset();
    scenes.fade(player, true);
    scenes.later(player, TICKS.copy, () => {
      entering.delete(player);
      if (player.getHitpoints() > 0 && player.getLocation().equals(from)) return open(player);
      // Killed by a troll outside, or already teleporting, in the ticks between.
      held(player, false);
      scenes.closeFade(player);
    });
  }

  function open(player) {
    const scene = scenes.open(player, "Ice Troll Caves", BOUNDS, {
      // A run left going would be finished by the logout's hook, after the scene has moved the player out, and save them
      // inside the copy.
      beforeEnd: () => ObstacleRunner.completeNow(player),
      process(mobile) { if (mobile === player) listen(scenes.get(player)); },
    }, { instance: INSTANCE, at: ENTRANCE, exit: OUTSIDE });
    onOpen(player);
    holdMusic(player, true);
    scenes.controls(player, true, true);
    scenes.hideTabs(player);
    scene.guards = GUARDS.map(({ id, at: [x, y, z] }) => scenes.actor(scene, id, [x, y, z], [x, y - 1]));
    // After the guards, so that the third has left the tile he steps onto by his own turn.
    scene.bork = scenes.actor(scene, NpcIdentifiers.BORK_SIGMUNDSON, BORK, [BORK[0], BORK[1] - 1]);
    scenes.camera(player, CAMERA.waiting.at, CAMERA.waiting.look);
    const after = (ticks, run) => scenes.later(scene, ticks, run);

    after(TICKS.lost - TICKS.copy, () => talk(scene, TALK.lost, () => {
      after(TICKS.fadeIn, () => scenes.fade(player, false));
      after(TICKS.waiting, () => talk(scene, TALK.waiting, () => {
        after(TICKS.greeting, () => {
          run(scene, RUN_IN);
          scene.arrived = true;
          talk(scene, TALK.greeting, () => after(TICKS.orders, () => {
            glide(player, CAMERA.orders);
            talk(scene, TALK.orders, () => answer(scene));
          }));
        });
      }));
    }));
  }

  function answer(scene) {
    shout(scene, scene.guards[1], OVERHEAD.guard);
    shout(scene, scene.bork, OVERHEAD.bork);
    scenes.later(scene, TICKS.advance, () => talk(scene, TALK.advance, () => charge(scene)));
  }

  function charge(scene) {
    const player = scene.owner;
    shout(scene, scene.bork, OVERHEAD.charge);
    run(scene, CHARGE);
    scene.guards.forEach((guard, index) => {
      GUARDS[index].charge.forEach((tile) => scenes.walk(guard, tile));
      // The NPCs have had this tick's turn, and the recording has their first step on the tick of the shout.
      const steps = guard?.getMovementQueue();
      if (steps && !steps.steppedThisWorldCycle()) steps.process();
    });
    for (const [ticks, tile] of BORK_STEPS) scenes.later(scene, ticks, () => scenes.walk(scene.bork, tile));
    glide(player, CAMERA.charge);
    scenes.later(scene, TICKS.fadeOut, () => scenes.fade(player, true));
    scenes.later(scene, TICKS.cave, () => {
      if (!inside(scene)) return;
      player.setAttribute(SEEN_ATTRIBUTE, 1);
      onSeen(player);
      scene.finished = true;
      scenes.end(player, false);
      player.moveTo(new Location(...AFTER_CHARGE));
    });
  }

  function onEnd(player, scene, logout) {
    if (logout) return;
    scenes.restoreTabs(player);
    if (scene.finished) {
      scenes.later(player, TICKS.show - TICKS.cave, () => {
        scenes.fade(player, false);
        holdMusic(player, false);
      });
      return;
    }
    // Cut short (an admin teleport): the black would otherwise stay up.
    scenes.closeFade(player);
    holdMusic(player, false);
  }

  function glide(player, { at, look, rates }) {
    scenes.camera(player, at, look, rates, scenes.CAMERA_RATES);
  }

  /** A player moved out by something else this tick: the area only sees it after the scene's own tasks have run. */
  const inside = (scene) => scene.area?.contains(scene.owner.getLocation()) === true;

  /** The player's run, two tiles a tick; the walk hands movement back as it ends, and the scene keeps it. */
  function run(scene, target) {
    if (!inside(scene)) return;
    const player = scene.owner, tile = scenes.tileFor(scene, target);
    ObstacleRunner.run({ player }, [{ walk: [[tile.getX(), tile.getY()]], tilesPerTick: 2, arrive: true }], {
      onFinish: () => { if (scenes.get(player) === scene) held(player, true); },
    });
  }

  /** Plays a stretch of the transcript; `next` runs on the tick its chatbox closes, whatever closes it. */
  function talk(scene, [from, to], next) {
    startTranscript(api, scene.owner, NpcIdentifiers.BORK_SIGMUNDSON, PAGE, VARIANT, (steps) => steps.slice(from, to), scene.bork);
    scene.next = next;
  }

  function listen(scene) {
    if (!scene?.next || scenes.chatOpen(scene.owner)) return;
    const { next } = scene;
    scene.next = null;
    next();
  }

  function shout(scene, actor, index) {
    const { formatPlayerText } = require("../../npcs/NpcDialogues.plugin.js");
    actor?.forceChat(formatPlayerText(loadTranscripts(api)[PAGE].variants[VARIANT][index].text, scene.owner));
  }

  /** The guards' lines carry the scene's own guard's head; once with the militia, the player turns to whoever speaks. */
  function onLine(event) {
    const scene = scenes.get(event.player);
    if (!scene || event.playing?.variant !== VARIANT) return;
    const speaker = { "Bork Sigmundson": BORK, "Honour guard": GUARDS[0].at }[event.step?.speaker];
    if (!speaker) return;
    if (speaker !== BORK) event.speakerId = GUARDS[0].id;
    if (scene.arrived) event.before = () => scenes.face(event.player, [speaker[0], speaker[1]]);
  }

  return { enter, scenes };
};
module.exports.SEEN_ATTRIBUTE = SEEN_ATTRIBUTE;
