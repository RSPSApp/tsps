"use strict";

// Mahogany Homes, played as a player plays it: packs planks at a bank, asks the nearest contractor for work, goes to the client it is sent
// to (by teleport where it has the runes), mends and builds what is marked in the home, and speaks to the client for its pay. Contractors,
// homes and planks are `sdk.data`'s (bossFight("Mahogany Homes")); a script reads and clicks only.

const Supplies = require("../boss-fighter/Supplies.BotScripts");
const { talk, ask, apart, inBox, nearest, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Mahogany Homes";
const TRAVEL_TICKS = 4000;
const TALK_TICKS = 60;
/** Ticks for a click on a piece across the house to come to something. */
const WORK_TICKS = 20;
const FRUITLESS = 6;
const PACK_SLOTS = 28;
/** Runes for its teleports, all it has of these; a staff saves the others. */
const RUNES = ["Law rune", "Air rune", "Water rune", "Fire rune"];
const ALL = 1_000_000;
/** People keep within so many tiles of their place. */
const NEAR_HOME = 12;
const ENOUGH_BARS = 2;
const ANY_WORK = "I'd like a construction contract.";
const SENT_TO = /Go see (?:<[^>]*>)?(\w+)/i;
const NO_HOUSE = /need a house of your own/i;
const NO_WAY = /can't reach that/i;
const PAID = /You have completed .* contracts? with a total of/i;

const me = (sdk) => sdk.client.read.getPlayer();
const held = (sdk, name) => sdk.client.read.getInventory({ notes: false }).filter((item) => item.name === name).reduce((sum, { count }) => sum + count, 0);
const plain = (text) => String(text ?? "").replace(/<[^>]*>/g, "");

async function goTo(sdk, { x, y, z }, tolerance, what) {
  const walked = await sdk.client.actions.walkTo(x, y, tolerance, { z, teleports: true, timeoutTicks: TRAVEL_TICKS });
  if (!walked.success) throw new Error(`Could not reach ${what}: ${walked.message}`);
}

/** Walks up to someone: near where they are always found first, then to where they stand now, on their side of the wall. */
async function meet(sdk, name, at) {
  const seen = () => sdk.client.read.getNearbyNpcs({ radius: SCENE }).find((npc) => npc.name === name && apart(npc, at) < NEAR_HOME);
  if (!seen() || apart(me(sdk), at) > NEAR_HOME || me(sdk).z !== at.z) await goTo(sdk, at, 3, name);
  await sdk.client.actions.waitForCondition(() => Boolean(seen()), FRUITLESS).catch(() => null);
  const npc = seen();
  if (!npc) return null;
  // Behind a counter there is no walking up to them: a click does.
  const walked = await sdk.client.actions.walkTo(npc.x, npc.y, 0, { z: at.z, timeoutTicks: WORK_TICKS * 2 });
  if (!walked.success) await shutBeside(sdk, npc);
  return npc;
}

/** Shuts a door that stands open beside someone: swung into the room it can wall them in (the estate agent of Falador, in the corner by its door). */
async function shutBeside(sdk, npc) {
  const door = sdk.client.read.getNearbyLocs({ radius: SCENE }).find((loc) => loc.options.includes("Close") && apart(loc, npc) <= 1);
  if (!door) return;
  sdk.client.write.interactLoc(door.x, door.y, door.id, "Close");
  await sdk.client.actions.waitForTicks(2);
}

/** The lines the game sent since `serial`, and what is said to it now. */
const heard = (sdk, serial) => [
  ...sdk.client.read.getChat({ limit: 20 }).filter((line) => line.serial > serial).map(({ text }) => plain(text)), plain(sdk.client.read.getDialog()?.text),
];
const lastSerial = (sdk) => sdk.client.read.getChat({ limit: 1 })[0]?.serial ?? -1;

/** The best tier for its level that the pack and the bank together have the planks for. */
function bestTier(sdk, { tiers, homes }, wanted, owned) {
  const { level } = sdk.client.read.getSkill("construction");
  const most = Math.max(...homes.map(({ planks }) => planks));
  return tiers.filter((tier) => tier.level <= level && (wanted === "best" || tier.name.toLowerCase() === wanted) && owned(tier.plank) >= most).at(-1) ?? null;
}

/** Whether it carries what a home may take: its own once it knows which, any before. */
function supplied(sdk, { facts, tier, client }) {
  if (!tier) return false;
  const homes = client ? facts.homes.filter((home) => home.client === client) : facts.homes;
  return facts.tools.every((tool) => held(sdk, tool) > 0)
    && held(sdk, tier.plank) >= Math.max(...homes.map(({ planks }) => planks)) && held(sdk, facts.bar) >= Math.max(...homes.map(({ bars }) => bars));
}

/** The pieces of a home that still want work, by the state each shows inside it: this floor's first, the nearest first. */
function workIn(sdk, home, { work }) {
  const at = me(sdk);
  const wanting = home.spots.map(({ loc, varbit }) => ({ loc, option: work[sdk.client.read.getVarbit(varbit)] })).filter(({ option }) => option);
  if (wanting.length === 0) return [];
  const sites = sdk.data.cache.objectSites({ id: wanting.map(({ loc }) => loc), near: { x: home.at.x, y: home.at.y }, radius: SCENE, limit: 200 });
  return sites.map((site) => ({ ...site, option: wanting.find(({ loc }) => loc === site.id).option }))
    .sort((a, b) => Math.abs(a.z - at.z) - Math.abs(b.z - at.z) || apart(at, a) - apart(at, b));
}

/** The tiles round a piece to try it from, the ones beside it first. */
function sidesOf(sdk, piece, { at, box }) {
  const reach = 2;
  const map = sdk.client.queries.walkMap({ minX: piece.x - reach, maxX: piece.x + reach, minY: piece.y - reach, maxY: piece.y + reach });
  const straight = ({ x, y }) => Math.abs(x - piece.x) + Math.abs(y - piece.y);
  return Object.keys(map).map((key) => { const [x, y] = key.split(",").map(Number); return { x, y, z: 0 }; }).filter((tile) => inBox(tile, { ...box, z: 0 })).sort((a, b) => straight(a) - straight(b) || apart(a, at) - apart(b, at));
}

/** Takes the home's stairs to the floor of `to`, those nearest to it first. */
async function toFloor(sdk, { client, box }, to) {
  const { read, write, actions } = sdk.client;
  const option = () => (to.z > me(sdk).z ? "Climb-up" : "Climb-down");
  if (to.z === me(sdk).z) return;
  const stairs = read.getNearbyLocs({ radius: SCENE }).filter((loc) => loc.options.includes(option()) && inBox({ ...loc, z: 0 }, { ...box, z: 0 })).sort((a, b) => apart(to, a) - apart(to, b));
  for (const stair of stairs) {
    // Beside it first, through the doors on the way.
    await actions.walkTo(stair.x, stair.y, 2, { timeoutTicks: WORK_TICKS * 2 });
    write.interactLoc(stair.x, stair.y, stair.id, option());
    for (let waited = 0; waited < WORK_TICKS && me(sdk).z !== to.z; waited++) await actions.waitForTicks(1);
    if (me(sdk).z === to.z) return;
  }
  throw new Error(`No way to floor ${to.z} of ${client}'s home`);
}

const mahoganyHomes = {
  id: "mahogany_homes",
  name: "Mahogany Homes",
  description: "Works for Mahogany Homes: takes contracts, furnishes the clients' homes in four cities and earns Carpenter points.",
  members: true,
  params: {
    tier: { type: "string", label: "Contracts", options: ["best", "beginner", "novice", "adept", "expert"], default: "best" },
    contracts: { type: "number", label: "Contracts to finish (0 = until stopped)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    Object.assign(state, { facts, tier: null, client: null, first: false, homeless: false, failed: 0, done: 0 });
  },
  tasks: [
    {
      name: "enough",
      when: ({ state, params }) => params.contracts > 0 && state.done >= params.contracts,
      run: () => "stop",
    },
    {
      name: "buy a house",
      when: ({ state }) => state.homeless,
      async run({ sdk, state, log }) {
        const { agents } = state.facts;
        if (held(sdk, "Coins") < agents.price) {
          const bank = nearest(me(sdk), state.facts.contractors.map((one) => one.bank));
          await goTo(sdk, bank, 3, "the bank");
          const short = await Supplies.restock(sdk, [{ name: "Coins", amount: agents.price }]);
          state.tier = null;
          if (short.length > 0) {
            log(`The contractors only work with people who own a house, and it has no ${agents.price} coins for one`);
            return "stop";
          }
        }
        await meet(sdk, agents.name, nearest(me(sdk), agents.at));
        const before = held(sdk, "Coins");
        await ask(sdk, { npc: agents.name, option: "Talk-to" });
        if (await talk(sdk, ["How can I get a house?", "Yes please!"], () => held(sdk, "Coins") < before, TALK_TICKS)) {
          state.homeless = false;
          log("Bought a house, as the contractors ask");
        } else if (++state.failed > FRUITLESS) throw new Error("The estate agent sells it no house");
        return undefined;
      },
    },
    {
      name: "pack planks",
      when: ({ sdk, state }) => !supplied(sdk, state) && !(state.client && atHome(sdk, state)),
      async run({ sdk, state, params, log }) {
        const { read, actions } = sdk.client;
        const { facts } = state;
        // With a bag that will do, it goes to no bank.
        state.tier ??= bestTier(sdk, facts, params.tier, (name) => held(sdk, name));
        if (supplied(sdk, state)) return undefined;
        await goTo(sdk, nearest(me(sdk), facts.contractors.map((one) => one.bank)), 3, "the bank");
        const opened = await actions.openBank();
        if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
        const owned = (name) => held(sdk, name) + (read.getBankItems().find((item) => item.name === name)?.count ?? 0);
        // A contract taken keeps its wood.
        const tier = state.client && state.tier ? state.tier : bestTier(sdk, facts, params.tier, owned);
        const missing = [...facts.tools, facts.bar].filter((name) => owned(name) === 0);
        if (!tier || missing.length > 0 || owned(tier.plank) === 0) {
          log(missing.length > 0 ? `It has no ${missing.join(", nor ").toLowerCase()}` : "It has no planks for the contracts of its level");
          return "stop";
        }
        const runes = RUNES.filter((name) => owned(name) > 0);
        const list = [...facts.tools.map((name) => ({ name, amount: 1 })), ...runes.map((name) => ({ name, amount: ALL })), { name: facts.bar, amount: ENOUGH_BARS }];
        const coins = held(sdk, "Coins");
        if (coins > 0) list.push({ name: "Coins", amount: coins });
        const taken = facts.tools.length + runes.length + ENOUGH_BARS + (coins > 0 ? 1 : 0);
        await Supplies.restock(sdk, [...list, { name: tier.plank, amount: PACK_SLOTS - taken }]);
        state.tier = tier;
        if (!supplied(sdk, state)) {
          log(`It has too few ${tier.plank.toLowerCase()}s or steel bars left`);
          return "stop";
        }
        return undefined;
      },
    },
    {
      name: "get a contract",
      when: ({ state }) => state.client === null,
      async run({ sdk, state }) {
        const { facts, tier } = state;
        const who = state.first ? facts.contractors.find((one) => one.first) : nearest(me(sdk), facts.contractors.map((one) => ({ ...one, ...one.at })));
        await meet(sdk, who.name, who.at);
        const serial = lastSerial(sdk);
        const offers = () => sdk.client.read.getNearbyNpcs({ radius: SCENE }).find(({ name }) => name === who.name)?.options.includes("Contract");
        await sdk.client.actions.waitForCondition(() => offers() !== undefined, FRUITLESS).catch(() => null);
        // Only Amy takes one on; the others offer their contracts after that.
        if (!offers() && !who.first) return void (state.first = true);
        await ask(sdk, { npc: who.name, option: offers() ? "Contract" : "Talk-to" });
        const { options } = tierAnswer(tier);
        const said = () => heard(sdk, serial);
        await talk(sdk, [ANY_WORK, "What's my current contract?", ...options], () => {
          const lines = said();
          state.client = facts.homes.find(({ client }) => lines.some((line) => SENT_TO.exec(line)?.[1] === client))?.client ?? null;
          if (lines.some((line) => NO_HOUSE.test(line))) state.homeless = true;
          return state.client !== null || state.homeless;
        }, TALK_TICKS);
        if (state.client) Object.assign(state, { failed: 0, first: false });
        else if (++state.failed > FRUITLESS) throw new Error(`${who.name} gives it no contract`);
      },
    },
    {
      name: "to the client",
      when: ({ sdk, state }) => !atHome(sdk, state),
      run: ({ sdk, state }) => goTo(sdk, homeOf(state).at, 3, `${state.client}'s home`),
    },
    {
      name: "furnish",
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { facts } = state;
        const home = homeOf(state);
        const piece = workIn(sdk, home, facts)[0];
        if (!piece) return handIn({ sdk, state, log }, home);
        if (piece.z !== me(sdk).z) return void (await toFloor(sdk, home, piece));
        // A click walks there itself; when it cannot, a door is shut or a wall is between: round the piece, a side at a time.
        const sides = sidesOf(sdk, piece, home);
        const side = state.failed > 0 ? sides[state.failed - 1] : null;
        if (side) await actions.walkTo(side.x, side.y, 0, { timeoutTicks: WORK_TICKS * 2 });
        const serial = lastSerial(sdk);
        write.interactLoc(piece.x, piece.y, piece.id, piece.option);
        const { varbit } = home.spots.find(({ loc }) => loc === piece.id);
        const same = () => facts.work[read.getVarbit(varbit)] === piece.option;
        for (let waited = 0; waited < WORK_TICKS && same() && !heard(sdk, serial).some((line) => NO_WAY.test(line)); waited++) await actions.waitForTicks(1);
        if (!same()) return void (state.failed = 0);
        if (++state.failed <= sides.length) return undefined;
        throw new Error(`Could not ${piece.option.toLowerCase()} the piece at ${piece.x}, ${piece.y}, ${piece.z}`);
      },
    },
  ],
};

const homeOf = ({ facts, client }) => facts.homes.find((home) => home.client === client);
/** A tier as the contractors' menu words it. */
const tierAnswer = ({ name, level }) => ({ options: [`${name} Contract`, `${name} Contract (Requires ${level} Construction)`] });

const atHome = (sdk, state) => inBox({ ...me(sdk), z: 0 }, { ...homeOf(state).box, z: 0 });

/** With nothing left to do in the home: to the client, for the pay. */
async function handIn({ sdk, state, log }, home) {
  const { read } = sdk.client;
  await toFloor(sdk, home, home.at);
  await meet(sdk, home.client, home.at);
  const serial = lastSerial(sdk);
  await ask(sdk, { npc: home.client, option: "Talk-to" });
  const paid = () => heard(sdk, serial).find((line) => PAID.test(line));
  await talk(sdk, [], () => paid() !== undefined, TALK_TICKS / 2);
  const line = paid();
  if (!line) {
    if (++state.failed > FRUITLESS) throw new Error(`${home.client} is not happy with the work`);
    return undefined;
  }
  await talk(sdk, [], () => read.getDialog() === null, TALK_TICKS / 2);
  await toFloor(sdk, home, { ...me(sdk), z: 0 });
  Object.assign(state, { client: null, failed: 0, done: state.done + 1 });
  log(`Contract ${state.done}, ${home.client}'s: ${line}`);
  return undefined;
}

module.exports = { mahoganyHomes };
