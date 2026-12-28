"use strict";

const { landing } = require("../../world/Landing");
const { createQuestScenes } = require("../QuestScenes");
const { holdsHammer } = require("../../items/Hammers");

/**
 * Ivan's escort through Mort Myre (Sins of the Father): four Temple Trekking events, each in its
 * own copy of the Trekking map, with a short stop on the travel map between them.
 *
 * rsprox captures (docs/quests/sins-of-the-father.md): rsprox.net 102 and 1637, local 101499. All
 * three play the same four events in the same order, from the same templates and tiles.
 *
 * - Setting off (Ivan's "Then let us depart.", or "Yes." at a path): the message box "You escort
 *   Ivan through the swamp...", a swamp-green fade, three ticks later the travel map (interface 329
 *   over a one chunk copy), then the event's copy; its fade in and opening line a tick later.
 * - Ivan will not set off while a pet follows (SinsOfTheFather.Quest.js).
 * - Bog: cut the swamp tree three times, twist the short vines into a long one, throw it over the
 *   branch and swing across.
 * - Three nail beasts.
 * - The broken bridge: logs from the dead trees (or carried), an axe wielded or a hammer.
 * - Two vampyre juvinates. Each turns into mist and escapes a tick after a hit leaves it at 25% of
 *   its hitpoints or less, 0 included (1637 t2934 to t2935 and t2979 to t2980): "The vampyre
 *   transforms into a vaporous cloud and escapes.", its "Ha, ha, ha, time to disappear and
 *   rejuvenate!" in a chat head of the form it escapes in (chathap1) and mist 4435 (two tiles south
 *   and west of it in both recordings), facing the player, that walks a step a tick to 2388,5000
 *   over what blocks walkers (t2936 to t2944: south-west 6 times, then west 3; t2981 to t2989:
 *   south-west 4 times, south, south-west twice, then west twice), plays mist_disappear 9 ticks
 *   after it came and leaves a tick after that. Each escape counts as one of the event's foes and
 *   as a Slayer kill, as the death it replaces did.
 * - The last path leads to Burgh de Rott at 3485,3241, where quest varbit 36 becomes 38.
 *
 * Multiway combat is on for the whole trek (varbit 4605).
 *
 * Ours, where no recording shows it: leaving the trek (a path's Escape, a teleport, a logout, a
 * death) abandons it and Ivan starts it again from Paterdomus; the paths refuse to go on while
 * nail beasts or juvinates still stand; the zombie hands over its bronze axe; no pet can be
 * dropped on the trek, and one picked up as it starts waits outside. The juvinates' mist lands one
 * or two tiles south and west at random, the offsets the roaming vampyres' mist was recorded at
 * (VampyreJuveniles' Mist unit), as two escapes are too few to rule the others out. The mist's walk
 * keeps its south-west tile out of x < 2392 while y > 5001, stepping straight south there instead,
 * as the smallest rule that gives both recorded walks (the second goes round there at t2985).
 */
module.exports = function createIvanTrek(api, { stageIs, advance, play, give, held, hasKnife, STAGE_ESCORT, STAGE_ESCORT_DONE }) {
  const {
    ActionDialogue, Animation, DialogueChainBuilder, DoubleItemStatementDialogue, Equipment, ForceMovement,
    ForceMovementTask, ItemDefinition, ItemIdentifiers, Location, NpcDialogue, ObjectManager, StatementDialogue, TaskManager,
  } = api.core;

  const SCENE_NAME = "ivan-trek";
  const EXIT_ATTRIBUTE = "sins-of-the-father:trek-exit";
  const PATERDOMUS_EXIT = [3445, 3485, 0];
  const BURGH_ARRIVAL = { x: 3485, y: 3241, z: 0 };

  const IVAN_ID = 9536;
  const NAIL_BEAST_IDS = [9612, 9613];
  const JUVINATE_IDS = [9614, 9615];
  const ZOMBIE_ID = 5647;

  const LONG_VINE = 7777;
  const SHORT_VINE = 7778;

  const SWAMP_TREE_STAGES = [13847, 13848, 13849, 13850];
  const BARE_BRANCH = 38004;
  const VINE_BRANCH = 38005;
  const BACKPACK = 13872;
  const ENTRY_PATHS = [38006, 38007];
  const EXIT_PATHS = [38008, 38009, 38010, 38011];
  const DEAD_TREE = 1365;
  const TREE_STUMP = 1352;
  const BRIDGE_STAGES = [13834, 13835, 13836, 13837];

  const BRIDGE_LOOKS = [
    "The bridge is built out of logs which have been worn down over time. The section before you has rotted away and is impossible to cross in its current state.",
    "The bridge looks a little better now, but it's still not safe enough to walk over. It needs some more work.",
    "The bridge looks a lot better now and is almost complete. It just needs a bit more work.",
  ];
  const TRAVEL_MESSAGE = "You escort Ivan through the swamp...";
  const SHORT_OF_VINES = "You need at least three short vines in order to make a long vine.";
  const NO_BRIDGE_TOOL = "You'll either need an axe equipped or a hammer in your inventory to fix the bridge.";
  const JUVINATE_ESCAPE = "The vampyre transforms into a vaporous cloud and escapes.";
  const JUVINATE_PARTING = "Ha, ha, ha, time to disappear and rejuvenate!";
  /** chathap1. */
  const JUVINATE_PARTING_EXPRESSION = 567;
  const MIST_ID = 4435;
  const MIST_FADE = 1262;
  const MIST_FADE_TICKS = 9;
  const MIST_TICKS = 10;
  const MIST_OFFSETS = [-1, -2];
  /** Where the mist walks to (source tile). */
  const MIST_DESTINATION = [2388, 5000];
  /** The mist's walk goes round the tiles west of this x while north of MIST_ROUND_Y (ours, see above). */
  const MIST_ROUND_X = 2392;
  const MIST_ROUND_Y = 5001;
  const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";

  const VINE_CUT_ANIMATION = 3747;
  const VINE_CUT_SOUND = 2503;
  const TWIST_ANIMATION = 3740;
  const TWIST_SOUND = 1807;
  const THROW_ANIMATION = 3739;
  const THROW_SOUND = 1806;
  const SWING_ANIMATION = 751;
  const SWING_SOUND = 2494;
  const BRANCH_SWING_ANIMATION = 497;
  const REPAIR_ANIMATION = 3741;
  const REPAIR_SOUND = 1800;
  const LOGS_SOUND = 2734;
  const FORCE_NORTH = 0;
  const FORCE_EAST = 1;
  const FORCE_WEST = 3;

  const MAP_INTERFACE = 329;
  const MAP_UID = (161 << 16) | 16;
  const MAP_ANIMATED = (MAP_INTERFACE << 16) | 32;
  const MAP_HIDDEN = [3, 12, 13, 14, 18, 19, 21, 25, 29];
  const MESSAGEBOX = 229;
  /** The colour every trek fade runs to and from (script 948; captures 102 and local 101499). */
  const SWAMP_FADE = 3487788;

  /** The travel map's one chunk, and where the player and Ivan stand in it. */
  const TRANSIT = { instance: { sourceChunk: [256, 630], size: 1 }, at: [2052, 5042, 0], ivan: [2053, 5042, 0] };

  /**
   * One trip per event and a last one to Burgh de Rott: the map's animations (ticks after the map
   * opens) and how long it shows. `jingle` plays that many ticks after the map opens.
   */
  const TRIPS = [
    { anims: [[0, 5910], [4, 5937], [7, 5938]], ticks: 12, jingle: [9, 195] },
    { anims: [[0, 5912], [3, 5939], [5, 5940], [7, 5941]], ticks: 12, jingle: [9, 195] },
    { anims: [[0, 5915], [3, 5942], [6, 5943]], ticks: 11, jingle: [8, 195] },
    { anims: [[0, 5917], [3, 5944], [5, 5945]], ticks: 10, jingle: [7, 195] },
    { anims: [[0, 5919], [3, 5946], [6, 5947]], ticks: 10, jingle: [8, 194] },
  ];
  const LEAVE_JINGLE = 197;

  const loc = (id, x, y, face, type = 22) => ({ id, x, y, face, type });

  const EVENTS = [
    {
      key: "bog",
      instance: { sourceChunk: [260, 625], size: [3, 4] },
      at: [2090, 5005, 0], facing: [2090, 5006], ivan: [2091, 5006, 0],
      locs: [
        loc(38006, 2092, 5002, 0), loc(38006, 2093, 5002, 1), loc(38008, 2090, 5024, 3), loc(38008, 2091, 5024, 1),
        loc(BARE_BRANCH, 2093, 5014, 2, 10), loc(BACKPACK, 2096, 5009, 3, 10),
      ],
      foes: [],
      opening: "an-unwelcome-surprise-escorting-ivan-again-vine-puzzle",
    },
    {
      key: "nail-beasts",
      instance: { sourceChunk: [290, 625], size: [3, 3] },
      at: [2334, 5005, 0], facing: [2334, 5006], ivan: [2333, 5005, 0],
      locs: [
        loc(38007, 2333, 5002, 0), loc(38007, 2334, 5002, 1), loc(38009, 2333, 5021, 0), loc(38009, 2333, 5022, 0),
        loc(38009, 2334, 5021, 2), loc(38009, 2334, 5022, 1),
      ],
      foes: [[9612, [2332, 5008, 0]], [9612, [2332, 5015, 0]], [9613, [2328, 5010, 0]]],
    },
    {
      key: "bridge",
      instance: { sourceChunk: [260, 629], size: [3, 2] },
      at: [2082, 5041, 0], facing: [2083, 5041], ivan: [2082, 5040, 0],
      locs: [loc(38006, 2080, 5041, 3), loc(38006, 2080, 5042, 0), loc(38010, 2103, 5037, 1), loc(38010, 2103, 5038, 0)],
      foes: [[ZOMBIE_ID, [2086, 5043, 0]]],
      opening: "an-unwelcome-surprise-escorting-ivan-again-bridge-puzzle",
    },
    {
      key: "juvinates",
      instance: { sourceChunk: [298, 625], size: [3, 3] },
      at: [2398, 5006, 0], facing: [2398, 5007], ivan: [2399, 5006, 0],
      locs: [loc(38007, 2397, 5002, 1), loc(38007, 2398, 5002, 2), loc(38011, 2397, 5023, 0), loc(38011, 2398, 5023, 3)],
      foes: [[9614, [2398, 5009, 0]], [9615, [2399, 5009, 0]]],
      opening: "an-unwelcome-surprise-escorting-ivan-again-juvinates",
    },
  ];

  /** The travel map's chunk and each event's, as [minX, maxX, minY, maxY, z] source boxes. */
  const BOUNDS = [TRANSIT, ...EVENTS].map(({ instance: { sourceChunk: [x, y], size } }) => {
    const [width, height] = Array.isArray(size) ? size : [size, size];
    return [x * 8, (x + width) * 8 - 1, y * 8, (y + height) * 8 - 1, 0];
  });

  const Scenes = createQuestScenes(api, { recoveryAttribute: EXIT_ATTRIBUTE, onEnd: leftTrek });
  /** Players between "Yes." and the first travel map, before their scene exists. */
  const settingOff = new WeakSet();

  const sceneFor = (player) => {
    const scene = Scenes.get(player);
    return scene?.name === SCENE_NAME ? scene : null;
  };
  const trekking = (player) => settingOff.has(player) || sceneFor(player) !== null;

  const sound = (player, id, delay = 0) => player.getPacketSender().sendSound(id, 255, delay);
  const animate = (player, id, delay = 0) => player.performAnimation(new Animation(id, delay));

  function say(player, text) {
    const chain = new DialogueChainBuilder();
    chain.add(new StatementDialogue(0, text));
    player.getDialogueManager().startDialogues(chain);
  }

  /** Live's two-item box, the hammer and a bronze axe (capture 102 tick 2187). */
  function sayNeedsTool(player) {
    const chain = new DialogueChainBuilder();
    chain.add(new DoubleItemStatementDialogue(0, ItemIdentifiers.HAMMER, ItemIdentifiers.BRONZE_AXE, NO_BRIDGE_TOOL));
    player.getDialogueManager().startDialogues(chain);
  }

  /** "You escort Ivan through the swamp...": a box with no continue until the trek puts it away. */
  function holdTravelBox(player) {
    const chain = new DialogueChainBuilder();
    chain.add(new ActionDialogue(0, { execute: () => StatementDialogue.send(player, TRAVEL_MESSAGE, false) }, true));
    player.getDialogueManager().startDialogues(chain);
  }

  function closeTravelBox(player) {
    player.getDialogueManager().reset();
    player.getPacketSender().closeInterface(MESSAGEBOX);
  }

  const swampFade = (player, out) => Scenes.fade(player, out, undefined, 255, SWAMP_FADE);

  /**
   * Multiway like live, teleports as the normal checks allow once the player has arrived, and no
   * pets: each event's copy goes when the player leaves it.
   */
  const rules = (player) => ({
    multi: true,
    canTeleport: () => (sceneFor(player)?.travelling ? false : null),
    allowSummonPet: false,
    barsFollowers: true,
  });

  /** Sets off on trip `index`: to event `index`, or past the last event to Burgh de Rott. */
  function depart(player, index) {
    const scene = sceneFor(player);
    if (scene?.travelling || (!scene && settingOff.has(player))) return;
    if (scene) scene.travelling = true;
    else settingOff.add(player);
    holdTravelBox(player);
    swampFade(player, true);
    Scenes.controls(player, true);
    const key = scene ?? player;
    const from = player.getLocation().clone?.() ?? null;
    Scenes.later(key, 1, () => {
      if (index > 0) player.getPacketSender().sendJingle(LEAVE_JINGLE);
    });
    Scenes.later(key, 2, () => Scenes.hideTabs(player));
    Scenes.later(key, 3, () => showMap(player, index, scene, from));
  }

  function showMap(player, index, current, from) {
    let scene = current;
    if (scene) {
      if (sceneFor(player) !== scene) return;
      Scenes.swap(scene, TRANSIT.instance, TRANSIT.at);
    } else {
      settingOff.delete(player);
      // Moved while setting off (a teleport, a death): the trek never starts.
      if (from && !player.getLocation().equals(from)) {
        leftTrek(player, null, false);
        Scenes.controls(player, false);
        Scenes.closeFade(player);
        return;
      }
      scene = Scenes.open(player, SCENE_NAME, BOUNDS, rules(player), { instance: TRANSIT.instance, at: TRANSIT.at, exit: PATERDOMUS_EXIT });
      scene.travelling = true;
    }
    scene.event = null;
    Scenes.actor(scene, IVAN_ID, TRANSIT.ivan, [TRANSIT.at[0], TRANSIT.at[1]]);
    const sender = player.getPacketSender();
    sender.mountSubInterface(MAP_UID, MAP_INTERFACE, 0);
    for (const child of MAP_HIDDEN) sender.sendInterfaceDisplayState((MAP_INTERFACE << 16) | child, true);
    holdTravelBox(player);
    const trip = TRIPS[index];
    for (const [at, animation] of trip.anims) {
      Scenes.later(scene, at, () => player.getPacketSender().sendInterfaceAnimation(MAP_ANIMATED, animation));
    }
    Scenes.later(scene, trip.jingle[0], () => player.getPacketSender().sendJingle(trip.jingle[1]));
    Scenes.later(scene, trip.ticks, () => (EVENTS[index] ? arrive(scene, index) : reachBurgh(scene)));
  }

  function arrive(scene, index) {
    const player = scene.owner;
    const event = EVENTS[index];
    Scenes.swap(scene, event.instance, event.at);
    Scenes.face(player, event.facing);
    scene.event = {
      ...event, index, cuts: 0, vineThrown: false, crossed: false, repairs: 0, busy: false, foesLeft: event.foes.length,
      objects: new Map(),
    };
    for (const spec of event.locs) setLoc(scene, spec);
    const foes = event.foes.map(([id, tile]) => Scenes.actor(scene, id, tile, [event.at[0], event.at[1]]));
    Scenes.later(scene, 1, () => {
      const ivan = Scenes.actor(scene, IVAN_ID, event.ivan, [event.at[0], event.at[1]]);
      scene.event.ivanActor = ivan;
      closeTravelBox(player);
      player.getPacketSender().closeSubInterface(MAP_UID);
      Scenes.restoreTabs(player);
      Scenes.controls(player, false);
      swampFade(player, false);
      scene.travelling = false;
      for (const foe of foes) {
        if (foe && foe.getId() !== ZOMBIE_ID) foe.getCombat().attack(player);
      }
      if (event.opening) play(player, IVAN_ID, event.opening);
    });
  }

  function reachBurgh(scene) {
    const player = scene.owner;
    scene.reachedBurgh = true;
    Scenes.end(player, false);
    player.moveTo(new Location(BURGH_ARRIVAL.x, BURGH_ARRIVAL.y, BURGH_ARRIVAL.z));
    advance(player, STAGE_ESCORT_DONE); // the world multinpc 3488 stands there from this stage
    Scenes.later(player, 1, () => swampFade(player, false));
    Scenes.later(player, 2, () => play(player, IVAN_ID, "an-unwelcome-surprise-escorting-ivan-again-finishing-temple-trekking"));
  }

  /** The trek over, however it ended: the map, its box and the side tabs go back. */
  function leftTrek(player, scene, logout) {
    settingOff.delete(player);
    if (logout) return;
    const sender = player.getPacketSender();
    sender.closeSubInterface(MAP_UID);
    if (scene?.travelling) closeTravelBox(player);
    Scenes.restoreTabs(player);
    if (scene && !scene.reachedBurgh) Scenes.closeFade(player);
  }

  // ---------------------------------------------------------------------------
  // The event's locs
  // ---------------------------------------------------------------------------

  /** Puts a loc into the event's copy, in place of the template's or an earlier one of ours. */
  function setLoc(scene, { id, x, y, face, type }) {
    const key = `${x},${y},${type}`;
    const previous = scene.event.objects.get(key)
      ?? scene.area?.getTemplateObject?.(Scenes.tileFor(scene, [x, y, 0]), type);
    if (previous) {
      ObjectManager.deregister(previous, true);
      const index = scene.locs.indexOf(previous);
      if (index >= 0) scene.locs.splice(index, 1);
    }
    scene.event.objects.set(key, Scenes.loc(scene, { id, x, y, type, face }));
  }

  /** Runs `done` after `ticks`, with the player's other trek actions refused meanwhile. */
  function work(scene, ticks, done) {
    const state = scene.event;
    state.busy = true;
    Scenes.later(scene, ticks, () => {
      if (scene.event !== state) return;
      state.busy = false;
      done();
    });
  }

  const tileOf = (scene, object) => Scenes.toSource(scene.owner, object.getLocation());

  function cutVine(scene) {
    const player = scene.owner;
    const state = scene.event;
    if (!hasKnife(player)) {
      player.sendMessage("You need a knife to cut the vines.");
      return;
    }
    if (state.cuts >= 3) return;
    if (player.getInventory().isFull()) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    player.sendMessage("You slice a vine from the tree.");
    animate(player, VINE_CUT_ANIMATION);
    sound(player, VINE_CUT_SOUND);
    work(scene, 2, () => {
      if (!give(player, SHORT_VINE, 1)) return;
      state.cuts++;
      setLoc(scene, loc(SWAMP_TREE_STAGES[state.cuts], 2095, 5010, 1, 10));
    });
  }

  function searchBackpack(scene) {
    const player = scene.owner;
    if (hasKnife(player)) {
      player.sendMessage("You search the rucksack but find nothing else useful.");
    } else if (give(player, ItemIdentifiers.KNIFE, 1)) {
      player.sendMessage("You find a knife in the rucksack.");
    }
  }

  function twistVines(scene) {
    const player = scene.owner;
    const inventory = player.getInventory();
    if (inventory.getAmount(SHORT_VINE) < 3) {
      say(player, SHORT_OF_VINES);
      return;
    }
    animate(player, TWIST_ANIMATION);
    sound(player, TWIST_SOUND);
    inventory.deleteNumber(SHORT_VINE, 3);
    give(player, LONG_VINE, 1);
    work(scene, 3, () => say(player, "You twist the vines together to make a long vine."));
  }

  function throwVine(scene) {
    const player = scene.owner;
    if (scene.event.vineThrown) return;
    animate(player, THROW_ANIMATION);
    sound(player, THROW_SOUND);
    work(scene, 3, () => {
      if (!held(player, LONG_VINE)) return;
      player.getInventory().deleteNumber(LONG_VINE, 1);
      scene.event.vineThrown = true;
      setLoc(scene, loc(VINE_BRANCH, 2093, 5014, 2, 10));
      player.sendMessage("You throw the vine up and wrap it around the branch.");
    });
  }

  /** Over the bog from the south bank, or back from the north one. */
  function swing(scene, object) {
    const player = scene.owner;
    const south = Scenes.tileFor(scene, [2093, 5013, 0]);
    const north = Scenes.tileFor(scene, [2093, 5017, 0]);
    const northward = tileOf(scene, player).getY() <= 5013;
    const from = northward ? south : north;
    const to = northward ? north : south;
    animate(player, SWING_ANIMATION, 5);
    player.getPacketSender().sendObjectAnimation(object, new Animation(BRANCH_SWING_ANIMATION));
    sound(player, SWING_SOUND, 15);
    TaskManager.submit(landing(new ForceMovementTask(player, 2, new ForceMovement(
      from.clone(), new Location(0, to.getY() - from.getY()), 30, 55, northward ? FORCE_NORTH : 2, -1)), player));
    work(scene, 4, () => {
      if (!northward || scene.event.crossed) return;
      scene.event.crossed = true;
      // Ivan swings after the player.
      scene.event.ivanActor?.moveTo?.(Scenes.tileFor(scene, [2091, 5017, 0]));
      play(player, IVAN_ID, "an-unwelcome-surprise-escorting-ivan-again-after-crossing");
    });
  }

  const wieldedAxe = (player) => {
    const weapon = player.getEquipment().get(Equipment.WEAPON_SLOT);
    return /(^| )axe$/i.test(String(weapon ? ItemDefinition.forId(weapon.getId())?.getName?.() ?? "" : ""));
  };

  function chopDeadTree(scene, object) {
    const player = scene.owner;
    const request = { player, axe: null };
    api.emitCustomEvent("woodcutting:axe", request);
    if (!request.axe) {
      player.sendMessage("You need an axe to chop the dead tree.");
      return;
    }
    if (player.getInventory().isFull()) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    const at = tileOf(scene, object);
    const spec = { x: at.getX(), y: at.getY(), face: object.getFace(), type: object.getType() };
    player.sendMessage("You swing your axe at the tree.");
    animate(player, request.axe.animationId);
    work(scene, 2, () => {
      if (!give(player, ItemIdentifiers.LOGS, 1)) return;
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      sound(player, LOGS_SOUND);
      player.sendMessage("You get some logs.");
      setLoc(scene, { ...spec, id: TREE_STUMP });
      const state = scene.event;
      Scenes.later(scene, 16, () => {
        if (scene.event === state) setLoc(scene, { ...spec, id: DEAD_TREE });
      });
    });
  }

  function inspectBridge(scene, stage) {
    const player = scene.owner;
    if (stage !== scene.event.repairs) return;
    const chain = new DialogueChainBuilder();
    chain.add(new StatementDialogue(0, BRIDGE_LOOKS[stage]));
    chain.add(new ActionDialogue(1, { execute: () => {
      player.getDialogueManager().reset();
      api.sendMultiChatboxPrompt(player, "Attempt to fix the bridge?",
        "Yes.", () => repairBridge(scene, stage), "No.", () => player.getPacketSender().sendInterfaceRemoval());
    } }));
    player.getDialogueManager().startDialogues(chain);
  }

  function repairBridge(scene, stage) {
    const player = scene.owner;
    player.getPacketSender().sendInterfaceRemoval();
    if (sceneFor(player) !== scene || scene.event?.key !== "bridge" || stage !== scene.event.repairs || scene.event.busy) return;
    const axe = wieldedAxe(player);
    if (!axe && !holdsHammer(api.core, player)) {
      sayNeedsTool(player);
      return;
    }
    if (!held(player, ItemIdentifiers.LOGS)) {
      say(player, "You need some logs to repair the bridge.");
      return;
    }
    player.sendMessage("You place a log down over the shaky wooden support struts.");
    player.sendMessage(`You carefully use your ${axe ? "axe" : "hammer"} to tap the log into place.`);
    animate(player, REPAIR_ANIMATION);
    sound(player, REPAIR_SOUND);
    work(scene, 4, () => {
      if (!held(player, ItemIdentifiers.LOGS)) return;
      player.getInventory().deleteNumber(ItemIdentifiers.LOGS, 1);
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      scene.event.repairs++;
      setLoc(scene, loc(BRIDGE_STAGES[scene.event.repairs], 2090, 5039, 1));
      if (scene.event.repairs === BRIDGE_STAGES.length - 1) say(player, "You've successfully repaired the bridge.");
    });
  }

  function crossBridge(scene) {
    const player = scene.owner;
    if (scene.event.repairs < BRIDGE_STAGES.length - 1) return;
    const eastward = tileOf(scene, player).getX() < 2090;
    const from = player.getLocation().clone();
    const to = Scenes.tileFor(scene, [eastward ? 2091 : 2089, 5039, 0]);
    player.sendMessage("You walk across the fixed bridge.");
    TaskManager.submit(landing(new ForceMovementTask(player, 2, new ForceMovement(
      from, new Location(to.getX() - from.getX(), to.getY() - from.getY()), 0, 60,
      eastward ? FORCE_EAST : FORCE_WEST, api.core.CacheDefinitions.getSeqId("human_walk_f"))), player));
  }

  // ---------------------------------------------------------------------------
  // Paths
  // ---------------------------------------------------------------------------

  function continueOn(scene) {
    const player = scene.owner;
    const state = scene.event;
    if (state.foesLeft > 0 && (state.key === "nail-beasts" || state.key === "juvinates")) {
      say(player, state.key === "nail-beasts" ? "You should deal with the nail beasts first." : "You should deal with the juvinates first.");
      return;
    }
    api.sendMultiChatboxPrompt(player, "Are you sure you want to continue?",
      "Yes.", () => {
        player.getPacketSender().sendInterfaceRemoval();
        if (sceneFor(player) === scene && scene.event === state) depart(player, state.index + 1);
      },
      "No.", () => player.getPacketSender().sendInterfaceRemoval());
  }

  function escape(scene) {
    const player = scene.owner;
    api.sendMultiChatboxPrompt(player, "Abandon the journey and return to Paterdomus?",
      "Yes.", () => {
        player.getPacketSender().sendInterfaceRemoval();
        if (sceneFor(player) !== scene) return;
        Scenes.end(player, false);
        player.moveTo(new Location(...PATERDOMUS_EXIT));
      },
      "No.", () => player.getPacketSender().sendInterfaceRemoval());
  }

  // ---------------------------------------------------------------------------
  // The quest's hooks
  // ---------------------------------------------------------------------------

  function handleObject({ player, objectId, object }) {
    const scene = sceneFor(player);
    if (!scene?.event || scene.travelling || stageIs(player) !== STAGE_ESCORT) return false;
    const known = SWAMP_TREE_STAGES.includes(objectId) || BRIDGE_STAGES.includes(objectId)
      || ENTRY_PATHS.includes(objectId) || EXIT_PATHS.includes(objectId)
      || [BARE_BRANCH, VINE_BRANCH, BACKPACK, DEAD_TREE].includes(objectId);
    if (!known) return false;
    if (scene.event.busy) return true;
    if (SWAMP_TREE_STAGES.includes(objectId)) cutVine(scene);
    else if (objectId === BACKPACK) searchBackpack(scene);
    else if (objectId === VINE_BRANCH) swing(scene, object);
    else if (objectId === DEAD_TREE) chopDeadTree(scene, object);
    else if (BRIDGE_STAGES.indexOf(objectId) === BRIDGE_STAGES.length - 1) crossBridge(scene);
    else if (BRIDGE_STAGES.includes(objectId)) inspectBridge(scene, BRIDGE_STAGES.indexOf(objectId));
    else if (EXIT_PATHS.includes(objectId)) continueOn(scene);
    else if (ENTRY_PATHS.includes(objectId)) escape(scene);
    return true;
  }

  function handleItemOnObject({ player, itemId, objectId }) {
    const scene = sceneFor(player);
    if (!scene?.event || scene.travelling || scene.event.key !== "bog") return false;
    if (SWAMP_TREE_STAGES.includes(objectId) && itemId === ItemIdentifiers.KNIFE) {
      if (!scene.event.busy) cutVine(scene);
      return true;
    }
    if (objectId !== BARE_BRANCH) return false;
    if (itemId === LONG_VINE) {
      if (!scene.event.busy) throwVine(scene);
      return true;
    }
    if (itemId !== SHORT_VINE) return false;
    player.sendMessage("You don't think the short vine will reach, but something similar might.");
    return true;
  }

  function handleItemOnItem({ player, usedItemId, usedWithItemId }) {
    const scene = sceneFor(player);
    if (!scene?.event || usedItemId !== SHORT_VINE || usedWithItemId !== SHORT_VINE) return false;
    if (!scene.event.busy) twistVines(scene);
    return true;
  }

  function handleNpcDeath({ npc, npcId, killer }) {
    const scene = sceneFor(killer);
    if (!scene?.event || !scene.actors.includes(npc)) return false;
    Scenes.removeActor(scene, npc);
    scene.event.foesLeft--;
    if (npcId === ZOMBIE_ID) {
      const request = { player: killer, axe: null };
      api.emitCustomEvent("woodcutting:axe", request);
      if (!request.axe && give(killer, ItemIdentifiers.BRONZE_AXE, 1)) killer.sendMessage("The zombie drops an axe.");
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // The juvinates' escape
  // ---------------------------------------------------------------------------

  /** Juvinates with an escape check waiting for the next tick. */
  const escapeChecks = new WeakSet();

  /** The trek scene `npc` is a juvinate of, or null. */
  function juvinateScene(npc) {
    const scene = sceneFor(npc?.__questSceneOwner);
    const known = JUVINATE_IDS.includes(npc?.getRealId?.());
    return known && scene?.event?.key === "juvinates" && scene.actors.includes(npc) ? scene : null;
  }

  /** Checks the juvinate a tick from now, after every hit of this tick has landed. */
  function checkEscape(scene, npc) {
    if (escapeChecks.has(npc)) return;
    escapeChecks.add(npc);
    Scenes.later(scene, 1, () => {
      escapeChecks.delete(npc);
      if (scene.actors.includes(npc) && !npc.isDyingFunction() && npc.getHitpoints() * 4 <= npc.getDefinition().getHitpoints()) juvinateEscape(scene, npc);
    });
  }

  /** The mist's tiles from `[x, y]` to MIST_DESTINATION, a step each: diagonal first, then straight. */
  function mistSteps([x, y]) {
    const [toX, toY] = MIST_DESTINATION;
    const steps = [];
    while (x !== toX || y !== toY) {
      let dx = Math.sign(toX - x);
      const dy = Math.sign(toY - y);
      if (x + dx < MIST_ROUND_X && y + dy > MIST_ROUND_Y) dx = 0;
      x += dx;
      y += dy;
      steps.push([x, y]);
    }
    return steps;
  }

  function juvinateEscape(scene, npc) {
    const player = scene.owner;
    const head = npc.getId();
    const tile = Scenes.toSource(npc);
    const offset = () => MIST_OFFSETS[Math.floor(Math.random() * MIST_OFFSETS.length)];
    api.emitCustomEvent("vampyres:leaving", { npc });
    Scenes.removeActor(scene, npc);
    scene.event.foesLeft--;
    api.emitCustomEvent("slayer:credit-kill", { player, npc, npcId: npc.getRealId() });
    const start = [tile.getX() + offset(), tile.getY() + offset()];
    const mist = Scenes.actor(scene, MIST_ID, [...start, tile.getZ()]);
    if (mist) {
      mist.setMobileInteraction(player);
      mist.setFlag(IGNORE_CLIPPING_FLAG, true);
      Scenes.later(scene, 1, () => {
        for (const [x, y] of mistSteps(start)) Scenes.walk(mist, [x, y, tile.getZ()]);
      });
      Scenes.later(scene, MIST_FADE_TICKS, () => mist.isRegistered() && mist.performAnimation(new Animation(MIST_FADE)));
      Scenes.later(scene, MIST_TICKS, () => Scenes.removeActor(scene, mist));
    }
    player.sendMessage(JUVINATE_ESCAPE);
    const chain = new DialogueChainBuilder();
    chain.add(new NpcDialogue(0, head, JUVINATE_PARTING, undefined, JUVINATE_PARTING_EXPRESSION));
    player.getDialogueManager().startDialogues(chain);
  }

  /** "combat:damage-apply" { target, hit }: any damage to a juvinate, before it lands. */
  function handleDamage({ target }) {
    const scene = juvinateScene(target);
    if (scene) checkEscape(scene, target);
  }

  /**
   * Guthix balance on a held juvinate ("vampyres:guthix-balance" from VampyreJuveniles): it always
   * dies, and leaves the event as one of its foes. Ours: no feral or human form exists for them.
   */
  function handleGuthixBalance(event) {
    const scene = juvinateScene(event.npc);
    if (!scene) return;
    event.handled = true;
    Scenes.removeActor(scene, event.npc);
    scene.event.foesLeft--;
  }

  /** At 0 a juvinate does not die: it escapes a tick after the hit like any other. */
  function handleBeforeDeath(event) {
    const scene = juvinateScene(event.npc);
    if (!scene) return;
    event.preventDeath = true;
    checkEscape(scene, event.npc);
  }

  return {
    depart, trekking, handleObject, handleItemOnObject, handleItemOnItem, handleNpcDeath, handleDamage, handleBeforeDeath, handleGuthixBalance,
    foeIds: [...NAIL_BEAST_IDS, ...JUVINATE_IDS, ZOMBIE_ID],
  };
};
