// Completion is the client cache's quest status threshold, not the last guide step.
const fs = require("node:fs");
const path = require("node:path");
const server = path.resolve(__dirname, "../../../server");
if (process.argv[2]) process.argv[2] = path.resolve(process.argv[2]);
process.chdir(server);
const { Server } = require(server + "/dist/Server");
Server.installProductionPathResolver();
async function exportProgress() {
  const output = process.argv[2];
  if (!output) throw new Error("Pass the Quest Helper engine directory");
  await require(server + "/dist/game/cache/CachePipeline").CachePipeline.initialize(server);
  const api = require(server + "/dist/plugins/PluginManager").PluginManager.createApi("QuestExport");
  const cache = api.core.CacheDefinitions;
  const plugin = require(server + "/plugins/quests/Quests.plugin");
  if (!api.core.WorldDefinition.isMembersWorld()) throw new Error("Export progress from a members world to include every quest");
  plugin.register(api);
  const registered = new Map(require(server + "/plugins/quests/QuestRuntime").getRegisteredQuests().map(q => [q.key, q]));
  const { contractFor } = require(server + "/plugins/quests/questhelper/Contract.QuestHelper");
  const columns = cache.getDbColumns(0);
  const rows = new Map(cache.getDbTableRows(0).map(row => [row.id, row]));
  const progress = [];
  const dir = path.join(__dirname, "../build/export");
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort()) {
    const { quest, variant, questId, varbit: helperBit, varp: helperVar } = JSON.parse(fs.readFileSync(path.join(dir, file)));
    const def = registered.get(quest);
    const varbit = def ? def.varbitId : helperBit;
    const varp = varbit == null ? def?.varpId ?? helperVar : undefined;
    const contract = contractFor(cache, def?.name);
    const row = rows.get(contract?.rowId ?? questId);
    if (!row || (varbit == null && varp == null)) continue;
    const end = row.int(columns.indexOf("endstate"), NaN);
    const start = row.int(columns.indexOf("unstartedstate"), 0);
    if (!Number.isFinite(end) || end <= start) continue;
    progress.push({quest, variant, questId, varbit, varp, start, end});
  }
  if (!progress.some(g => g.quest === "cooks_assistant" && g.end === 2)) throw new Error("Missing quest table");
  fs.writeFileSync(path.join(output,"progress.json"), "[\n"+progress.map(g=>JSON.stringify(g)).join(",\n")+"\n]\n");
  console.log("Exported", progress.length, "progress mappings");
}
exportProgress().catch(e=>{console.error(e);process.exitCode=1});
