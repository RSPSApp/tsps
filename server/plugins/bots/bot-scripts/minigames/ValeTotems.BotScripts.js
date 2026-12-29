"use strict";

// The Vale Totems, worked as a player works them: logs and bows from Auburnvale's bank, and round the sites with them. At each it claims
// what the ents left, builds a totem, carves the three animals whose spirits are about and decorates it; back at the bank it rummages
// through the offerings. Where the sites are and what their varbits say is `sdk.data`'s (bossFight("Vale Totems")).

const { apart, nearest, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Vale Totems";
const BAG = 28;
const TRAVEL_TICKS = 3000;
/** Close enough to a site to click its totem. */
const AT_SITE = 4;
const ACT_TICKS = 12;
const DECORATE_TICKS = 16;
const RUMMAGE_TICKS = 4;
const FRUITLESS = 6;

const bag = (sdk, which) => sdk.client.read.getInventory(which);
const count = (list, name) => list.filter((item) => item.name === name).reduce((sum, item) => sum + (item.count ?? item.amount ?? 1), 0);
const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);
const spot = ({ at }) => ({ x: at[0], y: at[1] });
const decorationsIn = (list, wood) => wood.decorations.reduce((sum, name) => sum + count(list, name), 0);

/** How a site stands for this player. */
function look(sdk, facts, site) {
  const value = (id) => sdk.client.read.getVarbit(id);
  return {
    site, wood: value(site.wood), carved: value(site.carved) === 1, decorations: value(site.decorations), offerings: value(site.offerings),
    left: site.animals.map(value).filter((animal) => animal > 0 && !site.pieces.some((piece) => value(piece) === facts.carvedFrom + animal)),
  };
}

/** The next thing to do at a site with what is carried, or null when nothing is. */
function step({ wood, carved, decorations, offerings }, { woods, decorations: full }, carried) {
  if (wood === 0) {
    const ready = woods.some((one) => count(carried, one.log) > 0 && decorationsIn(carried, one) >= full);
    if (!ready) return null;
    return offerings > 0 ? "claim" : "build";
  }
  if (!carved) return "carve";
  return decorations < full && decorationsIn(carried, woods[wood - 1]) > 0 ? "decorate" : null;
}

/** What to take out of the bank: the best wood this level builds with that has a totem's worth, and so many bows of it. */
function load(stock, { woods, decorations: full }, level, totems) {
  const wood = [...woods].reverse().find((one) => level >= one.level && count(stock, one.log) > 0 && decorationsIn(stock, one) >= full);
  if (!wood) return null;
  const sets = Math.min(totems, count(stock, wood.log), Math.floor(decorationsIn(stock, wood) / full));
  const items = [[wood.log, sets]];
  let wanted = sets * full;
  for (const name of wood.decorations) {
    const take = Math.min(wanted, count(stock, name));
    if (take > 0) items.push([name, take]);
    wanted -= take;
  }
  return items;
}

/** Clicks what stands at a site; whether it was there to click. */
function click(sdk, { at }, option) {
  const loc = nearest(spot({ at }), sdk.client.read.getNearbyLocs({ radius: SCENE }).filter((one) => one.options.includes(option) && apart(one, spot({ at })) <= AT_SITE));
  if (loc) sdk.client.write.interactLoc(loc.x, loc.y, loc.id, option);
  return loc !== null;
}

const jobs = {
  async claim({ sdk, state }, { site }) {
    const { options } = state.facts;
    return click(sdk, site, options.claim) && until(sdk, () => sdk.client.read.getVarbit(site.offerings) === 0, ACT_TICKS);
  },
  async build({ sdk, state }, { site }) {
    return click(sdk, site, state.facts.options.build) && until(sdk, () => sdk.client.read.getVarbit(site.wood) > 0, ACT_TICKS);
  },
  async carve({ sdk, state }, { site, left }) {
    const { read, write } = sdk.client;
    const animal = left[0];
    const open = () => read.getCreationMenu() !== null;
    // The menu comes back by itself after each animal.
    if (!animal || !(open() || await until(sdk, open, 3) || (click(sdk, site, state.facts.options.carve) && await until(sdk, open, ACT_TICKS)))) return false;
    write.makeItem(animal - 1, 1);
    return until(sdk, () => site.pieces.some((piece) => read.getVarbit(piece) === state.facts.carvedFrom + animal), ACT_TICKS);
  },
  async decorate({ sdk, state, log }, { site, decorations }) {
    const { read } = sdk.client;
    const full = () => read.getVarbit(site.decorations) >= state.facts.decorations;
    if (!click(sdk, site, state.facts.options.decorate)) return false;
    await until(sdk, full, DECORATE_TICKS);
    if (full()) log(`Totem ${++state.made}, at site ${site.site}`);
    return read.getVarbit(site.decorations) > decorations;
  },
};

const finished = ({ params, state }) => params.totems > 0 && state.made >= params.totems;

/** Goes to a site and does this there; throws when nothing comes of it time after time. */
async function work(ctx, seen, job) {
  const { sdk, state } = ctx;
  const { site } = seen;
  if (apart(sdk.client.read.getPlayer(), spot(site)) > AT_SITE) {
    const [x, y, z] = site.at;
    const walked = await sdk.client.actions.walkTo(x, y, AT_SITE - 1, { z, teleports: true, timeoutTicks: TRAVEL_TICKS });
    if (!walked.success) throw new Error(`Could not reach site ${site.site}: ${walked.message}`);
    return;
  }
  if (await jobs[job](ctx, seen)) state.failed = 0;
  else if (++state.failed > FRUITLESS) throw new Error(`Nothing comes of it at site ${site.site}: ${job}`);
  else await sdk.client.actions.waitForTicks(2);
}

/** The nearest site where something can be done now, with what. */
function choose({ sdk, state }) {
  const carried = bag(sdk, { notes: false });
  const open = state.facts.sites.map((site) => look(sdk, state.facts, site)).map((seen) => ({ ...spot(seen.site), seen, job: step(seen, state.facts, carried) })).filter(({ job }) => job !== null);
  // One that is begun first: it is where it stands, or was driven off from.
  const begun = open.filter(({ seen }) => seen.wood > 0);
  return nearest(sdk.client.read.getPlayer(), begun.length ? begun : open);
}

/** Rummages through the offerings carried until they or the room run out. */
async function rummage(sdk, { offerings }) {
  const { write } = sdk.client;
  const held = () => count(bag(sdk, { notes: false }), offerings.item);
  while (held() >= offerings.cost && bag(sdk).length < BAG) {
    const before = held();
    write.useItem(bag(sdk, { notes: false }).find(({ name }) => name === offerings.item).slot, offerings.rummage);
    if (!(await until(sdk, () => held() < before, RUMMAGE_TICKS))) return;
  }
}

const hasKnife = (sdk, { knives }) => [...bag(sdk, { notes: false }), ...sdk.client.read.getEquipment()].some(({ name }) => knives.includes(name));

const valeTotems = {
  id: "vale_totems",
  name: "Vale Totems",
  description: "Builds, carves and decorates totems around Auburnvale, claims what the ents leave at them and rummages through it, until the logs or bows are gone.",
  members: true,
  params: {
    totems: { type: "number", label: "Totems to make (0 = until the logs or bows are gone)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), made: 0, failed: 0, claimed: 0, last: false });
  },
  tasks: [
    {
      name: "make totems",
      when: (ctx) => !finished(ctx) && !ctx.state.last && hasKnife(ctx.sdk, ctx.state.facts) && choose(ctx) !== null,
      async run(ctx) {
        const { seen, job } = choose(ctx);
        await work(ctx, seen, job);
      },
    },
    {
      name: "wait for a totem to fall",
      when: (ctx) => {
        const { decorations, woods } = ctx.state.facts;
        return !finished(ctx) && !ctx.state.last && hasKnife(ctx.sdk, ctx.state.facts) && woods.some(({ log, ...wood }) => count(bag(ctx.sdk), log) > 0 && decorationsIn(bag(ctx.sdk), wood) >= decorations);
      },
      run: async ({ sdk }) => void (await sdk.client.actions.waitForTicks(5)),
    },
    {
      name: "claim what is left",
      when: ({ sdk, state, params }) => (state.last || finished({ params, state })) && bag(sdk).length < BAG && state.facts.sites.some((site) => sdk.client.read.getVarbit(site.offerings) > 0) && !state.left,
      async run(ctx) {
        const { sdk, state } = ctx;
        const owed = state.facts.sites.filter((site) => sdk.client.read.getVarbit(site.offerings) > 0);
        const site = state.facts.sites.find(({ at }) => at === nearest(sdk.client.read.getPlayer(), owed.map((one) => ({ ...spot(one), at: one.at }))).at);
        await work(ctx, look(sdk, state.facts, site), "claim");
        // What the ents leave behind it is for another day: it goes round once.
        state.left = owed.length === 1 && sdk.client.read.getVarbit(site.offerings) === 0;
      },
    },
    {
      name: "bank, rummage and take more",
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const { read, actions } = sdk.client;
        const { facts } = state;
        const { x, y, z } = facts.bank;
        const { level } = read.getSkill(facts.skill);
        if (level < facts.woods[0].level) {
          log(`The first totem asks for ${facts.woods[0].level} ${facts.skill}`);
          return "stop";
        }
        const walked = await actions.walkTo(x, y, 2, { z, teleports: true, charters: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        const open = async () => {
          const opened = await actions.openBank();
          if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
          await actions.depositAll();
        };
        await open();
        while (count(read.getBankItems(), facts.offerings.item) >= facts.offerings.cost) {
          const before = count(read.getBankItems(), facts.offerings.item);
          await actions.withdrawItem(facts.offerings.item, -1);
          await actions.closeBank();
          await rummage(sdk, facts);
          await open();
          if (count(read.getBankItems(), facts.offerings.item) >= before) throw new Error("Nothing comes of the offerings");
        }
        const stock = read.getBankItems();
        const knife = facts.knives.find((name) => count(stock, name) > 0);
        const worn = read.getEquipment().some(({ name }) => facts.knives.includes(name));
        // Room for the knife and the offerings.
        const items = load(stock, facts, level, Math.floor((BAG - 2) / (facts.decorations + 1)));
        if (finished(ctx) || state.last || (!knife && !worn) || !items) {
          await actions.closeBank();
          if (!finished(ctx) && !state.last && state.made > 0 && !items) {
            state.last = true;
            return undefined;
          }
          if (!finished(ctx)) log(items && !state.last ? "It has no knife" : `Out of logs or bows after ${state.made} totem${state.made === 1 ? "" : "s"}`);
          return "stop";
        }
        if (!worn) await actions.withdrawItem(knife, 1);
        for (const [name, amount] of items) await actions.withdrawItem(name, amount);
        await actions.closeBank();
        return undefined;
      },
    },
  ],
};

module.exports = { valeTotems, step, load };
