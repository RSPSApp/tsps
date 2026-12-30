"use strict";

// Intelligence Gathering, played as a player plays it: it reads Shayzien's information board, goes to where the gang is to meet, waits for
// it, beats the gang's boss, takes its papers and hands them to Captain Ginea for a training manual. The board, the places its reports
// mean and the captain are `sdk.data`'s (bossFight("Intelligence Gathering")).

const Supplies = require("../boss-fighter/Supplies.BotScripts");
const { SCENE, apart, ask, nearest, talk } = require("./Rounds.BotScripts");

const ACTIVITY = "Intelligence Gathering";
const TRAVEL_TICKS = 3000;
const TALK_TICKS = 40;
const BOARD_TICKS = 20;
const TICKS_A_MINUTE = 100;
/** The board rounds its minutes. */
const SLACK_TICKS = 2 * TICKS_A_MINUTE;
/** The gang stands within this of the place. */
const AROUND = 15;
/** With the boss down its papers show within so many ticks, or somebody else has them. */
const LOOT_TICKS = 15;
const CLICK_AGAIN = 6;
const EAT_AT = 0.55;
const FOOD_LEFT = 4;
const PROTECTION = "Protect from Melee";
const EXPECTED = /expected to start in (\d+) minutes?/;

const tile = ([x, y, z]) => ({ x, y, z });
const carried = ({ sdk, state }) => sdk.client.read.getInventory({ notes: false }).filter(({ name }) => name === state.facts.document).reduce((sum, { count }) => sum + count, 0);
const manuals = ({ sdk, state }) => sdk.client.read.getInventory({ notes: false }).filter(({ name }) => name === state.facts.pays.with).reduce((sum, { count }) => sum + count, 0);

async function go({ sdk }, place, near, what) {
  const walked = await sdk.client.actions.walkTo(place.x, place.y, near, { z: place.z, teleports: true, charters: true, timeoutTicks: TRAVEL_TICKS });
  if (!walked.success) throw new Error(`Could not reach ${what}: ${walked.message}`);
}

/** A click that is new, or has come to nothing for a while. */
function due({ sdk, state }, key) {
  const tick = sdk.client.read.tick();
  if (state.click === key && tick - state.clickedAt < CLICK_AGAIN) return false;
  Object.assign(state, { click: key, clickedAt: tick });
  return true;
}

/** The meeting the board has just told of: where, and until when it is worth being there. */
function report({ sdk, state }, since) {
  const lines = sdk.client.read.getChat({ limit: 20 }).filter((line) => line.tick >= since).map(({ text }) => text);
  const meeting = state.facts.meetings.find((one) => lines.includes(one.report));
  if (!meeting) return null;
  const minutes = Number(lines.map((line) => EXPECTED.exec(line)?.[1]).find(Boolean) ?? 0);
  return { report: meeting.report, at: tile(meeting.at), until: since + (minutes + state.facts.lastsMinutes) * TICKS_A_MINUTE + SLACK_TICKS, bossSeen: false, goneAt: null };
}

function guard({ sdk }, wanted) {
  const { read, write } = sdk.client;
  if (read.isPrayerActive(PROTECTION) !== wanted && (!wanted || read.getPlayer().prayerPoints > 0)) write.togglePrayer(PROTECTION);
}

/** One tick at the meeting place: the boss first, then its papers; true when there is no more to wait for. */
function atMeeting(ctx) {
  const { sdk, state } = ctx;
  const { read, write } = sdk.client;
  const { gang, document } = state.facts;
  const { meeting } = state;
  const me = read.getPlayer();
  const members = read.getNearbyNpcs({ radius: AROUND }).filter((npc) => npc.hitpoints > 0 && [gang.boss, gang.member].includes(npc.name));
  guard(ctx, members.length > 0);
  if (me.hitpoints < me.maxHitpoints * EAT_AT && Supplies.eat(sdk)) return false;
  const papers = nearest(me, read.getGroundItems({ radius: AROUND }).filter(({ name }) => name === document));
  if (papers) {
    if (due(ctx, "papers")) write.pickup(papers.x, papers.y, papers.id);
    return false;
  }
  const boss = members.find(({ name }) => name === gang.boss);
  if (boss) {
    Object.assign(meeting, { bossSeen: true, goneAt: null });
    if (Supplies.restorePrayer(sdk) || Supplies.boost(sdk, "melee")) return false;
    if ((me.targetIndex !== boss.index || apart(me, boss) > 2) && due(ctx, `boss ${boss.index}`)) write.interactNpc(boss.index, "Attack");
    return false;
  }
  if (meeting.bossSeen) {
    meeting.goneAt ??= read.tick();
    return read.tick() - meeting.goneAt > LOOT_TICKS;
  }
  return read.tick() > meeting.until;
}

const intelligenceGathering = {
  id: "intelligence_gathering",
  name: "Intelligence Gathering",
  description:
    "Hunts Kourend's gangs: reads the information board in Shayzien, waits where they are to meet, beats the gang boss and hands its papers to " +
    "Captain Ginea for a training manual. With `again` it goes on to the next meeting.",
  activity: "intelligence-gathering",
  params: {
    again: { type: "boolean", label: "Go on to the next meeting", default: false },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), pack: Supplies.packed(sdk), meeting: null, last: null, click: null, clickedAt: 0 });
  },
  tasks: [
    {
      name: "hand in",
      when: (ctx) => carried(ctx) > 0,
      async run(ctx) {
        const { sdk, state, params, log } = ctx;
        const { pays } = state.facts;
        guard(ctx, false);
        state.meeting = null;
        await go(ctx, tile(pays.at), 2, pays.npc);
        const before = manuals(ctx);
        await ask(sdk, pays);
        if (!(await talk(sdk, [], () => carried(ctx) === 0, TALK_TICKS))) throw new Error(`${pays.npc} did not take the papers`);
        await sdk.client.actions.dismissBlockingUI();
        log(`Handed in the papers for ${manuals(ctx) - before} ${pays.with.toLowerCase()}`);
        return params.again ? undefined : "stop";
      },
    },
    {
      name: "stock up",
      when: ({ sdk, state }) => !state.meeting && state.pack.length > 0 && Supplies.foodCount(sdk) < FOOD_LEFT,
      async run(ctx) {
        const { sdk, state } = ctx;
        await go(ctx, state.facts.bank, 2, "the bank");
        const short = await Supplies.restock(sdk, state.pack);
        if (short.length) throw new Error(`The bank has no more ${short.join(", ")}`);
      },
    },
    {
      name: "meeting",
      when: ({ state }) => state.meeting !== null,
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const { meeting } = state;
        const me = sdk.client.read.getPlayer();
        // It fights where they stand, but goes back to the place when it has been drawn off.
        if (me.z !== meeting.at.z || apart(me, meeting.at) > AROUND) await go(ctx, meeting.at, 4, "the meeting");
        if (atMeeting(ctx)) {
          log(meeting.bossSeen ? "Somebody else took the papers" : "Nobody came");
          Object.assign(state, { meeting: null });
        }
        await sdk.client.actions.waitForTicks(1);
      },
    },
    {
      name: "board",
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const { read, write, actions } = sdk.client;
        const { board } = state.facts;
        guard(ctx, false);
        await go(ctx, tile(board.at), 2, "the information board");
        const loc = read.findNearbyLoc(board.object, { radius: SCENE, option: board.option });
        if (!loc) throw new Error("The information board is not in sight");
        const since = read.tick();
        write.interactLoc(loc.x, loc.y, loc.id, board.option);
        const calledOver = () => read.getDialog() !== null;
        await actions.waitForCondition(() => report(ctx, since) !== null || calledOver(), BOARD_TICKS).catch(() => null);
        // She wants a word before anyone touches her board: said once, and the board is free from then on.
        if (report(ctx, since) === null && calledOver()) {
          const { pays } = state.facts;
          await actions.dismissBlockingUI();
          await go(ctx, tile(pays.at), 2, pays.npc);
          await ask(sdk, pays);
          await talk(sdk, [], () => !calledOver(), TALK_TICKS);
          return undefined;
        }
        await actions.waitForTicks(1);
        const meeting = report(ctx, since);
        if (!meeting) throw new Error("The board's report says nothing it knows");
        // The one it has just been to: the board names it till its five minutes are over.
        if (meeting.report === state.last && meeting.until - since <= state.facts.lastsMinutes * TICKS_A_MINUTE + SLACK_TICKS) return actions.waitForTicks(TICKS_A_MINUTE / 2);
        Object.assign(state, { meeting, last: meeting.report });
        log(meeting.report);
        return undefined;
      },
    },
  ],
};

module.exports = { intelligenceGathering };
