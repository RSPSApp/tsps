/**
 * Enakhra's Lament: the fall into the temple, as live plays it (rsprox.com 545344dee44043a1aa9cb3153306871d, ticks
 * 3424-3447, and 7471478c65284343bc2a59e9b52ddf2f, ticks 4206-4229).
 *
 * Lazim fits the approved head, the ground opens in three steps, he pushes the player in, the screen goes dark under
 * three cries, and the player gets up beside him in the temple. Events are [ticks after the head is fitted, kind, ...].
 * Only the last line carries "Click here to continue"; the player is held until it is continued.
 *
 * The head is gone from the first tick, so nothing leaves the quest without it: a logout, a death or a move ends the
 * scene with the player in the temple's stage, and a login puts them where the fall would have. The player is let go on
 * the tick they are moved, and when the last line closes by any other way than its continue.
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const { died } = require("../../world/Landing.js");

const PAGE = "Enakhra's Lament";
const VARIANT = "starting-out-using-the-head-on-the-statue-after-confirming-it-with-lazim";
const PUSH_ANIMATION = 810; // human_push
const FALL_ANIMATION = 3094; // enakh_fall_hole
const GET_UP_ANIMATION = 3103; // enakh_player_get_up
const ATTACH_SOUND = 1550; // enak_attach
const COLLAPSE_SOUND = 1387; // roof_collapse2
const BESIDE_THE_WRECK = 1; // enakh_where_is_lazim
const EVENTS = [
  [0, "ground", 1], [0, "lazim"], [0, "sound", ATTACH_SOUND],
  [2, "ground", 2],
  [4, "ground", 3], [4, "say", 0, 575],
  [5, "faceStatue"],
  [7, "closeChat"], [7, "lazim"],
  [8, "anim", FALL_ANIMATION], [8, "sound", COLLAPSE_SOUND],
  [11, "dark"], [11, "lazimGone"], [11, "sound", 518], [11, "say", 1, 571],
  [13, "sound", 520], [13, "say", 2, 571],
  [15, "sound", 522], [15, "say", 3, 571],
  [17, "closeChat"],
  [18, "land"],
  [19, "anim", GET_UP_ANIMATION], [19, "wake", 4, 600],
];
const EVENTS_BY_TICK = Map.groupBy(EVENTS, ([at]) => at);

/**
 * `ground(player, step)` shows a step of the hole; `landed(player)` moves the quest into the temple; `arrival` is the
 * tile the player wakes up on and `statue` the one they watch, each [x, y, z].
 */
function createFallScene(api, { ground, landed, arrival, statue }) {
  const { ActionDialogue, Animation, DialogueChainBuilder, Location, PlayerDialogue } = api.core;
  const { loadTranscripts } = require("../QuestRuntime");
  const Scenes = createQuestScenes(api);
  const busyVarbit = () => api.core.CacheDefinitions.getVarbitId("busy");
  const whereIsLazim = () => api.core.CacheDefinitions.getVarbitId("enakh_where_is_lazim");
  const playing = new Map();

  const lines = () => (loadTranscripts(api)?.[PAGE]?.variants?.[VARIANT] ?? [])
    .filter((step) => typeof step.player === "string").map((step) => step.player);

  function closeChat(player) {
    const sender = player.getPacketSender();
    const open = sender.getChatboxGroupId?.() ?? -1;
    if (open >= 0) sender.closeInterface(open);
    player.getDialogueManager().reset();
  }

  function hold(player, on) {
    // A death lets go of the player itself, at the respawn.
    player.getMovementQueue().reset().setBlockMovement(on || died(player));
    player.getPacketSender().sendVarbit(busyVarbit(), on ? 1 : 0);
  }

  function apply(player, state, [, kind, ...args]) {
    const { lazim } = state;
    switch (kind) {
      case "ground": return ground(player, args[0]);
      case "lazim":
        if (!lazim?.isRegistered?.()) return;
        lazim.setPositionToFace(player.getLocation());
        return lazim.performAnimation(new Animation(PUSH_ANIMATION));
      case "sound": return player.getPacketSender().sendSound(args[0], 1, 0);
      case "anim": return player.performAnimation(new Animation(args[0]));
      case "faceStatue": return player.setPositionToFace(new Location(...statue));
      case "closeChat": return closeChat(player);
      case "lazimGone": return player.getPacketSender().sendVarbit(whereIsLazim(), BESIDE_THE_WRECK);
      case "dark": return Scenes.fade(player, true);
      case "say": {
        const line = new PlayerDialogue(0, state.lines[args[0]], args[1]);
        return player.getDialogueManager().startDialogues(new DialogueChainBuilder()
          .add(new ActionDialogue(0, { execute: () => line.sendHeld(player) }, true)));
      }
      case "land":
        state.fallen = true;
        landed(player);
        player.moveTo(new Location(...arrival));
        return Scenes.fade(player, false);
      case "wake":
        state.last = new PlayerDialogue(0, state.lines[args[0]], args[1]);
        state.done = new ActionDialogue(1, { execute: () => end(player) });
        return player.getDialogueManager().startDialogues(new DialogueChainBuilder()
          .add(state.last)
          .add(state.done));
      default: throw new Error(`${PAGE}: unknown fall event ${kind}`);
    }
  }

  /** The player is let go; one who was moved or killed on the way stays where they are, in the temple's stage. */
  function end(player) {
    const state = playing.get(player);
    if (!state) return;
    playing.delete(player);
    Scenes.cancel(player);
    // A chat that took the last line's place is not the scene's to close.
    const open = player.getDialogueManager().getCurrent();
    if (!state.last || !open || open === state.last || open === state.done) closeChat(player);
    if (!state.fallen) {
      landed(player);
      Scenes.closeFade(player);
    }
    hold(player, false);
  }

  const leftBehind = (player, state) => died(player)
    || !player.getLocation().equals(state.fallen ? new Location(...arrival) : state.from)
    || (state.last !== null && player.getDialogueManager().getCurrent() !== state.last);

  /** One tick of the fall, and the next: after the last event it waits for the last line. */
  function step(player, state, tick) {
    if (playing.get(player) !== state) return;
    if (leftBehind(player, state)) return end(player);
    for (const event of EVENTS_BY_TICK.get(tick) ?? []) apply(player, state, event);
    Scenes.later(player, 1, () => step(player, state, tick + 1));
  }

  /** The approved head is fitted. False when the fall is on already. */
  function play(player, lazim) {
    if (playing.has(player) || died(player)) return false;
    const state = { lazim, lines: lines(), from: player.getLocation().clone(), fallen: false, last: null };
    playing.set(player, state);
    closeChat(player);
    hold(player, true);
    step(player, state, 0);
    return true;
  }

  /** A logout on the way down: the stage is saved, and `wakeUp` moves them at their next login. */
  function loggedOut(player) {
    if (!playing.delete(player)) return;
    Scenes.cancel(player);
  }

  /** A save made between the head and the temple (this scene's, or an older one's closed chat). */
  function wakeUp(player) {
    landed(player);
    player.moveTo(new Location(...arrival));
  }

  holdSceneClicks(api, (player) => playing.has(player), end);
  api.onCustomEvent("player:death-held", ({ player }) => end(player));

  return { play, loggedOut, wakeUp, isPlaying: (player) => playing.has(player), EVENTS };
}

module.exports = { createFallScene };
