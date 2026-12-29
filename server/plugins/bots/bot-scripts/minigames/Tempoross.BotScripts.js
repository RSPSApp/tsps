"use strict";

// Tempoross, played as a player plays it: it fishes what his energy calls for, cooks it at the island's shrine and loads it into a
// cannon, ties itself to a mast or a totem pole before each wave, mends what the wave broke and puts out what burns near it, steps
// away from a cannon about to be struck, and harpoons the spirit pool while he is under. Between fights it empties the reward pool into
// the bank. Where things are and what the HUD's numbers mean is `sdk.data`'s (bossFight("Tempoross")).

const { IDLE_TICKS, NO_JOB, SCENE, apart, inBox, nearest, canUse, due, takeWay, emptyReward } = require("./Rounds.BotScripts");

const ACTIVITY = "Tempoross";
/** What it takes from the crates aboard when it is without: the crate, and how it is searched. */
const CRATES = Object.freeze({ harpoon: ["Harpoons", "Take"], rope: ["Ropes", "Take"], hammer: ["Hammers", "Take"], bucket: ["Buckets", "Take-5"] });
const PUMP_NAME = "Water pump";
const PUMP = ["Fill-bucket", "Use"];
/** The fewest fish worth a trip to the cannons, and how many more than his energy calls for. */
const LEAST_CATCH = 5;
const SPARE_FISH = 1;
/** Shots still on their way from the cannons when it stops loading. */
const SHOTS_AHEAD = 2;
/** Of the time the pool is open, what is lost on the way to it; and how sure it wants to be that the next pool ends the fight. */
const POOL_LATE = 12;
const POOL_SURE = 0.8;
/** Room it leaves in the storm on top of the cooking, the walk and the loading. */
const STORM_MARGIN = 45;
/** ... less while he sends nothing. */
const CALM_MARGIN = 15;
/** A lost rope, or water while it burns nearby, is fetched at once when it is no farther to walk than this; else once it has no fish. */
const FETCH_STEPS = 12;
/** Fires this near to where it works or stands are put out. */
const FIRE_TILES = 3;
/** ... when it is no farther to walk than this: one across the water is another's. */
const FIRE_STEPS = 6;
/** Something broken no farther to walk than this is mended. */
const MEND_STEPS = 12;
/** The torrent strikes whoever stands beside the cannon's crate; it is warned of no farther off than this. */
const TORRENT_TILES = 9;
const CLEAR_OF_CRATE = 3;
/** Ticks it keeps in hand when it leaves for a tether, and how long after the wave it waits to be let go. */
const TETHER_MARGIN = 5;
const WAVE_OVER = 4;
/** So many ticks without anything gained and it clicks again; a fish or a scatter can take longer than the rest. */
const PATIENCE = Object.freeze({ fish: 10, pool: 7, cook: 5, load: 5 });
const CREW_TILES = 64;
const SAIL_TICKS = 90;
const LEAST_RUN = 1;

/** The numbers on the HUD, as its last update set them; null before the first. */
function hudOf(sdk, { hud }) {
  const args = sdk.client.read.getWidgetScripts().findLast(({ scriptId }) => scriptId === hud.script)?.args;
  if (!args) return null;
  const [intro, points, energy, essence, energyMax, essenceMax, storm] = args;
  return { intro: Boolean(intro), points, energy, essence, energyMax, essenceMax, storm, whole: args.slice(7, 11).map(Boolean), under: !intro && storm === 0 && energy < energyMax };
}

/** Where the crew's own copy of the cove lies: what to add to a tile of the chart, from the southern of the two shrines; null outside it. */
function berth(sdk, { shrine, islands }) {
  const seen = sdk.client.read.getNearbyLocs({ radius: SCENE }).filter((loc) => loc.id === shrine);
  if (seen.length < islands.length) return null;
  const south = seen.sort((a, b) => a.y - b.y)[0];
  const chart = islands.find(({ name }) => name === "south").shrine;
  return { x: south.x - chart[0], y: south.y - chart[1] };
}

const at = (berthed, [x, y]) => ({ x: x + berthed.x, y: y + berthed.y, z: 0 });

/** What it carries for the fight. */
function bagOf(sdk, { items, harpoons }) {
  const held = sdk.client.read.getInventory();
  const count = (id) => held.filter((item) => item.id === id).length;
  const ids = [...held, ...sdk.client.read.getEquipment()].map(({ id }) => id);
  const bag = { raw: count(items.raw), cooked: count(items.cooked) + count(items.crystallised), buckets: count(items.bucket), water: count(items.water), free: 28 - held.length };
  bag.fish = bag.raw + bag.cooked;
  bag.missing = [
    harpoons.some((harpoon) => ids.includes(harpoon.id) && canUse(sdk, harpoon)) ? null : "harpoon",
    count(items.rope) ? null : "rope", count(items.hammer) ? null : "hammer", bag.buckets + bag.water ? null : "bucket",
  ].filter(Boolean);
  return bag;
}

/** Which items it plays with: they stay in the bag at the bank. */
const isOurs = ({ items, harpoons }) => ({ id }) => [items.rope, items.hammer, items.bucket, items.water].includes(id) || harpoons.some((harpoon) => harpoon.id === id);

/** How many fish it means to have before it goes to the cannons: its share of what his energy takes, cooked, and of the next time too when it stocks up. */
function catchFor(hud, bag, crew, { damage }, stocking = false) {
  const share = (energy) => Math.ceil(energy / crew / damage.cooked);
  const wanted = (hud.intro ? Infinity : share(hud.energy)) + SPARE_FISH + (stocking ? share(hud.energyMax) : 0);
  return Math.min(Math.max(LEAST_CATCH, wanted), bag.fish + bag.free);
}

/**
 * Whether to hold him where he is and fill the bag before he goes under: nearly out of energy he leaves everyone alone, and what is
 * caught then is loaded as soon as he is back. Not when the next pool ends the fight.
 */
function stocksUp(hud, crew, { calm, damage, pool }) {
  if (hud.intro || hud.under || hud.energy > hud.energyMax * calm + SHOTS_AHEAD * crew * damage.cooked) return false;
  const [low, high] = pool.damage;
  return hud.essence > POOL_SURE * crew * ((low + high) / 2) * ((pool.open - POOL_LATE) / pool.ticks);
}

/** Whether the storm leaves time to cook what is raw, carry it over and load it all. */
const timeToCook = (hud, bag, walk, { ticks, calm, hud: { storm } }) => hud.intro || hud.under
  || storm - hud.storm > bag.raw * ticks.cook + bag.fish * ticks.load + walk + (hud.energy <= hud.energyMax * calm ? CALM_MARGIN : STORM_MARGIN);

/**
 * What to do in the cove: `{ kind, ... }`. `seen` is what the client shows: `hud`, `bag`, `crew` (players in the cove), `tethered`,
 * `wave` (ticks until it lands, null for none), `toTether` (ticks to the nearest whole tether), `near`
 * (what it is without and could fetch close by), `freed` (whether the last wave let go of it), `burning` (a fire to put out), `inFire` (standing
 * still in one), `broken` (a tether near enough to mend), `torrent` (a cannon beside it is about to be struck), `walk` (ticks to the cannons).
 */
function decide(state, cove, { hud, bag, crew, tethered, wave, toTether, near = [], freed = true, burning, inFire, broken = null, torrent, walk }) {
  if (hud.under) Object.assign(state, { phase: bag.fish >= LEAST_CATCH ? "cook" : "fish", stocked: false });
  // It is let go two ticks after the wave; a wave that never came leaves it tied.
  if (tethered) return wave !== null || !freed ? { kind: "hold" } : { kind: "untether" };
  if (wave !== null && !bag.missing.includes("rope") && wave > 0 && wave <= toTether + TETHER_MARGIN) return { kind: "tether" };
  if (torrent) return { kind: "clear" };
  if (inFire && !bag.water) return { kind: "leaveFire" };
  if (burning && bag.water) return { kind: "douse", fire: burning };
  if (hud.under) return { kind: "pool" };
  // Nothing catches without the harpoon; the rest it takes along when it has no fish to bring.
  const needed = bag.missing.filter((tool) => tool === "harpoon" || bag.fish === 0 || near.includes(tool));
  const errands = [];
  if (needed.length && bag.free > 0) errands.push({ kind: "crate", tools: needed });
  if (broken !== null && !bag.missing.includes("hammer")) errands.push({ kind: "mend", site: broken });
  if (bag.buckets > 0 && (bag.fish === 0 || (bag.water === 0 && near.includes("water")))) errands.push({ kind: "fill" });
  // One it set out on it finishes, though another comes closer or it walks out of reach on the way.
  if (state.errand === "fill" && bag.buckets > 0) return { kind: "fill" };
  const errand = errands.find(({ kind }) => kind === state.errand) ?? errands[0] ?? null;
  state.errand = errand?.kind ?? null;
  if (errand) return errand;

  if (bag.fish === 0) state.phase = "fish";
  const stocking = !state.stocked && stocksUp(hud, crew, cove);
  const enough = bag.fish >= catchFor(hud, bag, crew, cove, stocking);
  const late = bag.fish >= LEAST_CATCH && !timeToCook(hud, bag, walk, cove);
  if (stocking && (enough || late)) state.stocked = true;
  else if (stocking && state.phase === "load") state.phase = "fish";
  if (state.phase === "fish" && (enough || late)) state.phase = "cook";
  if (state.phase === "cook" && (bag.raw === 0 || !timeToCook(hud, bag, walk, cove))) state.phase = "load";
  // Before he comes up the cannons have nothing to fire at: the fish wait aboard.
  return { kind: state.phase };
}

/** The spots of its island, none beside a fire. */
const spotsOf = (npcs, { npcs: ids }, fires, sites) => npcs.filter((npc) => sites.some((site) => site.x === npc.x && site.y === npc.y)).filter((npc) => ids.spots.includes(npc.id) || npc.id === ids.jumping).filter((npc) => !fires.some((fire) => gap(npc, fire) <= 1));

/** What the next lines of the chat box tell: a wave, a torrent, how the fight ended. */
function listen({ sdk, state, log }, { points }) {
  const tick = sdk.client.read.tick();
  const lines = sdk.client.read.getChat({ limit: 30 }).filter((line) => line.serial > state.heard).sort((a, b) => a.serial - b.serial);
  for (const { serial, text } of lines) {
    state.heard = serial;
    if (/colossal wave closes in/.test(text)) state.waveAt = tick;
    else if (/wave washes over you|wave slams into you|Tempoross is vulnerable/.test(text)) Object.assign(state, { waveAt: null, waveOver: /washes/.test(text) ? tick : -Infinity, job: null });
    else if (/torrent of water surges towards a nearby cannon/.test(text)) state.torrentAt = tick;
    else if (/^Reward permits: /.test(text)) ended({ state, log }, "rewarded");
    else if (/didn't gain enough points/.test(text)) ended({ state, log }, `won with less than ${points} points`);
  }
}

function ended({ state, log }, how) {
  state.fights += 1;
  Object.assign(state, { sailed: false, over: true });
  log(`Fight ${state.fights}: ${how}`);
}

/** A tile near it that `safe` accepts. */
function stepTo(sdk, me, safe, reach = 5) {
  const tiles = [];
  for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) tiles.push({ x: me.x + dx, y: me.y + dy, z: me.z });
  const self = sdk.client.read.self();
  return nearest(me, tiles.filter((tile) => safe(tile) && !sdk.client.queries.tileBlocked(self, tile)));
}

/** The one that is least far to walk to: the ships and the islands lie round the water, so what looks near may be across it. */
function closest(sdk, list) {
  const far = list.map((spot) => stepsTo(sdk, spot));
  return list[far.indexOf(Math.min(...far))] ?? null;
}

/** How far it is to walk to a tile, or to beside what stands on it. */
function stepsTo(sdk, { x, y }) {
  const { result, tiles } = sdk.client.queries.findPath(x, y);
  return result === "planned" ? tiles : Infinity;
}

/** What it is without and could fetch close by: a rope, and while something burns near it buckets and water. */
function withinReach(sdk, bag, burning) {
  const wanted = [...bag.missing.filter((tool) => tool === "rope" || (tool === "bucket" && burning)), ...(burning && bag.water === 0 ? ["water"] : [])];
  if (!wanted.length) return [];
  const locs = sdk.client.read.getNearbyLocs({ radius: FETCH_STEPS });
  return wanted.filter((what) => locs.some((loc) => loc.name === (what === "water" ? PUMP_NAME : CRATES[what][0]) && stepsTo(sdk, loc) <= FETCH_STEPS));
}

/** How far a tile is from a fire, which covers two by two. */
const gap = (tile, fire) => Math.max(fire.x - tile.x, tile.x - fire.x - 1, fire.y - tile.y, tile.y - fire.y - 1, 0);
const burns = (tile, fire) => tile.x >= fire.x && tile.x <= fire.x + 1 && tile.y >= fire.y && tile.y <= fire.y + 1;

/** The click that starts a job, or the walk to where it can be clicked. */
function start({ sdk, state }, cove, job, { me, npcs, fires, berthed, locs, island, hud, spot }) {
  const { write } = sdk.client;
  const walk = (tile) => { if (tile) write.walk(tile.x, tile.y, true); };
  const click = (loc, option) => { if (loc) write.interactLoc(loc.x, loc.y, loc.id, option); };
  const offering = (option, name) => locs.filter((loc) => loc.options.includes(option) && (!name || loc.name === name));
  const on = (tile, option) => locs.find((loc) => loc.x === tile.x && loc.y === tile.y && loc.options.includes(option));
  const hit = (npc, option, tile) => (npc ? write.interactNpc(npc.index, option) : walk(tile));
  const site = (index) => at(berthed, cove.tethers[index].tile);
  switch (job.kind) {
    case "tether": {
      const whole = cove.tethers.map((_, index) => index).filter((index) => hud.whole[index]).map((index) => ({ index, ...site(index) }));
      const near = closest(sdk, whole);
      return near && click(on(near, "Tether"), "Tether");
    }
    case "untether": {
      const tied = nearest(me, cove.tethers.map((_, index) => site(index)));
      return click(on(tied, "Untether"), "Untether");
    }
    case "mend": return click(on(site(job.site), "Repair"), "Repair");
    case "clear": return walk(stepTo(sdk, me, (tile) => cove.crates.every((crate) => apart(tile, at(berthed, crate.tile)) >= CLEAR_OF_CRATE)));
    case "leaveFire": return walk(stepTo(sdk, me, (tile) => !fires.some((fire) => burns(tile, fire))));
    case "douse": return write.interactNpc(job.fire.index, "Douse");
    case "pool": {
      // Each is off its own island: it stays with the one it set out for.
      state.pool ??= closest(sdk, cove.islands.map(({ pool }, index) => ({ ...at(berthed, pool), index }))).index;
      const pool = at(berthed, cove.islands[state.pool].pool);
      return hit(npcs.find((npc) => npc.id === cove.npcs.pool && npc.x === pool.x && npc.y === pool.y), "Harpoon", pool);
    }
    case "crate": {
      const crate = closest(sdk, job.tools.flatMap((tool) => offering(CRATES[tool][1], CRATES[tool][0])));
      return click(crate, Object.values(CRATES).find(([name]) => name === crate?.name)?.[1]);
    }
    case "fill": {
      const pump = closest(sdk, PUMP.flatMap((option) => offering(option, PUMP_NAME)));
      return click(pump, pump?.options.find((option) => PUMP.includes(option)));
    }
    case "fish": {
      return hit(spot, "Harpoon", stepTo(sdk, at(berthed, cove.tethers.find(({ name }) => name === island.name).tile), () => true));
    }
    case "cook": return click(closest(sdk, offering("Cook-at")), "Cook-at");
    case "load": {
      const working = cove.crates.filter(({ cannon }) => !locs.some((loc) => loc.id === cannon.disabled)).map(({ tile }) => at(berthed, tile));
      const crate = closest(sdk, working);
      return crate && hit(npcs.find((npc) => npc.x === crate.x && npc.y === crate.y), "Fill", crate);
    }
    default: return undefined;
  }
}

/** One tick in the cove. */
function turn(ctx, facts) {
  const { sdk, state } = ctx;
  const { read, write } = sdk.client;
  const { cove } = facts;
  const hud = hudOf(sdk, cove);
  if (!hud || state.over) return;
  const { berthed } = state;
  const me = read.getPlayer();
  const tick = read.tick();
  if (!read.runToggled(read.self()) && read.runEnergy(read.self()) > LEAST_RUN) write.setRun(true);
  const pace = read.runToggled(read.self()) ? 2 : 1;
  const npcs = read.getNearbyNpcs({ radius: SCENE });
  const bag = bagOf(sdk, cove);
  if (!hud.under) state.pool = null;
  const crewmates = read.getNearbyPlayers({ radius: CREW_TILES });
  const crates = cove.crates.map(({ tile }) => at(berthed, tile));
  const sites = cove.tethers.map(({ tile }, index) => ({ index, ...at(berthed, tile) }));
  const fires = npcs.filter((npc) => npc.id === cove.npcs.fire);
  const wave = state.waveAt === null || tick > state.waveAt + cove.waveTicks + WAVE_OVER ? null : state.waveAt + cove.waveTicks - tick;
  const whole = wave === null ? null : closest(sdk, sites.filter(({ index }) => hud.whole[index]));
  const broken = closest(sdk, sites.filter((site) => !hud.whole[site.index] && apart(me, site) <= MEND_STEPS));
  if (state.island === null || (state.phase === "fish" && bag.fish === 0 && state.job !== "fish")) state.island = islandFor(cove, berthed, me, state.island, crewmates);
  // Whoever only runs through a fire goes on: stepping back out of it, and in again, costs more.
  const stood = state.stoodAt === `${me.x},${me.y}`;
  state.stoodAt = `${me.x},${me.y}`;
  const near = fires.filter((fire) => gap(me, fire) <= FIRE_TILES && stepsTo(sdk, fire) <= FIRE_STEPS);
  const seen = {
    hud, bag, crew: crewmates.length + 1, wave,
    tethered: read.getVarbit(cove.varbits.tethered) > 0,
    toTether: whole ? Math.ceil(stepsTo(sdk, whole) / pace) : Infinity,
    near: withinReach(sdk, bag, fires.some((fire) => gap(me, fire) <= FIRE_TILES)), freed: tick - state.waveOver > WAVE_OVER,
    burning: nearest(me, near), inFire: stood && fires.some((fire) => burns(me, fire)),
    broken: broken && (state.errand === "mend" || stepsTo(sdk, broken) <= MEND_STEPS) ? broken.index : null,
    torrent: tick - state.torrentAt <= cove.torrentTicks && crates.some((crate) => apart(me, crate) < CLEAR_OF_CRATE),
    walk: Math.ceil(apart(me, nearest(me, crates)) / pace),
  };
  const job = decide(state, cove, seen);
  if (job.kind === "hold") return;
  if (state.torrentAt + cove.torrentTicks >= tick && job.kind === "load" && !seen.torrent && crates.some((crate) => apart(me, crate) <= TORRENT_TILES)) return;
  const sign = `${me.x},${me.y} ${bag.raw} ${bag.cooked} ${bag.water} ${bag.free} ${hud.under ? hud.points : ""}`;
  const spots = job.kind === "fish" ? spotsOf(npcs, cove, fires, cove.islands[state.island].spots.map((tile) => at(berthed, tile))) : [];
  const spot = spots.find((npc) => npc.id === cove.npcs.jumping) ?? spots.find((npc) => npc.index === state.spot?.index && apart(npc, state.spot) === 0) ?? nearest(me, spots);
  if (job.kind === "fish") Object.assign(state, { spot: spot && { index: spot.index, x: spot.x, y: spot.y } });
  const click = { tick, name: `${job.kind} ${spot ? `${spot.index} ${spot.x},${spot.y}` : ""}${job.site ?? job.fire?.index ?? ""}`, sign, patience: PATIENCE[job.kind] ?? IDLE_TICKS };
  if (due(state, click)) start(ctx, cove, job, { me, npcs, fires, berthed, locs: read.getNearbyLocs({ radius: SCENE }), island: cove.islands[state.island], hud, spot });
}

/** The island to fish at: the one it is on, else the one with the fewest of the crew; when they are alike the crew takes turns, alone it is either. */
function islandFor({ islands }, berthed, me, current, crewmates) {
  if (current !== null) return current;
  const crowd = islands.map(({ shrine }) => crewmates.filter((player) => apart(player, at(berthed, shrine)) <= 15).length);
  if (crowd[0] !== crowd[1]) return crowd[0] < crowd[1] ? 0 : 1;
  if (!crewmates.length) return Math.floor(Math.random() * islands.length);
  return crewmates.filter(({ index }) => index < me.index).length % islands.length;
}

const owedOf = (sdk, { reward }) => sdk.client.read.getVarbit(reward.varbit);
const playedOut = ({ params, state }) => params.fights > 0 && state.fights >= params.fights;
const wantsReward = (ctx, facts) => owedOf(ctx.sdk, facts) > 0 && (playedOut(ctx) || owedOf(ctx.sdk, facts) >= ctx.params.collectAt);

const tempoross = {
  id: "tempoross",
  name: "Tempoross",
  description: "Subdues Tempoross fight after fight: fishes, cooks and loads the cannons, ties itself down before the waves, puts out fires, mends masts, harpoons the spirit pool, and empties the reward pool into the bank.",
  members: true,
  params: {
    fights: { type: "number", label: "Fights to finish (0 = forever)", default: 0, min: 0 },
    alone: { type: "boolean", label: "Sail out alone rather than with whoever boards", default: false },
    collectAt: { type: "number", label: "Empty the reward pool once so many permits are held", default: 10, min: 1, max: 1000 },
  },
  onStart({ sdk, state }) {
    const heard = sdk.client.read.getChat({ limit: 1 })[0]?.serial ?? -1;
    Object.assign(state, { fights: 0, heard, island: null, phase: "fish", waveAt: null, waveOver: -Infinity, torrentAt: -Infinity, berthed: null, sailed: false, over: false, pool: null, stocked: false, errand: null, ...NO_JOB });
    state.facts = sdk.data.server.bossFight(ACTIVITY);
  },
  tasks: [
    {
      name: "out in the cove",
      when({ sdk, state }) {
        if (inBox(sdk.client.read.getPlayer(), state.facts.camp)) state.berthed = null;
        else state.berthed ??= berth(sdk, state.facts.cove);
        return state.berthed !== null;
      },
      async run(ctx) {
        const { sdk, state } = ctx;
        state.sailed ||= !state.over;
        listen(ctx, state.facts.cove);
        turn(ctx, state.facts);
        await sdk.client.actions.waitForTicks(1);
      },
    },
    {
      name: "back ashore",
      when: ({ state }) => state.sailed || state.over,
      async run(ctx) {
        const { sdk, state } = ctx;
        listen(ctx, state.facts.cove);
        if (state.sailed) ended(ctx, "lost to the storm");
        Object.assign(state, { over: false, island: null, phase: "fish", stocked: false, waveAt: null, torrentAt: -Infinity, errand: null, ...NO_JOB });
        await sdk.client.actions.dismissBlockingUI();
      },
    },
    {
      name: "empty the reward pool",
      when: (ctx) => wantsReward(ctx, ctx.state.facts),
      run: (ctx) => emptyReward(ctx, ctx.state.facts, isOurs(ctx.state.facts.cove)),
    },
    {
      name: "done",
      when: playedOut,
      run: () => "stop",
    },
    {
      name: "wait aboard",
      when: ({ sdk, state }) => inBox(sdk.client.read.getPlayer(), state.facts.entrance.deck),
      run: ({ sdk }) => sdk.client.actions.waitForTicks(1),
    },
    {
      name: "board",
      async run(ctx) {
        const { sdk, state, params } = ctx;
        const { skill, entrance, camp } = state.facts;
        const { read } = sdk.client;
        if (read.getSkill(skill.name).level < skill.level) {
          ctx.log(`Tempoross asks for ${skill.level} ${skill.name}`);
          return "stop";
        }
        const aboard = () => inBox(read.getPlayer(), entrance.deck) || !inBox(read.getPlayer(), camp);
        const way = params.alone ? { ...entrance, option: entrance.alone } : entrance;
        return (await takeWay(ctx, way, aboard, { ticks: params.alone ? SAIL_TICKS : undefined })) ? undefined : "stop";
      },
    },
  ],
};

module.exports = { tempoross, _test: { decide, stocksUp, catchFor, timeToCook, bagOf } };
