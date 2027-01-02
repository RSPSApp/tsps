/**
 * A Tail of Two Cats: Bob and Neite's holiday, the scene Bob tells of in his last talk, as rsprox.com
 * 91ccd60ef3f64047adcb3029131b470a (rev 243, normal world 557) plays it from tick 508 to 717. data/holiday.json has every
 * event by the ticks after the Continue that starts its part; the words are the dialogue dump's.
 *
 * Four parts, each in its own copy of the map behind a fade: the carpet ride by Sophanem (513), the King Black Dragon's
 * lair (548), the ride back (615) and the ship (680). On the carpet the lines are held chatheads with no Continue and no
 * copy in the chat history, said overhead by the two cats' one NPC; in the lair and on the ship each waits for its
 * Continue. The player is back outside Unferth's house at 712, and four ticks after the fade in (717) the controls, the
 * quest's next stage and "Phew!" come together.
 *
 * Ours, as no recording tries it: nothing the player clicks ends the scene. A death, a logout or being moved out of it
 * does, with the stage where it was, so Bob tells it again.
 */
const DATA = require("./data/holiday.json");
const { createQuestScenes, holdSceneClicks, playsOwnSong } = require("../QuestScenes");
const { gone } = require("../../world/ScopedTalks");
const { sceneLayers } = require("../../world/AtmosphereOverlay");
const { covered } = require("./Talk.TailOfTwoCats");

const PAGE = "A Tail of Two Cats", VARIANT = "back-to-bob";
/** The stage directions the scene starts from and ends at in the transcript. */
const FIRST_STEP = "qbg5Z1", LAST_STEP = "EmFpdJ";
const MINIMAP = 6719, HIDDEN = 2, MUSIC_HOLD_ATTRIBUTE = "music:hold";
const NPC = { LOVE_CATS: 2644, KING_BLACK_DRAGON: 2642, BOB: 2635, NEITE: 2638, RANGER: 2643, SHIP: 4229 };
const HEADS = { "Bob": NPC.BOB, "Neite": NPC.NEITE, "King Black Dragon": NPC.KING_BLACK_DRAGON };
const MUSIC = 484; // Bob's on Holiday
const BONES = 526, BONES_TICKS = 200;
const BUSY_VARBIT = 12393;
const SCENE_VARBITS = ["fov_clamp", "draw_distance_max_override"]; // 1 each (508)
const AREA_SOUND_VOLUME_VARP = 872; // option_areasounds
const CHAT_LEFT = 231, HEAD = 2, NAME = 4, CONTINUE = 5, TEXT = 6;
const SET_TEXT_ALIGN = 600, ONE_LINE_HEIGHT = 16; // if_settextalign; every held line is one row
/** Ticks between a held line's overhead parts (635-637, 653-655). */
const SAY_GAP = 2;
/** The ranger's shot (589, 592) and the dragon's breath (595), heights in the packet's quarters. */
const SHOT = { seq: 426, spotanim: 18, spotHeight: 96, sound: 2693, projectile: 9, start: 41, end: 95, angle: 15, progress: 11, from: 163 / 4, to: 163 / 4 };
const BREATH = { sound: 3557, projectile: 393, start: 51, end: 70, angle: 8, progress: 127, from: 172 / 4, to: 124 / 4 };
const DRAGON_HEAD = [2263, 4695, 0];
/** Hitsplats: a blocked hit, and the ranger's 40 with the bar at 1 of 30. */
const BLOCKED = { splat: 13, sound: 410 }, KILLED = { splat: 17, amount: 40, bar: { current: 1, max: 30 }, sounds: [513, 512] };

/** `words` counts per row (or overhead part), as text; they must cover the line. */
function split(text, counts) {
  const words = String(text).split(" ");
  if (counts.reduce((sum, count) => sum + count, 0) !== words.length) throw new Error(`${PAGE}: ${JSON.stringify(counts)} does not cover "${text}"`);
  let start = 0;
  return counts.map((count) => words.slice(start, start += count).join(" "));
}

/** `back(player)`: the scene is over and the player has the controls back: the stage and the talk's last line. */
function createHoliday(api, talks, { back }) {
  const { ActionDialogue, Animation, CacheDefinitions, DialogueChainBuilder, Direction, Graphic, Item, ItemOnGroundManager, Location, MultiChatboxPrompt, NpcDialogue,
    Projectile, StatementDialogue, Task, TaskManager } = api.core;
  /** Player -> the scene they are in: from Bob's last line before it to "Phew!". */
  const playing = new Map();
  const Scenes = createQuestScenes(api, { onEnd: ended, recoveryAttribute: "tail-of-two-cats:scene-exit", ownHold: true, managesView: true });
  const EXIT = new Location(...DATA.exit);

  function transcriptLines() {
    const { loadTranscripts } = require("../QuestRuntime");
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[VARIANT] ?? [];
    const at = (id) => steps.findIndex((step) => step.id === id);
    if (at(FIRST_STEP) < 0 || at(LAST_STEP) < 0) throw new Error(`${PAGE}: "${VARIANT}" has no holiday scene`);
    return steps.slice(at(FIRST_STEP), at(LAST_STEP)).filter((step) => step.type === "line");
  }

  function sceneVars(player, on) {
    const sender = player.getPacketSender();
    for (const name of SCENE_VARBITS) sender.sendVarbit(CacheDefinitions.getVarbitId(name), on ? 1 : 0);
    // The player's own volume is held for the scene.
    sender.sendConfig(CacheDefinitions.getVarpId("option_areasounds_override"), on ? sender.getVarp(AREA_SOUND_VOLUME_VARP) : 0);
    sender.sendConfig(CacheDefinitions.getVarpId("areasounds_override"), on ? 1 : 0);
  }

  /** Shows `send` as the chatbox's only entry, with nothing to continue. */
  function holdChat(player, state, send) {
    // An action's own box has no owner unless it is named.
    const show = () => player.getPacketSender().withChatboxOwner(state.owner, send);
    const chain = new DialogueChainBuilder().add(new ActionDialogue(0, { execute: show }, true));
    player.getDialogueManager().startDialogues(chain, state.owner);
    talks.rememberBox(player, state);
  }

  const blank = (player, state) => holdChat(player, state, () => StatementDialogue.send(player, " ", false));

  /** A held chathead line, which has no copy in the chat history, with the cats saying it overhead. */
  function say(player, state, step, expression, counts) {
    const parts = split(step.text, counts), uid = (child) => (CHAT_LEFT << 16) | child;
    holdChat(player, state, () => player.getPacketSender().sendChatboxInterface(CHAT_LEFT)
      .sendNpcHeadOnInterface(HEADS[step.speaker], uid(HEAD))
      .sendInterfaceAnimation(uid(HEAD), expression)
      .sendString(step.speaker, uid(NAME))
      .sendString(step.text, uid(TEXT))
      .sendClientScript(SET_TEXT_ALIGN, 1, 1, ONE_LINE_HEIGHT, uid(TEXT))
      .sendString("", uid(CONTINUE))
      .sendInterfaceFlagsRange(uid(CONTINUE), -1, -1, 0));
    parts.forEach((part, index) => {
      if (index === 0) state.cast.cats?.forceChat(part);
      else Scenes.later(state.scene, index * SAY_GAP, () => state.cast.cats?.forceChat(part));
    });
  }

  function rememberHolidayBox({ player }) {
    const state = playing.get(player);
    if (state) talks.rememberBox(player, state);
  }

  /** A line that waits for its Continue, which starts the scene's next part. */
  function line(player, state, text, speaker, expression) {
    function advance() {
      if (playing.get(player) !== state) return;
      if (away(player, state)) return lost(player, state);
      state.waiting = false;
      run(player, state, state.segment + 1);
    }
    state.waiting = true;
    const entry = new NpcDialogue(0, HEADS[speaker], text, speaker, expression);
    // Play can redraw this line and another feature can replace it before gameframe:ready.
    const redisplay = entry.redisplay.bind(entry);
    entry.redisplay = (viewer) => {
      redisplay(viewer);
      talks.rememberBox(viewer, state);
    };
    const chain = new DialogueChainBuilder().add(entry);
    chain.add(new ActionDialogue(1, { execute: advance }, true));
    player.getDialogueManager().startDialogues(chain, state.owner);
    talks.rememberBox(player, state);
  }

  function part(player, state, name) {
    const { instance, bounds, at } = DATA.parts[name];
    state.cast = {};
    if (state.scene) {
      Scenes.swap(state.scene, instance, at, [bounds]);
    } else {
      state.scene = Scenes.open(player, "bob-and-neites-holiday", [bounds],
        { beforeEnd: returnFromCopy, musicTrack: MUSIC, barsFollowers: true, allowSummonPet: false, canAttack: () => false }, { instance, at, exit: DATA.exit });
    }
    state.serial = player.getTeleportSerial();
    state.areaSong = -1; // the copy's own track from here on: leaving it brings the area's back
  }

  function add(state, key, name, x, y, direction, faces) {
    const z = state.scene.owner.getLocation().getZ();
    state.cast[key] = Scenes.actor(state.scene, NPC[name], [x, y, z], faces, { direction: Direction[direction].getId() });
  }

  function shoot(player, state, from, to, { projectile, start, end, angle, progress, from: startHeight, to: endHeight }, target = null) {
    new Projectile(Scenes.tileFor(player, from), Scenes.tileFor(player, to), target, projectile, start, end, startHeight, endHeight, player.getPrivateArea())
      .withAngle(angle).withProgress(progress).sendProjectile();
  }

  function apply(player, state, [, kind, ...args]) {
    const sender = player.getPacketSender();
    const who = args[0] === "player" ? player : state.cast[args[0]];
    switch (kind) {
      case "begin":
        Scenes.controls(player, true, true);
        sender.sendVarbit(MINIMAP, HIDDEN);
        state.map = sender.getMinimapStateWrites();
        state.block = player.getMovementQueue().getBlockMovementGeneration?.();
        return sceneVars(player, true);
      case "hold": return blank(player, state);
      case "music":
        api.emitCustomEvent("music:unlock-track", { player, trackId: MUSIC });
        if (!playsOwnSong(api, player) && !player.getAttribute(MUSIC_HOLD_ATTRIBUTE)) {
          state.areaSong = player.getSession().getCurrentMusicTrack();
          sender.sendSong(MUSIC);
        }
        return;
      case "fadeOut": return state.layers.darken(() => Scenes.fade(player, true));
      case "fadeIn": return state.layers.lift(() => Scenes.fade(player, false));
      case "part": return part(player, state, args[0]);
      case "add": return add(state, ...args);
      case "remove": return Scenes.removeActor(state.scene, who);
      case "camera":
        Scenes.camera(player, args[0], args[1], { rate: args[2][0], rate2: args[2][1] });
        state.cameraWritten = true;
        state.camera = sender.watchCamera();
        return;
      case "pan": {
        const [[x, y, height], [rate, rate2]] = args, to = Scenes.tileFor(player, [x, y, 0]);
        sender.sendCameraMoveTo(to.getX(), to.getY(), height, { rate, rate2 });
        state.cameraWritten = true;
        state.camera = sender.watchCamera();
        return;
      }
      case "move": return who?.teleportInView(Scenes.tileFor(player, [args[1], args[2], player.getLocation().getZ()]));
      case "face": return who && Scenes.face(who, [args[1], args[2]]);
      case "anim": return who?.performAnimation(new Animation(args[1]));
      case "say": return say(player, state, state.lines.shift(), args[0], args[1]);
      case "line": {
        const step = state.lines.shift();
        return line(player, state, args[1] ? split(step.text, args[1]).join("<br>") : step.text, step.speaker, args[0]);
      }
      case "shout": return who?.forceChat(state.lines.shift().text);
      case "shoot": {
        who?.performAnimation(new Animation(SHOT.seq));
        who?.performGraphic(Graphic.atHeight(SHOT.spotanim, SHOT.spotHeight));
        sender.sendSound(SHOT.sound, 1, 0);
        return who && shoot(player, state, who.getLocation(), DRAGON_HEAD, SHOT);
      }
      case "breathe":
        sender.sendSound(BREATH.sound, 1, 0);
        return state.cast.ranger && shoot(player, state, DRAGON_HEAD, state.cast.ranger.getLocation(), BREATH, state.cast.ranger);
      case "block":
        who?.showHitsplat(0, { mine: BLOCKED.splat, others: BLOCKED.splat });
        return sender.sendSound(BLOCKED.sound, 1, 0);
      case "kill":
        who?.showHitsplat(KILLED.amount, { mine: KILLED.splat, others: KILLED.splat }, KILLED.bar);
        return KILLED.sounds.forEach((sound) => sender.sendSound(sound, 1, 0));
      case "bones":
        return Scenes.prop(ItemOnGroundManager.registerLocation(player, new Item(BONES, 1), Scenes.tileFor(player, [args[0], args[1], 0]),
          state.scene.area, { despawnDelay: BONES_TICKS }));
      case "leave": return leave(player, state);
      case "finish": return finish(player, state);
      default: throw new Error(`${PAGE}: unknown scene event ${kind}`);
    }
  }

  /** Runs part `index` on the scene's clock (the player's own before the first copy and after the last). */
  function run(player, state, index) {
    state.segment = index;
    const byTick = Map.groupBy(DATA.segments[index], ([tick]) => tick);
    for (const [tick, events] of byTick) {
      const act = () => {
        if (playing.get(player) !== state) return;
        if (away(player, state)) return lost(player, state);
        for (const event of events) if (playing.get(player) === state) apply(player, state, event);
      };
      if (tick === 0) act();
      else Scenes.later(player, tick, act);
    }
  }

  function unavailable(player) {
    return gone(player) || player.isLeavingWorld?.() === true || covered(player);
  }

  function away(player, state) {
    talks.rememberBox(player, state);
    const sender = player.getPacketSender();
    return unavailable(player) || player.getTeleportSerial() !== state.serial
      || player.getForceMovementGeneration?.() !== state.force
      || player.getMovementQueue().getBlockMovementGeneration?.() !== state.block
      || sender.getMinimapStateWrites() !== state.map || !state.camera()
      || sender.getBusyWrites() !== state.busy || sender.getInterruptibleInterfaceOpens() > state.opens
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== state.owner);
  }

  function watch(player, state) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, state, false); }
      execute() {
        if (playing.get(player) !== state) return this.stop();
        if (away(player, state) || (state.waiting && player.getDialogueManager().getOwner() !== state.owner)) lost(player, state);
      }
    })());
  }

  function release(player, state) {
    talks.rememberBox(player, state);
    playing.delete(player);
    TaskManager.cancelTasks(state);
    Scenes.cancel(player);
    const sender = player.getPacketSender(), dialogue = player.getDialogueManager();
    sender.closeChatboxFor(state.owner, state.mount);
    if (dialogue.getOwner() === state.owner) dialogue.reset();
    state.layers.close();
    if (!state.scene) Scenes.controls(player, false);
    sceneVars(player, false);
    // Before the first copy the player has changed no area, so nothing else would end the scene's song.
    if (state.areaSong >= 0 && !playsOwnSong(api, player) && !player.getAttribute(MUSIC_HOLD_ATTRIBUTE)
      && player.getSession().getSentSong() === MUSIC) sender.sendSong(state.areaSong);
    if (state.cameraWritten && state.camera()) sender.restoreCameraState(state.previous);
    if (state.map === sender.getMinimapStateWrites()) sender.sendVarbit(MINIMAP, 0);
    if (state.busy === sender.getBusyWrites() && !sender.isBusyModal() && !player.isTeleportingReturn()) sender.sendVarbit(BUSY_VARBIT, 0);
  }

  /** moveTo aborts an open question. When another feature has just asked one, place the player
   * directly at the exit before the copy is destroyed, keeping that question and its mount intact. */
  function returnFromCopy(player, scene) {
    const copy = scene.area ?? scene.leftArea;
    if (!copy?.contains(player.getLocation()) || playing.get(player)?.over) return;
    const start = player.getForceMovement()?.getStart();
    if (start && copy.contains(start)) player.setForceMovement(null);
    if (!player.getCreationMenu() && !player.getDialogueManager().isAwaitingAnswer() && !MultiChatboxPrompt.getPending(player)) {
      scene.returnHome = true;
      return;
    }
    player.setLocation(EXIT.clone());
    player.setNeedsPlacement(true);
    player.setResetMovementQueue(true);
    player.getMovementQueue().handleRegionChange();
  }

  /** Out of the last copy, still behind the fade: outside Unferth's house, held until the controls come back. */
  function leave(player, state) {
    state.over = true;
    Scenes.end(player, false, { release: false });
    state.scene = null;
    player.moveTo(EXIT.clone());
    state.serial = player.getTeleportSerial();
  }

  function finish(player, state) {
    release(player, state);
    back(player);
  }

  /** Continue sent as a button's click answers the line as a Continue does; left to the core, it would close the line and end the scene. */
  function continueClicked(event) {
    const { player, groupId, childId, opId, clickedMount } = event, state = playing.get(player);
    if (!state || opId === undefined || groupId !== CHAT_LEFT || childId !== CONTINUE) return;
    talks.rememberBox(player, state);
    if (player.getPacketSender().getChatboxOwner() !== state.owner) return;
    event.handled = true;
    if (!state.waiting || opId !== 1 || (clickedMount !== undefined && clickedMount !== state.mount)) return;
    player.getDialogueManager().handleResume((CHAT_LEFT << 16) | CONTINUE, -1);
  }

  /** The scene has lost its player: nothing more of it runs. In a copy, leaving that does the rest (ended). */
  function lost(player, state) {
    if (state.scene) return Scenes.end(player, false);
    release(player, state);
  }

  /** The copy has gone some other way than `leave`. The player its end puts on the desert or in the lair goes to the exit. */
  function ended(player, scene, logout) {
    const state = playing.get(player);
    if (!state || state.over) return;
    release(player, state);
    if (!logout && scene.returnHome) player.moveTo(EXIT.clone());
  }

  /** From Bob's "We 'borrowed' a magic carpet...". */
  function play(player) {
    const sender = player.getPacketSender(), previous = sender.getCameraState();
    if (playing.has(player) || unavailable(player) || previous.mode === "controlled"
      || player.getMovementQueue().isMovementBlocked() || sender.getVarbit(MINIMAP) || sender.getVarbit(BUSY_VARBIT)) return false;
    talks.release(player);
    const state = {
      owner: Object.freeze({}), lines: transcriptLines(), cast: {}, scene: null, segment: 0, over: false, areaSong: -1,
      serial: player.getTeleportSerial(), force: player.getForceMovementGeneration?.(),
      layers: sceneLayers(player), previous, camera: sender.watchCamera(), opens: sender.getInterruptibleInterfaceOpens(),
      block: player.getMovementQueue().getBlockMovementGeneration?.(), map: sender.getMinimapStateWrites(),
    };
    talks.own(state.owner);
    playing.set(player, state);
    sender.sendVarbit(BUSY_VARBIT, 1);
    state.busy = sender.getBusyWrites();
    watch(player, state);
    run(player, state, 0);
    return true;
  }

  function isPlaying(player) { return playing.has(player); }

  function interrupt(player) {
    const state = playing.get(player);
    if (state) lost(player, state);
  }

  function loggedOut({ player }) { interrupt(player); }

  function shutdown() {
    for (const player of playing.keys()) interrupt(player);
  }

  function register() {
    holdSceneClicks(api, isPlaying, interrupt);
    api.onInterfaceActionClick(continueClicked);
    api.onCustomEvent("gameframe:ready", rememberHolidayBox);
    api.onPlayerLogout(loggedOut);
    api.onServerShutdown(shutdown);
  }

  return { play, register };
}

module.exports = { createHoliday, FIRST_STEP, LAST_STEP };
