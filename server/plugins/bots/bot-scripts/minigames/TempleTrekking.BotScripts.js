"use strict";

// Temple Trekking and the Burgh de Rott Ramble, played as a player plays them: it takes somebody waiting at one end along to the other,
// fights off what comes up on the way (ghasts once a druid pouch shows them), mends the bridge, swings over the river, and trades the token
// it is given for a reward. The people, the ways and what mends what are `sdk.data`'s (bossFight("Temple Trekking")).

const Supplies = require("../boss-fighter/Supplies.BotScripts");
const { SCENE, apart, ask, nearest } = require("./Rounds.BotScripts");

const ACTIVITY = "Temple Trekking";
const TRAVEL_TICKS = 3000;
const BEGIN_TICKS = 40;
const CLAIM_TICKS = 10;
const CLICK_AGAIN = 6;
const EAT_AT = 0.6;
/** Below this it hands its companion food; they only eat their own at half. */
const FEED_AT = 0.7;
/** With nothing to fight for so long it takes the way on: what lives in an event has come into view by then. */
const QUIET_TICKS = 3;
/** So long in one event and it gives it up. */
const EVENT_TICKS = 600;
/** Back outside for so long with no token: the one it took along did not make it. */
const TOKEN_TICKS = 12;
const FAILURES = 3;
const OTHER_WAY = { temple: "ramble", ramble: "temple" };
const PROTECTION = "Protect from Melee";

const carried = ({ sdk }, name) => sdk.client.read.getInventory({ notes: false }).filter((item) => item.name === name);
const showing = ({ sdk }, name) => sdk.client.read.isInterfaceOpen(sdk.data.cache.interface(name));
const within = (tile, box) => tile.x >= box.minX && tile.x <= box.maxX && tile.y >= box.minY && tile.y <= box.maxY;
/** Beyond the bridge, or over the river: `far` is the first tile there. */
const past = (tile, { x = -Infinity, y = -Infinity }) => tile.x >= x && tile.y >= y;

/** Where it stands on the map its surroundings are a copy of; null when they are no copy. */
const template = ({ sdk }) => {
  const { x, y, z } = sdk.client.read.getPlayer();
  const tile = sdk.client.read.getTemplateTile(x, y, z);
  return tile && (tile.x !== x || tile.y !== y) ? tile : null;
};
const trekking = (ctx) => showing(ctx, ctx.state.facts.map.screen) || template(ctx) !== null;

/** A click that is new, or has come to nothing for a while. */
function due({ sdk, state }, key) {
  const tick = sdk.client.read.tick();
  if (state.click === key && tick - state.clickedAt < CLICK_AGAIN) return false;
  Object.assign(state, { click: key, clickedAt: tick });
  return true;
}

/** Clicks the nearest object of that name with that option; false when there is none. */
function clickLoc(ctx, { name, option }) {
  const { read, write } = ctx.sdk.client;
  const loc = nearest(read.getPlayer(), read.getNearbyLocs({ radius: SCENE }).filter((one) => one.name === name && one.options.includes(option)));
  if (!loc) return false;
  if (due(ctx, `${option} ${loc.x} ${loc.y} ${loc.id}`)) write.interactLoc(loc.x, loc.y, loc.id, option);
  return true;
}

function guard({ sdk }, wanted) {
  const { read, write } = sdk.client;
  if (read.isPrayerActive(PROTECTION) !== wanted && (!wanted || read.getPlayer().prayerPoints > 0)) write.togglePrayer(PROTECTION);
}

/** A plank or log at a time on what is broken of the bridge, got from the lumberjacks or the dead trees when it has none; then over it. */
function bridge(ctx) {
  const { read, write } = ctx.sdk.client;
  const { bridge: facts } = ctx.state.facts;
  if (clickLoc(ctx, facts.over)) return;
  const broken = read.getNearbyLocs({ radius: SCENE }).find(({ name }) => facts.names.includes(name));
  if (!broken) return;
  const [piece] = facts.with.flatMap((name) => carried(ctx, name));
  if (piece) {
    if (due(ctx, `mend ${broken.id}`)) write.useItemOnLoc(piece.slot, broken.x, broken.y, broken.id);
    return;
  }
  const lying = read.getGroundItems({ radius: SCENE }).find(({ name }) => facts.with.includes(name) || (name === facts.axe && !carried(ctx, name).length));
  if (!lying) clickLoc(ctx, facts.tree);
  else if (due(ctx, `take ${lying.x} ${lying.y}`)) write.pickup(lying.x, lying.y, lying.id);
}

/** Three short vines cut with a knife, twisted into a long one, thrown over the branch and swung from. */
function river(ctx) {
  const { read, write } = ctx.sdk.client;
  const { river: facts } = ctx.state.facts;
  if (clickLoc(ctx, facts.swing)) return;
  const [long] = carried(ctx, facts.long);
  if (long) {
    const branch = read.getInstanceTile(...facts.limb.at);
    if (branch && due(ctx, "throw")) write.useItemOnLoc(long.slot, branch.x, branch.y, facts.limb.id);
    return;
  }
  const short = carried(ctx, facts.short);
  if (short.length >= facts.vines) {
    if (due(ctx, "twist")) write.useItemOnItem(short[0].slot, short[1].slot);
    return;
  }
  // A new vine is a new click.
  if (!carried(ctx, facts.knife).length) clickLoc(ctx, facts.pack);
  else if (ctx.state.vines !== short.length) Object.assign(ctx.state, { vines: short.length, click: null });
  else clickLoc(ctx, facts.tree);
}

/** Leaves an event undone: past it where that is allowed, back out of the trek else. */
function giveUp(ctx) {
  const { ways } = ctx.state.facts;
  if (!clickLoc(ctx, { name: ways.name, option: ways.evade })) clickLoc(ctx, { name: ways.name, option: ways.escape });
}

/** What there is to fight, first what has to go first. */
function hostile({ sdk, state }) {
  const me = sdk.client.read.getPlayer();
  const all = sdk.client.read.getNearbyNpcs({ radius: SCENE }).filter((npc) => npc.hitpoints > 0);
  const foes = all.filter((npc) => npc.options.includes("Attack"));
  const first = foes.filter(({ name }) => state.facts.first.includes(name));
  const companion = all.find(({ options }) => options.includes(state.facts.escort)) ?? null;
  const onCompanion = companion ? foes.filter((npc) => !npc.interactingPlayer && npc.interactingIndex === companion.index) : [];
  // The one it takes along falls sooner than it does: who is on them comes first.
  const wanted = [first, onCompanion, foes].find((some) => some.length) ?? [];
  const hidden = nearest(companion ?? me, all.filter((npc) => npc.name === state.facts.ghast.name && !npc.options.includes("Attack")));
  return { hidden, companion, foe: wanted.find(({ index }) => index === state.foe) ?? nearest(me, wanted) };
}

/** One tick of an event. */
function event(ctx, at) {
  const { sdk, state } = ctx;
  const { read, write } = sdk.client;
  const { facts } = state;
  const me = read.getPlayer();
  const tick = read.tick();
  const { hidden, companion, foe } = hostile(ctx);
  guard(ctx, Boolean(foe));
  if (me.hitpoints < me.maxHitpoints * EAT_AT && Supplies.eat(sdk)) return;
  if (tick - state.eventAt > EVENT_TICKS) return giveUp(ctx);
  if (foe || hidden) state.quietAt = tick;
  if (companion && companion.hitpoints < companion.maxHitpoints * FEED_AT) {
    const food = read.getInventory({ notes: false }).find(({ id }) => facts.supplies.includes(id));
    if (food) {
      if (due(ctx, `feed ${food.slot} ${companion.hitpoints}`)) write.useItemOnNpc(food.slot, companion.index);
      return;
    }
  }
  if (hidden) {
    const pouch = read.getInventory({ notes: false }).find(({ id }) => id === facts.ghast.pouch);
    if (pouch) {
      if (due(ctx, `show ${hidden.index}`)) write.useItemOnNpc(pouch.slot, hidden.index);
      return;
    }
    if (!foe) return giveUp(ctx);
  }
  // With the bridge mended or the timber at hand the lumberjacks need not be fought: more only come.
  const atBridge = within(at, facts.bridge.room) && !past(at, facts.bridge.far);
  if (foe && !(atBridge && facts.bridge.with.some((name) => carried(ctx, name).length))) {
    state.foe = foe.index;
    if (Supplies.restorePrayer(sdk) || Supplies.boost(sdk, "melee")) return;
    if ((me.targetIndex !== foe.index || apart(me, foe) > foe.size + 1) && due(ctx, `attack ${foe.index}`)) write.interactNpc(foe.index, "Attack");
    return;
  }
  if (atBridge) return bridge(ctx);
  if (within(at, facts.river.room) && !past(at, facts.river.far)) return river(ctx);
  // The boat goes on by itself.
  if (!within(at, facts.boat) && tick - state.quietAt > QUIET_TICKS) clickLoc(ctx, { name: facts.ways.name, option: facts.ways.on });
}

/** The token for what it is worth, in the reward asked for. */
async function claim(ctx, [token]) {
  const { sdk, state, params, log } = ctx;
  const { read, write, actions } = sdk.client;
  const { token: facts } = state.facts;
  write.useItem(token.slot, facts.option);
  await actions.waitForCondition(() => showing(ctx, facts.screen), CLAIM_TICKS).catch(() => null);
  write.clickComponentWithOption(sdk.data.cache.component(facts.icons), 1, facts.rewards.indexOf(params.reward));
  await actions.waitForTicks(1);
  write.clickComponent(sdk.data.cache.component(facts.claim));
  await actions.waitForCondition(() => read.getDialog() !== null, CLAIM_TICKS).catch(() => null);
  const gained = read.getDialog()?.text;
  if (!gained) throw new Error("The reward token gave nothing");
  log(gained);
  await actions.dismissBlockingUI();
}

/** Food for the one it takes along, kept by itself: it eats that on the way. */
async function supply({ sdk, state }, npc) {
  const { read, write, actions } = sdk.client;
  const theirs = read.getInventory({ notes: false }).find(({ id }) => state.facts.supplies.includes(id));
  if (!theirs || !read.getInventory({ notes: false }).some(({ id }) => sdk.data.server.isFood(id) && !state.facts.supplies.includes(id))) return;
  write.useItemOnNpc(theirs.slot, npc.index);
  await actions.waitForCondition(() => read.getDialog() !== null, CLAIM_TICKS).catch(() => null);
  await actions.dismissBlockingUI();
  await actions.waitForTicks(1);
}

const templeTrekking = {
  id: "temple_trekking",
  name: "Temple Trekking",
  description:
    "Escorts somebody between Burgh de Rott and Paterdomus: fights what comes up, mends the bridge, crosses the river and trades the reward " +
    "token. With `again` it stocks up at the bank and takes somebody back the other way.",
  activity: "temple-trekking",
  params: {
    direction: { type: "choice", label: "Going to", choices: Object.keys(OTHER_WAY), default: "temple" },
    route: { type: "choice", label: "Route", choices: ["slow", "moderate", "fast"], default: "slow" },
    companion: { type: "choice", label: "Companion", choices: ["easy", "medium", "hard"], default: "easy" },
    reward: { type: "choice", label: "Reward", choices: ["Pure essence", "Bow string", "Silver bar", "Herbs", "Coal and Iron ore", "Watermelon seed", "Raw lobster", "XP tome", "Random"], default: "XP tome" },
    again: { type: "boolean", label: "Take somebody back again", default: false },
  },
  onStart({ sdk, state, params }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), pack: Supplies.packed(sdk), going: params.direction, onTheWay: false, outAt: null, failures: 0, inEvent: false, eventAt: 0, quietAt: 0, foe: null, vines: 0, click: null, clickedAt: 0, needsBank: false });
  },
  tasks: [
    {
      name: "trek",
      when: trekking,
      async run(ctx) {
        const { sdk, state, params } = ctx;
        const { read, write, actions } = sdk.client;
        const { map, hub } = state.facts;
        Object.assign(state, { onTheWay: true, outAt: null });
        if (read.getDialog()) write.continueDialog();
        const at = template(ctx);
        if (!at || within(at, hub)) {
          state.inEvent = false;
          if (showing(ctx, map.screen) && due(ctx, "route")) write.clickComponent(sdk.data.cache.component(map.routes[params.route]));
        } else {
          if (!state.inEvent) Object.assign(state, { inEvent: true, eventAt: read.tick(), quietAt: read.tick(), foe: null, vines: 0, click: null });
          event(ctx, at);
        }
        await actions.waitForTicks(1);
      },
    },
    {
      name: "claim the reward",
      when: (ctx) => ctx.sdk.client.read.getDialog() === null && carried(ctx, ctx.state.facts.token.name).length > 0,
      async run(ctx) {
        const { state, params } = ctx;
        guard(ctx, false);
        await claim(ctx, carried(ctx, state.facts.token.name));
        if (state.onTheWay) state.going = OTHER_WAY[state.going];
        Object.assign(state, { onTheWay: false, failures: 0, needsBank: true });
        return params.again ? undefined : "stop";
      },
    },
    {
      name: "arrive",
      when: ({ state }) => state.onTheWay,
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const { read, write, actions } = sdk.client;
        state.outAt ??= read.tick();
        if (read.getDialog()) {
          write.continueDialog();
          state.outAt = read.tick();
        } else if (read.tick() - state.outAt > TOKEN_TICKS) {
          log("They did not make it");
          if (++state.failures >= FAILURES) throw new Error(`Lost ${FAILURES} companions in a row`);
          Object.assign(state, { onTheWay: false, needsBank: true });
        }
        await actions.waitForTicks(1);
      },
    },
    {
      name: "stock up",
      when: ({ state }) => state.needsBank && state.pack.length > 0,
      async run(ctx) {
        const { sdk, state } = ctx;
        const { bank: [x, y, z] } = state.facts.directions[state.going];
        const walked = await sdk.client.actions.walkTo(x, y, 3, { z, teleports: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        const short = await Supplies.restock(sdk, state.pack);
        if (short.length) throw new Error(`The bank has no more ${short.join(", ")}`);
        state.needsBank = false;
      },
    },
    {
      name: "set out",
      async run(ctx) {
        const { sdk, state, params } = ctx;
        const { read, write, actions } = sdk.client;
        const { directions, escort } = state.facts;
        const { start: [x, y, z], followers } = directions[state.going];
        const walked = await actions.walkTo(x, y, 2, { z, teleports: true, charters: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the start: ${walked.message}`);
        const waiting = () => nearest(read.getPlayer(), read.getNearbyNpcs({ radius: SCENE }).filter(({ name }) => followers[params.companion].includes(name)));
        await actions.waitForCondition(() => waiting() !== null, CLAIM_TICKS).catch(() => null);
        const companion = waiting();
        if (!companion) throw new Error("Nobody is waiting to be taken along");
        await supply(ctx, companion);
        await ask(sdk, { npc: companion.name, option: escort });
        for (let waited = 0; waited < BEGIN_TICKS && !trekking(ctx); waited++) {
          if (read.getDialog()) write.continueDialog();
          await actions.waitForTicks(1);
        }
      },
    },
  ],
};

module.exports = { templeTrekking };
