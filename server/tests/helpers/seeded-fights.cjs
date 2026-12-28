// The bar a boss bot has to clear: the same fight on ten seeds, each won only when the script gets its kill and
// comes out without having died. Used by the boss_fighter tests; run after `yarn build`.
const { scenario } = require("./scenario.cjs");

const SEEDS = 10;

/**
 * The NPC definitions as GameBuilder loads them at boot. scenario.cjs does not: without them an NPC has the cache's
 * levels only, no defence or attack bonuses, attack speed, poison or aggression, and any boss is far too easy.
 */
let definitionsLoaded = false;
function loadNpcDefinitions() {
  if (definitionsLoaded) return;
  definitionsLoaded = true;
  const { NpcDefinitionLoader } = require("../../dist/game/definition/loader/impl/NpcDefinitionLoader");
  new NpcDefinitionLoader().load();
}

/** `{ won, lines }`: how many of the fights were won, and a line on each. */
async function seededFights(t, { params, setup, maxTicks = 1500, seeds = SEEDS }) {
  const lines = [];
  let won = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const s = await scenario(t, { ...setup, seed });
    loadNpcDefinitions();
    const run = await s.runScript("boss_fighter", { skill: "expert", kills: 1, ...params }, { maxTicks });
    const killed = run.logs.some((line) => /Kill 1:/.test(line));
    const died = run.logs.some((line) => /^Died|Died \(/.test(line));
    const win = run.status === "finished" && killed && !died;
    if (win) won += 1;
    lines.push(`seed ${seed}: ${win ? "won" : "lost"} in ${run.ticks} ticks${win ? "" : ` (${run.status}) ${run.logs.slice(-3).join("; ")}`}`);
  }
  return { won, lines };
}

module.exports = { seededFights, loadNpcDefinitions };
