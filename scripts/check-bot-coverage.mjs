// Checks docs/bot-coverage.json: which bosses, minigames and raids a bot can play. Run: node scripts/check-bot-coverage.mjs
// It fails when an item of the progress inventory has no row, or a row claims more than it shows.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, ROOT), 'utf8'));
const CATEGORIES = ['Bosses', 'Minigames', 'Raids'];
const STATUSES = ['todo', 'doing', 'done', 'blocked'];
const APPROACHES = 3;

const text = (value) => typeof value === 'string' && value.trim().length > 0;

/** Every problem with the ledger, given the inventory's "Category/Name" keys and a check for files. */
export function problemsOf(ledger, inventory, exists) {
  const problems = [];
  const covered = new Map();
  const ids = new Set();
  for (const row of ledger.items) {
    const say = (problem) => problems.push(`${row.id}: ${problem}`);
    if (ids.has(row.id)) say('id used twice');
    ids.add(row.id);
    if (!STATUSES.includes(row.status)) say(`unknown status ${row.status}`);
    if (!row.covers?.length) say('covers no item');
    for (const key of row.covers ?? []) {
      if (!inventory.includes(key)) say(`${key} is not in the inventory`);
      if (covered.has(key)) say(`${key} is already covered by ${covered.get(key)}`);
      covered.set(key, row.id);
    }
    if (row.status === 'done') {
      for (const field of ['plans', 'tests']) {
        if (!row[field]?.length) say(`done without ${field}`);
        for (const path of row[field] ?? []) if (!exists(path)) say(`${path} does not exist`);
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.live?.date ?? '') || !text(row.live?.result)) say('done without a recorded live run (live.date, live.result)');
    }
    if (row.status === 'blocked') {
      if (!text(row.blocked?.evidence)) say('blocked without evidence');
      if (!text(row.blocked?.unblock)) say('blocked without what would unblock it');
      if (!row.blocked?.contentMissing && !(row.blocked?.tried?.length >= APPROACHES)) say(`blocked before ${APPROACHES} approaches were tried`);
    }
  }
  for (const key of inventory) if (!covered.has(key)) problems.push(`${key}: no row`);
  return problems;
}

export function inventoryOf(progress) {
  return progress.categories.filter(({ name }) => CATEGORIES.includes(name))
    .flatMap(({ name, items }) => items.map((item) => `${name}/${item.name}`));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ledger = read('docs/bot-coverage.json');
  const problems = problemsOf(ledger, inventoryOf(read('docs/progress/osrs-progress.json')), (path) => existsSync(new URL(path, ROOT)));
  const counts = STATUSES.map((status) => `${ledger.items.filter((row) => row.status === status).length} ${status}`);
  console.log(`Bot coverage: ${ledger.items.length} rows: ${counts.join(', ')}`);
  for (const problem of problems) console.error(`  ${problem}`);
  console.log(problems.length ? `${problems.length} problem(s)` : 'Ledger is valid');
  process.exit(problems.length ? 1 : 0);
}
