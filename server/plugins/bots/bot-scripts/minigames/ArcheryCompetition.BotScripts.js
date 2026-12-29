"use strict";

// The Ranging Guild's Archery Competition, played as a player plays it: it pays the judge, puts on his arrows, fires its ten shots from the pen
// and hears its score from him, round after round while its coins last. Who, where and how much is `sdk.data`'s (bossFight("Archery Competition")).

const { ask, inBox, nearest, talk, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Archery Competition";
const PAY = ["Sure, I'll give it a go."];
const LEAVE = ["No thanks.", "No thanks, I've got it."];
const TRAVEL_TICKS = 3000;
const TALK_TICKS = 40;
const SHOT_TICKS = 12;
const WEAR_TICKS = 3;
/** Rounds' worth of coins it takes from the bank at a time. */
const ROUNDS_PAID = 10;

const tileOf = ([x, y, z]) => ({ x, y, z });
const amount = (items, wanted) => items.filter(({ name }) => name === wanted).reduce((sum, { count }) => sum + count, 0);
const held = (sdk, name) => amount(sdk.client.read.getInventory({ notes: false }), name);
const count = (sdk, { countVarp }) => sdk.client.read.getVarp(countVarp);

async function fetchCoins(sdk, { item, amount: fee }) {
  const { actions, read } = sdk.client;
  const opened = await actions.openBank();
  if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
  const banked = amount(read.getBankItems(), item);
  if (banked > 0) await actions.withdrawItem(item, Math.min(banked, fee * ROUNDS_PAID));
  await actions.closeBank();
}

const archeryCompetition = {
  id: "archery_competition",
  name: "Archery Competition",
  description: "Shoots in the Ranging Guild's Archery Competition for archery tickets, round after round.",
  members: true,
  params: {
    rounds: { type: "number", label: "Rounds (0 = until out of coins)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), rounds: 0, banked: false });
  },
  tasks: [
    {
      name: "hear the score",
      when: ({ sdk, state }) => count(sdk, state.facts) > state.facts.shots,
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        const { facts } = state;
        const score = read.getVarp(facts.scoreVarp);
        const before = held(sdk, facts.ticket);
        await actions.dismissBlockingUI();
        await ask(sdk, facts.judge);
        await talk(sdk, LEAVE, () => count(sdk, facts) === 0 && read.getDialog() === null, TALK_TICKS);
        state.rounds++;
        log(`Round ${state.rounds}: ${score} points, ${held(sdk, facts.ticket) - before} tickets`);
      },
    },
    {
      name: "shoot",
      when: ({ sdk, state }) => count(sdk, state.facts) > 0,
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { facts } = state;
        await actions.dismissBlockingUI();
        if (!read.getEquipment().some(({ name }) => name === facts.arrow)) {
          const arrows = read.getInventory({ notes: false }).find(({ name }) => name === facts.arrow);
          if (!arrows) throw new Error("The judge's arrows are gone");
          write.useItem(arrows.slot, 1);
          await actions.waitForTicks(WEAR_TICKS);
          return;
        }
        if (!inBox(read.getPlayer(), facts.pen)) {
          const { x, y, z } = tileOf(facts.stand);
          await actions.walkTo(x, y, 0, { z });
          return;
        }
        const target = nearest(read.getPlayer(), read.getNearbyLocs({ radius: SCENE }).filter(({ name, options }) => name === facts.target.object && options.includes(facts.target.option)));
        if (!target) throw new Error("No target in sight");
        const fired = count(sdk, facts);
        write.interactLoc(target.x, target.y, target.id, facts.target.option);
        await actions.waitForCondition(() => count(sdk, facts) !== fired, SHOT_TICKS).catch(() => null);
      },
    },
    {
      name: "enough",
      when: ({ state, params }) => params.rounds > 0 && state.rounds >= params.rounds,
      run: () => "stop",
    },
    {
      name: "coins",
      when: ({ sdk, state }) => held(sdk, state.facts.fee.item) < state.facts.fee.amount,
      async run({ sdk, state, log }) {
        const { fee } = state.facts;
        if (!state.banked) await fetchCoins(sdk, fee);
        state.banked = held(sdk, fee.item) < fee.amount;
        if (!state.banked) return undefined;
        log(`A round costs ${fee.amount} coins and it has no more`);
        return "stop";
      },
    },
    {
      name: "pay the judge",
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        const { facts } = state;
        if (read.getSkill(facts.skill.name).level < facts.skill.level) {
          log(`The competition asks for ${facts.skill.level} ${facts.skill.name}`);
          return "stop";
        }
        if (!inBox(read.getPlayer(), facts.pen)) {
          const { x, y, z } = tileOf(facts.stand);
          const walked = await actions.walkTo(x, y, 1, { z, timeoutTicks: TRAVEL_TICKS });
          if (!walked.success) throw new Error(`Could not reach the judge: ${walked.message}`);
        }
        await ask(sdk, facts.judge);
        await talk(sdk, PAY, () => count(sdk, facts) > 0, TALK_TICKS);
        return undefined;
      },
    },
  ],
};

module.exports = { archeryCompetition };
