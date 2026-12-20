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
const DELVE_MESSAGE = "You delve deeper into the forest...";

// rsprox 4288: tiles of the doors (id 61047) and where each leads; `from` is the section the
// player must have reached (the 15605 value) to use it.
const DOORS = Object.freeze([
  { x: 2951, y: 7821, from: 0, to: 1 },
  { x: 2960, y: 7864, from: 1, to: 2 },
  { x: 2993, y: 7924, from: 2, to: 3 },
  { x: 2912, y: 7852, from: 5, to: 6 },
  { x: 3041, y: 7885, from: 6, to: 7 },
]);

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

  // ---------------------------------------------------------------- sections

  const SECTIONS = {
    1: { arrive: [2961, 7850], start: startVyres },
    2: { arrive: [2960, 7885] },
    3: { arrive: [2904, 7916] },
    6: { arrive: [3032, 7912] },
  };

  function tick(mobile) {
    const scene = Scenes.get(mobile);
    if (!scene || scene.name !== SCENE_NAME || mobile !== scene.owner) return;
    tickVyres(scene);
  }

  function open(player, at) {
    return Scenes.open(player, SCENE_NAME, [[BOUNDS.minX, BOUNDS.maxX, BOUNDS.minY, BOUNDS.maxY, 0]],
      { multi: true, canTeleport: () => false, process: tick },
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
    if (id !== DOOR_ID || !event.location) return false;
    const at = Scenes.toSource(player, event.location);
    const entry = DOORS.find((d) => d.x === at.getX() && d.y === at.getY());
    if (!entry) return false;
    event.handled = true;
    if (current.section !== entry.from) return true;
    player.sendMessage(DELVE_MESSAGE);
    if (entry.to === 7) { finish(player); return true; }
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
  api.onObjectInteraction("Darkwood trees", { Enter: door });
  return { begin, resume, finish, door, state, sceneOf, SECTIONS, DOORS };
};
