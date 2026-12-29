/**
 * The Blood Moon Rises: the flight through the Sotfa Forest (docs/sotfa-forest.md, #8586).
 *
 * One private area per player over the forest's static map. `sotfa_forest_encounter_completed`
 * (varbit 15605) counts the sections 0-6; the doors (loc 61047, "Enter") carry the player on.
 * Sections are data in SECTIONS: where the player arrives and what spawns, so a later section
 * adds an entry and its own handlers, not a new flow.
 */
const calledOffDeath = require("./Death.TheBloodMoonRises");

const STATE_ATTRIBUTE = "quest.the_blood_moon_rises.sotfa-forest";
const IN_FOREST_VARBIT = 15604;
const SECTION_VARBIT = 15605;
const DOOR_ID = 61047;
const BOUNDS = Object.freeze({ minX: 2896, maxX: 3050, minY: 7810, maxY: 7935 });
const CAMP = Object.freeze({ x: 2960, y: 7820 });
const JOURNAL_ITEM = 33794;
const JOURNAL_TILE = Object.freeze({ x: 2961, y: 7820 });
const AMBUSH_ARRIVAL = Object.freeze({ x: 2991, y: 7828 });
const SCENE_NAME = "Sotfa Forest";
// The copy holds the forest's chunks: x 362-381 and y 976-991 (tiles 2896-3055, 7808-7935).
const COPY_CHUNKS_X = 20;
const COPY_CHUNKS_Y = 16;
// The darkwood trees (rsprox 4288, 19732-20600): fresh -> wedge cut on one side (chopped) -> felled from
// another side (stump); a stump is climbed over, three tiles across. The diary tree gives the diary
// on its first wedge (tick 19982, varbit 15606).
const TREE_FRESH = Object.freeze([61952, 61955, 61958]);
const TREE_CHOPPED = Object.freeze([61953, 61956, 61959]);
const TREE_STUMP = Object.freeze([61954, 61957, 61960]);
const AXE_STUMP = 61961, AXE_STUMP_EMPTY = 61962;
// The stump's axe comes back 149 ticks after it is taken (rsprox 4288: taken at 19729, the stump holds an axe again at 19878).
const AXE_STUMP_TILE = Object.freeze({ x: 2960, y: 7890 }), AXE_STUMP_RESPAWN_TICKS = 149;
const BRONZE_AXE = 1351, ROTTEN_DIARY = 33795, DIARY_VARBIT = 15606;
const DIARY_TREE = Object.freeze({ x: 2982, y: 7915 });
const CHOP_ANIMATION = 879, CLIMB_ANIMATION = 840, CHOP_TICKS = 3;
// Blood_moon_rises_p2: the wedge cut sounds 11987 and the felling 11986 on the loc-change tick; climbing a stump sounds 2453 (delay 10).
const WEDGE_SOUND = 11987, FELL_SOUND = 11986, CLIMB_SOUND = 2453;
const NASTY_TREES = Object.freeze([[2977, 7902], [2992, 7898], [2984, 7913], [2964, 7892], [2988, 7923], [2960, 7922]]);
const NASTY_TREE_ID = 16239;
// The "odd trees" (sotfa_forest_nasty_tree, 2x2) swing at a player who ends a tick within a tile of them: the swing
// and its hit land together the next tick, wherever the player has gone by then, then every 5 ticks (rsprox 4288: the tree at (2977,7902) hit for 6 at
// 19843, 19848 and 19853 while the player stood west of it, and at 20121, 20212, 20219 and 20435, each the tick
// after the player stepped next to it, 20212 and 20435 as the player ran on out of reach; tree animation 14277, the player's parry 4177). Only that tree came into
// reach in the recording; the other five are given the same swing.
const NASTY_TREE_HIT = 6, NASTY_TREE_EVERY = 5, NASTY_TREE_ANIMATION = 14277, PARRY_ANIMATION = 4177;
const TREE_MESSAGES = Object.freeze({
  wedge: "You cut a deep wedge into the tree, but it doesn't fall. It will need cutting from a different angle.",
  again: "The tree has already been chopped from this direction. It now needs cutting from a different angle.",
  felled: "You manage to cut down the tree.",
  blocked: "You can't climb over this part of the tree as there's something in the way on the other side of it.",
  axe: "You take an axe from the stump.",
  noRoom: "You don't have enough room for the axe.",
  diary: "You find a disgusting, mouldy diary buried within the<br>tree as you cut it.", // the box's own break (19982)
});
const DELVE_MESSAGE = "You delve deeper into the forest...";
// No recording or Wiki text for trying to leave with enemies standing (the recorded player killed every vyre and
// nylocas before the door, and the Wiki's guide has them fought off first); these lines are ours and say what is needed.
const VYRES_REMAIN = "The vyres block your way. You'll have to fight them off first.";
const NYLOCAS_REMAIN = "The nylocas swarm around you. You'll have to fight them off first.";
// "Prey" unlocks as the camp loads (rsprox 4288, tick 19510: midi_song_v2 882 and the unlock message).
const PREY_TRACK = 882;

// rsprox 4288: tiles of the doors (id 61047) and where each leads; `from` is the section the
// player must have reached (the 15605 value) to use it.
const CAVE_ENTRANCE_ID = 61992, CAVE_EXIT_ID = 61995;
const DOORS = Object.freeze([
  { id: DOOR_ID, x: 2951, y: 7821, from: 0, to: 1 },
  { id: DOOR_ID, x: 2960, y: 7864, from: 1, to: 2 },
  { id: DOOR_ID, x: 2993, y: 7924, from: 2, to: 3 },
  { id: CAVE_ENTRANCE_ID, x: 2928, y: 7892, from: 3, to: 4, message: "You enter the cave..." },
  { id: CAVE_EXIT_ID, x: 2993, y: 7866, from: 4, to: 5, message: "You exit the cave..." },
  { id: DOOR_ID, x: 2912, y: 7852, from: 5, to: 6 },
  { id: DOOR_ID, x: 3041, y: 7885, from: 6, to: 7 },
]);

// Maxilla beasts (blind, 2x2; rsprox 4288, ticks 20604-20810): two patrol a line, one wanders; they cannot be
// attacked. A beast that hears the player charges with a red warning (Blood_moon_rises_p2.txt): running near one is
// "quick movements" (lines 7985 and 8134, knocked back for 45 and 39 the tick after), walking up to one is "moving"
// (line 8961, a player 2.5 tiles off, hit for 43). The hit is the Wiki's 30-50; the hearing ranges, the reach and the
// cooldown are this module's choice (Ours).
// Ticks (item 33793): after the diary, about half the cuts put one in the bag (rsprox 4288: none in the ~20 cuts
// before the diary at 19982, then 14 in the 29 cuts after it, each on the cut's own tick) and so did 2 of 3
// grabbed serpents, each with its message. A tick also turned up in the bag at 21061, on a lash, with no message
// (plucked at 21066); that one is not modelled. It bites for 1 every 18 ticks until plucked (bites at 20750,
// 20768; 21041, 21059). Two more ticks in the recording have no clear cause (19566 in the camp shop, 21147 on the
// last door) and are not modelled.
const TICK_ITEM = 33793, TICK_BITE_EVERY = 18, TICK_CHANCE = 0.5;
const TICK_MESSAGES = Object.freeze({
  crawl: "<col=ff3045>You feel something crawl into your inventory...",
  full: "You don't have enough inventory space.",
  pluck: "You pluck the tick from your flesh.",
});
// Blood serpents (16238), grabbed with Wrangle; three dead ones make a rope for the swing tree (ticks 21003-21151).
const SERPENT_ID = 16238, DEAD_SERPENT = 33791, SERPENT_ROPE = 33792;
const SERPENTS = Object.freeze([[3040, 7914], [3037, 7904], [3027, 7902]]);
// 3 grabs in 5 tries in the recording (21032-21092). A try shows the pick-up animation (827) and settles the next
// tick; a serpent that lashes out bites (14159) and hits for 5 one tick after (21034/21035, 21061/21062).
const SERPENT_GRAB_CHANCE = 0.6, SERPENT_BITE = 5, SERPENT_BITE_ANIMATION = 14159, PICKUP_ANIMATION = 827;
const ROPE_TREE_BODY = 61951, ROPE_TREE_BARE = 61950, ROPE_TREE_TIED = 61949;
const ROPE_TREE_TILE = Object.freeze({ x: 3040, y: 7894 });
const SWING_TO = Object.freeze({ x: 3040, y: 7890 });
// The swing (rsprox 4288: human_ropeswing_long 751 at 21144, the message a tick later at 21145).
const SWING_ANIMATION = 751;
const SERPENT_MESSAGES = Object.freeze({
  lash: "<col=ff3045>The serpent sees you coming and lashes out!</col>",
  grab: "You grab the serpent!",
  rope: "You fashion a length of rope from the dead serpents.",
  tie: "You tie the rope to the tree...",
  swing: "You swing across the gap...",
});
// Spines (item 33790): 50 on the floor on arrival; nylocas come in from both sides in waves, grey (melee) and
// green (ranged), and only a hit of their own style hurts them (the Wiki: as in the Theatre of Blood).
const SPINE_ITEM = 33790, SPINE_COUNT = 50, SPINE_TILE = Object.freeze({ x: 2908, y: 7837 });
// The nest's Dead venator gives fifty more on each harvest, with a message and the pick-up sound (Blood_moon_rises_p2.txt
// lines 9858-10022: 50, 100, 150, 200 spines, synth 2582 each time).
const DEAD_VENATOR = 61970;
const SPINE_HARVEST_SOUND = 2582;
const SPINE_HARVEST_MESSAGE = "You harvest some spines from the dead venator. They look like they could do some damage when thrown around.";
const NYLOCAS = Object.freeze({ melee: { incoming: 16234, fighting: 16236 }, ranged: { incoming: 16235, fighting: 16237 } });
const NYLOCAS_TURN_TICKS = 1;
const NYLOCAS_WAVES = Object.freeze([ // [tick after arrival, style, x, y] (rsprox 4288: arrival 20845, adds 20857-20941)
  [12, "melee", 2902, 7846], [16, "melee", 2923, 7847], [20, "ranged", 2923, 7846], [20, "ranged", 2902, 7847],
  [32, "melee", 2923, 7847], [32, "ranged", 2902, 7846], [36, "ranged", 2923, 7846], [36, "melee", 2902, 7847],
  [56, "melee", 2923, 7846], [56, "melee", 2923, 7847], [56, "melee", 2902, 7846], [56, "melee", 2902, 7847],
  [68, "melee", 2923, 7846], [68, "ranged", 2923, 7847], [68, "melee", 2902, 7846], [68, "ranged", 2902, 7847],
  [76, "ranged", 2923, 7847], [80, "melee", 2902, 7846], [84, "ranged", 2923, 7846], [96, "melee", 2902, 7847],
]);
const MAXILLA_ID = 16233;
const MAXILLA = Object.freeze([
  { x: 2907, y: 7915, patrol: { axis: "x", min: 2907, max: 2923, dir: 1 } },
  { x: 2916, y: 7893, patrol: { axis: "x", min: 2903, max: 2923, dir: -1 } },
  { x: 2917, y: 7905, wander: { minX: 2913, maxX: 2921, minY: 7904, maxY: 7909 } },
]);
const MAXILLA_HEARS = 6;
// Ours: a walking player is heard closer in (the one recorded case stood 2.5 tiles from the beast).
const MAXILLA_HEARS_WALKING = 3;
const MAXILLA_MESSAGES = Object.freeze({
  running: "<col=ff3045>A nearby maxilla beast hears your quick movements...</col>",
  walking: "<col=ff3045>A nearby maxilla beast hears you moving...</col>",
});
const MAXILLA_HIT = Object.freeze([30, 50]);
// p2: the beast's attack (14180) knocks a running player back three tiles with knockback_50 (14396)
// or a walking one in place with knockback_30 (14395), both with stunned_3cycle (3994) over the player.
const MAXILLA_KNOCKBACK = Object.freeze({ attack: 14180, running: 14396, walking: 14395, stun: 3994 });
const MAXILLA_COOLDOWN = 10;

// Ancient feral vyres: two fight; when the first of them dies the other two come (rsprox 4288: vyre 2 goes at
// 19619 and vyres 3 and 4 are added that tick; one recording, so a timer at +24 is not ruled out). Every
// VYRE_SWAP_EVERY ticks the front one swaps with one waiting, who heals while away (swaps 19607, 19625, 19642,
// 19664; heals of 14 four ticks after, 19629 and 19646).
const VYRES = Object.freeze({ first: [[16229, 2958, 7856], [16230, 2962, 7856]], later: [[16231, 2958, 7856], [16232, 2962, 7856]] });
const VYRE_SWAP_EVERY = 18;
const VYRE_HEAL_DELAY = 4;
const VYRE_HEAL = 14;
const VYRE_FRONT = Object.freeze({ x: 2961, y: 7852 });
const VYRE_BACK = Object.freeze({ x: 2962, y: 7851 });

module.exports = function registerSotfaForest({ api, stage, STAGE, nativeStage, startAmbush, Scenes, shots }) {
  const { Location, World, Item } = api.core;

  const state = (player) => player.getAttribute(STATE_ATTRIBUTE) ?? null;
  const save = (player, next) => player.setAttribute(STATE_ATTRIBUTE, next);
  const sender = (player) => player.getPacketSender?.();
  const sceneOf = (player) => {
    const scene = Scenes.get(player);
    return scene?.name === SCENE_NAME ? scene : null;
  };
  /** Per-run data of the scene (monsters, timers); the scene is the player's copy of the forest. */
  const runOf = (scene) => (scene.run ??= {});

  // ---------------------------------------------------------------- vyres

  function attack(scene, npc) {
    npc.setMultiCombat?.(true);
    npc.getCombat?.().attack?.(scene.owner);
  }

  function startVyres(scene) {
    const run = runOf(scene);
    const v = run.vyre = { startedAt: World.getProcessCycle(), front: null, waiting: null, reserve: [], heals: [], nextSwap: 0, joined: false };
    const [a, b] = VYRES.first.map(([id, x, y]) => Scenes.actor(scene, id, [x, y, 0], [VYRE_FRONT.x, VYRE_FRONT.y]));
    for (const npc of [a, b]) if (npc) attack(scene, npc);
    v.front = a;
    v.waiting = b;
    v.nextSwap = v.startedAt + 12;
  }

  const alive = (npc) => !!npc && npc.isRegistered?.() && npc.getHitpoints() > 0;

  /** All four vyres down: the other two have come (the first death brings them) and none still stands. */
  function vyresDefeated(scene) {
    const v = runOf(scene).vyre;
    return !v || (v.joined && ![v.front, v.waiting, ...v.reserve].some(alive));
  }

  function tickVyres(scene) {
    const v = runOf(scene).vyre;
    if (!v) return;
    const now = World.getProcessCycle();
    for (const heal of [...v.heals]) {
      if (now < heal.at) continue;
      v.heals.splice(v.heals.indexOf(heal), 1);
      if (alive(heal.npc)) heal.npc.setHitpoints(Math.min(heal.npc.getMaxHitpoints(), heal.npc.getHitpoints() + VYRE_HEAL));
    }
    if (now < v.nextSwap) return;
    v.nextSwap = now + VYRE_SWAP_EVERY;
    if (!alive(v.front)) v.front = [v.waiting, ...v.reserve].find(alive) ?? null;
    const other = [v.waiting, ...v.reserve].find((npc) => alive(npc) && npc !== v.front);
    if (!alive(v.front) || !other) return;
    const frontTile = v.front.getLocation();
    const otherTile = other.getLocation();
    v.front.moveTo(new Location(otherTile.getX(), otherTile.getY(), otherTile.getZ()));
    other.moveTo(new Location(frontTile.getX(), frontTile.getY(), frontTile.getZ()));
    v.heals.push({ npc: v.front, at: now + VYRE_HEAL_DELAY });
    attack(scene, other);
    v.waiting = v.front;
    v.front = other;
  }

  // ---------------------------------------------------------------- trees

  /** A loc of the player's copy replaced by another id on the same tile (the copy's own goes first). */
  function swapLoc(scene, object, id) {
    const at = Scenes.toSource(scene.owner, object.getLocation());
    api.core.ObjectManager.deregister(object, true);
    const index = scene.locs.indexOf(object);
    if (index >= 0) scene.locs.splice(index, 1);
    return Scenes.loc(scene, { id, x: at.getX(), y: at.getY(), z: at.getZ(), type: object.getType(), face: object.getFace() });
  }

  const hasAxe = (player) => {
    const named = (item) => typeof item?.getId === "function" && /(^|\s)(axe|battleaxe)$/i.test(api.core.CacheDefinitions.getItem(item.getId())?.name ?? "");
    return player.getInventory().getItems().some(named) || player.getEquipment().getItems().some(named);
  };

  /** Which side of a 2x2 tree the player stands on, from the tree's south-west tile (all in the copy). */
  function sideOf(player, tree) {
    const at = player.getLocation(), base = tree.getLocation();
    const dx = at.getX() < base.getX() ? base.getX() - at.getX() : at.getX() > base.getX() + 1 ? at.getX() - base.getX() - 1 : 0;
    const dy = at.getY() < base.getY() ? base.getY() - at.getY() : at.getY() > base.getY() + 1 ? at.getY() - base.getY() - 1 : 0;
    if (dx >= dy) return at.getX() < base.getX() ? "west" : "east";
    return at.getY() < base.getY() ? "south" : "north";
  }

  const hasRoom = (inventory, itemId) => (inventory.getAddableAmount?.(new Item(itemId, 1)) ?? inventory.getFreeSlots?.() ?? 1) >= 1;

  /** The recording's boxes: a messagebox (no room for the axe, 19723) or an objectbox with an item (the axe 19729, the diary 19982, the rope 21111). */
  function tellBox(player, text, itemId = null) {
    const { DialogueChainBuilder, EndDialogue, ItemStatementDialogue, StatementDialogue } = api.core;
    const box = itemId === null ? new StatementDialogue(0, text) : new ItemStatementDialogue(0, itemId, text);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(box).add(new EndDialogue(1)));
  }

  function chop(scene, event, object) {
    const player = scene.owner;
    const run = runOf(scene);
    run.trees ??= new Map();
    const key = Scenes.toSource(player, object.getLocation());
    const mark = `${key.getX()},${key.getY()}`;
    const fresh = TREE_FRESH.indexOf(object.getId());
    const done = run.trees.get(mark);
    const side = sideOf(player, object);
    if (fresh < 0 && done?.side === side) { player.sendMessage(TREE_MESSAGES.again); return; }
    // The Woodcutting plugin's line for a tree with no axe (no recording shows this case here).
    if (!hasAxe(player)) { player.sendMessage("You need an axe to chop down this tree.<br>You do not have an axe which you have the woodcutting level to use."); return; }
    player.performAnimation(new api.core.Animation(CHOP_ANIMATION));
    Scenes.later(player, CHOP_TICKS, () => {
      if (sceneOf(player) !== scene) return;
      player.performAnimation(new api.core.Animation(-1));
      const index = fresh >= 0 ? fresh : TREE_CHOPPED.indexOf(object.getId());
      if (fresh >= 0) {
        run.trees.set(mark, { side });
        swapLoc(scene, object, TREE_CHOPPED[index]);
        sender(player)?.sendSoundEffect?.(WEDGE_SOUND, 1, 0);
        player.sendMessage(TREE_MESSAGES.wedge);
        giveTick(player);
        if (key.getX() === DIARY_TREE.x && key.getY() === DIARY_TREE.y && !state(player)?.diary) giveDiary(player);
      } else {
        swapLoc(scene, object, TREE_STUMP[index]);
        sender(player)?.sendSoundEffect?.(FELL_SOUND, 1, 0);
        player.sendMessage(TREE_MESSAGES.felled);
        giveTick(player);
      }
    });
  }

  function giveDiary(player) {
    sender(player)?.sendVarbit?.(DIARY_VARBIT, 1);
    save(player, { ...state(player), diary: true });
    api.getItemOnGroundManager?.()?.registerLocation?.(player, new Item(ROTTEN_DIARY, 1), player.getLocation());
    tellBox(player, TREE_MESSAGES.diary, ROTTEN_DIARY);
  }

  function climb(scene, object) {
    const player = scene.owner;
    const at = player.getLocation(), base = object.getLocation();
    const side = sideOf(player, object);
    const step = { west: [3, 0], east: [-3, 0], south: [0, 3], north: [0, -3] }[side];
    const target = new Location(at.getX() + step[0], at.getY() + step[1], at.getZ());
    const clip = api.core.RegionManager.getClipping(target.getX(), target.getY(), target.getZ(), scene.area);
    if ((clip & api.core.RegionManager.BLOCKED_MASK) !== 0) { player.sendMessage(TREE_MESSAGES.blocked); return; }
    player.performAnimation(new api.core.Animation(CLIMB_ANIMATION));
    sender(player)?.sendSoundEffect?.(CLIMB_SOUND, 1, 10);
    player.moveTo(target);
  }

  function takeAxe(scene, object) {
    const player = scene.owner;
    if (!hasRoom(player.getInventory(), BRONZE_AXE)) { tellBox(player, TREE_MESSAGES.noRoom); return; }
    player.getInventory().adds(BRONZE_AXE, 1);
    swapLoc(scene, object, AXE_STUMP_EMPTY);
    runOf(scene).axeTakenAt = World.getProcessCycle();
    tellBox(player, TREE_MESSAGES.axe, BRONZE_AXE);
  }

  function propEvent(event) {
    const player = event.player;
    const scene = player && sceneOf(player);
    if (!scene || event.handled || event.clickType !== 1 || !event.object) return;
    const id = event.object.getId();
    if (TREE_FRESH.includes(id) || TREE_CHOPPED.includes(id)) { event.handled = true; chop(scene, event, event.object); }
    else if (TREE_STUMP.includes(id)) { event.handled = true; climb(scene, event.object); }
    else if (id === AXE_STUMP) { event.handled = true; takeAxe(scene, event.object); }
    else if (id === ROPE_TREE_TIED) { event.handled = true; swing(scene); }
    else if (id === DEAD_VENATOR) { event.handled = true; harvestVenator(player); }
  }

  function tickAxeStump(scene) {
    const run = runOf(scene);
    if (run.axeTakenAt == null || World.getProcessCycle() - run.axeTakenAt < AXE_STUMP_RESPAWN_TICKS) return;
    run.axeTakenAt = null;
    const empty = core_objectAt(scene, AXE_STUMP_TILE, AXE_STUMP_EMPTY);
    if (empty) swapLoc(scene, empty, AXE_STUMP);
  }

  function startTrees(scene) {
    runOf(scene).nastyTrees = NASTY_TREES.map(([x, y]) => ({ npc: Scenes.actor(scene, NASTY_TREE_ID, [x, y, 0]), next: 0 }))
      .filter((tree) => tree.npc);
  }

  function tickNastyTrees(scene) {
    const trees = runOf(scene).nastyTrees;
    if (!trees) return;
    const player = scene.owner;
    const now = World.getProcessCycle();
    const here = Scenes.toSource(player);
    for (const tree of trees) {
      if (!tree.npc.isRegistered?.()) continue;
      const at = Scenes.toSource(player, tree.npc.getLocation());
      const size = tree.npc.size?.() || 2;
      const dx = Math.max(at.getX() - here.getX(), here.getX() - (at.getX() + size - 1), 0);
      const dy = Math.max(at.getY() - here.getY(), here.getY() - (at.getY() + size - 1), 0);
      if (Math.max(dx, dy) > 1 || now + 1 < tree.next) continue;
      // The area runs after the player's hits this tick, so the swing is a task for the next one: tasks run before
      // the player's turn, and the hit lands with the animation.
      tree.next = now + 1 + NASTY_TREE_EVERY;
      Scenes.later(scene, 1, () => {
        if (!tree.npc.isRegistered?.() || sceneOf(player) !== scene) return;
        tree.npc.performAnimation(new api.core.Animation(NASTY_TREE_ANIMATION));
        player.performAnimation(new api.core.Animation(PARRY_ANIMATION));
        player.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(NASTY_TREE_HIT, api.core.HitMask.RED).setSource(tree.npc)]);
      });
    }
  }

  // ---------------------------------------------------------------- ticks

  function giveTick(player) {
    if (!state(player)?.diary || Math.random() >= TICK_CHANCE) return;
    const inv = player.getInventory();
    if (!hasRoom(inv, TICK_ITEM)) { player.sendMessage(TICK_MESSAGES.full); return; }
    inv.adds(TICK_ITEM, 1);
    player.sendMessage(TICK_MESSAGES.crawl);
  }

  function pluckTick(event) {
    const player = event.player;
    if (!player.getInventory().contains(TICK_ITEM)) return false;
    player.getInventory().delete(TICK_ITEM, 1);
    player.sendMessage(TICK_MESSAGES.pluck);
    return true;
  }

  function tickBites(scene) {
    const player = scene.owner;
    const run = runOf(scene);
    const now = World.getProcessCycle();
    if (!player.getInventory().contains(TICK_ITEM)) { run.biteAt = null; return; }
    run.biteAt ??= now + TICK_BITE_EVERY;
    if (now < run.biteAt) return;
    run.biteAt = now + TICK_BITE_EVERY;
    player.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(1, api.core.HitMask.RED)]);
  }

  // ---------------------------------------------------------------- blood serpents and the swing tree

  function startSerpents(scene) {
    runOf(scene).serpents = SERPENTS.map(([x, y]) => Scenes.actor(scene, SERPENT_ID, [x, y, 0], null, { wanderRadius: 3 })).filter(Boolean);
  }

  function wrangle(event) {
    const player = event.player, npc = event.npc;
    const scene = player && sceneOf(player);
    if (!scene || !runOf(scene).serpents?.includes(npc)) return false;
    player.performAnimation(new api.core.Animation(PICKUP_ANIMATION));
    Scenes.later(player, 1, () => {
      const serpents = runOf(scene).serpents;
      if (sceneOf(player) !== scene || !serpents?.includes(npc)) return;
      if (Math.random() >= SERPENT_GRAB_CHANCE) {
        player.sendMessage(SERPENT_MESSAGES.lash);
        npc.performAnimation(new api.core.Animation(SERPENT_BITE_ANIMATION));
        Scenes.later(player, 1, () => {
          if (sceneOf(player) !== scene) return;
          player.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(SERPENT_BITE, api.core.HitMask.RED).setSource(npc)]);
        });
        return;
      }
      if (!hasRoom(player.getInventory(), DEAD_SERPENT)) { player.sendMessage("You don't have enough inventory space."); return; }
      player.sendMessage(SERPENT_MESSAGES.grab);
      serpents.splice(serpents.indexOf(npc), 1);
      Scenes.removeActor(scene, npc);
      player.getInventory().adds(DEAD_SERPENT, 1);
      giveTick(player);
    });
    return true;
  }

  function makeRope(event) {
    const player = event.player;
    if (!sceneOf(player)) return false;
    const inv = player.getInventory();
    if (inv.getItems().filter((i) => i?.getId?.() === DEAD_SERPENT).length < 3) return false;
    for (let i = 0; i < 3; i++) inv.delete(DEAD_SERPENT, 1);
    inv.adds(SERPENT_ROPE, 1);
    tellBox(player, SERPENT_MESSAGES.rope, SERPENT_ROPE);
    return true;
  }

  function tieRope(event) {
    const player = event.player;
    const scene = player && sceneOf(player);
    if (!scene || event.objectId !== ROPE_TREE_BODY) return false;
    const bare = core_objectAt(scene, ROPE_TREE_TILE, ROPE_TREE_BARE);
    if (!bare) return false;
    player.getInventory().delete(SERPENT_ROPE, 1);
    swapLoc(scene, bare, ROPE_TREE_TIED);
    player.sendMessage(SERPENT_MESSAGES.tie);
    return true;
  }

  function core_objectAt(scene, tile, id) {
    const at = Scenes.tileFor(scene, [tile.x, tile.y, 0]);
    return api.core.MapObjects.getObjectsAt(at, scene.area).find((o) => o.getId() === id) ?? null;
  }

  function swing(scene) {
    const player = scene.owner;
    player.performAnimation(new api.core.Animation(SWING_ANIMATION));
    Scenes.place(player, [SWING_TO.x, SWING_TO.y, 0]);
    Scenes.later(player, 1, () => { if (sceneOf(player) === scene) player.sendMessage(SERPENT_MESSAGES.swing); });
  }

  // ---------------------------------------------------------------- spines and nylocas

  function startNylocas(scene) {
    const player = scene.owner;
    api.getItemOnGroundManager?.()?.registerLocation?.(player, new Item(SPINE_ITEM, SPINE_COUNT), Scenes.tileFor(player, [SPINE_TILE.x, SPINE_TILE.y, 0]));
    runOf(scene).nylocas = { startedAt: World.getProcessCycle(), next: 0, incoming: [], all: [] };
  }

  /**
   * The waves land on their recorded ticks; each comes in as the incoming form and turns into its fighting form
   * the next tick (rsprox 4288: added 20865, transformation 20866; added 20877, transformation 20878), then walks
   * in and fights as any monster does: the grey ones up close, the green ones from range.
   */
  function tickNylocas(scene) {
    const run = runOf(scene).nylocas;
    if (!run) return;
    const now = World.getProcessCycle();
    for (const entry of [...run.incoming]) {
      if (now < entry.turnAt) continue;
      run.incoming.splice(run.incoming.indexOf(entry), 1);
      if (!entry.npc.isRegistered?.()) continue;
      entry.npc.setNpcTransformationId(NYLOCAS[entry.style].fighting);
      attack(scene, entry.npc);
    }
    const age = now - run.startedAt;
    while (run.next < NYLOCAS_WAVES.length && NYLOCAS_WAVES[run.next][0] <= age) {
      const [, style, x, y] = NYLOCAS_WAVES[run.next++];
      const npc = Scenes.actor(scene, NYLOCAS[style].incoming, [x, y, 0]);
      if (!npc) continue;
      npc.__sotfaStyle = style;
      run.all.push(npc);
      run.incoming.push({ npc, style, turnAt: now + NYLOCAS_TURN_TICKS });
    }
  }

  /** Fifty spines from the Dead venator, as often as they are needed. */
  function harvestVenator(player) {
    const inventory = player.getInventory();
    if (!hasRoom(inventory, SPINE_ITEM)) { player.sendMessage(TICK_MESSAGES.full); return; }
    inventory.adds(SPINE_ITEM, SPINE_COUNT);
    player.sendMessage(SPINE_HARVEST_MESSAGE);
    player.getPacketSender().sendSound(SPINE_HARVEST_SOUND, 1, 0);
  }

  /** Spines stay in the nest: the pack and the hand are emptied of them (rsprox 4288: the door at 21002, gone at 21004). */
  function takeSpines(player) {
    const { BonusManager, Equipment, EquipPacketListener, Flag } = api.core;
    const inventory = player.getInventory(), equipment = player.getEquipment();
    const carried = inventory.getAmount(SPINE_ITEM);
    if (carried > 0) inventory.deleteNumber(SPINE_ITEM, carried);
    if (equipment.getItems()[Equipment.WEAPON_SLOT]?.getId?.() !== SPINE_ITEM) return;
    equipment.setItem(Equipment.WEAPON_SLOT, new Item(-1, 0)).refreshItems();
    EquipPacketListener.resetWeapon(player, true);
    BonusManager.update(player);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
  }

  /** Every wave has come and none of them still stands. */
  function nylocasDefeated(scene) {
    const run = runOf(scene).nylocas;
    return !run || (run.next >= NYLOCAS_WAVES.length && !run.all.some(alive));
  }

  /** Grey nylocas take melee, green ones ranged; any other hit does nothing. */
  function nylocasHit(event) {
    const npc = event?.npc, hit = event?.hit;
    const style = npc?.__sotfaStyle;
    if (!style || !hit) return;
    const want = style === "melee" ? api.core.CombatType.MELEE : api.core.CombatType.RANGED;
    if (hit.getCombatType?.() === want) return;
    for (const part of hit.getHits?.() ?? []) part.setDamage(0);
    hit.updateTotalDamage?.();
  }

  // ---------------------------------------------------------------- maxilla beasts

  function startMaxilla(scene) {
    const run = runOf(scene);
    run.maxilla = MAXILLA.map((spec) => ({ spec, npc: Scenes.actor(scene, MAXILLA_ID, [spec.x, spec.y, 0]), dir: spec.patrol?.dir ?? 0, nextWander: 0 }))
      .filter((beast) => beast.npc);
    run.lastAt = null;
    run.hitAt = -MAXILLA_COOLDOWN;
  }

  function tickMaxilla(scene) {
    const run = runOf(scene);
    const beasts = run.maxilla;
    if (!beasts) return;
    const player = scene.owner;
    const now = World.getProcessCycle();
    const here = Scenes.toSource(player);
    const moved = run.lastAt ? Math.max(Math.abs(here.getX() - run.lastAt[0]), Math.abs(here.getY() - run.lastAt[1])) : 0;
    run.lastAt = [here.getX(), here.getY()];
    const noisy = moved >= 2;
    for (const beast of beasts) {
      if (!beast.npc.isRegistered?.()) continue;
      const at = Scenes.toSource(player, beast.npc.getLocation());
      const dx = here.getX() - at.getX(), dy = here.getY() - at.getY();
      const near = Math.max(Math.abs(dx - 0.5), Math.abs(dy - 0.5));
      const heard = noisy ? near <= MAXILLA_HEARS : moved === 1 && near <= MAXILLA_HEARS_WALKING;
      // The warning comes as a beast starts after the player, not on every step of the chase.
      if (heard && !beast.hearing) player.sendMessage(noisy ? MAXILLA_MESSAGES.running : MAXILLA_MESSAGES.walking);
      beast.hearing = heard;
      if (near <= 1.5 && now - run.hitAt >= MAXILLA_COOLDOWN) {
        run.hitAt = now;
        const damage = MAXILLA_HIT[0] + Math.floor(Math.random() * (MAXILLA_HIT[1] - MAXILLA_HIT[0] + 1));
        player.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(damage, api.core.HitMask.RED).setSource(beast.npc)]);
        beast.npc.performAnimation?.(new api.core.Animation(MAXILLA_KNOCKBACK.attack));
        player.performAnimation?.(new api.core.Animation(noisy ? MAXILLA_KNOCKBACK.running : MAXILLA_KNOCKBACK.walking));
        player.performGraphicInSlot?.(2, api.core.Graphic.atHeight(MAXILLA_KNOCKBACK.stun, 124));
        if (noisy) {
          const stepX = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : 0;
          const stepY = stepX ? 0 : Math.sign(dy);
          // Up to three tiles back, stopping at the last one the instance's map lets the player step onto.
          const ploc = player.getLocation();
          let x = ploc.getX(), y = ploc.getY();
          for (let step = 0; step < 3; step++) {
            if (!api.core.RegionManager.canMove(x, y, x + stepX, y + stepY, ploc.getZ(), 1, 1, scene.area)) break;
            x += stepX; y += stepY;
          }
          if (x !== ploc.getX() || y !== ploc.getY()) player.moveTo(new api.core.Location(x, y, ploc.getZ()));
        }
        continue;
      }
      if (heard) {
        Scenes.walk(beast.npc, [at.getX() + Math.sign(dx), at.getY() + Math.sign(dy), 0]);
        continue;
      }
      const { patrol, wander } = beast.spec;
      if (patrol) {
        let next = at.getX() + beast.dir;
        if (next > patrol.max || next < patrol.min) { beast.dir = -beast.dir; next = at.getX() + beast.dir; }
        Scenes.walk(beast.npc, [next, patrol.axis === "x" ? beast.spec.y : at.getY(), 0]);
      } else if (wander && now >= beast.nextWander) {
        beast.nextWander = now + 6;
        const x = wander.minX + Math.floor(Math.random() * (wander.maxX - wander.minX + 1));
        const y = wander.minY + Math.floor(Math.random() * (wander.maxY - wander.minY + 1));
        Scenes.walk(beast.npc, [x, y, 0]);
      }
    }
  }

  function vyreDied({ npc }) {
    const owner = npc?.__questSceneOwner;
    const scene = owner && sceneOf(owner);
    const v = scene && runOf(scene).vyre;
    if (!v || v.joined || ![v.front, v.waiting].includes(npc)) return;
    v.joined = true;
    for (const [id, x, y] of VYRES.later) {
      const fresh = Scenes.actor(scene, id, [x, y, 0], [VYRE_FRONT.x, VYRE_FRONT.y]);
      if (fresh) { attack(scene, fresh); v.reserve.push(fresh); }
    }
  }

  // ---------------------------------------------------------------- sections

  const SECTIONS = {
    1: { arrive: [2961, 7850], start: startVyres },
    2: { arrive: [2960, 7885], start: startTrees },
    3: { arrive: [2904, 7916], start: startMaxilla },
    4: { arrive: [2997, 7848] },
    5: { arrive: [2913, 7835], start: startNylocas },
    6: { arrive: [3032, 7912], start: startSerpents },
  };

  function tick(mobile) {
    const scene = Scenes.get(mobile);
    if (!scene || scene.name !== SCENE_NAME || mobile !== scene.owner) return;
    tickVyres(scene);
    tickNastyTrees(scene);
    tickAxeStump(scene);
    tickMaxilla(scene);
    tickNylocas(scene);
    tickBites(scene);
  }

  function open(player, at) {
    return Scenes.open(player, SCENE_NAME, [[BOUNDS.minX, BOUNDS.maxX, BOUNDS.minY, BOUNDS.maxY, 0]],
      { multi: true, canTeleport: () => false, process: tick,
        canAttack: (attacker, target) => (runOf(Scenes.get(attacker) ?? Scenes.get(target.__questSceneOwner) ?? {}).maxilla?.some((b) => b.npc === target) ? false : null) },
      { instance: { sourceChunk: [Math.floor(BOUNDS.minX / 8), Math.floor(BOUNDS.minY / 8)], size: [COPY_CHUNKS_X, COPY_CHUNKS_Y] },
        at, exit: [CAMP.x, CAMP.y, 0] });
  }

  function setSection(player, section) {
    save(player, { ...(state(player) ?? {}), section });
    sender(player)?.sendVarbit?.(SECTION_VARBIT, section);
  }

  /**
   * The end of First Blood (the transcript's OD8Uux step): the forest is next, but the player's "Ivan?" and
   * "Veliaf?" play first and the camp loads once "Veliaf?" is continued (rsprox 4288: shown 19504, continued
   * 19505-19506, the camp at 19508-19510); the quest's line hook calls begin then. If the chatbox closes before that
   * line (walked away, interrupted), the camp loads on the first tick no dialogue is open, so the player is never left
   * on the First Blood tile; a logout in between resumes at the camp.
   */
  function prepare(player) {
    save(player, { section: 0, started: true, pending: true });
    if (!player.getDialogueManager?.()?.isActive?.()) { begin(player); return; }
    const check = () => {
      if (!state(player)?.pending || player.isRegistered?.() === false || stage(player) !== STAGE.BLOOD_HUNT) return;
      if (player.getDialogueManager?.()?.isActive?.()) { Scenes.later(player, 1, check); return; }
      begin(player);
    };
    Scenes.later(player, 1, check);
  }

  /** Arrive at the ruined camp (rsprox 4288, tick 19510). */
  function begin(player) {
    if (sceneOf(player)) return sceneOf(player);
    // The First Blood escape shot is still timed from its opening step; once the
    // camp copy begins it must stop where it stands, never dragging the player
    // back to the arena (every begin path funnels through here).
    shots?.stop(player, { moveBack: false });
    save(player, { section: 0, started: true });
    api.emitCustomEvent?.("music:unlock-track", { player, trackId: PREY_TRACK });
    sender(player)?.sendVarbit?.(SECTION_VARBIT, 0);
    sender(player)?.sendVarbit?.(IN_FOREST_VARBIT, 1);
    const scene = open(player, [CAMP.x, CAMP.y, 0]);
    const manager = api.getItemOnGroundManager?.();
    if (manager?.registerLocation) {
      Scenes.prop(manager.registerLocation(player, new Item(JOURNAL_ITEM, 1), Scenes.tileFor(player, [JOURNAL_TILE.x, JOURNAL_TILE.y, 0])));
    }
    return scene;
  }

  /** Back after a logout (saved at the camp): a fresh copy, at the section's own start. */
  function resume(player) {
    const current = state(player);
    if (!current?.started || stage(player) !== STAGE.BLOOD_HUNT || sceneOf(player)) return false;
    if (current.pending) { begin(player); return true; }
    const section = SECTIONS[current.section];
    sender(player)?.sendVarbit?.(IN_FOREST_VARBIT, 1);
    sender(player)?.sendVarbit?.(SECTION_VARBIT, current.section);
    const scene = open(player, section ? [section.arrive[0], section.arrive[1], 0] : [CAMP.x, CAMP.y, 0]);
    section?.start?.(scene);
    return true;
  }

  function finish(player) {
    Scenes.end(player, false);
    save(player, null);
    sender(player)?.sendVarbit?.(SECTION_VARBIT, 0);
    // in_sotfa_forest_instance stays 1 through the ambush and goes back to 0 as the hideout loads (rsprox 4288,
    // tick 21573, with in_sugadinti_hideout_instance 1): the quest's hideout step clears it.
    nativeStage(player, 96);
    player.moveTo(new Location(AMBUSH_ARRIVAL.x, AMBUSH_ARRIVAL.y, 0));
    startAmbush(player);
  }

  /**
   * A death in the forest is not one: the player wakes at the start of the section they were in, in a fresh copy,
   * with everything they carried (the Wiki, Vampyrium: "respawn at predetermined checkpoints with all your items
   * kept"). It counts against a Hardcore all the same. No recording shows a death here, so there is no message.
   */
  function playerDied(event) {
    const player = event?.player;
    const scene = player && sceneOf(player);
    if (!scene || !state(player)?.started) return;
    event.preventDeath = true;
    player.setHitpoints(player.getSkillManager().getMaxLevel(api.core.Skill.HITPOINTS));
    calledOffDeath(api, player);
    player.getCombat()?.getHitQueue?.()?.clear?.();
    player.getCombat()?.reset?.();
    Scenes.end(player, false);
    resume(player);
  }

  /**
   * Nothing in the forest drops anything: the Wiki's Ancient feral vyre drop (Vampyre dust) is "Only dropped after
   * completing the The Blood Moon Rises quest", and the forest is played before then; nylocas, serpents and beasts
   * have no drops of their own. The kill is claimed so the drop table is not rolled.
   */
  function claimDrops(claim) {
    const owner = claim?.npc?.__questSceneOwner;
    const scene = owner && sceneOf(owner);
    if (scene?.actors?.includes(claim.npc)) claim.handled = true;
  }

  function door(event) {
    const player = event.player;
    const current = player && state(player);
    const scene = player && sceneOf(player);
    if (!current?.started || !scene || stage(player) !== STAGE.BLOOD_HUNT) return false;
    const id = event.definition?.id ?? event.objectId;
    if (!event.location) return false;
    // A click's `location` is a plain { x, y, z } (ObjectActionPacketListener).
    const at = Scenes.toSource(player, new Location(event.location.x, event.location.y, event.location.z));
    const entry = DOORS.find((d) => d.id === id && d.x === at.getX() && d.y === at.getY());
    if (!entry) return false;
    event.handled = true;
    if (current.section !== entry.from) return true;
    if (entry.from === 1 && !vyresDefeated(scene)) { player.sendMessage(VYRES_REMAIN); return true; }
    if (entry.from === 5 && !nylocasDefeated(scene)) { player.sendMessage(NYLOCAS_REMAIN); return true; }
    if (entry.from === 5) takeSpines(player);
    if (!entry.message) player.sendMessage(DELVE_MESSAGE);
    if (entry.to === 7) { finish(player); return true; }
    if (entry.message) player.sendMessage(entry.message);
    for (const npc of scene.actors.splice(0)) if (npc?.isRegistered?.()) api.removeNpc(npc);
    scene.run = {};
    setSection(player, entry.to);
    const section = SECTIONS[entry.to];
    if (section) {
      Scenes.place(player, [section.arrive[0], section.arrive[1], 0]);
      section.start?.(scene);
    }
    return true;
  }

  api.persistAttribute(STATE_ATTRIBUTE);
  api.onNpcHitModify(nylocasHit);
  api.onNpcDeath(vyreDied);
  api.onCustomEvent("npc-drops:claim", claimDrops);
  api.onPlayerBeforeDeath(playerDied);
  api.onNpcInteraction("Blood serpent", { Wrangle: wrangle });
  api.onItemOnItem("Dead blood serpent", "Dead blood serpent", makeRope);
  api.onItemOnObject("Serpent rope", "Long branched tree", tieRope);
  api.onItemAction("Tick", { Remove: pluckTick });
  api.onObjectInteraction((event) => {
    if (event.handled || event.clickType !== 1 || !event.player) return;
    if (!door(event)) propEvent(event);
  });
  return { prepare, begin, resume, finish, door, state, sceneOf, SECTIONS, DOORS, IN_FOREST_VARBIT };
};
