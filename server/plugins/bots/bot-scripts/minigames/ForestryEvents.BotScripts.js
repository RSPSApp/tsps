"use strict";

// How each Forestry event is played, from what it looks like and says. An event is `{ seen(view), play(ctx, view) }`: whether it is in
// sight, and what to do about it this tick. `view` is what is around the player this tick (Forestry.BotScripts.js), `state.memory` what
// it has learnt of this one event, and `play` answers "chop" when there is nothing to do but cut the trees.

const { apart, nearest } = require("./Rounds.BotScripts");

/** So long without a word after a click and it clicks again. */
const ANSWER_TICKS = 8;
/** Logs to have before going to a beehive: what one player's hive takes. */
const HIVE_LOGS = 5;
const MAKE_ALL = 28;
/** So many ticks before a bird strikes it is on its way out of reach. */
const STEP_BACK = 4;

const isLog = ({ name }) => /\blogs$/i.test(name);
const crowd = (view, tile) => view.players.filter((player) => apart(player, tile) <= 1).length;
/** The tiles about one, near enough to step to. */
const around = ({ x, y }) => [-2, -1, 0, 1, 2].flatMap((dx) => [-2, -1, 0, 1, 2].map((dy) => ({ x: x + dx, y: y + dy })));
/** What it has learnt of this event so far. */
const memory = ({ state }, initial) => (state.memory ??= initial());

/** What a mulch is worth to a sapling that wants `recipe`. */
function worth({ any, right, misplaced }, recipe, mulch) {
  const wanted = recipe.filter((name, slot) => name !== mulch[slot]);
  const others = mulch.filter((name, slot) => name !== recipe[slot]);
  const elsewhere = others.filter((name) => {
    const at = wanted.indexOf(name);
    return at >= 0 && wanted.splice(at, 1).length > 0;
  }).length;
  return any + right * (recipe.length - others.length) + misplaced * elsewhere;
}

const sapling = {
  seen: (view) => view.locs.find(({ options }) => options.includes(view.facts.sapling.option)),
  play(ctx, view) {
    const { write } = ctx.sdk.client;
    const { sapling: facts } = view.facts;
    const { ingredients } = facts;
    // Every recipe it may still want: what it says of each mulch rules out the rest.
    const book = memory(ctx, () => ({ mulch: [], recipes: ingredients.flatMap((a) => ingredients.flatMap((b) => ingredients.map((c) => [a, b, c]))) }));
    for (const line of view.said) {
      const added = line.match(/^You create some mulch using (.+) as the first|^You add some (.+) to your mulch as/);
      if (added) book.mulch.push(added[1] ?? added[2]);
      const [, percent] = line.match(/nutritional value of the mulch to be (\d+)%/) ?? [];
      if (!percent) continue;
      const left = book.recipes.filter((recipe) => worth(facts.worth, recipe, book.mulch) === Number(percent));
      Object.assign(book, { mulch: [], recipes: left.length ? left : book.recipes });
    }
    const stage = facts.mulch.findIndex((id) => view.bag.some((item) => item.id === id)) + 1;
    const plant = sapling.seen(view);
    if (stage === facts.mulch.length) return ctx.click("feed", () => write.interactLoc(plant.x, plant.y, plant.id, facts.option));
    // Three different ones tell most; what is in the mulch already stays in.
    const variety = (recipe) => new Set(recipe).size;
    const fits = book.recipes.filter((recipe) => book.mulch.every((name, slot) => recipe[slot] === name));
    const [recipe] = (fits.length ? fits : book.recipes).sort((a, b) => variety(b) - variety(a));
    const pile = view.locs.find(({ name, options }) => options.includes(facts.collect) && name.toLowerCase() === recipe[stage]);
    return pile && ctx.click(`collect ${stage}`, () => write.interactLoc(pile.x, pile.y, pile.id, facts.collect));
  },
};

const roots = {
  seen: (view) => view.locs.some(({ name, options }) => view.facts.roots.names.includes(name) && options.includes(view.facts.chop)),
  play(ctx, view) {
    const { facts, me } = view;
    const standing = view.locs.filter(({ options }) => options.includes(facts.chop));
    // The glowing one pays most.
    const root = facts.roots.names.map((name) => nearest(me, standing.filter((loc) => loc.name === name))).find(Boolean);
    return ctx.click(`root ${root.x} ${root.y}`, () => ctx.sdk.client.write.interactLoc(root.x, root.y, root.id, facts.chop));
  },
};

const flowering = {
  seen: (view) => view.npcs.some(({ id }) => view.facts.flowering.bushes.includes(id)),
  play(ctx, view) {
    const { write } = ctx.sdk.client;
    const { flowering: facts } = view.facts;
    // Two bushes are in flower at a time: `open` are those that answered, `closed` those that did not, `from` where its pollen came from.
    const garden = memory(ctx, () => ({ open: new Set(), closed: new Set(), from: null, asked: null, busyUntil: 0 }));
    const { asked } = garden;
    if (asked) {
      if (view.box) {
        if (view.box === facts.same) garden.from = asked.index;
        else {
          // One that was in flower and no longer is: another pair has opened.
          if (garden.open.has(asked.index)) for (const bushes of [garden.open, garden.closed]) bushes.clear();
          garden.closed.add(asked.index);
        }
        garden.asked = null;
      } else if (view.said.some((line) => /collect some Strange pollen|awarded/.test(line))) {
        garden.open.add(asked.index);
        Object.assign(garden, { from: asked.index, asked: null });
      } else if (view.tick - asked.tick < ANSWER_TICKS) return undefined;
      garden.busyUntil = asked.tick + facts.ticks;
    }
    // It is still at the last one: a click now is lost.
    if (view.tick < garden.busyUntil) return undefined;
    const carrying = view.bag.some(({ name }) => name === facts.pollen);
    const growing = view.npcs.filter(({ id, index, options }) => facts.bushes.includes(id) && options.includes(facts.option) && !(carrying && index === garden.from));
    let choice = growing.filter(({ index }) => garden.open.has(index));
    if (!choice.length) choice = growing.filter(({ index }) => !garden.closed.has(index));
    if (!choice.length) garden.closed.clear();
    const bush = nearest(view.me, choice);
    if (!bush) return undefined;
    garden.asked = { index: bush.index, tick: view.tick };
    return write.interactNpc(bush.index, facts.option);
  },
};

const leprechaun = {
  seen: (view) => view.npcs.find(({ name }) => name === view.facts.leprechaun.name),
  play(ctx, view) {
    const { write } = ctx.sdk.client;
    const { leprechaun: facts } = view.facts;
    if (view.question) return write.clickDialog(Math.max(0, view.question.indexOf(facts.answer)));
    const rainbow = view.locs.find(({ id }) => id === facts.rainbow);
    const power = memory(ctx, () => ({ stood: null }));
    const place = rainbow && `${rainbow.x} ${rainbow.y}`;
    if (rainbow && apart(view.me, rainbow) === 0) power.stood = place;
    if (rainbow && power.stood !== place) return ctx.click(`rainbow ${place}`, () => write.walk(rainbow.x, rainbow.y));
    if (view.full && view.bag.some(isLog)) return ctx.click("deposit", () => write.interactNpc(leprechaun.seen(view).index, facts.option));
    return "chop";
  },
};

const pheasant = {
  seen: (view) => view.npcs.some(({ id }) => id === view.facts.pheasant.bird),
  play(ctx, view) {
    const { write } = ctx.sdk.client;
    const { pheasant: facts } = view.facts;
    const nests = memory(ctx, () => ({ since: new Map() })).since;
    const key = ({ x, y }) => `${x},${y}`;
    const empty = view.locs.filter(({ id }) => id === facts.empty);
    for (const known of [...nests.keys()]) if (!empty.some((nest) => key(nest) === known)) nests.delete(known);
    // Found empty together, the one its bird is still over is the one just left.
    const left = (nest) => view.tick - (view.npcs.some((npc) => npc.id === facts.bird && apart(npc, nest) === 0) ? 0 : 1);
    for (const nest of empty) if (!nests.has(key(nest))) nests.set(key(nest), left(nest));
    // A bird that takes off makes for the nest that was empty before, and strikes whoever is beside it: the one it left is the safe one.
    const [safe, ...struck] = empty.sort((a, b) => nests.get(key(b)) - nests.get(key(a)));
    const landing = struck.length > 0 && view.tick - nests.get(key(safe)) >= facts.strikes - STEP_BACK;
    const exposed = (tile, reach) => landing && struck.some((nest) => apart(nest, tile) <= reach);
    // Whether the way to a tile leads past a nest that is about to be struck: on some stretch of the walk it is beside one.
    const between = (from, to, at) => at >= Math.min(from, to) - 1 && at <= Math.max(from, to) + 1;
    const passes = (tile) => {
      if (!landing) return false;
      const way = [view.me, ...(ctx.sdk.client.queries.findPath(tile.x, tile.y).waypoints ?? [])];
      return way.some((to, n) => n > 0 && struck.some((nest) => between(way[n - 1].x, to.x, nest.x) && between(way[n - 1].y, to.y, nest.y)));
    };
    const forester = view.bag.some(({ id }) => id === facts.egg) ? view.npcs.find(({ name }) => name === facts.forester) : null;
    const goal = forester ?? safe;
    if (exposed(view.me, 1)) {
      const clear = around(view.me).filter((tile) => !exposed(tile, 1)).sort((a, b) => apart(view.me, a) - apart(view.me, b));
      // The first it can stand on and get to in time: a click at a tree or a nest leaves it beside the one that is struck.
      const step = clear.find(({ x, y }) => {
        const { result, tiles } = ctx.sdk.client.queries.findPath(x, y, { exact: true });
        return result === "planned" && tiles <= STEP_BACK * 2;
      });
      return step && ctx.click("step back", () => write.walk(step.x, step.y), 1);
    }
    // What it wants is beside that nest too, or the way there leads past it: it waits for the bird to have landed.
    if (!goal || exposed(goal, 2) || passes(goal)) return undefined;
    if (forester) return ctx.click("hand in", () => write.interactNpc(forester.index, facts.option));
    return ctx.click(`nest ${key(safe)}`, () => write.interactLoc(safe.x, safe.y, safe.id, facts.take));
  },
};

const poachers = {
  seen: (view) => view.npcs.some(({ id, name }) => id === view.facts.poachers.trap || name === "Poacher" || name === "Frightened fox"),
  play(ctx, view) {
    const { poachers: facts } = view.facts;
    // The fox makes for the trap that has been there longest.
    const work = memory(ctx, () => ({ traps: [], on: null }));
    const set = view.npcs.filter(({ id }) => id === facts.trap);
    work.traps = work.traps.filter((index) => set.some((trap) => trap.index === index));
    for (const { index } of set) if (!work.traps.includes(index)) work.traps.push(index);
    if (!work.traps.length) return undefined;
    const traps = work.traps.map((index) => set.find((trap) => trap.index === index));
    const trap = traps.find(({ index }) => index === work.on) ?? traps.find((one) => crowd(view, one) === 0) ?? traps[0];
    work.on = trap.index;
    return ctx.click(`trap ${trap.index}`, () => ctx.sdk.client.write.interactNpc(trap.index, facts.option), facts.ticks + 2);
  },
};

const ritual = {
  seen: (view) => view.npcs.some(({ id }) => view.facts.ritual.circles.flat().includes(id)),
  play(ctx, view) {
    const { circles } = view.facts.ritual;
    const drawn = view.npcs.map((npc) => {
      const shape = circles.findIndex((colours) => colours.includes(npc.id));
      return { x: npc.x, y: npc.y, shape, colour: circles[shape]?.indexOf(npc.id) };
    }).filter(({ shape }) => shape >= 0);
    const odd = drawn.find((one) => drawn.every((other) => other === one || (other.shape !== one.shape && other.colour !== one.colour)));
    if (!odd || apart(view.me, odd) === 0) return undefined;
    return ctx.click(`circle ${odd.x} ${odd.y}`, () => ctx.sdk.client.write.walk(odd.x, odd.y));
  },
};

const entlings = {
  seen: (view) => view.npcs.some(({ id }) => id === view.facts.entlings.id || id === view.facts.entlings.pruned),
  play(ctx, view) {
    const { entlings: facts } = view.facts;
    // What each one called for, how often it was cut, and which cut it has had enough of.
    const shop = memory(ctx, () => ({ orders: new Map(), on: null, asked: null, busyUntil: 0 }));
    const growing = view.npcs.filter(({ id }) => id === facts.id);
    for (const { index, chat } of growing) {
      const areas = facts.requests[chat];
      if (areas && !shop.orders.has(index)) shop.orders.set(index, { areas, cuts: 0, enough: new Set() });
    }
    if (shop.asked) {
      const order = shop.orders.get(shop.asked.index);
      if (view.box) {
        // The stun that comes with it passes by itself.
        if (view.box.includes(facts.wrong)) order.enough.add(shop.asked.area);
      } else if (view.said.includes("You prune the entling.")) order.cuts++;
      else if (view.tick - shop.asked.tick < ANSWER_TICKS / 2) return undefined;
      Object.assign(shop, { asked: null, busyUntil: shop.asked.tick + facts.ticks });
    }
    if (view.tick < shop.busyUntil) return undefined;
    // All done, they stay a while and leave their gift.
    if (!growing.length) return "chop";
    const ordered = growing.filter(({ index }) => shop.orders.has(index));
    const entling = ordered.find(({ index }) => index === shop.on) ?? ordered.sort((a, b) => crowd(view, a) - crowd(view, b) || apart(view.me, a) - apart(view.me, b))[0];
    if (!entling) return undefined;
    shop.on = entling.index;
    const { areas, cuts, enough } = shop.orders.get(entling.index);
    const left = areas.filter((area) => !enough.has(area));
    if (!left.length) enough.clear();
    // Its cuts are shared out evenly over what it asked for.
    const area = (left.length ? left : areas)[cuts % (left.length || areas.length)];
    shop.asked = { index: entling.index, area, tick: view.tick };
    return ctx.sdk.client.write.interactNpc(entling.index, facts.options[area]);
  },
};

const beehive = {
  seen: (view) => view.npcs.some(({ name }) => name === view.facts.beehive.keeper),
  play(ctx, view) {
    const { read, write } = ctx.sdk.client;
    const { beehive: facts } = view.facts;
    if (read.getCreationMenu()) return write.makeItem(0, MAKE_ALL);
    const work = memory(ctx, () => ({ building: false }));
    const logs = view.bag.filter(isLog).length;
    work.building = logs >= HIVE_LOGS || (work.building && logs > 0);
    const hive = view.npcs.find(({ name }) => name === facts.name);
    if (!work.building || !hive) return "chop";
    return ctx.click(`build ${hive.index}`, () => write.interactNpc(hive.index, facts.option));
  },
};

module.exports = { isLog, EVENTS: { sapling, roots, flowering, leprechaun, pheasant, poachers, ritual, entlings, beehive } };
