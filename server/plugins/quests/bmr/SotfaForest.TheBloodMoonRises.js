/**
 * The Blood Moon Rises: the flight through the Sotfa Forest (docs/sotfa-forest.md, #8586).
 *
 * One private area per player over the forest's static map. `sotfa_forest_encounter_completed`
 * (varbit 15605) counts the sections 0-6; the doors (loc 61047, "Enter") carry the player on.
 * Sections are data in SECTIONS: where the player arrives and what spawns, so a later section
 * adds an entry and its own handlers, not a new flow.
 */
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
const BRONZE_AXE = 1351, ROTTEN_DIARY = 33795, DIARY_VARBIT = 15606;
const DIARY_TREE = Object.freeze({ x: 2982, y: 7915 });
const CHOP_ANIMATION = 879, CLIMB_ANIMATION = 840, CHOP_TICKS = 3;
const NASTY_TREES = Object.freeze([[2977, 7902], [2992, 7898], [2984, 7913], [2964, 7892], [2988, 7923], [2960, 7922]]);
const NASTY_TREE_ID = 16239;
const TREE_MESSAGES = Object.freeze({
  wedge: "You cut a deep wedge into the tree, but it doesn't fall. It will need cutting from a different angle.",
  again: "The tree has already been chopped from this direction. It now needs cutting from a different angle.",
  felled: "You manage to cut down the tree.",
  blocked: "You can't climb over this part of the tree as there's something in the way on the other side of it.",
  axe: "You take an axe from the stump.",
  noRoom: "You don't have enough room for the axe.",
  diary: "You find a disgusting, mouldy diary buried within the tree as you cut it.",
});
const DELVE_MESSAGE = "You delve deeper into the forest...";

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
// attacked. The Wiki has them chase a running player and knock down one who is too close for 30-50.
// Ticks (item 33793): after the diary, a cut or a grabbed serpent can put one in the bag; it bites for 1 about
// every 18 ticks until plucked (rsprox 4288: bites at 20750 and 20768, plucks 3 ticks after each arrival).
const TICK_ITEM = 33793, TICK_BITE_EVERY = 18;
const TICK_MESSAGES = Object.freeze({
  crawl: "<col=ff3045>You feel something crawl into your inventory...",
  full: "You don't have enough inventory space.",
  pluck: "You pluck the tick from your flesh.",
});
// Blood serpents (16238), grabbed with Wrangle; three dead ones make a rope for the swing tree (ticks 21003-21151).
const SERPENT_ID = 16238, DEAD_SERPENT = 33791, SERPENT_ROPE = 33792;
const SERPENTS = Object.freeze([[3040, 7914], [3037, 7904], [3027, 7902]]);
const SERPENT_GRAB_CHANCE = 0.6;
const ROPE_TREE_BODY = 61951, ROPE_TREE_BARE = 61950, ROPE_TREE_TIED = 61949;
const ROPE_TREE_TILE = Object.freeze({ x: 3040, y: 7894 });
const SWING_TO = Object.freeze({ x: 3040, y: 7890 });
const SERPENT_MESSAGES = Object.freeze({
  lash: "<col=ff3045>The serpent sees you coming and lashes out!</col>",
  grab: "You grab the serpent!",
  rope: "You fashion a length of rope from the dead serpents.",
  tie: "You tie the rope to the tree...",
  swing: "You swing across the gap...",
});
const MAXILLA_ID = 16233;
const MAXILLA = Object.freeze([
  { x: 2907, y: 7915, patrol: { axis: "x", min: 2907, max: 2923, dir: 1 } },
  { x: 2916, y: 7893, patrol: { axis: "x", min: 2903, max: 2923, dir: -1 } },
  { x: 2917, y: 7905, wander: { minX: 2913, maxX: 2921, minY: 7904, maxY: 7909 } },
]);
const MAXILLA_HEARS = 6;
const MAXILLA_HIT = Object.freeze([30, 50]);
const MAXILLA_COOLDOWN = 10;

// Ancient feral vyres: two fight, two more join; every SWAP_EVERY ticks the front one swaps
// with the one waiting, who heals while away (ticks 19607, 19625, 19642, 19664; heals of 14 at +4).
const VYRES = Object.freeze({ first: [[16229, 2958, 7856], [16230, 2962, 7856]], later: [[16231, 2958, 7856], [16232, 2962, 7856]] });
const VYRE_JOIN_TICKS = 24;
const VYRE_SWAP_EVERY = 18;
const VYRE_HEAL_DELAY = 4;
const VYRE_HEAL = 14;
const VYRE_FRONT = Object.freeze({ x: 2961, y: 7852 });
const VYRE_BACK = Object.freeze({ x: 2962, y: 7851 });

module.exports = function registerSotfaForest({ api, stage, STAGE, nativeStage, startAmbush, Scenes }) {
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

  function tickVyres(scene) {
    const v = runOf(scene).vyre;
    if (!v) return;
    const now = World.getProcessCycle();
    if (!v.joined && now - v.startedAt >= VYRE_JOIN_TICKS) {
      v.joined = true;
      for (const [id, x, y] of VYRES.later) {
        const npc = Scenes.actor(scene, id, [x, y, 0], [VYRE_FRONT.x, VYRE_FRONT.y]);
        if (npc) { attack(scene, npc); v.reserve.push(npc); }
      }
    }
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

  function tellBox(player, text) { player.sendMessage(text); }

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
    if (!hasAxe(player)) { player.sendMessage("You need an axe to chop down this tree."); return; }
    player.performAnimation(new api.core.Animation(CHOP_ANIMATION));
    Scenes.later(player, CHOP_TICKS, () => {
      if (sceneOf(player) !== scene) return;
      player.performAnimation(new api.core.Animation(-1));
      const index = fresh >= 0 ? fresh : TREE_CHOPPED.indexOf(object.getId());
      if (fresh >= 0) {
        run.trees.set(mark, { side });
        swapLoc(scene, object, TREE_CHOPPED[index]);
        player.sendMessage(TREE_MESSAGES.wedge);
        giveTick(player);
        if (key.getX() === DIARY_TREE.x && key.getY() === DIARY_TREE.y && !state(player)?.diary) giveDiary(player);
      } else {
        swapLoc(scene, object, TREE_STUMP[index]);
        player.sendMessage(TREE_MESSAGES.felled);
        giveTick(player);
      }
    });
  }

  function giveDiary(player) {
    sender(player)?.sendVarbit?.(DIARY_VARBIT, 1);
    save(player, { ...state(player), diary: true });
    api.getItemOnGroundManager?.()?.registerLocation?.(player, new Item(ROTTEN_DIARY, 1), player.getLocation());
    tellBox(player, TREE_MESSAGES.diary);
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
    player.moveTo(target);
  }

  function takeAxe(scene, object) {
    const player = scene.owner;
    if (!hasRoom(player.getInventory(), BRONZE_AXE)) { tellBox(player, TREE_MESSAGES.noRoom); return; }
    player.getInventory().adds(BRONZE_AXE, 1);
    swapLoc(scene, object, AXE_STUMP_EMPTY);
    tellBox(player, TREE_MESSAGES.axe);
  }

  function treeEvent(event) {
    const player = event.player;
    const scene = player && sceneOf(player);
    if (!scene || event.handled || event.clickType !== 1 || !event.object) return;
    const id = event.object.getId();
    if (TREE_FRESH.includes(id) || TREE_CHOPPED.includes(id)) { event.handled = true; chop(scene, event, event.object); }
    else if (TREE_STUMP.includes(id)) { event.handled = true; climb(scene, event.object); }
    else if (id === AXE_STUMP) { event.handled = true; takeAxe(scene, event.object); }
    else if (id === ROPE_TREE_TIED) { event.handled = true; swing(scene); }
  }

  function startTrees(scene) {
    for (const [x, y] of NASTY_TREES) Scenes.actor(scene, NASTY_TREE_ID, [x, y, 0]);
  }

  // ---------------------------------------------------------------- ticks

  function giveTick(player) {
    if (!state(player)?.diary) return;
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
    if (Math.random() >= SERPENT_GRAB_CHANCE) { player.sendMessage(SERPENT_MESSAGES.lash); return true; }
    if (!hasRoom(player.getInventory(), DEAD_SERPENT)) { player.sendMessage("You don't have enough inventory space."); return true; }
    player.sendMessage(SERPENT_MESSAGES.grab);
    runOf(scene).serpents.splice(runOf(scene).serpents.indexOf(npc), 1);
    Scenes.removeActor(scene, npc);
    player.getInventory().adds(DEAD_SERPENT, 1);
    giveTick(player);
    return true;
  }

  function makeRope(event) {
    const player = event.player;
    if (!sceneOf(player)) return false;
    const inv = player.getInventory();
    if (inv.getItems().filter((i) => i?.getId?.() === DEAD_SERPENT).length < 3) return false;
    for (let i = 0; i < 3; i++) inv.delete(DEAD_SERPENT, 1);
    inv.adds(SERPENT_ROPE, 1);
    tellBox(player, SERPENT_MESSAGES.rope);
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
    player.sendMessage(SERPENT_MESSAGES.swing);
    Scenes.place(player, [SWING_TO.x, SWING_TO.y, 0]);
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
      if (near <= 1.5 && now - run.hitAt >= MAXILLA_COOLDOWN) {
        run.hitAt = now;
        const damage = MAXILLA_HIT[0] + Math.floor(Math.random() * (MAXILLA_HIT[1] - MAXILLA_HIT[0] + 1));
        player.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(damage, api.core.HitMask.RED).setSource(beast.npc)]);
        continue;
      }
      if (noisy && near <= MAXILLA_HEARS) {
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

  // ---------------------------------------------------------------- sections

  const SECTIONS = {
    1: { arrive: [2961, 7850], start: startVyres },
    2: { arrive: [2960, 7885], start: startTrees },
    3: { arrive: [2904, 7916], start: startMaxilla },
    4: { arrive: [2997, 7848] },
    5: { arrive: [2913, 7835] },
    6: { arrive: [3032, 7912], start: startSerpents },
  };

  function tick(mobile) {
    const scene = Scenes.get(mobile);
    if (!scene || scene.name !== SCENE_NAME || mobile !== scene.owner) return;
    tickVyres(scene);
    tickMaxilla(scene);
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

  /** The end of First Blood: arrive at the ruined camp (rsprox 4288, tick 19510). */
  function begin(player) {
    save(player, { section: 0, started: true });
    sender(player)?.sendVarbit?.(SECTION_VARBIT, 0);
    sender(player)?.sendVarbit?.(IN_FOREST_VARBIT, 1);
    const scene = open(player, [CAMP.x, CAMP.y, 0]);
    const manager = api.getItemOnGroundManager?.();
    if (manager?.registerLocation) {
      manager.registerLocation(player, new Item(JOURNAL_ITEM, 1), Scenes.tileFor(player, [JOURNAL_TILE.x, JOURNAL_TILE.y, 0]));
    }
    return scene;
  }

  /** Back after a logout (saved at the camp): a fresh copy, at the section's own start. */
  function resume(player) {
    const current = state(player);
    if (!current?.started || stage(player) !== STAGE.BLOOD_HUNT || sceneOf(player)) return false;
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
    sender(player)?.sendVarbit?.(IN_FOREST_VARBIT, 0);
    nativeStage(player, 96);
    player.moveTo(new Location(AMBUSH_ARRIVAL.x, AMBUSH_ARRIVAL.y, 0));
    startAmbush(player);
  }

  function door(event) {
    const player = event.player;
    const current = player && state(player);
    const scene = player && sceneOf(player);
    if (!current?.started || !scene || stage(player) !== STAGE.BLOOD_HUNT) return false;
    const id = event.definition?.id ?? event.objectId;
    if (!event.location) return false;
    const at = Scenes.toSource(player, event.location);
    const entry = DOORS.find((d) => d.id === id && d.x === at.getX() && d.y === at.getY());
    if (!entry) return false;
    event.handled = true;
    if (current.section !== entry.from) return true;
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
  api.onNpcInteraction("Blood serpent", { Wrangle: wrangle });
  api.onItemOnItem("Dead blood serpent", "Dead blood serpent", makeRope);
  api.onItemOnObject("Serpent rope", "Long branched tree", tieRope);
  api.onItemAction("Tick", { Remove: pluckTick });
  api.onObjectInteraction((event) => {
    if (event.handled || event.clickType !== 1 || !event.player) return;
    if (!door(event)) treeEvent(event);
  });
  return { begin, resume, finish, door, state, sceneOf, SECTIONS, DOORS };
};
