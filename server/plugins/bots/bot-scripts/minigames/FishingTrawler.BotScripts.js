"use strict";

// The Fishing Trawler, sailed as a player sails it, alone or with others: paste and ropes from the chest at Port Khazard, aboard, and at sea
// the net mended and the kraken driven off before the leaks are filled and the water bailed; ashore it looks in the net. What is done aboard
// and what the trip's varbits say is `sdk.data`'s (bossFight("Fishing Trawler")).

const { apart, nearest, takeWay, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Fishing Trawler";
const TRAVEL_TICKS = 3000;
/** For one trip. */
const PASTE = 100;
/** The kraken rips the net each time it comes, and the sea now and then besides. */
const ROPES = 14;
const FEWEST_PASTE = 20;
/** It bails once the water stands so high, down to where it can be left for a while. */
const WATER_HIGH = 45;
const WATER_LOW = 20;
const CLIMB_TICKS = 12;
const FILL_TICKS = 10;
const SWING_TICKS = 4;
const TAKE_TICKS = 15;
const NET_TICKS = 6;
const REWARD_TICKS = 12;
/** The way from the gangplank round to the net, at a walk, and some to spare: aboard again too soon, the catch is thrown back. */
const TO_THE_NET_TICKS = 40;

const bag = (sdk, which) => sdk.client.read.getInventory(which);
const held = (sdk, name) => bag(sdk, { notes: false }).filter((item) => item.name === name).reduce((sum, item) => sum + item.count, 0);
const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);
const within = ({ x, y }, box) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
const hasAxe = (sdk) => [...bag(sdk, { notes: false }), ...sdk.client.read.getEquipment()].some(({ name }) => /(^| )axe$/i.test(name));
const bucketIn = (sdk, { bucket }) => bag(sdk, { notes: false }).find(({ id }) => id === bucket.empty || id === bucket.full);

/** Where the player is: "deck", "sea", "wreck" or "ashore". */
function whereabouts(me, { deck, boat, wreck }) {
  if (within(me, boat)) return "sea";
  if (within(me, wreck)) return "wreck";
  return me.z === deck.z && within(me, deck) ? "deck" : "ashore";
}

/** What the boat needs most: the net, for the catch; the kraken, before it breaks a rail or rips it again; then the hull. */
function next({ ripped, ropes, kraken, broken, water, bailing, paste }) {
  if (kraken) return "chop";
  if (ripped && ropes > 0) return "mend";
  if (water >= WATER_HIGH || (bailing && water > WATER_LOW)) return "bail";
  if (broken) return "rail";
  if (paste > 0) return "fill";
  return water > 0 ? "bail" : "wait";
}

function click(sdk, { object, option, ids }) {
  const { read, write } = sdk.client;
  const loc = nearest(read.getPlayer(), read.getNearbyLocs({ radius: SCENE }).filter((one) => one.name === object && one.options.includes(option) && (!ids || ids.includes(one.id))));
  if (loc) write.interactLoc(loc.x, loc.y, loc.id, option);
  return loc;
}

/** Takes the nearest ladder when it is on the other deck; whether it is on this one. */
async function climb(sdk, { boat, ladder }, upper) {
  const { read } = sdk.client;
  const there = () => (read.getPlayer().z === boat.upper) === upper;
  if (there()) return true;
  click(sdk, { object: ladder.object, option: upper ? ladder.up : ladder.down });
  return until(sdk, there, CLIMB_TICKS);
}

const jobs = {
  async mend({ sdk, state }) {
    const { net, varbits } = state.facts;
    const { read, write } = sdk.client;
    if (!(await climb(sdk, state.facts, true))) return;
    const loc = nearest(read.getPlayer(), read.getNearbyLocs({ radius: SCENE }).filter(({ id }) => net.ids.includes(id)));
    const rope = bag(sdk, { notes: false }).find(({ name }) => name === net.item);
    if (!loc || !rope) return;
    write.useItemOnLoc(rope.slot, loc.x, loc.y, loc.id);
    await until(sdk, () => read.getVarbit(varbits.ripped) === 0, apart(read.getPlayer(), loc) > 2 ? NET_TICKS : 2);
  },
  async chop({ sdk, state }) {
    const { tentacle, varbits } = state.facts;
    const { read, write } = sdk.client;
    if (!(await climb(sdk, state.facts, true))) return;
    const npc = nearest(read.getPlayer(), read.getNearbyNpcs({ radius: SCENE }).filter((one) => one.name === tentacle.name && one.options.includes(tentacle.option)));
    if (!npc) return void (await sdk.client.actions.waitForTicks(1));
    write.interactNpc(npc.index, tentacle.option);
    const before = read.getVarbit(varbits.contribution);
    await until(sdk, () => read.getVarbit(varbits.contribution) > before || !krakenUp(sdk, state.facts), SWING_TICKS);
  },
  async rail({ sdk, state }) {
    const { rail } = state.facts;
    if (!(await climb(sdk, state.facts, true))) return;
    click(sdk, rail);
    await until(sdk, () => !railBroken(sdk, state.facts), FILL_TICKS);
  },
  async fill({ sdk, state }) {
    const { leak } = state.facts;
    if (!(await climb(sdk, state.facts, false))) return;
    const before = held(sdk, leak.item);
    if (!click(sdk, leak)) return void (await sdk.client.actions.waitForTicks(1));
    await until(sdk, () => held(sdk, leak.item) < before, FILL_TICKS);
  },
  async bail({ sdk, state }) {
    const { bucket } = state.facts;
    const found = bucketIn(sdk, state.facts);
    if (found.id === bucket.empty && !(await climb(sdk, state.facts, false))) return;
    sdk.client.write.useItem(found.slot, found.id === bucket.full ? bucket.pour : bucket.bail);
    await sdk.client.actions.waitForTicks(1);
  },
  wait: ({ sdk }) => sdk.client.actions.waitForTicks(1),
};

const krakenUp = (sdk, { tentacle, varbits }) => varbits.tentacles.some((varbit) => sdk.client.read.getVarbit(varbit) >= tentacle.attacking);
const railBroken = (sdk, { rail, varbits }) => varbits.rails.some((varbit) => sdk.client.read.getVarbit(varbit) === rail.broken);
const place = ({ sdk, state }) => whereabouts(sdk.client.read.getPlayer(), state.facts);

const fishingTrawler = {
  id: "fishing_trawler",
  name: "Fishing Trawler",
  description: "Sails on the trawler from Port Khazard, mends its net, drives off the kraken, fills the leaks and bails, and takes its share of the catch.",
  members: true,
  params: {
    trips: { type: "number", label: "Trips to sail (0 = until the paste or rope is gone)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), trips: 0, sailed: false, bailing: false, best: 0 });
  },
  tasks: [
    {
      name: "keep her afloat",
      when: (ctx) => place(ctx) === "sea",
      async run(ctx) {
        const { sdk, state } = ctx;
        const { facts } = state;
        const { read, actions } = sdk.client;
        const value = (name) => read.getVarbit(facts.varbits[name]);
        state.sailed = true;
        await actions.dismissBlockingUI();
        // What it needs is in the crates aboard.
        const lacks = !bucketIn(sdk, facts) ? "bucket" : !hasAxe(sdk) ? "axe" : held(sdk, facts.rail.item) === 0 ? "hammer" : null;
        if (lacks && bag(sdk).length < 28) {
          if (!(await climb(sdk, facts, true))) return;
          const before = bag(sdk).length;
          click(sdk, facts.crates[lacks]);
          await until(sdk, () => bag(sdk).length > before, TAKE_TICKS);
          return;
        }
        state.best = Math.max(state.best, value("contribution"));
        const water = value("water");
        const does = next({
          ripped: value("ripped") > 0, ropes: held(sdk, facts.net.item), kraken: krakenUp(sdk, facts), broken: railBroken(sdk, facts),
          water, bailing: state.bailing, paste: held(sdk, facts.leak.item),
        });
        state.bailing = does === "bail";
        await jobs[does](ctx);
      },
    },
    {
      name: "swim for it",
      when: (ctx) => place(ctx) === "wreck",
      async run(ctx) {
        ctx.log("The trawler sank");
        Object.assign(ctx.state, { sailed: false, trips: ctx.state.trips + 1, best: 0 });
        click(ctx.sdk, ctx.state.facts.barrel);
        await until(ctx.sdk, () => place(ctx) !== "wreck", TAKE_TICKS);
      },
    },
    {
      name: "wait to sail",
      when: (ctx) => place(ctx) === "deck",
      run: ({ sdk }) => sdk.client.actions.waitForTicks(2).then(() => undefined),
    },
    {
      name: "take the catch",
      when: ({ state }) => state.sailed,
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const { reward, enough } = state.facts;
        const { read, actions } = sdk.client;
        // Back from the sea the boat's picture is up until it has docked.
        if (!(await until(sdk, () => read.findNearbyLoc(reward.object, { radius: SCENE, option: reward.option })?.id === reward.loc, REWARD_TICKS))) return;
        state.sailed = false;
        state.trips += 1;
        const gained = read.getSkill(state.facts.skill.name).experience;
        await actions.waitForTicks(2);
        click(sdk, { ...reward, ids: [reward.loc] });
        const paid = await until(sdk, () => read.getSkill(state.facts.skill.name).experience > gained, TO_THE_NET_TICKS);
        await actions.dismissBlockingUI();
        log(`Trip ${state.trips}: helped for ${state.best} of ${enough.most}, ${paid ? "took its share of the catch" : "no share of the catch"}`);
        state.best = 0;
      },
    },
    {
      name: "done",
      when: ({ params, state }) => params.trips > 0 && state.trips >= params.trips,
      run: () => "stop",
    },
    {
      name: "go aboard",
      when: ({ sdk, state }) => held(sdk, state.facts.leak.item) >= FEWEST_PASTE && held(sdk, state.facts.net.item) > 0,
      run: async (ctx) => void (await takeWay(ctx, ctx.state.facts.entrance, () => place(ctx) === "deck")),
    },
    {
      name: "take paste and ropes",
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        const { bank, skill, leak, net, rail } = state.facts;
        if (read.getSkill(skill.name).level < skill.level) {
          log(`A share of the catch asks for ${skill.level} ${skill.name}`);
          return "stop";
        }
        const walked = await actions.walkTo(bank.x, bank.y, 3, { z: bank.z, teleports: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        const opened = await actions.openBank();
        if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
        await actions.depositAll();
        const banked = (name) => read.getBankItems().filter((item) => item.name === name).reduce((sum, item) => sum + item.count, 0);
        if (banked(leak.item) < FEWEST_PASTE || banked(net.item) === 0) {
          log(`Out of ${banked(net.item) === 0 ? net.item.toLowerCase() : leak.item.toLowerCase()} after ${state.trips} trip${state.trips === 1 ? "" : "s"}`);
          await actions.closeBank();
          return "stop";
        }
        for (const [name, amount] of [[leak.item, PASTE], [net.item, ROPES], [rail.item, 1]]) if (banked(name) > 0) await actions.withdrawItem(name, Math.min(amount, banked(name)));
        await actions.closeBank();
        return undefined;
      },
    },
  ],
};

module.exports = { fishingTrawler, next, whereabouts };
