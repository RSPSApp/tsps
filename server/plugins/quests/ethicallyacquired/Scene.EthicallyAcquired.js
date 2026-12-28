/**
 * Curator Haig's interrogation and his story, in copies of the two museums (rsprox.com 8904ca58 t1142-1300, caac6192
 * t26440-26609, rsprox.net 1695 t7649-7816). While one runs the player is held and their clicks wait.
 *
 * A run has a chatbox of its own from its first tick to its last. If that box goes, or another one, a main interface, a make menu
 * or a prompt comes in its place, the run is over: the player is back beside the curator with their controls, and what came stays as it is. So does a
 * run the player is taken out of (a death, a teleport, a logout). Ours: no public recording leaves it early.
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const { gone } = require("../../world/ScopedTalks");
const { headOf } = require("./ChatHeads.EthicallyAcquired");

const RECOVERY_ATTRIBUTE = "quest.ethically_acquired_antiquities.scene-exit";
const OVERLAY_UID = (161 << 16) | 1;
const windows = require("./Windows.EthicallyAcquired");
const SHAME_INTERFACE = 881;
const CURATOR = "Curator Haig Halen";

/** The live copies, 13 x 13 chunks each, and the part of them the scene plays in. */
const VARROCK = { copy: { sourceChunk: [401, 425] }, bounds: [[3240, 3280, 3430, 3470]], at: [3258, 3449, 0], music: 537 };
const FORTIS = { copy: { sourceChunk: [208, 389] }, bounds: [[1695, 1730, 3150, 3175]], at: [1712, 3167, 0], music: 787 };
const EXIT = [3258, 3447, 0];
const LOOK_FROM = [3257, 3449, 221];
const LOOK_AT_HAIG = [3256, 3449, 220];
const LOOK_AT_PLAYER = [3258, 3449, 220];
const TURN_YAW = 1024;
const TURN_CYCLES = 5;
const PAN = { cycles: 210, easing: "ease_out_sine" };

const HAIG_TALK_ANIMATION = 857;
const PICKUP_ANIMATION = 827;
const NOISE_SOUND = 1243;
const PICKUP_SOUND = 2582;
/** The fight, tick by tick: who does what, over which sounds. */
const BLOWS = [
  { haig: 11736, thief: 11738, sounds: [2566] },
  { haig: 11737, sounds: [513, 2565] },
  { haig: 11736, sounds: [2566] },
  { thief: 9101, sounds: [512] },
];

/**
 * `script`: the transcript's words ({ opening, menus, closing, passed, failed, story }, each worked out when asked);
 * `shame`: the meter ({ get, set, raises, step, start, max, opening }); `reached`: the stages it sets ({ shame, story, end });
 * `actors`: the curator's and the thief's NPC ids; `finished`: what follows the story, back in the museum.
 */
module.exports = function createInterrogation(api, { script, shame, reached, actors, finished }) {
  const { ActionDialogue, Animation, CountdownTask, DialogueChainBuilder, Location, NpcDialogue, PlayerDialogue, StatementDialogue, Task, TaskManager } = api.core;
  /** Player -> { player, box, serial, scene, dark, meter, menus, haig, thief }. */
  const runs = new Map();
  // A replacement mount can outlive the run while the sender still remembers its box.
  const owners = new WeakSet();
  const Scenes = createQuestScenes(api, { recoveryAttribute: RECOVERY_ATTRIBUTE, onEnd(player, scene, logout) {
    if (!runs.get(player)?.returning) finish(player, { logout });
  } });

  const serial = (player) => player.getTeleportSerial?.();
  const later = (run, ticks, then) => TaskManager.submit(new CountdownTask(run, ticks, then));
  const animate = (npc, id) => npc?.performAnimation(new Animation(id));
  const sound = (run, id) => run.player.getPacketSender().sendSound(id, 1, 0);
  const look = (run, at) => Scenes.camera(run.player, LOOK_FROM, at);
  const turn = (run, yaw) => run.player.getPacketSender().sendCameraRotateBy(0, yaw, TURN_CYCLES, "linear");

  /** Whether the run's own box is the one that is up, with no prompt over it. */
  function boxUp(run) {
    const sender = run.player.getPacketSender();
    return sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() === run.box && windows.mounted(sender)
      && !windows.covered(run.player, run.opens);
  }

  const intact = (run) => runs.get(run.player) === run && !gone(run.player) && run.serial === serial(run.player) && boxUp(run);

  function closeBox(run) {
    const { player, box } = run, dialogues = player.getDialogueManager();
    if (windows.dropDisplaced(api, player, box)) return;
    player.getPacketSender().closeChatboxFor(box);
    if (dialogues.getOwner() === box) dialogues.reset();
  }

  function back(run) {
    if (!run.inside) return;
    run.inside = false;
    run.player.moveTo(new Location(...EXIT));
    run.player.setPositionToFace(new Location(EXIT[0] - 1, EXIT[1], 0));
  }

  function finish(player, { logout = false, respawned = false } = {}) {
    const run = runs.get(player);
    if (!run) return;
    TaskManager.cancelTasks(run);
    const sender = player.getPacketSender();
    if (run.meter) sender.closeSubInterfaceMount(run.meter);
    if (run.dark) sender.closeSubInterfaceMount(run.fade);
    if (!logout) closeBox(run);
    // Death owns the lockdown and still needs the copy's grave hook. Wait for the actual respawn.
    if (!logout && !respawned && (player.isDyingReturn() || player.getHitpoints() <= 0)) return;
    runs.delete(player);
    if (Scenes.get(player)) Scenes.end(player, logout);
    else if (run.returning) {
      Scenes.controls(player, false);
      player.getPacketSender().sendCameraReset();
    } else if (!run.scene) player.getMovementQueue().setBlockMovement(false);
    if (!logout && !respawned) back(run);
  }

  /** An empty box without a Continue: the held moments between lines. */
  function hold(run) {
    const { player, box } = run;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, {
      execute: () => player.getPacketSender().withChatboxOwner(box, () => StatementDialogue.send(player, "", false)),
    }, true)), box);
    run.opens = player.getPacketSender().getInterruptibleInterfaceOpens();
  }

  /** What a Continue leads to; one on a box that has come over the run's belongs to that box. */
  function answered(run, then) {
    if (intact(run)) return then();
    const sender = run.player.getPacketSender(), over = runs.get(run.player) === run && !boxUp(run);
    finish(run.player);
    if (over && sender.getChatboxOwner() === undefined && sender.getChatboxGroupId() >= 0) sender.closeInterface(sender.getChatboxGroupId());
  }

  /** Lines in turn, each { player | text } with what comes with it, and then `done`. */
  function say(run, lines, done) {
    const [line, ...rest] = lines;
    if (!line) return done();
    line.with?.();
    const head = headOf(line.player ? "player" : CURATOR, line.player ?? line.text);
    run.player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(line.player ? new PlayerDialogue(0, line.player, head) : new NpcDialogue(0, actors.haig, line.text, undefined, head))
      .add(new ActionDialogue(1, { execute: () => answered(run, () => say(run, rest, done)) })), run.box);
    run.opens = run.player.getPacketSender().getInterruptibleInterfaceOpens();
  }

  const cued = (steps, cues) => steps.map((step, index) => ({ player: step.player, text: step.text, with: cues[index] }));

  function dark(run, on) {
    run.dark = on;
    run.fade = Scenes.fade(run.player, on);
  }

  /** Every tick: the run ends if its player is taken or its box has gone. */
  function watch(run) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, run, false); }
      execute() {
        if (runs.get(run.player) === run && !intact(run)) finish(run.player);
        if (runs.get(run.player) !== run) this.stop();
      }
    })());
  }

  function begin(player) {
    if (runs.has(player) || gone(player)) return;
    const run = { player, box: {}, serial: serial(player), scene: null, inside: false, dark: false, meter: false, menus: [] };
    owners.add(run.box);
    runs.set(player, run);
    player.getMovementQueue().reset().setBlockMovement(true);
    hold(run);
    dark(run, true);
    watch(run);
    later(run, 2, () => enterMuseum(run));
    later(run, 3, () => look(run, LOOK_AT_HAIG));
    later(run, 4, () => dark(run, false));
    later(run, 6, () => {
      shame.set(player, shame.start);
      say(run, openingLines(run), () => round(run));
    });
  }

  function enterMuseum(run) {
    const { player } = run;
    const rules = { musicTrack: VARROCK.music, canAttack: () => false, beforeEnd: () => { run.inside = run.scene.area?.contains(player.getLocation()) === true; } };
    Scenes.controls(player, true, true);
    run.scene = Scenes.open(player, "interrogation", VARROCK.bounds, rules, { instance: VARROCK.copy, at: VARROCK.at, exit: EXIT });
    run.serial = serial(player);
    Scenes.face(player, [VARROCK.at[0] - 1, VARROCK.at[1]]);
    run.haig = Scenes.actor(run.scene, actors.haig, [3256, 3449, 0], [3258, 3449]);
  }

  function openingLines(run) {
    const { player } = run;
    return cued(script.opening(), [
      () => look(run, LOOK_AT_HAIG),
      () => animate(run.haig, HAIG_TALK_ANIMATION),
      () => look(run, LOOK_AT_PLAYER),
      () => look(run, LOOK_AT_HAIG),
      () => look(run, LOOK_AT_PLAYER),
      () => look(run, LOOK_AT_HAIG),
      () => {
        reached.shame(player);
        look(run, LOOK_AT_PLAYER);
        run.meter = player.getPacketSender().mountSubInterface(OVERLAY_UID, SHAME_INTERFACE, 1);
      },
      () => { turn(run, TURN_YAW); shame.set(player, shame.get(player) + shame.opening[0]); },
      () => turn(run, -TURN_YAW),
      () => { turn(run, TURN_YAW); shame.set(player, shame.get(player) + shame.opening[1]); },
    ]);
  }

  // The recordings show the falls and the order of the menus for no run that fails, so both are random.
  function round(run) {
    const { player } = run, sender = player.getPacketSender();
    if (run.menus.length === 0) run.menus = script.menus().sort(() => Math.random() - 0.5);
    const menu = run.menus.shift();
    turn(run, -TURN_YAW);
    player.getDialogueManager().reset();
    sender.withChatboxOwner(run.box, () => api.sendMultiChatboxPrompt(player, "Select an option", ...menu.flatMap((option) => [option.text, () => argue(run, option)])));
    run.opens = sender.getInterruptibleInterfaceOpens();
  }

  /** The menu has closed every interface by now, so a prompt that had come over it shows in the count alone. */
  function argue(run, option) {
    const { player } = run;
    if (runs.get(player) !== run) return;
    if (gone(player) || run.serial !== serial(player) || player.getPacketSender().getInterruptibleInterfaceOpens() > run.opens) return finish(player);
    const [said, reply] = option.steps ?? [];
    const change = shame.step(shame.raises(option.text));
    const lines = [{ player: said?.player ?? option.text }];
    if (reply) lines.push({ text: reply.text, with: () => { turn(run, TURN_YAW); shame.set(player, shame.get(player) + change); } });
    say(run, lines, () => {
      const now = shame.get(player);
      if (now >= shame.max || now <= 0) decided(run, now > 0);
      else round(run);
    });
  }

  function decided(run, passed) {
    const { player } = run, closing = script.closing();
    const first = { player: closing.player, text: closing.text, with: () => {
      if (passed) reached.story(player);
      turn(run, -TURN_YAW);
      run.meter = false;
      player.getPacketSender().closeSubInterface(OVERLAY_UID);
    } };
    const rest = passed ? script.passed() : script.failed();
    const cues = rest.map((step, index) => () => look(run, index % 2 === 0 ? LOOK_AT_HAIG : LOOK_AT_PLAYER));
    say(run, [first, ...cued(rest, cues)], () => (passed ? tellStory(run) : leave(run, false)));
  }

  /** Haig's story in the Grand Museum. */
  function tellStory(run) {
    const { player } = run, story = script.story();
    hold(run);
    dark(run, true);
    later(run, 2, () => {
      run.scene.rules.musicTrack = FORTIS.music;
      Scenes.swap(run.scene, FORTIS.copy, FORTIS.at, FORTIS.bounds);
      run.serial = serial(player);
      run.haig = Scenes.actor(run.scene, actors.haig, [1704, 3165, 0], [1702, 3165]);
      run.thief = Scenes.actor(run.scene, actors.thief, [1720, 3164, 0], [1722, 3164]);
    });
    later(run, 3, () => Scenes.camera(player, [1712, 3160, 500], [1702, 3166, 499]));
    later(run, 4, () => dark(run, false));
    later(run, 6, () => say(run, cued(story.slice(0, 3), [
      () => animate(run.haig, HAIG_TALK_ANIMATION),
      undefined,
      () => { sound(run, NOISE_SOUND); if (run.haig) Scenes.face(run.haig, [1720, 3165]); },
    ]), () => thiefAppears(run, story)));
  }

  function thiefAppears(run, story) {
    hold(run);
    Scenes.walk(run.haig, [1710, 3164, 0]);
    Scenes.walk(run.thief, [1714, 3164, 0]);
    later(run, 1, () => Scenes.camera(run.player, [1712, 3160, 300], [1712, 3168, 499], { ...PAN, ignoreTerrain: true }, PAN));
    later(run, 7, () => say(run, cued(story.slice(3, 5), []), () => fight(run, story)));
  }

  function fight(run, story) {
    const { haig, thief } = run;
    hold(run);
    haig?.setMovementSteps?.(2);
    Scenes.walk(haig, [1712, 3164, 0]);
    Scenes.walk(thief, [1713, 3164, 0]);
    BLOWS.forEach((blow, index) => later(run, index + 1, () => {
      if (index === 0) haig?.setMovementSteps?.(1);
      if (blow.haig) animate(haig, blow.haig);
      if (blow.thief) animate(thief, blow.thief);
      for (const id of blow.sounds) sound(run, id);
    }));
    later(run, 5, () => say(run, cued(story.slice(5, 7), []), () => takeDiadem(run)));
  }

  function takeDiadem(run) {
    hold(run);
    animate(run.haig, PICKUP_ANIMATION);
    later(run, 1, () => sound(run, PICKUP_SOUND));
    later(run, 3, () => Scenes.walk(run.haig, [1712, 3161, 0]));
    later(run, 4, () => {
      reached.end(run.player);
      leave(run, true);
    });
  }

  /** Back beside the curator: dark for two ticks, the screen two ticks after that and his own line two later. */
  function leave(run, told) {
    const { player } = run;
    if (!told) hold(run);
    dark(run, true);
    later(run, 2, () => {
      run.returning = true;
      Scenes.end(player, false, { release: false });
      back(run);
      run.serial = serial(player);
      later(run, 2, () => {
        if (!intact(run) || player.getPacketSender().getSubInterfaceAt(OVERLAY_UID) !== run.fade) return finish(player);
        dark(run, false);
        if (!told) finish(player);
      });
      if (told) later(run, 4, () => {
        const still = intact(run);
        finish(player);
        if (still) finished(player);
      });
    });
  }

  holdSceneClicks(api, (player) => runs.has(player));
  api.onCustomEvent("player:respawned", ({ player }) => finish(player, { respawned: true }));
  api.onPlayerLogout(({ player }) => finish(player, { logout: true }));
  function covered({ player, type }) {
    if (type === 0 || type === 3) finish(player);
  }

  function checkContinue(event) {
    const sender = event.player.getPacketSender();
    if (event.groupId === sender.getChatboxGroupId() && owners.has(sender.getChatboxOwner()) && !windows.mounted(sender)) {
      event.handled = true;
    }
  }

  api.onInterfaceActionClick(checkContinue);
  api.onCustomEvent("interface:opened", covered);

  return { begin, running: (player) => runs.has(player) };
};
