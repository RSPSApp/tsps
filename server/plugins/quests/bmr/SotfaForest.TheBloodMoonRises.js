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
const VYRES = Object.freeze({ first: [[16229, 2958, 7856], [16230, 2962, 7856]], later: [[16231, 2962, 7856], [16232, 2962, 7856]] });
const VYRE_JOIN_TICKS = 24;
const VYRE_SWAP_EVERY = 18;
const VYRE_HEAL_DELAY = 4;
const VYRE_HEAL = 14;
const VYRE_FRONT = Object.freeze({ x: 2961, y: 7852 });
const VYRE_BACK = Object.freeze({ x: 2962, y: 7851 });

module.exports = function registerSotfaForest({ api, stage, STAGE, nativeStage, startAmbush }) {
  const { PrivateArea, Boundary, Location, World, Item } = api.core;
  const areas = new WeakMap();

  const state = (player) => player.getAttribute(STATE_ATTRIBUTE) ?? null;
  const save = (player, next) => player.setAttribute(STATE_ATTRIBUTE, next);
  const sender = (player) => player.getPacketSender?.();
  const here = (player) => player.getLocation?.();
  const insideForest = (player) => {
    const l = here(player);
    return !!l && l.getZ() === 0 && l.getX() >= BOUNDS.minX && l.getX() <= BOUNDS.maxX && l.getY() >= BOUNDS.minY && l.getY() <= BOUNDS.maxY;
  };

  class ForestArea extends PrivateArea {
    constructor(player) {
      super([new Boundary(BOUNDS.minX, BOUNDS.maxX, BOUNDS.minY, BOUNDS.maxY, 0)]);
      this.player = player;
      this.cast = new Set();
      this.vyre = null;
    }
    isMulti() { return true; }
    process(member) {
      if (member !== this.player) return;
      if (this.vyre) tickVyres(this, member);
    }
    postLeave(member, logout) {
      if (member === this.player) {
        clearCast(this);
        areas.delete(member);
      }
      super.postLeave(member, logout);
    }
  }

  function clearCast(area) {
    for (const npc of area.cast) api.removeNpc(npc);
    area.cast.clear();
    area.vyre = null;
  }

  function spawn(area, id, x, y) {
    const npc = api.spawnNpc({ id, x, y, z: 0, wanderRadius: 0, owner: area.player, ownerOnly: true });
    if (!npc) return null;
    area.enter(npc);
    area.cast.add(npc);
    return npc;
  }

  function attack(area, npc) {
    npc.setMultiCombat?.(true);
    npc.getCombat?.().attack?.(area.player);
  }

  // ---------------------------------------------------------------- vyres

  function startVyres(area) {
    const vyre = { startedAt: World.getProcessCycle(), front: null, waiting: null, heals: [], nextSwap: 0, joined: false, killed: 0 };
    area.vyre = vyre;
    const [a, b] = VYRES.first.map(([id, x, y]) => spawn(area, id, x, y));
    for (const npc of [a, b]) if (npc) attack(area, npc);
    vyre.front = a;
    vyre.waiting = b;
    vyre.nextSwap = vyre.startedAt + 12;
  }

  function tickVyres(area, player) {
    const v = area.vyre;
    const now = World.getProcessCycle();
    if (!v.joined && now - v.startedAt >= VYRE_JOIN_TICKS) {
      v.joined = true;
      const [c, d] = VYRES.later.map(([id, x, y]) => spawn(area, id, x, y));
      for (const npc of [c, d]) if (npc) { attack(area, npc); v.reserve = [...(v.reserve ?? []), npc]; }
    }
    for (const heal of [...v.heals]) {
      if (now < heal.at) continue;
      v.heals.splice(v.heals.indexOf(heal), 1);
      if (heal.npc.isRegistered?.() && heal.npc.getHitpoints() > 0) {
        heal.npc.setHitpoints(Math.min(heal.npc.getMaxHitpoints(), heal.npc.getHitpoints() + VYRE_HEAL));
      }
    }
    if (now < v.nextSwap) return;
    v.nextSwap = now + VYRE_SWAP_EVERY;
    const alive = (npc) => npc && npc.isRegistered?.() && npc.getHitpoints() > 0;
    if (!alive(v.front)) v.front = [v.waiting, ...(v.reserve ?? [])].find(alive) ?? null;
    const other = [v.waiting, ...(v.reserve ?? [])].find((npc) => alive(npc) && npc !== v.front);
    if (!alive(v.front) || !other) return;
    const frontTile = v.front.getLocation();
    const otherTile = other.getLocation();
    v.front.moveTo(new Location(otherTile.getX(), otherTile.getY(), 0));
    other.moveTo(new Location(frontTile.getX(), frontTile.getY(), 0));
    v.heals.push({ npc: v.front, at: now + VYRE_HEAL_DELAY });
    other.getCombat?.().attack?.(player);
    v.waiting = v.front;
    v.front = other;
  }

  function onNpcDeath({ npc }) {
    const owner = npc?.getOwner?.();
    const area = owner && areas.get(owner);
    if (!area || !area.cast.has(npc)) return;
    area.cast.delete(npc);
    if (area.vyre) area.vyre.killed++;
  }

  // ---------------------------------------------------------------- sections

  const SECTIONS = {
    1: { arrive: [2961, 7850], start: startVyres },
    2: { arrive: [2960, 7885] },
    3: { arrive: [2904, 7916] },
    6: { arrive: [3032, 7912] },
  };

  function setSection(player, section) {
    const next = { ...(state(player) ?? {}), section };
    save(player, next);
    sender(player)?.sendVarbit?.(SECTION_VARBIT, section);
  }

  function enterArea(player) {
    let area = areas.get(player);
    if (!area) {
      area = new ForestArea(player);
      areas.set(player, area);
      area.enter(player);
    }
    return area;
  }

  /** The end of First Blood: arrive at the ruined camp (rsprox 4288, tick 19510). */
  function begin(player) {
    save(player, { section: 0, started: true });
    sender(player)?.sendVarbit?.(SECTION_VARBIT, 0);
    sender(player)?.sendVarbit?.(IN_FOREST_VARBIT, 1);
    const area = enterArea(player);
    player.moveTo(new Location(CAMP.x, CAMP.y, 0));
    const manager = api.getItemOnGroundManager?.();
    if (manager?.registerLocation && !state(player).journalTaken) {
      manager.registerLocation(player, new Item(JOURNAL_ITEM, 1), new Location(JOURNAL_TILE.x, JOURNAL_TILE.y, 0));
    }
    return area;
  }

  /** Back in the forest after a logout: the private area and the section's monsters return. */
  function resume(player) {
    const current = state(player);
    if (!current?.started || stage(player) !== STAGE.BLOOD_HUNT || !insideForest(player)) return false;
    sender(player)?.sendVarbit?.(IN_FOREST_VARBIT, 1);
    sender(player)?.sendVarbit?.(SECTION_VARBIT, current.section);
    const area = enterArea(player);
    SECTIONS[current.section]?.start?.(area);
    return true;
  }

  function finish(player) {
    const area = areas.get(player);
    if (area) { clearCast(area); area.leave?.(player, false); }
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
    if (!current?.started || stage(player) !== STAGE.BLOOD_HUNT) return false;
    const id = event.definition?.id ?? event.objectId;
    const tile = event.location;
    if (id !== DOOR_ID || !tile) return false;
    const tx = tile.x ?? tile.getX?.(), ty = tile.y ?? tile.getY?.();
    const entry = DOORS.find((d) => d.x === tx && d.y === ty);
    if (!entry) return false;
    event.handled = true;
    if (current.section !== entry.from) return true;
    const area = areas.get(player) ?? enterArea(player);
    clearCast(area);
    player.sendMessage(DELVE_MESSAGE);
    if (entry.to === 7) { finish(player); return true; }
    setSection(player, entry.to);
    const section = SECTIONS[entry.to];
    if (section) {
      player.moveTo(new Location(section.arrive[0], section.arrive[1], 0));
      section.start?.(area);
    }
    return true;
  }

  api.persistAttribute(STATE_ATTRIBUTE);
  api.onObjectInteraction("Darkwood trees", { Enter: door });
  api.onNpcDeath(onNpcDeath);
  api.onPlayerLogout((player) => { const area = areas.get(player); if (area) clearCast(area); });
  return { begin, resume, finish, door, state, areas, SECTIONS, DOORS };
};
