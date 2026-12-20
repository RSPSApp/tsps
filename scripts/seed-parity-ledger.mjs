import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function slugifyAspectId(text, index) {
  const slug = String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || `task-${index + 1}`;
}

const NON_CAPTURABLE_CORE_ITEMS = new Set([
  'World tick & lifecycle',
  'Accounts & sessions',
  'Save persistence',
  'Plugin runtime',
]);

const ENDED_LEAGUES_RE = /^Leagues\s+(?:I|II|III|IV|V)\b/i;

export function inferTargetMode(category, itemName) {
  if (category === 'Leagues') return 'leagues';
  if (/^deadman mode$/i.test(itemName)) return 'deadman';
  if (/^pvp worlds$/i.test(itemName)) return 'pvp';
  if (/^free-to-play worlds$/i.test(itemName)) return 'f2p';
  if (/^spawn mode$/i.test(itemName)) return 'other';
  return 'normal';
}

export function isEndedHistoricalLeague(category, itemName) {
  return category === 'Leagues' && ENDED_LEAGUES_RE.test(itemName);
}

export function isLiveCapturableItem(category, itemName, targetMode) {
  if (targetMode === 'other') return false;
  if (isEndedHistoricalLeague(category, itemName)) return false;
  if (category === 'Core engine' && NON_CAPTURABLE_CORE_ITEMS.has(itemName)) return false;
  return true;
}

export function buildMonsterNameIndex(monstersObj) {
  const byName = new Map();
  for (const [idStr, rec] of Object.entries(monstersObj ?? {})) {
    const name = typeof rec?.name === 'string' ? rec.name.trim().toLowerCase() : '';
    if (!name || !/^\d+$/.test(idStr)) continue;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(Number(idStr));
  }
  for (const ids of byName.values()) {
    ids.sort((a, b) => a - b);
  }
  return byName;
}

export function deriveSearchHints(category, item, monsterIndex) {
  const name = item.name.trim();
  const key = name.toLowerCase();

  if (category === 'Bosses') {
    const matched = monsterIndex.get(key);
    if (matched && matched.length > 0) {
      return matched.slice(0, 8).map(id => `npc:${id}`);
    }
  }

  // Strip parenthetical qualifiers for cleaner text search (e.g., "Emir's Arena (Duel Arena)" -> "Emir's Arena")
  const cleanText = name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return [`text:${cleanText || name}`];
}

export function buildSeededParity(category, item, { commitSha, cacheTarget, monsterIndex }) {
  const targetMode = inferTargetMode(category, item.name);
  const searchHints = deriveSearchHints(category, item, monsterIndex);
  const taskDetails = Array.isArray(item.taskDetails) ? item.taskDetails : [];
  const devNotesText = (item.devNotes ?? []).join('\n');
  const citesRecording = /\b(?:rsprox|recording\s+\d+|capture\s+\d+)\b/i.test(devNotesText);
  const endedLeague = isEndedHistoricalLeague(category, item.name);
  const captureNeeded = isLiveCapturableItem(category, item.name, targetMode);

  const usedIds = new Set();
  const aspects = (item.tasks ?? []).map((status, idx) => {
    const detail = taskDetails[idx] ?? { name: `Task ${idx + 1}` };
    let baseId = slugifyAspectId(detail.name, idx);
    let id = baseId;
    let suffix = idx + 1;
    while (usedIds.has(id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);

    // Seeded items never claim wiki-verified or rsprox-*; coarse done/in-progress stays unverified until audited.
    const aspect = {
      id,
      name: detail.name || `Task ${idx + 1}`,
      state: status === 'todo' ? 'unimplemented' : 'unverified',
      provenance: 'seeded-from-docs',
      targetMode,
      rsprox: [],
      uncovered: [],
    };

    if (status === 'todo') {
      aspect.uncovered.push('Task is marked todo in osrs-progress.json (not yet implemented).');
    } else if (status === 'in-progress') {
      aspect.uncovered.push(
        'Task is marked in-progress in osrs-progress.json; remaining behaviour requires implementation and Wiki/RSProx verification.',
      );
    } else {
      aspect.uncovered.push(
        'Seeded from osrs-progress.json (marked done); requires Wiki review and/or qualifying live RSProx capture audit before promotion.',
      );
    }

    const noteParts = [];
    if (endedLeague) {
      noteParts.push('Ended historical league; live captures are no longer recordable (archive-only).');
    }
    if (citesRecording) {
      noteParts.push(
        'osrs-progress.json devNotes mention capture/recording references; verify world mode, revision, and ticks before promoting to rsprox-partial or rsprox-full.',
      );
    }
    if (noteParts.length > 0) {
      aspect.notes = noteParts.join(' ');
    }

    return aspect;
  });

  const modeLabel = targetMode === 'normal' ? 'normal-world' : `${targetMode}-world`;
  return {
    schemaVersion: 2,
    targetMode,
    searchHints,
    verifiedCommit: commitSha,
    verifiedCacheTarget: cacheTarget,
    wikiConflicts: [],
    captureRequest: {
      needed: captureNeeded,
      targetMode,
      steps: captureNeeded
        ? [
            `Record a qualifying ${modeLabel} RSProx capture exercising ${item.name} core flows, refusal/failure states, and logout/recovery edge cases.`,
          ]
        : [],
    },
    aspects,
  };
}

function resolveCommitSha(root, explicitSha) {
  if (explicitSha) {
    if (!/^[0-9a-f]{40}$/.test(explicitSha)) {
      throw new Error(`Invalid --commit SHA (expected 40 lowercase hex chars): ${explicitSha}`);
    }
    return explicitSha;
  }
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function main() {
  const args = process.argv.slice(2);
  let explicitCommit = null;
  let dryRun = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--dry-run') {
      dryRun = true;
    } else if (args[i] === '--commit' && i + 1 < args.length) {
      explicitCommit = args[i + 1];
      i += 1;
    } else {
      console.error(`Unknown argument: ${args[i]}\nUsage: node scripts/seed-parity-ledger.mjs [--commit <40-hex-sha>] [--dry-run]`);
      process.exit(2);
    }
  }

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const progressPath = path.join(root, 'docs', 'progress', 'osrs-progress.json');
  const monstersPath = path.join(root, 'server', 'data', 'definitions', 'monsters-complete.json');
  const targetTxtPath = path.join(root, 'server', 'target.txt');

  const progress = JSON.parse(readFileSync(progressPath, 'utf8'));
  const monsters = existsSync(monstersPath) ? JSON.parse(readFileSync(monstersPath, 'utf8')) : {};
  const monsterIndex = buildMonsterNameIndex(monsters);
  const cacheTarget = readFileSync(targetTxtPath, 'utf8').trim();
  const commitSha = resolveCommitSha(root, explicitCommit);

  let preserved = 0;
  let seeded = 0;

  for (const cat of progress.categories) {
    for (const item of cat.items) {
      if (item.parity !== undefined) {
        preserved += 1;
        continue;
      }
      item.parity = buildSeededParity(cat.name, item, { commitSha, cacheTarget, monsterIndex });
      seeded += 1;
    }
  }

  if (dryRun) {
    console.log(`Dry run: would seed ${seeded} items (preserving ${preserved} existing parity blocks; total ${seeded + preserved}).`);
  } else {
    writeFileSync(progressPath, `${JSON.stringify(progress, null, 2)}\n`, 'utf8');
    console.log(`Seeded ${seeded} items in ${progressPath} (preserved ${preserved} existing parity blocks; total ${seeded + preserved}).`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
