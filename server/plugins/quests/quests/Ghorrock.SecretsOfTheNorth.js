/**
 * The salt mine's cave and the Ghorrock Dungeon (capture 1694 ticks 7073-7541 and 7878-7925).
 * Live plays the whole dungeon in the player's own copy of the map until the quest is done: the
 * arrival cutscene (ticks 7101-7150), the assassin fight (Assassin unit), the puzzles toward the
 * prison key, and the crevice to the Strange Creature (Creature unit).
 */
const { died } = require("../../world/Landing");
const { createCombinationLock, createDirectionalLock } = require("../QuestPuzzleLocks");
const { STAGE, DUNGEON, ATTRIBUTE } = require("./Stages.SecretsOfTheNorth");

const SCENE = "sotn-ghorrock";
const SOURCE_CHUNK = [356, 1286];
const BOUNDS = [[2848, 2951, 10288, 10367, 0]];
const ARRIVAL = [2902, 10337, 0];
const OUTSIDE = [2845, 10333, 0];
const ASSASSIN_ROOM = [2926, 10344, 0];
const BARRIER_FRONT = [2927, 10349, 0];

/** The mine's cave mouth: the multi parent and its "Enter" form. */
const CAVE_IDS = new Set([46905, 46839]);
const CAVE_TILE = [2845, 10332, 0];

const HAZEEL_CUTSCENE = 12052;
const HAZEEL_TALK = 12051;
const KHAZARD_CUTSCENE = 12057;
const KHAZARD_SWORD = 12058;
const KHAZARD_GUARD = 12055;
const KHAZARD_AFTER = 12056;
const ASSASSIN_CUTSCENE = 12061;
const GHORROCK_TALK_IDS = new Set([HAZEEL_TALK, KHAZARD_GUARD, KHAZARD_AFTER]);

const THEME = 743;

const ITEM = Object.freeze({
  TINDERBOX: 590,
  TULLIA_LETTER: 27596,
  ANCIENT_MAP: 27597,
  STRANGE_CIPHER: 27598,
  STRANGE_LIST: 27599,
  DUKE_NOTE: 27600,
  NUMBERS_NOTE: 27601,
  SETTLEMENTS_NOTE: 27602,
  LEVER_HANDLE: 27603,
  ICY_CHEST: 27604,
  PILLAR_SHARD: 27605,
  CHEST_SHARD: 27606,
  ANCIENT_JEWEL: 27607,
  ICY_KEY: 27608,
});

/** Loc ids (capture's instance adds, ticks 7103-7530). */
const LOC = Object.freeze({
  ENTRANCE: 46638,
  EXIT: 46596,
  CREVICE: 46597,
  GATE_DIRECTION: 46601,
  GATE_WORD: 46602,
  GATE_ICY: 46603,
  GATE_LEAF: 46604,
  GATE_OPEN: 38848,
  TABLE_DUKE: 46605,
  TABLE_NUMBERS: 46606,
  CRATE_MAP: 46607,
  CRATE_TINDERBOX: 46608,
  BARREL: 46609,
  MECHANISM: 46610,
  LEVER: 46611,
  LEVER_PULLED: 46612,
  LEVER_MULTI: 46900,
  PILLAR: 46613,
  BRAZIER: 46614,
  BRAZIER_LIT: 46615,
  CHEST_LETTER: 46616,
  CHEST_LIST: 46617,
  CHEST_WEST: 46618,
  CHEST_NORTH: 46619,
  CHEST_OPENING: 46621,
  METAL_GATE: 46658,
  METAL_GATE_OPEN: 46659,
  BARRIER: 46692,
});
const LEVER_IDS = new Set([LOC.MECHANISM, LOC.LEVER, LOC.LEVER_PULLED, LOC.LEVER_MULTI]);

/** [id, tile, type, face]: what live adds to every visit. */
const SCENE_LOCS = [
  [46637, [2910, 10329, 0], 10, 1],
  [44066, [2910, 10329, 0], 0, 2],
  [44066, [2910, 10330, 0], 0, 2],
  [44066, [2910, 10331, 0], 0, 2],
  [44066, [2914, 10329, 0], 0, 0],
  [44066, [2914, 10330, 0], 0, 0],
  [44066, [2914, 10331, 0], 0, 0],
  [46703, [2908, 10311, 0], 10, 3],
  [46703, [2915, 10311, 0], 10, 0],
  [46703, [2912, 10307, 0], 10, 1],
  [LOC.CHEST_LETTER, [2933, 10320, 0], 10, 0],
  [LOC.CHEST_LIST, [2914, 10340, 0], 10, 1],
  [LOC.CHEST_WEST, [2916, 10327, 0], 10, 1],
  [LOC.CHEST_NORTH, [2919, 10331, 0], 10, 2],
  [LOC.CRATE_TINDERBOX, [2916, 10329, 0], 10, 2],
  [LOC.CRATE_MAP, [2935, 10328, 0], 11, 0],
  [LOC.TABLE_NUMBERS, [2920, 10325, 0], 10, 1],
  [LOC.TABLE_DUKE, [2935, 10321, 0], 10, 3],
  [LOC.BARREL, [2923, 10322, 0], 11, 3],
  [LOC.LEVER_MULTI, [2917, 10342, 0], 10, 2],
];
const METAL_GATE_TILE = [2927, 10341, 0];
const METAL_GATE_OPEN_TILE = [2927, 10342, 0];
const EXIT_TILE = [2901, 10338, 0];
const PILLAR_TILE = [2924, 10346, 0];
const BARRIER_TILE = [2926, 10353, 0];

/** The three puzzle gates, each a wall on `face` of its tile. */
const GATES = [
  { id: LOC.GATE_DIRECTION, tile: [2916, 10338, 0], face: 3 },
  { id: LOC.GATE_WORD, tile: [2924, 10329, 0], face: 2 },
  { id: LOC.GATE_ICY, tile: [2918, 10321, 0], face: 2 },
];
/** west, north, east, south: the tile across a wall of that face. */
const ACROSS = [[-1, 0], [0, 1], [1, 0], [0, -1]];

/** In the order the numbers note, the cipher, the list and the map ask: NW, SE, NE, SW (capture ticks 7406-7437). */
const BRAZIERS = [
  { tile: [2916, 10331, 0], face: 2 },
  { tile: [2922, 10325, 0], face: 0 },
  { tile: [2922, 10331, 0], face: 0 },
  { tile: [2916, 10325, 0], face: 2 },
];
const LIGHT_ANIM = 733;
const OPEN_CHEST_ANIM = 536;

/**
 * What each note says when read: simplified passcode hints, not the published puzzle's clue text. The dungeon's locks are solved from these lines: the letter
 * and map give the direction gate, the Duke note, cipher and list give the word gate, and the
 * numbers and settlements notes give the braziers and the north chest.
 */
const NOTES = {
  [ITEM.TULLIA_LETTER]: [
    "To Tullia,",
    "The purple letters read S, P, C, D, L: Senntisten, Paddewwa, Carrallanger, Dareeyak and Lassar.",
    "Follow them in that order on the ancient map, one settlement to the next.",
    "Each step gives a direction for the northern gate.",
  ],
  [ITEM.ANCIENT_MAP]: [
    "The map marks the old Zarosian settlements (north is up):",
    "                            Kharid-et                   Kharyrll",
    "Dareeyak      Carrallanger",
    "Lassar        Paddewwa      Senntisten",
    "2: SE",
  ],
  [ITEM.DUKE_NOTE]: [
    "Names of old Zarosian figures, some letters missing:",
    "_ I L R A C H",
    "S _ I S K E",
    "_ R C U S",
    "Z A M _ R A K",
    "V A R _ O R V I S",
    "The strange list fills in the blanks; the missing letters give the word for the central gate.",
  ],
  [ITEM.STRANGE_CIPHER]: [
    "A cipher matching symbols to letters:",
    "# = B    > = L    ^ = O    + = D",
    "1: SW",
  ],
  [ITEM.STRANGE_LIST]: [
    "A list of names, each with a symbol:",
    "BILRACH    #",
    "SLISKE     >",
    "ORCUS      ^",
    "ZAMORAK    ^",
    "VARDORVIS  +",
    "3: NW",
  ],
  [ITEM.NUMBERS_NOTE]: [
    "The note shows the number 3241, with 4: NE written in the top left.",
    "Each number marks a text: 1: SW is the cipher, 2: SE the map, 3: NW the list and 4: NE this note.",
    "Light the braziers in the order the numbers give.",
  ],
  [ITEM.SETTLEMENTS_NOTE]: [
    "Lines connect the old settlements. Join each line on the ancient map; each shape is a digit:",
    "Kharid-et - Kharyrll - Senntisten",
    "Dareeyak - Carrallanger - Kharyrll - Paddewwa",
    "Lassar - Paddewwa - Carrallanger - Dareeyak - Lassar",
    "Kharid-et - Kharyrll - Paddewwa - Senntisten",
    "The lines give the numbers 7, 4, 0 and 2 in order.",
  ],
};

module.exports = function createGhorrock(ctx) {
  const { api, scenes } = ctx;
  const { Location, CountdownTask, TaskManager } = ctx.core;
  const stage = ctx.stage;
  const dungeonFlag = (player, flag) => (ctx.bits(player, ATTRIBUTE.DUNGEON) & flag) !== 0;
  const setDungeonFlag = (player, flag) => ctx.addBits(player, ATTRIBUTE.DUNGEON, flag);
  const inDungeon = (player) => ctx.sceneName(player) === SCENE;

  const wordLock = createCombinationLock(api, { digits: [3, 5, 9, 4, 7], datasetRow: 2340, onSolved: solvedWordGate });
  const directionLock = createDirectionalLock(api, { solution: [3, 0, 3, 2], onSolved: solvedDirectionGate });
  const chestLock = createCombinationLock(api, { digits: [7, 4, 0, 2], datasetRow: 2339, onSolved: solvedNorthChest });

  // ------------------------------------------------------------------ the copy

  /** The player's copy of the dungeon with the locs their progress shows. */
  function openDungeon(player, at, { arrival = false } = {}) {
    scenes.open(player, SCENE, BOUNDS, { canTeleport: () => null },
      { instance: { sourceChunk: SOURCE_CHUNK }, at, exit: OUTSIDE });
    const scene = scenes.get(player);
    scene.parts = {};
    for (const [id, tile, type, face] of SCENE_LOCS) ctx.sceneLoc(scene, id, tile, type, face);
    for (const gate of GATES) ctx.sceneLoc(scene, gate.id, gate.tile, 0, gate.face);
    const lit = dungeonFlag(player, DUNGEON.BRAZIERS_LIT) ? BRAZIERS.length : ctx.bits(player, ATTRIBUTE.BRAZIERS);
    scene.parts.braziers = BRAZIERS.map(({ tile, face }, index) =>
      ctx.sceneLoc(scene, index < lit ? LOC.BRAZIER_LIT : LOC.BRAZIER, tile, 10, face));
    if (dungeonFlag(player, DUNGEON.LEVER_PULLED)) ctx.sceneLoc(scene, LOC.PILLAR, PILLAR_TILE, 10, 0);
    // Until the assassin gets through it, the strange barrier closes the prison.
    if (stage(player) < STAGE.AFTERMATH) scene.parts.barrier = ctx.sceneLoc(scene, LOC.BARRIER, BARRIER_TILE, 10, 0);
    scene.parts.exit = ctx.sceneLoc(scene, arrival ? LOC.ENTRANCE : LOC.EXIT, EXIT_TILE, 10, 3);
    if (stage(player) >= STAGE.ASSASSIN_DEAD) placeMetalGate(player);
    return scene;
  }

  function placeMetalGate(player) {
    const scene = scenes.get(player);
    scene.parts.metalGate = ctx.sceneLoc(scene, LOC.METAL_GATE, METAL_GATE_TILE, 0, 1);
  }

  /** Hazeel and Khazard where the player's progress has them. */
  function placeMahjarrat(player) {
    const scene = scenes.get(player);
    const at = stage(player);
    if (at >= STAGE.AFTERMATH) {
      scene.parts.hazeel = scenes.actor(scene, HAZEEL_TALK, [2925, 10349, 0], [2925, 10360]);
      scene.parts.khazard = scenes.actor(scene, KHAZARD_AFTER, [2928, 10349, 0], [2928, 10360]);
      return;
    }
    if (at < STAGE.ASSASSIN_DEAD) return;
    scene.parts.hazeel = scenes.actor(scene, HAZEEL_TALK, [2902, 10334, 0], [2902, 10344]);
    scene.parts.khazard = scenes.actor(scene, KHAZARD_GUARD, [2928, 10346, 0], [2928, 10345]);
  }

  function fadeInto(player, at, setUp) {
    scenes.fade(player, true);
    scenes.later(player, 2, () => {
      openDungeon(player, at);
      setUp?.();
      scenes.fade(player, false);
    });
  }

  // ------------------------------------------------------------------ the cave mouth

  function enterCave(player) {
    const at = stage(player);
    if (at < STAGE.MEET_MINE) return false;
    if (at >= STAGE.COMPLETE) {
      // Afterwards the dungeon is the world's own (the Phantom Muspah's way in).
      scenes.fade(player, true);
      scenes.later(player, 2, () => {
        if (!died(player)) player.moveTo(new Location(...ARRIVAL));
        scenes.fade(player, false);
      });
      return true;
    }
    if (at <= STAGE.ARRIVAL) {
      ctx.play(player, KHAZARD_CUTSCENE, "in-the-north-entering-the-salt-mine");
      return true;
    }
    if (at === STAGE.ASSASSIN) {
      fadeInto(player, ASSASSIN_ROOM, () => ctx.assassin.resume(player));
      return true;
    }
    if (at >= STAGE.JHALLAN && at < STAGE.TELEPORT) ctx.setStage(player, STAGE.AFTERMATH);
    const final = stage(player) >= STAGE.AFTERMATH;
    fadeInto(player, final ? BARRIER_FRONT : ARRIVAL, () => placeMahjarrat(player));
    return true;
  }

  // ------------------------------------------------------------------ the arrival cutscene

  /** Ticks 7101-7119: behind a fade into the copy; the camera sweeps as the three walk in. */
  function arrive(player, resume) {
    ctx.advance(player, STAGE.ARRIVAL);
    scenes.fade(player, true);
    scenes.later(player, 2, () => {
      openDungeon(player, ARRIVAL, { arrival: true });
      const scene = scenes.get(player);
      scene.parts.hazeel = scenes.actor(scene, HAZEEL_CUTSCENE, [2910, 10335, 0], [2925, 10335]);
      scene.parts.khazard = scenes.actor(scene, KHAZARD_CUTSCENE, [2911, 10332, 0], [2926, 10337]);
      ctx.cinematic(player, true);
      ctx.music(player, THEME);
      ctx.later(player, 1, () => ctx.camera(player, [2910, 10333, 530], [2899, 10337, 330]));
      ctx.later(player, 2, () => {
        ctx.camera(player, [2915, 10335, 530], [2899, 10335, 330], 3, 0);
        scenes.fade(player, false);
      });
      ctx.later(player, 3, () => ctx.cutsceneWalk(player, [2909, 10334, 0]));
      ctx.later(player, 6, () => ctx.camera(player, [2917, 10335, 530], [2899, 10335, 330], 3, 0));
      ctx.later(player, 12, () => ctx.camera(player, [2919, 10337, 530], [2908, 10334, 330], 3, 0));
      ctx.later(player, 15, resume);
    });
  }

  /** Ticks 7130-7149: on to the barrier, where the assassin is at work. */
  function findAssassin(player, resume) {
    if (!inDungeon(player)) return resume();
    const scene = scenes.get(player);
    ctx.cutsceneWalk(player, [2917, 10334, 0]);
    scenes.walk(scene.parts.khazard, [2920, 10334, 0]);
    ctx.later(player, 9, () => {
      scenes.place(player, ASSASSIN_ROOM);
      scenes.removeActor(scene, scene.parts.khazard);
      scenes.removeActor(scene, scene.parts.hazeel);
      scene.parts.hazeel = null;
      scene.parts.khazard = scenes.actor(scene, KHAZARD_SWORD, [2928, 10343, 0], [2928, 10363]);
      scene.parts.assassin = scenes.actor(scene, ASSASSIN_CUTSCENE, [2927, 10352, 0], [2927, 10357]);
      ctx.camera(player, [2927, 10341, 494], [2927, 10358, 294]);
    });
    ctx.later(player, 10, () => {
      ctx.camera(player, [2927, 10343, 494], [2927, 10358, 294], 1, 0);
      ctx.cutsceneWalk(player, [2926, 10348, 0]);
      scenes.walk(scene.parts.khazard, [2928, 10347, 0]);
    });
    ctx.later(player, 17, () => scenes.face(scene.parts.assassin, [2927, 10347]));
    ctx.later(player, 19, resume);
  }

  // ------------------------------------------------------------------ talking to Hazeel and Khazard

  function talkMahjarrat({ player, npcId }) {
    if (!GHORROCK_TALK_IDS.has(npcId)) return false;
    const at = stage(player);
    if (at === STAGE.TELEPORT) {
      ctx.play(player, npcId, "more-mahjarrat-more-problems-talking-to-hazeel-or-general-khazard-after-declining-the-teleport");
      return true;
    }
    if (at >= STAGE.JHALLAN) {
      ctx.creature.aftermath(player);
      return true;
    }
    if (at === STAGE.CREATURE) {
      ctx.play(player, npcId, "more-mahjarrat-more-problems-talking-to-hazeel-after-encountering-the-strange-creature");
      return true;
    }
    const khazard = npcId !== HAZEEL_TALK;
    if (at >= STAGE.DUNGEON) {
      ctx.play(player, npcId, khazard
        ? "in-the-north-talking-to-khazard-after-reporting-to-hazeel"
        : "in-the-north-talking-to-hazeel-after-defeating-the-assassin-talking-to-hazeel-again");
      return true;
    }
    if (at < STAGE.ASSASSIN_DEAD) return false;
    if (khazard) {
      ctx.play(player, npcId, at === STAGE.ASSASSIN_DEAD
        ? "in-the-north-defeating-the-assassin" : "in-the-north-defeating-the-assassin-talking-to-khazard-again");
    } else {
      ctx.play(player, npcId, "in-the-north-talking-to-hazeel-after-defeating-the-assassin");
    }
    return true;
  }

  // ------------------------------------------------------------------ gates

  /** The wall swings out of the way for the walk through (live opens it two ticks). */
  function crossGate(player, gate) {
    const [x, y, z] = gate.tile;
    const [dx, dy] = ACROSS[gate.face];
    const from = ctx.source(player, player.getLocation());
    const onGate = from.getX() === x && from.getY() === y;
    if (!onGate && !(from.getX() === x + dx && from.getY() === y + dy)) return;
    ctx.flashLoc(player, LOC.GATE_OPEN, gate.tile, 0, gate.face, 3, gate.id);
    ctx.flashLoc(player, LOC.GATE_LEAF, [x + dx, y + dy, z], 0, (gate.face + 1) % 4, 3);
    ctx.forceWalk(player, onGate ? [x + dx, y + dy, z] : [x, y, z], 1);
  }

  function useGate(player, gate) {
    if (gate.id === LOC.GATE_DIRECTION) {
      if (dungeonFlag(player, DUNGEON.DIRECTION_GATE)) crossGate(player, gate);
      else directionLock.open(player);
      return;
    }
    if (gate.id === LOC.GATE_WORD) {
      if (dungeonFlag(player, DUNGEON.WORD_GATE)) crossGate(player, gate);
      else wordLock.open(player);
      return;
    }
    if (stage(player) >= STAGE.ICY_GATE) {
      crossGate(player, gate);
      return;
    }
    if (!ctx.has(player, ITEM.ICY_KEY) || stage(player) < STAGE.ICY_KEY) {
      player.sendMessage("The gate is locked. A small keyhole glints in the ice.");
      return;
    }
    ctx.advance(player, STAGE.ICY_GATE);
    ctx.take(player, ITEM.ICY_KEY, 1);
    ctx.box(player, "You use the icy key to unlock the gate.", [ITEM.ICY_KEY]);
    ctx.later(player, 3, () => crossGate(player, gate));
  }

  /** Live's way through the metal gate: it swings open and stays so (capture tick 7307). */
  function openMetalGate(player) {
    const scene = scenes.get(player);
    ctx.removeLoc(scene, scene.parts.metalGate);
    scene.parts.metalGate = ctx.sceneLoc(scene, LOC.METAL_GATE_OPEN, METAL_GATE_OPEN_TILE, 0, 2);
  }

  function solvedWordGate(player) {
    if (stage(player) < STAGE.DUNGEON) return;
    setDungeonFlag(player, DUNGEON.WORD_GATE);
    ctx.box(player, "You unlock the gate.");
  }

  function solvedDirectionGate(player) {
    if (stage(player) < STAGE.DUNGEON) return;
    setDungeonFlag(player, DUNGEON.DIRECTION_GATE);
    ctx.box(player, "You unlock the gate.");
  }

  // ------------------------------------------------------------------ chests and containers

  /** The chest swings open for two ticks (capture ticks 7397-7399, 7442-7444). */
  function chestOpens(player, tile, face, chestId) {
    ctx.anim(player, OPEN_CHEST_ANIM, 10);
    ctx.flashLoc(player, LOC.CHEST_OPENING, tile, 10, face, 2, chestId);
  }

  function giveNorthChest(player) {
    if (ctx.freeSlots(player) === 0) {
      player.sendMessage("You need at least one free inventory slot to take the chest.");
      return;
    }
    chestOpens(player, [2919, 10331, 0], 2, LOC.CHEST_NORTH);
    ctx.give(player, ITEM.ICY_CHEST);
    ctx.advance(player, STAGE.CHEST_OPENED);
    ctx.box(player, "You unlock the chest and find a smaller chest inside.", [ITEM.ICY_CHEST]);
  }

  function solvedNorthChest(player) {
    if (stage(player) === STAGE.DUNGEON) giveNorthChest(player);
  }

  function northChest(player) {
    const at = stage(player);
    if (at < STAGE.DUNGEON) return;
    if (at === STAGE.DUNGEON) {
      chestLock.open(player);
      return;
    }
    // A lost chest or key comes back, until the key has opened the gate.
    if (at === STAGE.CHEST_OPENED && !ctx.has(player, ITEM.ICY_CHEST)) return giveNorthChest(player);
    if (at === STAGE.ICY_KEY && !ctx.has(player, ITEM.ICY_KEY)) {
      ctx.give(player, ITEM.ICY_KEY);
      ctx.box(player, "You recover a key from within.", [ITEM.ICY_KEY]);
      return;
    }
    player.sendMessage("The chest is empty.");
  }

  /** The jewel's parts, or the jewel made of them, are already in the player's hands. */
  const hasShard = (player, shard) => ctx.has(player, shard) || ctx.has(player, ITEM.ANCIENT_JEWEL)
    || stage(player) >= STAGE.ICY_KEY;

  function westChest(player) {
    if (!dungeonFlag(player, DUNGEON.BRAZIERS_LIT)) {
      player.sendMessage("The chest is sealed shut.");
      return;
    }
    const needNote = !ctx.has(player, ITEM.SETTLEMENTS_NOTE);
    const needShard = !hasShard(player, ITEM.CHEST_SHARD);
    if (!needShard) {
      player.sendMessage("The chest is empty.");
      return;
    }
    if (ctx.freeSlots(player) < (needNote ? 2 : 1)) {
      player.sendMessage("You need more free inventory space to take the contents.");
      return;
    }
    chestOpens(player, [2916, 10327, 0], 1, LOC.CHEST_WEST);
    ctx.give(player, ITEM.SETTLEMENTS_NOTE);
    ctx.give(player, ITEM.CHEST_SHARD);
    ctx.box(player, "You open the chest and find an old note and a strange shard inside.",
      [ITEM.SETTLEMENTS_NOTE, ITEM.CHEST_SHARD]);
  }

  function search(player, itemId, found, empty = "You find nothing else of interest.") {
    if (ctx.has(player, itemId)) {
      player.sendMessage(empty);
      return;
    }
    if (ctx.freeSlots(player) === 0) {
      player.sendMessage("You need at least one free inventory slot.");
      return;
    }
    ctx.give(player, itemId);
    ctx.box(player, found, [itemId]);
  }

  function pillar(player) {
    if (!dungeonFlag(player, DUNGEON.LEVER_PULLED)) return;
    const needCipher = !ctx.has(player, ITEM.STRANGE_CIPHER);
    const needShard = !hasShard(player, ITEM.PILLAR_SHARD);
    if (!needShard) {
      player.sendMessage("You have already searched the pillar.");
      return;
    }
    ctx.later(player, 4, () => {
      if (ctx.freeSlots(player) < (needCipher ? 2 : 1)) {
        player.sendMessage("You need more free inventory space to take the contents.");
        return;
      }
      ctx.give(player, ITEM.STRANGE_CIPHER);
      ctx.give(player, ITEM.PILLAR_SHARD);
      ctx.box(player, "There's a small recess in the pillar, hidden behind a panel. You find an old cipher and a strange "
        + "shard in it.", [ITEM.STRANGE_CIPHER, ITEM.PILLAR_SHARD]);
    });
  }

  // ------------------------------------------------------------------ the lever

  function confirm(player, title, yes) {
    api.sendMultiChatboxPrompt(player, title, "Yes.", () => {
      if (inDungeon(player)) yes();
    }, "No.", () => {});
  }

  function fitHandle(player) {
    if (!ctx.has(player, ITEM.LEVER_HANDLE) || dungeonFlag(player, DUNGEON.LEVER_FITTED)) return;
    ctx.take(player, ITEM.LEVER_HANDLE, 1);
    setDungeonFlag(player, DUNGEON.LEVER_FITTED);
    ctx.anim(player, 832);
    ctx.box(player, "You replace the missing lever handle.", [], () =>
      confirm(player, "Pull the lever?", () => pullLever(player)));
  }

  function pullLever(player) {
    if (!dungeonFlag(player, DUNGEON.LEVER_FITTED) || dungeonFlag(player, DUNGEON.LEVER_PULLED)) return;
    setDungeonFlag(player, DUNGEON.LEVER_PULLED);
    ctx.anim(player, 798);
    ctx.sceneLoc(scenes.get(player), LOC.PILLAR, PILLAR_TILE, 10, 0);
    ctx.box(player, "As you pull the lever, you hear a strange click coming from the north east.");
  }

  function useLever(player) {
    if (dungeonFlag(player, DUNGEON.LEVER_PULLED)) return;
    if (dungeonFlag(player, DUNGEON.LEVER_FITTED)) return pullLever(player);
    if (!ctx.has(player, ITEM.LEVER_HANDLE)) {
      player.sendMessage("The lever mechanism is missing its handle. It could probably be found nearby.");
      return;
    }
    confirm(player, "Replace the lever handle?", () => fitHandle(player));
  }

  // ------------------------------------------------------------------ the braziers

  function lightBrazier(player, index) {
    if (dungeonFlag(player, DUNGEON.BRAZIERS_LIT)) return;
    if (!ctx.has(player, ITEM.TINDERBOX)) {
      player.sendMessage("You need a tinderbox to light the brazier.");
      return;
    }
    const lit = ctx.bits(player, ATTRIBUTE.BRAZIERS);
    if (index < lit) return;
    ctx.anim(player, LIGHT_ANIM);
    ctx.later(player, 4, () => {
      ctx.anim(player, 65535);
      const scene = scenes.get(player);
      if (index !== ctx.bits(player, ATTRIBUTE.BRAZIERS)) {
        resetBraziers(player, scene);
        player.sendMessage("The flame sputters out. They must be lit in a specific order.");
        return;
      }
      relight(scene, index, LOC.BRAZIER_LIT);
      player.setAttribute(ATTRIBUTE.BRAZIERS, index + 1);
      ctx.sync(player);
      if (index + 1 < BRAZIERS.length) {
        ctx.box(player, "You light the brazier with your tinderbox.", [ITEM.TINDERBOX]);
        return;
      }
      player.setAttribute(ATTRIBUTE.BRAZIERS, 0);
      setDungeonFlag(player, DUNGEON.BRAZIERS_LIT);
      ctx.box(player, "You light the brazier with your tinderbox and hear a click as you do so.", [ITEM.TINDERBOX]);
    });
  }

  function relight(scene, index, id) {
    const { tile, face } = BRAZIERS[index];
    ctx.removeLoc(scene, scene.parts.braziers[index]);
    scene.parts.braziers[index] = ctx.sceneLoc(scene, id, tile, 10, face);
  }

  function resetBraziers(player, scene) {
    for (let i = 0; i < ctx.bits(player, ATTRIBUTE.BRAZIERS); i++) relight(scene, i, LOC.BRAZIER);
    player.setAttribute(ATTRIBUTE.BRAZIERS, 0);
    ctx.sync(player);
  }

  const brazierAt = (location) => BRAZIERS.findIndex(({ tile }) => ctx.isAt(location, tile));

  // ------------------------------------------------------------------ clicks

  function dungeonObject(player, id, location) {
    if (id === LOC.EXIT) {
      scenes.end(player, false);
      player.moveTo(new Location(...OUTSIDE));
      return true;
    }
    const gate = GATES.find((entry) => entry.id === id);
    if (gate) {
      useGate(player, gate);
      return true;
    }
    // The map has the same gate in the south east room: Doors opens that one.
    if (id === LOC.METAL_GATE && ctx.isAt(location, METAL_GATE_TILE)) {
      openMetalGate(player);
      return true;
    }
    if (id === ctx.assassin.ESCAPE) {
      ctx.assassin.escape(player);
      return true;
    }
    const at = stage(player);
    if (id === LOC.CREVICE) {
      if (at >= STAGE.ICY_GATE) ctx.creature.enter(player);
      else player.sendMessage("The crevice is too narrow to squeeze through here.");
      return true;
    }
    if (at < STAGE.DUNGEON) return false;
    if (id === LOC.BARREL) {
      if (!dungeonFlag(player, DUNGEON.LEVER_FITTED)) {
        search(player, ITEM.LEVER_HANDLE, "You search the barrel and find a lever handle among the weapons inside.");
      } else player.sendMessage("You find nothing else of interest.");
    } else if (id === LOC.CRATE_MAP) {
      search(player, ITEM.ANCIENT_MAP, "You search the crate and find an ancient map of the empire's settlements.");
    } else if (id === LOC.CRATE_TINDERBOX) {
      search(player, ITEM.TINDERBOX, "You search the crate and find a tinderbox.");
    } else if (id === LOC.TABLE_DUKE) {
      search(player, ITEM.DUKE_NOTE, "You search the damaged table and find the Duke's note.");
    } else if (id === LOC.TABLE_NUMBERS) {
      search(player, ITEM.NUMBERS_NOTE, "You search the damaged table and find a numbers note.");
    } else if (id === LOC.CHEST_LETTER) {
      search(player, ITEM.TULLIA_LETTER, "You search the chest and find Tullia's letter.", "The chest is empty.");
    } else if (id === LOC.CHEST_LIST) {
      search(player, ITEM.STRANGE_LIST, "You search the chest and find a strange list.", "The chest is empty.");
    } else if (id === LOC.CHEST_WEST) {
      westChest(player);
    } else if (id === LOC.CHEST_NORTH) {
      northChest(player);
    } else if (id === LOC.PILLAR) {
      pillar(player);
    } else if (LEVER_IDS.has(id)) {
      useLever(player);
    } else if (id === LOC.BRAZIER) {
      const index = brazierAt(location);
      if (index < 0) return false;
      lightBrazier(player, index);
    } else {
      return false;
    }
    return true;
  }

  function object({ player }, id, location) {
    if (CAVE_IDS.has(id) && !ctx.sceneName(player)) return ctx.isAt(location, CAVE_TILE) && enterCave(player);
    if (inDungeon(player)) return dungeonObject(player, id, location);
    // The world's dungeon, after the quest.
    if (id === LOC.EXIT && stage(player) >= STAGE.COMPLETE) {
      player.moveTo(new Location(...OUTSIDE));
      return true;
    }
    return false;
  }

  /** Gates answer through Doors' door:toggle before object clicks reach the quest. */
  function claimGate(request) {
    if (request.handled || !request.player || !inDungeon(request.player)) return;
    const gate = GATES.find((entry) => entry.id === request.objectId);
    const isAt = (tile) => ctx.isAt(ctx.source(request.player, request.location), tile);
    if (gate) useGate(request.player, gate);
    else if (request.objectId === LOC.METAL_GATE && isAt(METAL_GATE_TILE)) openMetalGate(request.player);
    else if (request.objectId !== LOC.METAL_GATE_OPEN || !isAt(METAL_GATE_OPEN_TILE)) return;
    request.handled = true;
  }

  function itemOnObject(event, id, location) {
    const { player, itemId } = event;
    if (!inDungeon(player) || stage(player) < STAGE.DUNGEON) return false;
    if (itemId === ITEM.TINDERBOX && (id === LOC.BRAZIER || id === LOC.BRAZIER_LIT)) {
      const index = brazierAt(location);
      if (index >= 0) lightBrazier(player, index);
      return true;
    }
    if (itemId === ITEM.LEVER_HANDLE && LEVER_IDS.has(id)) {
      useLever(player);
      return true;
    }
    return false;
  }

  function itemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const ids = new Set([usedItemId, usedWithItemId]);
    if (ids.has(ITEM.PILLAR_SHARD) && ids.has(ITEM.CHEST_SHARD)) {
      ctx.take(player, ITEM.PILLAR_SHARD, 1);
      ctx.take(player, ITEM.CHEST_SHARD, 1);
      ctx.give(player, ITEM.ANCIENT_JEWEL);
      ctx.box(player, "The shards perfectly join together to make a jewel.", [ITEM.ANCIENT_JEWEL]);
      return true;
    }
    if (ids.has(ITEM.ANCIENT_JEWEL) && ids.has(ITEM.ICY_CHEST)) {
      ctx.take(player, ITEM.ICY_CHEST, 1);
      ctx.take(player, ITEM.ANCIENT_JEWEL, 1);
      ctx.give(player, ITEM.ICY_KEY);
      if (stage(player) === STAGE.CHEST_OPENED) ctx.setStage(player, STAGE.ICY_KEY);
      ctx.box(player, "You insert the jewel into the slot on the chest and it opens. You recover a key from within.",
        [ITEM.ICY_KEY]);
      return true;
    }
    return false;
  }

  const reach = (value, from) => (player) => {
    if (stage(player) >= from && stage(player) < value) ctx.setStage(player, value);
  };

  return {
    SCENE,
    OUTSIDE,
    openDungeon,
    placeMahjarrat,
    fadeInto,
    talk: { Hazeel: talkMahjarrat, "General Khazard": talkMahjarrat },
    actions: {
      qDWLCo: (event) => {
        event.wait = (resume) => arrive(event.player, resume);
      },
      "3yqRe-": (event) => {
        event.wait = (resume) => findAssassin(event.player, resume);
      },
      "2rSlND": ({ player }) => ctx.assassin.begin(player),
    },
    lines: [
      ["And let us hope it stays that way.", reach(STAGE.GUARD_DOOR, STAGE.ASSASSIN_DEAD)],
      ["This assassin must be found.", reach(STAGE.DUNGEON, STAGE.ASSASSIN_DEAD)],
    ],
    object,
    itemOnObject,
    itemOnItem,
    itemActions: Object.fromEntries(Object.entries(NOTES).map(([itemId, lines]) =>
      [itemId, ({ player }) => {
        player.sendMessage("(A simplified passcode hint, not the original note.)");
        for (const line of lines) player.sendMessage(line);
      }])),
    attach() {
      api.onCustomEvent("door:toggle", claimGate);
    },
  };
};
