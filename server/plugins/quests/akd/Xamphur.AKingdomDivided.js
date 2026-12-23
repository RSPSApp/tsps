/**
 * Xamphur, A Kingdom Divided's fight in the laboratory under the Lizardman Temple (RSProx recording 9405d6837b82, rev
 * 243, ticks 7862-8285: the first visit, the whole fight and the lizardmen after it).
 *
 * - The laboratory is a copy of the map from 3008,5888. The first time, Veos and then Xamphur come to the player and he
 *   changes in front of them; a player who comes back goes straight to him (Wiki; the ticks of that are the Judge's).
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
const FORM = Object.freeze({ arrives: 10951, changing: 10953, changed: 10954, handless: 10956 });
const LEFT_HAND = 10957;
const RIGHT_HAND = 10958;
const VEOS = 10949;
const LIZARDMAN = 10948;
const MARK = 41881; // Mark of Darkness
const ESCAPE_GATE = 41878;
const GATE = 41903;
const NO_RETALIATE_FLAG = "combat:no-retaliate";

const LAIR = Object.freeze({ sourceChunk: [376, 736], size: 13 });
const COPY = Object.freeze([3008, 3071, 5888, 5951, 0]);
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
const DOORWAY = "the-mysterious-mage-through-the-doorway";
const KNOCKED_OUT = "the-mysterious-mage-knocked-out";

/**
 * `say(player, npcId, variant, after, before)` plays a transcript's steps between two of its actions; `setStage` moves the
 * quest on: `stages` are { met, down, woken }.
 */
module.exports = function createXamphurFight(api, { scenes, exit, onSpawn, say, setStage, stages }) {
  const {
    Animation, CombatFactory, CombatMethod, CombatType, Graphic, HitDamage, HitMask, Location, MeleeCombatMethod, NPC, PendingHit, PrayerHandler, World,
  } = api.core;
  const Corruption = require("../../bosses/phantommuspah/Corruption.PhantomMuspah");
  const between = ([min, max]) => min + Math.floor(Math.random() * (max - min + 1));
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSoundEffect(id, 1, delay);
  const sourceTile = (mobile) => {
    const at = scenes.toSource(mobile);
    return [at.getX(), at.getY()];
  };
  const animate = (mobile, id) => mobile.performAnimation(new Animation(id));

  /** The fight a player is in, by player: their hands' own attacks ask it. */
  const fights = new WeakMap();
  /** The fight `npc` is the Xamphur of, in whichever form he is shown. */
  const fightOf = (npc) => {
    const fight = npc?.__questSceneOwner ? fights.get(npc.__questSceneOwner) : null;
    return fight?.xamphur === npc ? fight : null;
  };
  /** Players in the dark on their way in: a second click meanwhile is nothing. */
  const entering = new WeakSet();

  /** `ready` is asked again when the dark is full; `go` opens the scene. */
  function intoTheDark(player, ready, ticks, go) {
    scenes.later(player, ticks, () => {
      entering.delete(player);
      if (ready()) return go();
      scenes.controls(player, false);
      scenes.closeFade(player);
    });
  }

  /** The door, once the voices behind it are done: Veos takes the player in. */
  function meet(player, ready) {
    if (entering.has(player)) return;
    entering.add(player);
    scenes.controls(player, true);
    scenes.hold(player);
    sound(player, SOUND.teleportCast);
    scenes.later(player, 1, () => {
      player.performGraphic(new Graphic(SPOT.teleport));
      animate(player, SEQ.teleport);
      sound(player, SOUND.teleport);
    });
    scenes.later(player, 2, () => scenes.fade(player, true, SHORT_FADE));
    intoTheDark(player, ready, 4, () => introduce(player));
  }

  /** A player who has met him: straight to the fight. */
  function enter(player, ready) {
    darken(player, ready, () => {
      const fight = open(player, PLAYER_TILE, [PLAYER_TILE[0], PLAYER_TILE[1] - 1]);
      spawnXamphur(fight, XAMPHUR_TILE);
      furnish(fight);
      scenes.controls(player, true);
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

  function darken(player, ready, go) {
    if (entering.has(player)) return;
    entering.add(player);
    scenes.controls(player, true);
    scenes.fade(player, true);
    intoTheDark(player, ready, REENTRY.arrive, go);
  }

  function lighten(fight, cycles) {
    fight.dark = false;
    scenes.fade(fight.player, false, cycles);
  }

  function open(player, at, facing) {
    const fight = {
      player, scene: null, xamphur: null, began: null, acting: true, dark: true, tabsHidden: false, at: [at[0], at[1]],
      nextTurn: TURN.first, lastTurn: null, grasps: GRASPS.first, summonNext: false, pursuit: null, fallen: null,
      handsAt: null, hands: [], handsDown: false, marked: false, beaten: null,
    };
    fight.scene = scenes.open(player, "xamphur", [COPY], {
      canTeleport: () => (fight.acting ? false : null),
      canAttack: () => (fight.acting ? false : null),
      multi: true,
      musicTrack: MUSIC.fight,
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
      player.setRenderAnimations(null);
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
  function releaseDying({ scene, hands }) {
    for (const hand of hands) {
      if (!hand.isDyingFunction()) continue;
      const index = scene.actors.indexOf(hand);
      if (index >= 0) scene.actors.splice(index, 1);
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

  /** The first visit, up to the fight. */
  function introduce(player) {
    const fight = open(player, PLAYER_TILE, [PLAYER_TILE[0], PLAYER_TILE[1] + 1]);
    const { scene } = fight;
    scene.rules.musicTrack = null;
    cutscene(fight);
    const veos = scenes.actor(scene, VEOS, [3032, 5938, 0], [3032, 5937]);
    const xamphur = spawnXamphur(fight, [3031, 5928, 0]);
    xamphur.setNpcTransformationId(FORM.arrives);
    scenes.later(scene, 1, () => {
      animate(player, -1);
      lighten(fight, SHORT_FADE);
      scenes.camera(player, [3032, 5928, 500], [3032, 5940, 350]);
    });
    scenes.later(scene, 3, () => {
      say(player, FORM.arrives, DOORWAY, "3nVLLc", "iijOKH");
      whenRead(fight, () => {
        scenes.hold(player);
        veos.performGraphic(new Graphic(SPOT.teleport));
        animate(veos, SEQ.teleport);
        sound(player, SOUND.teleport);
        scenes.later(scene, 3, () => scenes.removeActor(scene, veos));
        scenes.later(scene, 4, () => {
          say(player, FORM.arrives, DOORWAY, "iijOKH", "hN_cTb");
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
      say(player, FORM.arrives, DOORWAY, "hN_cTb");
      whenRead(fight, () => change(fight));
    });
  }

  function change(fight) {
    const { player, scene, xamphur } = fight;
    setStage(player, stages.met);
    scenes.hold(player);
    scenes.camera(player, [3030, 5941, 540], [3033, 5928, 400]);
    player.getPacketSender().sendClientScript(143, 160, 1088); // cam_forceangle: how the camera is left after the scene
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
    scenes.loc(scene, { id: ESCAPE_GATE, x: 3032, y: 5925, type: 0, face: 3 });
    scenes.loc(scene, { id: GATE, x: 3043, y: 5912, type: 0, face: 1 });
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
      const hit = new HitDamage(between(PURSUIT.damage), HitMask.RED);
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
      for (const hand of fight.hands) {
        hand.getCombat().reset();
        hand.setScriptedMovement(true);
      }
      animate(xamphur, SEQ.demonbane);
      xamphur.performGraphic(new Graphic(SPOT.cast));
      player.performGraphic(new Graphic(SPOT.demonbane, LATE));
      sound(player, SOUND.demonbane);
      sound(player, SOUND.struck, LATE);
    } else if (since === BEATEN.down) {
      setStage(player, stages.down);
      player.getCombat().reset();
      cutsceneHold(fight);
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

  function cutsceneHold(fight) {
    fight.acting = true;
    scenes.controls(fight.player, true);
    fight.player.setUntargetable(true);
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
    player.setRenderAnimations(UNCONSCIOUS);
    animate(player, -1);
    scenes.loc(scene, { id: GATE, x: 3032, y: 5925, type: 0, face: 3 });
    scenes.loc(scene, { id: GATE, x: 3043, y: 5912, type: 0, face: 1 });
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
      say(player, LIZARDMAN, KNOCKED_OUT, "ZAs4yK", "gCknas");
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
    scenes.later(player, 5, () => say(player, FORM.arrives, KNOCKED_OUT, "gCknas"));
  }

  /** The boss bar follows every hit he takes. */
  api.onCustomEvent("combat:damage-applied", ({ target }) => {
    const fight = fightOf(target);
    if (fight) updateBar(fight);
  });

  /** Escape and Quick-escape, on the gate behind him. */
  api.onObjectInteraction?.((event) => {
    const fight = event.objectId === ESCAPE_GATE ? fights.get(event.player) : null;
    if (!fight || fight.acting) return;
    event.handled = true;
    scenes.end(event.player, false);
    event.player.moveTo(new Location(...exit));
  });

  return { meet, enter, enterKnockedOut };
};
