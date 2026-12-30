// The bar a boss bot has to clear: the same fight on ten seeds, each won only when the script gets its kill and
// comes out without having died. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { scenario, boot } = require("./scenario.cjs");
const { applySetup } = require("../../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../../plugins/player-sdk/plan/Plan.PlayerSdk");

const SEEDS = 10;
/** How far around the boss the world is filled as the spawn table fills it: what else is there is part of the fight. */
const POPULATED_TILES = 25;
const PEOPLE_TILES = 6;
/** Some bosses are brought back by their own plugin (the Kraken 10 to 14 ticks after its death): long enough for that to land. */
const SETTLE_TICKS = 20;

let spawnTable = null;
function spawns() {
  if (!spawnTable) {
    const table = require("../../data/definitions/npc-spawns.json");
    spawnTable = Array.isArray(table) ? table : Object.values(table).flat();
  }
  return spawnTable;
}

const spawnsNear = (at, tiles) => spawns().filter(({ x, y, level = 0 }) => level === (at.level ?? 0)
  && Math.max(Math.abs(x - at.x), Math.abs(y - at.y)) <= tiles);

/** What stands around the boss; of one with several lairs, around the one at `lair`. */
function spawnsAround(id, lair) {
  const boss = spawns().find((spawn) => spawn.id === id && (!lair || (spawn.x === lair[0] && spawn.y === lair[1])));
  if (!boss) throw new Error(`NPC ${id} is not in npc-spawns.json`);
  return spawnsNear(boss, POPULATED_TILES);
}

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

/**
 * A player set up as the default plan sets up a new bot with these parameters, and, for a boss of the spawn table
 * (`boss`, its NPC id), that boss and every NPC that stands around it. `passes` are places on the way whose people it
 * needs (a banker, a ship's captain): those of the spawn table stand there. `world` sets up what the server itself starts
 * (a world boss's cycle), before the player is there.
 */
async function bossScenario(t, { at, seed, params, boss, respawns = true, passes = [], world, lair, squad = [] }) {
  const core = await boot();
  world?.(core);
  const clear = clearsAfter(core);
  const s = await scenario(t, { at, seed });
  loadNpcDefinitions();
  const PM = s.core.PluginManager;
  for (const part of Plan.expandSetup({ script: "boss_fighter", params })) applySetup(s.player, part, s.core);
  // The end of a login, which comes after the setup (Host.Bots.js): the quests send what they keep of the player, over a varbit set by hand.
  PM.emitCustomEvent("player:bootstrap-complete", { player: s.player, username: s.player.getUsername(), ownAccount: true });
  const people = passes.flatMap(([x, y]) => spawnsNear({ x, y }, PEOPLE_TILES));
  const spawned = [...(boss === undefined ? [] : spawnsAround(boss, lair)), ...people].map(({ id, x, y, level = 0, wanderRadius = 5 }) =>
    PM.spawnNpc({ id, x, y, z: level, wanderRadius: id === boss ? 0 : wanderRadius }, "BossScenario"));
  // Without this a boss killed in one fight comes back in the next one's world.
  if (!respawns) for (const npc of spawned.filter((npc) => npc.getId() === boss || squad.includes(npc.getId()))) npc.__skipDefaultRespawn = true;
  t.after(clear);
  return { ...s, spawned, clear };
}

function npcsOf({ World }) {
  const all = [];
  World.getNpcs().forEach((npc) => { if (npc) all.push(npc); });
  return all;
}

/**
 * Puts the world back as it is now: everything a fight brings into it goes, a boss's minions, what its plugin brings back
 * later and the loot on the floor too. What is left over would be in the next fight.
 */
function clearsAfter({ World, ...core }) {
  const npcs = new Set(npcsOf({ World }));
  const items = new Set(World.getItems());
  let cleared = false;
  return () => {
    if (cleared) return;
    cleared = true;
    for (let tick = 0; tick < SETTLE_TICKS; tick++) World.process();
    for (const npc of npcsOf({ World })) if (!npcs.has(npc)) World.getNpcs().remove(npc);
    for (const item of [...World.getItems()]) if (!items.has(item)) core.ItemOnGroundManager.deregister(item);
  };
}

/** `{ won, lines }`: how many of the fights were won, and a line on each. */
async function seededFights(t, { params, maxTicks = 1500, seeds = SEEDS, ...setup }) {
  const lines = [];
  let won = 0;
  const asked = { skill: "expert", kills: 1, ...params };
  for (let seed = 1; seed <= seeds; seed++) {
    const s = await bossScenario(t, { ...setup, seed, params: asked, respawns: false });
    const run = await s.runScript("boss_fighter", asked, { maxTicks });
    s.clear();
    const killed = run.logs.some((line) => line.startsWith(`Kill ${asked.kills}:`));
    const died = run.logs.some((line) => /^Died|Died \(/.test(line));
    const win = run.status === "finished" && killed && !died;
    if (win) won += 1;
    lines.push(`seed ${seed}: ${win ? "won" : "lost"} in ${run.ticks} ticks${win ? "" : ` (${run.status} ${run.error ?? ""}) ${run.logs.slice(-3).join("; ")} at ${JSON.stringify(s.sdk.client.read.getPlayer(), ["x", "y", "z", "hitpoints"])}`}`);
  }
  return { won, lines };
}

/**
 * The same with a team: so many players, each set up as the default plan does and each playing its own script. Won when the
 * boss is dead and none of them died; one may have gone for supplies by then.
 */
async function teamFights(t, { team, params, maxTicks = 1500, seeds = SEEDS, raid = false, ...setup }) {
  const lines = [];
  let won = 0;
  const asked = { skill: "expert", kills: 1, ...params };
  for (let seed = 1; seed <= seeds; seed++) {
    const first = await bossScenario(t, { ...setup, seed, params: asked, respawns: false });
    const others = [];
    for (let n = 1; n < team; n++) others.push(await bossScenario(t, { ...setup, boss: undefined, seed, params: asked }));
    const runs = others.map((s) => s.startScript("boss_fighter", asked));
    let died = 0;
    const down = new Set();
    const run = await first.runScript("boss_fighter", asked, {
      maxTicks, team: runs, together: true,
      until: () => {
        for (const s of [first, ...others]) if (s.player.getHitpoints() <= 0 && !down.has(s)) { down.add(s); died += 1; }
        return false;
      },
    });
    const summaries = [run, ...(await Promise.all(runs.map((other) => other.done)))];
    const logs = summaries.map((summary) => summary.logs);
    first.clear();
    // Whoever is done would stand about in the next fight's world.
    for (const s of [first, ...others]) s.leaveWorld();
    const kills = logs.filter((log) => log.some((line) => line.startsWith("Kill 1:"))).length;
    // In a raid whoever falls is back for the next room: it is won when all have cleared its last, emptied their chest and left, each script done by itself.
    const win = raid ? kills === team && summaries.every(({ status }) => status === "finished") : kills > 0 && died === 0;
    if (win) won += 1;
    lines.push(`seed ${seed}: ${win ? "won" : "lost"} in ${run.ticks} ticks, ${kills} of ${team} saw the kill, ${died} died${win ? "" : `: ${logs.map((log) => log.slice(-2).join("; ")).join(" | ")}`}`);
  }
  return { won, lines };
}

module.exports = { bossScenario, seededFights, teamFights, loadNpcDefinitions };
