/**
 * Sins of the Father: the quest's cutscenes, on top of QuestScenes.
 *
 * One cutscene per player. It starts on the real map, may open (and swap) a private copy, and ends
 * in one of three ways:
 *
 * - `cut.leave({...})`: fade out, back to the real map, fade in.
 * - `cut.release()`: the cutscene is over but the copy stays, for a fight or a walk out; the copy
 *   then ends when the player walks out of its bounds, logs out or dies.
 * - `cut.end()`: at once (the other two use it).
 *
 * A logout, death or walk-out ends it from QuestScenes; a talk shut early is `cut.watch()`. In every
 * case the camera, controls, tabs and FOV come back and the cutscene's pending ticks are dropped. A
 * server stop inside a copy puts the player at the cutscene's `exit` on login.
 *
 *   const cut = cutscenes.start(player, { name: "prison", exit: [3618, 3378, 0],
 *     speakers: { "Maria Gadderanks": 9595 } });
 *   // in "npc-dialogue:action": the transcript waits 3 ticks, then carries on.
 *   cut.beat(event, 3, () => {
 *     cut.blackout();
 *     cut.later(2, () => cut.state(true, { song: 671 }));
 *     cut.later(3, () => cut.open({ instance, bounds, at }));
 *   });
 *   cut.watch(() => cut.leave({ to: [3618, 3378, 0] }));
 *   cut.onEnd = (logout) => {}; // once it is over, however it ended
 *
 * All tiles are source `[x, y, z]` tiles; they are translated into the copy while one is open.
 */
const { createQuestScenes } = require("../QuestScenes");

const EXIT_ATTRIBUTE = "quest.sins_of_the_father.scene-exit";
const VARBIT_FOV_CLAMP = 4606;
const MESSAGEBOX_GROUP = 229; // the held empty chatbox
/** Ticks with no chatbox before a watched talk counts as shut (ours; no capture closes one). */
const SHUT_TICKS = 2;
/** A cutscene's actors stand and walk past the usual 15 tiles from the held player (Carl at his barrel is 16). */
const VIEW_DISTANCE = 32;

module.exports = function createSinsCutscenes(api) {
  const { StatementDialogue } = api.core;
  const cuts = new Map();
  const Scenes = createQuestScenes(api, { recoveryAttribute: EXIT_ATTRIBUTE, onEnd: copyEnded });

  /** The copy went (walked out, logout, death) with nobody asking: the cutscene goes with it. */
  function copyEnded(player, scene, logout) {
    const cut = cuts.get(player);
    if (cut && cut.scene === scene) cut.end(logout);
  }

  class Cutscene {
    constructor(player, { name, exit, speakers = null }) {
      this.player = player;
      this.name = name;
      this.exit = exit;
      /** `{ "Speaker Name": npcId }`, or `(speaker, text) => npcId`; may be changed mid-scene. */
      this.speakers = speakers;
      this.scene = null;
      this.live = true;
      this.released = false;
      this.finishing = false;
      this.aborted = false;
      this.inBeat = false;
      this.left = false;
      this.cinematic = false;
      this.viewDistance = null; // the player's own NPC view distance, while a cutscene widens it
      this.tasks = {};
      /** For the pass's own use (spawned actors by name, and so on). */
      this.data = {};
      /** `(logout) => {}`, called once the cutscene is over, however it ended. */
      this.onEnd = null;
    }

    /** Runs `callback` in `ticks`, unless the cutscene is over by then. */
    later(ticks, callback) {
      if (!this.live) return;
      Scenes.later(this.tasks, ticks, () => {
        if (this.live && this.player.isRegistered?.() !== false) callback();
      });
    }

    /** The empty chatbox the player cannot continue; replaces the transcript playing, if any. */
    hold() {
      Scenes.hold(this.player);
    }

    /** The same box drawn over a waiting transcript (a beat), which keeps its place. */
    box() {
      if (this.player.getDialogueManager().isActive?.()) StatementDialogue.send(this.player, "", false);
      else this.hold();
    }

    /** Fade out with the empty chatbox held. `box: false` leaves the chatbox alone. */
    blackout({ cycles, alpha, colour, box = true } = {}) {
      Scenes.fade(this.player, true, cycles, alpha, colour);
      if (box) this.box();
    }

    fadeIn({ cycles, alpha, colour } = {}) {
      Scenes.fade(this.player, false, cycles, alpha, colour);
    }

    /**
     * Live's cutscene state: cutscene_status, hidden menus, minimap, side tabs and the FOV clamp,
     * with the player held still. `song` unlocks and plays as it goes on.
     */
    state(on, { song, fovClamp = true } = {}) {
      const sender = this.player.getPacketSender();
      if (on) {
        this.cinematic = true;
        this.released = false; // a cutscene again, in a copy that had given play back
        Scenes.controls(this.player, true, true);
        if (fovClamp) sender.sendVarbit(VARBIT_FOV_CLAMP, 1);
        Scenes.hideTabs(this.player);
        if (song !== undefined) sender.sendSong(song);
        this.viewDistance ??= this.player.getNpcViewDistance?.() ?? null;
        this.player.setNpcViewDistance?.(Math.max(this.viewDistance ?? 0, VIEW_DISTANCE));
        return;
      }
      if (!this.cinematic) return;
      this.cinematic = false;
      this.player.setNpcViewDistance?.(this.viewDistance);
      this.viewDistance = null;
      sender.sendVarbit(VARBIT_FOV_CLAMP, 0);
      Scenes.restoreTabs(this.player);
      Scenes.controls(this.player, false);
    }

    /**
     * Moves the player into a copy at `at`. `bounds` ([[minX, maxX, minY, maxY, z]]) is where they
     * may be before the copy ends; `rules` are QuestScenes rules (a fight's process, canAttack,
     * multi). Teleports are refused unless a rule says otherwise. A second call swaps the copy, as
     * a second rebuild does: the old one's actors and locs go with it.
     */
    open({ instance, bounds, at, rules = {} }) {
      if (!this.live) return null;
      if (this.scene) {
        // The playable box is the copy's own, so a swap to other ground needs a new one.
        if (!bounds) {
          Scenes.swap(this.scene, instance, at);
          return this.scene;
        }
        this.scene = null; // so the old copy's end is not the cutscene's
        Scenes.end(this.player, false, { release: false });
      }
      const scene = Scenes.open(this.player, this.name, bounds, {
        canTeleport: () => false,
        ...rules,
        beforeEnd: () => {
          if (this.scene === scene) this.state(false);
        },
      }, { instance, at, exit: this.exit });
      this.scene = scene;
      return scene;
    }

    /** A source tile as it is in the open copy. */
    tile(target) {
      return this.scene ? Scenes.tileFor(this.scene, target) : new api.core.Location(...target);
    }

    actor(id, at, faceTile, options) {
      return Scenes.actor(this.scene, id, at, faceTile, options);
    }

    removeActor(npc) {
      if (this.scene) Scenes.removeActor(this.scene, npc);
    }

    loc(spec, opFlags) {
      return Scenes.loc(this.scene, spec, opFlags);
    }

    /** Queues the tiles an actor walks through, one a tick. */
    walk(npc, ...tiles) {
      for (const tile of tiles) Scenes.walk(npc, tile);
    }

    /** Walks (never runs) the held player to a tile; `steps` ticks later they are held again. */
    walkPlayer(tile, steps) {
      this.player.getMovementQueue().reset().setBlockMovement(false).requestWalk(this.tile(tile), false);
      this.later(steps, () => this.player.getMovementQueue().reset().setBlockMovement(true));
    }

    place(target) {
      this.player.moveTo(this.tile(target));
    }

    face(mobile, target) {
      Scenes.face(mobile, target);
    }

    camera(move, look, rates, lookRates) {
      Scenes.camera(this.player, move, look, rates, lookRates);
    }

    /**
     * One Continue's worth of scene, from an "npc-dialogue:action" handler: the transcript waits,
     * `run` schedules the beat, and the next line shows `ticks` later. The transcript goes on if
     * the beat itself left the cutscene (`leave`), and not if the cutscene was lost meanwhile.
     */
    beat(event, ticks, run) {
      event.wait = (resume) => {
        this.inBeat = true;
        this.box();
        run?.();
        Scenes.later(this.player, ticks, () => {
          this.inBeat = false;
          if (!this.aborted && (this.live || this.left)) resume();
        });
      };
    }

    /**
     * Ours: the talk shut early (Esc, an interface close) would leave the player held, so `onShut`
     * ends the scene as its last line would. Call once the first line is up.
     */
    watch(onShut, ticks = SHUT_TICKS) {
      this.unwatch();
      const watching = this.watching;
      const check = (gone) => {
        if (!this.live || this.finishing || this.released || watching !== this.watching) return;
        const shut = Scenes.chatOpen(this.player) ? 0 : gone + 1;
        if (shut >= ticks) {
          this.aborted = true; // a waiting beat must not carry the talk on
          this.inBeat = false; // so a leave closes the box it holds
          onShut();
          return;
        }
        this.later(1, () => check(shut));
      };
      this.later(1, () => check(0));
    }

    /** Drops the running watch, for a scene that goes on to a part with its own. */
    unwatch() {
      this.watching = (this.watching ?? 0) + 1;
    }

    /** The cutscene is over and play resumes inside the copy: HUD, controls and camera back. */
    release() {
      if (!this.live) return;
      this.released = true;
      this.state(false);
      Scenes.controls(this.player, false);
      this.player.getPacketSender().sendCameraReset();
      Scenes.closeFade(this.player);
    }

    /**
     * The way out: fade out and held box now, the real map (at `to`) `backAt` ticks later, the fade
     * in `fadeInAfter` ticks after that. `fadeOutCycles: 0` skips the fade out (already black).
     * `onBack` runs on the real map. Outside a beat this ends the transcript and the held box closes
     * with the fade in; inside one the box stays for the beat's next line.
     */
    leave({ to = this.exit, face, backAt = 2, fadeInAfter = 3, fadeOutCycles, fadeInCycles, alpha, onBack } = {}) {
      if (!this.live || this.finishing) return;
      this.finishing = true;
      const player = this.player;
      const dialogues = player.getDialogueManager();
      const inBeat = this.inBeat;
      if (fadeOutCycles !== 0) Scenes.fade(player, true, fadeOutCycles, alpha);
      if (inBeat) this.box();
      else this.hold();
      const held = dialogues.getCurrent?.();
      this.later(backAt, () => {
        this.left = true;
        this.end(false, { keepFade: true });
        player.moveTo(new api.core.Location(...to));
        if (face) Scenes.face(player, face);
        onBack?.();
        Scenes.later(player, fadeInAfter, () => {
          Scenes.fade(player, false, fadeInCycles, alpha);
          if (!inBeat) closeHeldBox(player, held);
        });
      });
    }

    /** Over at once: the copy and its actors go, and the player has their camera and controls. */
    end(logout = false, { keepFade = false } = {}) {
      if (!this.live) return;
      const player = this.player;
      this.state(false);
      this.live = false;
      cuts.delete(player);
      api.core.TaskManager.cancelTasks(this.tasks);
      const scene = this.scene;
      this.scene = null;
      if (scene && Scenes.get(player) === scene) Scenes.end(player, logout);
      else {
        Scenes.controls(player, false);
        player.getPacketSender().sendCameraReset();
      }
      if (!logout && !keepFade) Scenes.closeFade(player);
      this.onEnd?.(logout);
    }
  }

  /** The held box closes unless the player has opened something else there since. */
  function closeHeldBox(player, held) {
    const sender = player.getPacketSender();
    if (sender.getChatboxGroupId?.() !== MESSAGEBOX_GROUP) return;
    const dialogues = player.getDialogueManager();
    if (dialogues.isActive?.() && dialogues.getCurrent?.() !== held) return;
    dialogues.reset?.();
    sender.closeInterface(MESSAGEBOX_GROUP);
  }

  /** Starts a cutscene, ending any the player was in. */
  function start(player, spec) {
    cuts.get(player)?.end(false);
    const cut = new Cutscene(player, spec);
    cuts.set(player, cut);
    return cut;
  }

  function get(player, name) {
    const cut = cuts.get(player) ?? null;
    return !name || cut?.name === name ? cut : null;
  }

  /** Logout, or anything else that must drop the player's cutscene. */
  function end(player, logout = false) {
    cuts.get(player)?.end(logout);
  }

  /** "npc-dialogue:line": the lines of a running cutscene wear its actors' heads. */
  function handleLine(event) {
    const speakers = event.player && cuts.get(event.player)?.speakers;
    const speaker = event.step?.speaker;
    if (!speakers || !speaker) return;
    const id = typeof speakers === "function" ? speakers(speaker, String(event.step.text ?? "")) : speakers[speaker];
    if (Number.isInteger(id)) event.speakerId = id;
  }

  return { Scenes, start, get, end, handleLine };
};
