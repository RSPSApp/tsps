"use strict";

// Gnome Ball, played as a player plays it: a ball from the referee, and at once a shot over the ballers' heads at the goal, before one of
// them has it. The goal is as far from the referee as the pitch is long, but beyond eleven tiles distance costs nothing more, and a run
// through ten ballers costs the ball. Where the pitch is and what the score says is `sdk.data`'s (bossFight("Gnome Ball")).

const { ask, inBox, talk, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Gnome Ball";
const TRAVEL_TICKS = 3000;
const TALK_TICKS = 40;
/** From the throw to the ball going in or wide. */
const SHOT_TICKS = 16;
/** A tackle takes one: it rests before it takes another ball with so few left. */
const SAFE_HITPOINTS = 3;
const FRUITLESS = 8;
/** Questions it answers on its way, and how long nothing is said once one is done with. */
const ASKED = 3;
const SILENT_TICKS = 6;

const holds = (sdk, { ball }) => sdk.client.read.getEquipment().some(({ name }) => name === ball);
const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);

const gnomeBall = {
  id: "gnome_ball",
  name: "Gnome Ball",
  description: "Plays Gnome Ball in the Tree Gnome Stronghold: a ball from the referee and a shot at the goal, five goals to a game.",
  members: true,
  params: {
    games: { type: "number", label: "Games to win (0 = until stopped)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), games: 0, shots: 0, goals: 0, failed: 0, asked: 0 });
  },
  tasks: [
    {
      name: "done",
      when: ({ params, state }) => params.games > 0 && state.games >= params.games,
      run: () => "stop",
    },
    {
      name: "go to the pitch",
      when: ({ sdk, state }) => !inBox(sdk.client.read.getPlayer(), state.facts.pitch),
      async run({ sdk, state }) {
        const [x, y, z] = state.facts.start;
        const walked = await sdk.client.actions.walkTo(x, y, 1, { z, teleports: true, stopOnQuestion: true, timeoutTicks: TRAVEL_TICKS });
        if (walked.reason === "dialogue" && ++state.asked <= ASKED) {
          // Femi, at the gate: once helped, the way in is open.
          let quiet = 0;
          await talk(sdk, [state.facts.femi], () => (quiet = sdk.client.read.getDialog() ? 0 : quiet + 1) > SILENT_TICKS, TALK_TICKS);
          return;
        }
        if (!walked.success) throw new Error(`Could not reach the pitch: ${walked.message}`);
      },
    },
    {
      name: "shoot",
      when: ({ sdk, state }) => holds(sdk, state.facts),
      async run({ sdk, state, log }) {
        const { read, write } = sdk.client;
        const { goal, score } = state.facts;
        const loc = read.findNearbyLoc(goal.object, { option: goal.option, radius: SCENE });
        if (!loc) throw new Error(`No ${goal.object} in sight`);
        const before = read.getVarbit(score.varbit);
        write.interactLoc(loc.x, loc.y, loc.id, goal.option);
        if (!(await until(sdk, () => !holds(sdk, state.facts), SHOT_TICKS))) return;
        state.shots += 1;
        if (!(await until(sdk, () => read.getVarbit(score.varbit) !== before, SHOT_TICKS))) return;
        state.goals += 1;
        // The board goes back to nothing with the last goal of a game.
        if (read.getVarbit(score.varbit) === 0) log(`Won game ${++state.games}: ${state.goals} goals of ${state.shots} shots`);
      },
    },
    {
      name: "get its breath back",
      when: ({ sdk }) => sdk.client.read.getPlayer().hitpoints <= SAFE_HITPOINTS,
      run: ({ sdk }) => sdk.client.actions.waitForTicks(10).then(() => undefined),
    },
    {
      name: "ask for a ball",
      async run({ sdk, state }) {
        await ask(sdk, state.facts.referee);
        if (await talk(sdk, state.facts.answers, () => holds(sdk, state.facts), TALK_TICKS)) state.failed = 0;
        else if (++state.failed > FRUITLESS) throw new Error(`The ${state.facts.referee.npc} gives no ball`);
      },
    },
  ],
};

module.exports = { gnomeBall };
