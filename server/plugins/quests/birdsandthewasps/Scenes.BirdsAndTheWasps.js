/**
 * The Birds and the Wasps: Bea's three cutscenes, as the user's capture TheBirdsAndTheWasps (local 1002658, rev 243)
 * plays them (data/scenes.json holds each part's events by the ticks after the continue that starts it):
 *
 * - wasps (733-781): continuing "I'd be delighted!" fades out; two ticks later the farm is a private copy
 *   (chunks 408-417 x 416-425) with the cutscene state on, the player at 3317,3361 and Bea (3221) by her hive. Three
 *   swarms (3222) come out, the two run east, and continuing "Every farmer fer 'emself!" sets baw 25 and the three
 *   swarms' states (16841-16843) to 1 four ticks later, behind the fade; back at 3314,3376 Bea goes on.
 * - birds (1122-1184): continuing "We should probably go and find out what's going on..." shows a swarm chased west
 *   to east by a honey buzzard (3224), then back with five of them; continuing Bea's "Well, this won' do at all."
 *   sets baw 35.
 * - killers (1512-1597): continuing "Let's go get them set up then." shows the two message boxes at the new hives,
 *   a killer swarm (3223) fleeing a black honey buzzard (3225) and then five swarms chasing it; continuing "Yeah, I
 *   reckon they are..." sets baw 45 and the killer swarms' states (16844-16846) to 1.
 *
 * The scene plays its variant's lines itself, one per "line" event, each with the head of the cutscene Bea (3221)
 * and the chat animation live sent; the first line after "end" and everything after it go back to the ordinary
 * dialogue runner (so its conditions and hand-outs run as anywhere else).
 *
 * A click while a scene line is up ends the scene, as the capture's first try at the wasps' scene did: the player
 * clicked the ground on Bea's first line (714), and live dropped the line behind a fade and an empty chatbox (715),
 * put them back at the farm with the cutscene state off two ticks later (717) and faded in (721, closed 723). Bea then
 * offered it again: "You wanna watch me rehome these bees?". Clicks while the chatbox is held, or before the copy
 * opens, do nothing (713); neither do Escape, the run orb and the side tabs (ours). A logout or a death inside a scene also leaves the stage where it was,
 * and a player killed or moved away as it starts or on the way back is not taken along: no copy, no more talk. Ours: the birds'
 * and killer wasps' scenes are offered again by their hand-in conversation, which is all their stage has to say.
 * The scene plays Scape Hunter (207); its unlock line at 710 is the recording account's, as the cache marks the track
 * unlocked automatically. Not sent: hidelocops.
 */
const DATA = require("./data/scenes.json");
const LINES = require("./data/lines.json").lines;
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const { gone, covered } = require("./Guard.BirdsAndTheWasps");

const BUSY_VARBIT = 12393;
const BANK_INTERFACE_ID = 12;
const EXIT_ATTRIBUTE = "birds-and-the-wasps:scene-exit";
const CAM_FORCEANGLE_SCRIPT = 143;
const NOCLIP_FLAG = "movement:flying";
const AREA_SOUND_VOLUME_VARP = 872; // option_areasounds
/** The variant each scene's lines come from, and the line it starts at. */
const SCENES = {
  wasps: { variant: "getting-the-bees-returning-to-farmer-bea", first: "Right, lets get these lil' fuzzy bumblers moved in." },
  birds: { variant: "hunting-the-wasps-returning-to-farmer-bea", first: "See anythin'?" },
  killers: { variant: "hunting-the-birds-returning-to-farmer-bea", first: null }, // from its first message box
};

function createScenes(api, common, guard) {
  const { ActionDialogue, Animation, DialogueChainBuilder, Location, NpcDialogue, PlayerDialogue, StatementDialogue, Task, TaskManager } = api.core;
  const cache = api.core.CacheDefinitions;
  const { loadTranscripts } = require("../QuestRuntime");
  const { PAGE, NPC, VARBITS } = common;
  const playing = new Map();
  const Scenes = createQuestScenes(api, { onEnd: ended, recoveryAttribute: EXIT_ATTRIBUTE });
  const VAR_IDS = {
    baw_wasp_1_state: VARBITS.WASP[0], baw_wasp_2_state: VARBITS.WASP[1], baw_wasp_3_state: VARBITS.WASP[2],
    baw_killer_wasp_1_state: VARBITS.KILLER[0], baw_killer_wasp_2_state: VARBITS.KILLER[1], baw_killer_wasp_3_state: VARBITS.KILLER[2],
  };

  const isLine = (step) => typeof step?.player === "string" || typeof step?.npc === "string" || step?.type === "line";
  const words = (step) => step.player ?? step.npc ?? step.text;

  /** The scene's variant from its first scene step on: lines and message boxes, in order. */
  function script(name) {
    const { variant, first } = SCENES[name];
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[variant];
    if (!Array.isArray(steps)) throw new Error(`${PAGE}: no "${variant}" transcript`);
    const start = first === null
      ? steps.findIndex((step) => step.type === "message")
      : steps.findIndex((step) => isLine(step) && words(step) === first);
    if (start < 0) throw new Error(`${PAGE}: the ${name} scene's first line is not in "${variant}"`);
    return { variant, steps, start };
  }

  function sceneVars(player, on) {
    const sender = player.getPacketSender();
    for (const [name, value] of DATA.varbits) sender.sendVarbit(cache.getVarbitId(name), on ? value : 0);
    // The volume the player set is held for the scene (25 for both at rsprox.com 40b873ba t2702, t3039, t3525).
    sender.sendConfig(cache.getVarpId("option_areasounds_override"), on ? sender.getVarp(AREA_SOUND_VOLUME_VARP) : 0);
    sender.sendConfig(cache.getVarpId("areasounds_override"), on ? 1 : 0);
  }

  function hold(player, state) {
    state.lineUp = false;
    player.getPacketSender().withChatboxOwner(state.owner, () => Scenes.hold(player));
    state.hold = player.getDialogueManager().getCurrent();
  }

  function closeChat(player, state) {
    const manager = player.getDialogueManager();
    if (state.hold && manager.getCurrent() === state.hold) manager.reset();
    guard.end(player, { owner: state.owner });
  }

  function release(player) {
    playing.delete(player);
    Scenes.cancel(player);
    const sender = player.getPacketSender();
    // A bank mounts before it sends its own busy bit. Leave that handoff uninterrupted.
    if (!sender.isBusyModal() && player.getInterfaceId() !== BANK_INTERFACE_ID && !player.isTeleportingReturn()) {
      sender.sendVarbit(BUSY_VARBIT, 0);
    }
  }

  /** The script's next step of the wanted kind (a line, or a message box); its actions are stage directions. */
  function next(state, wanted) {
    while (state.at < state.steps.length) {
      const step = state.steps[state.at++];
      if (wanted === "line" ? isLine(step) : step.type === "message") return step;
    }
    throw new Error(`${PAGE}: the ${state.name} scene ran out of ${wanted}s`);
  }

  /** One scene line or message box; continuing it closes the chat and starts the next part. */
  function line(player, state, kind) {
    if (state.over) {
      // Someone teleported off or killed on the way back hears no more of it.
      if (away(player, state)) return finish(player, state);
      // The first line after the scene and the rest of the conversation are the dialogue runner's.
      let from = state.at;
      while (from < state.steps.length && !isLine(state.steps[from])) from++;
      finish(player, state);
      guard.play(player, NPC.BEA, { npc: state.npc, page: PAGE, variant: state.variant, select: (raw) => raw.slice(from) });
      return;
    }
    const step = next(state, kind);
    const own = typeof step.player === "string";
    const text = words(step);
    const chain = new DialogueChainBuilder();
    if (kind === "mesbox") chain.add(new StatementDialogue(0, text));
    else if (own) chain.add(new PlayerDialogue(0, text, LINES[`player|${text}`]));
    else chain.add(new NpcDialogue(0, NPC.BEA_SCENE, text, step.speaker ?? "Farmer Bea", LINES[`npc|${text}`]));
    chain.add(new ActionDialogue(1, { execute: () => {
      if (playing.get(player) !== state) return;
      if (away(player, state)) return lost(player, state);
      state.lineUp = false;
      closeChat(player, state);
      run(player, state, state.segment + 1);
    } }, true));
    player.getDialogueManager().startDialogues(chain, state.owner);
    state.lineUp = state.scene !== null;
  }

  function add(state, key, npcKey, x, y, angle) {
    const npc = Scenes.actor(state.scene, DATA.npcs[npcKey], [x, y, 0], null, { direction: angleDirection(angle) });
    if (!npc) return;
    npc.setScriptedMovement?.(true);
    // Every step is a recorded tile: swarms and buzzards fly through each other and over the hives.
    npc.setFlag("movement:walk-through-entities");
    npc.setFlag(NOCLIP_FLAG, true);
    state.cast[key] = npc;
  }

  /** The capture's spawn angles (0 south, 512 west, 1024 north, 1536 east) as Direction ids. */
  function angleDirection(angle) {
    const { Direction } = api.core;
    return ({ 0: Direction.SOUTH, 512: Direction.WEST, 1024: Direction.NORTH, 1536: Direction.EAST })[angle]?.getId?.();
  }

  function faceAngle(mobile, angle) {
    const at = mobile.getLocation();
    const [dx, dy] = ({ 0: [0, -1], 512: [-1, 0], 1024: [0, 1], 1536: [1, 0] })[angle] ?? [0, 1];
    mobile.setPositionToFace(new Location(at.getX() + dx, at.getY() + dy, at.getZ()));
  }

  /** A run is two tiles a tick: the player's run override, an actor's two movement steps. */
  function move(player, mobile, x, y, run) {
    if (mobile === player) {
      const queue = player.getMovementQueue();
      // Left free until the scene ends: the held chatbox keeps the player's own clicks out (protect).
      queue.setBlockMovement(false);
      queue.requestWalk(Scenes.tileFor(player, [x, y, 0]), run);
      return;
    }
    mobile.setMovementSteps?.(run ? 2 : 1);
    Scenes.walk(mobile, [x, y, 0]);
  }

  function apply(player, state, [, kind, ...args]) {
    const who = (key) => (key === "player" ? player : state.cast[key]);
    const sender = player.getPacketSender();
    switch (kind) {
      case "stage": return common.advance(player, args[0]);
      case "var": return common.setVar(player, VAR_IDS[args[0]], args[1]);
      case "fadeOut": return Scenes.fade(player, true);
      case "fadeIn": return Scenes.fade(player, false);
      case "hold": return hold(player, state);
      case "open": return open(player, state);
      case "at":
        Scenes.place(player, [args[0], args[1], 0]);
        state.serial = player.getTeleportSerial();
        return undefined;
      case "faceAngle": return who(args[0]) && faceAngle(who(args[0]), args[1]);
      case "camera": return Scenes.camera(player, args[0], args[1], { rate: args[2][0], rate2: args[2][1] });
      case "walk": case "run": return who(args[0]) && move(player, who(args[0]), args[1], args[2], kind === "run");
      case "face": return who(args[0]) && Scenes.face(who(args[0]), [args[1], args[2]]);
      case "anim": return who(args[0])?.performAnimation(new Animation(args[1], 0));
      case "sound": return sender.sendSound(args[0], 1, args[1] ?? 0);
      case "add": return add(state, args[0], args[1], args[2], args[3], args[4]);
      case "line": case "mesbox": return line(player, state, kind);
      case "end": return leave(player, state);
      default: throw new Error(`${PAGE}: unknown scene event ${kind}`);
    }
  }

  /** Runs part `index` on the scene's clock (the player's own before the copy exists). */
  function run(player, state, index) {
    state.segment = index;
    const byTick = new Map();
    for (const event of state.data.segments[index] ?? []) {
      if (!byTick.has(event[0])) byTick.set(event[0], []);
      byTick.get(event[0]).push(event);
    }
    for (const [tick, events] of byTick) {
      const act = () => {
        if (playing.get(player) !== state) return;
        if (away(player, state)) return lost(player, state);
        for (const event of events) {
          if (playing.get(player) !== state) break;
          apply(player, state, event);
        }
        state.opens = player.getPacketSender().getInterruptibleInterfaceOpens();
      };
      if (tick === 0) act();
      else Scenes.later(state.key, tick, act);
    }
  }

  /** Killed, teleporting or gone, or moved by anything but the scene. */
  const away = (player, state) => gone(player) || player.getTeleportSerial() !== state.serial
    || covered(player) || player.getPacketSender().getInterruptibleInterfaceOpens() > state.opens;

  function windowOpened({ player, type }) {
    const state = playing.get(player);
    if (state && (type === 0 || type === 3) && covered(player)) lost(player, state);
  }

  /** The scene has lost its player: nothing more of it runs. In the copy, leaving that does the rest (ended). */
  function lost(player, state) {
    state.lineUp = false;
    if (state.scene) {
      // A pending force still targets the copy even after we destroy it.
      if (player.getForceMovement()) player.setForceMovement(null);
      return Scenes.end(player, false);
    }
    release(player);
    closeChat(player, state);
    player.getMovementQueue().setBlockMovement(false);
    Scenes.closeFade(player);
  }

  function open(player, state) {
    const at = state.data.segments[state.segment].find((event) => event[1] === "at");
    state.scene = Scenes.open(player, `birds-and-the-wasps-${state.name}`, DATA.bounds, { musicTrack: DATA.music },
      { instance: DATA.instance, at: [at[2], at[3], 0], exit: DATA.exit });
    state.serial = player.getTeleportSerial();
    Scenes.controls(player, true, true);
    sceneVars(player, true);
    // Live closes the side tabs for each scene and gives them back after it (710, 736, 1124, 1514; 717, 774, 1177,
    // 1591), so no inventory, prayer or emote click can take a scene line away.
    Scenes.hideTabs(player);
  }

  /**
   * A scene line lost any other way (the run orb, a widget click that closes the chatbox without an interface:close)
   * is live's dialog abort (trigger_ondialogabort, 715): checked each tick while the scene owns a line.
   */
  function watch(player, state) {
    TaskManager.submit(new (class extends Task {
      execute() {
        if (playing.get(player) !== state) return this.stop();
        if (away(player, state)) {
          this.stop();
          return lost(player, state);
        }
        if (state.lineUp && player.getDialogueManager().getOwner() !== state.owner) {
          this.stop();
          abort(player, state);
        }
      }
    })(1, state, false));
  }

  /** On the real farm the scene's copy stands for. */
  function onFarm(location) {
    // Scenes.open's order: [minX, maxX, minY, maxY, plane].
    return DATA.bounds.some(([x1, x2, y1, y2, z]) => location.getZ() === z
      && location.getX() >= x1 && location.getX() <= x2 && location.getY() >= y1 && location.getY() <= y2);
  }

  /** Behind the fade: the real farm at the crate, facing Bea, with the cutscene state off (774, 1177, 1591). */
  function leave(player, state) {
    state.over = true;
    Scenes.end(player, false, { release: false });
    state.scene = null;
    // A death's respawn during an abort's fade has already put the player elsewhere.
    if (onFarm(player.getLocation())) {
      player.moveTo(new Location(...DATA.exit));
      Scenes.face(player, new Location(DATA.exitFaces[0], DATA.exitFaces[1], 0));
    }
    state.serial = player.getTeleportSerial();
    Scenes.controls(player, false);
    Scenes.restoreTabs(player);
    sceneVars(player, false);
    player.getPacketSender().sendCameraReset();
    // cam_forceangle(240, 0): the camera faces north at live's pitch after each scene (717, 774, 1177, 1591).
    player.getPacketSender().sendClientScript(CAM_FORCEANGLE_SCRIPT, 240, 0);
  }

  function finish(player, state) {
    release(player);
    closeChat(player, state);
  }

  /** The scene went some other way (a logout, a death): nothing of it may keep running. */
  function ended(player, scene, logout) {
    const state = playing.get(player);
    if (!state || state.over) return;
    release(player);
    if (!logout) {
      closeChat(player, state);
      Scenes.controls(player, false);
      Scenes.restoreTabs(player);
      sceneVars(player, false);
      player.getPacketSender().sendCameraReset();
      Scenes.closeFade(player);
      // Taken out of the copy by its end, the player stands on the farm: back to the crate. A death's respawn (or a
      // teleport) already put them somewhere else, which stays.
      if (onFarm(player.getLocation())) player.moveTo(new Location(...DATA.exit));
    }
  }

  /** Starts scene `name` ("wasps", "birds", "killers") as the line before it is continued; `npc` is the real Bea. */
  function play(player, name, npc = null) {
    if (playing.has(player) || gone(player) || covered(player)) return false;
    const { variant, steps, start } = script(name);
    const state = { name, variant, steps, at: start, data: DATA.scenes[name], cast: {}, scene: null, npc, segment: 0,
      over: false, key: player, owner: Object.freeze({}), serial: player.getTeleportSerial() };
    guard.own(state.owner);
    playing.set(player, state);
    guard.release(player);
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    watch(player, state);
    player.getMovementQueue().reset().setBlockMovement(true);
    run(player, state, 0);
    return true;
  }

  function loggedOut({ player }) {
    const state = playing.get(player);
    if (!state || (state.scene && !state.over)) return; // inside the copy the scene's own end handles it
    release(player);
    if (!state.over) {
      player.getMovementQueue().setBlockMovement(false);
    }
  }

  /** The capture's abort (714-723): the line goes behind a fade, and two ticks later the player is back at the farm. */
  function abort(player, state) {
    Scenes.cancel(player);
    closeChat(player, state);
    hold(player, state);
    state.opens = player.getPacketSender().getInterruptibleInterfaceOpens();
    const out = Scenes.fade(player, true);
    Scenes.later(player, 2, () => {
      if (playing.get(player) !== state) return;
      if (away(player, state)) return lost(player, state);
      leave(player, state);
      finish(player, state);
      Scenes.later(player, 4, () => {
        if (playing.has(player)) return;
        if (away(player, state)) return player.getPacketSender().closeSubInterfaceMount(out);
        const fade = Scenes.fade(player, false);
        Scenes.later(player, 2, () => {
          if (!away(player, state)) player.getPacketSender().closeSubInterfaceMount(fade);
        });
      });
    });
  }

  /**
   * A world click or a closed chatbox on a scene line ends the scene (abort). Anything else while the scene holds the
   * chatbox is kept out, so the player is never left locked without a line.
   */
  function protect(event) {
    const state = playing.get(event.player);
    if (!state || !event.player.getDialogueManager().isActive()) return;
    event.handled = true;
    if (state.lineUp && state.scene && !state.over) abort(event.player, state);
  }

  /** Before the copy opens, between its lines and until Bea goes on after it. A line's own clicks are protect()'s. */
  function held(player) {
    const state = playing.get(player);
    return !!state && !state.lineUp;
  }

  /** Killed before the copy opened: the respawn has them now. */
  function died(player) {
    const state = playing.get(player);
    if (state) lost(player, state);
  }

  function register() {
    api.onCustomEvent("interface:opened", windowOpened);
    api.onCustomEvent("interface:close", protect);
    api.onCustomEvent("player:world-input", protect);
    holdSceneClicks(api, held, died);
  }

  return { play, loggedOut, register, isPlaying: (player) => playing.has(player), DATA, SCENES };
}

module.exports = { createScenes, SCENES };
