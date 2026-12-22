import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MAX_SEARCH_HINTS, worldQualifiesForMode } from './check-parity-ledger.mjs';

const RSPROX_SEARCH_URL = 'https://rsprox.net/api/search';
const WIKI_API_URL = 'https://oldschool.runescape.wiki/api.php';
const USER_AGENT = 'tsps-parity-ledger-refresh/1.0 (https://github.com/RSPSApp/tsps)';
const MAX_RETRIES = 3;
const BASE_RETRY_MS = 500;
const PAGE_SIZE = 100;
const MAX_PAGES = 50; // 5,000 hits ceiling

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

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function fetchWithRetry(url, options = {}, { fetchImpl = fetch, maxRetries = MAX_RETRIES, baseDelayMs = BASE_RETRY_MS } = {}) {
  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const resp = await fetchImpl(url, options);
      if (resp.ok) return resp;
      const retryable = resp.status === 429 || (resp.status >= 500 && resp.status <= 599);
      if (!retryable || attempt === maxRetries) {
        throw new Error(`HTTP ${resp.status} for ${url}`);
      }
      const retryAfter = Number(resp.headers?.get?.('retry-after'));
      const delayMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : baseDelayMs * 2 ** attempt;
      await sleep(delayMs);
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries || /^HTTP [1-4]\d\d /.test(String(err?.message ?? ''))) {
        throw err;
      }
      await sleep(baseDelayMs * 2 ** attempt);
    }
  }
  throw lastError;
}

export function parseHumanDateToIso(text) {
  if (typeof text !== 'string') return null;
  const cleaned = text.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return cleaned;

  const dmy = cleaned.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (dmy) {
    const month = MONTHS.get(dmy[2].toLowerCase());
    if (month) return `${dmy[3]}-${month}-${dmy[1].padStart(2, '0')}`;
  }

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
  if (!Array.isArray(searchHints) || searchHints.length === 0) {
    throw new Error('searchHints must be a non-empty array');
  }
  if (searchHints.length > MAX_SEARCH_HINTS) {
    throw new Error(`searchHints has ${searchHints.length} entries; maximum supported per query is ${MAX_SEARCH_HINTS}`);
  }
  const conditions = [];
  for (const hint of searchHints) {
    if (typeof hint !== 'string') {
      throw new Error(`Invalid search hint (expected string): ${JSON.stringify(hint)}`);
    }
    const sep = hint.indexOf(':');
    if (sep <= 0) {
      throw new Error(`Invalid search hint "${hint}": expected "<prefix>:<value>"`);
    }
    const prefix = hint.slice(0, sep);
    const rawValue = hint.slice(sep + 1);
    const type = HINT_TYPE_MAP.get(prefix);
    if (type === undefined) {
      throw new Error(`Unsupported search hint prefix "${prefix}" in "${hint}"`);
    }
    const isStringType = type === 4 || type === 14;
    if (isStringType) {
      const trimmed = rawValue.trim();
      if (!trimmed || /[\r\n]/.test(rawValue)) {
        throw new Error(`Invalid search hint "${hint}": "${prefix}:" requires single-line non-empty text`);
      }
      conditions.push({ type, query: trimmed });
    } else {
      if (!/^\d+$/.test(rawValue)) {
        throw new Error(`Invalid search hint "${hint}": "${prefix}:" requires a non-negative integer id`);
      }
      conditions.push({ type, query: rawValue });
    }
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

export async function queryRsprox(searchHints, targetMode, { fetchImpl = fetch, maxPages = MAX_PAGES, baseDelayMs = BASE_RETRY_MS } = {}) {
  const conditions = buildSearchConditions(searchHints);

  const allResults = [];
  let totalResults = 0;
  let totalPages = 1;

  for (let page = 0; page < totalPages; page += 1) {
    if (page >= maxPages) {
      throw new Error(
        `rsprox.net search exceeded ${maxPages} pages (${totalResults} total hits) for ${searchHints.join(', ')}`,
      );
    }
    const resp = await fetchWithRetry(
      RSPROX_SEARCH_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({
          conditions,
          mode: 'ANY',
          page,
          limit: PAGE_SIZE,
          sort: 'NEWEST',
        }),
      },
      { fetchImpl, baseDelayMs },
    );
    const data = await resp.json();
    const pageRows = Array.isArray(data.results) ? data.results : [];
    allResults.push(...pageRows);
    totalResults = Number.isInteger(data.totalResults) ? data.totalResults : allResults.length;
    totalPages = Number.isInteger(data.totalPages) ? data.totalPages : Math.ceil(totalResults / PAGE_SIZE);
    if (pageRows.length === 0) break;
    if (page + 1 < totalPages) await sleep(100);
  }

  const summary = summarizeArchiveResults(allResults, totalResults, targetMode);
  return {
    query: searchHints.join(' OR '),
    ...summary,
  };
}

function wikiTitleFromUrl(wikiUrl) {
  const m = String(wikiUrl ?? '').match(/\/w\/(.+)$/);
  return m ? decodeURIComponent(m[1]).replace(/_/g, ' ') : null;
}

export async function queryWiki(wikiUrl, { fetchImpl = fetch, baseDelayMs = BASE_RETRY_MS } = {}) {
  const title = wikiTitleFromUrl(wikiUrl);
  if (!title) {
    return { url: wikiUrl, revid: null, pageTimestamp: null, latestChangeDate: null };
  }
  const revResp = await fetchWithRetry(
    `${WIKI_API_URL}?action=query&prop=revisions&rvprop=timestamp|ids&format=json&titles=${encodeURIComponent(title)}`,
    { headers: { 'User-Agent': USER_AGENT } },
    { fetchImpl, baseDelayMs },
  );
  const revJson = await revResp.json();
  const page = Object.values(revJson.query?.pages ?? {})[0];
  if (!page || page.missing !== undefined) {
    return { url: wikiUrl, revid: null, pageTimestamp: null, latestChangeDate: null };
  }
  const rev = page.revisions?.[0] ?? {};
  const secResp = await fetchWithRetry(
    `${WIKI_API_URL}?action=parse&page=${encodeURIComponent(page.title)}&prop=sections&format=json`,
    { headers: { 'User-Agent': USER_AGENT } },
    { fetchImpl, baseDelayMs },
  );
  const secJson = await secResp.json();
  if (secJson.error) {
    throw new Error(`Wiki API sections error for ${page.title}: ${secJson.error.info ?? secJson.error.code}`);
  }
  let latestChangeDate = null;
  const chgSec = (secJson.parse?.sections ?? []).find(s => /^(?:Changes|Update history)$/i.test(s.line));
  if (chgSec) {
    const wtResp = await fetchWithRetry(
      `${WIKI_API_URL}?action=parse&page=${encodeURIComponent(page.title)}&section=${encodeURIComponent(chgSec.index)}&prop=wikitext&format=json`,
      { headers: { 'User-Agent': USER_AGENT } },
      { fetchImpl, baseDelayMs },
    );
    const wtJson = await wtResp.json();
    if (wtJson.error) {
      throw new Error(`Wiki API wikitext error for ${page.title}: ${wtJson.error.info ?? wtJson.error.code}`);
    }
    latestChangeDate = extractLatestWikiChangeDate(wtJson.parse?.wikitext?.['*'] ?? '');
  }
  return {
    url: wikiUrl,
    revid: Number.isInteger(rev.revid) ? rev.revid : null,
    pageTimestamp: typeof rev.timestamp === 'string' ? rev.timestamp : null,
    latestChangeDate,
  };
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
