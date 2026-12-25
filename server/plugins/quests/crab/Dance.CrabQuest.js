/**
 * Crab Quest's dance lesson, in the dream (rsprox local 1003242, ticks 4406-4547; the sand circles' frames
 * also in 1002457, ticks 6557-6674). Live runs it on the player's Continue: some of its moments come with a
 * line, others play between two lines with the chatbox closed. Both are keyed here by the transcript's own
 * lines and stage directions.
 */
const { cinematicState, hideSideTabs, restoreSideTabs } = require("../QuestScenes");
const VARIANT = "crab-rave";
const SKYBOX_MODEL = 61359;
const MINIMAP_STATE_VARBIT = 6719;
const MINIMAP_OFF = 2;
const CRAB_END = 16474; // crab_maincrab_end
const PENGUIN = 16485;
const CRAB_CIRCLE = 62479;
const HUMAN_CIRCLE = 62480;
const CRAB_CIRCLE_FINAL = 62481;
const HUMAN_CIRCLE_FINAL = 62482;
const CRAB_TILE = [3062, 2641];
const HUMAN_TILE = [3062, 2642];
const PENGUIN_TILE = [3063, 2642];
const RETURN_TILE = [3055, 2637];
const LESSON_DELAY = 7;
const CEREMONY_ASK_DELAY = 6;
const NO_ANIMATION = -1;
const ANIM = { dance: 14501, hide: 1314, hidden: 14500, reveal: 1316, headbang: 10050, kick: 423, spin: 2107, stepBack: 820, cry: 860, penguinJump: 5709 };
const SOUND = { splash: 2496, kick: 2565, penguinFalls: 12111 };
/** A chatbox something else closed (never the player: they are held) comes back after this many ticks. Ours. */
const LOST_CHAT_TICKS = 3;

/** What comes with a line. Circle frames 14511-14518 are crab_sand_circle_1..8. */
const LINE_CUES = new Map([
  ["The point of the dance is to make a sturdy sand nest.", { camera: [3067, 2637, 470, 1, 0] }],
  ["That's definitely a skill I need to level up.", { crabCircle: 14511, crab: ANIM.dance }],
  ["You can sway and wave your claws in time with the music if you want to...", { crabCircle: 14512, crab: ANIM.dance }],
  ["But to be honest, the only thing that really matters...", { crabCircle: 14513, crab: ANIM.dance }],
  ["Is what your back legs are doing.", { crabCircle: 14514 }],
  ["I don't have back legs! Unless I put one at the front and one at the back, like this?", { crabCircle: 14515, crab: ANIM.dance }],
  ["Use those legs to move the sand and gently and push it away.", { crabCircle: 14516, crab: ANIM.dance }],
  ["I will just use one.", { crabCircle: 14517, crab: ANIM.dance }],
  ["As you slowly turn around on the spot...", { crabCircle: 14518, crab: ANIM.dance }],
  ["You can change direction once you've done a full rotation.", { humanCircle: 14512, crab: ANIM.dance }],
  ["Oh no you don't!", { crab: ANIM.dance }],
  ["What?", { crab: ANIM.dance }],
  ["Nothing!", { humanCircle: 14513, crab: ANIM.dance }],
  ["Am I doing this right?", { humanCircle: 14514, crab: ANIM.dance }],
  ["Not really.", { humanCircle: 14515, crab: ANIM.dance }],
  ["We are just drawing a circle.", { humanCircle: 14516 }],
  ["That's how it starts.", { humanCircle: 14517 }],
  ["But if you do it long enough, you have a nest.", { humanCircle: 14518 }],
  ["I bet I can do it faster! Watch this!", { player: NO_ANIMATION, finalCircles: true }],
  ["I should have listened to you!", { player: ANIM.cry }],
]);

module.exports = function createCrabDance(api, { Dream, Scenes, flyPenguin, restart, onReturn, onEnd }) {
  const { Animation, ForceMovement, Location } = api.core;
  const lessons = new Map();

  const active = (player) => lessons.has(player);
  const crabOf = (player) => Dream.npcFor(player, "dance-crab");
  const animate = (actor, id) => actor?.performAnimation?.(id === NO_ANIMATION ? Animation.DEFAULT_RESET_ANIMATION : new Animation(id));
  const circle = (player, id, [x, y]) => Dream.loc(player, { id, x, y });

  function circleFrame(player, [x, y], id) {
    const object = Dream.locAt(player, x, y);
    if (object) player.getPacketSender().sendObjectAnimation(object, new Animation(id));
  }

  function camera(player, [x, y, height, rate, rate2], look = false) {
    const at = Dream.tile(player, x, y);
    player.getPacketSender()[look ? "sendCameraLookAt" : "sendCameraMoveTo"](at.getX(), at.getY(), height, { rate, rate2, heightRelative: false });
  }

  /** `run` at `ticks` from now, only while this lesson lasts. */
  function later(player, ticks, run) {
    const lesson = lessons.get(player);
    Scenes.later(player, ticks, () => { if (lessons.get(player) === lesson) run(); });
  }

  function start(player) {
    if (!Dream.active(player) || active(player)) return;
    lessons.set(player, { line: null, silent: 0, begun: false });
    const sender = player.getPacketSender();
    player.getMovementQueue().reset().setBlockMovement(true);
    player.setUntargetable(true);
    Scenes.fade(player, true);
    later(player, 1, () => sender.sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_OFF));
    later(player, 2, () => {
      cinematicState(player, true);
      hideSideTabs(player);
      sender.sendCameraUnlock(true);
      sender.sendCameraSkybox(SKYBOX_MODEL);
      animate(player, NO_ANIMATION);
    });
    later(player, 4, () => {
      Dream.removeNpc(player, "main-crab");
      Dream.npc(player, "dance-crab", { id: CRAB_END, x: CRAB_TILE[0], y: CRAB_TILE[1], face: [3061, 2641] });
      circle(player, HUMAN_CIRCLE, HUMAN_TILE);
      circle(player, CRAB_CIRCLE, CRAB_TILE);
      player.moveTo(Dream.tile(player, ...HUMAN_TILE));
      camera(player, [3071, 2637, 470, 232, 100]);
      camera(player, [3062, 2641, 50, 232, 100], true);
    });
    later(player, 5, () => {
      sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
      Scenes.fade(player, false);
    });
    later(player, LESSON_DELAY, () => {
      lessons.get(player).begun = true;
      restart(player, VARIANT, null);
    });
  }

  /** The cues that come with a line of the lesson. */
  function line(event) {
    const { player, text } = event;
    const lesson = lessons.get(player);
    if (!lesson) return;
    // The penguin's own line is said by `penguinAppears`, on the tick it is added.
    if (text === "Mission?") {
      event.skip = true;
      return;
    }
    const previous = event.before;
    event.before = () => {
      previous?.();
      lesson.line = text;
      const cue = LINE_CUES.get(text);
      if (cue) play(player, cue);
    };
  }

  function play(player, cue) {
    if (cue.finalCircles) {
      circle(player, HUMAN_CIRCLE_FINAL, HUMAN_TILE);
      circle(player, CRAB_CIRCLE_FINAL, CRAB_TILE);
    }
    if (cue.crabCircle) circleFrame(player, CRAB_TILE, cue.crabCircle);
    if (cue.humanCircle) circleFrame(player, HUMAN_TILE, cue.humanCircle);
    if (cue.player !== undefined) animate(player, cue.player);
    if (cue.crab) animate(crabOf(player), cue.crab);
    if (cue.camera) camera(player, cue.camera);
  }

  /** The player slides between the two circles, as live's exactmove: placed on the far tile, drawn moving there. */
  function slide(player, from, to, [startCycle, endCycle], animation) {
    const start = Dream.tile(player, ...from);
    player.moveTo(Dream.tile(player, ...to));
    // Facing south both ways (angle 0).
    player.setForceMovement(new ForceMovement(start, new Location(to[0] - from[0], to[1] - from[1]), startCycle, endCycle, 2, animation));
    animate(player, animation);
    later(player, 1, () => player.setForceMovement(null));
  }

  function penguinAppears(player, resume) {
    animate(player, NO_ANIMATION);
    animate(crabOf(player), ANIM.dance);
    const penguin = Dream.npc(player, "dance-penguin", { id: PENGUIN, x: PENGUIN_TILE[0], y: PENGUIN_TILE[1], face: HUMAN_TILE });
    penguin?.forceChat("Mission?");
    animate(penguin, ANIM.penguinJump);
    player.getPacketSender().sendSound(SOUND.splash, 1, 0);
    later(player, 2, resume);
  }

  function penguinKicked(player, resume) {
    const sender = player.getPacketSender();
    animate(player, ANIM.kick);
    animate(crabOf(player), ANIM.dance);
    sender.sendSound(SOUND.kick, 1, 10);
    later(player, 1, () => {
      const penguin = Dream.npcFor(player, "dance-penguin");
      if (penguin) flyPenguin(player, penguin.getLocation());
      Dream.removeNpc(player, "dance-penguin");
      sender.sendSound(SOUND.penguinFalls, 1, 0);
    });
    later(player, 2, () => {
      sender.sendSound(SOUND.splash, 1, 220);
      resume();
    });
  }

  function spinOntoCrab(player, resume) {
    slide(player, HUMAN_TILE, CRAB_TILE, [12, 30], ANIM.spin);
    camera(player, [3066, 2637, 470, 1, 1]);
    later(player, 1, () => animate(crabOf(player), ANIM.hide));
    later(player, 2, () => {
      animate(crabOf(player), ANIM.hidden);
      resume();
    });
  }

  function stepOffCrab(player, resume) {
    slide(player, CRAB_TILE, HUMAN_TILE, [10, 30], ANIM.stepBack);
    later(player, 1, () => animate(player, ANIM.cry));
    later(player, 2, resume);
  }

  function crabEmerges(player, resume) {
    animate(crabOf(player), ANIM.reveal);
    later(player, 1, resume);
  }

  /** The stage directions (action step ids). A scene that takes time holds the conversation until it is over. */
  const SCENES = new Map([
    ["5lqMdm", penguinAppears],
    ["zDYBqz", penguinKicked],
    ["CY7hQu", spinOntoCrab],
    ["aZncue", stepOffCrab],
    ["q0nTg6", crabEmerges],
  ]);
  const crabDance = () => api.core.CacheDefinitions.getSeqId("human_emote_crabdance") ?? ANIM.headbang;
  const MOVES = new Map([
    ["7AAmDT", crabDance], // the emote's owner does it (Wiki; no recording owned it)
    ["bDegCj", () => ANIM.headbang],
    ["k-quc_", () => ANIM.headbang],
    ["nG5x_S", () => ANIM.headbang],
    ["HEx9gx", () => ANIM.cry],
  ]);

  /** True when `event` (npc-dialogue:action) is one of the lesson's stage directions. */
  function action(event) {
    const { player, stepId } = event;
    const scene = SCENES.get(stepId);
    const move = MOVES.get(stepId);
    if (!scene && !move) return false;
    event.handled = true;
    if (!active(player)) return true;
    if (move) animate(player, move());
    else event.wait = (resume) => scene(player, resume);
    return true;
  }

  /** The lesson is over: black, back beside the practice, then the crab asks for help with the ceremony. */
  function end(player) {
    if (!active(player)) return;
    const sender = player.getPacketSender();
    lessons.get(player).begun = false;
    Scenes.fade(player, true);
    later(player, 1, () => sender.sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_OFF));
    later(player, 2, () => {
      lessons.delete(player);
      sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
      cinematicState(player, false);
      restoreSideTabs(player);
      Dream.removeNpc(player, "dance-crab");
      Dream.removeNpc(player, "dance-penguin");
      player.moveTo(Dream.tile(player, ...RETURN_TILE));
      sender.sendCameraUnlock(false);
      sender.sendCameraReset();
      sender.sendCameraSkybox(-1);
      onReturn(player);
      Scenes.later(player, 2, () => Scenes.fade(player, false));
      Scenes.later(player, CEREMONY_ASK_DELAY - 2, () => {
        player.getMovementQueue().setBlockMovement(false);
        player.setUntargetable(false);
        onEnd(player);
      });
    });
  }

  /** Once a tick: a lesson whose chatbox something else closed carries on from its last line. */
  function tick(player) {
    const lesson = lessons.get(player);
    if (!lesson?.begun) return;
    if (player.getDialogueManager().isActive()) {
      lesson.silent = 0;
      return;
    }
    if (++lesson.silent < LOST_CHAT_TICKS) return;
    lesson.silent = 0;
    restart(player, VARIANT, lesson.line);
  }

  /** The dream closed under the lesson (a logout, a move elsewhere): the screen goes back to normal. */
  function abandon(player, logout) {
    if (!lessons.delete(player)) return;
    player.getMovementQueue().setBlockMovement(false);
    player.setUntargetable(false);
    if (logout) return;
    const sender = player.getPacketSender();
    sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
    cinematicState(player, false);
    restoreSideTabs(player);
    sender.sendCameraUnlock(false);
    sender.sendCameraReset();
    sender.sendCameraSkybox(-1);
    Scenes.closeFade(player);
  }

  return { abandon, action, active, end, line, start, tick };
};
