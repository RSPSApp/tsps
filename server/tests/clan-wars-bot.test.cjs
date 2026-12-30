// The Clan Wars bot (plugins/bots/bot-scripts/minigames/ClanWars.BotScripts.js) in the real hall: captains open their chat-channels, call for
// fighters, challenge each other and agree terms; both teams take the portal and fight to the last one standing. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { rows, variables } = require("../plugins/bots/plans/clan-wars.json");

const SCRIPT = "clan_wars";
/** Gathering, the two minutes behind the wall and a long battle. */
const BATTLE_TICKS = 1500;

before(boot);

async function enlist(t, params, seed) {
  const s = await scenario(t, { at: [3126 + (seed % 6), 3612 + (seed % 3), 0], seed });
  return { s, params: s.deploy(SCRIPT, params) };
}

async function war(t, battles) {
  const fighters = variables.fighters.default;
  const members = [];
  for (const { count, params } of rows) {
    const filled = { ...params, again: battles > 1, ...(params.size ? { size: fighters } : {}) };
    for (let n = 0; n < (count === "$fighters" ? fighters : count); n++) members.push(await enlist(t, filled, members.length + 1));
  }
  const bystander = await scenario(t, { at: [3140, 3610, 0], seed: 99 });
  const runs = members.map(({ s, params }) => s.startScript(SCRIPT, params));
  const ended = (run) => run.logs.filter(({ line }) => /^Battle \d/.test(line)).map(({ line }) => line);
  const run = await bystander.run(async (sdk) => { for (;;) await sdk.client.actions.waitForTicks(1); }, {
    maxTicks: BATTLE_TICKS * battles, team: runs, until: () => runs.every((each) => ended(each).length >= battles),
  });
  t.diagnostic(`${run.ticks} ticks; ${runs.map((each) => ended(each).join("; ")).join(" | ")}`);
  assert.deepEqual(runs.filter((each) => each.status === "failed").map((each) => each.error), []);
  return runs.map(ended);
}

test("two teams of five agree a battle and fight it to its end: one side wins, the other falls", async (t) => {
  const ends = (await war(t, 1)).map(([line]) => line);
  const won = ends.filter((line) => /Your team won the battle\.$/.test(line)).length;
  const lost = ends.filter((line) => /^Battle 1, fell: Your team lost the battle\.$/.test(line)).length;
  assert.deepEqual([won, lost], [5, 5], ends.join(" | "));
});

test("with `again` the same teams agree a second battle", async (t) => {
  for (const [, second] of await war(t, 2)) assert.match(second, /^Battle 2/);
});

test("a fighter joins whoever called last, and drops a captain whose channel is not there until they call again", () => {
  const { listen, enlist } = require("../plugins/bots/bot-scripts/minigames/ClanWars.BotScripts")._test;
  let said = [];
  const joined = [];
  const sdk = {
    data: { server: { bossFight: () => ({ challenge: { received: "wishes to challenge" }, agreed: "agreed" }) } },
    client: {
      read: { getNewChat: () => said.splice(0), getChatChannel: () => null },
      write: { friendsChatAction: ({ name }) => joined.push(name) },
    },
  };
  const ctx = { sdk, params: { team: 1 }, minigame: { memo: {} } };
  let nowMs = 0;
  let serial = 0;
  const turn = (...lines) => {
    nowMs += 5000;
    said = lines.map((line) => ({ serial: ++serial, ...line }));
    listen(ctx, nowMs);
    enlist(ctx, nowMs);
    return joined.at(-1);
  };
  const call = (from, team = 1) => ({ type: "public", from, text: `Clan Wars team ${team}: join my chat-channel` });
  assert.equal(turn(call("Old")), "Old");
  assert.equal(turn(call("New")), "New");
  assert.equal(turn(call("Other", 2)), "New");
  assert.equal(turn({ type: "game", text: "The channel you tried to join does not exist." }), "Old");
  const before = joined.length;
  turn({ type: "game", text: "This chat-channel is currently full." });
  assert.equal(joined.length, before, "nobody left to join");
  assert.equal(turn(call("New")), "New");
  assert.equal(turn(call("Early"), call("Late")), "Late", "of calls read together the last one counts");
  // Whatever a channel turns it away with, it goes to the captain before.
  for (const text of ["You are not allowed to join this user's chat-channel.", "You are temporarily banned from this chat-channel.", "You do not have a high enough rank to join this chat-channel.", "This chat-channel is currently full."]) {
    assert.equal(turn(call("First"), call("Shut")), "Shut");
    assert.equal(turn({ type: "game", text }), "First", text);
  }
});
