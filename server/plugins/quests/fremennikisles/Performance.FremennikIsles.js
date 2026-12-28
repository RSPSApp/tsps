/**
 * The Fremennik Isles: the jester's performances for Mawnis Burowgar, with the "Jester Controls" panel (interface 506).
 *
 * The words are the Wiki's transcript ("Performing for the Burgher", "Performing for the Burgher (again)"). The ticks, tiles,
 * cast, animations, sounds and music are rsprox capture 243/970784's (not public), ticks 3319-3466 and 5759-5897, as decoded in
 * the review of PR 9562: both missions' shows, both a success. A wrong or missing answer, a repeat, the guards' two extra lines
 * and the edges of the copy follow live footage, measured frame by frame: https://www.youtube.com/watch?v=cssyv-1asao
 * (16:11-17:48, 18:00-19:13, 41:01-42:20), https://www.youtube.com/watch?v=lN7lmxbMYfQ (5:41-6:52, 17:29-18:43),
 * https://www.youtube.com/watch?v=a3Z-8aZK5Mc (10:47) and https://www.youtube.com/watch?v=EVId5M29w84. In ticks:
 *
 * - From the last line in the hall: +0 the screen fades out; +4 the minimap and side tabs go; +6 it fades in; +9 Mawnis speaks.
 * - From the end of his talk: +0 the panel opens; +2 "Let me entertain you!" and his first order, over their heads.
 * - Seven orders, 16 ticks apart, drawn from six tricks with repeats. Fridleif and Thakkrad's lines start 5 ticks after the
 *   first order, 9 ticks apart. None of the 58 orders in the videos is a bow, though the panel has the button.
 * - The trick he asked for: the player performs it, and he claps 4 ticks later.
 * - Another trick, or none for 10 ticks: "Useless fool!..." and the panel closes; +2 the trick stops and the screen fades out;
 *   +6 the player is back in the hall, minimap and tabs with them. No more is said, and it all starts over from the first talk.
 * - The seventh right answer: the trick is only heard, the panel closes and the screen fades out at once; +5 back in the hall,
 *   minimap and tabs too; +8 it fades in and Mawnis thanks them. Jester Minute plays until his thanks close.
 *
 * Every way out seen leaves the player on the same tile, wherever they had talked to him. The guards' chatter is random: 22
 * lines in 686 guard-ticks, on even ticks.
 *
 * Known differences from the recording: live opens the panel as a modal, here it is an overlay, so that a stray click on the hall
 * doesn't close it; live moves the quest on as the player is put back in the hall, here the seventh answer does, so that a
 * logout in the dark doesn't lose the show.
 *
 * Ours, for want of a source: a trick asked for before the next order is ignored; a wrong trick is heard as well as seen; "Bow"
 * counts as a wrong trick, with no animation; Escape and clicks on the hall leave the panel up; the second mission asks for
 * empty hands in the first one's words; a pet waits outside (live asks to put it away first, in words no source has).
 */
const { createQuestScenes } = require("../QuestScenes");
const { loadTranscripts, startTranscript } = require("../QuestRuntime");

const PAGE = "The Fremennik Isles";
const FIRST = "your-mission-should-you-choose-to-accept-it-performing-for-the-burgher";
const AGAIN = "jestering-again-performing-for-the-burgher-again";
/** `fades`: the steps "The screen fades to black...", which the scene takes over from. */
const MISSIONS = {
  first: { talk: `${FIRST}-talking-to-mawnis`, plans: `${FIRST}-friedleif-and-thakkrad-s-plans`, fades: ["5MkuyC"] },
  again: { talk: `${AGAIN}-talking-to-mawnis-burowgar`, plans: `${AGAIN}-friedleif-and-thakkrad-s-plans`, fades: ["P35akf", "cqRPT4"],
    more: [{ speaker: "Fridleif Shieldson", text: "And may the Troll King be short-lived!" }] }, // in the recording, not on the Wiki
};
const ORDERS = `${FIRST}-mawnis-instructions`;
const CHATTER = `${FIRST}-honour-guard-overhead-during-the-performance`;
const FAILED = `${FIRST}-failing-or-doing-nothing`;
const THANKS = `${FIRST}-after-a-successful-performance`;
const HANDS_FULL = "Jn9dc7", HANDS_FULL_BOX = "A1qCw9";
/** Said in the videos, not on the Wiki. */
const MORE_CHATTER = ["Don't you owe me a pint of beer?", "Sigh."];
const OPENING_CRY = "Let me entertain you!";

const PANEL = 506;
const SIDE_MODAL = (161 << 16) | 74;
const CLAP = { animation: 865, sounds: [[3387, 1, 10]] }; // fi_clap
/**
 * In the order of the transcript's orders. The jester's stick and the pie are the animations' own; `graphic` is what flies.
 * `sounds`: [id, loops, delay], for the player alone.
 */
const TRICKS = [
  { button: 5, animation: 5762, sounds: [[3400, 1, 0]] }, // Talk to puppet: fi_jester_talk_stick
  { button: 9, animation: 866, sounds: [[3390, 1, 20], [3390, 1, 100]] }, // Dance: fi_jester_dance_5
  { button: 12, animation: 5759, graphic: 1020, sounds: [[3394, 15, 0]] }, // Juggle: fi_jester_juggle_loop
  { button: 15, animation: 5761, sounds: [[3399, 4, 0]] }, // Skip: fi_jester_skip_loop
  { button: 18, animation: 5763, graphic: 1021, sounds: [[3401, 1, 1]] }, // Pie: fi_jester_throwpie
  { button: 21, animation: 5760, sounds: [[3396, 1, 10], [3396, 1, 550]] }, // Jig: fi_jester_jig
];
const BOW = 24;

/** The chunks round the hall, which has no other floor's roof in the way. */
const INSTANCE = { sourceChunk: [291, 474], size: 2 };
const BOUNDS = [[2328, 2343, 3792, 3807, 0]];
const EXIT = [2338, 3799, 0];
const JESTER = [2335, 3799, 0];
/** All five watch the jester. */
const CAST = {
  mawnis: { id: 2980, at: [2337, 3799] },
  thakkrad: { id: 2984, at: [2334, 3798] },
  fridleif: { id: 2983, at: [2334, 3800] },
  guardSouth: { id: 2982, at: [2338, 3798] },
  guardNorth: { id: 2981, at: [2338, 3800] },
};
/** The heads in the scene's chatbox: Mawnis's with the winged helmet (the cast's has a plain one), Neitiznot's "Guard" with the fair beard. */
const HEADS = { mawnis: 1878, guard: 1948 };
/** Heights are over the tile's ground. */
const CAMERA = { at: [2341, 3799, 650], look: [2335, 3799, 50] };
const JESTER_MINUTE = 221;

const ORDER_COUNT = 7;
const TICKS = {
  copy: 4, fadeIn: 6, talk: 9,
  firstOrder: 2, betweenOrders: 16, answer: 10, clap: 4,
  firstPlan: 5, betweenPlans: 9,
  chatter: 2,
  failed: { fadeOut: 2, back: 6 },
  thanked: { back: 5, fadeIn: 8 },
};
/** One in this many, for each guard every other tick. */
const CHATTER_ODDS = 16;

module.exports = function createPerformance(api, { onSuccess }) {
  const { Animation, Graphic, Location, PlayerSession } = api.core;
  const scenes = createQuestScenes(api, { onEnd, recoveryAttribute: "fremennik-isles:hall" });
  /** Players between the talk in the hall and the copy. */
  const entering = new WeakSet();
  /** Players hearing his thanks -> the owner of that chat. The show's music plays on until it closes. */
  const thanked = new WeakMap();
  const uid = (child) => (PANEL << 16) | child;
  api.onCustomEvent("npc-dialogue:action", onAction);
  api.onCustomEvent("npc-dialogue:line", (event) => {
    if (event.step?.speaker === "Guard" && scenes.get(event.player)) event.speakerId = HEADS.guard;
  });
  // The inventory stays open for the first ticks of the fade: nothing is picked up or put on after Mawnis has looked.
  api.onCustomEvent("player:world-input", (event) => { if (entering.has(event.player)) event.handled = true; });
  api.onCustomEvent("interface:closed", ({ player }) => musicGoesOn(player));
  api.onInterfaceActionButton([...TRICKS.map(({ button }) => button), BOW].map(uid), press);

  const steps = (variant) => loadTranscripts(api)[PAGE].variants[variant];
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const held = (player, on) => player.getMovementQueue().reset().setBlockMovement(on);
  const holdMusic = (player, on) => player.setAttribute(PlayerSession.MUSIC_HOLD_ATTRIBUTE, on);

  /** Mawnis, talked to by a jester with a mission: his talk in the hall, which leads to the performance unless their hands are full. */
  function talk(player, mission, npcId, npc, handsFree) {
    const { talk: variant } = MISSIONS[mission];
    if (handsFree || mission === "first") return play(player, npcId, variant, undefined, npc);
    return play(player, npcId, MISSIONS.first.talk, (all) => all.filter(({ id }) => id === HANDS_FULL), npc);
  }

  function play(player, npcId, variant, select, npc, options) {
    startTranscript(api, player, npcId, PAGE, variant, select, npc, options);
    return variant;
  }

  function onAction(event) {
    if (event.stepId === HANDS_FULL_BOX) event.box = { statement: true };
    const mission = Object.keys(MISSIONS).find((key) => MISSIONS[key].fades.includes(event.stepId));
    if (!mission) return;
    event.handled = true;
    event.end = true;
    begin(event.player, { mission, cue: event.stepId, npcId: event.npcId });
  }

  function begin(player, show) {
    if (entering.has(player) || scenes.get(player)) return;
    const from = player.getLocation();
    entering.add(player);
    held(player, true);
    scenes.fade(player, true);
    scenes.later(player, TICKS.copy, () => {
      entering.delete(player);
      if (player.getHitpoints() > 0 && player.getLocation().equals(from)) return open(player, show);
      // Killed, or already teleporting, in the ticks between.
      held(player, false);
      scenes.closeFade(player);
    });
  }

  function open(player, show) {
    const scene = scenes.open(player, "Neitiznot hall", BOUNDS, {
      barsFollowers: true,
      musicTrack: JESTER_MINUTE,
      process(mobile) { if (mobile === player) listen(scenes.get(player)); },
    }, { instance: INSTANCE, at: JESTER, exit: EXIT });
    Object.assign(scene, show);
    // Without cutscene_status, which hides the side panel and the chatbox in a resizable window: there, live keeps both up
    // (cssyv-1asao, 17:02).
    scenes.controls(player, true);
    scenes.hideTabs(player);
    for (const [name, { id, at }] of Object.entries(CAST)) scene[name] = scenes.actor(scene, id, [...at, 0], JESTER);
    scenes.face(player, CAST.mawnis.at);
    scenes.camera(player, CAMERA.at, CAMERA.look);
    scenes.later(scene, TICKS.fadeIn - TICKS.copy, () => scenes.fade(player, false));
    scenes.later(scene, TICKS.talk - TICKS.copy, () => {
      play(player, HEADS.mawnis, MISSIONS[scene.mission].talk, (all) => after(all, scene.cue), scene.mawnis);
      scene.next = () => perform(scene);
    });
  }

  /** The rest of the branch that step `id` is in, without the line said over the player's head. */
  function after(list, id) {
    const at = list.findIndex((step) => step.id === id);
    if (at >= 0) return list.slice(at + 1).filter((step) => step.presentation !== "overhead");
    return list.reduce((found, step) => found ?? (Array.isArray(step.steps) ? after(step.steps, id) : null), null);
  }

  /** `next` runs on the tick the talk's chatbox closes, whatever closes it. */
  function listen(scene) {
    if (!scene?.next || scenes.chatOpen(scene.owner)) return;
    const { next } = scene;
    scene.next = null;
    next();
  }

  // ---------------------------------------------------------------------------------------------------------------------------
  // The show
  // ---------------------------------------------------------------------------------------------------------------------------

  /** Runs `callback` in `ticks`, unless the show is over by then. */
  function during(scene, ticks, callback) {
    scenes.later(scene, ticks, () => { if (!scene.over) callback(); });
  }

  function perform(scene) {
    const player = scene.owner;
    player.getPacketSender().sendSubInterface(SIDE_MODAL, PANEL, 1); // An overlay: a click on the hall would close a modal.
    during(scene, TICKS.firstOrder, () => {
      player.forceChat(OPENING_CRY);
      order(scene, 1);
      const { plans, more = [] } = MISSIONS[scene.mission];
      [...steps(plans), ...more].forEach((step, index) => during(scene, TICKS.firstPlan + index * TICKS.betweenPlans, () => {
        shout(scene, step.speaker.startsWith("Fridleif") ? scene.fridleif : scene.thakkrad, step.text);
      }));
      chatter(scene);
    });
  }

  function order(scene, number) {
    const trick = Math.floor(Math.random() * TRICKS.length);
    const asked = scene.asked = { trick: TRICKS[trick], last: number === ORDER_COUNT };
    shout(scene, scene.mawnis, steps(ORDERS)[trick].text);
    during(scene, TICKS.answer, () => { if (scene.asked === asked) fail(scene); });
    if (!asked.last) during(scene, TICKS.betweenOrders, () => order(scene, number + 1));
  }

  function chatter(scene) {
    for (const guard of [scene.guardSouth, scene.guardNorth]) {
      if (Math.random() * CHATTER_ODDS < 1) shout(scene, guard, pick([...steps(CHATTER).map(({ text }) => text), ...MORE_CHATTER]));
    }
    during(scene, TICKS.chatter, () => chatter(scene));
  }

  /** A button of the panel. */
  function press(event) {
    const { player, buttonId } = event;
    const scene = scenes.get(player);
    if (!scene?.asked) return;
    const { trick: wanted, last } = scene.asked;
    const trick = TRICKS.find(({ button }) => uid(button) === buttonId);
    scene.asked = null;
    if (trick) performTrick(player, trick, trick !== wanted || !last);
    if (trick !== wanted) return fail(scene);
    if (last) return succeed(scene);
    during(scene, TICKS.clap, () => {
      scene.mawnis?.performAnimation(new Animation(CLAP.animation));
      sounds(player, CLAP);
    });
  }

  /** The seventh is heard but not `seen`: the player stands still as the screen goes dark. */
  function performTrick(player, trick, seen) {
    player.performAnimation(seen ? new Animation(trick.animation) : Animation.DEFAULT_RESET_ANIMATION);
    if (trick.graphic || !seen) player.performGraphic(new Graphic(seen ? trick.graphic : -1));
    sounds(player, trick);
  }

  function sounds(player, { sounds: list }) {
    for (const [id, loops, delay] of list) player.getPacketSender().sendSoundEffect(id, loops, delay);
  }

  function fail(scene) {
    const player = scene.owner;
    finish(scene);
    shout(scene, scene.mawnis, steps(FAILED)[0].text);
    scenes.later(scene, TICKS.failed.fadeOut, () => {
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION); // The wrong trick, cut short.
      scenes.fade(player, true);
    });
    scenes.later(scene, TICKS.failed.back, () => { if (leave(scene)) scenes.fade(player, false); });
  }

  function succeed(scene) {
    const player = scene.owner;
    finish(scene);
    onSuccess(player, scene.mission);
    scenes.fade(player, true);
    scenes.later(scene, TICKS.thanked.back, () => {
      if (!leave(scene)) return;
      held(player, true); // Until they can see again.
      holdMusic(player, true);
      scenes.later(player, TICKS.thanked.fadeIn - TICKS.thanked.back, () => {
        held(player, false);
        scenes.fade(player, false);
        if (player.getHitpoints() > 0 && atExit(player)) play(player, scene.npcId, THANKS, undefined, undefined, { scoped: true });
        thanked.set(player, player.getDialogueManager().getOwner());
        watch(player);
      });
    });
  }

  const atExit = (player) => player.getLocation().equals(new Location(...EXIT));

  /** The area's own music once his thanks are over: on the tick the chatbox closes, or the next if they were cut short. */
  function musicGoesOn(player) {
    if (!thanked.has(player)) return;
    const owner = player.getDialogueManager().getOwner();
    if (owner && owner === thanked.get(player) && atExit(player)) return;
    thanked.delete(player);
    holdMusic(player, false);
  }

  function watch(player) {
    musicGoesOn(player);
    if (thanked.has(player)) scenes.later(player, 1, () => watch(player));
  }

  /** No more orders, lines or answers. */
  function finish(scene) {
    scene.over = true;
    scene.asked = null;
    scene.owner.getPacketSender().closeSubInterface(SIDE_MODAL);
  }

  /** Back in the hall, unless something else moved the player out this tick: the area only sees it after the scene's own tasks. */
  function leave(scene) {
    const player = scene.owner;
    if (scene.area?.contains(player.getLocation()) !== true) return false;
    scene.shownOut = true;
    scenes.end(player, false);
    player.moveTo(new Location(...EXIT));
    return true;
  }

  function onEnd(player, scene, logout) {
    if (logout) return;
    if (!scene.over) finish(scene);
    scenes.restoreTabs(player);
    if (!scene.shownOut) scenes.closeFade(player); // Cut short (an admin teleport): the black would otherwise stay up.
  }

  function shout(scene, actor, text) {
    const { formatPlayerText } = require("../../npcs/NpcDialogues.plugin.js");
    actor?.forceChat(formatPlayerText(text, scene.owner));
  }

  return { talk, scenes };
};
