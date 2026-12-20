import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { worldQualifiesForMode } from './check-parity-ledger.mjs';

const RSPROX_SEARCH_URL = 'https://rsprox.net/api/search';
const WIKI_API_URL = 'https://oldschool.runescape.wiki/api.php';
const USER_AGENT = 'tsps-parity-ledger-refresh/1.0 (https://github.com/RSPSApp/tsps)';

const HINT_TYPE_MAP = new Map([
  ['npc', 0],
  ['obj', 1],
  ['loc', 2],
  ['mapsquare', 3],
  ['message', 4],
  ['varp', 5],
  ['varbit', 6],
  ['interface', 7],
  ['seq', 8],
  ['spotanim', 9],
  ['midi', 10],
  ['synth', 11],
  ['jingle', 12],
  ['clientscript', 13],
  ['text', 14],
  ['ambience', 15],
]);

const MONTHS = new Map([
  ['january', '01'],
  ['february', '02'],
  ['march', '03'],
  ['april', '04'],
  ['may', '05'],
  ['june', '06'],
  ['july', '07'],
  ['august', '08'],
  ['september', '09'],
  ['october', '10'],
  ['november', '11'],
  ['december', '12'],
]);

export function parseHumanDateToIso(text) {
  if (typeof text !== 'string') return null;
  const cleaned = text.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return cleaned;

  // "30 June 2026" or "1 April 2025"
  const dmy = cleaned.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (dmy) {
    const month = MONTHS.get(dmy[2].toLowerCase());
    if (month) return `${dmy[3]}-${month}-${dmy[1].padStart(2, '0')}`;
  }

  // "April 20, 2026"
  const mdy = cleaned.match(/^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/);
  if (mdy) {
    const month = MONTHS.get(mdy[1].toLowerCase());
    if (month) return `${mdy[3]}-${month}-${mdy[2].padStart(2, '0')}`;
  }

  return null;
}

export function extractLatestWikiChangeDate(wikitext) {
  if (typeof wikitext !== 'string') return null;
  const matches = [...wikitext.matchAll(/\|\s*date\s*=\s*([^\r\n|}]+)/gi)];
  const isoDates = matches
    .map(m => parseHumanDateToIso(m[1].replace(/\[\[|\]\]/g, '').trim()))
    .filter(Boolean)
    .sort();
  return isoDates.at(-1) ?? null;
}

export function buildSearchConditions(searchHints) {
  const conditions = [];
  for (const hint of searchHints) {
    const sep = hint.indexOf(':');
    if (sep <= 0) continue;
    const prefix = hint.slice(0, sep).toLowerCase();
    const value = hint.slice(sep + 1).trim();
    const type = HINT_TYPE_MAP.get(prefix);
    if (type === undefined || !value) continue;
    const isStringType = type === 4 || type === 14;
    if (!isStringType && !/^[+-]?\d+$/.test(value)) {
      // Skip symbolic gameval names (e.g. varbit:tfa_miniquest) for raw numeric search
      continue;
    }
    conditions.push({ type, query: value });
    if (conditions.length >= 8) break;
  }
  return conditions;
}

export function summarizeArchiveResults(results, totalResults, targetMode) {
  const qualifying = [];
  for (const row of results ?? []) {
    const sub = row?.submission;
    if (!sub) continue;
    const worldActivity = String(sub.worldActivity ?? '');
    if (worldQualifiesForMode(worldActivity, targetMode)) {
      qualifying.push({
        id: String(sub.id),
        date: parseHumanDateToIso(sub.date),
        revision: Number.isInteger(sub.revision) ? sub.revision : null,
        worldActivity,
        matches: Number.isInteger(row.matches) ? row.matches : null,
      });
    }
  }
  qualifying.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const newest = qualifying[0] ?? null;
  return {
    totalHits: Number.isInteger(totalResults) ? totalResults : (results ?? []).length,
    qualifyingHits: qualifying.length,
    newestQualifyingId: newest ? newest.id : null,
    newestQualifyingDate: newest ? newest.date : null,
    newestQualifyingRevision: newest ? newest.revision : null,
    newestQualifyingWorldActivity: newest ? newest.worldActivity : null,
  };
}

async function queryRsprox(searchHints, targetMode) {
  const conditions = buildSearchConditions(searchHints);
  if (conditions.length === 0) {
    return {
      query: searchHints.join(' OR '),
      totalHits: 0,
      qualifyingHits: 0,
      newestQualifyingId: null,
      newestQualifyingDate: null,
      newestQualifyingRevision: null,
      newestQualifyingWorldActivity: null,
    };
  }
  const resp = await fetch(RSPROX_SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': USER_AGENT,
    },
    body: JSON.stringify({
      conditions,
      mode: 'ANY',
      page: 0,
      limit: 100,
      sort: 'NEWEST',
    }),
  });
  if (!resp.ok) {
    throw new Error(`rsprox.net search returned HTTP ${resp.status} for ${searchHints.join(', ')}`);
  }
  const data = await resp.json();
  const summary = summarizeArchiveResults(data.results, data.totalResults, targetMode);
  return {
    query: searchHints.join(' OR '),
    ...summary,
  };
}

function wikiTitleFromUrl(wikiUrl) {
  const m = String(wikiUrl ?? '').match(/\/w\/(.+)$/);
  return m ? decodeURIComponent(m[1]).replace(/_/g, ' ') : null;
}

async function queryWiki(wikiUrl) {
  const title = wikiTitleFromUrl(wikiUrl);
  if (!title) {
    return { url: wikiUrl, revid: null, pageTimestamp: null, latestChangeDate: null };
  }
  const revResp = await fetch(
    `${WIKI_API_URL}?action=query&prop=revisions&rvprop=timestamp|ids&format=json&titles=${encodeURIComponent(title)}`,
    { headers: { 'User-Agent': USER_AGENT } },
  );
  if (!revResp.ok) throw new Error(`Wiki API revision query failed HTTP ${revResp.status} for ${title}`);
  const revJson = await revResp.json();
  const page = Object.values(revJson.query?.pages ?? {})[0];
  if (!page || page.missing !== undefined) {
    return { url: wikiUrl, revid: null, pageTimestamp: null, latestChangeDate: null };
  }
  const rev = page.revisions?.[0] ?? {};
  const secResp = await fetch(
    `${WIKI_API_URL}?action=parse&page=${encodeURIComponent(page.title)}&prop=sections&format=json`,
    { headers: { 'User-Agent': USER_AGENT } },
  );
  let latestChangeDate = null;
  if (secResp.ok) {
    const secJson = await secResp.json();
    const chgSec = (secJson.parse?.sections ?? []).find(s => /^(?:Changes|Update history)$/i.test(s.line));
    if (chgSec) {
      const wtResp = await fetch(
        `${WIKI_API_URL}?action=parse&page=${encodeURIComponent(page.title)}&section=${encodeURIComponent(chgSec.index)}&prop=wikitext&format=json`,
        { headers: { 'User-Agent': USER_AGENT } },
      );
      if (wtResp.ok) {
        const wtJson = await wtResp.json();
        latestChangeDate = extractLatestWikiChangeDate(wtJson.parse?.wikitext?.['*'] ?? '');
      }
    }
  }
  return {
    url: wikiUrl,
    revid: Number.isInteger(rev.revid) ? rev.revid : null,
    pageTimestamp: typeof rev.timestamp === 'string' ? rev.timestamp : null,
    latestChangeDate,
  };
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  const knownFlags = new Set(['--dry-run']);
  for (const arg of process.argv.slice(2)) {
    if (!knownFlags.has(arg)) {
      console.error(`Unknown argument: ${arg}\nUsage: node scripts/refresh-parity-ledger.mjs [--dry-run]`);
      process.exit(2);
    }
  }
  const dryRun = process.argv.includes('--dry-run');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const progressPath = path.join(root, 'docs', 'progress', 'osrs-progress.json');
  const outPath = path.join(root, 'docs', 'parity', 'generated-index.json');
  const targetTxtPath = path.join(root, 'server', 'target.txt');

  const progress = JSON.parse(readFileSync(progressPath, 'utf8'));
  const cacheTarget = existsSync(targetTxtPath) ? readFileSync(targetTxtPath, 'utf8').trim() : null;
  const generatedDate = new Date().toISOString().slice(0, 10);

  const items = {};
  let count = 0;

  for (const cat of progress.categories) {
    for (const item of cat.items) {
      if (!item.parity) continue;
      const key = `${cat.name}/${item.name}`;
      const [publicArchive, wiki] = await Promise.all([
        queryRsprox(item.parity.searchHints, item.parity.targetMode),
        queryWiki(item.wiki),
      ]);
      items[key] = {
        checkedDate: generatedDate,
        wiki,
        publicArchive,
      };
      count += 1;
      await sleep(120);
    }
  }

  const output = {
    schemaVersion: 2,
    generatedBy: 'scripts/refresh-parity-ledger.mjs',
    generatedDate,
    cacheTarget,
    itemCount: count,
    items,
  };

  if (dryRun) {
    console.log(JSON.stringify(output, null, 2));
  } else {
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
    console.log(`Refreshed ${outPath}: ${count} parity-tracked items (${generatedDate}, cache ${cacheTarget ?? 'unknown'}).`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
