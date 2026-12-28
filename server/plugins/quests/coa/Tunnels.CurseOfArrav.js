"use strict";

/**
 * The tunnels under Trollweiss Mountain (The Curse of Arrav): the way in and out, the rubble maze and Lamistard's tablets.
 *
 * Recorded (a rev 243 recording, ticks 9806-10437):
 * - The cave on the summit: the screen fades out the tick after arriving, three ticks later the player is in a private copy of
 *   the tunnels (coa 20 to 22), and two after that the screen fades in. The cellar's stairs up go the same way, a tick shorter.
 * - The rubble isn't on the map: the copy is given it on entry, in four roadblocks. Quest Helper (06da90f, RubbleSolverOne to
 *   Four) has the same pieces on the same tiles, so the layout is fixed.
 * - Mining a piece takes one layer off, and each side of a piece can be mined once: what is left names the sides already mined
 *   (mah3_rubble_1_south, mah3_rubble_2_west). Some pieces can't be mined, and five bring more rubble down on their east.
 * - A roadblock is behind the player once the piece at its far end is cleared (22 to 24 to 26 to 28 to 30), whatever else is
 *   left of it.
 *
 * Quest Helper has a list of its own for each of 22, 24, 26 and 28 that names no earlier roadblock, so a player who comes back
 * finds those cleared, and it starts the roadblock they were at from the beginning.
 *
 * Ours, for want of a source: how often a swing clears a piece (see FIRST_SWING_CLEARS), the message without a pickaxe, what
 * mining the fallen rubble says, and the way out and down from the fort. A finished player gets the plain map, where
 * the armoured zombies are (Wiki, Trollweiss Mountain tunnels: they are there once the quest is done).
 */

const { createQuestScenes } = require("../QuestScenes");

const SCENE = "curse-of-arrav-tunnels";
const RECOVERY_ATTRIBUTE = "curse-of-arrav:tunnels-exit";

/** The copy: the whole map square, chunks 344-351 by 1280-1287. */
const SOURCE_CHUNK = [344, 1280];
const SIZE_CHUNKS = 8;
const BOUNDS = [[2752, 2815, 10240, 10303, 0]];
const ENTRANCE = [2757, 10259, 0];
const CELLAR = [2811, 10266, 0]; // below the stairs
const FORT = [2856, 3868, 0]; // above them
const FORT_FACING = [2857, 3868];
const MOUNTAIN = [2807, 3859, 0]; // beside the tunnel's entrance
const MUSIC = { tunnels: 814, fort: 817 }; // Lamistard's Labyrinth, The North
const MINIMAP_VARBIT = 6719;
const MINIMAP_OFF = 2;

/** Ticks after arriving: the fade out, the minimap going dark (the cave only), the move, the fade in. */
const WAY_IN = { fadeOut: 1, minimapOff: 2, move: 4, fadeIn: 6 };
const STAIRS = { fadeOut: 1, move: 4, fadeIn: 5 };

/** Stages of the quest (docs in CurseOfArrav.Quest.js). */
const STAGE_TO_THE_TUNNELS = 18;
const STAGE_TUNNELS_ONCE_SKIPPED = 20;
const STAGE_FIRST_ROADBLOCK = 22;
const STAGE_TUNNELS_CLEARED = 29;
const STAGE_AT_FORT = 30;

/** Rubble the map square is given: [x, y, layers] to mine, [x, y] that brings more down, [x, y, rotation] that can't be mined. */
const ROADBLOCKS = [
  { stage: STAGE_FIRST_ROADBLOCK, next: 24, last: [2764, 10267],
    mine: [[2764, 10266, 2], [2764, 10267, 1], [2775, 10258, 1]],
    collapse: [],
    fixed: [[2763, 10266, 3], [2763, 10267, 0], [2774, 10258, 0], [2776, 10258, 1], [2777, 10258, 2], [2778, 10258, 3]] },
  { stage: 24, next: 26, last: [2770, 10281],
    mine: [[2766, 10278, 2], [2766, 10279, 3], [2766, 10280, 1], [2767, 10278, 1], [2767, 10279, 2], [2767, 10281, 2],
      [2767, 10282, 1], [2768, 10279, 1], [2768, 10281, 1], [2768, 10282, 2], [2769, 10281, 2], [2770, 10281, 1]],
    collapse: [[2768, 10280]],
    fixed: [[2768, 10278, 2], [2769, 10279, 3], [2767, 10280, 3], [2767, 10277, 0]] },
  { stage: 26, next: 28, last: [2793, 10285],
    mine: [[2792, 10285, 2], [2793, 10285, 1], [2790, 10282, 1], [2789, 10283, 2], [2790, 10283, 1], [2791, 10283, 2],
      [2789, 10285, 3], [2790, 10285, 1], [2791, 10285, 2], [2789, 10286, 1]],
    collapse: [[2791, 10282], [2789, 10284]],
    fixed: [[2793, 10284, 3], [2792, 10283, 1], [2793, 10283, 2], [2792, 10286, 3], [2793, 10286, 0], [2789, 10282, 2],
      [2790, 10286, 3], [2791, 10286, 2]] },
  { stage: 28, next: STAGE_TUNNELS_CLEARED, last: [2806, 10265],
    mine: [[2787, 10267, 3], [2788, 10267, 2], [2803, 10267, 1], [2802, 10266, 2], [2803, 10266, 3], [2804, 10266, 2],
      [2801, 10265, 1], [2802, 10265, 1], [2803, 10265, 2], [2804, 10265, 2], [2805, 10265, 1], [2806, 10265, 1]],
    collapse: [[2787, 10266], [2803, 10264]],
    fixed: [[2804, 10263, 3]] },
];
const FALLS_EAST = 1;

/** Lamistard's tablets, all four there on entry: item, tile and the interface it is read in. */
const TABLETS = [
  { item: 28816, name: "Stone tablet", at: [2764, 10278], group: "coa_tablet_1",
    text: "It is imperative I get as close to the ritual stone as I can. For too long the same few have horded the power while the rest of us have looked on from the outskirts. If only I could get close, maybe I'd become a force to be reckoned with in the next battle." },
  { item: 28817, name: "Granite tablet", at: [2768, 10284], group: "coa_tablet_2",
    text: "I have a cunning plan. I intend to dig some tunnels that will eventually lead directly under the stone, ensuring that this time I will be as close as possible. I have found the ideal site to start my work - an isolated mountainside reachable only via tunnel. No one will disturb me here." },
  { item: 28818, name: "Slate tablet", at: [2785, 10284], group: "coa_tablet_3",
    text: "I am making progress with the tunnels, although I hadn't appreciated what hard work it would be. As I'm going to be down here a little while, I have created some living quarters of sorts. I only wish I had some of that papyrus they've invented. Chiselling is so laborious." },
  { item: 28819, name: "Shale tablet", at: [2800, 10265], group: "coa_tablet_4",
    text: "I've wasted time digging tunnels the wrong way multiple times, and I now seem to have hit some sort of brick structure. My guess is a cellar belonging to one of the others. Maybe if I break into it, I can get my bearings. It will be dangerous though - I don't want to be detected." },
];
const TABLET_DESPAWN_TICKS = 65534;

const SIDES = ["north", "east", "south", "west"]; // the order the cache names them in
const MESSAGES = {
  swing: "You swing your pick at the rubble.",
  cleared: "You manage to clear some of the rubble.",
  collapsed: "You manage to clear the rubble, but doing so causes more to cave in to the east.",
  sideMined: "You have already mined this rubble as much as you can from this side.",
  impossible: "This rubble does not seem possible to clear.",
  noPickaxe: "You need a pickaxe to mine this rock. You do not have a pickaxe which you have the Mining level to use.",
};
const CLEAR_SOUND = 7821; // mah3_rocks_to_rubble
const MINING_XP = 12;
const SWING_AT = 1;
const IMPOSSIBLE_AT = 3;
/**
 * In the recording (88 Mining, a dragon pickaxe) 41 of 63 clearings came with the first swing and the other 22 with the second;
 * none took a third. How that depends on the level and the pickaxe isn't known, so everyone gets what was recorded.
 */
const FIRST_SWING_CLEARS = 41 / 63;

function roadblocksLeft(stage) {
  if (stage === STAGE_TUNNELS_ONCE_SKIPPED) return []; // saved in the cellar, before there was rubble
  return ROADBLOCKS.filter((roadblock) => stage <= roadblock.stage);
}

/** The gameval of a piece as it is now. */
function pieceName({ kind, layers, sides }) {
  if (kind === "fixed") return "mah3_tunnel_rubble_unbreakable";
  if (kind === "fallen") return "mah3_falling_impassable_rubble";
  if (kind === "collapse") return "mah3_tunnel_rubble_mine_collapse";
  if (!sides.length) return `mah3_tunnel_rubble_mine_${layers}`;
  return `mah3_rubble_${layers}_${SIDES.filter((side) => sides.includes(side)).join("_")}`;
}

function sideOf(at, { x, y }) {
  if (at.getY() !== y) return at.getY() > y ? "north" : "south";
  return at.getX() > x ? "east" : "west";
}

/**
 * `quest`: { stage(player), advance(player, stage), active(player), begun(player) } from the quest file. Answers its handlers
 * for the cave, the way out and the stairs.
 */
module.exports = function registerTunnels(api, quest) {
  const { core } = api;
  const { Animation, CacheDefinitions, ChatType, Item, ItemOnGroundManager, Location, ObjectManager, Skill } = core;
  const Scenes = createQuestScenes(api, { recoveryAttribute: RECOVERY_ATTRIBUTE, onEnd: stopMining });
  const travelling = new WeakSet();
  const miners = new WeakMap();

  // --- In, out, up and down

  /** Fades out, moves the player with `arrive` and fades in. One who was taken elsewhere meanwhile stays there. */
  function travel(player, times, arrive) {
    if (travelling.has(player)) return;
    travelling.add(player);
    const from = player.getLocation().clone();
    let arrived = false;
    player.getMovementQueue().reset().setBlockMovement(true);
    const minimap = (state) => player.getPacketSender().sendVarbit(MINIMAP_VARBIT, state);
    Scenes.later(player, times.fadeOut, () => Scenes.fade(player, true));
    if (times.minimapOff) Scenes.later(player, times.minimapOff, () => minimap(MINIMAP_OFF));
    Scenes.later(player, times.move, () => {
      if (!player.getLocation().equals(from) || player.getHitpoints() <= 0) return;
      arrived = true;
      arrive();
    });
    Scenes.later(player, times.fadeIn, () => {
      travelling.delete(player);
      player.getMovementQueue().setBlockMovement(false);
      minimap(0);
      if (arrived) Scenes.fade(player, false);
      else Scenes.closeFade(player);
    });
  }

  function unlockMusic(player, trackId) {
    api.emitCustomEvent("music:unlock-track", { player, trackId });
  }

  function openTunnels(player, at) {
    if (quest.stage(player) === STAGE_TO_THE_TUNNELS) quest.advance(player, STAGE_FIRST_ROADBLOCK);
    const scene = Scenes.open(player, SCENE, BOUNDS,
      { canTeleport: () => null, npcAggression: () => null, multi: true, musicTrack: MUSIC.tunnels },
      { instance: { sourceChunk: SOURCE_CHUNK, size: SIZE_CHUNKS }, at, exit: MOUNTAIN });
    scene.rubble = new Set();
    for (const { mine, collapse, fixed, ...roadblock } of roadblocksLeft(quest.stage(player))) {
      for (const [x, y, layers] of mine) addPiece(scene, { kind: "mine", x, y, layers, sides: [], roadblock });
      for (const [x, y] of collapse) addPiece(scene, { kind: "collapse", x, y });
      for (const [x, y, face] of fixed) addPiece(scene, { kind: "fixed", x, y, face });
    }
    for (const { item, at: [x, y] } of TABLETS) {
      Scenes.prop(ItemOnGroundManager.registerLocation(player, new Item(item, 1), Scenes.tileFor(scene, [x, y, 0]), scene.area,
        { goesGlobal: false, despawnDelay: TABLET_DESPAWN_TICKS }));
    }
  }

  function enter(player) {
    if (quest.stage(player) < STAGE_TO_THE_TUNNELS) return;
    travel(player, WAY_IN, () => {
      if (quest.active(player)) openTunnels(player, ENTRANCE);
      else player.moveTo(new Location(...ENTRANCE));
      unlockMusic(player, MUSIC.tunnels);
    });
  }

  function leave(player) {
    Scenes.end(player, false);
    player.moveTo(new Location(...MOUNTAIN));
  }

  function climbUp(player) {
    if (!quest.begun(player)) return;
    travel(player, STAIRS, () => {
      Scenes.end(player, false);
      player.moveTo(new Location(...FORT));
      Scenes.face(player, FORT_FACING);
      quest.advance(player, STAGE_AT_FORT);
      unlockMusic(player, MUSIC.fort);
    });
  }

  function climbDown(player) {
    travel(player, STAIRS, () => {
      if (quest.active(player)) openTunnels(player, CELLAR);
      else player.moveTo(new Location(...CELLAR));
    });
  }

  // --- The rubble

  function addPiece(scene, piece) {
    piece.object = Scenes.loc(scene, { id: CacheDefinitions.getLocId(pieceName(piece)), x: piece.x, y: piece.y, face: piece.face ?? 0 });
    scene.rubble.add(piece);
  }

  function removePiece(scene, piece) {
    ObjectManager.deregister(piece.object, true);
    scene.locs.splice(scene.locs.indexOf(piece.object), 1);
    scene.rubble.delete(piece);
  }

  function pickaxeOf(player) {
    const request = { player, pickaxe: null };
    api.emitCustomEvent("mining:best-pickaxe", request);
    return request.pickaxe;
  }

  function rollInterval(pickaxe) {
    const request = { pickaxe, ticks: null };
    api.emitCustomEvent("mining:roll-interval", request);
    return request.ticks ?? pickaxe.attemptIntervalTicks;
  }

  function stopMining(player) {
    miners.get(player)?.stop();
  }

  function mine({ player, object }) {
    const scene = Scenes.get(player);
    const piece = [...scene?.rubble ?? []].find((entry) => entry.object === object || entry.object.getLocation().equals(object?.getLocation?.()));
    if (!piece) return false;
    stopMining(player);
    if (!pickaxeOf(player)) {
      player.sendMessage(MESSAGES.noPickaxe);
      return true;
    }
    if (piece.sides?.includes(sideOf(Scenes.toSource(player), piece))) {
      player.sendMessage(MESSAGES.sideMined);
      return true;
    }
    swing(player, scene, piece);
    return true;
  }

  /** The swings at one piece, until it gives or the player does something else. */
  function swing(player, scene, piece) {
    const start = player.getLocation().clone();
    const impossible = piece.kind === "fixed" || piece.kind === "fallen";
    let ticks = 0;
    let due = null;
    let missed = false;
    const task = new core.Task(1, player.getIndex(), false);
    task.stop = () => {
      core.Task.prototype.stop.call(task);
      if (miners.get(player) !== task) return;
      miners.delete(player);
      player.performAnimation(new Animation(-1));
    };
    task.execute = () => {
      const pickaxe = pickaxeOf(player);
      if (!player.isRegistered() || player.getHitpoints() <= 0 || Scenes.get(player) !== scene || !scene.rubble.has(piece)
        || !player.getLocation().equals(start) || player.getMovementQueue().size() > 0 || !pickaxe) {
        task.stop();
        return;
      }
      ticks++;
      if (ticks === SWING_AT) {
        if (!impossible) player.getPacketSender().sendTypedMessage(ChatType.SPAM, MESSAGES.swing);
        player.performAnimation(pickaxe.animation);
        due = impossible ? IMPOSSIBLE_AT : Math.max(SWING_AT + 1, pickaxe.attemptIntervalTicks);
        return;
      }
      // A miss shows the tick before the rubble would have given: another swing.
      if (!impossible && !missed && ticks === due - 1 && Math.random() >= FIRST_SWING_CLEARS) {
        missed = true;
        player.performAnimation(pickaxe.animation);
        due = ticks + rollInterval(pickaxe);
        return;
      }
      if (ticks < due) return;
      task.stop();
      if (impossible) player.sendMessage(MESSAGES.impossible);
      else clear(player, scene, piece);
    };
    miners.set(player, task);
    core.TaskManager.submit(task);
  }

  /** One layer off, from the side the player is on. */
  function clear(player, scene, piece) {
    const { x, y, roadblock } = piece;
    const collapses = piece.kind === "collapse";
    player.sendMessage(collapses ? MESSAGES.collapsed : MESSAGES.cleared);
    player.getPacketSender().sendSound(CLEAR_SOUND, 255, 0);
    player.getSkillManager().addExperiences(Skill.MINING, MINING_XP);
    removePiece(scene, piece);
    if (collapses) {
      addPiece(scene, { kind: "fallen", x: x + FALLS_EAST, y });
      return;
    }
    if (piece.layers > 1) {
      piece.layers--;
      piece.sides.push(sideOf(Scenes.toSource(player), piece));
      addPiece(scene, piece);
      return;
    }
    if (x === roadblock.last[0] && y === roadblock.last[1]) quest.advance(player, roadblock.next);
  }

  // --- The tablets

  function read(tablet) {
    return function readTablet({ player, itemId }) {
      if (itemId !== tablet.item) return false;
      const sender = player.getPacketSender();
      sender.sendString(tablet.text, CacheDefinitions.getComponentId(`${tablet.group}:text`));
      sender.sendInterface(CacheDefinitions.getInterfaceId(tablet.group));
      return true;
    };
  }

  api.onObjectInteraction("Rubble", { Mine: mine });
  for (const tablet of TABLETS) api.onItemAction(tablet.name, { Read: read(tablet) });

  return { enter, leave, climbUp, climbDown };
};

module.exports._test = { ROADBLOCKS, TABLETS, FIRST_SWING_CLEARS, pieceName, roadblocksLeft };
