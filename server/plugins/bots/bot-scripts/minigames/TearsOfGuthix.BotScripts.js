"use strict";

// The Tears of Guthix, played as a player plays them: it tells Juna a story with both hands free, catches the blue tears, goes to the
// next blue stream the moment its own moves on, to the one that will run longest, and drinks. A visit is once a week: it stops there.
// Where things are and what the streams look like is `sdk.data`'s (bossFight("Tears of Guthix")).

const { apart, inBox, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Tears of Guthix";
const TRIES = 5;
const ENTER_TICKS = 40;
const DRINK_TICKS = 30;
/** The slots of what is held: a weapon and a shield. */
const HELD_SLOTS = Object.freeze([3, 5]);
/** Ticks lost between two walls on top of the walk: leaning back, and forward again. */
const LEAN_TICKS = 3;

/** Where the blue streams run, each with the tick it was first seen there. */
function watch(state, { wall, streams }, locs, tick) {
  const blue = new Map();
  for (const [x, y] of wall.tiles) {
    if (!locs.some((loc) => loc.x === x && loc.y === y && streams.blue.includes(loc.id))) continue;
    const key = `${x},${y}`;
    blue.set(key, { x, y, since: state.blue.get(key)?.since ?? tick });
  }
  state.blue = blue;
  return [...blue.values()];
}

/** The stream to stand at: the one that gives most before it moves on, the walk taken off; null when none is worth it. */
function choose(blue, me, at, tick, { ticks }) {
  const left = (stream) => ticks - (tick - stream.since) - (at === `${stream.x},${stream.y}` ? 0 : apart(me, stream) + LEAN_TICKS);
  const best = [...blue].sort((a, b) => left(b) - left(a) || apart(me, a) - apart(me, b))[0];
  if (!best) return null;
  // It does not leave a stream that still runs for one that gives little more.
  const own = blue.find((stream) => at === `${stream.x},${stream.y}`);
  return own ?? best;
}

const tearsOfGuthix = {
  id: "tears_of_guthix",
  name: "Tears of Guthix",
  description: "Collects the Tears of Guthix once: tells Juna a story, catches the blue tears until time is up and drinks them.",
  members: true,
  params: {},
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), blue: new Map(), at: null, visited: false, tears: 0, tries: 0 });
  },
  tasks: [
    {
      name: "collect",
      when: ({ sdk, state }) => inBox(sdk.client.read.getPlayer(), state.facts.cave) && sdk.client.read.getVarbit(state.facts.varbits.countdown) > 0,
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { facts } = state;
        state.visited = true;
        const me = read.getPlayer();
        const locs = read.getNearbyLocs({ radius: SCENE });
        const stream = choose(watch(state, facts, locs, read.tick()), me, state.at, read.tick(), facts.streams);
        state.tears = Math.max(state.tears, read.getVarbit(facts.varbits.tears));
        if (stream && state.at !== `${stream.x},${stream.y}`) {
          const wall = locs.find((loc) => loc.name === facts.wall.object && apart(loc, stream) === 0);
          if (wall) {
            write.interactLoc(wall.x, wall.y, wall.id, facts.wall.option);
            state.at = `${stream.x},${stream.y}`;
          }
        }
        await actions.waitForTicks(1);
      },
    },
    {
      name: "drink",
      when: ({ state }) => state.visited,
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        await actions.waitForCondition(() => !inBox(read.getPlayer(), state.facts.cave), DRINK_TICKS).catch(() => null);
        await actions.waitForTicks(DRINK_TICKS / 2);
        await actions.dismissBlockingUI();
        log(`Drank ${state.tears} tears`);
        return "stop";
      },
    },
    {
      name: "free both hands",
      when: ({ sdk }) => sdk.client.read.getEquipment().some(({ slot }) => HELD_SLOTS.includes(slot)),
      async run({ sdk }) {
        const { read, actions } = sdk.client;
        const held = read.getEquipment().find(({ slot }) => HELD_SLOTS.includes(slot));
        const freed = await actions.unequipItem(held.name);
        if (!freed.success) throw new Error(`Could not take off the ${held.name}: ${freed.message}`);
      },
    },
    {
      name: "ask Juna",
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { entrance, varbits, refusals, cave } = state.facts;
        const { x, y, z } = entrance.tile;
        const walked = await actions.walkTo(x, y, 2, { z });
        if (!walked.success) throw new Error(`Could not reach Juna: ${walked.message}`);
        const heard = read.getChat({ limit: 1 })[0]?.serial ?? -1;
        const juna = read.findNearbyLoc(/juna/i, { option: entrance.option });
        if (juna) write.interactLoc(juna.x, juna.y, juna.id, entrance.option);
        for (let waited = 0; waited < ENTER_TICKS; waited++) {
          await actions.waitForTicks(1);
          if (inBox(read.getPlayer(), cave) && read.getVarbit(varbits.countdown) > 0) return undefined;
          const dialog = read.getDialog();
          const told = [dialog?.text ?? "", ...read.getChat({ limit: 5 }).filter(({ serial }) => serial > heard).map(({ text }) => text)];
          if (dialog) write.continueDialog();
          if (told.some((text) => refusals.some((refusal) => text.includes(refusal)))) {
            await actions.dismissBlockingUI();
            log("Juna wants to wait for new stories");
            return "stop";
          }
        }
        state.tries += 1;
        if (state.tries >= TRIES) throw new Error("Juna does not let it in");
        return undefined;
      },
    },
  ],
};

module.exports = { tearsOfGuthix, _test: { choose, watch } };
