"use strict";

/**
 * A Ruff Situation's scenes: the first puppy, the outlaws, the third puppy and the shelter, and the dark the goblins leave in.
 * The ticks, tiles, camera, sounds and animations are the two recordings' (docs/quests/a-ruff-situation/README.md).
 *
 * A scene holds its player until it lets them go. A death, a teleport, any other move, a logout, or another chatbox or window
 * over its own ends it there (`breakOff`), with nothing of it left on the player and the quest where it can be taken up again.
 * Ours: no public recording leaves a scene of this quest while it holds the player.
 */
const { onTheWay } = require("../../world/Landing");
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");

const BUSY_VARBIT = 12393;
/** What a scene sets of the player's view and area sounds beside cutscene_status, and puts back. */
const FOV_CLAMP_VARBIT = 4606, DRAW_DISTANCE_VARBIT = 18141, ROOFTOPS_VARBIT = 17775;
const AREA_SOUNDS_OVERRIDE_VARP = 5588, AREA_SOUNDS_VOLUME_VARP = 5589, SCENE_AREA_SOUNDS = 25;
const RECORDED_RATES = { rate: 232, rate2: 100 };
const SLOW_RATES = { rate: 3, rate2: 30 };
const EASE_OUT = "ease_out_cubic", EASE_BOTH = "ease_in_out_sine";

const ACTOR = {
  DOG: 16530, PUPPIES: [16531, 16532, 16533], PICKLENOSE: 16534, OUTLAW: 16535, SECOND_OUTLAW: 16536, TALIA: 16537, CHASE: 16538, GUARD: 16539,
};
/** Her head as she barks in the first scene. */
const BARKING_HEAD = 614;
const ANIMATION = { PICK_UP: 827, SNIFF: 4774, BARK: 4776, GOBLIN_SCARED: 6183, PUPPY_HOP: 6562 };
/** The dogs' synths, as the recordings pair them with what is said. */
const SYNTH = {
  GROWL: 12127, BARK_BARK: 12123, WOOF_WOOF: 12124, YELP: 12136, FAR_YELP: 12132, YIP: 12131, YOP: 12135, YAP: 12126,
  ARF: 12120, ARF_LOW: 12122, WOOF: 12117, WHINE: 12128,
};

/**
 * Each scene: its box, where its player stands in it and comes out of it (and walks to then), and the ticks from its first
 * (dark) one: the player moved, the actors there, the camera, the light and the first line.
 */
const SCENES = {
  first: { bounds: [[3120, 3165, 3435, 3470, 0]], at: [3148, 3455, 0], out: [3149, 3456, 0], moved: 2, placed: 2, camera: 3, light: 5, talk: 6, variant: "cutscene",
    view: [[3152, 3451, 400], [3148, 3456, 250]],
    cast: { dog: [ACTOR.DOG, [3148, 3456], [3147, 3456]], goblin: [ACTOR.PICKLENOSE, [3136, 3449], [3136, 3448]], puppy: [ACTOR.PUPPIES[0], [3136, 3450], [3136, 3451]] } },
  outlaws: { roofs: 1, bounds: [[3115, 3155, 3455, 3490, 0]], at: [3136, 3465, 0], moved: 2, placed: 3, camera: 3, light: 5, talk: 6, variant: "looking-for-the-third-puppy-cutscene",
    view: [[3132, 3470, 600], [3137, 3476, 600]], unlock: true,
    cast: { dog: [ACTOR.DOG, [3136, 3464], [3136, 3465]], puppy: [ACTOR.PUPPIES[2], [3137, 3476], [3136, 3476]],
      outlaw: [ACTOR.OUTLAW, [3134, 3475], [3137, 3476]], second: [ACTOR.SECOND_OUTLAW, [3134, 3477], [3137, 3476]] } },
  rescue: { bounds: [[3115, 3155, 3455, 3490, 0]], at: [3136, 3475, 0], out: [3136, 3475, 0], onTo: [3136, 3476], moved: 2, placed: 2, camera: 2, light: 2, talk: 3,
    variant: "looking-for-the-third-puppy-after-killing-the-outlaws", view: [[3131, 3476, 500], [3137, 3476, 600]],
    cast: { dog: [ACTOR.DOG, [3136, 3477], [3137, 3476]], puppy: [ACTOR.PUPPIES[2], [3137, 3476], [3136, 3476]] } },
  shelter: { bounds: [[3020, 3055, 3440, 3475, 0]], at: [3041, 3458, 0], moved: 2, placed: 2, camera: 3, light: 5, talk: 7,
    variant: "looking-for-the-third-puppy-back-at-the-shelter", view: [[3044, 3461, 500], [3038, 3458, 350]],
    cast: { dog: [ACTOR.DOG, [3043, 3457], [3043, 3456]], chase: [ACTOR.CHASE, [3037, 3457], [3038, 3458]], talia: [ACTOR.TALIA, [3037, 3458], [3038, 3458]] } },
};
/** Fixed fallback. Both map reports are at +2. Light is +2 in A and +3 in B, for an unknown reason. */
const RETURN_TO_LIGHT = 2, LIGHT_TO_SCROLL = 2;
const GOBLINS_GONE = 4, GOBLINS_TALK = 6;
const FIGHT_FADE_CYCLES = 15;
/** The goblins' leaving: a dark with no place of its own. */
const GOBLINS = "goblins";
const PUPPY_CRIES = [["Yip!", SYNTH.YIP, [3039, 3460]], ["Yop!", SYNTH.YOP, [3038, 3460]], ["Yap yap!", SYNTH.YAP, [3037, 3460]]];

/**
 * `talk`: the quest's talks. `on`: what the quest does at the scenes' own moments: `placed(player, name)` once the actors are there,
 * `broken(player, name, logout)` when it has lost its player, `takePuppy(player, index)` (false without room), `rescued(player, name)` with
 * the puppy in the pack, `outOf(player)` back on the real map, `next(player, name, there)` for the talk after (`there`: whether the player is still in its place), `fight(player)`,
 * `putDown(player, index)`, `finished(player)` at the last word, `complete(player)`, `goblinsGone(player)`; and
 * `steps(variant, steps)`, a variant's steps as recorded.
 */
module.exports = function createScenes(api, talk, on) {
  const { ActionDialogue, Animation, Bank, DialogueChainBuilder, Location, NpcDialogue, StatementDialogue, Task, TaskManager } = api.core;
  /** Player -> the scene that holds them. */
  const held = new WeakMap();
  const Quest = createQuestScenes(api, { ownHold: true, onEnd: (player, scene, logout) => { if (scene.left) breakOff(player, logout); } });
  const { later } = Quest;

  const synth = (player, id) => player.getPacketSender().sendSoundEffect(id, 1, 0);
  const animate = (mobile, id, delay = 0) => mobile?.performAnimation(new Animation(id, delay));
  const actor = (scene, name) => scene.cast.get(name);
  const face = (mobile, x, y) => mobile.forcePositionToFace(new Location(x, y, 0));
  const steps = (mobile, ...tiles) => tiles.forEach(([x, y]) => mobile?.getMovementQueue().addSteps(new Location(x, y, 0)));

  function fade(player, scene, out, cycles) {
    // mountSubInterface emits interface:opened synchronously, before it returns the new handle.
    scene.fade = undefined;
    scene.fade = Quest.fade(player, out, cycles);
  }

  /** Whether the chatbox is another's, or a window is over it. */
  function displaced(player, scene) {
    const sender = player.getPacketSender();
    const fade = scene.fade && sender.getSubInterfaceAt(scene.fade.targetUid);
    // A light expires on its own. A newer mount at the same target belongs to someone else.
    return (fade && fade !== scene.fade) || talk.covered(player) || (sender.getChatboxGroupId() >= 0 && !scene.owners.has(sender.getChatboxOwner()));
  }

  const lost = (player, scene) => !talk.settled(player) || !scene.here() || displaced(player, scene);

  /** Whether a scene has the player; one that has lost them ends here. */
  function holding(player) {
    const scene = held.get(player);
    if (!scene) return false;
    if (!lost(player, scene)) return true;
    breakOff(player);
    return false;
  }

  /** The scene's own hold on the player's movement; one that anything else takes afterwards is not the scene's to let go. */
  function claim(player, scene) {
    player.getMovementQueue().setBlockMovement(true);
    Quest.adopt(player);
    scene.hold = player.getMovementQueue().getBlockMovementGeneration();
  }

  // Some teleports never write busy. Keep the hold through the cast and release it at landing.
  const awaitingLanding = new WeakMap();
  function landed({ player }) {
    const writes = awaitingLanding.get(player);
    if (awaitingLanding.delete(player) && !held.has(player)) notBusy(player, writes);
  }

  function notBusy(player, writes) {
    const sender = player.getPacketSender();
    if (sender.getBusyWrites() !== writes) return;
    if (player.isTeleportingReturn()) {
      awaitingLanding.set(player, writes);
      return;
    }
    // A bank sets its interface before it opens and writes busy after.
    if (!sender.isBusyModal() && player.getInterfaceId() !== Bank.MAIN_INTERFACE_ID && sender.getVarbit(BUSY_VARBIT)) sender.sendVarbit(BUSY_VARBIT, 0);
  }

  function setView(player, on, roofs = 2) {
    player.getPacketSender().sendVarbit(ROOFTOPS_VARBIT, on ? roofs : 0).sendVarbit(FOV_CLAMP_VARBIT, on ? 3 : 0).sendVarbit(DRAW_DISTANCE_VARBIT, on ? 1 : 0)
      .sendConfig(AREA_SOUNDS_VOLUME_VARP, on ? SCENE_AREA_SOUNDS : 0).sendConfig(AREA_SOUNDS_OVERRIDE_VARP, on ? 1 : 0);
  }

  /** The scene's private area and everything that went with it, off. */
  function close(player, options) {
    if (!Quest.get(player)) return;
    setView(player, false);
    Quest.end(player, false, options);
  }

  /**
   * Everything the scene has on the player, off. A death or a teleport has taken a hold of its own by then, and keeps it; a
   * forced move has not.
   */
  function letGo(player, scene) {
    const own = player.getMovementQueue().getBlockMovementGeneration() === scene.hold, untargetable = player.isUntargetable();
    held.delete(player);
    if (Quest.get(player)) close(player);
    else Quest.controls(player, false);
    if (!own && untargetable) player.setUntargetable(true);
    notBusy(player, scene.busyWrites);
  }

  function breakOff(player, logout = false) {
    const scene = held.get(player);
    if (!scene) return;
    held.delete(player);
    TaskManager.cancelTasks(scene);
    if (scene.running !== undefined) player.setRunning(scene.running);
    talk.stop(player);
    closeBlank(player, scene);
    if (scene.fade) player.getPacketSender().closeSubInterfaceMount(scene.fade);
    setView(player, false); // also when the area has gone already, with a player taken out of it
    letGo(player, scene);
    on.broken(player, scene.name, logout);
  }

  /** The empty chatbox of the scene's dark moments. */
  function blank(player, scene) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => player.getPacketSender().withChatboxOwner(scene.owner, () => StatementDialogue.send(player, "", false)) }, true)), scene.owner);
  }

  /** Holds the player for a scene of `name`, in the dark from now on. `talking`: the owner of the talk it interrupts; any other chat goes. */
  function hold(player, name, talking) {
    const owner = Object.freeze({});
    const scene = { name, owner, owners: new Set([owner, ...(talking ? [talking] : [])]), cast: new Map(), here: onTheWay(player) };
    if (!talking) {
      talk.stop(player);
      blank(player, scene);
    }
    held.set(player, scene);
    player.getMovementQueue().reset();
    claim(player, scene);
    const sender = player.getPacketSender();
    sender.sendVarbit(BUSY_VARBIT, 1);
    scene.busyWrites = sender.getBusyWrites();
    fade(player, scene, true);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, scene, false); }
      execute() { if (held.get(player) !== scene || !holding(player)) this.stop(); }
    })());
    return scene;
  }

  function camera(player, move, look, options) {
    const sender = player.getPacketSender();
    if (move) sender.sendCameraMoveTo(...move, { heightRelative: false, ...options });
    if (look) sender.sendCameraLookAt(...look, { heightRelative: false, ...options });
  }

  function add(scene, player, name, [id, tile, faced]) {
    const npc = Quest.actor(Quest.get(player), id, [...tile, 0], faced);
    scene.cast.set(name, npc);
    return npc;
  }

  function moveTo(player, scene, tile) {
    player.moveTo(new Location(...tile));
    scene.here = onTheWay(player);
  }

  /** The scene's lines, from its own page. */
  function say(player, scene, variant) {
    const owner = talk.play(player, ACTOR.DOG, variant, { select: (steps) => on.steps(variant, steps), there: () => talk.settled(player) && scene.here() });
    if (owner) scene.owners.add(owner);
  }

  /** Begins a scene for a player who is free for it: no other window, line, box or menu is up. */
  function start(player, name) {
    if (held.has(player) || !talk.settled(player) || !talk.free(player)) return false;
    const plan = SCENES[name], scene = hold(player, name);
    later(scene, plan.moved, () => {
      moveTo(player, scene, plan.at);
      if (name === "shelter") player.forcePositionToFace(new Location(3040, 3458, 0));
      if (name === "first") player.forcePositionToFace(new Location(3147, 3455, 0));
      if (name === "rescue") face(player, 3137, 3476);
      if (name === "outlaws") player.forcePositionToFace(new Location(3135, 3465, 0));
    });
    later(scene, plan.placed, () => {
      Quest.open(player, `a-ruff-situation-${name}`, plan.bounds);
      Quest.controls(player, true, true);
      claim(player, scene);
      setView(player, true, plan.roofs);
      for (const [key, member] of Object.entries(plan.cast)) add(scene, player, key, member);
      on.placed(player, name);
    });
    later(scene, plan.camera, () => {
      if (plan.unlock) player.getPacketSender().sendCameraUnlock(false);
      camera(player, ...plan.view, RECORDED_RATES);
      if (name === "shelter") steps(actor(scene, "dog"), [3038, 3457]);
    });
    if (name === "shelter") later(scene, 4, () => stroll(player, scene, [3038, 3458]));
    later(scene, plan.light, () => fade(player, scene, false));
    later(scene, plan.talk, () => say(player, scene, plan.variant));
    return true;
  }

  /** The scene walks (or runs) its player to a tile. */
  function stroll(player, scene, tile, run = false) {
    const movement = player.getMovementQueue();
    const ticks = Math.ceil(Math.max(Math.abs(tile[0] - player.getLocation().getX()), Math.abs(tile[1] - player.getLocation().getY())) / (run ? 2 : 1));
    scene.running = player.isRunningReturn();
    player.setRunning(run);
    movement.setBlockMovement(false);
    scene.hold = movement.getBlockMovementGeneration();
    steps(player, tile);
    later(scene, ticks + 1, () => {
      claim(player, scene);
      player.setRunning(scene.running);
      delete scene.running;
    });
  }

  /** Out of the scene's area to a tile of the real map, still in the dark and still held. */
  function returnTo(player, scene, tile) {
    close(player, { release: false });
    Quest.controls(player, false);
    claim(player, scene);
    player.getPacketSender().sendCameraUnlock(false).sendCameraReset();
    moveTo(player, scene, tile);
    scene.out = true;
  }

  /** Dark two ticks after the last thing in the scene, the real map two ticks on, then light with the next line. */
  function leave(player, scene) {
    const { out, onTo } = SCENES[scene.name], home = 4;
    later(scene, 2, () => {
      fade(player, scene, true);
      blank(player, scene);
    });
    later(scene, home, () => {
      returnTo(player, scene, out);
      if (scene.name === "first") player.forcePositionToFace(new Location(3148, 3456, 0));
      if (scene.name === "rescue") player.forcePositionToFace(new Location(3135, 3475, 0));
      on.outOf(player);
    });
    later(scene, home + RETURN_TO_LIGHT, () => {
      fade(player, scene, false);
      closeBlank(player, scene);
      letGo(player, scene);
      const same = onTheWay(player), tiles = [out, onTo ?? out].map(([x, y]) => new Location(x, y, 0));
      if (onTo) steps(player, onTo);
      on.next(player, scene.name, () => talk.settled(player) && same() && tiles.some((tile) => tile.equals(player.getLocation())));
    });
  }

  const closeBlank = (player, scene) => talk.close(player, scene.owner);

  /** "The player picks up the stray puppy.": down on the next tick, the puppy in the pack on the one after. */
  function pickUp(event, scene, index) {
    const { player } = event;
    event.wait = () => {
      if (scene.name === "first") face(player, 3148, 3456);
      else face(player, 3137, 3476);
      later(scene, 1, () => animate(player, ANIMATION.PICK_UP));
      later(scene, 2, () => {
        if (!on.takePuppy(player, index)) return breakOff(player);
        Quest.removeActor(Quest.get(player), actor(scene, "puppy"));
        on.rescued(player, scene.name);
        leave(player, scene);
      });
    };
  }

  /** A line that stays without its "Click here to continue" while the puppy and Picklenose come up the road. */
  function heldLine(player, scene, text) {
    const owner = player.getDialogueManager().getOwner();
    player.getPacketSender().withChatboxOwner(owner, () => new NpcDialogue(-1, ACTOR.DOG, text, "Stray dog", BARKING_HEAD).sendHeld(player));
  }

  const waits = (event, scene, ticks, run) => { event.wait = (resume) => { run(); later(scene, ticks, resume); }; };

  /** The page's own directions, played: true when the step is a scene's. */
  const DIRECTIONS = {
    // "A stray puppy appears."
    FcFo5X: ({ player }, scene) => [7, () => {
      animate(actor(scene, "dog"), ANIMATION.SNIFF);
      camera(player, [3152, 3454, 400], [3145, 3456, 380], SLOW_RATES);
      synth(player, SYNTH.BARK_BARK);
      heldLine(player, scene, "Bark bark.");
      later(scene, 2, () => face(player, 3147, 3455));
      steps(actor(scene, "puppy"), [3136, 3455], [3137, 3456]);
    }],
    // "The stray puppy approaches its mother, followed by a goblin."
    "0JYuUr": ({ player }, scene) => [14, () => {
      const puppy = actor(scene, "puppy"), goblin = actor(scene, "goblin"), dog = actor(scene, "dog");
      puppy.forceChat("Yelp!");
      synth(player, SYNTH.FAR_YELP);
      synth(player, SYNTH.WOOF_WOOF);
      heldLine(player, scene, "Woof woof!");
      steps(puppy, [3147, 3456]);
      steps(goblin, [3136, 3455], [3137, 3456]);
      later(scene, 6, () => goblin.forceChat("Get back 'ere!"));
      later(scene, 8, () => {
        dog.forceChat("Grrrr");
        animate(dog, ANIMATION.SNIFF, 30);
        synth(player, SYNTH.GROWL);
      });
      later(scene, 9, () => steps(goblin, [3141, 3456]));
    }],
    // "The goblin runs away."
    "9rWUTo": (_, scene) => [2, () => steps(actor(scene, "goblin"), [3140, 3456], [3137, 3453], [3137, 3449], [3136, 3448])],
    // "The outlaws approach the stray puppy.", and again.
    "WaE4-O": ({ player }, scene) => [1, () => approach(player, scene, 3135, [3129, 3476, 450], 60)],
    VHbybd: ({ player }, scene) => [1, () => approach(player, scene, 3136, [3131, 3476, 500], 90)],
    // "The player and stray dog run in."
    SwYquA: ({ player }, scene) => [7, () => {
      camera(player, [3130, 3481, 700], null, { cycles: 90, easing: EASE_OUT, ignoreTerrain: true });
      camera(player, null, [3136, 3469, 300], { cycles: 150, easing: EASE_OUT, trackTarget: false });
      steps(actor(scene, "dog"), [3136, 3470], [3135, 3471]);
      for (const key of ["outlaw", "second", "puppy"]) face(actor(scene, key), 3136, 3465);
      stroll(player, scene, [3136, 3471], true);
    }],
    // "The player places the three stray puppies down on the ground."
    "9JXyoS": ({ player }, scene) => [7, () => {
      camera(player, [3044, 3455, 480], [3038, 3459, 330], RECORDED_RATES);
      later(scene, 1, () => stroll(player, scene, [3038, 3459]));
      PUPPY_CRIES.forEach(([cry, id, tile], index) => {
        later(scene, 1 + index * 2, () => animate(player, ANIMATION.PICK_UP));
        later(scene, 2 + index * 2, () => {
          on.putDown(player, index);
          add(scene, player, `puppy-${index}`, [ACTOR.PUPPIES[index], tile, [3038, 3459]]);
        });
        later(scene, index === 2 ? 6 : 3 + index * 2, () => {
          actor(scene, `puppy-${index}`)?.forceChat(cry);
          synth(player, id);
        });
      });
    }],
    // "The stray dog begins to leave."
    Darl0H: (_, scene) => [4, () => steps(actor(scene, "dog"), [3041, 3457])],
    // "The guard who the stray dog was barking at earlier walks in."
    XTGJ4B: ({ player }, scene) => [3, () => {
      const guard = add(scene, player, "guard", [ACTOR.GUARD, [3045, 3454], [3044, 3455]]);
      later(scene, 1, () => steps(guard, [3042, 3457]));
    }],
  };
  const PICK_UPS = { sZmmAX: 0, "61xr7U": 2 };

  function approach(player, scene, x, eye, cycles) {
    camera(player, eye, null, { cycles, easing: EASE_OUT, ignoreTerrain: true });
    steps(actor(scene, "outlaw"), [x, 3475]);
    steps(actor(scene, "second"), [x, 3477]);
    later(scene, 1, () => {
      for (const key of ["outlaw", "second"]) face(actor(scene, key), 3137, 3476);
    });
  }

  /** What comes with a line as it shows (`with`), or once it is continued (`then`), with the ticks the chat stays closed after. */
  const CUES = {
    first: {
      "Grrrrr...": { with: ({ player }) => { face(player, 3148, 3456); synth(player, SYNTH.GROWL); } },
      "Hey, is that one of your puppies?": { with: ({ player }, scene) => { face(actor(scene, "puppy"), 3148, 3456); actor(scene, "puppy").forceChat("Yelp!"); synth(player, SYNTH.YELP); } },
      "Uh oh! Big dog!": { with: ({ player }, scene) => { face(player, 3141, 3456); animate(actor(scene, "goblin"), ANIMATION.GOBLIN_SCARED); } },
      "Picklenose think Picklenose go now.": { with: ({ player }) => face(player, 3141, 3456) },
      "Yes of course, let's get you out of danger first, little guy.": { with: ({ player }) => face(player, 3148, 3456) },
      "Hang on, get back here!": { pause: 2, then: ({ player }, scene) => yip(player, actor(scene, "puppy"), true) },
    },
    outlaws: {
      "Look what we got 'ere.": { with: ({ player }) => {
        face(player, 3134, 3475);
        camera(player, [3128, 3476, 400], null, { cycles: 210, easing: EASE_BOTH, ignoreTerrain: true });
      } },
      "A little mangy mutt. Can we keep 'em?": { with: ({ player }) => face(player, 3134, 3477) },
      "For now, but don't get too attached. Heard tale some folk down in Morytania buy 'em when they're fully grown.": { with: ({ player }) => face(player, 3135, 3475) },
      "What do they use 'em for?": { with: ({ player }) => face(player, 3135, 3477) },
      "Not for us to know. All I care about is the runes they'll give us.": { with: ({ player }) => face(player, 3136, 3475) },
      "Runes? We can sell them for a good bit of coin.": { with: ({ player }) => face(player, 3136, 3477) },
      "Grrr!": { with: ({ player }, scene) => { face(actor(scene, "dog"), 3136, 3475); animate(actor(scene, "dog"), ANIMATION.BARK, 25); synth(player, SYNTH.GROWL); } },
      "Who are you?": { with: ({ player }) => face(player, 3136, 3475) },
      "We're here to save that puppy.": { with: (_, scene) => {
        steps(actor(scene, "second"), [3135, 3476], [3135, 3475]);
        later(scene, 2, () => face(actor(scene, "second"), 3136, 3471));
      } },
      "We found 'em first. They're ours.": { with: ({ player }) => face(player, 3135, 3475) },
      "You'll 'av to take 'em from us.": { with: ({ player }) => face(player, 3136, 3475), then: ({ player }, scene) => toTheFight(player, scene) },
    },
    rescue: {
      "Are you okay, little guy? Did they hurt you?": { pause: 2, then: ({ player }, scene) => yip(player, actor(scene, "puppy"), false) },
    },
    shelter: {
      "Arf!": { with: ({ player }) => synth(player, SYNTH.ARF) },
      "Wonderful, you will all be happy and safe here!": { pause: 1, then: ({ player }) => camera(player, [3034, 3450, 400], [3039, 3458, 350], RECORDED_RATES) },
      "Arf arf.": { with: ({ player }, scene) => { animate(actor(scene, "dog"), ANIMATION.SNIFF); synth(player, SYNTH.ARF_LOW); } },
      "Woof!": { with: ({ player }, scene) => { animate(actor(scene, "dog"), ANIMATION.SNIFF); synth(player, SYNTH.WOOF); } },
      "Whine.": { with: ({ player }) => synth(player, SYNTH.WHINE) },
      "I don't think you'll be able to convince her, she's quite stubborn.": { with: (_, scene) => animate(actor(scene, "dog"), ANIMATION.SNIFF) },
      "Arf arf!": { with: ({ player }) => synth(player, SYNTH.WOOF_WOOF) },
      "Business is business.": { then: ({ player }, scene) => finish(player, scene) },
    },
  };

  function yip(player, puppy, hop) {
    puppy.forceChat("Yip yip!");
    if (hop) animate(puppy, ANIMATION.PUPPY_HOP);
    synth(player, SYNTH.YELP);
  }

  /** The outlaws' last word: dark, and two ticks later the fight, in the light of a shorter fade. */
  function toTheFight(player, scene) {
    fade(player, scene, true);
    blank(player, scene);
    later(scene, 2, () => {
      close(player);
      player.getPacketSender().sendCameraUnlock(false);
      fade(player, scene, false, FIGHT_FADE_CYCLES);
      closeBlank(player, scene);
      letGo(player, scene);
      player.forcePositionToFace(new Location(3136, 3472, 0));
      on.fight(player);
    });
  }

  /** Chase's last word: the client has the stage as it goes dark, the real shelter two ticks on, then light, and the scroll two ticks later. */
  function finish(player, scene) {
    const home = 2;
    fade(player, scene, true);
    blank(player, scene);
    on.finished(player);
    later(scene, home, () => {
      returnTo(player, scene, [3039, 3458, 0]);
      player.forcePositionToFace(new Location(3038, 3458, 0));
    });
    later(scene, home + RETURN_TO_LIGHT, () => fade(player, scene, false));
    later(scene, home + RETURN_TO_LIGHT + LIGHT_TO_SCROLL, () => {
      closeBlank(player, scene);
      if (scene.fade) player.getPacketSender().closeSubInterfaceMount(scene.fade);
      letGo(player, scene);
      on.complete(player);
    });
  }

  /** The goblins go in the dark: their tiles are empty four ticks in, and the talk goes on two ticks after that. */
  function goblinsLeave(event, eligible) {
    const { player } = event, owner = player.getDialogueManager().getOwner();
    event.wait = (resume) => {
      const scene = hold(player, GOBLINS, owner);
      function ready(gone) {
        if (held.get(player) !== scene || !holding(player)) return false;
        if (eligible(gone)) return true;
        breakOff(player);
        return false;
      }
      later(scene, GOBLINS_GONE, () => {
        if (!ready(false)) return;
        on.goblinsGone(player);
        fade(player, scene, false);
      });
      later(scene, GOBLINS_TALK, () => {
        if (!ready(true)) return;
        if (scene.fade) player.getPacketSender().closeSubInterfaceMount(scene.fade);
        letGo(player, scene);
        resume();
      });
    };
  }

  /** npc-dialogue:line of the quest's page: what the scene does with one of its lines. */
  function line(event) {
    const words = event.text;
    const scene = held.get(event.player);
    if (!scene) return;
    if (scene.name === "first" && ["Bark bark.", "Woof woof!"].includes(words)) event.skip = true; // heldLine shows them
    const cue = CUES[scene.name]?.[words];
    if (!cue) return;
    if (cue.with) event.before = () => cue.with(event, scene);
    if (cue.then) event.after = () => cue.then(event, scene);
    if (cue.pause) event.pauseTicks = cue.pause;
  }

  /** npc-dialogue:action of the quest's page: true when the step is a scene's direction. */
  function direct(event) {
    const scene = held.get(event.player);
    if (!scene) return false;
    if (Object.hasOwn(PICK_UPS, event.stepId)) {
      pickUp(event, scene, PICK_UPS[event.stepId]);
      return true;
    }
    if (!Object.hasOwn(DIRECTIONS, event.stepId)) return false;
    waits(event, scene, ...DIRECTIONS[event.stepId](event, scene));
    return true;
  }

  /** Whether a scene has the dog for itself: from its start until its player is back on the real map. */
  function hasDog(player) {
    const scene = held.get(player);
    return scene !== undefined && scene.name !== GOBLINS && !scene.out;
  }

  function check({ player }) {
    const scene = held.get(player);
    if (scene && displaced(player, scene)) breakOff(player);
  }

  /** A level gained as a scene begins is announced once it is over. */
  function holdLevelUp(request) {
    if (request.player && held.has(request.player)) request.hold = true;
  }

  // Only the recorded route, staging and landing tiles can resume automatically.
  // Anywhere else the player chooses when to return to the dog or Talia.
  const recoveryTiles = {
    first: [[3148, 3455], [3149, 3455], [3148, 3456]],
    outlaws: [[3136, 3465], [3136, 3466], [3136, 3467], [3136, 3469], [3136, 3471]],
    rescue: [[3136, 3475]],
    shelter: [[3038, 3455], [3041, 3458], [3040, 3458], [3039, 3458], [3038, 3458], [3038, 3459], [3136, 3475], [3136, 3476]],
  };
  function stranded(player, name) {
    return recoveryTiles[name].some(([x, y]) => player.getLocation().equals(new Location(x, y, 0)));
  }

  function interrupt(player) {
    breakOff(player);
  }

  function settleRuffScenes() {
    for (const player of api.core.World.getPlayers()) if (player && held.has(player)) interrupt(player);
  }

  function register() {
    holdSceneClicks(api, holding, interrupt);
    api.onServerShutdown(settleRuffScenes);
    api.onCustomEvent("teleport:landed", landed);
    api.onCustomEvent("interface:opened", check);
    api.onCustomEvent("player:input", check);
    api.onCustomEvent("skill-level-up:hold", holdLevelUp);
  }

  return { stranded, start, line, direct, goblinsLeave, breakOff, in: (player) => held.has(player), hasDog, register };
};
