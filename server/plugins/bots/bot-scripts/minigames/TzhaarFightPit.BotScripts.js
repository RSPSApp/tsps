"use strict";

// The TzHaar Fight Pit, played as a player plays it: it waits in the waiting room for others, fights whoever is on it or stands nearest on the
// PvP engine until one is left, walks back out when that is itself (the TokKul is handed over there), and fetches food from the bank between
// rounds. The rooms, doors and foe count are `sdk.data`'s (bossFight("TzHaar Fight Pit")).

const M = require("./Minigame.BotScripts");
const { inBox, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "TzHaar Fight Pit";
/** Fewer bites than this and it goes to the bank before the next round. */
const FOOD_WANTED = 8;
/** Pack slots it leaves empty: for what it takes off when it switches gear. */
const SPARE_SLOTS = 2;
const PACK_SLOTS = 28;
const BANK_REACH = 3;
const TRAVEL_TICKS = 3000;
/** Ticks before it clicks a door again. */
const CLICK_EVERY = 4;
const ENGAGE_DISTANCE = 12;
const CHASE_STEP = 20;

const tileOf = ([x, y, z]) => ({ x, y, z });
const foodCount = (sdk) => sdk.client.read.getInventory({ notes: false }).filter(({ id }) => sdk.data.server.isFood(id)).length;

function pass(ctx, door) {
  const now = ctx.sdk.client.read.tick();
  const { memo } = ctx.minigame;
  if (now < (memo.clickAt ?? 0)) return { do: "wait" };
  const [x, y] = door.tile;
  const loc = ctx.sdk.client.read.getNearbyLocs({ radius: SCENE }).find((near) => near.name === door.object && near.x === x && near.y === y);
  if (!loc) return { do: "wait" };
  memo.clickAt = now + CLICK_EVERY;
  return { do: "object", id: loc.id, x, y, z: 0, option: door.option };
}

/** To the bank and the most filling food it holds, as much as the pack has room for. One errand: a walk still under way would close the bank. */
async function fetchFood(ctx) {
  const { sdk, log } = ctx;
  const { read, actions } = sdk.client;
  const { bank } = ctx.state.facts;
  const walked = await actions.walkTo(bank.x, bank.y, BANK_REACH, { z: bank.z, timeoutTicks: TRAVEL_TICKS });
  if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
  const opened = await actions.openBank();
  if (!opened.success) throw new Error(`Could not bank: ${opened.message}`);
  const heal = ({ id }) => Number(sdk.data.server.foodBite(id)?.food?.heal ?? 0);
  const [food] = read.getBankItems().filter(({ id }) => sdk.data.server.isFood(id)).sort((a, b) => heal(b) - heal(a));
  const room = PACK_SLOTS - read.getInventory().length - SPARE_SLOTS;
  if (food && room > 0) await actions.withdrawItem(food.name, Math.min(room, food.count));
  await actions.closeBank();
  // Gear to switch to may leave room for less than it wants: it comes back when it has eaten that.
  ctx.state.minigame.memo.wanted = food ? Math.min(FOOD_WANTED, foodCount(sdk)) : 0;
  if (!food) log("Its bank is out of food: it fights on with what it has");
}

/** Who to fight: its opponent, else the nearest one standing in the pit. */
function foeOf(ctx, pit) {
  const { sdk } = ctx;
  const { read } = sdk.client;
  const self = read.self();
  const here = read.location(self);
  const inPit = (mob) => read.isPlayer(mob) && inBox(read.location(mob), pit);
  const current = M.fightingWith(sdk, self);
  if (current && inPit(current)) return current;
  const distance = (mob) => M.tileDistance(here, read.location(mob));
  return M.playersAround(sdk, self).filter(inPit).sort((a, b) => distance(a) - distance(b))[0] ?? null;
}

function ended(ctx, won) {
  const { state, params, log } = ctx;
  state.fighting = false;
  state.rounds++;
  state.wins += Number(won);
  log(`Round ${state.rounds}: ${won ? "won" : "lost"}, ${state.wins} won in all`);
  return params.rounds > 0 && state.rounds >= params.rounds;
}

function play(ctx) {
  const { sdk, state, params } = ctx;
  const { read } = sdk.client;
  const { facts } = state;
  const { memo } = ctx.minigame;
  const self = read.self();
  if (read.healthRatio(self) <= 0 || read.dying(self)) return { do: "wait" };
  const here = read.location(self);
  if (memo.banking) {
    if (memo.failed) throw memo.failed;
    return { do: "wait" };
  }
  if (inBox(here, facts.pit)) {
    if (read.getVarp(facts.foesVarp) > 0) {
      state.fighting = true;
      const foe = foeOf(ctx, facts.pit);
      if (!foe) {
        // The pit is wider than its view: towards the middle, where the others come by.
        const middle = { x: Math.round((facts.pit.minX + facts.pit.maxX) / 2), y: Math.round((facts.pit.minY + facts.pit.maxY) / 2) };
        return M.tileDistance(here, middle) > 3 ? { do: "travel", ...middle, z: 0, tolerance: 3 } : { do: "wait" };
      }
      const at = read.location(foe);
      if (M.tileDistance(here, at) > ENGAGE_DISTANCE) return M.stepToward(here, at, CHASE_STEP);
      return { do: "fight", target: foe };
    }
    if (state.fighting) ended(ctx, true);
    if (M.answerDialog(sdk)) return { do: "wait" };
    return pass(ctx, facts.doors.pit);
  }
  if (state.fighting) ended(ctx, false);
  const waiting = inBox(here, facts.waiting);
  if (M.answerDialog(sdk)) return { do: "wait" };
  if (params.rounds > 0 && state.rounds >= params.rounds) return "stop";
  if (foodCount(sdk) < (memo.wanted ?? FOOD_WANTED)) {
    if (waiting) return pass(ctx, facts.doors.city);
    memo.banking = fetchFood(ctx).then(() => { memo.banking = null; }, (error) => { memo.failed = error; });
    return { do: "wait" };
  }
  if (waiting) return { do: "wait" };
  const outside = tileOf(facts.outside);
  if (M.tileDistance(here, outside) > 3 || here.z !== outside.z) return { do: "travel", ...outside, tolerance: 2 };
  return pass(ctx, facts.doors.city);
}

const tzhaarFightPit = M.defineMinigameScript({
  id: "tzhaar_fight_pit",
  name: "TzHaar Fight Pit",
  description: "Fights in the TzHaar Fight Pit until one is left, round after round, with food from the bank in between. A round takes two players.",
  activity: "tzhaar-fight-pit",
  params: {
    tier: { type: "choice", label: "Tier", choices: ["any", "novice", "intermediate", "veteran"], default: "any" },
    rounds: { type: "number", label: "Rounds (0 = forever)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), rounds: 0, wins: 0, fighting: false });
  },
  play,
});

module.exports = { tzhaarFightPit };
