/**
 * Desert Treasure II, Vardorvis' chapter: holding Kasonde's hideout against the Strangled, as rsprox
 * 1703 shows it (ticks 2096-2508). The quest file keeps the hideout instance and its ladder; this
 * unit owns the defence inside it.
 *
 * Live, from the capture (tiles are offsets in the 7x6-chunk template from 1160,9736):
 * - The Entry fades out (948), the instance loads three ticks later with dt2_stranglewood 18 -> 20,
 *   the timer 15100 at 400 and Kasonde's hitpoints 15101 at 85, and the fade comes back in. The
 *   player lands at 24,25 beside Kasonde (12257) at 24,26; the ladder (48732) is 48733
 *   ("Escape") until the defence is over.
 * - Two ticks after the fade: Kasonde's "They're coming! Build some defences!" and the timer
 *   overlay 835. The timer counts down from the next tick.
 * - Six chests hold the supplies. The two stone chests (48755, Take-supplies) and the four locked
 *   ones (48756, Lockpick: lock_tumbler 811 with three pins) each turn into 48757 when emptied:
 *   "You search through the chest..." (or "You manage to pick the lock on the chest..." with
 *   sound 2419 twice), then next tick "Inside you find a <col=06600c>Satchel</col>." or Barricade
 *   with sound 2582. 15103 counts barricades found, 15104 satchels found, 15102 chests searched.
 * - A barricade is built across one of the corridors' three-tile gaps (between two Surface 48638
 *   locs) from the Surface or from the item: anim 3676, two ticks later the item goes with sound
 *   938, a tick after that the barricade loc 48753 and its NPC 12265 (80 hitpoints) appear.
 *   Without one: "You don't have a barricade to build!".
 * - A satchel is placed where the player stands (48754): "You carefully place the satchel of
 *   explosives.". The detonator: "You squeeze the detonator..." and, with nothing placed, "But
 *   nothing happens.".
 * - Waves of four Strangled (12275-12278) every 70 ticks, from the south-east, south-west and
 *   north-east corridors, each with Kasonde's shout. Barricades in their way are attacked first.
 * - At 0: "They seem to be running out of steam! Let's head back up.", next tick "<col=06600c>The
 *   Strangled horde begins to retreat...</col>", the ladder back to 48732, 835 closed, 20 -> 22.
 *
 * From the Wiki, not the capture (1703 never set one off, and Kasonde was never hit):
 * - the detonator sets off the nearest satchel, killing the Strangled in the 7x7 around it, dealing
 *   33% of the player's Hitpoints level to a player inside it, and hurting but never killing
 *   Kasonde ("Satchel (Desert Treasure II)", "Detonator");
 * - Kasonde falling restarts the defence ("failing will simply start the activity over");
 * - the remaining Strangled die when the time is up;
 * - after the defence: "The Strangled have stopped." (satchel) and "The Strangled have stopped. You
 *   no longer need to blow anything up." (detonator).
 * Inferred: the order of the wave directions and Kasonde's lines (live's one run, replayed), the
 * barricade rotations at gaps 1703 didn't use, the 15102 meaning, Kasonde's satchel damage (the same
 * third, of his 85), and what a restart clears (every placed barricade and satchel, the supplies,
 * the chests).
 */
const { lastingLayer } = require("../../world/AtmosphereOverlay");
const { onTheWay } = require("../../world/Landing");

const HIDEOUT_TIMER_VARBIT = 15100;
const HIDEOUT_KASONDE_HP_VARBIT = 15101;
const HIDEOUT_CHESTS_VARBIT = 15102;
const HIDEOUT_BARRICADES_VARBIT = 15103;
const HIDEOUT_SATCHELS_VARBIT = 15104;
const DEFENCE_TICKS = 400;
const KASONDE_HITPOINTS = 85;
const WAVE_INTERVAL = 70;
const TIMER_OVERLAY = 835;
const OVERLAY_ATMOSPHERE = (161 << 16) | 1;

const KASONDE_DEFENCE = 12257;
const BARRICADE_NPC = 12265;
const BARRICADE_HITPOINTS = 80;
const LADDER = 48732;
const LADDER_ESCAPE = 48733;
const LADDER_TILE = [27, 28];
const BARRICADE_LOC = 48753;
const SATCHEL_LOC = 48754;
const STONE_CHEST = 48755;
const LOCKED_CHEST = 48756;
const EMPTY_CHEST = 48757;

const PLAYER_TILE = [24, 25];
const KASONDE_TILE = [24, 26];
const HAMMER_TILE = [20, 26];
/** Live's ObjAdd timeUntilDespawn: the hammer lies there as long as the copy stands. */
const HAMMER_DESPAWN = 65534;

const SEARCH_ANIM = 827;
const BUILD_ANIM = 3676;
const FOUND_SOUND = 2582;
const BUILD_SOUND = 938;
const LOCK_FAIL_SOUND = 2402;
const LOCK_PICKED_SOUND = 2419;

const LINES = {
  start: "They're coming! Build some defences!",
  end: "They seem to be running out of steam! Let's head back up.",
  retreat: "<col=06600c>The Strangled horde begins to retreat...</col>",
  search: "You search through the chest...",
  picked: "You manage to pick the lock on the chest...",
  noBarricade: "You don't have a barricade to build!",
  place: "You carefully place the satchel of explosives.",
  squeeze: "You squeeze the detonator...",
  nothing: "But nothing happens.",
  stopped: "The Strangled have stopped.",
  stoppedDetonator: "The Strangled have stopped. You no longer need to blow anything up.",
  full: "You don't have enough inventory space to hold that item.",
};
const found = (name) => `Inside you find a <col=06600c>${name}</col>.`;

/** rsprox 1703: each chest's supplies, as the one run opened them (offset -> loot). */
const CHESTS = [
  { id: STONE_CHEST, tile: [20, 27], loot: "satchel", detonator: true },
  { id: STONE_CHEST, tile: [21, 28], loot: "barricade" },
  { id: LOCKED_CHEST, tile: [28, 27], loot: "barricade" },
  { id: LOCKED_CHEST, tile: [21, 20], loot: "satchel" },
  { id: LOCKED_CHEST, tile: [27, 20], loot: "barricade" },
  { id: LOCKED_CHEST, tile: [28, 21], loot: "satchel" },
];

/**
 * rsprox 1703 [2177-2457]: the waves, 70 ticks apart from Kasonde's first shout, with the four
 * Strangled on the tiles live spawned them (offsets).
 */
const ENTRANCES = {
  southEast: [[12275, 39, 7], [12277, 39, 8], [12278, 41, 7], [12276, 40, 9]],
  southWest: [[12275, 7, 7], [12276, 7, 8], [12278, 7, 9], [12277, 8, 7]],
  northEast: [[12275, 39, 41], [12277, 41, 39], [12276, 40, 41], [12278, 41, 41]],
};
const WAVES = [
  ["southEast", "Strangled coming in from the south east!"],
  ["southEast", "I hear them approaching from the south east!"],
  ["southWest", "Strangled coming in from the south west!"],
  ["northEast", "Strangled coming in from the north east!"],
  ["southWest", "To the south west! They are coming!"],
];

/**
 * The corridors' three-tile gaps, between two Surface (48638) locs in the template: `x`,`y` is
 * the gap's first tile; horizontal gaps run east, the others north. Live built at 23,17 (rotation
 * 0), 31,23 (3) and 17,23 (1), its NPC on the middle tile.
 */
const GAPS = [
  ...[13, 15, 17, 31, 33, 35].map((y) => ({ x: 23, y, horizontal: true })),
  ...[7, 39].flatMap((x) => [13, 15, 17, 19, 29, 31, 33, 35].map((y) => ({ x, y, horizontal: true }))),
  ...[13, 15, 17, 31, 33, 35].map((x) => ({ x, y: 23, horizontal: false })),
  ...[7, 39].flatMap((y) => [13, 15, 17, 19, 29, 31, 33, 35].map((x) => ({ x, y, horizontal: false }))),
];
const gapTiles = (gap) => [0, 1, 2].map((i) => (gap.horizontal ? [gap.x + i, gap.y] : [gap.x, gap.y + i]));
const gapRotation = (gap) => (gap.horizontal ? (gap.y < 24 ? 0 : 2) : (gap.x > 24 ? 3 : 1));
const near = ([ax, ay], [bx, by], range = 1) => Math.max(Math.abs(ax - bx), Math.abs(ay - by)) <= range;

module.exports = function createHideout(api, ctx) {
  const { I, keys, syncNativeProgress, setStep, ghorrock, nextTicks } = ctx;
  const { createQuestLockpicking } = require("../QuestLockpicking");
  const core = () => api.core;

  const hideoutOf = (p) => {
    const area = p?.getAttribute?.(keys.ATTR_STRANGLEWOOD_HIDEOUT);
    return area?.defence && !area.isDestroyed?.() ? area : null;
  };
  const active = (p) => {
    const area = hideoutOf(p);
    return area && !area.defended && area.defence.running ? area : null;
  };
  const local = (area, location) => (location
    ? [(location.getX?.() ?? location.x) - area.getBaseX(), (location.getY?.() ?? location.y) - area.getBaseY()] : null);
  const tileOf = (area, [x, y]) => area.tile(x, y, 0);
  const sender = (p) => p.getPacketSender();

  // ------------------------------------------------------------------ state and varbits

  function freshState() {
    return {
      running: false, timer: DEFENCE_TICKS, wave: 0, chests: 0, barricadesFound: 0, satchelsFound: 0,
      emptied: new Set(), barricades: [], satchels: [], enemies: [], objects: [], sent: {},
    };
  }
  function sendVarbit(p, area, id, value) {
    if (area.defence.sent[id] === value) return;
    area.defence.sent[id] = value;
    sender(p).sendVarbit(id, value);
  }
  function syncVarbits(p, area) {
    const d = area.defence;
    const hp = area.kasonde?.getHitpoints?.();
    sendVarbit(p, area, HIDEOUT_TIMER_VARBIT, d.timer);
    sendVarbit(p, area, HIDEOUT_KASONDE_HP_VARBIT, Number.isFinite(hp) ? Math.max(0, Math.min(KASONDE_HITPOINTS, hp)) : KASONDE_HITPOINTS);
    sendVarbit(p, area, HIDEOUT_CHESTS_VARBIT, Math.min(3, d.chests));
    sendVarbit(p, area, HIDEOUT_BARRICADES_VARBIT, Math.min(3, d.barricadesFound));
    sendVarbit(p, area, HIDEOUT_SATCHELS_VARBIT, Math.min(3, d.satchelsFound));
  }

  // ------------------------------------------------------------------ objects and NPCs

  function placeObject(area, id, tile, face, replacing) {
    const { GameObject, ObjectManager, Location } = core();
    const at = tileOf(area, tile);
    const location = at instanceof Location ? at : new Location(at.x, at.y, at.z ?? 0);
    const original = replacing != null ? area.resolveObject?.(replacing, location) : null;
    if (original) ObjectManager.deregister(original, true);
    const object = new GameObject(id, location, 10, original?.getFace?.() ?? face, area);
    object.__replaced = original ?? null;
    ObjectManager.register(object, true);
    area.defence.objects.push(object);
    return object;
  }
  /** Takes a placed loc away, putting back the map's own loc it stood in for (a restart's full chests). */
  function removeObject(area, object) {
    if (!object) return;
    core().ObjectManager.deregister(object, true);
    if (object.__replaced) core().ObjectManager.register(object.__replaced, true);
    const objects = area.defence.objects;
    const index = objects.indexOf(object);
    if (index >= 0) objects.splice(index, 1);
  }
  function spawn(area, p, id, [x, y]) {
    const { NPC, World } = core();
    const npc = NPC.create(id, area.tile(x, y, 0));
    npc.setOwner?.(p);
    npc.setOwnerOnly?.(true);
    npc.__skipDefaultRespawn = true;
    area.add(npc);
    World.getAddNPCQueue().push(npc);
    return npc;
  }
  function despawn(npc) {
    if (!npc) return;
    const { World } = core();
    const add = World.getAddNPCQueue();
    for (let i = add.indexOf(npc); i >= 0; i = add.indexOf(npc)) add.splice(i, 1);
    if (npc.isRegistered?.() && !World.getRemoveNPCQueue().includes(npc)) World.getRemoveNPCQueue().push(npc);
  }
  const alive = (npc) => npc?.isRegistered?.() && (npc.getHitpoints?.() ?? 1) > 0;

  function spawnKasonde(area, p) {
    const kasonde = spawn(area, p, KASONDE_DEFENCE, KASONDE_TILE);
    kasonde.setMaxHitpoints?.(KASONDE_HITPOINTS);
    kasonde.setHitpoints?.(KASONDE_HITPOINTS);
    area.kasonde = kasonde;
    return kasonde;
  }

  // ------------------------------------------------------------------ entering

  /**
   * rsprox 1703 [2101-2107]: the Entry's fade, the instance three ticks later (18 -> 20, 400, 85),
   * the fade back, then Kasonde's call and the timer overlay. `build` makes the instance.
   */
  function enter(p, build) {
    p.getMovementQueue?.()?.reset?.();
    const stillComing = onTheWay(p);
    const screen = ghorrock.blackout(p);
    nextTicks(p, 3, () => {
      // Teleported out or dead meanwhile: the Entry takes them again, and the screen opens.
      if (!stillComing()) return screen.lift(false);
      const area = build();
      screen.lift();
      if (area.defended) return;
      begin(p, area);
    });
    return true;
  }

  function begin(p, area) {
    area.defence = freshState();
    area.remainingTicks = DEFENCE_TICKS;
    setStep(p, 20);
    if (!area.kasonde) spawnKasonde(area, p);
    area.defence.ladder = placeObject(area, LADDER_ESCAPE, LADDER_TILE, 1, LADDER);
    syncVarbits(p, area);
    nextTicks(p, 2, () => {
      if (area.isDestroyed?.() || area.defence?.running) return;
      area.kasonde?.forceChat?.(LINES.start);
      area.timerLayer = lastingLayer(p, () => sender(p).mountSubInterface?.(OVERLAY_ATMOSPHERE, TIMER_OVERLAY, 1));
      area.timerLayer.keep();
      area.defence.running = true;
    });
  }

  /** Every new copy of the hideout: its Kasonde, the ladder as the map has it, and the floor's hammer. */
  function setUp(p, area) {
    area.defence = freshState();
    if (!area.kasonde) spawnKasonde(area, p);
    placeHammer(p, area);
  }

  /**
   * rsprox 1703 [2104]: the instance loads with a hammer (2347) on the floor at 20,26, which never
   * despawns (65534); picked up at [2128]-[2130]. Wiki: "Pick up the hammer and grab supplies from the
   * first two open chests". Each copy is a new instance, so each entry has one; it goes with the copy.
   */
  function placeHammer(p, area) {
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation) return;
    const { Item, Location } = core();
    const at = tileOf(area, HAMMER_TILE);
    const location = at instanceof Location ? at : new Location(at.x, at.y, at.z ?? 0);
    if (manager.getGroundItem?.(p.getUsername(), I.HAMMER, location, area)) return;
    manager.registerLocation(p, new Item(I.HAMMER, 1), location, area, { goesGlobal: false, despawnDelay: HAMMER_DESPAWN });
  }

  // ------------------------------------------------------------------ each tick

  function tick(area) {
    const d = area.defence;
    const p = area.questPlayer;
    if (!d?.running || area.defended || !p) return;
    area.timerLayer?.keep();
    const kasonde = area.kasonde;
    if (!kasonde?.isRegistered?.()) {
      if (!kasonde?.__dt2Seen) return; // still in the add queue
      return restart(p, area);
    }
    kasonde.__dt2Seen = true;
    if ((kasonde.getHitpoints?.() ?? 1) <= 0) return restart(p, area);
    for (const barricade of [...d.barricades]) {
      if (!alive(barricade.npc) && barricade.npc.__dt2Seen) breakBarricade(area, barricade);
      else if (barricade.npc.isRegistered?.()) barricade.npc.__dt2Seen = true;
    }
    d.enemies = d.enemies.filter((npc) => npc.isRegistered?.() || !npc.__dt2Seen);
    d.timer--;
    area.remainingTicks = d.timer;
    if (d.timer <= 0) {
      finish(p, area);
      return;
    }
    // rsprox 1703: the call at [2107], the timer at 399 the next tick, waves at 330, 260, 190, 120 and 50.
    if ((DEFENCE_TICKS - d.timer) % WAVE_INTERVAL === 0 && d.wave < WAVES.length) spawnWave(p, area);
    for (const enemy of d.enemies) steer(area, enemy);
    syncVarbits(p, area);
  }

  function spawnWave(p, area) {
    const [entrance, line] = WAVES[area.defence.wave++];
    area.kasonde?.forceChat?.(line);
    for (const [id, x, y] of ENTRANCES[entrance]) {
      const npc = spawn(area, p, id, [x, y]);
      npc.__dt2HideoutEnemy = true;
      area.defence.enemies.push(npc);
      npc.getCombat?.()?.attack?.(area.kasonde);
      npc.__dt2Target = area.kasonde;
    }
  }

  /** The Strangled go for Kasonde, breaking down a barricade that stands in their way. */
  function steer(area, enemy) {
    if (!enemy.isRegistered?.()) return;
    enemy.__dt2Seen = true;
    const combat = enemy.getCombat?.();
    const target = combat?.getTarget?.();
    if (target && target === area.questPlayer) return;
    const at = local(area, enemy.getLocation?.() ?? enemy.location);
    const blocking = at && area.defence.barricades.find((b) => alive(b.npc) && gapTiles(b.gap).some((tile) => near(at, tile)));
    const wanted = blocking ? blocking.npc : area.kasonde;
    if (enemy.__dt2Target === wanted && target === wanted) return;
    enemy.__dt2Target = wanted;
    combat?.attack?.(wanted);
  }

  function finish(p, area) {
    const d = area.defence;
    area.kasonde?.forceChat?.(LINES.end);
    for (const enemy of d.enemies) despawn(enemy);
    d.enemies = [];
    d.running = false;
    syncVarbits(p, area);
    nextTicks(p, 1, () => {
      if (area.isDestroyed?.()) return;
      area.defended = true;
      p.sendMessage(LINES.retreat);
      const mapLadder = d.ladder?.__replaced;
      removeObject(area, d.ladder); // puts the map's own ladder back
      d.ladder = null;
      if (!mapLadder) placeObject(area, LADDER, LADDER_TILE, 1, null);
      area.timerLayer?.close();
      // rsprox 1703 [2508]: dt2_stranglewood 20 -> 22.
      p.setAttribute(keys.VARDORVIS_PROGRESS, 9);
      syncNativeProgress(p);
    });
  }

  /** Kasonde fell: the defence starts over (Wiki). */
  function restart(p, area) {
    const d = area.defence;
    sender(p).sendInterfaceRemoval?.(); // a lockpick left open on a chest that is about to reset
    for (const enemy of d.enemies) despawn(enemy);
    for (const barricade of d.barricades) despawn(barricade.npc);
    for (const object of [...d.objects]) if (object !== d.ladder) removeObject(area, object);
    for (const item of [I.BARRICADE_5, I.SATCHEL_3, I.DETONATOR]) {
      const held = p.getInventory?.()?.getAmount?.(item) ?? 0;
      if (held > 0) p.getInventory().deleteNumber(item, held);
    }
    despawn(area.kasonde);
    area.kasonde = null;
    spawnKasonde(area, p);
    const ladder = d.ladder;
    area.defence = { ...freshState(), ladder, objects: ladder ? [ladder] : [], running: true };
    area.remainingTicks = DEFENCE_TICKS;
    area.kasonde.forceChat?.(LINES.start);
    syncVarbits(p, area);
  }

  // ------------------------------------------------------------------ chests

  function chestAt(area, location) {
    const at = local(area, location);
    return at ? CHESTS.find((chest) => chest.tile[0] === at[0] && chest.tile[1] === at[1]) : null;
  }

  /** Stone chest 48755 "Take-supplies" (rsprox 1703 [2113-2116]). */
  function takeSupplies(event) {
    const { player: p, location } = event;
    const area = active(p);
    const chest = area && chestAt(area, location);
    if (!chest || chest.id !== STONE_CHEST) return false;
    if (area.defence.emptied.has(chest)) return true;
    p.performAnimation?.(new (core().Animation)(SEARCH_ANIM));
    p.sendMessage(LINES.search);
    area.defence.searching = chest;
    nextTicks(p, 1, () => loot(p, area, chest));
    return true;
  }

  // As the finale's cell lock: the lock's own logout and death hooks would come after the quest's,
  // so they are left out and leave() cancels it with the instance.
  const lockApi = new Proxy(api, {
    get: (target, key) => {
      if (key === "onPlayerLogout" || key === "onPlayerDeath") return () => {};
      const value = target[key];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const lockpicking = createQuestLockpicking(lockApi, {
    activePins: 3,
    target: () => Math.floor(Math.random() * 6 ** 3),
    failSound: LOCK_FAIL_SOUND,
    onSolved: lockPicked,
  });
  /** Stone chest (locked) 48756 "Lockpick": lock_tumbler 811 with three pins (rsprox 1703 [2138-2166]). */
  function lockpickChest(event) {
    const { player: p, location } = event;
    const area = active(p);
    const chest = area && chestAt(area, location);
    if (!chest || chest.id !== LOCKED_CHEST) return false;
    if (area.defence.emptied.has(chest)) return true;
    area.defence.picking = chest;
    lockpicking.open(p);
    return true;
  }
  function lockPicked(p) {
    const area = active(p);
    const chest = area?.defence.picking;
    if (!chest || area.defence.emptied.has(chest)) return;
    area.defence.picking = null;
    p.sendMessage(LINES.picked);
    ghorrock.sound(p, LOCK_PICKED_SOUND);
    ghorrock.sound(p, LOCK_PICKED_SOUND);
    nextTicks(p, 1, () => loot(p, area, chest));
  }

  function loot(p, area, chest) {
    const d = area.defence;
    if (!d.running || d.emptied.has(chest)) return;
    const items = [chest.loot === "satchel" ? I.SATCHEL_3 : I.BARRICADE_5];
    if (chest.detonator && (p.getInventory().getAmount(I.DETONATOR) || 0) === 0) items.push(I.DETONATOR);
    if (p.getInventory().getFreeSlots() < items.length) {
      p.sendMessage(LINES.full);
      return;
    }
    d.emptied.add(chest);
    p.sendMessage(found(chest.loot === "satchel" ? "Satchel" : "Barricade"));
    placeObject(area, EMPTY_CHEST, chest.tile, 0, chest.id);
    for (const item of items) p.getInventory().adds(item, 1);
    if (chest.loot === "satchel") d.satchelsFound++;
    else d.barricadesFound++;
    d.chests++;
    ghorrock.sound(p, FOUND_SOUND);
    syncVarbits(p, area);
  }

  // ------------------------------------------------------------------ barricades

  const gapFor = (area, at, test) => GAPS.find((gap) => !area.defence.barricades.some((b) => b.gap === gap)
    && test(gapTiles(gap)));

  /** Surface 48638 "Build-barricade": the gap the Surface borders. */
  function buildAtSurface(event) {
    const { player: p, location } = event;
    const area = active(p);
    if (!area) return false;
    if (!(p.getInventory().getAmount(I.BARRICADE_5) > 0)) {
      p.sendMessage(LINES.noBarricade);
      return true;
    }
    const at = local(area, location);
    const gap = at && gapFor(area, at, (tiles) => tiles.some((tile) => near(at, tile)
      && (tile[0] === at[0] || tile[1] === at[1])));
    if (gap) build(p, area, gap);
    return true;
  }

  /** Barricade 28390 "Build": the gap beside the player. */
  function buildFromInventory(event) {
    const p = event.player;
    const area = event.itemId === I.BARRICADE_5 && active(p);
    if (!area) return false;
    const at = local(area, p.getLocation?.());
    const gap = at && gapFor(area, at, (tiles) => tiles.some((tile) => near(at, tile))
      && !tiles.some((tile) => tile[0] === at[0] && tile[1] === at[1]));
    if (gap) build(p, area, gap);
    return true;
  }

  /** rsprox 1703 [2188-2193]: anim 3676, the item and sound 938 two ticks on, the barricade the tick after. */
  function build(p, area, gap) {
    const d = area.defence;
    if (d.building) return;
    d.building = gap;
    p.getMovementQueue?.()?.reset?.();
    p.performAnimation?.(new (core().Animation)(BUILD_ANIM));
    nextTicks(p, 2, () => {
      if (!d.running || !(p.getInventory().getAmount(I.BARRICADE_5) > 0)) {
        d.building = null;
        return;
      }
      p.getInventory().deleteNumber(I.BARRICADE_5, 1);
      ghorrock.sound(p, BUILD_SOUND);
      nextTicks(p, 1, () => {
        d.building = null;
        if (!d.running) return;
        const object = placeObject(area, BARRICADE_LOC, [gap.x, gap.y], gapRotation(gap), null);
        const npc = spawn(area, p, BARRICADE_NPC, gapTiles(gap)[1]);
        npc.setMaxHitpoints?.(BARRICADE_HITPOINTS);
        npc.setHitpoints?.(BARRICADE_HITPOINTS);
        d.barricades.push({ gap, object, npc });
      });
    });
  }

  /** rsprox 1703 [2339-2342]: the NPC goes and the loc with it. */
  function breakBarricade(area, barricade) {
    const d = area.defence;
    d.barricades.splice(d.barricades.indexOf(barricade), 1);
    despawn(barricade.npc);
    removeObject(area, barricade.object);
  }

  // ------------------------------------------------------------------ satchels

  /** Satchel 28392 "Place" (rsprox 1703 [2384-2385]). */
  function placeSatchel(event) {
    const p = event.player;
    const area = event.itemId === I.SATCHEL_3 && hideoutOf(p);
    if (!area) return false;
    if (area.defended) {
      p.sendMessage(LINES.stopped);
      return true;
    }
    if (!area.defence.running) return true;
    const at = local(area, p.getLocation?.());
    if (!at || area.defence.satchels.some((s) => s.tile[0] === at[0] && s.tile[1] === at[1])) return true;
    p.getInventory().deleteNumber(I.SATCHEL_3, 1);
    p.performAnimation?.(new (core().Animation)(SEARCH_ANIM));
    p.sendMessage(LINES.place);
    area.defence.satchels.push({ tile: at, object: placeObject(area, SATCHEL_LOC, at, 0, null) });
    return true;
  }

  /** Detonator 28393 "Squeeze": the nearest satchel goes off (Wiki); none placed, "But nothing happens.". */
  function squeezeDetonator(event) {
    const p = event.player;
    const area = event.itemId === I.DETONATOR && hideoutOf(p);
    if (!area) return false;
    if (area.defended) {
      p.sendMessage(LINES.stoppedDetonator);
      return true;
    }
    p.sendMessage(LINES.squeeze);
    const at = local(area, p.getLocation?.());
    const d = area.defence;
    if (!d.running || !at || d.satchels.length === 0) {
      p.sendMessage(LINES.nothing);
      return true;
    }
    const distance = (s) => Math.max(Math.abs(s.tile[0] - at[0]), Math.abs(s.tile[1] - at[1]));
    const satchel = d.satchels.reduce((best, s) => (distance(s) < distance(best) ? s : best));
    d.satchels.splice(d.satchels.indexOf(satchel), 1);
    removeObject(area, satchel.object);
    explode(p, area, satchel.tile);
    return true;
  }

  /** The 7x7 around the satchel (Wiki): the Strangled die, the player loses a third of their Hitpoints level, Kasonde is hurt but kept alive. */
  function explode(p, area, centre) {
    const { HitDamage, HitMask, Skill } = core();
    const inBlast = (entity) => {
      const at = local(area, entity?.getLocation?.() ?? entity?.location);
      return at && near(at, centre, 3);
    };
    const hit = (entity, amount) => entity.getCombat?.()?.getHitQueue?.()?.addPendingDamage?.([new HitDamage(amount, HitMask.RED)]);
    for (const enemy of area.defence.enemies) {
      if (alive(enemy) && inBlast(enemy)) hit(enemy, enemy.getHitpoints());
    }
    if (inBlast(p)) {
      const level = p.getSkillManager?.()?.getMaxLevel?.(Skill.HITPOINTS) ?? 0;
      const damage = Math.floor(level / 3);
      if (damage > 0) hit(p, damage);
    }
    const kasonde = area.kasonde;
    if (alive(kasonde) && inBlast(kasonde)) {
      const damage = Math.min(Math.floor(KASONDE_HITPOINTS / 3), kasonde.getHitpoints() - 1);
      if (damage > 0) hit(kasonde, damage);
    }
  }

  // ------------------------------------------------------------------ leaving

  /** The instance is going: the lock and the overlay go with it. */
  function leave(p, area) {
    lockpicking.cancel(p);
    area?.timerLayer?.close();
    if (area?.defence) area.defence.running = false;
  }

  api.onObjectInteraction("Stone chest", { "Take-supplies": takeSupplies });
  api.onObjectInteraction("Stone chest (locked)", { Lockpick: lockpickChest });
  api.onObjectInteraction("Surface", { "Build-barricade": buildAtSurface });
  api.onItemAction("Barricade", { Build: buildFromInventory });
  api.onItemAction("Satchel", { Place: placeSatchel });
  api.onItemAction("Detonator", { Squeeze: squeezeDetonator });

  return {
    enter, begin, setUp, tick, leave, restart,
    takeSupplies, lockpickChest, lockPicked, buildAtSurface, buildFromInventory, placeSatchel, squeezeDetonator,
    PLAYER_TILE, KASONDE_TILE, GAPS, WAVES, ENTRANCES, CHESTS, DEFENCE_TICKS,
  };
};
module.exports.ENTRANCES = ENTRANCES;
module.exports.CHESTS = CHESTS;
module.exports.GAPS = GAPS;
