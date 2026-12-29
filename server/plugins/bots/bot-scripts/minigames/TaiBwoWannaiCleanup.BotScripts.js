"use strict";

// Tai Bwo Wannai Cleanup, played as a player plays it: it hears from Murcaily what there is to do, hacks the jungle round the village for
// thatching spars, puts them into the fence, fights what jumps out of the bushes, and has its favour paid out in trading sticks by the
// villagers. Who, what and where are `sdk.data`'s (bossFight("Tai Bwo Wannai Cleanup")).

const Supplies = require("../boss-fighter/Supplies.BotScripts");
const { SCENE, apart, nearest, ask, talk } = require("./Rounds.BotScripts");

const ACTIVITY = "Tai Bwo Wannai Cleanup";
const TRAVEL_TICKS = 3000;
const TALK_TICKS = 40;
/** Spars it collects before it goes to the fence. */
const SPARS_WANTED = 8;
/** No experience for so long at one bush or fence, and it is left for as long as the second. */
const IDLE_TICKS = 25;
const SHUN_TICKS = 200;
const EAT_AT = 0.5;
/** Below this share of its health and out of food, it walks away. */
const FLEE_AT = 0.3;
const NEAR = 20;
const PACK = 28;
/** Against the Broodoo victims' spells. */
const PROTECTION = "Protect from Magic";
/** Fewer bites than this, and it fetches more. */
const LEAST_FOOD = 3;
const FOE_REACH = 6;

const spot = ({ x, y }) => `${x},${y}`;
const varOf = ({ sdk, state }, name) => sdk.client.read.getVarbit(state.facts.vars[name]);
const sparsHeld = ({ sdk, state }) => sdk.client.read.getInventory({ notes: false }).filter(({ name }) => state.facts.jungles.some(({ spar }) => spar === name)).reduce((sum, { count }) => sum + count, 0);
const sticksHeld = ({ sdk, state }) => sdk.client.read.getInventory({ notes: false }).filter(({ name }) => name === state.facts.sticks).reduce((sum, { count }) => sum + count, 0);
const foeOf = ({ sdk }) => {
  const { read } = sdk.client;
  const me = read.getPlayer().index;
  return read.getNearbyNpcs({ radius: FOE_REACH }).find((npc) => npc.interactingPlayer && npc.interactingIndex === me && npc.options.includes("Attack"));
};

/** The slot of what a Broodoo victim cannot stand; -1 for none, or for another foe. */
function banefulSlot({ sdk, state }, foe) {
  const victim = state.facts.victims.find(({ id }) => id === foe.id || id === foe.shownId);
  if (!victim) return -1;
  const { food, potions } = victim;
  return sdk.client.read.getInventory({ notes: false }).find((item) => (food ? sdk.data.server.isFood(item.id) : potions.some((name) => item.name.startsWith(`${name}(`))))?.slot ?? -1;
}

/** The nearest of these locs with the option, those it got nothing out of lately left out. */
function workAt({ sdk, state }, ids, option) {
  const { read } = sdk.client;
  const tick = read.tick();
  return nearest(read.getPlayer(), read.getNearbyLocs({ radius: SCENE })
    .filter((loc) => ids.includes(loc.id) && loc.options.includes(option) && !(state.shun.get(spot(loc)) > tick)));
}

/** The most rewarding jungle its Woodcutting can cut that is within reach, else any it can cut. */
function bush(ctx) {
  const { sdk, state } = ctx;
  const { level } = sdk.client.read.getSkill("woodcutting");
  const cuts = state.facts.jungles.filter((jungle) => jungle.level <= level).reverse();
  const here = sdk.client.read.getPlayer();
  const found = cuts.map(({ ids }) => workAt(ctx, ids, state.facts.hack)).filter(Boolean);
  return found.find((loc) => apart(here, loc) <= NEAR) ?? nearest(here, found);
}

/** Clicks the work and stands by it until it is done, disturbed, or gives nothing. */
async function work(ctx, target, option) {
  const { sdk, state } = ctx;
  const { read, write, actions } = sdk.client;
  const gained = () => read.getSkill("woodcutting").experience;
  const { x, y } = target;
  write.interactLoc(x, y, target.id, option);
  let last = gained();
  let since = read.tick();
  while (read.tick() - since < IDLE_TICKS) {
    await actions.waitForTicks(1);
    if (gained() !== last) [last, since] = [gained(), read.tick()];
    if (foeOf(ctx) || read.getDialog()) return;
    const loc = read.getNearbyLocs({ radius: SCENE }).find((near) => near.x === x && near.y === y && near.options?.includes(option));
    if (!loc) return;
    // Its spars are used up, or the pack is full: the click ended by itself.
    if (option === state.facts.repair ? sparsHeld(ctx) === 0 : read.getInventory().length >= PACK) return;
  }
  state.shun.set(spot(target), read.tick() + SHUN_TICKS);
}

/** A villager whose sticks are due: Murcaily until the first claim, then the nearest. */
function giver(ctx) {
  const { sdk, state, params } = ctx;
  const { facts } = state;
  const { read } = sdk.client;
  const stage = varOf(ctx, "progress");
  if (stage < facts.stages.repaired) return null;
  const first = stage < facts.stages.claimed;
  if (varOf(ctx, "favour") < (first ? 1 : params.claimAt)) return null;
  const due = facts.villagers.filter((villager) => (!first || villager.first) && read.getVarbit(villager.due) === facts.ready && !(state.shun.get(villager.name) > read.tick()));
  return nearest(read.getPlayer(), due.map((villager) => ({ ...villager, x: villager.home[0], y: villager.home[1] })));
}

async function goTo({ sdk }, [x, y, z], within) {
  const walked = await sdk.client.actions.walkTo(x, y, within, { z, teleports: true, charters: true, timeoutTicks: TRAVEL_TICKS });
  if (!walked.success) throw new Error(`Could not get to ${x}, ${y}: ${walked.message}`);
}

const taiBwoWannaiCleanup = {
  id: "tai_bwo_wannai_cleanup",
  name: "Tai Bwo Wannai Cleanup",
  description: "Hacks the jungle round Tai Bwo Wannai, mends the village fence and trades the favour for trading sticks.",
  members: true,
  params: {
    claims: { type: "number", label: "Claims of sticks (0 = until stopped)", default: 0, min: 0 },
    claimAt: { type: "number", label: "Favour to claim at (%)", default: 40, min: 1, max: 100 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), claims: 0, shun: new Map(), packed: Supplies.packed(sdk) });
  },
  tasks: [
    {
      name: "cure poison",
      when: ({ sdk }) => Supplies.curePoison(sdk),
      run: ({ sdk }) => sdk.client.actions.waitForTicks(1).then(() => undefined),
    },
    {
      name: "eat",
      when: ({ sdk }) => { const { hitpoints, maxHitpoints } = sdk.client.read.getPlayer(); return hitpoints <= maxHitpoints * EAT_AT && Supplies.eat(sdk); },
      run: ({ sdk }) => sdk.client.actions.waitForTicks(1).then(() => undefined),
    },
    {
      name: "fight what jumped out",
      when: (ctx) => Boolean(foeOf(ctx)),
      async run(ctx) {
        const { sdk, state } = ctx;
        const { read, write, actions } = sdk.client;
        const me = read.getPlayer();
        if (me.hitpoints <= me.maxHitpoints * FLEE_AT && !Supplies.foodCount(sdk)) {
          return void (await goTo(ctx, state.facts.village, 2));
        }
        const foe = foeOf(ctx);
        if (!foe) return;
        const slot = banefulSlot(ctx, foe);
        if (slot >= 0) {
          if (!read.isPrayerActive(PROTECTION) && me.prayerPoints > 0) write.togglePrayer(PROTECTION);
          write.useItemOnNpc(slot, foe.index);
          return void (await actions.waitForTicks(2));
        }
        if (state.foe !== foe.index || read.tick() - state.struckAt >= FOE_REACH) {
          write.interactNpc(foe.index, "Attack");
          Object.assign(state, { foe: foe.index, struckAt: read.tick() });
        }
        await actions.waitForTicks(1);
      },
    },
    {
      name: "prayer off",
      when: ({ sdk }) => sdk.client.read.isPrayerActive(PROTECTION),
      async run({ sdk }) {
        sdk.client.write.togglePrayer(PROTECTION);
        await sdk.client.actions.waitForTicks(1);
      },
    },
    {
      name: "restock",
      when: ({ sdk }) => Supplies.foodCount(sdk) < LEAST_FOOD,
      async run(ctx) {
        const { sdk, state } = ctx;
        const { x, y, z } = state.facts.bank;
        await goTo(ctx, [x, y, z], 2);
        await Supplies.restock(sdk, state.packed);
        if (Supplies.foodCount(sdk) < LEAST_FOOD) throw new Error("Out of food");
      },
    },
    {
      name: "done",
      when: ({ params, state }) => params.claims > 0 && state.claims >= params.claims,
      run: () => "stop",
    },
    {
      name: "go to the village",
      when: ({ sdk, state }) => { const [x, y] = state.facts.village; return apart(sdk.client.read.getPlayer(), { x, y }) > SCENE; },
      run: (ctx) => goTo(ctx, ctx.state.facts.village, 3),
    },
    {
      name: "hear what there is to do",
      when: (ctx) => varOf(ctx, "progress") < ctx.state.facts.stages.told,
      async run(ctx) {
        const { sdk, state } = ctx;
        const { teacher, villagers, stages } = state.facts;
        await goTo(ctx, villagers.find(({ name }) => name === teacher.name).home, 2);
        await ask(sdk, { npc: teacher.name, option: teacher.option });
        await talk(sdk, [teacher.asks], () => varOf(ctx, "progress") >= stages.told, TALK_TICKS);
        await talk(sdk, [teacher.ends], () => sdk.client.read.getDialog() === null, TALK_TICKS);
      },
    },
    {
      name: "have the favour paid out",
      when: (ctx) => Boolean(giver(ctx)),
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const villager = giver(ctx);
        const before = sticksHeld(ctx);
        await goTo(ctx, villager.home, 2);
        await ask(sdk, { npc: villager.name, option: state.facts.teacher.option });
        await talk(sdk, [], () => sdk.client.read.getDialog() === null, TALK_TICKS);
        const sticks = sticksHeld(ctx) - before;
        if (sticks <= 0) return void state.shun.set(villager.name, sdk.client.read.tick() + SHUN_TICKS);
        state.claims += 1;
        log(`Claim ${state.claims}: ${sticks} trading sticks from ${villager.name}, ${varOf(ctx, "favour")}% favour left`);
      },
    },
    {
      name: "mend the fence",
      when: (ctx) => {
        const { sdk, state } = ctx;
        const spars = sparsHeld(ctx);
        if (spars === 0) state.mending = false;
        else if (spars >= SPARS_WANTED || sdk.client.read.getInventory().length >= PACK) state.mending = true;
        return state.mending === true && Boolean(workAt(ctx, state.facts.fence, state.facts.repair));
      },
      run: (ctx) => work(ctx, workAt(ctx, ctx.state.facts.fence, ctx.state.facts.repair), ctx.state.facts.repair),
    },
    {
      name: "hack the jungle",
      async run(ctx) {
        const { sdk, state } = ctx;
        const { read, write, actions } = sdk.client;
        if (read.getDialog()) return void (write.continueDialog(), await actions.waitForTicks(1));
        if (Supplies.wearAgain(sdk, state.facts.machetes)) return void (await actions.waitForTicks(1));
        const target = bush(ctx);
        if (!target) return void (await actions.waitForTicks(2));
        await work(ctx, target, state.facts.hack);
      },
    },
  ],
};

module.exports = { taiBwoWannaiCleanup };
