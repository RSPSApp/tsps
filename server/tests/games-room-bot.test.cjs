// The Games Room bot (plugins/bots/bot-scripts/minigames/GamesRoom.BotScripts.js) at the real tables: two of them, each on its own script,
// challenge each other and play Runesquares out. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const Spawn = require("../plugins/bots/Spawn.Bots");
const { gridOf, choose } = require("../plugins/bots/bot-scripts/minigames/GamesRoom.BotScripts");

const SCRIPT = "games_room";
const CASTLE = [2899, 3550, 0];
const SEEDS = 4;

before(() => boot());

for (let seed = 1; seed <= SEEDS; seed++) {
  test(`two bots walk in and play two games out: seed ${seed}`, async (t) => {
    const first = await scenario(t, { at: CASTLE, seed });
    const second = await scenario(t, { at: CASTLE, seed });
    const other = second.startScript(SCRIPT, { games: 2 });
    const run = await first.runScript(SCRIPT, { games: 2 }, { maxTicks: 6000, team: [other] });
    t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks; ${run.logs.join("; ")} ${run.error ?? ""}`);
    assert.equal(run.status, "finished", run.error);
    const games = run.logs.filter((line) => line.startsWith("Game "));
    assert.equal(games.length, 2);
    for (const line of games) {
      const [, one, two] = /Squares: (\d+) - (\d+)$/.exec(line) ?? assert.fail(line);
      assert.equal(Number(one) + Number(two), 64, line);
    }
  });
}

test("a bot can be challenged only while its script answers", async (t) => {
  const s = await scenario(t, { at: CASTLE });
  const asks = () => { const query = { player: s.player, canAnswer: true }; Spawn.answerForBot(query); return query.canAnswer; };
  assert.equal(asks(), false);
  await s.runScript(SCRIPT, {}, { maxTicks: 3, until: () => asks() }).then((run) => assert.equal(run.reached, true));
  await s.runScript("gnome_ball", {}, { maxTicks: 3, until: () => { assert.equal(asks(), false); return true; } });
});

test("it closes a square when it can, gives none away while it can help it, and then the fewest", () => {
  const grid = gridOf({ rows: 8, columns: 8 });
  assert.equal(grid.edges.length, 112);
  assert.deepEqual([grid.squares[0].length, grid.squares[1].length, grid.squares[9].length], [2, 3, 4]);
  const first = (list) => list[0];
  const none = Array(112).fill(false);
  // A corner has two sides from the start: either of the others gives it away.
  for (let seen = 0; seen < 50; seen++) assert.ok(!grid.squares[0].includes(choose(grid, none)));
  const [one, last] = grid.squares[0];
  assert.equal(choose(grid, none.map((_, edge) => edge === one)), last);
  // All drawn but the edges of one corner and of a row of three squares: the corner costs one.
  const drawn = none.map((_, edge) => !grid.squares[0].includes(edge) && ![62 - 6 + 7 * 3, 57 + 7 * 3].includes(edge));
  assert.ok(grid.squares[0].includes(choose(grid, drawn, first)));
});
