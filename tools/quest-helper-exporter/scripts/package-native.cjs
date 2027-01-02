// See ../README.md. Evaluate the Hub's actual TypeScript against the pinned Java reference.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { buildSync } = require('../../../client/node_modules/esbuild');
const hub = path.resolve(process.env.TSPS_PLUGINS_ROOT || path.join(__dirname, '../../../../tsps-plugins'));
const dir = path.join(hub, 'plugins/quest-helper/client/engine');
const upstream = path.resolve(process.env.QUEST_HELPER_SOURCE || path.join(__dirname, '../quest-helper-upstream'));
process.chdir(path.resolve(__dirname, '..'));
buildSync({
  stdin: { resolveDir: dir, contents: 'export * from "./Evaluate"; export * from "./Present"; export * from "./Puzzles";' },
  bundle: true, platform: 'node', outfile: path.resolve(__dirname, '../build/engine.cjs'),
});
const { selectStep, supportsCondition, supportsStep, supportsEvents, present } = require('../build/engine.cjs');
const notices = fs.readFileSync('build/notices/UPSTREAM-SOURCE-NOTICES.txt', 'utf8');
const sourceCommit = notices.match(/^Quest Helper source commit ([a-f0-9]{40})/)[1];
const oracle = require('../build/oracle.json');
const baseline = require('../build/export/baseline.json');
const guides = {};
const rejected = {};
let stages = 0, alternateStages = 0;

function assess(g, when, expected) {
  const nodes = g.nodes.slice(0, g.stageNodes);
  if (/"unhandled":|\bfixture\b/i.test(JSON.stringify(nodes))) return 'unsupported callback or type';
  for (const node of nodes) {
    if ((node.kind === 'condition' && !supportsCondition(node)) ||
        (node.kind === 'step' && !supportsStep(node))) return node.type;
  }
  assert.equal(expected.length, g.stages.length, g.variant);
  const snapshot = structuredClone(baseline);
  for (const gate of when ?? []) {
    if (gate.varbit != null) snapshot.varbits[gate.varbit] = gate.value ?? (gate.pass ? gate.min : 0);
    else if (gate.questId != null) snapshot.questStates[gate.questId] = gate.pass ? 'FINISHED' : 'IN_PROGRESS';
    else if (gate.gender != null) snapshot.localPlayer.gender = gate.gender;
    else if (!gate.pass) Object.assign(snapshot.skills[gate.skill], { real: gate.min - 1, boosted: gate.min - 1 });
  }
  snapshot.localPlayer.index = 0;
  const memory = {};
  for (const [i, row] of expected.entries()) {
    assert.equal(g.stages[i][0], row.stage);
    snapshot.tick = i + 2;
    if (g.varbit != null) snapshot.varbits[g.varbit] = row.stage;
    if (g.varp != null) snapshot.varps[g.varp] = row.stage;
    const id = selectStep(g, row.stage, snapshot, memory);
    const result = id == null ? null : present(g, id, {snapshot}, memory);
    if (!result || row.status !== result.status || JSON.stringify(row.text) !== JSON.stringify(result.activeStep.text)) {
      return { stage: row.stage, when, expected: row.text, actual: result?.activeStep.text };
    }
  }
  g.sourceCommit = sourceCommit;
}

function rejection(g) {
  if (!g.stages?.length || (g.varbit == null && g.varp == null)) return 'no numbered stages';
  if (g.quest === 'recipe_for_disaster') return 'dedicated renderer';
  const source = fs.readFileSync(path.join(upstream, 'src/main/java', g.helper.replaceAll('.', '/') + '.java'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\]|\\.)*"|^import .*;/gm, '');
  if (!supportsEvents(g.variant, g) && /\b(?:on[A-Z]\w+|startUp|shutDown|updateQuest)\s*\(/.test(source)) return 'event handler';
  if (!g.when && !supportsEvents(g.variant, g) && g.variant !== 'DEATH_TO_THE_DORGESHUUN' &&
      g.quest !== 'shield_of_arrav' && // Opposite gang completion is handled in Guide.ts.
      /\b(?:client|getClient\(\))\.|\b(?:getVar|getState)\s*\(/.test(source)) return 'dynamic player state';
  const failure = assess(g, g.when, oracle.filter(o => o.variant === g.variant));
  if (failure) return failure;
  for (const profile of g.profiles ?? []) {
    const failure = assess(profile.graph, profile.when, profile.oracle);
    if (failure) return failure;
    delete profile.oracle;
  }
}

for (const route of require('../src/main/resources/catalog.json')) {
  for (const {helperVariant} of route.variants) {
    const g = JSON.parse(fs.readFileSync('build/export/' + helperVariant + '.json'));
    assert.equal(g.quest, route.questKey);
    assert.equal(g.variant, helperVariant);
    const reason = rejection(g);
    if (reason) { rejected[g.variant] = reason; continue; }
    const key = guides[g.quest] ? g.quest + ':' + g.variant : g.quest;
    guides[key] = g;
    stages += g.stages.length;
    alternateStages += (g.profiles?.length ?? 0) * g.stages.length;
  }
}
assert.ok(guides.cooks_assistant);
console.log(Object.keys(guides).length, 'guides matching Java across', stages, 'stages and', alternateStages, 'additional profile checks');
fs.writeFileSync('build/rejected.json', JSON.stringify(rejected, null, 2) + '\n');
assert.deepEqual(Object.entries(rejected).filter(([, reason]) => reason !== 'dedicated renderer'), [],
  'Unported guides. See build/rejected.json before updating the Hub.');
fs.writeFileSync(dir + '/guides.json', '{\n' + Object.entries(guides).map(([k,g]) =>
  JSON.stringify(k) + ':' + JSON.stringify(g)).join(',\n') + '\n}\n');
fs.writeFileSync(dir + '/NOTICE.json', JSON.stringify({
  license: fs.readFileSync('UPSTREAM-LICENSE', 'utf8').split('\n'),
  notices: notices.split('\n'),
}, null, 2) + '\n');
