"use strict";

// The Blast Furnace, worked as a player works it: coal first, until the pot has enough for a full load of ore, then the ore, then the bars out of
// the dispenser and into the bank. What the pot and the dispenser hold is on the furnace's screen (varbits); the bars, what goes in them and
// what the dwarves charge are `sdk.data`'s (bossFight("Blast Furnace")).

const { talk, ask, inBox, nearest, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Blast Furnace";
const TRAVEL_TICKS = 3000;
/** Ticks for a click across the room to come to something. */
const WALK_TICKS = 25;
/** From the ore on the belt to bars cool enough to take without gloves. */
const COOLED_TICKS = 40;
const TALK_TICKS = 60;
/** The coffer is filled for so many ticks at a time, and again when it is down to so many. */
const PAID_TICKS = 3000;
const LOW_TICKS = 100;
const PACK_SLOTS = 28;
/** Clicks in a row that come to nothing before it gives up. */
const FRUITLESS = 6;
const NOT_ALLOWED = /foreman's permission/i;

const me = (sdk) => sdk.client.read.getPlayer();
const held = (sdk, name) => sdk.client.read.getInventory({ notes: false }).filter((item) => item.name === name).reduce((sum, { count }) => sum + count, 0);
const banked = (sdk, name) => sdk.client.read.getBankItems().filter((item) => item.name === name).reduce((sum, { count }) => sum + count, 0);
const inside = (sdk, { room }) => inBox(me(sdk), room);
const shows = (sdk, { varbit }) => sdk.client.read.getVarbit(varbit);

/** Clicks something in the room and waits for what comes of it. */
async function click(sdk, { object, option }, done, ticks = WALK_TICKS) {
  const loc = nearest(me(sdk), sdk.client.read.getNearbyLocs({ radius: SCENE }).filter((near) => near.name === object && near.options.includes(option)));
  if (!loc) throw new Error(`No ${object} in sight`);
  sdk.client.write.interactLoc(loc.x, loc.y, loc.id, option);
  return sdk.client.actions.waitForCondition(done, ticks).then(() => true, () => false);
}

/** The best bar for its level with ore for it: in the bank, or in the pot waiting for coal. */
function bestBar(sdk, { bars }, wanted) {
  const { level } = sdk.client.read.getSkill("smithing");
  const enough = ({ name, varbit, each }) => banked(sdk, name) + sdk.client.read.getVarbit(varbit) >= each;
  return bars.filter((bar) => bar.level <= level && (wanted === "best" || bar.name === wanted) && enough(bar.ore) && (!bar.mix || enough(bar.mix))).at(-1) ?? null;
}

/** What to carry to the belt next: what is mixed in, while the pot has too little for the ore in it and a load more, else the ore. */
function nextLoad(sdk, { limits }, bar) {
  const waiting = shows(sdk, bar.ore);
  const load = Math.min(limits.ore - waiting, PACK_SLOTS, banked(sdk, bar.ore.name));
  if (bar.mix) {
    const inPot = shows(sdk, bar.mix);
    const missing = Math.min(bar.mix.each * (waiting + load), limits.mix) - inPot;
    // A bank short of coal still makes what it can: the ore goes in once there is no more of it.
    if (missing > 0 && banked(sdk, bar.mix.name) > 0) return { name: bar.mix.name, amount: Math.min(PACK_SLOTS, limits.mix - inPot, banked(sdk, bar.mix.name)) };
  }
  return load > 0 ? { name: bar.ore.name, amount: load } : null;
}

const waitingBar = (sdk, { bars }) => bars.find((bar) => shows(sdk, bar) > 0);
const onBelt = (bars) => new Set(bars.flatMap(({ ore, mix }) => [ore.name, ...(mix ? [mix.name] : [])]));

const blastFurnace = {
  id: "blast_furnace",
  name: "Blast Furnace",
  description: "Smelts ore into bars at the Blast Furnace under Keldagrim: it pays the dwarves, brings coal and ore from the bank and takes out the bars.",
  members: true,
  params: {
    bar: {
      type: "string", label: "Bars to make", default: "best",
      options: ["best", "Bronze bar", "Iron bar", "Silver bar", "Steel bar", "Gold bar", "Mithril bar", "Adamantite bar", "Runite bar"],
    },
    bars: { type: "number", label: "Bars to take (0 = until the ore is gone)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    Object.assign(state, { facts, ores: onBelt(facts.bars), taken: 0, owing: false, coming: false, failed: 0 });
  },
  tasks: [
    {
      name: "to the furnace",
      when: ({ sdk, state }) => !inside(sdk, state.facts),
      async run({ sdk, state }) {
        const [x, y, z] = state.facts.dispenser.at;
        const walked = await sdk.client.actions.walkTo(x, y, 1, { z, teleports: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the Blast Furnace: ${walked.message}`);
      },
    },
    {
      name: "pay the foreman",
      when: ({ state }) => state.owing,
      async run({ sdk, state, log }) {
        const { foreman } = state.facts;
        if (held(sdk, "Coins") < foreman.fee && !(await fetchCoins(sdk, foreman.fee))) {
          log(`Under ${foreman.freeAt} smithing the foreman asks ${foreman.fee} coins, which it does not have`);
          return "stop";
        }
        const before = held(sdk, "Coins");
        await ask(sdk, { npc: foreman.name, option: foreman.option });
        if (await talk(sdk, ["Yes"], () => held(sdk, "Coins") < before, TALK_TICKS)) state.owing = false;
        else if (++state.failed > FRUITLESS) throw new Error("The foreman takes no money");
        return undefined;
      },
    },
    {
      name: "fill the coffer",
      when: ({ sdk, state: { facts: { coffer } } }) => shows(sdk, coffer) < coffer.perTick * LOW_TICKS,
      async run({ sdk, state, log }) {
        const { coffer } = state.facts;
        const { write, actions } = sdk.client;
        if (held(sdk, "Coins") === 0 && !(await fetchCoins(sdk, coffer.perTick * PAID_TICKS))) {
          log("It has no coins to pay the dwarves");
          return "stop";
        }
        const before = held(sdk, "Coins");
        await click(sdk, coffer, () => sdk.client.read.getDialog()?.options?.includes(coffer.answer));
        await talk(sdk, [coffer.answer], () => sdk.client.read.getDialog() === null, WALK_TICKS);
        write.countDialog(before);
        await actions.waitForCondition(() => held(sdk, "Coins") < before, WALK_TICKS).catch(() => null);
        if (held(sdk, "Coins") < before) state.failed = 0;
        else if (++state.failed > FRUITLESS) throw new Error("The coffer takes no coins");
        return undefined;
      },
    },
    {
      name: "take the bars",
      when: ({ sdk, state }) => (state.coming || waitingBar(sdk, state.facts)) && sdk.client.read.getInventory().length < PACK_SLOTS,
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { dispenser } = state.facts;
        const [x, y, z] = dispenser.at;
        await actions.walkTo(x, y, 0, { z, timeoutTicks: WALK_TICKS });
        const cool = await actions.waitForCondition(() => waitingBar(sdk, state.facts) && shows(sdk, dispenser) === dispenser.cool, COOLED_TICKS).then(() => true, () => false);
        const bar = waitingBar(sdk, state.facts);
        state.coming = false;
        // The pot kept the ore: it waits for coal, or for the dwarves to be paid.
        if (!cool || !bar) return undefined;
        const before = held(sdk, bar.name);
        // A single bar goes to the pack without the question how many.
        await click(sdk, { object: dispenser.object, option: "Take" }, () => read.getCreationMenu() || held(sdk, bar.name) > before);
        if (read.getCreationMenu()) write.makeItem(new RegExp(`^${bar.name}$`, "i"), Math.min(shows(sdk, bar), PACK_SLOTS));
        await actions.waitForCondition(() => held(sdk, bar.name) > before, WALK_TICKS).catch(() => null);
        const got = held(sdk, bar.name) - before;
        if (got <= 0) {
          if (++state.failed > FRUITLESS) throw new Error("The dispenser gives no bars");
          return undefined;
        }
        Object.assign(state, { taken: state.taken + got, failed: 0 });
        log(`Took ${got} ${bar.name.toLowerCase()}${got === 1 ? "" : "s"}, ${state.taken} bars in all`);
        return undefined;
      },
    },
    {
      name: "load the belt",
      when: ({ sdk, state }) => sdk.client.read.getInventory({ notes: false }).some(({ name }) => state.ores.has(name)),
      async run({ sdk, state }) {
        const { read } = sdk.client;
        const carried = () => read.getInventory({ notes: false }).filter(({ name }) => state.ores.has(name)).length;
        const ore = read.getInventory({ notes: false }).find(({ name }) => state.facts.bars.some((bar) => bar.ore.name === name));
        const before = carried();
        const refused = () => NOT_ALLOWED.test(read.getDialog()?.text ?? "");
        const answered = () => carried() < before || refused();
        const confirmation = () => {
          const dialog = read.getDialog();
          return dialog?.title === "Add all your ore to the furnace?" ? dialog.options.indexOf("Yes, and don't ask again.") : -1;
        };
        await click(sdk, state.facts.belt, () => answered() || confirmation() >= 0);
        const option = confirmation();
        if (option >= 0) {
          sdk.client.write.clickDialog(option);
          await sdk.client.actions.waitForCondition(answered, WALK_TICKS).catch(() => null);
        }
        if (refused()) state.owing = true;
        else if (carried() < before) Object.assign(state, { coming: Boolean(ore), failed: 0 });
        else if (++state.failed > FRUITLESS) throw new Error("The belt takes no ore");
      },
    },
    {
      name: "bank",
      async run({ sdk, state, params, log }) {
        const { actions } = sdk.client;
        const opened = await actions.openBank();
        if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
        await actions.depositAll();
        const enough = params.bars > 0 && state.taken >= params.bars;
        const bar = enough ? null : bestBar(sdk, state.facts, params.bar);
        const load = bar && nextLoad(sdk, state.facts, bar);
        if (!load) {
          await actions.closeBank();
          if (!enough) log(state.taken > 0 ? `Out of ore after ${state.taken} bars` : "It has no ore it can smelt");
          return "stop";
        }
        await actions.withdrawItem(load.name, load.amount);
        await actions.closeBank();
        if (held(sdk, load.name) === 0 && ++state.failed > FRUITLESS) throw new Error(`The bank gives no ${load.name}`);
        return undefined;
      },
    },
  ],
};

/** Gets coins from the bank chest, as many as it has up to `amount`; whether it has any. */
async function fetchCoins(sdk, amount) {
  const { actions } = sdk.client;
  const opened = await actions.openBank();
  if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
  await actions.depositAll();
  const count = Math.min(amount, banked(sdk, "Coins"));
  if (count > 0) await actions.withdrawItem("Coins", count);
  await actions.closeBank();
  return held(sdk, "Coins") > 0;
}

module.exports = { blastFurnace };
