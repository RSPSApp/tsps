"use strict";

// The Wintertodt, played as a player plays it: it takes a corner, keeps its brazier lit and mended and its pyromancer on her feet,
// chops roots, makes kindling of them and feeds the fire, steps out from under the snow, drinks what it brewed when it gets cold, and
// waits by the doors when it has nothing left to drink. Between rounds it empties the reward cart into the bank. Where things are and
// what the HUD's numbers mean is `sdk.data`'s (bossFight("Wintertodt")).

const ACTIVITY = "Wintertodt";
/** What it works with, each from its own crate in the prison when it has none; the way it is known among what it carries or wears. */
const TOOLS = Object.freeze([
  { option: "Take-axe", has: /(^| )axe( |$)/i },
  { option: "Take-knife", has: /^(knife|fletching knife)$/i },
  { option: "Take-tinderbox", has: /^(tinderbox|bruma torch( \(off-hand\))?)$/i },
  { option: "Take-hammer", has: /hammer/i },
]);
/** Drinks below this share of its warmth, and with nothing to drink goes to stand by the doors below the other. */
const COLD_RATIO = 0.45;
const RETREAT_RATIO = 0.3;
/** Whoever is thinly dressed is hit harder: it keeps so many of the worst hits it has taken between itself and the cold. */
const COLD_HITS = 1.7;
const RETREAT_HITS = 1.1;
/** On the way to the doors it is hit about once in so many ticks: with nothing to drink it sets out while it can still take that. */
const HIT_EVERY_TICKS = 12;
/** The cold itself takes no more than this at a time from anyone the doors open for. */
const MOST_COLD = 0.33;
const TIRED_ENERGY = 10;
/** A corner is too far from the doors when the way back from it can cost more than this. */
const WAY_BACK_RATIO = 0.7;
/** Goes back to work from the doors with this much. */
const WARM_RATIO = 0.6;
/** How many potions it brews at a time. */
const BREW = 3;
/** With fewer fires burning than this the energy hardly drains: whoever is out of fuel goes and lights another. */
const ENOUGH_FIRES = 3;
/** A load is so many roots, fewer while the energy is nearly gone: they are worth nothing once the round ends. */
const LOAD = 14;
const LAST_LOAD = 5;
const LAST_ENERGY_RATIO = 0.2;
/** With less than this left it burns what it has as it is. */
const HURRY_ENERGY_RATIO = 0.08;
/** So many ticks without a motion, a step or anything gained, and it clicks again. */
const IDLE_TICKS = 4;
/** The cold stops a player's hands at these: it sees that sooner. */
const STOPPED_TICKS = 2;
const STOPS = Object.freeze(["fletch", "feed"]);
/** A motion says it is at work, but the last one stays on show after a drink: with nothing gained for so long it clicks again all the same. */
const WORKS = Object.freeze(["chop", "fletch", "feed", "pick", "light", "fix"]);
const FRUITLESS_TICKS = 12;
/** The whole prison: from its north corners the doors are nearly fifty tiles off. */
const SCENE = 64;
const NEAR_TILES = 14;
const DOOR_TICKS = 12;
const DOOR_TRIES = 5;
const CART_TICKS = 60;
const TRAVEL_TICKS = 2000;

const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const inBox = (tile, box) => tile.z === box.z && tile.x >= box.minX && tile.x <= box.maxX && tile.y >= box.minY && tile.y <= box.maxY;
const nearest = (from, list) => [...list].sort((a, b) => apart(from, a) - apart(from, b))[0] ?? null;

/** Whether a tile is inside the outline (its corners in order). */
function inside({ x, y }, outline) {
  let odd = false;
  outline.forEach(([xi, yi], i) => {
    const [xj, yj] = outline[(i + outline.length - 1) % outline.length];
    if ((yi > y + 0.5) !== (yj > y + 0.5) && x + 0.5 < ((xj - xi) * (y + 0.5 - yi)) / (yj - yi) + xi) odd = !odd;
  });
  return odd;
}

/** The numbers on the HUD, as its last update set them; null before the first. */
function hudOf(sdk, { hud }) {
  const args = sdk.client.read.getWidgetScripts().findLast(({ scriptId }) => scriptId === hud.script)?.args;
  if (!args) return null;
  return { points: args[0], energy: args[1] / hud.full, up: args.slice(2, 6).map(Boolean), braziers: args.slice(6, 10) };
}

/**
 * The tiles the falling snow will hurt: five patches in a cross break the brazier under them over everyone beside it, five on
 * the diagonals are a square of ice. One patch alone only puts a fire out or hits a pyromancer.
 */
function dangers(snow) {
  const at = new Set(snow.map(({ x, y }) => `${x},${y}`));
  const around = ({ x, y }, steps) => steps.every(([dx, dy]) => at.has(`${x + dx},${y + dy}`));
  return snow.flatMap(({ x, y }) => {
    if (around({ x, y }, [[0, 1], [1, 0], [0, -1], [-1, 0]])) return [{ x, y, radius: 2 }];
    return around({ x, y }, [[1, 1], [1, -1], [-1, 1], [-1, -1]]) ? [{ x, y, radius: 1 }] : [];
  });
}

const hurtBy = (tile, falling) => falling.some((spot) => apart(tile, spot) <= spot.radius);

/** The nearest tile it can step to where nothing comes down. */
function wayOut(sdk, me, falling) {
  const tiles = [];
  for (let dx = -4; dx <= 4; dx++) for (let dy = -4; dy <= 4; dy++) tiles.push({ x: me.x + dx, y: me.y + dy, z: me.z });
  const self = sdk.client.read.self();
  return nearest(me, tiles.filter((tile) => !hurtBy(tile, falling) && !sdk.client.queries.tileBlocked(self, tile)));
}

/** What it has of the prison's things, and which tools it is without. */
function bagOf(sdk, { items }) {
  const held = sdk.client.read.getInventory();
  const names = [...held, ...sdk.client.read.getEquipment()].map(({ name }) => name);
  const count = (name) => held.filter((item) => item.name === name).length;
  return {
    roots: count(items.root), kindling: count(items.kindling), herbs: count(items.herb), unfinished: count(items.unfinished),
    potion: [...items.potions].reverse().find((name) => count(name) > 0) ?? null,
    free: 28 - held.length,
    missing: TOOLS.filter(({ has }) => !names.some((name) => has.test(name))).map(({ option }) => option),
  };
}

/**
 * What to do in the prison: `{ kind, ... }`, one job until it is done or something calls for another. `seen` is what the client
 * shows: `me`, `bag`, `warmth` (0-1), `hud`, `resting` (between rounds), `falling`, `sheltered` (by the doors, where nothing reaches), `walk` (ticks to there).
 */
function decide(state, corner, { bag, warmth, hud, resting, sheltered, brazier, walk = 0 }, fletch) {
  const coldAt = Math.max(COLD_RATIO, COLD_HITS * (state.worstHit ?? 0));
  if (bag.missing.length) return { kind: "crate", option: bag.missing[0] };
  if (!resting && warmth < coldAt && bag.potion) return { kind: "drink", item: bag.potion };
  if (resting) {
    // Herbs only sprout while it storms: the vials it can fetch before.
    if (!bag.potion && bag.unfinished < BREW) return { kind: "crate", option: "Take-concoction" };
    return bag.potion ? { kind: "stand" } : { kind: "shelter" };
  }
  if (!bag.potion && (bag.herbs > 0 && bag.unfinished > 0)) return { kind: "brew" };
  const worst = state.worstHit ?? 0;
  if (warmth < Math.max(RETREAT_RATIO, worst * (RETREAT_HITS + (bag.potion ? 0 : walk / HIT_EVERY_TICKS)))) state.cold = true;
  else if (warmth >= WARM_RATIO) state.cold = false;
  const wantsBrew = !bag.potion && hud.energy > LAST_ENERGY_RATIO;
  // A fire cannot be lit while its pyromancer is down, and only a dose gets her up.
  const needsDose = !bag.potion && !hud.up[corner.index];
  if (state.cold || needsDose || (wantsBrew && (sheltered || warmth < coldAt || bag.roots + bag.kindling === 0))) {
    if (!bag.potion && bag.unfinished === 0) return { kind: "crate", option: "Take-concoction" };
    if (!bag.potion && bag.herbs < Math.min(BREW, bag.unfinished)) return { kind: "pick" };
    if (state.cold) return { kind: "shelter" };
  }
  const { broken, unlit } = brazier;
  if (!hud.up[corner.index] && bag.potion) return { kind: "heal" };
  if (hud.braziers[corner.index] === broken) return { kind: "fix" };
  if (hud.braziers[corner.index] === unlit && hud.up[corner.index]) return { kind: "light" };

  const hurry = hud.energy < HURRY_ENERGY_RATIO;
  const load = Math.min(hud.energy < LAST_ENERGY_RATIO ? LAST_LOAD : LOAD, bag.roots + bag.kindling + bag.free);
  if (bag.roots + bag.kindling === 0) state.phase = "chop";
  else if (hurry || bag.roots + bag.kindling >= load) state.phase = "burn";
  if (state.phase === "chop") return { kind: "chop" };
  if (fletch && !hurry && bag.roots > 0 && !(state.feeding && bag.kindling > 0)) return { kind: "fletch" };
  return { kind: "feed" };
}

/** Whether a corner is near enough to the doors for someone the cold hits this hard. */
const withinReach = (brazier, doors, worst) => worst * (RETREAT_HITS + apart(brazier, doors) / 2 / HIT_EVERY_TICKS) <= WAY_BACK_RATIO;

/** Another corner to move to while its own fire burns and it has nothing to feed it: the nearest one that is out with nobody seen at it, while too few burn; null to stay. */
function cornerInNeed({ corners, hud: { brazier } }, home, hud, potion, me, players, inReach) {
  if (hud.braziers[home] !== brazier.lit || hud.braziers.filter((fire) => fire === brazier.lit).length >= ENOUGH_FIRES) return null;
  const cold = corners.map((corner, index) => ({ index, ...corner.brazier })).filter((spot) => spot.index !== home && inReach(spot) && hud.braziers[spot.index] !== brazier.lit
    && (hud.up[spot.index] || potion) && !players.some((player) => apart(player, spot) <= NEAR_TILES / 2));
  return nearest(me, cold)?.index ?? null;
}

/** Where a job is done and the click that starts it. */
function start(ctx, facts, corner, job, me) {
  const { sdk } = ctx;
  const { read, write } = sdk.client;
  const { cold } = facts;
  const slot = (name) => read.getInventory().find((item) => item.name === name)?.slot ?? -1;
  const locs = read.getNearbyLocs({ radius: SCENE });
  const click = (loc, option) => { if (loc) write.interactLoc(loc.x, loc.y, loc.id, option); };
  const offering = (option, name) => locs.filter((loc) => loc.options.includes(option) && (!name || loc.name === name));
  const fire = (option) => click(offering(option).find((loc) => loc.x === corner.brazier.x && loc.y === corner.brazier.y), option);
  switch (job.kind) {
    case "crate": return click(nearest(me, offering(job.option)), job.option);
    case "drink": return write.useItem(slot(job.item), "Drink");
    case "brew": return write.useItemOnItem(slot(cold.items.herb), slot(cold.items.unfinished));
    // By the doors, where nothing reaches whoever is picking.
    case "pick": return click(nearest(me, offering("Pick", cold.herbs).filter((loc) => apart(loc, facts.entrance.inside) <= NEAR_TILES)), "Pick");
    case "chop": return click(nearest(corner.brazier, offering("Chop", cold.roots)), "Chop");
    case "fletch": return write.useItemOnItem(read.getInventory().find((item) => TOOLS[1].has.test(item.name))?.slot ?? -1, slot(cold.items.root));
    case "light": return fire("Light");
    case "fix": return fire("Fix");
    case "feed": return fire("Feed");
    case "heal": {
      const her = read.getNearbyNpcs({ radius: SCENE }).find((npc) => npc.x === corner.pyromancer.x && npc.y === corner.pyromancer.y);
      if (her) write.interactNpc(her.index, "Help");
      // Too far off to be seen: towards her first.
      else write.walk(corner.brazier.x + 1, corner.brazier.y < corner.pyromancer.y ? corner.brazier.y - 1 : corner.brazier.y + 3, true);
      return undefined;
    }
    case "shelter": return write.walk(facts.entrance.inside.x, facts.entrance.inside.y, true);
    default: return undefined;
  }
}

/** One tick in the prison. */
function turn(ctx, facts) {
  const { sdk, state, params } = ctx;
  const { read, write } = sdk.client;
  const { cold } = facts;
  const me = read.getPlayer();
  const tick = read.tick();
  const hud = hudOf(sdk, cold);
  if (!hud || me.hitpoints <= 0) return;
  if (!read.runToggled(read.self()) && read.runEnergy(read.self()) > TIRED_ENERGY) write.setRun(true);
  state.corner ??= pickCorner(sdk, cold, params.corner);
  const bag = bagOf(sdk, cold);
  const resting = read.getVarbit(cold.varbits.rest) > 0;
  const inReach = (brazier) => withinReach(brazier, facts.entrance.inside, state.worstHit);
  if (params.corner === "any" && !inReach(cold.corners[state.corner].brazier)) {
    const near = nearest(me, cold.corners.map((corner, index) => ({ index, ...corner.brazier })).filter(inReach));
    if (near) state.corner = near.index;
  }
  if (params.corner === "any" && !resting && !state.cold && !bag.missing.length && bag.roots + bag.kindling === 0) {
    state.corner = cornerInNeed(cold, state.corner, hud, bag.potion, me, read.getNearbyPlayers({ radius: SCENE }), inReach) ?? state.corner;
  }
  const corner = { ...cold.corners[state.corner], index: state.corner };
  const falling = dangers(read.getNearbyLocs({ radius: NEAR_TILES }).filter((loc) => loc.id === cold.snow));
  if (hurtBy(me, falling)) {
    const out = wayOut(sdk, me, falling);
    if (out) write.walk(out.x, out.y, true);
    state.job = null;
    return;
  }
  const warmth = read.getVarbit(cold.varbits.warmth) / cold.warmth.full;
  // What comes every few ticks whatever it does, not the shrapnel or the ice it can step away from.
  if (!resting && /seeps into your bones/.test(read.getChat({ limit: 1 })[0]?.text ?? "")) state.worstHit = Math.max(state.worstHit, Math.min(state.warmth - warmth, MOST_COLD));
  state.warmth = warmth;
  const seen = {
    bag, hud, brazier: cold.hud.brazier, warmth,
    walk: apart(me, facts.entrance.inside) / (read.runToggled(read.self()) ? 2 : 1), resting, sheltered: inside(me, cold.safe),
  };
  const job = decide(state, corner, seen, params.fletch);
  state.feeding = job.kind === "feed";
  if (job.kind === "shelter" && apart(me, facts.entrance.inside) <= 2) return;
  if (job.kind === "stand") {
    const post = standBy(sdk, cold, corner, me);
    if (post && (state.job !== "stand" || tick - state.clickedAt > IDLE_TICKS)) {
      write.walk(post.x, post.y, true);
      Object.assign(state, { job: "stand", clickedAt: tick });
    }
    return;
  }
  // Where it would work something is about to come down: it lets that pass first.
  if (["light", "fix", "feed"].includes(job.kind) && falling.some((spot) => apart(spot, corner.brazier) <= 2)) return;
  if (job.kind === "fletch" && seen.sheltered) {
    write.walk(corner.brazier.x + 1, corner.brazier.y < me.y ? corner.brazier.y + 4 : corner.brazier.y - 3, true);
    return;
  }
  const name = `${job.kind} ${job.option ?? ""}`;
  const sign = `${me.x},${me.y} ${JSON.stringify(bag)}`;
  if (sign !== state.sign) Object.assign(state, { sign, gainedAt: tick, movedAt: tick });
  else if (WORKS.includes(job.kind) && (me.animation ?? -1) >= 0 && tick - Math.max(state.gainedAt, state.clickedAt) < FRUITLESS_TICKS) state.movedAt = tick;
  if (state.job === name && tick - Math.max(state.clickedAt, state.movedAt) < (STOPS.includes(job.kind) ? STOPPED_TICKS : IDLE_TICKS)) return;
  Object.assign(state, { job: name, clickedAt: tick });
  start(ctx, facts, corner, job, me);
}

/** The corner asked for, else the one with the fewest players at it, any of those that are alike. */
function pickCorner(sdk, { corners }, asked) {
  const named = corners.findIndex(({ name }) => name === asked);
  if (named >= 0) return named;
  const players = sdk.client.read.getNearbyPlayers({ radius: SCENE });
  const crowd = ({ brazier }) => players.filter((player) => apart(player, brazier) <= NEAR_TILES / 2).length;
  const crowds = corners.map(crowd);
  const quiet = corners.map((_, index) => index).filter((index) => crowds[index] === Math.min(...crowds));
  return quiet[Math.floor(Math.random() * quiet.length)];
}

/** The tile beside its brazier to wait on for the next round; null when it stands on one. */
function standBy(sdk, { brazierTiles: size }, { brazier }, me) {
  const tiles = [];
  for (let i = 0; i < size; i++) tiles.push({ x: brazier.x + i, y: brazier.y - 1 }, { x: brazier.x + i, y: brazier.y + size }, { x: brazier.x - 1, y: brazier.y + i }, { x: brazier.x + size, y: brazier.y + i });
  if (tiles.some((tile) => tile.x === me.x && tile.y === me.y)) return null;
  return nearest(me, tiles.filter((tile) => !sdk.client.queries.tileBlocked(sdk.client.read.self(), { ...tile, z: me.z })));
}

/** The lines the game ends a round with, for this player: counted once each. */
function countRounds({ sdk, state, log }) {
  for (const line of sdk.client.read.getChat({ limit: 30 })) {
    if (line.serial <= state.heard) continue;
    state.heard = line.serial;
    if (/subdued Wintertodt count is|did not earn enough points/.test(line.text)) {
      state.rounds += 1;
      state.phase = "chop";
      log(`Round ${state.rounds}: ${/count is/.test(line.text) ? "rewarded" : "not enough points"}`);
    }
  }
}

/** Whether it is time to empty the cart: its rounds are played, or it is owed enough. */
const owedOf = (sdk, { cold }) => sdk.client.read.getVarbit(cold.varbits.owed);
const playedOut = ({ params, state }) => params.rounds > 0 && state.rounds >= params.rounds;
const wantsOut = (ctx, facts) => playedOut(ctx) || owedOf(ctx.sdk, facts) >= ctx.params.collectAt;

/** Through the doors, in or out. */
async function throughDoors({ sdk, log }, facts, way) {
  const { read, write, actions } = sdk.client;
  const there = way === facts.exit ? facts.camp : facts.lair;
  const walked = await actions.walkTo(way.tile.x, way.tile.y, 2, { z: way.tile.z, timeoutTicks: TRAVEL_TICKS });
  if (!walked.success) throw new Error(`Could not reach the ${way.object}: ${walked.message}`);
  for (let tries = 0; tries < DOOR_TRIES; tries++) {
    const doors = read.findNearbyLoc(way.object, { option: way.option });
    if (doors) write.interactLoc(doors.x, doors.y, doors.id, way.option);
    for (let waited = 0; waited < DOOR_TICKS; waited++) {
      await actions.waitForTicks(1);
      if (inBox(read.getPlayer(), there)) return true;
      const dialog = read.getDialog();
      if (dialog?.options?.length) write.clickDialog(Math.max(0, dialog.options.indexOf(way.confirm)));
    }
  }
  log(`Could not get through the ${way.object}`);
  return false;
}

/** Searches the cart until nothing is owed or the bag is full, and puts what it found in the bank. */
async function emptyCart({ sdk, log }, facts) {
  const { read, write, actions } = sdk.client;
  // What it came with, not a second torch or axe the cart gave.
  const kept = new Set(read.getInventory().map(({ name }) => name).filter((name) => TOOLS.some(({ has }) => has.test(name))));
  while (owedOf(sdk, facts) > 0) {
    const before = owedOf(sdk, facts);
    const cart = read.findNearbyLoc(facts.cold.cart, { radius: SCENE, option: "Big-search" });
    if (!cart) throw new Error(`No ${facts.cold.cart} in sight`);
    write.interactLoc(cart.x, cart.y, cart.id, "Big-search");
    await actions.waitForCondition(() => owedOf(sdk, facts) === 0 || read.getInventory().length >= 28, CART_TICKS).catch(() => null);
    await actions.dismissBlockingUI();
    log(`Took ${before - owedOf(sdk, facts)} rewards from the cart`);
    const opened = await actions.openBank();
    if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
    for (const name of new Set(read.getInventory().map((item) => item.name))) if (!kept.has(name)) await actions.depositItem(name, -1);
    await actions.closeBank();
    if (owedOf(sdk, facts) === before) throw new Error("The cart gives nothing");
  }
}

const wintertodt = {
  id: "wintertodt",
  name: "Wintertodt",
  description: "Subdues the Wintertodt round after round: lights, mends and feeds a brazier, heals its pyromancer, dodges the snow, brews what keeps it warm, and empties the reward cart into the bank.",
  members: true,
  params: {
    rounds: { type: "number", label: "Rounds to play (0 = forever)", default: 0, min: 0 },
    corner: { type: "choice", label: "Corner to work at", choices: ["any", "south-west", "north-west", "north-east", "south-east"], default: "any" },
    fletch: { type: "boolean", label: "Make kindling of the roots (more points, more slowly)", default: true },
    collectAt: { type: "number", label: "Empty the cart once so many rewards are owed", default: 10, min: 1, max: 100 },
  },
  onStart({ sdk, state }) {
    const heard = sdk.client.read.getChat({ limit: 1 })[0]?.serial ?? -1;
    Object.assign(state, { rounds: 0, heard, corner: null, phase: "chop", cold: false, worstHit: 0, warmth: 0, feeding: false, job: null, clickedAt: -Infinity, movedAt: -Infinity, gainedAt: -Infinity, sign: "" });
    state.facts = sdk.data.server.bossFight(ACTIVITY);
    const [x, y] = [0, 1].map((axis) => Math.round(state.facts.cold.safe.reduce((sum, corner) => sum + corner[axis], 0) / state.facts.cold.safe.length));
    state.facts.entrance.inside = { x, y };
  },
  tasks: [
    {
      name: "in the prison",
      when: (ctx) => inBox(ctx.sdk.client.read.getPlayer(), ctx.state.facts.lair),
      async run(ctx) {
        const { sdk, state } = ctx;
        countRounds(ctx);
        const resting = sdk.client.read.getVarbit(state.facts.cold.varbits.rest) > 0;
        if (resting && wantsOut(ctx, state.facts)) await throughDoors(ctx, state.facts, state.facts.exit);
        else {
          turn(ctx, state.facts);
          await sdk.client.actions.waitForTicks(1);
        }
      },
    },
    {
      name: "empty the cart",
      when: (ctx) => owedOf(ctx.sdk, ctx.state.facts) > 0 && wantsOut(ctx, ctx.state.facts),
      async run(ctx) {
        const { bank } = ctx.state.facts;
        const walked = await ctx.sdk.client.actions.walkTo(bank.x, bank.y, 5, { z: bank.z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the camp: ${walked.message}`);
        await emptyCart(ctx, ctx.state.facts);
      },
    },
    {
      name: "done",
      when: playedOut,
      run: () => "stop",
    },
    {
      name: "go in",
      async run(ctx) {
        const { skill } = ctx.state.facts;
        if (ctx.sdk.client.read.getSkill(skill.name).level < skill.level) {
          ctx.log(`The Wintertodt asks for ${skill.level} ${skill.name}`);
          return "stop";
        }
        ctx.state.corner = null;
        return (await throughDoors(ctx, ctx.state.facts, ctx.state.facts.entrance)) ? undefined : "stop";
      },
    },
  ],
};

module.exports = { wintertodt, _test: { decide, dangers, inside, bagOf } };
