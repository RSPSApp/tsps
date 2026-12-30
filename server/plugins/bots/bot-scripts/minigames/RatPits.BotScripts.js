"use strict";

// The Rat Pits, played as a player plays them: it takes its cat down to the pit under Keldagrim, puts it down, takes any challenge and
// challenges whoever else is there, offers its bet and follows the other's as far as it cares to, and watches the cats. Where the pit and its screens
// are, and which cats may fight there, is `sdk.data`'s (bossFight("Rat Pits")).

const { inBox, nearest, talk } = require("./Rounds.BotScripts");
const { randomInt } = require("./Minigame.BotScripts");

const ACTIVITY = "Rat Pits";
const TRAVEL_TICKS = 3000;
const ROOM_RADIUS = 15;
const ANSWER_TICKS = 10;
const TALK_TICKS = 25;
/** It waits so long before it asks someone, so that two do not keep asking each other at once, and so long for an answer. */
const PATIENCE = [4, 24];
const UNANSWERED_TICKS = 105;
/** So long it waits for the other to come up to its own bet, before it comes down to theirs. */
const FOLLOW_TICKS = 25;
/** So long on the betting screen without agreeing, and it calls the match off. */
const BETTING_TICKS = 150;

const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);
const number = (text) => Number(String(text ?? "").replace(/\D/g, "")) || 0;
const purse = (sdk) => sdk.client.read.getInventory({ notes: false }).filter((item) => item.name === "Coins").reduce((sum, item) => sum + item.amount, 0);
const catInBag = (sdk, { cats }) => sdk.client.read.getInventory({ notes: false }).find((item) => cats.includes(item.id));

const ratPits = {
  id: "rat_pits",
  name: "Rat Pits",
  description: "Pits its cat against other players' cats in the rat pit under Keldagrim, for a bet.",
  members: true,
  answersPlayers: true,
  params: {
    matches: { type: "number", label: "Matches (0 = until stopped)", default: 0, min: 0 },
    bet: { type: "number", label: "Bet it offers", default: 100, min: 100, max: 20000 },
    highestBet: { type: "number", label: "Highest bet it follows", default: 1000, min: 100, max: 20000 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), matches: 0, won: 0, fighting: false, askAt: null, askedUntil: 0, bettingSince: null, catOut: false });
  },
  tasks: [
    {
      name: "bet",
      when: ({ sdk, state }) => sdk.client.read.isInterfaceOpen(state.facts.betting.group),
      async run({ sdk, params, state }) {
        const { read, write, actions } = sdk.client;
        const { bet, betting, confirm } = state.facts;
        state.bettingSince ??= read.tick();
        const [own, theirs] = [betting.own, betting.theirs].map((one) => number(read.getWidgetText(one)));
        const affords = (coins) => Math.min(coins, purse(sdk)) - (Math.min(coins, purse(sdk)) % bet.step);
        const spent = read.tick() - state.bettingSince;
        const offer = spent > FOLLOW_TICKS ? 0 : affords(params.bet);
        if (spent > BETTING_TICKS) write.clickComponent(betting.decline);
        else if (own < offer || own < Math.min(theirs, affords(params.highestBet))) write.clickComponent(betting.raise);
        else if (own > theirs && own > offer) write.clickComponent(betting.lower);
        else if (own === theirs && !state.agreed) {
          write.clickComponent(betting.accept);
          if (!(await until(sdk, () => read.isInterfaceOpen(confirm.group), ANSWER_TICKS))) return;
          write.clickComponent(confirm.yes);
          state.agreed = own;
          await until(sdk, () => !read.isInterfaceOpen(confirm.group), ANSWER_TICKS);
          return;
        }
        if (state.agreed && own !== state.agreed) state.agreed = null;
        await actions.waitForTicks(1);
      },
    },
    {
      name: "watch the match",
      when: ({ sdk, state }) => state.agreed > 0 && sdk.client.read.isInterfaceOpen(state.facts.match.group),
      async run({ sdk, state, log }) {
        const { read, write } = sdk.client;
        const { match, results } = state.facts;
        const since = read.tick();
        const bet = state.agreed;
        Object.assign(state, { agreed: null, bettingSince: null });
        const said = () => read.getDialog()?.text ?? "";
        const drawn = () => read.getChat({ limit: 20 }).some((line) => line.tick >= since && line.text === results.draw);
        const over = () => said().startsWith(results.won) || said().startsWith(results.lost) || drawn();
        if (!(await until(sdk, over, match.ticks + ANSWER_TICKS))) return void log("The match was called off");
        const won = said().startsWith(results.won);
        state.matches += 1;
        if (won) state.won += 1;
        log(`Match ${state.matches}: ${won ? "won" : drawn() ? "drew" : "lost"} ${number(read.getWidgetText(match.own))} rats to ${number(read.getWidgetText(match.theirs))}, for ${bet} coins`);
        if (read.getDialog()) write.continueDialog();
        await until(sdk, () => { if (read.getDialog()) write.continueDialog(); return !read.getDialog(); }, ANSWER_TICKS);
      },
    },
    {
      name: "done",
      when: ({ params, state }) => params.matches > 0 && state.matches >= params.matches,
      run: ({ state, log }) => {
        log(`Won ${state.won} of ${state.matches}`);
        return "stop";
      },
    },
    {
      name: "take a challenge and tell the cat how",
      when: ({ sdk }) => sdk.client.read.getDialog() !== null,
      async run({ sdk, state }) {
        const { read } = sdk.client;
        const { challenge, tactic } = state.facts;
        state.bettingSince = null;
        await talk(sdk, [challenge.accept, tactic], () => !read.getDialog(), TALK_TICKS);
        state.askedUntil = Math.max(state.askedUntil, read.tick() + ANSWER_TICKS);
      },
    },
    {
      name: "go down to the pit",
      when: ({ sdk, state }) => !inBox(sdk.client.read.getPlayer(), state.facts.room),
      async run({ sdk, state }) {
        const [x, y, z] = state.facts.start;
        const walked = await sdk.client.actions.walkTo(x, y, 2, { z, teleports: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the rat pit: ${walked.message}`);
      },
    },
    {
      name: "put the cat down",
      when: ({ sdk, state }) => !state.catOut && catInBag(sdk, state.facts) !== undefined,
      async run({ sdk, state }) {
        sdk.client.write.dropItem(catInBag(sdk, state.facts).slot);
        state.catOut = await until(sdk, () => !catInBag(sdk, state.facts), ANSWER_TICKS);
      },
    },
    {
      name: "challenge someone",
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        // With no betting screen up, the next one is a new one.
        state.bettingSince = null;
        if (purse(sdk) < state.facts.bet.least) throw new Error("No coins left to bet");
        const tick = read.tick();
        const other = nearest(read.getPlayer(), read.getNearbyPlayers({ radius: ROOM_RADIUS }).filter((player) => inBox(player, state.facts.room)));
        if (!other) state.askAt = null;
        else state.askAt ??= tick + randomInt(...PATIENCE);
        if (!other || tick < Math.max(state.askAt, state.askedUntil)) return void (await actions.waitForTicks(1));
        state.askAt = null;
        write.interactPlayer(other.index, state.facts.challenge.slot);
        // With a cat that cannot be understood there is no talk first: the challenge is just sent.
        await until(sdk, () => read.getDialog() !== null || read.isInterfaceOpen(state.facts.betting.group), ANSWER_TICKS);
        state.askedUntil = read.tick() + UNANSWERED_TICKS;
      },
    },
  ],
};

module.exports = { ratPits };
