"use strict";

// The Gauntlet, from the portal in Prifddinas to the chest in the lobby: Bryn first, then the maze (GauntletMaze) and the Hunllef
// (Hunllef), run after run. What it is made of is `sdk.data`'s (bossFight("The Gauntlet")).

const Prayers = require("../pvp-fighter/Prayers.BotScripts");
const { NO_JOB, SCENE, apart, ask, due, takeWay, talk } = require("./Rounds.BotScripts");
const { mazeTurn, stock } = require("./GauntletMaze.BotScripts");
const { newFight, fightTurn } = require("./Hunllef.BotScripts");

const ACTIVITY = "The Gauntlet";
/** From the click at the door to the maze: the player's own things are put away first. */
const ENTER_TICKS = 40;
const TALK_TICKS = 60;
const CHEST_TRIES = 4;
const CHEST_TICKS = 12;
const PORTAL_WITHIN = 60;
const BAG = 28;
const DURATION = /challenge duration: /i;
const REFUSED = /You need to complete Song of the Elves/;

const plain = (text) => text.replace(/<[^>]+>/g, "");
const inMaze = ({ sdk, state }) => sdk.client.read.getVarbit(state.facts.varbits.maze) === 1;
const locNamed = (sdk, name, option) => sdk.client.read.findNearbyLoc(name, { radius: SCENE, option });
const lineAfter = (sdk, tick, pattern) => sdk.client.read.getChat({ limit: 30 }).map((line) => ({ ...line, text: plain(line.text) })).find((line) => line.tick >= tick && pattern.test(line.text));

/** Everything about a run it keeps: where the maze lies, and when its time is up. */
function newRun({ sdk, state }) {
  const { read } = sdk.client;
  const { maze } = state.facts;
  const me = read.getPlayer();
  const room = { x: read.getVarbit(maze.x), y: read.getVarbit(maze.y) };
  // Rooms are a round number of tiles, and so is where the maze begins.
  const base = { x: Math.floor((me.x - room.x * maze.room) / maze.room) * maze.room, y: Math.floor((me.y - room.y * maze.room) / maze.room) * maze.room };
  const first = read.getVarbit(maze.start);
  const start = { x: first % maze.size, y: Math.floor(first / maze.size) };
  const origin = { x: base.x + start.x * maze.room + 5, y: base.y + start.y * maze.room + 5 };
  const middle = { x: base.x + maze.middle * maze.room, y: base.y + maze.middle * maze.room };
  return { base, start, origin, arena: { x: middle.x + state.facts.floor.from, y: middle.y + state.facts.floor.from }, startedAt: read.tick(), endsAt: read.tick() + state.mode.prepTicks, job: { ...NO_JOB }, aim: { id: null, since: 0, sign: "" }, shunned: new Map(), fight: null, home: false, ready: false };
}

/** Through the barrier with only what the fight takes. */
function goIn(ctx, run) {
  const { sdk, state } = ctx;
  const { read, write } = sdk.client;
  const { items } = state.mode;
  const spent = new Set([items.sceptre, items.axe, items.pickaxe, items.harpoon, items.pestle, items.rawPaddlefish, items.burntPaddlefish, items.vial]);
  const me = read.getPlayer();
  const barrier = locNamed(sdk, state.facts.barrier.name, state.facts.barrier.option);
  if (!barrier) return write.walk(run.arena.x + 5, run.arena.y - 3, true);
  const junk = read.getInventory({ notes: false }).find(({ id }) => spent.has(id));
  if (junk && read.getInventory().length >= BAG) return write.dropItem(junk.slot);
  if (due(run.job, { tick: read.tick(), name: "barrier", sign: `${me.x},${me.y}`, motion: -1, works: false })) write.interactLoc(barrier.x, barrier.y, barrier.id, state.facts.barrier.option);
}

async function play(ctx) {
  const { sdk, state, log } = ctx;
  const { read, actions } = sdk.client;
  const run = newRun(ctx);
  const context = { facts: state.facts, mode: state.mode, goal: state.goal };
  while (inMaze(ctx)) {
    const fighting = read.getVarbit(state.facts.maze.fighting) === 1;
    if (fighting) {
      if (!run.fight) {
        run.fight = newFight(state.facts);
        const { count, tier } = stock(sdk, state.mode.items);
        log(`To the Hunllef after ${read.tick() - run.startedAt} ticks: armour ${["helm", "body", "legs"].map(tier).join("/")}, bow ${tier("bow")}, staff ${tier("staff")}, ${count(state.mode.items.paddlefish)} fish, ${count(state.mode.items.egniol3)} potions`);
      }
      fightTurn(ctx, run.fight, { facts: state.facts, mode: state.mode, arena: run.arena });
    } else {
      // Once it is ready it goes, whatever it passes on the way.
      run.ready ||= mazeTurn(ctx, run, context) === "ready";
      if (run.ready) goIn(ctx, run);
    }
    await actions.waitForTicks(1);
  }
  state.prayerRefusals = {};
  Prayers.allOff(sdk, state);
  const line = lineAfter(sdk, run.startedAt, DURATION);
  state.runs += 1;
  if (line) state.wins += 1;
  log(line ? `Won: ${line.text}` : "Lost the run");
}

const gauntlet = {
  id: "gauntlet",
  name: "The Gauntlet",
  description: "Prepares in the Gauntlet's maze, fights the Hunllef and takes the reward, run after run.",
  members: true,
  params: {
    runs: { type: "number", default: 0, min: 0, label: "Runs to play (0: until stopped)" },
    armour: { type: "choice", choices: ["basic", "attuned", "perfected"], default: "attuned", label: "The armour to make before the fight" },
    fish: { type: "number", default: 18, min: 0, max: 24, label: "Paddlefish to bring to the fight" },
    potions: { type: "number", default: 2, min: 0, max: 5, label: "Egniol potions to bring to the fight" },
    demis: { type: "boolean", default: true, label: "Fight demi-bosses for perfected weapons" },
  },
  onStart({ sdk, state, params }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    Object.assign(state, {
      facts, mode: facts.run, runs: 0, wins: 0,
      goal: { weapons: ["bow", "staff"], armour: ["basic", "attuned", "perfected"].indexOf(params.armour), fish: params.fish, potions: params.potions, demis: params.demis },
    });
  },
  tasks: [
    { name: "in the maze", when: inMaze, run: play },
    {
      name: "take the reward",
      when: ({ sdk, state }) => sdk.client.read.getVarbit(state.facts.chest.waiting) === 1,
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { chest } = state.facts;
        const loc = locNamed(sdk, chest.name, chest.option);
        if (!loc) throw new Error(`No ${chest.name} in sight`);
        const before = new Map(read.getInventory().map(({ name, count }) => [name, count]));
        const taken = () => read.getVarbit(chest.waiting) === 0;
        // A click while the screen is still coming back from the maze is lost.
        for (let tries = 0; tries < CHEST_TRIES && !taken(); tries++) {
          write.interactLoc(loc.x, loc.y, loc.id, chest.option);
          await actions.waitForCondition(taken, CHEST_TICKS).catch(() => null);
        }
        await actions.waitForTicks(2);
        await actions.dismissBlockingUI();
        if (!taken()) throw new Error("The reward chest stays shut: the bag may be full");
        const got = read.getInventory({ notes: false }).filter(({ name, count }) => count > (before.get(name) ?? 0)).map(({ name, count }) => `${count - (before.get(name) ?? 0)} ${name}`);
        log(`Reward: ${got.join(", ") || "nothing new"}`);
      },
    },
    { name: "done", when: ({ params, state }) => params.runs > 0 && state.runs >= params.runs, run: () => "stop" },
    {
      name: "go in",
      when: ({ sdk, state }) => Boolean(locNamed(sdk, state.facts.door, state.mode.enter)),
      async run(ctx) {
        const { sdk, state } = ctx;
        const { read, write, actions } = sdk.client;
        if (!state.met) {
          await ask(sdk, { npc: state.facts.host.name, option: state.facts.host.option });
          await talk(sdk, [], () => read.getDialog() === null, TALK_TICKS);
          state.met = true;
        }
        const door = locNamed(sdk, state.facts.door, state.mode.enter);
        const tick = read.tick();
        write.interactLoc(door.x, door.y, door.id, state.mode.enter);
        const inside = await actions.waitForCondition(() => inMaze(ctx), ENTER_TICKS).then(() => true, () => false);
        const dialog = read.getDialog()?.text ?? "";
        if (!inside && (REFUSED.test(dialog) || lineAfter(sdk, tick, REFUSED))) throw new Error("The Gauntlet is closed until Song of the Elves is complete");
        await actions.waitForTicks(2);
      },
    },
    {
      name: "to the portal",
      when: () => true,
      async run(ctx) {
        const { sdk, state } = ctx;
        const [x, y, z] = state.facts.portal.at;
        const from = sdk.client.read.getPlayer();
        const arrived = () => apart(sdk.client.read.getPlayer(), { x, y }) > PORTAL_WITHIN && sdk.client.read.getPlayer().z !== from.z || Boolean(locNamed(sdk, state.facts.door, state.mode.enter));
        if (!await takeWay(ctx, { object: state.facts.portal.name, option: state.facts.portal.option, tile: { x, y, z } }, arrived)) throw new Error("Could not get down to the Gauntlet");
      },
    },
  ],
};

module.exports = { gauntlet };
