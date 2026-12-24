/**
 * Sins of the Father, stages 124-134: the return from Safalaan's walk, the Castle Drakan arrival,
 * the way into the fight and the escape after it. RSProx captures local 1140 (ticks 22182-22997),
 * with 102, 1637, 100913 and the death re-entry in 101499 (ticks 12847-12854). Tiles are source
 * tiles; ticks count from the Continue before them. The fight is Vanstrom.SinsOfTheFather.js, the
 * ending Hideout.SinsOfTheFather.js.
 *
 * Ours (not captured): a talk shut early, a logout or a death during the arrival or the escape puts
 * the player back at the graveyard, where Veliaf's "Let's go." plays that part again (128 the
 * arrival, 130 the fight, 132 the escape). The barrier's "Escape" asks first, "Quick-escape" does
 * not, and both lead to the graveyard.
 */
const STAGE = require("./Stages.SinsOfTheFather");
const { talkMaySetOff } = require("../../world/LastClick");
const { onTheWay } = require("../../world/Landing");

const PAGE = "Sins of the Father";
const SCENE_NAME = "castle";
const COPY = { instance: { sourceChunk: [442, 413], size: 13 }, bounds: [[3555, 3592, 3340, 3378, 0]] };
const ESCAPE_COPY = { instance: { sourceChunk: [440, 413], size: 13 }, bounds: [[3555, 3592, 3340, 3378, 0]] };
const GRAVEYARD = [3706, 3187, 0];

const ARRIVAL_VARIANT = "a-bloody-show-face-to-face-with-the-lord-of-vampyrium";
const ESCAPE_VARIANT = "shattered-after-defeating-vanstrom";

const FIGHT_ENTRY = [3572, 3358, 0];
const BARRIER_ID = 38000;
const BARRIER_BIG_ID = 38001;
const BARRIER_NOOP_ID = 38002;
const BARRIER_BIG_NOOP_ID = 38003;
const BLOCK_RANGE_ID = 31588;
const BARRIER_LOCS = [[BARRIER_ID, 3575, 3357], [BARRIER_BIG_ID, 3575, 3353], [BARRIER_BIG_ID, 3575, 3360],
  [BLOCK_RANGE_ID, 3565, 3358]];

// The arrival's cast: [name, npc id, tile]; all but the player's own walk 13 tiles west.
const ARRIVAL_START = [3587, 3358, 0];
const ARRIVAL_WALK = 13;
const ARRIVALS = [
  ["vanescula", 9575, [3585, 3358]],
  ["elite1", 9600, [3585, 3356]],
  ["elite2", 9601, [3588, 3356]],
  ["elite3", 9599, [3588, 3360]],
  ["elite4", 9602, [3585, 3360]],
  ["polmafi", 9555, [3586, 3356]],
  ["kael", 9545, [3586, 3357]],
  ["veliaf", 9525, [3587, 3357]],
  ["safalaan", 9539, [3587, 3359]],
  ["vertida", 9549, [3586, 3359]],
  ["radigad", 9552, [3586, 3360]],
  ["ivan", 9534, [3588, 3358]], // a tick behind the rest
];
const ELITE_DEATH_DELAYS = { elite1: 3, elite2: 5, elite3: 0, elite4: 2 };
const ARMED = { polmafi: 9556, vertida: 9550, kael: 9546, safalaan: 9542, veliaf: 9526, ivan: 9535, radigad: 9553 };

const VANSTROM_HUMAN_ID = 9566;
const VANSTROM_VYRE_ID = 9567;
const VANSTROM_ENRAGE_SCENE_ID = 9568;
const VANSTROM_FIGHT_ID = 9569;
const LOWERNIEL_ID = 9579;
const VANESCULA_VYRE_ID = 9576;
const VANESCULA_TRAPPED_ID = 9577;
const SAFALAAN_SCENE_ID = 9539;
const SAFALAAN_HURT_ID = 9540;
const SAFALAAN_DOWN_ID = 9541;
const SAFALAAN_ARMED_ID = 9542;
const VELIAF_ARMED_ID = 9526;
const IVAN_ARMED_ID = 9535;
const ELITE_LEFT_ID = 9603;
const ELITE_RIGHT_ID = 9604;
const ELITE_WATCH_ID = 9600;
const VYREWATCH_ID = 9605;
const VYREWATCH_FLYING_ID = 9606;
const VYREWATCH_LANDED_ID = 9607;
const VYREWATCH_SWOOPING_ID = 9608;
const INVISIBLE_PLAYER_ID = 716;

const SONG_SILENCE = 147;
const SONG_ARRIVAL = 673; // You Have My Attention
const SONG_SLAUGHTER = 668;
const SONG_FIGHT = 672; // Upir Likhyi
const SONG_BLAST = 665;
const SCRIPT_CAMERA_ANGLE = 143;
const SNAP = undefined; // the captured scenes' 232/100
const pan = (rate) => ({ rate, rate2: 0 });

// Lines the transcript runs on past, after which live holds a beat: [line, the step added].
const ARRIVAL_BEATS = [
  ["Vanescula? What's going on here?", "sotf-approach"],
  ["Kael! Vertida!", "sotf-vanstrom"],
  ["Safalaan don't!", "sotf-safalaan"],
];

module.exports = function createSinsCastle(api, { cutscenes, stageOf, advance, play, hasFlail, flailMissing, vanstrom, hideout }) {
  const { Animation, Graphic } = api.core;
  const Scenes = cutscenes.Scenes;
  const { startTranscript } = require("../QuestRuntime");

  const sceneOf = (player) => cutscenes.get(player, SCENE_NAME);
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSound(id, 255, delay);
  const song = (player, id) => player.getPacketSender().sendSong(id);
  const unlock = (player, trackId) => api.emitCustomEvent("music:unlock-track", { player, trackId });
  const animate = (mobile, id, delay = 0) => mobile?.performAnimation(new Animation(id, delay));
  const graphic = (mobile, id, delay = 0, height = 0) => mobile?.performGraphic(Graphic.delayed(id, delay, height));
  const walk = (cut, npc, ...tiles) => { if (npc) cut.walk(npc, ...tiles.map(([x, y]) => [x, y, 0])); };
  const glide = (cut, npc, [x, y], options) => npc?.exactMove(cut.tile([x, y, 0]), options);
  const remove = (cut, name) => {
    if (cut.data.cast?.[name]) cut.removeActor(cut.data.cast[name]);
    if (cut.data.cast) delete cut.data.cast[name];
  };

  function begin(player) {
    const cut = cutscenes.start(player, { name: SCENE_NAME, exit: GRAVEYARD });
    player.getMovementQueue().reset().setBlockMovement(true);
    return cut;
  }

  function speakers(cut) {
    return (speaker) => ({
      "Vanstrom Klause": cut.data.vampyre ? VANSTROM_VYRE_ID : cut.data.escape ? VANSTROM_ENRAGE_SCENE_ID : VANSTROM_HUMAN_ID,
      "Vanescula Drakan": 9575,
      "Lowerniel Drakan": LOWERNIEL_ID,
      "Safalaan Hallow": cut.data.escape ? SAFALAAN_SCENE_ID : SAFALAAN_ARMED_ID,
      "Veliaf Hurtz": VELIAF_ARMED_ID,
      "Ivan Strom": IVAN_ARMED_ID,
      "Radigad Ponfit": ARMED.radigad,
      "Kael Forshaw": ARMED.kael,
    })[speaker];
  }

  /** The playable room a fight copy gives; teleports are allowed once play is handed back. */
  function openCopy(cut, copy, at) {
    cut.open({
      instance: copy.instance, bounds: copy.bounds, at,
      rules: { multi: true, canTeleport: () => (cut.released ? null : false) },
    });
  }

  // ---------------------------------------------------------------- Safalaan's walk

  /** "You and Safalaan return to the graveyard.": a held box over a fade, 124 on the way (1140 t22182-22188). */
  function returnFromWalk(event) {
    if (!talkMaySetOff(event)) return;
    const { player } = event;
    event.box = { statement: true, holdTicks: 6, advance: true };
    const aboard = onTheWay(player);
    Scenes.controls(player, true);
    Scenes.fade(player, true);
    Scenes.later(player, 3, () => {
      if (!aboard()) return;
      if (stageOf(player) < STAGE.SAFALAAN_BACK) advance(player, STAGE.SAFALAAN_BACK);
      player.moveTo(new api.core.Location(...GRAVEYARD));
    });
    Scenes.later(player, 4, () => Scenes.fade(player, false));
    Scenes.later(player, 6, () => Scenes.controls(player, false));
  }

  // ---------------------------------------------------------------- the arrival

  /** "The player, Vanescula, and the Myreque go to Castle Drakan." */
  function depart(event) {
    const { player } = event;
    event.handled = true;
    event.end = true;
    if (!hasFlail(player)) {
      flailMissing(player);
      return;
    }
    arrive(player);
  }

  function arrive(player) {
    const cut = begin(player);
    cut.data.cast = {};
    cut.speakers = speakers(cut);
    cut.blackout({ box: false });
    cut.hold();
    cut.later(2, () => {
      cut.state(true, { song: SONG_SILENCE });
      unlock(player, SONG_ARRIVAL);
    });
    cut.later(3, () => {
      openCopy(cut, COPY, ARRIVAL_START);
      if (stageOf(player) < STAGE.CASTLE_ARRIVAL) advance(player, STAGE.CASTLE_ARRIVAL);
      player.getPacketSender().sendClientScript(SCRIPT_CAMERA_ANGLE, 160, 512);
    });
    cut.later(7, () => {
      for (const [name, id, [x, y]] of ARRIVALS) cut.data.cast[name] = cut.actor(id, [x, y, 0], [x, y - 1]);
      cut.camera([3589, 3358, 500], [3574, 3358, 400], SNAP);
    });
    cut.later(8, () => {
      for (const [name, , [x, y]] of ARRIVALS) {
        if (name !== "ivan") walk(cut, cut.data.cast[name], [x - ARRIVAL_WALK, y]);
      }
      cut.walkPlayer([ARRIVAL_START[0] - ARRIVAL_WALK, ARRIVAL_START[1], 0], ARRIVAL_WALK + 1);
      cut.camera([3581, 3358, 500], [3566, 3358, 400], pan(2));
      song(player, SONG_ARRIVAL);
    });
    cut.later(9, () => {
      walk(cut, cut.data.cast.ivan, [3575, 3358]);
      cut.fadeIn({ cycles: 80 });
    });
    cut.later(15, () => cut.camera([3580, 3358, 1200], [3565, 3358, 400], pan(2)));
    cut.later(30, () => {
      cut.data.cast.vanstrom = cut.actor(VANSTROM_HUMAN_ID, [3569, 3351, 0], [3569, 3352]);
      cut.camera([3570, 3358, 500], [3572, 3358, 400], SNAP);
      cut.camera([3566, 3358, 500], [3572, 3358, 400], pan(2));
    });
    cut.later(38, () => {
      startTranscript(api, player, VANSTROM_HUMAN_ID, PAGE, ARRIVAL_VARIANT, addBeats);
      cut.watch(() => cut.leave({ to: GRAVEYARD }));
    });
  }

  /** The arrival's talk without its opening direction, with a step after each line that holds a beat. */
  function addBeats(steps) {
    const out = [];
    for (const step of steps) {
      if (step.id === "Q7O_0h") continue;
      out.push(step);
      const beat = ARRIVAL_BEATS.find(([line]) => step.text === line);
      if (beat) out.push({ type: "action", id: beat[1], text: "" });
    }
    return out;
  }

  /** Vanstrom comes down to meet them. */
  function approach(cut) {
    cut.camera([3567, 3362, 500], [3571, 3356, 400], pan(2));
    walk(cut, cut.data.cast.vanstrom, [3569, 3352], [3569, 3353], [3569, 3354], [3569, 3355]);
  }

  function lowernielAppears(cut) {
    const { player } = cut;
    sound(player, 4406);
    sound(player, 4437);
    cut.later(4, () => cut.camera([3568, 3358, 740], [3561, 3358, 130], SNAP));
    cut.later(7, () => {
      const lowerniel = cut.actor(LOWERNIEL_ID, [3561, 3358, 0], [3562, 3358]);
      cut.data.cast.lowerniel = lowerniel;
      animate(lowerniel, 8729);
      graphic(lowerniel, 1808);
    });
    cut.later(19, () => cut.camera([3579, 3358, 740], [3561, 3358, 130], pan(1)));
  }

  function lowernielDescends(cut) {
    cut.later(5, () => {
      glide(cut, cut.data.cast.lowerniel, [3567, 3358], { startCycles: 0, endCycles: 360, angle: 1536 });
      animate(cut.data.cast.lowerniel, 8728);
    });
  }

  /** The four vyrewatch sentinels die. */
  function sentinelsDie(cut) {
    const { player, data } = cut;
    cut.later(2, () => {
      song(player, SONG_SLAUGHTER);
      cut.camera([3570, 3350, 500], [3570, 3366, 400], SNAP);
    });
    cut.later(4, () => {
      animate(data.cast.lowerniel, 8739);
      sound(player, 4384, 15);
      sound(player, 4443);
    });
    cut.later(5, () => {
      for (const [name, delay] of Object.entries(ELITE_DEATH_DELAYS)) animate(data.cast[name], 8741, delay);
      cut.camera([3570, 3350, 500], [3575, 3366, 400], pan(1));
    });
    cut.later(10, () => Object.keys(ELITE_DEATH_DELAYS).forEach((name) => remove(cut, name)));
  }

  /** Vanescula turns, is caught, and the Myreque draw their weapons. */
  function vanesculaSubdued(cut) {
    const { player, data } = cut;
    const { vanescula, lowerniel } = data.cast;
    cut.later(1, () => {
      walk(cut, vanescula, [3571, 3358], [3570, 3358]);
      cut.camera([3570, 3350, 500], [3566, 3366, 400], pan(1));
    });
    cut.later(3, () => {
      animate(vanescula, 8744, 12);
      graphic(vanescula, 785, 85);
      sound(player, 4389, 12);
    });
    cut.later(6, () => {
      vanescula?.setNpcTransformationId(VANESCULA_VYRE_ID);
      animate(vanescula, 8745);
    });
    cut.later(9, () => {
      vanescula?.setNpcTransformationId(VANESCULA_TRAPPED_ID);
      animate(vanescula, 8735);
      animate(lowerniel, 8734);
      graphic(lowerniel, 1810);
      sound(player, 4371);
    });
    cut.later(12, () => {
      data.trapped = true;
      writhe(cut);
      for (const [name, id] of Object.entries(ARMED)) data.cast[name]?.setNpcTransformationId(id);
    });
    cut.later(13, () => cut.camera([3570, 3350, 500], [3570, 3366, 400], pan(1)));
  }

  function writhe(cut) {
    const vanescula = cut.data.cast.vanescula;
    if (!cut.data.trapped || !vanescula) return;
    graphic(vanescula, 1811);
    sound(cut.player, 4419);
    cut.later(3, () => writhe(cut));
  }

  /** Radigad, Kael, Vertida and Polmafi are burnt. */
  function myrequeBurn(cut) {
    const { player, data } = cut;
    animate(data.cast.lowerniel, 8740);
    sound(player, 4384, 15);
    const burnt = [["radigad", [3572, 3360], 1], ["polmafi", [3572, 3356], 0], ["vertida", [3572, 3359], 3],
      ["kael", [3572, 3357], 1]];
    cut.later(1, () => {
      for (const [name, tile, delay] of burnt) {
        walk(cut, data.cast[name], tile);
        animate(data.cast[name], 8644, delay);
        graphic(data.cast[name], 1813, delay);
      }
    });
    cut.later(2, () => {
      sound(player, 512);
      sound(player, 4344);
    });
    cut.later(5, () => burnt.forEach(([name]) => remove(cut, name)));
  }

  function lowernielLeaves(cut) {
    const { player, data } = cut;
    sound(player, 4404);
    cut.later(2, () => {
      data.trapped = false;
      animate(data.cast.vanescula, 8743);
      graphic(data.cast.vanescula, 1812);
      animate(data.cast.lowerniel, 8731);
      graphic(data.cast.lowerniel, 1809);
    });
    cut.later(6, () => {
      remove(cut, "vanescula");
      remove(cut, "lowerniel");
    });
    cut.later(7, () => {
      cut.walkPlayer([3574, 3357, 0], 3);
      walk(cut, data.cast.veliaf, [3575, 3357]);
    });
    cut.later(8, () => {
      cut.camera([3578, 3358, 640], [3565, 3358, 40], SNAP);
      cut.camera([3581, 3358, 640], [3565, 3358, 40], pan(1));
    });
    cut.later(9, () => walk(cut, data.cast.vanstrom, [3569, 3356], [3569, 3357], [3570, 3358], [3571, 3358]));
  }

  function vanstromTransforms(cut) {
    const { player, data } = cut;
    animate(data.cast.vanstrom, 8744, 12);
    graphic(data.cast.vanstrom, 785, 85);
    sound(player, 4389, 12);
    cut.later(3, () => {
      data.vampyre = true;
      data.cast.vanstrom?.setNpcTransformationId(VANSTROM_VYRE_ID);
      animate(data.cast.vanstrom, 8745);
    });
  }

  /** The energy barrier: Veliaf and Ivan are thrown back behind it. */
  function barrierRises(cut) {
    const { player, data } = cut;
    cut.later(1, () => {
      animate(data.cast.vanstrom, 8722);
      sound(player, 4421);
    });
    cut.later(3, () => cut.camera([3574, 3353, 500], [3575, 3358, 100], SNAP));
    cut.later(4, () => {
      for (const [name, tile] of [["veliaf", [3576, 3357]], ["ivan", [3576, 3359]]]) {
        glide(cut, data.cast[name], tile, { startCycles: 0, endCycles: 15, angle: 512 });
        animate(data.cast[name], 1157);
      }
      sound(player, 4354);
    });
    cut.later(10, () => cut.camera([3572, 3351, 500], [3572, 3366, 400], SNAP));
  }

  const safalaanSteps = (cut) => walk(cut, cut.data.cast.safalaan, [3573, 3358], [3572, 3358]);

  function safalaanStruck(cut) {
    const { player, data } = cut;
    glide(cut, data.cast.safalaan, [3574, 3358], { startCycles: 20, endCycles: 60, angle: 512 });
    animate(data.cast.safalaan, 8645, 20);
    animate(data.cast.vanstrom, 8705);
    sound(player, 4381, 20);
    cut.later(3, () => data.cast.safalaan?.setNpcTransformationId(SAFALAAN_DOWN_ID));
    cut.later(6, () => cut.camera([3581, 3358, 640], [3565, 3358, 10], SNAP));
  }

  function barrierLocs(cut) {
    for (const [id, x, y] of BARRIER_LOCS) cut.loc({ id, x, y });
  }

  /** "Vanstrom attacks the player." */
  function startsFighting(cut) {
    const { player, data } = cut;
    cut.later(1, () => {
      if (data.cast.vanstrom) remove(cut, "vanstrom");
      data.fighter = cut.actor(VANSTROM_FIGHT_ID, [3571, 3358, 0], [3574, 3357]);
    });
    cut.later(2, () => {
      song(player, SONG_FIGHT);
      unlock(player, SONG_FIGHT);
      barrierLocs(cut);
    });
    cut.later(3, () => startFight(cut, 1));
  }

  function startFight(cut, firstAttack) {
    const { player, data } = cut;
    if (stageOf(player) < STAGE.CASTLE_FIGHT) advance(player, STAGE.CASTLE_FIGHT);
    cut.release();
    if (data.fighter) vanstrom.start(cut, data.fighter, { firstAttack, onKill: () => escape(cut) });
  }

  const BEATS = {
    "sotf-approach": [8, approach],
    zyWTvA: [21, lowernielAppears],
    sP5IYB: [20, lowernielDescends],
    VDTS2V: [10, sentinelsDie],
    hevnTM: [16, vanesculaSubdued],
    EU6GYZ: [4, myrequeBurn],
    "sotf-vanstrom": [2, (cut) => cut.camera([3570, 3350, 500], [3567, 3366, 400], pan(1))],
    iLdUY1: [14, lowernielLeaves],
    "3KVPrA": [6, vanstromTransforms],
    ZaLf88: [11, barrierRises],
    "sotf-safalaan": [3, safalaanSteps],
    WcJFsy: [7, safalaanStruck],
    "2PLAE9": [3, startsFighting],
  };

  // ---------------------------------------------------------------- back into the fight

  /** Veliaf's "Let's go.": the arrival, the fight or the escape, whichever was left unfinished. */
  function resume(player) {
    const stage = stageOf(player);
    if (stage < STAGE.CASTLE_FIGHT) arrive(player);
    else if (stage < STAGE.VANSTROM_DEAD) enterFight(player);
    else if (stage === STAGE.VANSTROM_DEAD) escape(begin(player));
  }

  /** Straight into the fight, without the arrival (101499 ticks 12847-12854). */
  function enterFight(player) {
    const cut = begin(player);
    cut.data.cast = {};
    cut.blackout({ box: false });
    cut.hold();
    cut.later(2, () => cut.state(true, { song: SONG_FIGHT }));
    cut.later(3, () => {
      openCopy(cut, COPY, FIGHT_ENTRY);
      cut.data.fighter = cut.actor(VANSTROM_FIGHT_ID, [3568, 3358, 0], [3572, 3358]);
      cut.actor(SAFALAAN_DOWN_ID, [3574, 3358, 0], [3564, 3358]);
      cut.actor(VELIAF_ARMED_ID, [3576, 3357, 0], [3571, 3358]);
      cut.actor(IVAN_ARMED_ID, [3576, 3359, 0], [3571, 3358]);
      barrierLocs(cut);
    });
    cut.later(5, () => cut.fadeIn());
    cut.later(7, () => {
      player.getDialogueManager().reset();
      player.getPacketSender().sendInterfaceRemoval();
      startFight(cut, 0);
    });
  }

  function leaveByBarrier(player) {
    sceneOf(player)?.leave({ to: GRAVEYARD });
  }

  function barrier(event) {
    const { player } = event;
    if (!sceneOf(player)?.released) return false;
    event.handled = true;
    api.sendMultiChatboxPrompt(player, "Leave the fight?",
      "Yes.", () => leaveByBarrier(player),
      "No.", () => {});
    return true;
  }

  function quickEscape(event) {
    const { player } = event;
    if (!sceneOf(player)?.released) return false;
    event.handled = true;
    leaveByBarrier(player);
    return true;
  }

  // ---------------------------------------------------------------- the escape (1140 t22920-22997)

  /** Vanstrom's last tick: 132 is already set. */
  function escape(cut) {
    const { player } = cut;
    cut.unwatch();
    cut.speakers = speakers(cut);
    cut.data.escape = true;
    cut.data.vampyre = false;
    cut.data.trapped = false;
    player.getCombat().reset();
    player.getMovementQueue().reset().setBlockMovement(true);
    cut.blackout({ box: false });
    cut.hold();
    cut.later(2, () => cut.state(true));
    cut.later(3, () => {
      openCopy(cut, ESCAPE_COPY, [3571, 3356, 0]);
      cut.data.cast = {
        vanstrom: cut.actor(VANSTROM_ENRAGE_SCENE_ID, [3569, 3358, 0], [3570, 3357]),
        safalaan: cut.actor(SAFALAAN_SCENE_ID, [3574, 3358, 0], [3569, 3358]),
        veliaf: cut.actor(VELIAF_ARMED_ID, [3576, 3357, 0], [3569, 3358]),
        ivan: cut.actor(IVAN_ARMED_ID, [3576, 3359, 0], [3569, 3358]),
      };
      cut.loc({ id: BARRIER_NOOP_ID, x: 3575, y: 3357 });
      cut.loc({ id: BARRIER_BIG_NOOP_ID, x: 3575, y: 3353 });
      cut.loc({ id: BARRIER_BIG_NOOP_ID, x: 3575, y: 3360 });
    });
    cut.later(4, () => cut.camera([3570, 3365, 500], [3570, 3350, 400], SNAP));
    cut.later(5, () => {
      cut.fadeIn();
      walk(cut, cut.data.cast.safalaan, [3573, 3358], [3572, 3358], [3571, 3358], [3570, 3358]);
    });
    cut.later(8, () => {
      play(player, VANSTROM_ENRAGE_SCENE_ID, ESCAPE_VARIANT);
      cut.watch(() => cut.leave({ to: GRAVEYARD }));
    });
  }

  /** Safalaan's Icyene powers kill Vanstrom; the vyrewatch come. */
  function safalaanBlast(cut) {
    const { player, data } = cut;
    const { safalaan, vanstrom: father } = data.cast;
    animate(safalaan, 8044);
    graphic(safalaan, 1537);
    sound(player, 1948);
    cut.later(1, () => sound(player, 1943));
    cut.later(2, () => {
      animate(father, 8723, 4);
      graphic(father, 1807, 4);
      sound(player, 4355);
    });
    cut.later(5, () => {
      graphic(safalaan, 1538);
      sound(player, 1945);
    });
    cut.later(6, () => song(player, SONG_BLAST));
    cut.later(7, () => {
      remove(cut, "vanstrom");
      safalaan?.setNpcTransformationId(SAFALAAN_HURT_ID);
    });
    cut.later(10, () => {
      data.cast.left = cut.actor(ELITE_LEFT_ID, [3583, 3359, 0], [3570, 3358]);
      data.cast.right = cut.actor(ELITE_RIGHT_ID, [3587, 3357, 0], [3570, 3358]);
      walk(cut, data.cast.right, [3583, 3357]);
    });
    cut.later(11, () => cut.camera([3567, 3358, 500], [3584, 3358, 400], SNAP));
  }

  /** The camera turns back to Safalaan as the player calls him. */
  function safalaanCalled(event) {
    const cut = event.player && sceneOf(event.player);
    if (!cut?.data.escape || event.text !== "Safalaan?") return;
    const previous = event.before;
    event.before = () => {
      previous?.();
      cut.camera([3570, 3365, 500], [3570, 3350, 400], SNAP);
    };
  }

  function vyrewatchLands(cut) {
    const { player, data } = cut;
    data.cast.flyer = cut.actor(VYREWATCH_FLYING_ID, [3562, 3352, 0], [3570, 3352]);
    walk(cut, data.cast.flyer, [3567, 3352]);
    sound(player, 4383);
    cut.later(6, () => animate(data.cast.flyer, 4695));
    cut.later(10, () => {
      remove(cut, "flyer");
      data.cast.vyrewatch = cut.actor(VYREWATCH_ID, [3568, 3353, 0], [3570, 3358]);
    });
  }

  /** "Ivan teleports himself, Veliaf, and the player out of Castle Drakan, leaving Safalaan behind." */
  function teleportOut(event) {
    const { player } = event;
    const cut = sceneOf(player);
    if (!cut) return;
    event.handled = true;
    cut.unwatch();
    cut.hold();
    const { data } = cut;
    const sender = player.getPacketSender();
    cut.walkPlayer([3575, 3358, 0], 3);
    data.cast.swoop = cut.actor(VYREWATCH_SWOOPING_ID, [3580, 3357, 0], [3570, 3357]);
    walk(cut, data.cast.swoop, [3578, 3358]);
    cut.camera([3567, 3358, 500], [3584, 3358, 400], SNAP);
    cut.later(3, () => {
      animate(data.cast.ivan, 1818);
      graphic(data.cast.ivan, 343);
      sound(player, 199);
    });
    cut.later(4, () => {
      for (const mobile of [player, data.cast.veliaf, data.cast.ivan]) {
        animate(mobile, 1816);
        graphic(mobile, 342, 0, 92);
      }
      sound(player, 200);
    });
    cut.later(7, () => {
      player.setNpcTransformationId(INVISIBLE_PLAYER_ID);
      const onEnd = cut.onEnd;
      cut.onEnd = (logout) => {
        player.setNpcTransformationId(-1);
        onEnd?.(logout);
      };
      remove(cut, "veliaf");
      remove(cut, "ivan");
    });
    cut.later(9, () => {
      remove(cut, "swoop");
      data.cast.landed = cut.actor(VYREWATCH_LANDED_ID, [3578, 3358, 0], [3570, 3358]);
    });
    cut.later(11, () => {
      data.cast.watcher = cut.actor(ELITE_WATCH_ID, [3565, 3366, 0], [3570, 3361]);
      walk(cut, data.cast.watcher, [3570, 3361]);
    });
    cut.later(13, () => {
      cut.camera([3580, 3358, 2100], [3570, 3358, 10], SNAP);
      walk(cut, data.cast.left, [3574, 3359]);
      walk(cut, data.cast.right, [3574, 3357]);
    });
    cut.later(18, () => {
      if (stageOf(player) < STAGE.ESCAPED) advance(player, STAGE.ESCAPED);
      Scenes.fade(player, true, 200);
    });
    cut.later(25, () => {
      sender.sendCameraReset();
      player.setNpcTransformationId(-1);
    });
    cut.later(27, () => animate(player, -1)); // the teleport's: rsprox 1637, 23 ticks after it (t7260-7283)
    cut.later(28, () => hideout.start(player, cut));
  }

  const ESCAPE_BEATS = { I_cLuQ: [11, safalaanBlast], lZSuVS: [12, vyrewatchLands] };

  function handleAction(event) {
    const { player, stepId } = event;
    if (!player) return;
    if (stepId === "JaZXc6") return returnFromWalk(event);
    if (stepId === "HgxSdS") return depart(event);
    if (stepId === "32fCzz") {
      event.handled = true;
      event.end = true;
      return resume(player);
    }
    if (stepId === "y7Pa27") return teleportOut(event);
    const cut = sceneOf(player);
    if (!cut) return;
    const beat = BEATS[stepId] ?? ESCAPE_BEATS[stepId];
    if (!beat) return;
    event.handled = true;
    const [ticks, run] = beat;
    cut.beat(event, ticks, () => run(cut));
  }

  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", safalaanCalled);
  api.onObjectInteraction("Energy Barrier", { Escape: barrier, "Quick-escape": quickEscape });

  return { arrive, resume, escape, inCastle: (player) => !!sceneOf(player) };
};
