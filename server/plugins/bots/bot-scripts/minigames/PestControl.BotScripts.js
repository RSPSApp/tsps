"use strict";

// Pest Control, played as a player plays it: over the gangplank and onto the lander, then on the island a few guard the Void Knight and the
// rest take the portals together, each as its shield drops, some of them at the spinners that heal it. While no portal is open everyone keeps
// the pests off the knight. The outpost, the island and the game's screen are `sdk.data`'s (bossFight("Pest Control")).
// When bots log in for a game is a plan's business, never this script's: the pest-control plan and its trigger (pest-control-landers).

const Supplies = require("../boss-fighter/Supplies.BotScripts");
const { SCENE, apart, nearest } = require("./Rounds.BotScripts");

const ACTIVITY = "Pest Control";
const LANDERS = ["novice", "intermediate", "veteran"];
const TRAVEL_TICKS = 3000;
/** It walks this long on the island before it looks again. */
const STRIDE_TICKS = 2;
const GATE_REACH = 2;
const BOARD_TICKS = 6;
/** The Squire's words come this soon after a game. */
const SQUIRE_TICKS = 6;
const EAT_AT = 0.5;
/** One in so many guards the knight; the others go for the portals. */
const GUARDS = 3;
/** The attackers of these odds take the spinners first. */
const SPINNER_HUNTERS = 2;
/** A pest this near is anyone's business. */
const NEAR = 5;
/** The party spreads over this many of the pests nearest the knight. */
const SHARED = 4;
/** Still for so long short of where it is going, a pest this near is in its way. */
const STUCK_TICKS = 3;
const IN_THE_WAY = 2;
/** A spinner heals its portal from this near. */
const SPINNER_REACH = 5;
const AT_PORTAL = 12;
/** It clicks the same foe again after so long. */
const CLICK_AGAIN = 5;

function hash(text) {
  let value = 0;
  for (const ch of text) value = (value * 31 + ch.charCodeAt(0)) >>> 0;
  return value;
}

/** The coins it has, with those that fell at its feet for want of room. */
function purse({ sdk, state }) {
  const { read } = sdk.client;
  const me = read.getPlayer();
  const fallen = read.getGroundItems({ radius: 1 }).filter((item) => apart(item, me) === 0);
  return [...read.inventory(read.self()), ...fallen].reduce((sum, item) => sum + (item?.id === state.facts.pay ? item.amount : 0), 0);
}

const inside = ([minX, minY, maxX, maxY], { x, y }) => x >= minX && x <= maxX && y >= minY && y <= maxY;
const onIsland = ({ sdk, state }) => inside(state.facts.island, sdk.client.read.getPlayer());
const isGuard = ({ params, state }) => (params.role === "any" ? state.number % GUARDS === 0 : params.role === "defender");

/** The pests in view: what can be attacked and is not the knight's, a squire or a portal. */
const pests = ({ sdk, state }) => sdk.client.read.getNearbyNpcs({ radius: SCENE })
  .filter((npc) => npc.hitpoints > 0 && !state.facts.others.includes(npc.name) && (npc.options ?? []).includes("Attack"));

/** The open portal to take: of those whose shield was told to have dropped, the first with health left on the game's screen. */
function openPortal({ sdk, state }) {
  const { read } = sdk.client;
  const { portals, screen, dropped } = state.facts;
  for (const { tick, text } of read.getChat({ limit: 40 })) {
    const portal = tick >= state.since && text.includes(dropped) && portals.find(({ name }) => text.includes(name));
    if (portal && !state.open.includes(portal)) state.open.push(portal);
  }
  return state.open.find(({ health }) => Number(read.getWidgetText((screen << 16) | health)) > 0) ?? null;
}

/** One attack click, and again only when nothing else was clicked for a while; through the gates first. */
async function attack(ctx, npc) {
  const { sdk, state } = ctx;
  const { read, write, queries, actions } = sdk.client;
  if (state.foe !== npc.index || read.tick() - state.clickedAt >= CLICK_AGAIN) {
    // An attack click opens no gate.
    if (queries.findPath(npc.x, npc.y).waypoints?.some(({ door }) => door)) return goTo(ctx, npc, 1);
    write.interactNpc(npc.index, "Attack");
    Object.assign(state, { foe: npc.index, clickedAt: read.tick() });
  }
  await actions.waitForTicks(1);
}

/** A stride that way, a gate in the way opened first. Not walkTo: that would click away the Squire's word when the game ends under it. */
async function goTo(ctx, { x, y }, near) {
  const { sdk, state } = ctx;
  const { read, write, queries, actions } = sdk.client;
  state.foe = null;
  const me = read.getPlayer();
  if (apart(me, { x, y }) > near) {
    const way = queries.findPath(x, y).waypoints ?? [];
    const at = way.findIndex(({ door }) => door);
    const gate = at >= 0 && apart(me, way[at]) <= GATE_REACH ? way[at].doors?.[0] : null;
    const next = at > 0 && !gate ? way[at - 1] : way.at(-1);
    if (gate) write.interactLoc(gate.x, gate.y, gate.id, gate.option);
    else if (next) write.walk(next.x, next.y);
  }
  await actions.waitForTicks(STRIDE_TICKS);
}

/** Its own of these pests: the one it is on already, else one of the few nearest the spot, not the same one for everybody. */
function share({ state }, spot, some) {
  const near = some.sort((a, b) => apart(a, spot) - apart(b, spot) || a.index - b.index).slice(0, SHARED);
  return near.find((pest) => pest.index === state.foe) ?? near[state.number % near.length] ?? null;
}

/** The pest that stands in its way (nobody walks through a brawler), once it has stood on one tile for a while. */
function inTheWay(ctx, me) {
  const { sdk, state } = ctx;
  const tick = sdk.client.read.tick();
  if (!state.stood || apart(state.stood, me) > 0) state.stood = { x: me.x, y: me.y, since: tick };
  return tick - state.stood.since >= STUCK_TICKS ? nearest(me, pests(ctx).filter((pest) => pest.name === state.facts.blocker && apart(pest, me) <= IN_THE_WAY)) : null;
}

/** By the knight: the pest nearest him, else a place beside him. */
async function guard(ctx) {
  const { knight, reach, breakers } = ctx.state.facts;
  const me = ctx.sdk.client.read.getPlayer();
  const blocker = apart(me, knight) > reach && inTheWay(ctx, me);
  if (blocker) return attack(ctx, blocker);
  const about = pests(ctx).filter((pest) => apart(pest, knight) <= reach);
  const threats = about.filter(({ name }) => !breakers.includes(name));
  const threat = share(ctx, knight, threats.length ? threats : about);
  if (threat) return attack(ctx, threat);
  return goTo(ctx, knight, 2);
}

/** At the open portal: the spinners that heal it (some of the party), the portal, and what stands in the way there. */
async function assault(ctx, portal) {
  const { sdk, state } = ctx;
  const { facts } = state;
  const me = sdk.client.read.getPlayer();
  const blocker = inTheWay(ctx, me);
  if (blocker) return attack(ctx, blocker);
  if (apart(me, portal.stand) > AT_PORTAL) return goTo(ctx, portal.stand, 3);
  const spinner = nearest(me, pests(ctx).filter((pest) => pest.name === facts.healer && apart(pest, portal) <= SPINNER_REACH));
  if (spinner && state.number % SPINNER_HUNTERS === 0) return attack(ctx, spinner);
  const npc = sdk.client.read.getNearbyNpcs({ radius: SCENE }).find(({ id, x, y }) => facts.open.includes(id) && apart({ x, y }, portal) <= 2);
  if (npc) return attack(ctx, npc);
  const pest = nearest(me, pests(ctx).filter((one) => apart(one, me) <= NEAR));
  return pest ? attack(ctx, pest) : goTo(ctx, portal.stand, 3);
}

const pestControl = {
  id: "pest_control",
  name: "Pest Control",
  description:
    "Plays Pest Control: crosses its lander's gangplank, then on the island guards the Void Knight or takes the portals as their shields drop, " +
    "spinners first for some. The plan kits it for its lander's level.",
  activity: "pest-control",
  params: {
    lander: { type: "choice", label: "Lander", choices: LANDERS, default: LANDERS[0] },
    role: { type: "choice", label: "Role", choices: ["any", "attacker", "defender"], default: "any" },
    again: { type: "boolean", label: "Board again after a game", default: false },
    fighter: { type: "json", label: "Kit the plan drew", hidden: true, default: {} },
  },
  onStart({ sdk, params, state }) {
    const { read } = sdk.client;
    const facts = sdk.data.server.bossFight(ACTIVITY);
    Object.assign(state, {
      facts, lander: facts.landers[params.lander], number: hash(read.name(read.self())), playing: false, since: 0, open: [], foe: null, clickedAt: 0, games: 0, points: 0,
    });
  },
  tasks: [
    {
      name: "eat",
      when: ({ sdk }) => {
        const { level, baseLevel } = sdk.client.read.getSkill("hitpoints");
        return level > 0 && level <= baseLevel * EAT_AT && Supplies.eat(sdk);
      },
      run: ({ sdk }) => sdk.client.actions.waitForTicks(1),
    },
    {
      name: "play",
      when: onIsland,
      async run(ctx) {
        const { sdk, state } = ctx;
        if (!state.playing) Object.assign(state, { playing: true, since: sdk.client.read.tick(), open: [], foe: null, coins: purse(ctx) });
        const { read, write } = sdk.client;
        if (read.getDialog()) write.continueDialog();
        if (isGuard(ctx)) return guard(ctx);
        const portal = openPortal(ctx);
        return portal ? assault(ctx, portal) : guard(ctx);
      },
    },
    {
      name: "hear the Squire",
      when: ({ state }) => state.playing,
      async run(ctx) {
        const { sdk, state, params, log } = ctx;
        const { read, actions } = sdk.client;
        await actions.waitForCondition(() => read.getDialog()?.text, SQUIRE_TICKS).catch(() => null);
        const said = read.getDialog()?.text ?? "";
        // A click of its own can close the Squire's words as they come: the coins that come with the points tell too.
        const told = Number(new RegExp(`${state.facts.awarded} (\\d+)`).exec(said)?.[1] ?? 0);
        const points = told || (purse(ctx) > state.coins ? state.lander.points : 0);
        Object.assign(state, { playing: false, games: state.games + 1, points: state.points + points });
        log(`Game ${state.games}: ${points ? `won, ${points} commendation points` : said || "lost"}; ${state.points} in all`);
        return params.again ? undefined : "stop";
      },
    },
    {
      name: "wait on the lander",
      when: ({ sdk, state }) => inside(state.lander.deck, sdk.client.read.getPlayer()),
      run: ({ sdk }) => sdk.client.actions.waitForTicks(1),
    },
    {
      name: "board",
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { gangplank, jetty, deck } = state.lander;
        if (read.getDialog()) write.continueDialog();
        if (apart(read.getPlayer(), jetty) > 3) {
          const walked = await actions.walkTo(jetty.x, jetty.y, 2, { z: 0, teleports: true, charters: true, timeoutTicks: TRAVEL_TICKS });
          if (!walked.success) throw new Error(`Could not reach the lander: ${walked.message}`);
        }
        const plank = read.getNearbyLocs({ radius: SCENE }).find(({ id }) => id === gangplank);
        if (!plank) return void (await actions.waitForTicks(1));
        write.interactLoc(plank.x, plank.y, plank.id, plank.options.find(Boolean));
        await actions.waitForCondition(() => inside(deck, read.getPlayer()) || read.getDialog(), BOARD_TICKS).catch(() => null);
      },
    },
  ],
};

module.exports = { pestControl };
