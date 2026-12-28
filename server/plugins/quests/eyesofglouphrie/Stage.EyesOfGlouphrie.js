/**
 * Plays The Eyes of Glouphrie's cutscenes, and The Path of Glouphrie's final one. A scene is a generator: it yields a number to
 * wait that many ticks, or a line to show until the player continues it. The player is held throughout; a chatbox they close
 * comes back. If they log out, die or are moved, the scene stops where it is and they are let go.
 */
const { createQuestScenes } = require("../QuestScenes");

const SCENE_EXIT_ATTRIBUTE = "the-eyes-of-glouphrie:scene-exit";
const INSTANCE_CHUNKS = 13;
/** desert_treasure_invisible_npc: what live turns a player into who is not to be seen in a scene. */
const UNSEEN = 716;
/** One stage for each plugin api, shared by the scene files; another quest names its own attribute for the saved exit. */
const stages = new WeakMap();

function stageFor(api, exitAttribute = SCENE_EXIT_ATTRIBUTE) {
  if (!stages.has(api)) stages.set(api, createStage(api, exitAttribute));
  return stages.get(api);
}

function createStage(api, exitAttribute) {
  const { ActionDialogue, CountdownTask, DialogueChainBuilder, NpcDialogue, PlayerDialogue, StatementDialogue, TaskManager } = api.core;
  /** By player: { script, cut, done, line, at, scene, leaving, dark, hold }. */
  const runs = new Map();
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: exitAttribute });

  function closeChat(player) {
    const sender = player.getPacketSender();
    const open = sender.getChatboxGroupId();
    if (open >= 0) sender.closeInterface(open);
    player.getDialogueManager().reset();
  }

  function unseen(player, on) {
    if (on !== (player.getNpcTransformationId() === UNSEEN)) player.setNpcTransformationId(on ? UNSEEN : -1);
  }

  /** The end of a run: its waits go and the player can move again. */
  function release(player, run) {
    runs.delete(player);
    unseen(player, false);
    TaskManager.cancelTasks(run);
    const movement = player.getMovementQueue();
    movement.clearHeldStep();
    if (movement.getBlockMovementGeneration() === run.hold) movement.setBlockMovement(false);
  }

  function cutShort(player, run, logout = false) {
    release(player, run);
    if (!logout) {
      closeChat(player);
      Scenes.closeFade(player);
      if (run.dark) {
        Scenes.controls(player, false);
        Scenes.restoreTabs(player);
      }
      player.getPacketSender().sendCameraReset();
    }
    run.cut?.(player);
  }

  /** Alive, in the world and, outside a scene's own copy of the map, where they stood when it began. */
  function stillThere(player, run) {
    return player.isRegistered() !== false && player.getHitpoints() > 0 && (run.scene !== null || player.getLocation().equals(run.at));
  }

  /** The copy is gone. Unless the script itself left it, the player was taken out of it. */
  function sceneEnded(player, _scene, logout) {
    const run = runs.get(player);
    if (run && !run.leaving) cutShort(player, run, logout);
  }

  function later(run, ticks, callback) {
    TaskManager.submit(new CountdownTask(run, ticks, () => { if (runs.get(run.player) === run) callback(); }));
  }

  /** Shows a line and carries on when it is continued. */
  function ask(run, line) {
    const show = () => run.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(line)
      .add(new ActionDialogue(1, { execute: () => { if (run.line === line) advance(run); } })));
    const reopen = () => {
      if (run.line !== line) return;
      if (!run.player.getDialogueManager().isActive()) show();
      later(run, 1, reopen);
    };
    run.line = line;
    show();
    later(run, 1, reopen);
  }

  function advance(run) {
    const { player } = run;
    if (runs.get(player) !== run) return;
    run.line = null;
    if (!stillThere(player, run)) {
      cutShort(player, run, player.isRegistered() === false);
      return;
    }
    const { value, done } = run.script.next();
    if (done) {
      release(player, run);
      run.done?.(player);
    } else if (typeof value === "number") later(run, value, () => advance(run));
    else ask(run, value);
  }

  /** `script` is a generator function of the run. `done(player)` runs after its end, `cut(player)` when it stops before that. */
  function play(player, script, { done, cut } = {}) {
    if (runs.has(player)) return;
    player.getCombat().reset();
    const movement = player.getMovementQueue().reset().setBlockMovement(true);
    const run = { player, script: null, done, cut, line: null, at: player.getLocation().clone(), scene: null, leaving: false, dark: false, hold: movement.getBlockMovementGeneration() };
    run.script = script(run);
    runs.set(player, run);
    advance(run);
    later(run, 1, () => watch(run));
  }

  /** Outside a scene's own copy of the map nothing else notices a player who is taken away: they are let go on that tick. */
  function watch(run) {
    if (run.scene === null && !stillThere(run.player, run)) cutShort(run.player, run, run.player.isRegistered() === false);
    else later(run, 1, () => watch(run));
  }

  function hold(run, send) {
    run.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, { execute: send }, true)));
  }

  return {
    Scenes, play, later, closeChat, unseen,
    isPlaying: (player) => runs.has(player),
    me: (text, head) => new PlayerDialogue(0, text, head),
    say: (npcId, name, text, head) => new NpcDialogue(0, npcId, text, name, head),
    box: (text) => new StatementDialogue(0, text),
    /** A line or a box without "Click here to continue": it stays until the next one. */
    holdMe: (run, text, head) => hold(run, () => new PlayerDialogue(0, text, head).sendHeld(run.player)),
    holdBox: (run, text = "") => hold(run, () => StatementDialogue.send(run.player, text, false)),

    /** The cutscene's side of the client: the minimap, the menus and the side tabs. */
    curtain(run) {
      Scenes.controls(run.player, true, true);
      run.hold = run.player.getMovementQueue().getBlockMovementGeneration();
      run.dark = true;
      Scenes.hideTabs(run.player);
    },
    /** A copy of the map around the player's side of it: `zone` is its middle chunk. */
    open(run, name, zone, bounds, at) {
      const half = Math.floor(INSTANCE_CHUNKS / 2);
      run.scene = Scenes.open(run.player, name, bounds, {},
        { instance: { sourceChunk: [zone[0] - half, zone[1] - half], size: INSTANCE_CHUNKS }, at, exit: [run.at.getX(), run.at.getY(), run.at.getZ()] });
      return run.scene;
    },
    /** Back to where the player stood, the screen still dark. */
    leave(run) {
      unseen(run.player, false);
      run.leaving = true;
      Scenes.end(run.player, false, { release: false });
      run.player.moveTo(run.at.clone());
      run.leaving = false;
      run.scene = null;
    },
    /** The camera, the controls and the tabs come back as the screen does. */
    lift(run) {
      Scenes.controls(run.player, false);
      run.player.getPacketSender().sendCameraReset();
      Scenes.restoreTabs(run.player);
      Scenes.fade(run.player, false);
      run.dark = false;
    },
    /** One tile a tick, from this tick on, for an actor; for the player each step is a held one. */
    walk(run, mobile, tiles) {
      tiles.forEach((tile, tick) => {
        const step = () => {
          if (mobile !== run.player) return Scenes.walk(mobile, tile);
          const at = Scenes.toSource(mobile);
          return mobile.getMovementQueue().stepWhileHeld(Math.sign(tile[0] - at.getX()), Math.sign(tile[1] - at.getY()));
        };
        if (tick === 0) step();
        else later(run, tick, step);
      });
    },
  };
}

module.exports = { stageFor };
