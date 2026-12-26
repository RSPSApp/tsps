/**
 * Xamphur, A Kingdom Divided's fight in the laboratory under the Lizardman Temple (RSProx recording 9405d6837b82, rev
 * 243, ticks 7680-8285: the first visit, the whole fight and the lizardmen after it).
 *
 * - The laboratory is a copy of the map from 3008,5888. The first time, the door leads to its entrance; the gate there
 *   starts the scene: the voices heard from the passage, then Veos and Xamphur come to the player and he changes in front
 *   of them. A player who has met him goes straight to him (Wiki; the ticks of that are the Judge's).
 * - His first turn is 2 ticks after the player can act, and then every 5: a grasp, whose damage lands on the same tick.
 *   Through Protect from Magic it did 0-3 of its 18, half of them 0: a share of 0.2 is fitted to that.
 * - The turn after 7 grasps, and then after every 9, is a special, pursuing hands first and then summoned ones by turns.
 *   Pursuing: for 14 ticks from the third on, a hand comes up where the player ended the tick before, and hits 6-10 on a
 *   player who ends that tick there too. He goes on grasping.
 *   Summoned: 2 ticks later his own hands are gone (10956) and two Phantom Hands are at his sides. When the last of them
 *   dies he has them back, and his next turn is 3 ticks later.
 * - He steps toward a player 4 tiles or more from him and out from over one, but not on the tick of a turn or the next.
 * - At no hitpoints he doesn't die: he is healed, says so, and five ticks later knocks the player out.
 * - From the Wiki, not in the recording: a grasp that hurts binds for 2 ticks one time in ten, and a Phantom Hand's hit
 *   corrupts one time in two (12 prayer points in 30 ticks). A player who has walked over a Mark of Darkness is bound two
 *   times in ten, and the next hand to hit them corrupts for certain.
 * - Ours: the graphic of a bind (by its cache name), no special while an earlier one's hands are up, no pursuing hands once
 *   he is beaten, where the gate's two options lead (straight out to the temple door) and that neither asks first.
 */
const XAMPHUR = 10955; // akd_xamphur_combat
const FORM = Object.freeze({ unseen: 10952, arrives: 10951, changing: 10953, changed: 10954, handless: 10956 });
const LEFT_HAND = 10957;
const RIGHT_HAND = 10958;
const VEOS = 10949;
const LIZARDMAN = 10948;
const MARK = 41881; // Mark of Darkness
const OUTER_GATE = 41877;
const ESCAPE_GATE = 41878;
const GATE = 41903; // no options
const SMALL_TABLE = 28366;
const NO_RETALIATE_FLAG = "combat:no-retaliate";

const LAIR = Object.freeze({ sourceChunk: [376, 736], size: 13 });
const COPY = Object.freeze([3008, 3071, 5888, 5951, 0]);
const ENTRANCE_TILE = Object.freeze([3043, 5895, 0]);
/** The passage behind the gate: where the player is, and then a step a tick. */
const PASSAGE = Object.freeze([[3040, 5921, 0], [3039, 5921, 0], [3038, 5921, 0], [3037, 5921, 0], [3036, 5921, 0], [3035, 5921, 0], [3034, 5922, 0]]);
const PLAYER_TILE = Object.freeze([3032, 5934, 0]);
const XAMPHUR_TILE = Object.freeze([3031, 5931, 0]);
const XAMPHUR_SIZE = 3;
const WOKEN_TILE = Object.freeze([3032, 5938, 0]);
const MARKS = Object.freeze([
  [3028, 5928], [3028, 5932], [3028, 5936], [3028, 5940], [3030, 5930], [3030, 5934], [3030, 5938], [3032, 5928], [3032, 5932],
  [3032, 5936], [3032, 5940], [3034, 5930], [3034, 5934], [3034, 5938], [3036, 5928], [3036, 5932], [3036, 5936], [3036, 5940],
]);

const TURN = Object.freeze({ first: 2, every: 5, afterHands: 3 });
const GRASPS = Object.freeze({ first: 7, then: 9 });
const GRASP = Object.freeze({ prayedShare: 0.2, bindTicks: 2, bind: 0.1, markedBind: 0.2 });
const PURSUIT = Object.freeze({ from: 3, to: 16, damage: [6, 10] });
const HANDS_AT = 2;
const CORRUPTION = Object.freeze({ chance: 0.5, base: 2 });
const REACH = 4;
/** Ticks from the hit that beats him. */
const BEATEN = Object.freeze({ healed: 1, cast: 5, down: 7, dark: 9, carried: 11 });
const REENTRY = Object.freeze({ arrive: 3, held: 2 });
const DOOR_DARK = 2;
const SHORT_FADE = 30;

const SEQ = Object.freeze({
  teleport: 3865, changing: 9060, changed: 9062, grasp: 9064, summon: 9065, handsBack: 9066, pursue: 9068, demonbane: 9069,
  knockedOut: 836, comingTo: 9057,
});
const UNCONSCIOUS = Object.freeze([9056, 9056, -1, -1, -1, -1, -1]);
const SPOT = Object.freeze({ teleport: 1612, bind: 1914, grasp: 1915, cast: 1916, demonbane: 1917, leftHand: 1918, rightHand: 1919 });
const SOUND = Object.freeze({
  teleportCast: 199, teleport: 200, changing: 5006, grasp: [5002, 5014], pursue: 5021, pursuingHand: 5004, summon: 5008, handsOut: 5019,
  handsBack: 5017, handAttack: 5005, beaten: 5013, demonbane: 5024, struck: 4999, knockedOut: [512, 2727],
});
const LATE = 30; // the delay of a sound or graphic that follows its cast
const MUSIC = Object.freeze({ silence: 147, fight: 698, after: 628 });
const TAUNTS = Object.freeze([
  "The end for you is at hand.", "Your death is at hand.", "By my hand, your doom approaches.", "You will fall by my hand.", "Your fate is in my hands.",
]);
const BEATEN_LINE = "Really now? You actually thought you could defeat me?";
/** Who speaks each line and with which face: [chathead NPC, its animation], or a player's animation alone. */
const VOICES = Object.freeze([
  [10950, 589], [10952, 9080], [10950, 588], [10952, 9080], [10950, 588], [10952, 9080], [10952, 9080], [10950, 555], [10952, 9080], [10950, 590],
  [10952, 9080], [10950, 589], [10952, 9080], [10950, 590], [10952, 9080], [10950, 589], [10952, 9080], [10950, 589], [10950, 590], [10950, 589],
  [10950, 589], [10950, 589], [10952, 9080],
]);
const GREETING = Object.freeze([575, 576, [FORM.arrives, 9084], [FORM.arrives, 9085], 555, [FORM.arrives, 9081], [FORM.arrives, 9082], 588]);
const OVER_THE_BODY = Object.freeze([[LIZARDMAN, 554], [LIZARDMAN, 588], [LIZARDMAN, 554], [LIZARDMAN, 588], 575, [LIZARDMAN, 571]]);
const PUZZLED = 575;
const DOORWAY = "the-mysterious-mage-through-the-doorway";
const KNOCKED_OUT = "the-mysterious-mage-knocked-out";

/**
 * `say(player, npcId, variant, after, before, heads)` plays a transcript's steps between two of its actions, with the
 * recorded heads; `setStage` moves the quest on, never back: `stages` are { entered, gate, met, down, woken }.
 */
module.exports = function createXamphurFight(api, { scenes, exit, onSpawn, say, setStage, stages }) {
  const {
    Animation, CombatFactory, CombatMethod, CombatType, Flag, Graphic, HitDamage, HitMask, Location, MeleeCombatMethod, NPC, PendingHit, PrayerHandler,
    World,
  } = api.core;
  const Corruption = require("../../bosses/phantommuspah/Corruption.PhantomMuspah");
  const between = ([min, max]) => min + Math.floor(Math.random() * (max - min + 1));
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSoundEffect(id, 1, delay);
  const sourceTile = (mobile) => {
    const at = scenes.toSource(mobile);
    return [at.getX(), at.getY()];
  };
  const animate = (mobile, id) => mobile.performAnimation(new Animation(id));

  /** Kept where they stand, with the minimap on: only his cutscenes take it away. */
  const still = (player) => player.getMovementQueue().reset().setBlockMovement(true);

  function setPose(player, animations) {
    player.setRenderAnimations(animations);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
  }

  /** The fight a player is in, by player: their hands' own attacks ask it. */
  const fights = new WeakMap();
  /** The fight `npc` is the Xamphur of, in whichever form he is shown. */
  const fightOf = (npc) => {
    const fight = npc?.__questSceneOwner ? fights.get(npc.__questSceneOwner) : null;
    return fight?.xamphur === npc ? fight : null;
  };
  /** Players in the dark on their way in: a second click meanwhile is nothing. */
  const entering = new WeakSet();

  /** The door, for a player who has yet to meet him: the laboratory's entrance. */
  function visit(player, ready) {
    darken(player, ready, () => {
      const fight = open(player, ENTRANCE_TILE, [ENTRANCE_TILE[0], ENTRANCE_TILE[1] + 2], MUSIC.after);
      const { scene } = fight;
      setStage(player, stages.entered);
      gate(scene, { id: OUTER_GATE, x: 3043, y: 5912, face: 1 });
      gate(scene, { id: GATE, x: 3032, y: 5925, face: 3 });
      scenes.loc(scene, { id: SMALL_TABLE, x: 3037, y: 5926, face: 2 });
      still(player);
      scenes.later(scene, 1, () => {
        lighten(fight);
        fight.acting = false;
        scenes.controls(player, false);
      });
    }, DOOR_DARK);
  }

  /** The gate at the entrance: into the passage behind it, where the voices are heard. */
  function openGate(fight) {
    const { player, scene } = fight;
    fight.acting = true;
    setStage(player, stages.gate);
    still(player);
    scenes.hold(player);
    fight.dark = true;
    scenes.fade(player, true);
    scenes.later(scene, DOOR_DARK, () => {
      if (player.getHitpoints() > 0 && scenes.swap(scene, LAIR, PASSAGE[0])) overhear(fight);
    });
  }

  function overhear(fight) {
    const { player, scene } = fight;
    const queue = player.getMovementQueue();
    PrayerHandler.deactivatePrayers(player);
    cutscene(fight);
    scenes.hold(player);
    scenes.face(player, [3038, 5921]);
    closeGates(scene);
    const veos = scenes.actor(scene, VEOS, [3032, 5938, 0], [3032, 5937]);
    spawnXamphur(fight, [3031, 5928, 0]).setNpcTransformationId(FORM.arrives);
    cameraAfter(player);
    // A step at a time: the walk is the scene's, whatever is clicked meanwhile.
    PASSAGE.slice(1).forEach((tile, i) => scenes.later(scene, 1 + i, () => {
      queue.reset().setBlockMovement(false);
      scenes.walk(player, tile);
    }));
    scenes.later(scene, 1, () => scenes.camera(player, [3031, 5921, 400], [3042, 5921, 300]));
    scenes.later(scene, 2, () => {
      scenes.camera(player, [3029, 5919, 400], [3037, 5923, 300], { rate: 2, rate2: 0 }, { rate: 1, rate2: 0 });
      lighten(fight);
    });
    scenes.later(scene, PASSAGE.length, () => queue.reset().setBlockMovement(true));
    scenes.later(scene, 9, () => {
      say(player, FORM.unseen, DOORWAY, null, "3nVLLc", VOICES);
      whenRead(fight, () => takenIn(fight, veos));
    });
  }

  /** Veos has the player brought in to them. */
  function takenIn(fight, veos) {
    const { player, scene } = fight;
    scenes.hold(player);
    scenes.face(player, [3032, 5940]);
    sound(player, SOUND.teleportCast);
    scenes.later(scene, 1, () => {
      player.performGraphic(new Graphic(SPOT.teleport));
      animate(player, SEQ.teleport);
      sound(player, SOUND.teleport);
    });
    scenes.later(scene, 2, () => {
      fight.dark = true;
      scenes.fade(player, true, SHORT_FADE);
    });
    scenes.later(scene, 4, () => {
      scenes.place(player, PLAYER_TILE);
      scenes.face(player, [PLAYER_TILE[0], PLAYER_TILE[1] + 2]);
      introduce(fight, veos);
    });
  }

  /** A player who has met him: straight to the fight. */
  function enter(player, ready) {
    darken(player, ready, () => {
      const fight = open(player, PLAYER_TILE, [PLAYER_TILE[0], PLAYER_TILE[1] - 1]);
      spawnXamphur(fight, XAMPHUR_TILE);
      furnish(fight);
      still(player);
      scenes.later(fight.scene, REENTRY.held, () => {
        lighten(fight);
        begin(fight);
      });
    });
  }

  /** One who was knocked out and left before waking: the lizardmen again. */
  function enterKnockedOut(player, ready) {
    darken(player, ready, () => carried(open(player, WOKEN_TILE, [WOKEN_TILE[0], WOKEN_TILE[1] - 1])));
  }

  /** `ready` is asked again when the dark is full; `go` opens the scene. */
  function darken(player, ready, go, ticks = REENTRY.arrive) {
    if (entering.has(player)) return;
    entering.add(player);
    still(player);
    scenes.fade(player, true);
    scenes.later(player, ticks, () => {
      entering.delete(player);
      if (ready()) return go();
      scenes.controls(player, false);
      scenes.closeFade(player);
    });
  }

  function lighten(fight, cycles) {
    fight.dark = false;
    scenes.fade(fight.player, false, cycles);
  }

  function open(player, at, facing, musicTrack = MUSIC.fight) {
    const fight = {
      player, scene: null, xamphur: null, began: null, acting: true, dark: true, tabsHidden: false, at: [at[0], at[1]],
      nextTurn: TURN.first, lastTurn: null, grasps: GRASPS.first, summonNext: false, pursuit: null, fallen: null,
      handsAt: null, hands: [], handsDown: false, marked: false, beaten: null,
    };
    fight.scene = scenes.open(player, "xamphur", [COPY], {
      canTeleport: () => (fight.acting ? false : null),
      canAttack: () => (fight.acting ? false : null),
      multi: true,
      musicTrack,
      process: (mobile) => {
        if (mobile === player) stepped(fight);
        else if (mobile === fight.xamphur) turn(fight);
      },
      beforeEnd: () => leave(fight),
    }, { instance: LAIR, at, exit });
    fights.set(player, fight);
    scenes.face(player, facing);
    return fight;
  }

  function leave(fight) {
    const { player } = fight;
    if (fight.dark) scenes.closeFade(player);
    if (fight.tabsHidden) scenes.restoreTabs(player);
    if (player.getRenderAnimations() === UNCONSCIOUS) {
      setPose(player, null);
      animate(player, -1);
    }
    Corruption.cure(player);
    releaseDying(fight);
    fights.delete(player);
    if (fight.began !== null) hideBar(player);
  }

  /** All at once, as recorded: it doesn't fade. */
  const hideBar = (player) => api.emitCustomEvent("boss-hud:hide", { player, fade: false, afterTicks: 0, clearContainer: true });
  /** His hitpoints, under the form he is shown in. */
  const updateBar = ({ player, xamphur }) =>
    api.emitCustomEvent("boss-hud:update", { player, npcId: xamphur.getId(), current: xamphur.getHitpoints() });

  /** A dying hand is its death task's to take out of the world. */
  function releaseDying({ scene }) {
    for (const hand of scene.actors.filter((npc) => npc.isDyingFunction())) {
      scene.actors.splice(scene.actors.indexOf(hand), 1);
      hand.getArea()?.remove(hand);
    }
  }

  function cutscene(fight) {
    fight.acting = true;
    fight.tabsHidden = true;
    scenes.controls(fight.player, true, true);
    scenes.hideTabs(fight.player);
  }

  /** Runs `next` on the tick after the player's last Continue. */
  function whenRead(fight, next) {
    scenes.later(fight.scene, 1, () => (scenes.chatOpen(fight.player) ? whenRead(fight, next) : next()));
  }

  /** Face to face with them, up to the fight. */
  function introduce(fight, veos) {
    const { player, scene } = fight;
    scenes.later(scene, 1, () => {
      animate(player, -1);
      lighten(fight, SHORT_FADE);
      scenes.camera(player, [3032, 5928, 500], [3032, 5940, 350]);
    });
    scenes.later(scene, 3, () => {
      say(player, FORM.arrives, DOORWAY, "3nVLLc", "iijOKH", [PUZZLED]);
      whenRead(fight, () => {
        scenes.hold(player);
        veos.performGraphic(new Graphic(SPOT.teleport));
        animate(veos, SEQ.teleport);
        sound(player, SOUND.teleport);
        scenes.later(scene, 3, () => scenes.removeActor(scene, veos));
        scenes.later(scene, 4, () => {
          say(player, FORM.arrives, DOORWAY, "iijOKH", "hN_cTb", [PUZZLED]);
          whenRead(fight, () => approach(fight));
        });
      });
    });
  }

  function approach(fight) {
    const { player, scene, xamphur } = fight;
    scenes.hold(player);
    scenes.camera(player, [3025, 5933, 500], [3039, 5933, 350], { rate: 4, rate2: 0 });
    scenes.later(scene, 1, () => scenes.walk(xamphur, XAMPHUR_TILE));
    scenes.later(scene, 9, () => {
      say(player, FORM.arrives, DOORWAY, "hN_cTb", null, GREETING);
      whenRead(fight, () => change(fight));
    });
  }

  function change(fight) {
    const { player, scene, xamphur } = fight;
    setStage(player, stages.met);
    scenes.hold(player);
    scenes.camera(player, [3030, 5941, 540], [3033, 5928, 400]);
    cameraAfter(player);
    scene.rules.musicTrack = MUSIC.silence;
    scenes.later(scene, 1, () => {
      xamphur.setNpcTransformationId(FORM.changing);
      animate(xamphur, SEQ.changing);
      sound(player, SOUND.changing);
    });
    scenes.later(scene, 5, () => {
      xamphur.setNpcTransformationId(FORM.changed);
      animate(xamphur, SEQ.changed);
    });
    scenes.later(scene, 7, () => { scene.rules.musicTrack = MUSIC.fight; });
    scenes.later(scene, 9, () => {
      xamphur.setNpcTransformationId(-1);
      animate(xamphur, -1);
    });
    scenes.later(scene, 10, () => {
      player.getPacketSender().sendInterfaceRemoval();
      player.getPacketSender().sendCameraReset();
      scenes.restoreTabs(player);
      fight.tabsHidden = false;
      furnish(fight);
      begin(fight);
    });
  }

  /** cam_forceangle: how the camera is left once a scene gives it back. */
  const cameraAfter = (player) => player.getPacketSender().sendClientScript(143, 160, 1088);

  /** A gate in place of the map's own, which could be opened. */
  function gate(scene, at) {
    const own = scene.area.getTemplateObject(scenes.tileFor(scene, [at.x, at.y, 0]), 0);
    if (own) scene.area.removeTemplateObject(own);
    scenes.loc(scene, { ...at, type: 0 });
  }

  function closeGates(scene) {
    gate(scene, { id: GATE, x: 3032, y: 5925, face: 3 });
    gate(scene, { id: GATE, x: 3043, y: 5912, face: 1 });
  }

  function spawnXamphur(fight, tile) {
    const xamphur = fight.xamphur = scenes.actor(fight.scene, XAMPHUR, tile, [tile[0] + 1, tile[1] + XAMPHUR_SIZE]);
    xamphur.setFlag(NO_RETALIATE_FLAG, true);
    xamphur.setAttribute(CombatFactory.RECOIL_IMMUNE_ATTRIBUTE, true); // Wiki
    xamphur.setScriptedMovement(true);
    xamphur.setFlag(NPC.WALK_THROUGH_ENTITIES_FLAG, true); // recorded: his hands come up under him and walk out through him
    onSpawn(xamphur);
    return xamphur;
  }

  function furnish({ scene }) {
    for (const [x, y] of MARKS) scenes.loc(scene, { id: MARK, x, y });
    gate(scene, { id: ESCAPE_GATE, x: 3032, y: 5925, face: 3 });
    gate(scene, { id: GATE, x: 3043, y: 5912, face: 1 });
  }

  function begin(fight) {
    const { player, xamphur } = fight;
    fight.began = World.getProcessCycle();
    fight.acting = false;
    scenes.controls(player, false);
    xamphur.setFlag("interaction:keep", true);
    xamphur.setMobileInteraction(player);
    api.emitCustomEvent("boss-hud:show", { player, npcId: XAMPHUR, current: xamphur.getHitpoints(), maximum: xamphur.getMaxHitpoints() });
  }

  const now = (fight) => World.getProcessCycle() - fight.began;

  /** The player's own turn, after their steps. He comes before them, so what he does next tick is settled here. */
  function stepped(fight) {
    const { player } = fight;
    const from = fight.at;
    fight.at = sourceTile(player);
    if (fight.began === null || fight.acting) return;
    fight.handsDown = fight.hands.length > 0 && fight.hands.every((hand) => hand.getHitpoints() <= 0);
    if (player.getMovementQueue().didMoveThisCycle()) {
      const first = player.getWalkingDirection();
      const passed = [fight.at, [from[0] + first.getX(), from[1] + first.getY()]];
      if (MARKS.some(([x, y]) => passed.some((tile) => tile[0] === x && tile[1] === y))) fight.marked = true;
    }
    const next = now(fight) + 1;
    if (fight.beaten === null && next !== fight.nextTurn && next - 1 !== fight.lastTurn && player.getHitpoints() > 0) follow(fight);
  }

  function follow({ xamphur, at: [x, y] }) {
    const queue = xamphur.getMovementQueue();
    const [left, bottom] = sourceTile(xamphur);
    const right = left + XAMPHUR_SIZE - 1, top = bottom + XAMPHUR_SIZE - 1;
    const away = Math.max(left - x, x - right, bottom - y, y - top);
    let steps = [];
    if (away <= 0) {
      const open = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => queue.canWalk(dx, dy));
      if (open.length) steps = [open[Math.floor(Math.random() * open.length)]];
    } else if (away >= REACH) {
      const dx = Math.sign(x - left), dy = Math.sign(y - bottom);
      steps = [[dx, dy], [dx, 0], [0, dy]];
    }
    const step = steps.find(([dx, dy]) => (dx || dy) && queue.canWalk(dx, dy));
    if (step) queue.walkStep(...step);
  }

  /** His turn comes before the player's, so the player is where they ended the tick before. */
  function turn(fight) {
    const { player, scene, xamphur } = fight;
    if (fight.began === null || scenes.get(player) !== scene || !scene.area.contains(player.getLocation())) return;
    if (player.getHitpoints() <= 0) return;
    const tick = now(fight);
    if (fight.beaten !== null) return beaten(fight, World.getProcessCycle() - fight.beaten);
    pursue(fight, tick);
    if (tick === fight.handsAt) return summonHands(fight);
    if (fight.handsDown) {
      fight.hands = [];
      fight.handsDown = false;
      fight.nextTurn = tick + TURN.afterHands;
      xamphur.setNpcTransformationId(-1);
      updateBar(fight);
      animate(xamphur, SEQ.handsBack);
      return sound(player, SOUND.handsBack);
    }
    if (tick < fight.nextTurn) return;
    fight.lastTurn = tick;
    fight.nextTurn = tick + TURN.every;
    if (fight.grasps > 0 || fight.hands.length || fight.pursuit) {
      fight.grasps--;
      return grasp(fight);
    }
    fight.grasps = GRASPS.then;
    xamphur.forceChat(TAUNTS[Math.floor(Math.random() * TAUNTS.length)]);
    if (fight.summonNext) {
      fight.handsAt = tick + HANDS_AT;
      animate(xamphur, SEQ.summon);
      sound(player, SOUND.summon);
      sound(player, SOUND.handsOut, LATE);
    } else {
      fight.pursuit = { cast: tick };
      animate(xamphur, SEQ.pursue);
      sound(player, SOUND.pursue);
    }
    fight.summonNext = !fight.summonNext;
  }

  class GraspMethod extends CombatMethod {
    type() { return CombatType.MAGIC; }
    hits(npc, target) {
      const hit = new PendingHit(npc, target, this, { delay: 0 });
      hit.setProtectionShare(GRASP.prayedShare);
      return [hit];
    }
    handleAfterHitEffects(hit) {
      const player = hit.getTarget();
      const chance = fights.get(player)?.marked ? GRASP.markedBind : GRASP.bind;
      const binds = hit.getTotalDamage() > 0 && Math.random() < chance;
      if (binds) CombatFactory.freezeTicks(player, GRASP.bindTicks, null, hit.getAttacker(), "bind");
      player.performGraphic(new Graphic(binds ? SPOT.bind : SPOT.grasp));
    }
  }
  const graspMethod = new GraspMethod();

  function grasp({ player, xamphur }) {
    animate(xamphur, SEQ.grasp);
    for (const id of SOUND.grasp) sound(player, id);
    for (const hit of graspMethod.hits(xamphur, player)) CombatFactory.addPendingHit(hit);
  }

  /** The hand that came up last tick hits a player who stayed on it; the next comes up under them. */
  function pursue(fight, tick) {
    const { player, scene, xamphur, fallen, at } = fight;
    fight.fallen = null;
    if (fallen && fallen[0] === at[0] && fallen[1] === at[1]) {
      const hit = new HitDamage(between(PURSUIT.damage), HitMask.RED).markMonsterHit();
      hit.onApplied(() => player.getCombat().markHeldHit(xamphur));
      player.getCombat().getHitQueue().addPendingDamage([hit]);
    }
    if (!fight.pursuit) return;
    const since = tick - fight.pursuit.cast;
    if (since < PURSUIT.from) return;
    const right = (since - PURSUIT.from) % 2 === 0;
    player.getPacketSender().sendGraphic(new Graphic(right ? SPOT.rightHand : SPOT.leftHand), scenes.tileFor(scene, [...at, 0]));
    sound(player, SOUND.pursuingHand, LATE);
    fight.fallen = at;
    if (since >= PURSUIT.to) fight.pursuit = null;
  }

  /** One hand at each side of him, facing as he does (the nearest of eight ways to the player). */
  function summonHands(fight) {
    const { player, scene, xamphur, at } = fight;
    fight.handsAt = null;
    xamphur.setNpcTransformationId(FORM.handless);
    updateBar(fight);
    animate(xamphur, -1);
    const [left, bottom] = sourceTile(xamphur);
    const angle = Math.round(Math.atan2(at[1] - bottom, at[0] - left) / (Math.PI / 4)) * (Math.PI / 4);
    const dx = Math.round(Math.cos(angle)), dy = Math.round(Math.sin(angle));
    const x = left + 1, y = bottom + 1;
    for (const [id, tile] of [[LEFT_HAND, [x - dy, y + dx]], [RIGHT_HAND, [x + dy, y - dx]]]) {
      const hand = scenes.actor(scene, id, [...tile, 0], [tile[0] + dx, tile[1] + dy]);
      hand.getCombat().attack(player);
      fight.hands.push(hand);
    }
  }

  class HandMethod extends MeleeCombatMethod {
    start(npc, target) {
      super.start(npc, target);
      if (target.isPlayer()) sound(target, SOUND.handAttack);
    }
    handleAfterHitEffects(hit) {
      const player = hit.getTarget();
      const fight = fights.get(player);
      if (!fight || fight.acting || hit.getTotalDamage() <= 0) return;
      if (!fight.marked && Math.random() >= CORRUPTION.chance) return;
      fight.marked = false;
      Corruption.corrupt(player, CORRUPTION.base);
    }
  }
  api.registerNpcCombatMethodProvider([LEFT_HAND, RIGHT_HAND], HandMethod, { singleton: false });

  /** He is never killed: the hit that would do it is where his own ending starts. */
  api.onNpcBeforeDeath((event) => {
    const fight = fightOf(event.npc);
    if (!fight) return;
    event.preventDeath = true;
    if (fight.beaten !== null) return;
    fight.beaten = World.getProcessCycle();
    fight.pursuit = null;
    fight.handsAt = null;
  });

  function beaten(fight, since) {
    const { player, xamphur, scene } = fight;
    if (since === BEATEN.healed) {
      xamphur.setHitpoints(xamphur.getMaxHitpoints());
      updateBar(fight);
      xamphur.forceChat(BEATEN_LINE);
      sound(player, SOUND.beaten);
    } else if (since === BEATEN.cast) {
      animate(xamphur, SEQ.demonbane);
      xamphur.performGraphic(new Graphic(SPOT.cast));
      player.performGraphic(new Graphic(SPOT.demonbane, LATE));
      sound(player, SOUND.demonbane);
      sound(player, SOUND.struck, LATE);
    } else if (since === BEATEN.down) {
      setStage(player, stages.down);
      player.getCombat().reset();
      for (const hand of fight.hands) {
        hand.getCombat().reset();
        hand.setScriptedMovement(true);
      }
      // Held where they fall; the minimap and the rest go with the new copy.
      fight.acting = true;
      still(player);
      player.setUntargetable(true);
      scenes.face(player, [fight.at[0] + 1, fight.at[1]]);
      animate(player, SEQ.knockedOut);
      for (const id of SOUND.knockedOut) sound(player, id);
    } else if (since === BEATEN.dark) {
      hideBar(player);
      fight.dark = true;
      scenes.fade(player, true);
      scenes.hold(player);
      // Not from his own turn: the copy goes, and he with it.
      scenes.later(scene, BEATEN.carried - BEATEN.dark, () => {
        if (player.getHitpoints() <= 0) return;
        releaseDying(fight);
        fight.hands = [];
        fight.xamphur = null;
        if (scenes.swap(scene, LAIR, WOKEN_TILE)) carried(fight);
      });
    }
  }

  /** The lizardmen sent for the body, and the player coming to. */
  function carried(fight) {
    const { player, scene } = fight;
    fight.began = null;
    scene.rules.musicTrack = MUSIC.silence;
    PrayerHandler.deactivatePrayers(player);
    Corruption.cure(player);
    cutscene(fight);
    scenes.hold(player);
    scenes.face(player, [WOKEN_TILE[0], WOKEN_TILE[1] - 1]);
    setPose(player, UNCONSCIOUS);
    animate(player, -1);
    closeGates(scene);
    const lizardmen = [3033, 3031].map((x) => {
      const npc = scenes.actor(scene, LIZARDMAN, [x, 5932, 0], [x, 5933]);
      npc.setScriptedMovement(true);
      return npc;
    });
    const walk = (y) => lizardmen.forEach((npc, i) => scenes.walk(npc, [i ? 3031 : 3033, y, 0]));
    scenes.later(scene, 7, () => { scene.rules.musicTrack = MUSIC.after; });
    scenes.later(scene, 8, () => {
      walk(5936);
      scenes.camera(player, [3025, 5937, 490], [3039, 5937, 340]);
    });
    scenes.later(scene, 9, () => lighten(fight));
    scenes.later(scene, 12, () => lizardmen.forEach((npc) => scenes.face(npc, WOKEN_TILE)));
    scenes.later(scene, 13, () => {
      say(player, LIZARDMAN, KNOCKED_OUT, "ZAs4yK", "gCknas", OVER_THE_BODY);
      whenRead(fight, () => {
        scenes.hold(player);
        animate(player, SEQ.comingTo);
        walk(5928);
        scenes.later(scene, 3, () => {
          setStage(player, stages.woken);
          fight.dark = true;
          scenes.fade(player, true);
        });
        scenes.later(scene, 5, () => wake(fight));
      });
    });
  }

  /** In the real laboratory, still dark: the scene's end leaves the player on the tile their copy's stands for. */
  function wake(fight) {
    const { player } = fight;
    fight.dark = false;
    scenes.end(player, false);
    player.getPacketSender().sendInterfaceRemoval();
    scenes.later(player, 3, () => scenes.fade(player, false));
    scenes.later(player, 5, () => say(player, FORM.arrives, KNOCKED_OUT, "gCknas", null, [PUZZLED, PUZZLED]));
  }

  /** The boss bar follows every hit he takes. */
  api.onCustomEvent("combat:damage-applied", ({ target }) => {
    const fight = fightOf(target);
    if (fight) updateBar(fight);
  });

  /** The gate at the entrance, and Escape and Quick-escape on the one behind him. */
  api.onObjectInteraction?.((event) => {
    const fight = event.objectId === ESCAPE_GATE || event.objectId === OUTER_GATE ? fights.get(event.player) : null;
    if (!fight || fight.acting) return;
    event.handled = true;
    if (event.objectId === OUTER_GATE) return openGate(fight);
    scenes.end(event.player, false);
    event.player.moveTo(new Location(...exit));
  });

  return { visit, enter, enterKnockedOut };
};
