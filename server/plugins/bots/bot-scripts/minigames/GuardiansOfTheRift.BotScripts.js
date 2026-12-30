"use strict";

// Guardians of the Rift, played as a player plays it: barriers up in the lobby, fragments until the creatures come, then essence at the
// workbench, runes at whichever altar is open and the stones to the Great Guardian, with the cells the altars charge put into the
// barriers, until the rift is closed; then what the Rewards Guardian owes. The temple and the game's screen are `sdk.data`'s
// (bossFight("Guardians of the Rift")).

const Supplies = require("../boss-fighter/Supplies.BotScripts");
const { SCENE, apart, inBox, nearest } = require("./Rounds.BotScripts");

const ACTIVITY = "Guardians of the Rift";
const TRAVEL_TICKS = 3000;
/** A click may take this long to answer: the walk there and what follows. */
const CLICK_TICKS = 25;
const PORTAL_TICKS = 8;
/** Nothing changed for so long at a rock or the bench, and it clicks again. */
const IDLE_TICKS = 7;
/** With this long to go before the creatures come it leaves the rocks: a load at the bench is ready as the altars open. */
const LEAVE_ROCKS_AT = 95;
/** Fragments enough for a whole game alone, and enough to go to the bench with later on. */
const PLENTY = 230;
const A_LOAD = 60;
/** With no more essence than this it still goes to the great remains for the rest. */
const PART_LOAD = 35;
/** A barrier of this tier outlasts the surge and what comes with it. */
const STRONG = 3;
/** So many of those it wants once the rift has surged, at this share of full power. */
const STRONG_BARRIERS = 2;
const SURGE = 0.6;
/** Power it expects to lose before its stones are in. */
const LOSSES = 8;
/** Barriers it raises before a game; the other tiles stay whole for when the rift surges. */
const BARRIERS = 4;
/** From here on in the countdown it waits by the rocks. */
const TO_THE_ROCKS_AT = 40;
/** It sets out for an altar only while it stays open this much longer than the way takes. */
const ALTAR_SPARE = 3;
/** The portal to the great remains is gone in by with at least so many ticks left. */
const PORTAL_SPARE = 14;
/** Kinds of rune in the pack before it empties them into the pool. */
const RUNE_KINDS = 3;
const PACK = 28;
/** Bags with less room than this are emptied at the bank before a game. */
const ROOM_WANTED = 22;
const POUCHES = ["Colossal pouch", "Giant pouch", "Large pouch", "Medium pouch", "Small pouch"];

const pack = ({ sdk }, which) => sdk.client.read.getInventory(which);
const held = (ctx, name) => pack(ctx, { notes: false }).filter((item) => item.name === name).reduce((sum, { count }) => sum + count, 0);
const room = (ctx) => PACK - pack(ctx).length;
const varOf = ({ sdk, state }, name) => sdk.client.read.getVarbit(state.facts.vars[name]);
const running = (ctx) => ctx.sdk.client.read.getVarp(ctx.state.facts.vars.game) > 0 && varOf(ctx, "finished") === 0;
const inTemple = ({ sdk, state }) => inBox(sdk.client.read.getPlayer(), state.facts.temple);
const within = (ctx) => inTemple(ctx) && ctx.sdk.client.read.getPlayer().y > ctx.state.facts.barrier.y;
const until = ({ sdk }, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);

/** The numbers of the game's screen as they were last sent. */
function hud({ sdk, state }) {
  const { script, values } = state.facts.hud;
  const args = sdk.client.read.getWidgetScripts().findLast(({ scriptId }) => scriptId === script)?.args ?? [];
  return Object.fromEntries(values.map((name, index) => [name, args[index] ?? 0]));
}

const locNear = ({ sdk }, wanted) => nearest(sdk.client.read.getPlayer(), sdk.client.read.getNearbyLocs({ radius: SCENE }).filter(wanted));
const named = (ctx, { object, option }) => locNear(ctx, (loc) => loc.name === object && loc.options.includes(option));

/** Clicks a loc and waits for what it brings; whether it came. */
async function click(ctx, loc, option, done, ticks = CLICK_TICKS) {
  const { read, write } = ctx.sdk.client;
  if (read.getDialog()) write.continueDialog();
  if (!loc) return void (await ctx.sdk.client.actions.waitForTicks(1)), false;
  write.interactLoc(loc.x, loc.y, loc.id, option);
  return until(ctx, () => done() || (read.getDialog() !== null && !read.getDialog().options?.length), ticks).then(() => done());
}

/** Stands at a rock or the bench until `enough`, clicking again when nothing more comes of it. */
async function toil(ctx, loc, option, enough, gained) {
  const { read, write, actions } = ctx.sdk.client;
  if (!loc) return void (await actions.waitForTicks(1));
  let [last, since] = [gained(), read.tick()];
  write.interactLoc(loc.x, loc.y, loc.id, option);
  for (let patience = CLICK_TICKS; read.tick() - since < patience;) {
    await actions.waitForTicks(1);
    if (enough()) return;
    if (gained() !== last) [last, since, patience] = [gained(), read.tick(), IDLE_TICKS];
  }
}

const pouchOf = (ctx) => pack(ctx, { notes: false }).find(({ name }) => POUCHES.includes(name));

/** Puts what essence it holds into its pouch, unless that is full. */
async function fillPouch(ctx) {
  const { sdk, state } = ctx;
  const pouch = pouchOf(ctx);
  const { essence } = state.facts.items;
  const before = held(ctx, essence);
  if (!pouch || state.pouchFull || before === 0) return false;
  sdk.client.write.useItem(pouch.slot, "Fill");
  await sdk.client.actions.waitForTicks(1);
  const stowed = before - held(ctx, essence);
  state.pouched += Math.max(0, stowed);
  // Essence left over says that the pouch holds no more.
  state.pouchFull = held(ctx, essence) > 0;
  return stowed > 0;
}

async function emptyPouch(ctx) {
  const pouch = pouchOf(ctx);
  const { essence } = ctx.state.facts.items;
  const before = held(ctx, essence);
  if (pouch) {
    ctx.sdk.client.write.useItem(pouch.slot, "Empty");
    await ctx.sdk.client.actions.waitForTicks(1);
  }
  const got = held(ctx, essence) - before;
  Object.assign(ctx.state, { pouched: got > 0 && room(ctx) === 0 ? Math.max(0, ctx.state.pouched - got) : 0, pouchFull: false });
}

const cellOf = (ctx) => ctx.state.facts.items.cells.findLast((name) => held(ctx, name) > 0);

/**
 * The cell tile for the cell it holds. With no barrier up, or before a game, the nearest bare one; else a barrier the cell makes stronger,
 * the strongest of those (a weak one falls when the rift surges), then a bare one again, and with neither the strongest, which it recharges.
 */
function tileFor(ctx) {
  const { cells } = ctx.state.facts.items;
  const { tiers, option } = ctx.state.facts.tiles;
  const tier = cells.indexOf(cellOf(ctx)) + 1;
  const tiles = ctx.sdk.client.read.getNearbyLocs({ radius: SCENE }).filter((loc) => tiers.includes(loc.id) && loc.options.includes(option));
  const of = (wanted) => nearest(ctx.sdk.client.read.getPlayer(), tiles.filter(({ id }) => tiers.indexOf(id) === wanted));
  const standing = tiles.map(({ id }) => tiers.indexOf(id)).filter((at) => at > 0).sort((a, b) => b - a);
  if (!running(ctx) || standing.length === 0) return of(0);
  // A weak barrier made strong, then a new strong one, then the best of them recharged.
  return of(standing.find((at) => at < tier)) ?? of(0) ?? of(standing[0]);
}

/** Mends a broken cell tile, for which it needs the fragments. */
async function repair(ctx, broken) {
  const { fragments } = ctx.state.facts.items;
  const loc = locNear(ctx, ({ id }) => id === broken.id);
  const before = held(ctx, fragments);
  if (before < broken.fragments) return gather(ctx, () => held(ctx, fragments) >= broken.fragments);
  return void (await click(ctx, loc, broken.option, () => held(ctx, fragments) < before));
}

/** Whether a cell tile is free for a barrier, unbroken. */
const hasTile = ({ sdk, state }) => sdk.client.read.getNearbyLocs({ radius: SCENE }).some(({ id }) => id === state.facts.tiles.tiers[0]);

/** Essence it has, in pack and pouch, and how much more the Great Guardian still needs of it: a stone each, and some for what it loses meanwhile. */
const essenceHeld = (ctx) => held(ctx, ctx.state.facts.items.essence) + ctx.state.pouched;
function wanted(ctx) {
  const { most, power } = hud(ctx);
  return Math.max(0, most - power + LOSSES - essenceHeld(ctx));
}

/** The tier of the strongest barrier there is; 0 when nothing stands between the creatures and the Great Guardian. */
function strongest({ sdk, state }) {
  const { tiers } = state.facts.tiles;
  return Math.max(0, ...sdk.client.read.getNearbyLocs({ radius: SCENE }).map(({ id }) => tiers.indexOf(id)));
}
const bare = (ctx) => strongest(ctx) === 0;
/** How many barriers are strong. */
const strong = ({ sdk, state }) => sdk.client.read.getNearbyLocs({ radius: SCENE }).filter(({ id }) => state.facts.tiles.tiers.indexOf(id) >= STRONG).length;

/**
 * The charged cell it holds: into a rift guardian while there is room for one, since only those thin the creatures out; into a barrier first when
 * none stands, or when none is strong once the rift has surged.
 */
async function useCell(ctx) {
  const { piles, tiles } = ctx.state.facts;
  const cell = cellOf(ctx);
  const screen = hud(ctx);
  const tier = ctx.state.facts.items.cells.indexOf(cell) + 1;
  const surged = screen.power >= screen.most * SURGE;
  const barrier = (screen.elementalAltar > 0 && bare(ctx)) || (surged && tier >= STRONG && strong(ctx) === 0);
  if (running(ctx) && !barrier && screen.guardians < screen.guardianLimit) {
    return void (await click(ctx, locNear(ctx, (loc) => piles.ids.includes(loc.id)), piles.option, () => held(ctx, cell) === 0));
  }
  if (!tileFor(ctx)) return repair(ctx, tiles.broken);
  return void (await click(ctx, tileFor(ctx), tiles.option, () => held(ctx, cell) === 0));
}

/**
 * The open altar to go to: the one with the stronger cell until a strong barrier stands, then of the kind it has earned less of; null while
 * none can be reached in time.
 */
function guardianFor(ctx, tier = 1) {
  const { sdk, state } = ctx;
  const { read } = sdk.client;
  const screen = hud(ctx);
  const { level } = read.getSkill("runecrafting") ?? read.getSkill("runecraft");
  const me = read.getPlayer();
  const open = state.facts.guardians.filter((one) => one.level <= level && one.tier >= tier && one.index === screen[`${one.type}Altar`] && state.shut !== `${one.id} ${screen.elementalAltar}${screen.catalyticAltar}`
    && screen.timer > apart(me, one) / 2 + ALTAR_SPARE);
  const secure = strongest(ctx) >= STRONG;
  return open.sort((a, b) => (secure ? 0 : b.tier - a.tier) || varOf(ctx, a.type) - varOf(ctx, b.type) || b.tier - a.tier)[0] ?? null;
}

/** Through an open Guardian to its altar; a tick's wait while there is none to go to. */
async function throughRift(ctx, guardian) {
  const { sdk, state } = ctx;
  if (!guardian) return void (await sdk.client.actions.waitForTicks(1));
  const { elementalAltar, catalyticAltar } = hud(ctx);
  const through = await click(ctx, locNear(ctx, (loc) => loc.id === guardian.id), state.facts.enter, () => !inTemple(ctx));
  // It said something instead: not this one while these are open.
  if (!through && sdk.client.read.getDialog()) state.shut = `${guardian.id} ${elementalAltar}${catalyticAltar}`;
}

/** At an altar: every essence into runes, the pouch's too, and back through the portal. */
async function atAltar(ctx) {
  const { state } = ctx;
  const { essence, uncharged } = state.facts.items;
  const { craft, use, guardians } = state.facts;
  if (held(ctx, essence) > 0) {
    const altar = locNear(ctx, (loc) => guardians.some((one) => one.altar === loc.id));
    return void (await click(ctx, altar, craft, () => held(ctx, essence) === 0));
  }
  if (state.pouched > 0) return emptyPouch(ctx);
  // An altar charges a cell without any essence too.
  if (!cellOf(ctx) && held(ctx, uncharged) > 0) {
    const altar = locNear(ctx, (loc) => guardians.some((one) => one.altar === loc.id));
    return void (await click(ctx, altar, craft, () => Boolean(cellOf(ctx))));
  }
  await click(ctx, exitNear(ctx), use, () => inTemple(ctx));
}

const inMine = (ctx) => inTemple(ctx) && ctx.sdk.client.read.getPlayer().x <= ctx.state.facts.hugeRocks.toX;

/** Out of the mine of the great remains by its portal. */
async function leaveMine(ctx) {
  const { hugeRocks, enter } = ctx.state.facts;
  const portal = locNear(ctx, (loc) => loc.name === hugeRocks.portal);
  await click(ctx, portal, portal?.options.find(Boolean) ?? enter, () => !inMine(ctx));
}

const exitNear = (ctx) => locNear(ctx, (loc) => ctx.state.facts.guardians.some((one) => one.exit === loc.id));

/** In the mine of the great remains: essence straight into pack and pouch, then out by its portal. */
async function atHugeRocks(ctx) {
  const { state } = ctx;
  const { hugeRocks, largeRocks } = state.facts;
  const { essence } = state.facts.items;
  if (room(ctx) > 0 && wanted(ctx) > 0) return toil(ctx, locNear(ctx, (loc) => loc.id === hugeRocks.id), largeRocks.option, () => room(ctx) === 0 || wanted(ctx) === 0, () => held(ctx, essence));
  if (wanted(ctx) > 0 && await fillPouch(ctx)) return undefined;
  return leaveMine(ctx);
}

/** Before the creatures come: fragments, from the large remains past the rubble where its Agility allows. */
async function gather(ctx, enough) {
  const { sdk, state } = ctx;
  const { read } = sdk.client;
  const { largeRocks, rocks, items } = state.facts;
  const past = () => read.getPlayer().x >= largeRocks.fromX;
  const far = read.getSkill("agility").baseLevel >= largeRocks.agility;
  if (far && !past()) return void (await click(ctx, named(ctx, { object: largeRocks.rubble, option: largeRocks.climb }), largeRocks.climb, past));
  const rock = locNear(ctx, (loc) => (past() ? loc.id === largeRocks.id : rocks.includes(loc.id)) && loc.options.includes(largeRocks.option));
  await toil(ctx, rock, largeRocks.option, enough, () => held(ctx, items.fragments));
}

/** The portal to the great remains, while it stays open long enough to go; else undefined. */
function portalOpen(ctx) {
  const { portal, portalCloses } = hud(ctx);
  return portalCloses > PORTAL_SPARE ? ctx.state.facts.portals.find(({ direction }) => direction === portal) : undefined;
}

/** One thing a player in a game does next. */
async function playGame(ctx) {
  const { sdk, state } = ctx;
  const { read, write, actions } = sdk.client;
  const { facts } = state;
  const { fragments, essence, stones, uncharged } = facts.items;
  if (read.getDialog()) return void (write.continueDialog(), await actions.waitForTicks(1));
  if (!inTemple(ctx)) return atAltar(ctx);
  const me = read.getPlayer();
  if (inMine(ctx)) return atHugeRocks(ctx);
  const screen = hud(ctx);
  const preparing = screen.elementalAltar === 0;
  const pieces = () => held(ctx, fragments);

  if (preparing && screen.timer > LEAVE_ROCKS_AT && pieces() < PLENTY) {
    return gather(ctx, () => pieces() >= PLENTY || hud(ctx).timer <= LEAVE_ROCKS_AT);
  }
  if (me.x >= facts.largeRocks.fromX) {
    if (pieces() < A_LOAD && !preparing && !bare(ctx)) return gather(ctx, () => pieces() >= A_LOAD);
    const { rubble, climb, fromX } = facts.largeRocks;
    return void (await click(ctx, named(ctx, { object: rubble, option: climb }), climb, () => read.getPlayer().x < fromX));
  }
  const carried = () => stones.reduce((sum, name) => sum + held(ctx, name), 0);
  if (carried() > 0) {
    const host = read.findNearbyNpc(facts.host.npc, { option: facts.host.option });
    if (host) write.interactNpc(host.index, facts.host.option);
    await until(ctx, () => carried() === 0, CLICK_TICKS);
    return undefined;
  }
  if (cellOf(ctx)) return useCell(ctx);
  if (!preparing && bare(ctx) && room(ctx) > 0 && (pieces() >= facts.tiles.broken.fragments || hasTile(ctx))) {
    return void (await click(ctx, named(ctx, facts.tables.weak), facts.tables.weak.option, () => Boolean(cellOf(ctx))));
  }
  if (pack(ctx, { notes: false }).filter(({ name }) => name.endsWith(" rune")).length >= RUNE_KINDS) {
    const runes = () => pack(ctx, { notes: false }).some(({ name }) => name.endsWith(" rune"));
    return void (await click(ctx, named(ctx, facts.pool), facts.pool.option, () => !runes()));
  }
  const loaded = held(ctx, essence) + state.pouched;
  if (loaded > 0 && (pieces() === 0 || wanted(ctx) === 0 || (room(ctx) === 0 && (state.pouchFull || !pouchOf(ctx))))) {
    return throughRift(ctx, guardianFor(ctx));
  }
  const portal = portalOpen(ctx);
  if (portal && loaded <= PART_LOAD) {
    const loc = locNear(ctx, (one) => one.name === facts.hugeRocks.portal && one.x === portal.x && one.y === portal.y);
    return void (await click(ctx, loc, facts.enter, () => read.getPlayer().x <= facts.hugeRocks.toX));
  }
  // The rift has surged and there is nothing to craft: a strong cell for one more barrier, before anything else.
  const cellFrom = pieces() === 0 && loaded === 0 && held(ctx, uncharged) > 0 && screen.power >= screen.most * SURGE && strong(ctx) < STRONG_BARRIERS && guardianFor(ctx, STRONG);
  if (cellFrom) return throughRift(ctx, cellFrom);
  if (pieces() > 0) {
    if (room(ctx) === 0) return void (await fillPouch(ctx));
    return toil(ctx, named(ctx, facts.bench), facts.bench.option, () => room(ctx) === 0 || pieces() === 0 || wanted(ctx) === 0 || (portalOpen(ctx) && held(ctx, essence) + state.pouched <= PART_LOAD), pieces);
  }
  return toil(ctx, locNear(ctx, (loc) => facts.rocks.includes(loc.id)), facts.largeRocks.option, () => pieces() >= Math.min(A_LOAD, wanted(ctx)) || portalOpen(ctx) || (bare(ctx) && hasTile(ctx)), pieces);
}

/** Between games, north of the barrier: cells in the pack and barriers on the tiles. */
async function waitInside(ctx) {
  const { sdk, state } = ctx;
  const { tables, items, tiles } = state.facts;
  const { read, write, actions } = sdk.client;
  if (read.getDialog()) return void (write.continueDialog(), await actions.waitForTicks(1));
  if (held(ctx, items.uncharged) < 10) {
    const before = held(ctx, items.uncharged);
    return void (await click(ctx, named(ctx, tables.uncharged), tables.uncharged.option, () => held(ctx, items.uncharged) > before));
  }
  const up = read.getNearbyLocs({ radius: SCENE }).filter(({ id }) => tiles.tiers.indexOf(id) > 0).length;
  // Before a game an uncharged cell is a weak barrier.
  if (up < BARRIERS && hasTile(ctx) && hud(ctx).timer > TO_THE_ROCKS_AT) {
    const before = held(ctx, items.uncharged);
    return void (await click(ctx, tileFor(ctx), tiles.option, () => held(ctx, items.uncharged) < before));
  }
  const { largeRocks } = state.facts;
  const far = read.getSkill("agility").baseLevel >= largeRocks.agility && read.getPlayer().x < largeRocks.fromX;
  if (far && hud(ctx).timer <= TO_THE_ROCKS_AT) {
    return void (await click(ctx, named(ctx, { object: largeRocks.rubble, option: largeRocks.climb }), largeRocks.climb, () => read.getPlayer().x >= largeRocks.fromX));
  }
  return void (await actions.waitForTicks(1));
}

/** Notes a game that ended since the last look: won when the chat says that the rift was closed. */
function noteEnd(ctx) {
  const { sdk, state, log } = ctx;
  if (running(ctx)) {
    state.energy = [varOf(ctx, "elemental"), varOf(ctx, "catalytic")];
    if (!state.playing) Object.assign(state, { playing: true, since: sdk.client.read.tick(), pouched: 0, pouchFull: false, shut: null });
    return;
  }
  if (!state.playing) return;
  state.playing = false;
  const lines = sdk.client.read.getChat({ limit: 40 }).filter((line) => line.tick >= state.since);
  const won = lines.some(({ text }) => text.includes(state.facts.won));
  const over = won || lines.some(({ text }) => text.includes(state.facts.lost));
  if (!over) return;
  state.games += 1;
  state.wins += Number(won);
  state.owed = won;
  log(`Game ${state.games}: ${won ? "the rift is closed" : "the Great Guardian fell"}, ${state.energy[0]} elemental and ${state.energy[1]} catalytic energy; ${state.wins} won`);
}

const guardiansOfTheRift = {
  id: "guardians_of_the_rift",
  name: "Guardians of the Rift",
  description: "Defends the Temple of the Eye: fragments, essence, runes at the open altars and stones for the Great Guardian, then the rewards.",
  members: true,
  params: {
    games: { type: "number", label: "Games (0 = until stopped)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, {
      facts: sdk.data.server.bossFight(ACTIVITY), games: 0, wins: 0, owed: true, playing: false, since: 0, energy: [0, 0], pouched: 0, pouchFull: false, shut: null,
      packed: Supplies.packed(sdk),
    });
  },
  tasks: [
    {
      name: "play",
      when: (ctx) => { noteEnd(ctx); return running(ctx) && (within(ctx) || !inTemple(ctx)) && ctx.state.playing; },
      run: playGame,
    },
    {
      // The rift closed while it was at an altar or in the mine.
      name: "back to the others",
      when: (ctx) => inMine(ctx) || (!inTemple(ctx) && exitNear(ctx) !== null && exitNear(ctx) !== undefined),
      run: (ctx) => (inMine(ctx) ? leaveMine(ctx) : click(ctx, exitNear(ctx), ctx.state.facts.use, () => !exitNear(ctx))),
    },
    {
      name: "search the Rewards Guardian",
      when: (ctx) => ctx.state.owed && inTemple(ctx),
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const { barrier, prizes } = state.facts;
        if (within(ctx)) return void (await click(ctx, named(ctx, barrier), barrier.option, () => !within(ctx)));
        const before = JSON.stringify(Supplies.packed(sdk));
        const { read, write, actions } = sdk.client;
        const loc = named(ctx, prizes);
        if (!loc) return void (await actions.waitForTicks(1));
        write.interactLoc(loc.x, loc.y, loc.id, prizes.option);
        // One reward after another until it has no more to give.
        let [last, since] = [before, read.tick()];
        while (read.tick() - since < IDLE_TICKS * 2) {
          await actions.waitForTicks(1);
          const now = JSON.stringify(Supplies.packed(sdk));
          if (now !== last) [last, since] = [now, read.tick()];
          if (read.getDialog()) break;
        }
        state.owed = false;
        const had = new Map(JSON.parse(before).map(({ name, amount }) => [name, amount]));
        const got = Supplies.packed(sdk).map(({ name, amount }) => ({ name, amount: amount - (had.get(name) ?? 0) })).filter(({ amount }) => amount > 0);
        if (got.length) log(`Rewards: ${got.map(({ name, amount }) => `${amount} ${name}`).join(", ")}`);
      },
    },
    {
      name: "done",
      when: ({ params, state }) => params.games > 0 && state.games >= params.games && !state.owed,
      run: () => "stop",
    },
    {
      name: "go to the temple",
      when: (ctx) => !inTemple(ctx),
      async run({ sdk, state }) {
        const [x, y, z] = state.facts.lobby;
        const walked = await sdk.client.actions.walkTo(x, y, 2, { z, teleports: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the temple: ${walked.message}`);
      },
    },
    {
      name: "wait inside",
      when: within,
      run: waitInside,
    },
    {
      name: "bank the rewards",
      when: (ctx) => room(ctx) < ROOM_WANTED,
      async run({ sdk, state }) {
        const { x, y, z } = state.facts.bank;
        const walked = await sdk.client.actions.walkTo(x, y, 1, { z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        await Supplies.restock(sdk, state.packed);
      },
    },
    {
      name: "through the barrier",
      async run(ctx) {
        const { barrier } = ctx.state.facts;
        await click(ctx, named(ctx, barrier), barrier.option, () => within(ctx));
      },
    },
  ],
};

module.exports = { guardiansOfTheRift };
