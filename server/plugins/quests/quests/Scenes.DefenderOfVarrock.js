"use strict";

/**
 * Defender of Varrock: Zemouregal's Base as the player's own copy, and the quest's five cutscenes
 * (issue 7614). Everything here is the user's revision 243 recording of a full run; the ticks
 * below are that recording's.
 *
 * The base. Going down the trapdoor (tick 429) rebuilds the map as a private copy of the base
 * (12x8 chunks from chunk 440,568), multi-combat (multiway_indicator 1), with its own people:
 * Elias by the ladder, eighteen armoured zombies drawn up in ranks below the balconies (their
 * options are off) and seventeen wandering ones in the three side rooms, none by the ladder. The
 * copy ends with the second balcony's cutscene, as the Wiki has it ("Looking over the second
 * balcony ends the instance"): the player then stands on the real map's same tile. The recording
 * rebuilds the base again there (tick 2019). Sharathteerk stands below the first balcony
 * until its cutscene; Zemouregal and Sharathteerk stand below the second one from Arrav's scene
 * (1649) until its own.
 *
 * A cutscene starts two ticks after a fade out: fov_clamp 3, cutscene_status, the minimap off,
 * the options and side tabs hidden, the draw-distance, rooftop and area-sound overrides, then the
 * camera a tick later and the fade in a tick after that. Its lines are ordinary
 * click-to-continue lines and each part of the choreography starts when the line before it is
 * continued. It ends with the stage and a fade out, the scene's state off two ticks later and
 * the fade in two ticks after that.
 *
 * - First balcony (453-558): Zemouregal walks over to Sharathteerk (455-461), Arrav walks up
 *   after "Besides, Lucien isn't the only one..." (501-505), the camera turns to Elias on "I see
 *   it's just as I suspected." (516).
 * - Arrav (1616-1651): he walks up to the gate (1618-1622) and away again after his last line.
 * - Second balcony (1959-2021): the track stops for Zemouregal's last line (2012).
 * - Dream Theatre (3059-3140): a copy of the theatre (8x8 chunks from chunk 256,664), the player
 *   on plane 1 walking up to Arrav under a blue tint (script 948 0,0,5461,180,110); Zemouregal
 *   (12616, spotanim 2655, seq 9880, jingle 304) appears on Arrav's tile as Arrav fades (seq
 *   10136) and leaves the same way (seq 9881).
 * - The army's end (4216-4284): a copy of the invaded palace (13x13 chunks from chunk 484,612)
 *   under the red tint. Dimintheis, the freed monk and the queen each shout a line the player
 *   cannot continue while chain lightning (locs 50108-50111) takes the zombies around them;
 *   Zemouregal and Sharathteerk's six lines at the broken wall are click-to-continue.
 *
 * Ours: the wandering zombies' wander radius; an attack on a zombie in the ranks is refused
 * (live hides its options, which this engine cannot do for one NPC); a scene cut short by a
 * logout plays again from its balcony, gate, forge or Dimintheis.
 */

const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const DATA = require("../data/defender-of-varrock-scenes.json");

const BASE_SCENE = "defender-of-varrock-base";
const EXIT_ATTRIBUTE = "defender-of-varrock:scene-exit";
const OVERLAY_UID = (161 << 16) | 1;
const FADE_INTERFACE = 174;
const FADE_SCRIPT = 948;
/** Ours: how far a wandering zombie strays from its recorded tile. */
const ZOMBIE_WANDER = 4;

function createScenes(api, ctx) {
  const {
    ActionDialogue, Animation, DialogueChainBuilder, Direction, Graphic, Item, Location, NpcDialogue, ObjectManager, PlayerDialogue,
  } = api.core;
  const cache = api.core.CacheDefinitions;
  const { loadTranscripts } = require("../QuestRuntime");
  /** The cutscene a player is in: { kind, scene, cast, words, done }. */
  const playing = new Map();
  const Scenes = createQuestScenes(api, { onEnd: ended, recoveryAttribute: EXIT_ATTRIBUTE });
  const FACING = {
    north: Direction.NORTH, east: Direction.EAST, south: Direction.SOUTH, west: Direction.WEST,
    "north-east": Direction.NORTH_EAST, "south-east": Direction.SOUTH_EAST,
  };

  // ------------------------------------------------------------------ shared pieces

  function words(variant, count) {
    const steps = (loadTranscripts(api)?.[ctx.PAGE]?.variants?.[variant] ?? [])
      .filter((step) => typeof step.player === "string" || step.type === "line");
    if (steps.length < count) throw new Error(`${ctx.PAGE}: the "${variant}" transcript has ${steps.length} lines, the recording ${count}`);
    return steps;
  }

  function closeChat(player) {
    const sender = player.getPacketSender();
    const open = sender.getChatboxGroupId?.() ?? -1;
    if (open >= 0) sender.closeInterface(open);
    player.getDialogueManager().reset();
  }

  function overlay(player, args) {
    player.getPacketSender().sendSubInterface(OVERLAY_UID, FADE_INTERFACE, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
  }

  function sceneVars(player, on) {
    const sender = player.getPacketSender();
    for (const [name, value] of DATA.cutsceneVarbits) sender.sendVarbit(cache.getVarbitId(name), on ? value : 0);
    for (const [name, value] of DATA.cutsceneVarps) sender.sendConfig(cache.getVarpId(name), on ? value : 0);
  }

  const CUTSCENE_VIEW_DISTANCE = 32;

  function cutsceneState(player, on) {
    Scenes.controls(player, on, on);
    sceneVars(player, on);
    // The finale's first cut has Dimintheis 23 tiles from the held player (3917,4928 against
    // 3920,4951), past the usual 15, so a cutscene sees NPCs further out.
    player.setNpcViewDistance?.(on ? CUTSCENE_VIEW_DISTANCE : null);
    if (on) Scenes.hideTabs(player);
    else {
      Scenes.restoreTabs(player);
      player.getPacketSender().sendCameraReset();
    }
  }

  function song(player, track) {
    const session = player.getSession?.();
    if (typeof session?.setCurrentMusicTrack === "function") session.setCurrentMusicTrack(track);
    else player.getPacketSender().sendSong(track);
  }

  function live(player, state) {
    return playing.get(player) === state;
  }

  /** Runs `action` after `ticks` on the scene's clock (the player's own before a copy exists), if the cutscene is still on. */
  function at(player, state, ticks, action) {
    const act = () => { if (live(player, state)) action(); };
    if (ticks <= 0) act();
    else Scenes.later(state.scene ?? player, ticks, act);
  }

  function entry(state, index) {
    const step = state.words[index];
    const [head, anim] = state.heads[index];
    return typeof step.player === "string" ? new PlayerDialogue(0, step.player, anim) : new NpcDialogue(0, head, step.text, step.speaker, anim);
  }

  /** One click-to-continue line; continuing it closes the chat and runs `next`. */
  function line(player, state, index, next) {
    const chain = new DialogueChainBuilder();
    chain.add(entry(state, index));
    chain.add(new ActionDialogue(1, { execute: () => {
      if (!live(player, state)) return;
      closeChat(player);
      next();
    } }, true));
    player.getDialogueManager().startDialogues(chain);
  }

  /** Lines `from`..`to` one after the other; `hooks[index]` = { shown, continued } run around a line. */
  function lines(player, state, from, to, hooks, done) {
    if (from > to) return done();
    hooks[from]?.shown?.();
    line(player, state, from, () => {
      const wait = hooks[from]?.continued?.() ?? 0;
      at(player, state, wait, () => lines(player, state, from + 1, to, hooks, done));
    });
  }

  /** A line the player cannot continue (the army's end: tick 4221 sends it with an empty continue). */
  function heldLine(player, state, index) {
    const shown = entry(state, index);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => shown.sendHeld(player) }, true)
    ));
  }

  function actor(state, key, { id, at: [x, y, z = 0], facing }) {
    const npc = Scenes.actor(state.scene, id, [x, y, z], null, { direction: FACING[facing]?.getId?.() });
    if (!npc) return null;
    // Every step is a recorded tile, whatever our collision makes of a three-tile Mahjarrat.
    npc.setScriptedMovement?.(true);
    npc.setFlag?.("movement:walk-through-entities");
    npc.setFlag?.("movement:flying", true);
    npc.__dovCast = true;
    state.cast[key] = npc;
    return npc;
  }

  function drop(state, key) {
    const npc = state.cast[key];
    delete state.cast[key];
    if (npc) Scenes.removeActor(state.scene, npc);
  }

  function walk(npc, ...tiles) {
    for (const [x, y] of tiles) Scenes.walk(npc, [x, y, npc.getLocation().getZ()]);
  }

  function begin(player, kind, variant, heads) {
    const state = { kind, scene: Scenes.get(player), cast: {}, words: words(variant, heads.length), heads, done: false };
    playing.set(player, state);
    // Elias's follower gives way to the scene's own Elias (elias_white_vis 2, tick 453).
    ctx.beforeScene(player);
    closeChat(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    player.setUntargetable(true);
    player.getCombat?.()?.clearInteraction?.();
    return state;
  }

  // ------------------------------------------------------------------ the base

  function baseScene(player) {
    const scene = Scenes.get(player);
    return scene?.name === BASE_SCENE ? scene : null;
  }

  function inBase(player) {
    return !!baseScene(player);
  }

  /** The real-map tile a location in the player's copy stands for (the location itself outside one). */
  function source(player, location = player.getLocation()) {
    return Scenes.toSource(player, location);
  }

  function spawnZombie(scene, spec, formation) {
    const [id, x, y] = spec;
    const npc = Scenes.actor(scene, id, [x, y, 0], formation ? [x, y - 1] : null, { wanderRadius: formation ? 0 : ZOMBIE_WANDER });
    if (!npc) return;
    if (formation) npc.__dovFormation = true;
    else npc.__dovZombie = spec;
  }

  /** Who stands below the balconies depends on how far the quest is (ticks 429, 554, 1649, 2019). */
  function castBase(player, scene) {
    const state = scene.dov;
    for (const npc of state.named.splice(0)) Scenes.removeActor(scene, npc);
    const stage = ctx.stageOf(player);
    const add = (id, [x, y, facing]) => {
      const npc = Scenes.actor(scene, id, [x, y, 0], null, { direction: FACING[facing].getId() });
      if (!npc) return;
      npc.__dovCast = true;
      state.named.push(npc);
    };
    const B = DATA.base;
    if (stage < ctx.STAGE_FIRST_BOTTLES) add(B.sharathteerk.id, B.sharathteerk.early);
    else if (stage >= ctx.STAGE_SECOND_BOTTLES && stage < ctx.STAGE_PALACE) {
      add(B.zemouregal.id, B.zemouregal.late);
      add(B.sharathteerk.id, B.sharathteerk.late);
    }
  }

  /** A taken bottle is back four ticks later. */
  const BOTTLE_RESPAWN_TICKS = 4;

  /**
   * Takes the copy's bottles away for good. A respawned bottle is a new ground item, so they are
   * found by the copy they lie in, and none of them may respawn into a copy that has gone.
   */
  function clearBottles(dov) {
    const manager = api.getItemOnGroundManager?.();
    const lying = (api.getWorld?.()?.getItems?.() ?? []).filter((ground) => dov.area && ground.getPrivateArea?.() === dov.area);
    for (const ground of new Set([...dov.bottles, ...lying])) {
      ground.respawnTimer = -1;
      if (!ground.isPendingRemoval?.()) manager?.deregister?.(ground);
    }
  }

  function placeBottles(player, scene) {
    scene.dov.area = scene.area;
    const manager = api.getItemOnGroundManager?.();
    if (!manager) return;
    for (const [x, y] of DATA.base.bottles) {
      const ground = manager.registerLocation(player, new Item(ctx.BOTTLE_ITEM, 1), Scenes.tileFor(scene, [x, y, 0]));
      if (!ground) continue;
      ground.staticSpawn = true;
      ground.respawnTimer = BOTTLE_RESPAWN_TICKS;
      scene.dov.bottles.push(ground);
    }
  }

  /**
   * The player's copy of the base, at `tile` (a real-map tile; the ladder's foot by default).
   * Elias's follower is the quest's own: it is placed again by the caller once the copy is open.
   */
  function enterBase(player, tile = DATA.base.entry) {
    const B = DATA.base;
    const scene = Scenes.open(player, BASE_SCENE, B.bounds, {
      canTeleport: () => null,
      npcAggression: (_player, npc) => (npc?.__dovFormation || npc?.__dovCast || playing.has(player) ? false : null),
      canAttack: (attacker, target) => (attacker?.__dovFormation || target?.__dovFormation || target?.__dovCast ? false : null),
      multi: true,
      musicTrack: B.music,
    }, { instance: B.instance, at: tile, exit: B.exit });
    scene.dov = { named: [], bottles: [], mist: [] };
    const elias = Scenes.actor(scene, B.elias.id, B.elias.at, null);
    if (elias) elias.__dovCast = true;
    for (const spec of B.formation) spawnZombie(scene, spec, true);
    for (const spec of B.zombies) spawnZombie(scene, spec, false);
    castBase(player, scene);
    placeBottles(player, scene);
    return scene;
  }

  /** The ladder out of the copy: the scene ends and the caller climbs to the surface. */
  function leaveBase(player) {
    if (inBase(player)) Scenes.end(player, false);
  }

  /** An NPC the quest spawned itself (Elias following) joins the copy its owner stands in. */
  function adopt(player, npc) {
    baseScene(player)?.area?.add(npc);
  }

  /** A wandering zombie of the copy died: it is back forty ticks later (the Wiki's respawn time). */
  function zombieDied(npc) {
    const spec = npc?.__dovZombie;
    const scene = spec ? Scenes.get(npc.__questSceneOwner) : null;
    if (!scene || scene.name !== BASE_SCENE) return false;
    Scenes.later(scene, DATA.base.respawnTicks, () => spawnZombie(scene, spec, false));
    return true;
  }

  /** The red mist a dying zombie leaves (loc 50690, tick 1557), seen by the copy's owner only. */
  function mist(player, location, id) {
    const scene = baseScene(player);
    if (!scene) return null;
    const tile = source(player, location);
    const object = Scenes.loc(scene, { id, x: tile.getX(), y: tile.getY(), z: 0, type: 10, face: 3 });
    scene.dov.mist.push(object);
    return object;
  }

  function takeMist(player, object) {
    const list = baseScene(player)?.dov.mist;
    const index = list ? list.indexOf(object) : -1;
    if (index < 0) return false;
    list.splice(index, 1);
    ObjectManager.deregister(object, true);
    return true;
  }

  // ------------------------------------------------------------------ cutscenes in the base

  /** Two ticks after the fade out: the cutscene state, the player's tile and the view's own locs. */
  function stageBase(player, state, data) {
    cutsceneState(player, true);
    Scenes.place(player, data.stand);
    Scenes.face(player, data.faces);
    for (const loc of data.locs ?? []) state.locs.push(Scenes.loc(state.scene, loc, 0));
  }

  /** The end of a base cutscene: `finish` moves the quest with the fade out, the state goes two ticks later. */
  function closeBase(player, state, finish, faces) {
    finish(player);
    Scenes.fade(player, true);
    at(player, state, 2, () => {
      state.done = true;
      playing.delete(player);
      for (const key of Object.keys(state.cast)) drop(state, key);
      // What the copy itself has there (the first gate) is drawn again in its place.
      for (const object of state.locs.splice(0)) {
        const own = state.scene.area.getTemplateObject(object.getLocation(), object.getType());
        if (own) ObjectManager.replaceInPlace(object, own);
        else ObjectManager.deregister(object, true);
      }
      const last = state.kind === "balcony-2";
      if (!last) castBase(player, state.scene);
      closeChat(player);
      cutsceneState(player, false);
      if (faces) Scenes.face(player, faces);
      ctx.afterScene(player, state.kind);
      // Wiki: looking over the second balcony ends the instance. Behind the fade the copy goes
      // and the player stands on the real map's tile for the one they stood on.
      if (last) Scenes.end(player, false);
      Scenes.later(last ? player : state.scene, 2, () => Scenes.fade(player, false));
    });
  }

  function playBalcony1(player) {
    const scene = baseScene(player);
    if (!scene || playing.has(player)) return false;
    const D = DATA.balcony1;
    const state = begin(player, "balcony-1", ctx.V_BALCONY_1, D.lines);
    state.locs = [];
    const sharathteerk = () => scene.dov.named[0];
    Scenes.fade(player, true);
    at(player, state, 2, () => {
      stageBase(player, state, D);
      actor(state, "elias", D.elias);
      actor(state, "zemouregal", D.zemouregal);
      actor(state, "arrav", D.arrav);
    });
    at(player, state, 3, () => Scenes.camera(player, D.camera.move, D.camera.look));
    at(player, state, 4, () => {
      Scenes.fade(player, false);
      walk(state.cast.zemouregal, ...D.zemouregal.walk);
    });
    // 462: he turns to Sharathteerk, two ticks before the first line.
    at(player, state, 11, () => sharathteerk() && Scenes.face(state.cast.zemouregal, sharathteerk().getLocation()));
    at(player, state, 13, () => lines(player, state, 0, 13, {
      // 501-506: Arrav walks up and both Mahjarrat turn to him before "Is that...?".
      5: { continued: () => {
        walk(state.cast.arrav, D.arrav.walk);
        at(player, state, 1, () => {
          const to = Scenes.tileFor(state.scene, [D.arrav.walk[0], D.arrav.walk[1], 0]);
          if (sharathteerk()) Scenes.face(sharathteerk(), to);
          Scenes.face(state.cast.zemouregal, to);
        });
        return 5;
      } },
      9: { shown: () => Scenes.camera(player, D.eliasCamera.move, D.eliasCamera.look) },
      10: { shown: () => Scenes.face(player, D.elias.at) },
      11: { shown: () => Scenes.face(state.cast.elias, player.getLocation()) },
    }, () => closeBase(player, state, ctx.finishBalcony1, D.elias.at)));
    return true;
  }

  function playArrav(player) {
    const scene = baseScene(player);
    if (!scene || playing.has(player)) return false;
    const D = DATA.arrav;
    const state = begin(player, "arrav", ctx.V_ARRAV, D.lines);
    state.locs = [];
    Scenes.fade(player, true);
    at(player, state, 2, () => {
      ctx.startArrav(player);
      stageBase(player, state, D);
      actor(state, "arrav", D.arrav);
    });
    at(player, state, 3, () => Scenes.camera(player, D.camera.move, D.camera.look));
    at(player, state, 4, () => {
      Scenes.fade(player, false);
      walk(state.cast.arrav, D.arrav.walk);
    });
    at(player, state, 9, () => lines(player, state, 0, 7, {}, () => {
      walk(state.cast.arrav, ...D.arrav.leave);
      at(player, state, 2, () => closeBase(player, state, ctx.finishArrav, D.endFaces));
    }));
    return true;
  }

  function playBalcony2(player) {
    const scene = baseScene(player);
    if (!scene || playing.has(player)) return false;
    const D = DATA.balcony2;
    const state = begin(player, "balcony-2", ctx.V_BALCONY_2, D.lines);
    state.locs = [];
    Scenes.fade(player, true);
    at(player, state, 2, () => stageBase(player, state, D));
    at(player, state, 3, () => Scenes.camera(player, D.camera.move, D.camera.look));
    at(player, state, 4, () => Scenes.fade(player, false));
    at(player, state, 6, () => lines(player, state, 0, 8, {
      7: { shown: () => song(player, D.silence) },
      8: { shown: () => song(player, DATA.base.music) },
    }, () => closeBase(player, state, ctx.finishBalcony2, null)));
    return true;
  }

  // ------------------------------------------------------------------ the Dream Theatre

  function playDream(player) {
    if (playing.has(player)) return false;
    const D = DATA.dream;
    const state = begin(player, "dream", ctx.V_DREAM, D.lines);
    state.scene = null;
    Scenes.fade(player, true);
    at(player, state, 2, () => {
      state.scene = Scenes.open(player, "defender-of-varrock-dream", D.bounds, { musicTrack: D.music }, { instance: D.instance, at: D.stand, exit: D.exit });
      cutsceneState(player, true);
      Scenes.face(player, [D.stand[0], D.stand[1] + 1]);
      actor(state, "arrav", D.arrav);
      at(player, state, 2, () => {
        // 3063-3070: the player walks up to Arrav; clicks are refused all the while (holdSceneClicks).
        Scenes.camera(player, D.camera.move, D.camera.look);
        player.setWalkOnly?.("defender-of-varrock:dream", true);
        player.getMovementQueue().setBlockMovement(false);
        Scenes.walk(player, D.walk);
      });
      at(player, state, 10, () => {
        player.setWalkOnly?.("defender-of-varrock:dream", false);
        player.getMovementQueue().reset().setBlockMovement(true);
      });
      at(player, state, 3, () => overlay(player, D.tint.in));
      at(player, state, 10, () => lines(player, state, 0, 12, {
        // 3116-3118: Arrav fades and Zemouregal stands in his place two ticks before he speaks.
        10: { continued: () => {
          const Z = D.zemouregal;
          state.cast.arrav?.performAnimation(new Animation(D.arrav.vanish));
          const zemouregal = actor(state, "zemouregal", { id: Z.id, at: Z.at, facing: "south" });
          if (zemouregal) {
            Scenes.face(zemouregal, Z.faces);
            zemouregal.performGraphic(new Graphic(Z.spotanim));
            zemouregal.performAnimation(new Animation(Z.appear));
          }
          song(player, D.silence);
          player.getPacketSender().sendJingle(D.jingle).sendSound(Z.appearSound, 1, 0);
          // Silence, the jingle and this song in one tick (rsprox 226/1636 t3492): the client plays it as the jingle ends.
          song(player, D.zemouregalMusic);
          at(player, state, 2, () => {
            drop(state, "arrav");
            zemouregal?.setNpcTransformationId?.(Z.active);
          });
          return 2;
        } },
      }, () => {
        const Z = D.zemouregal;
        state.cast.zemouregal?.performGraphic(new Graphic(Z.spotanim));
        state.cast.zemouregal?.performAnimation(new Animation(Z.leave));
        player.getPacketSender().sendSound(Z.leaveSound, 1, 0);
        at(player, state, 2, () => drop(state, "zemouregal"));
        at(player, state, 3, () => {
          ctx.finishDream(player);
          overlay(player, D.tint.out);
        });
        at(player, state, 5, () => leave(player, state, D.exit, null, 2, 2, () => ctx.afterScene(player, "dream")));
      }));
    });
    return true;
  }

  // ------------------------------------------------------------------ the army's end

  function shout(npc, text) {
    npc?.forceChat?.(text);
  }

  function playFinale(player) {
    if (playing.has(player)) return false;
    const D = DATA.finale;
    const state = begin(player, "finale", ctx.V_ARMY, D.lines);
    state.scene = null;
    Scenes.fade(player, true);
    at(player, state, 2, () => {
      state.scene = Scenes.open(player, "defender-of-varrock-finale", D.bounds, { musicTrack: D.music }, { instance: D.instance, at: D.stand, exit: D.earlyExit });
      const scene = state.scene;
      cutsceneState(player, true);
      for (const loc of D.locs) Scenes.loc(scene, loc, 0);
      const dimintheis = actor(state, "dimintheis", D.dimintheis);
      const sender = player.getPacketSender();
      const text = (index) => state.words[index].text;

      D.cuts.forEach((cut, index) => {
        at(player, state, cut.tick, () => {
          cut.zombies.forEach(([id, x, y, facing], n) => actor(state, `zombie-${index}-${n}`, { id, at: [x, y, 0], facing }));
          for (const loc of cut.lightning) Scenes.loc(scene, { ...loc, type: 10 }, 0);
          if (cut.hold) Scenes.hold(player);
        });
        at(player, state, cut.cameraTick ?? cut.tick, () => Scenes.camera(player, cut.camera.move, cut.camera.look));
        at(player, state, cut.strike, () => sender.sendSound(D.lightningSound, 1, 20));
        at(player, state, cut.strike + 1, () => { for (const [id, delay] of [...D.deathSounds, ...(cut.moreDeathSounds ?? [])]) sender.sendSound(id, 1, delay); });
        at(player, state, cut.zombiesGone, () => cut.zombies.forEach((_spec, n) => drop(state, `zombie-${index}-${n}`)));
      });

      // 4218-4224: the red tint, Dimintheis walks up and raises the shield.
      at(player, state, 2, () => {
        overlay(player, D.tint.in);
        walk(dimintheis, D.dimintheis.walk);
      });
      at(player, state, 5, () => {
        shout(dimintheis, text(0));
        dimintheis?.performAnimation(new Animation(D.dimintheis.anim));
        heldLine(player, state, 0);
      });
      at(player, state, 8, () => shout(dimintheis, text(0)));
      // 4227-4241: the monk.
      at(player, state, 11, () => actor(state, "monk", D.monk));
      at(player, state, 13, () => state.cast.monk?.performAnimation(new Animation(D.monk.anim)));
      at(player, state, 14, () => { shout(state.cast.monk, text(1)); heldLine(player, state, 1); });
      at(player, state, 17, () => shout(state.cast.monk, text(1)));
      at(player, state, 22, () => { shout(state.cast.monk, text(2)); heldLine(player, state, 2); });
      at(player, state, 25, () => shout(state.cast.monk, text(2)));
      // 4236 and 4250: the chat goes blank before the next cut, as at 4227.
      at(player, state, 20, () => Scenes.hold(player));
      // 4240-4247: the queen.
      at(player, state, 24, () => actor(state, "ellamaria", D.ellamaria));
      at(player, state, 26, () => state.cast.ellamaria?.performAnimation(new Animation(D.ellamaria.anim)));
      at(player, state, 28, () => { shout(state.cast.ellamaria, text(3)); heldLine(player, state, 3); });
      at(player, state, 31, () => shout(state.cast.ellamaria, text(3)));
      // 4250-4258: the broken wall.
      at(player, state, 34, () => {
        Scenes.hold(player);
        actor(state, "zemouregal", D.zemouregal);
        actor(state, "sharathteerk", D.sharathteerk);
      });
      at(player, state, 38, () => walk(state.cast.sharathteerk, D.sharathteerk.walk));
      at(player, state, 39, () => {
        Scenes.place(player, D.wallStand);
        for (const loc of D.wallLocs) Scenes.loc(scene, loc, 0);
        Scenes.camera(player, D.wallCamera.move, D.wallCamera.look);
      });
      at(player, state, 41, () => Scenes.face(state.cast.zemouregal, D.zemouregal.faces));
      at(player, state, 42, () => lines(player, state, 4, 9, {
        9: { shown: () => song(player, D.silence) },
      }, () => {
        at(player, state, 1, () => walk(state.cast.zemouregal, D.zemouregal.leave));
        at(player, state, 2, () => {
          Scenes.face(state.cast.sharathteerk, D.sharathteerk.faces);
          ctx.finishFinale(player);
          overlay(player, D.tint.out);
        });
        at(player, state, 4, () => leave(player, state, D.exit, D.exitFaces, 3, 2, () => ctx.afterScene(player, "finale")));
      }));
    });
    return true;
  }

  /**
   * Out of a copy behind the fade: the real tile, the cutscene state off, the fade in `fadeIn`
   * ticks later and `then` (the conversation that follows) once it has cleared, `clear` ticks on.
   */
  function leave(player, state, exit, faces, fadeIn, clear, then) {
    state.done = true;
    playing.delete(player);
    Scenes.end(player, false, { release: false });
    player.moveTo(new Location(...exit));
    closeChat(player);
    cutsceneState(player, false);
    if (faces) player.setPositionToFace(new Location(faces[0], faces[1], exit[2]));
    Scenes.later(player, fadeIn, () => {
      overlay(player, [0, 0, 0, 255, 50]);
      Scenes.later(player, clear, () => {
        Scenes.closeFade(player);
        then();
      });
    });
  }

  // ------------------------------------------------------------------ ends that were not the script's

  /** A scene ended some other way (a logout, a death, a teleport out of the base): nothing of it keeps running. */
  function ended(player, scene, logout) {
    if (scene.dov) {
      // Twice: a bottle taken in the copy's last ticks is put back by its respawn task after the copy has gone.
      const { CountdownTask, TaskManager } = api.core;
      clearBottles(scene.dov);
      if (CountdownTask && TaskManager) TaskManager.submit(new CountdownTask(scene.dov, BOTTLE_RESPAWN_TICKS + 1, () => clearBottles(scene.dov)));
    }
    const state = playing.get(player);
    if (state && !state.done) {
      playing.delete(player);
      player.setWalkOnly?.("defender-of-varrock:dream", false);
      Scenes.cancel(player);
      if (!logout) {
        closeChat(player);
        cutsceneState(player, false);
        Scenes.closeFade(player);
        // `leftArea`: the player was taken out of the copy (a death's respawn) and stays there.
        if (scene.name !== BASE_SCENE && scene.exit && !scene.leftArea) player.moveTo(new Location(...scene.exit));
      }
    }
    if (scene.name === BASE_SCENE) ctx.leftBase(player, logout);
  }

  function loggedOut({ player }) {
    const state = playing.get(player);
    if (!state || Scenes.get(player)) return; // inside a copy the scene's own end handles it
    playing.delete(player);
    Scenes.cancel(player);
  }

  api.onPlayerLogout(loggedOut);
  // A cutscene moves on from the continue of its own lines, so no other click closes one.
  holdSceneClicks(api, (player) => playing.has(player));

  return {
    DATA, enterBase, leaveBase, inBase, source, adopt, zombieDied, mist, takeMist, castBase,
    playBalcony1, playArrav, playBalcony2, playDream, playFinale,
    inCutscene: (player) => playing.has(player),
    later: Scenes.later,
    fade: Scenes.fade,
    closeFade: Scenes.closeFade,
  };
}

module.exports = { createScenes };
