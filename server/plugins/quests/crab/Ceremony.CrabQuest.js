/**
 * Crab Quest's ceremony: the cutscene on the heights, as live plays it (rsprox local 1003242,
 * revision 243, ticks 4554-4890, and 1002457, revision 241, ticks 6678-7046).
 *
 * Live builds a second instance (13x13 zones from 2992,2600, unturned). The scene is not one fixed
 * run of ticks: six of its message boxes and lines wait for the player's Continue, and both
 * recordings are tick for tick the same between those. `data/ceremony-timeline.json` holds it that
 * way, in source coordinates:
 * - `segments`: the events up to each wait. A segment's ticks count from the Continue before it (the
 *   first one's from the first fade); its `wait` event is the box or line the next one waits for.
 * - `tracks`: the band and the dancers, who play on through the waits. A track's ticks count from the
 *   start of its `segment`: its `events`, then its `loops` (an event every `every` ticks from `from`).
 *   A segment's `pause` and `resume` stop and restart the loops of the dancers the player steps on.
 */
const TIMELINE = require("./data/ceremony-timeline.json");
const { cinematicState, hideSideTabs, restoreSideTabs, standsIn } = require("../QuestScenes");
/** Live rebuilds the real beach two ticks after the last Continue. */
const EXIT_TICKS = 2;
/** The player's captured chathead animation on both of their lines (ticks 4651, 4657). */
const LINE_EXPRESSION = 614;

/** "Scape Sail", which the band plays. */
const BAND_TRACK = 848;

module.exports = function createCrabCeremony(api) {
  const {
    ActionDialogue, Animation, CountdownTask, DialogueChainBuilder, GameObject, Graphic, Location, PlayerDialogue,
    StatementDialogue, Task, TaskManager, TemplatedInstanceArea,
  } = api.core;

  const SOURCE_X = 2992;
  const SOURCE_Y = 2600;
  const SIZE_CHUNKS = 13;
  const PLANES = 4;
  const FADE_UID = (161 << 16) | 1;
  const FADE_INTERFACE = 174;
  const FADE_SCRIPT = 948;
  const MINIMAP_STATE_VARBIT = 6719;
  const FADE_CLOSE_TICKS = 3;
  /** The tick live rebuilds the region on (two after the first fade). */
  const ENTER_TICK = 2;
  const LAST_SEGMENT = TIMELINE.segments.length - 1;

  const ceremonies = new Map();

  class CeremonyArea extends TemplatedInstanceArea {
    constructor(owner) {
      super(SIZE_CHUNKS, SIZE_CHUNKS);
      this.owner = owner;
      for (let z = 0; z < PLANES; z++) {
        for (let x = 0; x < SIZE_CHUNKS; x++) {
          for (let y = 0; y < SIZE_CHUNKS; y++) {
            this.setChunk(z, x, y, { sourceChunkX: SOURCE_X / 8 + x, sourceChunkY: SOURCE_Y / 8 + y, sourcePlane: z, rotation: 0 });
          }
        }
      }
    }

    getName() { return "Crab Quest ceremony"; }
    canTeleport() { return false; }
    canAttack() { return false; }
    npcAggression() { return false; }

    sourceTile(x, y, z = 0) { return this.tile(x - SOURCE_X, y - SOURCE_Y, z); }

    postLeave(mobile, logout) {
      const ceremony = ceremonies.get(mobile);
      if (mobile === this.owner && ceremony?.area === this) finish(mobile, ceremony, logout);
      super.postLeave(mobile, logout);
    }
  }

  function active(player) {
    return ceremonies.has(player);
  }

  /**
   * Plays the ceremony from its first fade. `enter` runs on the rebuild tick (the dream is
   * left there); `done(player, logout)` runs once the player is back on the real beach, still
   * behind the last fade and held in place (a logout skips both).
   */
  function play(player, { enter, exitTile, done }) {
    if (ceremonies.has(player)) return;
    const ceremony = {
      player, area: null, actors: new Map(), locs: new Map(), enter, exitTile, done,
      clock: 0, starts: [0], paused: new Set(), resumed: new Map(), stopped: false, prompt: null, continued: false, running: false,
    };
    ceremonies.set(player, ceremony);
    player.getMovementQueue().reset().setBlockMovement(true);
    player.setUntargetable(true);
    runTick(ceremony);
    const owner = ceremony;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, owner); }
      execute() {
        if (ceremonies.get(player) !== owner) return this.stop();
        if (player.isRegistered?.() === false) return finish(player, owner, true);
        owner.clock++;
        runTick(owner);
      }
    })());
  }

  /**
   * The scene's own step for the player, who is otherwise held still (a held player refuses ordinary
   * steps). Their one run of two tiles (tick 4653) needs the hold off for its tick; the next tick puts it back.
   * Clicks in between are refused by `ignoreInput`.
   */
  function walkPlayer(ceremony, to) {
    const queue = ceremony.player.getMovementQueue();
    const at = ceremony.player.getLocation();
    const dx = to.getX() - at.getX();
    const dy = to.getY() - at.getY();
    if (Math.max(Math.abs(dx), Math.abs(dy)) <= 1) {
      queue.stepWhileHeld(dx, dy);
      return;
    }
    ceremony.running = true;
    queue.setBlockMovement(false);
    queue.setScriptedRun(true);
    queue.addFirstStep(to);
  }

  /** "player:world-input": while the hold is off for the scene's run, a click would take its place. */
  function ignoreInput(event) {
    if (ceremonies.get(event.player)?.running) event.handled = true;
  }

  function holdPlayer(ceremony) {
    if (!ceremony.running) return;
    ceremony.running = false;
    ceremony.player.getMovementQueue().reset().setScriptedRun(false);
    ceremony.player.getMovementQueue().setBlockMovement(true);
  }

  /** One tick: a Continue starts the next segment, then every started segment and track moves on. */
  function runTick(ceremony) {
    const { player, clock, starts } = ceremony;
    holdPlayer(ceremony);
    if (ceremony.continued) {
      ceremony.continued = false;
      ceremony.prompt = null;
      starts.push(clock);
    }
    if (clock === ENTER_TICK) {
      ceremony.enter?.(player);
      ceremony.area = new CeremonyArea(player);
      ceremony.area.enter(player);
    }
    starts.forEach((start, index) => {
      // A quick Continue leaves a few of the last segment's events to come: they still play.
      for (const event of TIMELINE.segments[index]) if (event.tick === clock - start) run(ceremony, event);
    });
    if (!ceremony.stopped) for (const track of TIMELINE.tracks) runTrack(ceremony, track);
    if (starts.length > LAST_SEGMENT && clock - starts[LAST_SEGMENT] >= EXIT_TICKS) return finish(player, ceremony, false);
    keepPrompt(ceremony);
  }

  function runTrack(ceremony, track) {
    const start = ceremony.starts[track.segment];
    if (start === undefined) return;
    const tick = ceremony.clock - start;
    for (const event of track.events) {
      if (event.tick === tick && !ceremony.paused.has(event.of)) run(ceremony, event);
    }
    for (const loop of track.loops) {
      if (tick < loop.from || ceremony.paused.has(loop.actor)) continue;
      const from = ceremony.resumed.get(loop.actor) ?? start + loop.from;
      if ((ceremony.clock - from) % loop.every === 0) run(ceremony, loop.event);
    }
  }

  /** The box or line the scene waits on. */
  function prompt(ceremony, dialogue) {
    const { player } = ceremony;
    ceremony.prompt = dialogue;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(dialogue)
      .add(new ActionDialogue(1, {
        execute: () => {
          player.getDialogueManager().reset();
          player.getPacketSender().sendInterfaceRemoval();
          if (ceremonies.get(player) === ceremony && ceremony.prompt === dialogue) ceremony.continued = true;
        },
      })));
  }

  /** Something else closed the box the scene waits on (an interface, a relayed prompt): show it again. */
  function keepPrompt(ceremony) {
    const { player, prompt: dialogue, continued } = ceremony;
    if (!dialogue || continued || player.getDialogueManager().getCurrent() === dialogue) return;
    prompt(ceremony, dialogue);
  }

  /** Ends a running ceremony now (a logout before or during it). */
  function end(player, logout) {
    const ceremony = ceremonies.get(player);
    if (ceremony) finish(player, ceremony, logout);
  }

  function tile(ceremony, [x, y], z = 0) {
    return ceremony.area ? ceremony.area.sourceTile(x, y, z) : new Location(x, y, z);
  }

  function run(ceremony, event) {
    const { player } = ceremony;
    const sender = player.getPacketSender();
    // Before the rebuild the events belong to the dream's actors; only the screen follows.
    const inside = !!ceremony.area;
    if (event.fade) {
      const mount = sender.mountSubInterface(FADE_UID, FADE_INTERFACE, 1, {
        postScripts: [{ scriptId: FADE_SCRIPT, args: event.fade }],
      });
      if (event.fade[1] === 0) TaskManager.submit(new CountdownTask(ceremony, FADE_CLOSE_TICKS, () => sender.closeSubInterfaceMount(mount)));
    }
    if (event.minimap !== undefined) sender.sendVarbit(MINIMAP_STATE_VARBIT, event.minimap);
    if (event.cutscene !== undefined) cutscene(player, event.cutscene === 1);
    // The box first shows without its "Click here to continue" while the screen is still going dark.
    if (event.held) StatementDialogue.send(player, event.mesbox, false);
    else if (event.mesbox) prompt(ceremony, new StatementDialogue(0, event.mesbox));
    if (event.playerLine) prompt(ceremony, new PlayerDialogue(0, event.playerLine, LINE_EXPRESSION));
    if (event.pause) for (const key of event.pause) ceremony.paused.add(key);
    if (event.resume) {
      for (const key of event.resume) {
        ceremony.paused.delete(key);
        ceremony.resumed.set(key, ceremony.clock);
      }
    }
    if (event.stopTracks) ceremony.stopped = true;
    if (event.skybox !== undefined) sender.sendCameraSkybox(event.skybox);
    if (event.cameraUnlock !== undefined) sender.sendCameraUnlock(event.cameraUnlock);
    if (event.cameraReset) sender.sendCameraReset();
    if (event.song) {
      const [id, fadeOutDelay, fadeOutSpeed, fadeInDelay, fadeInSpeed] = event.song;
      // The band's own track is unlocked as it starts (rsprox local 1003242, tick 4583).
      if (id === BAND_TRACK) api.emitCustomEvent("music:unlock-track", { player, trackId: BAND_TRACK });
      sender.sendSong(id, { fadeOutDelay, fadeOutSpeed, fadeInDelay, fadeInSpeed });
    }
    if (!inside) return;
    if (event.position) player.moveTo(tile(ceremony, event.position));
    if (event.walk) walkPlayer(ceremony, tile(ceremony, event.walk.to));
    if (event.animation !== undefined) player.performAnimation(new Animation(event.animation));
    if (event.say) player.forceChat(event.say);
    if (event.graphic) player.performGraphic(Graphic.atHeight(event.graphic.id, event.graphic.height));
    if (event.camera) {
      const [x, y, height, rate, rate2] = event.camera;
      const at = tile(ceremony, [x, y]);
      sender.sendCameraMoveTo(at.getX(), at.getY(), height, { rate, rate2, heightRelative: false });
    }
    if (event.look) {
      const [x, y, height, rate, rate2] = event.look;
      const at = tile(ceremony, [x, y]);
      sender.sendCameraLookAt(at.getX(), at.getY(), height, { rate, rate2, heightRelative: false });
    }
    for (const [key, send] of [["cameraCycles", "sendCameraMoveTo"], ["lookCycles", "sendCameraLookAt"]]) {
      const cue = event[key];
      if (!cue) continue;
      const at = tile(ceremony, cue.to);
      sender[send](at.getX(), at.getY(), cue.height, {
        cycles: cue.cycles, easing: cue.easing, ignoreTerrain: cue.ignoreTerrain, heightRelative: false,
      });
    }
    if (event.arc) {
      const centre = tile(ceremony, event.arc.centre);
      const to = tile(ceremony, event.arc.to);
      sender.sendCameraMoveArc(centre.getX(), centre.getY(), to.getX(), to.getY(), event.arc.height, event.arc.cycles,
        event.arc.easing, event.arc.ignoreTerrain);
    }
    if (event.actor) addActor(ceremony, event.actor);
    if (event.remove !== undefined) removeActor(ceremony, event.remove);
    if (event.move) {
      const npc = ceremony.actors.get(event.move.key);
      if (npc) {
        npc.setMovementSteps?.(event.move.run ? 2 : 1);
        npc.getMovementQueue().reset().addFirstStep(tile(ceremony, event.move.to));
      }
    }
    if (event.place) ceremony.actors.get(event.place.key)?.teleportInView(tile(ceremony, event.place.to));
    if (event.transform) ceremony.actors.get(event.transform.key)?.setNpcTransformationId(event.transform.id);
    if (event.actorAnimation) ceremony.actors.get(event.actorAnimation.key)?.performAnimation(new Animation(event.actorAnimation.id));
    if (event.actorSay) ceremony.actors.get(event.actorSay.key)?.forceChat(event.actorSay.text);
    if (event.actorGraphic) {
      ceremony.actors.get(event.actorGraphic.key)?.performGraphic(Graphic.atHeight(event.actorGraphic.id, event.actorGraphic.height));
    }
    if (event.loc) placeLoc(ceremony, event.loc);
    if (event.removeLoc) removeLoc(ceremony, event.removeLoc);
    if (event.locAnimation) {
      const object = ceremony.locs.get(locKey(event.locAnimation.position, event.locAnimation.shape));
      if (object) sender.sendObjectAnimation(object, new Animation(event.locAnimation.id));
    }
  }

  function cutscene(player, on) {
    cinematicState(player, on);
    if (on) hideSideTabs(player);
    else restoreSideTabs(player);
  }

  function addActor(ceremony, { key, id, position, face }) {
    removeActor(ceremony, key);
    const at = tile(ceremony, position);
    const npc = api.spawnNpc({ id, x: at.getX(), y: at.getY(), z: 0, face, owner: ceremony.player, ownerOnly: true, wanderRadius: 0 });
    if (!npc) return;
    npc.__skipDefaultRespawn = true;
    ceremony.area.add(npc);
    ceremony.actors.set(key, npc);
  }

  function removeActor(ceremony, key) {
    const npc = ceremony.actors.get(key);
    if (!npc) return;
    ceremony.actors.delete(key);
    if (npc.isRegistered?.()) api.removeNpc(npc);
  }

  function locKey([x, y], shape) {
    return `${x},${y},${shape}`;
  }

  function placeLoc(ceremony, { id, position, shape, rotation }) {
    removeLoc(ceremony, { position, shape });
    const object = new GameObject(id, tile(ceremony, position), shape, rotation, ceremony.area);
    ceremony.area.add(object);
    api.core.ObjectManager.register(object, true);
    ceremony.locs.set(locKey(position, shape), object);
  }

  function removeLoc(ceremony, { position, shape }) {
    const key = locKey(position, shape);
    const object = ceremony.locs.get(key);
    if (!object) return;
    ceremony.locs.delete(key);
    api.core.ObjectManager.deregister(object, true);
  }

  /**
   * Back on the real beach: the area goes, then `done` (the waking up and the quest's closing
   * lines). After the last Continue the screen is already black and the interface back.
   */
  function finish(player, ceremony, logout) {
    if (ceremonies.get(player) !== ceremony) return;
    ceremonies.delete(player);
    holdPlayer(ceremony);
    player.getMovementQueue().clearHeldStep();
    TaskManager.cancelTasks(ceremony);
    const played = ceremony.starts.length > LAST_SEGMENT;
    for (const key of [...ceremony.actors.keys()]) removeActor(ceremony, key);
    const area = ceremony.area;
    const inside = !area || standsIn(area, player);
    ceremony.area = null;
    if (area && player.getPrivateArea?.() === area) area.leave(player, logout);
    area?.destroy();
    const exit = new Location(ceremony.exitTile.x, ceremony.exitTile.y, 0);
    // A death's respawn has already put them somewhere else, which stays.
    if (inside && logout) player.setLocation?.(exit);
    else if (inside) player.moveTo(exit);
    player.setUntargetable(false);
    if (logout || !played) {
      const sender = player.getPacketSender();
      player.getMovementQueue().setBlockMovement(false);
      sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
      cinematicState(player, false);
      sender.sendCameraSkybox(-1);
      sender.sendCameraUnlock(false);
      sender.sendCameraReset();
      if (!logout) {
        restoreSideTabs(player);
        sender.closeSubInterface?.(FADE_UID);
      }
    }
    ceremony.done?.(player, logout, played);
  }

  api.onCustomEvent("player:world-input", ignoreInput);

  return { active, end, play };
};
