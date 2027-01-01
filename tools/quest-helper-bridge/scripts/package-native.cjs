// Run after exportGraphs, exportOracle and sourceNotices, with the server built.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const dir = path.resolve(__dirname, '../../../server/plugins/quests/questhelper/native');
const { selectStep, supportsCondition } = require(dir + '/Evaluate');
const { present } = require(dir + '/Present');
process.chdir(path.resolve(__dirname, '..'));
const upstream = process.env.QUEST_HELPER_SOURCE || 'quest-helper-upstream';
const notices = fs.readFileSync('build/notices/UPSTREAM-SOURCE-NOTICES.txt', 'utf8');
const sourceCommit = notices.match(/^Quest Helper source commit ([a-f0-9]{40})/)[1];
const oracle = require('../build/oracle.json');
const guides = {};
let stages = 0;
function eligible(g) {
  if (!g.stages?.length || (g.varbit == null && g.varp == null) || g.quest === 'recipe_for_disaster') return false;
  const source = fs.readFileSync(path.join(upstream, 'src/main/java', g.helper.replaceAll('.', '/') + '.java'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  if (/\b(?:client|getClient\(\))\.|\b(?:on[A-Z]\w+|startUp|shutDown|getVar|updateQuest|getState)\s*\(/.test(source)) return false;
  const nodes = g.nodes.slice(0, g.stageNodes);
  // The fixture player name can be captured in dialogue requirements at construction.
  if (/"unhandled":|\bfixture\b/i.test(JSON.stringify(nodes))) return false;
  const snapshot = {
    localPlayer: { x: 3206, y: 3214, plane: 0 }, inventory: [], equipment: [], bank: [],
    widgets: [], objects: [], npcs: [], groundItems: [], hintArrowNpcIndex: -1, varbits: {1850: 3}, varps: {},
  };
  for (const [index,n] of nodes.entries()) {
    if (n.kind === 'condition' && !supportsCondition(n)) return false;
    if (n.kind === 'step' && n.type !== 'steps.ConditionalStep' &&
        !present(g, index, {snapshot})) return false;
    if (n.varbitID != null) snapshot.varbits[n.varbitID] ??= 0;
  }
  const expected = oracle.filter(o => o.variant === g.variant);
  assert.equal(expected.length, g.stages.length);
  const memory = {};
  for (const row of expected) {
    if (g.varbit != null) snapshot.varbits[g.varbit] = row.stage;
    else snapshot.varps[g.varp] = row.stage;
    const id = selectStep(g, row.stage, snapshot, memory);
    const result = id == null ? null : present(g, id, {snapshot}, memory);
    if (!result || row.status !== result.status || JSON.stringify(row.text) !== JSON.stringify(result.activeStep.text)) return false;
  }
  return true;
}
for (const file of fs.readdirSync('build/export').filter(f => f.endsWith('.json')).sort()) {
  const g = JSON.parse(fs.readFileSync('build/export/' + file));
  if (!eligible(g)) continue;
  assert.ok(!guides[g.quest], 'Multiple variants for ' + g.quest);
  g.sourceCommit = sourceCommit;
  guides[g.quest] = g;
  stages += g.stages.length;
}
assert.ok(guides.cooks_assistant);
console.log(Object.keys(guides).length, 'guides matching Java across', stages, 'stages');
fs.writeFileSync(dir + '/guides.json', '{\n' + Object.entries(guides).map(([k,g]) =>
  JSON.stringify(k) + ':' + JSON.stringify(g)).join(',\n') + '\n}\n');
// Browser-host snapshots ship plugin JSON and JavaScript only.
fs.writeFileSync(dir + '/NOTICE.json', JSON.stringify({
  license: fs.readFileSync('UPSTREAM-LICENSE', 'utf8').split('\n'),
  notices: notices.split('\n'),
}, null, 2) + '\n');
