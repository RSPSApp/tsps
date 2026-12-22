import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { worldQualifiesForMode } from './check-parity-ledger.mjs';

const RSPROX_SEARCH_URL = 'https://rsprox.net/api/search';
const RSPROX_COM_SEARCH_URL = 'https://rsprox.com/search';
const RSPROX_COM_RECORDING_URL = 'https://rsprox.com/recordings';
const WIKI_API_URL = 'https://oldschool.runescape.wiki/api.php';
const USER_AGENT = 'tsps-parity-ledger-refresh/1.0 (https://github.com/RSPSApp/tsps)';
const MAX_RETRIES = 6;
const BASE_RETRY_MS = 500;
const REQUEST_TIMEOUT_MS = 30_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 50; // 5,000 hits ceiling
const MAX_CONDITIONS_PER_QUERY = 8; // rsprox.net API per-request condition cap
const DEFAULT_CONCURRENCY = 6;
const MAX_CONCURRENCY = 12;
const RSPROX_MAX_CONCURRENCY = 2;
const WIKI_BATCH_SIZE = 40;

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
      const fetchOptions =
        fetchImpl === fetch && !options.signal && typeof AbortSignal?.timeout === 'function'
          ? { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
          : options;
      const resp = await fetchImpl(url, fetchOptions);
      if (resp.ok) return resp;
      const retryable = resp.status === 429 || (resp.status >= 500 && resp.status <= 599);
      if (!retryable || attempt === maxRetries) {
        throw new Error(`HTTP ${resp.status} for ${url}`);
      }
      const retryAfter = Number(resp.headers?.get?.('retry-after'));
      const cappedRetryAfter = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 60) * 1000 : null;
      const delayMs = cappedRetryAfter ?? Math.min(baseDelayMs * 2 ** attempt, 30_000);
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
  qualifying.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || Number(b.id) - Number(a.id));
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

  const chunks = [];
  for (let i = 0; i < conditions.length; i += MAX_CONDITIONS_PER_QUERY) {
    chunks.push(conditions.slice(i, i + MAX_CONDITIONS_PER_QUERY));
  }

  const rowsBySubmissionId = new Map();
  let singleChunkTotalResults = null;

  for (let c = 0; c < chunks.length; c += 1) {
    const chunk = chunks[c];
    let totalResults = 0;
    let totalPages = 1;
    let chunkFetched = 0;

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
            conditions: chunk,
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
      for (const row of pageRows) {
        const subId = row?.submission?.id !== undefined ? String(row.submission.id) : null;
        if (!subId) continue;
        const prev = rowsBySubmissionId.get(subId);
        if (!prev || (Number(row.matches) || 0) > (Number(prev.matches) || 0)) {
          rowsBySubmissionId.set(subId, row);
        }
      }
      chunkFetched += pageRows.length;
      totalResults = Number.isInteger(data.totalResults) ? data.totalResults : chunkFetched;
      totalPages = Number.isInteger(data.totalPages) ? data.totalPages : Math.ceil(totalResults / PAGE_SIZE);
      if (pageRows.length === 0) break;
      if (page + 1 < totalPages) await sleep(100);
    }

    if (chunks.length === 1) {
      singleChunkTotalResults = totalResults;
    } else if (c + 1 < chunks.length) {
      await sleep(100);
    }
  }

  const mergedRows = [...rowsBySubmissionId.values()];
  const effectiveTotal = singleChunkTotalResults !== null ? singleChunkTotalResults : mergedRows.length;
  const summary = summarizeArchiveResults(mergedRows, effectiveTotal, targetMode);
  return {
    query: searchHints.join(' OR '),
    ...summary,
  };
}

export function buildRsproxComSearchParams(itemKey, itemName) {
  const cleanName = String(itemName ?? '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (String(itemKey ?? '').startsWith('Quests/')) {
    return { label: `key=quest:${cleanName}`, params: new URLSearchParams({ format: 'json', key: `quest:${cleanName}` }) };
  }
  return { label: `q="${cleanName}"`, params: new URLSearchParams({ format: 'json', q: `"${cleanName}"` }) };
}

export async function queryRsproxCom(
  itemKey,
  itemName,
  targetMode,
  { fetchImpl = fetch, baseDelayMs = BASE_RETRY_MS, recordingCache = new Map(), maxSampleRecordings = 5 } = {},
) {
  const { label, params } = buildRsproxComSearchParams(itemKey, itemName);
  const resp = await fetchWithRetry(
    `${RSPROX_COM_SEARCH_URL}?${params.toString()}`,
    { headers: { 'User-Agent': USER_AGENT } },
    { fetchImpl, baseDelayMs },
  );
  const data = await resp.json();
  const rows = Array.isArray(data.results) ? data.results : [];
  const eventHits = Number.isInteger(data.count) ? data.count : rows.length;
  const uniqueIds = [...new Set(rows.map(r => r?.recording).filter(id => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id)))];

  const qualifying = [];
  for (const uuid of uniqueIds.slice(0, maxSampleRecordings)) {
    let recMeta = recordingCache.get(uuid);
    if (recMeta === undefined) {
      const recResp = await fetchWithRetry(
        `${RSPROX_COM_RECORDING_URL}/${uuid}/?format=json`,
        { headers: { 'User-Agent': USER_AGENT } },
        { fetchImpl, baseDelayMs },
      );
      const recJson = await recResp.json();
      recMeta = recJson?.recording ?? null;
      recordingCache.set(uuid, recMeta);
    }
    if (!recMeta) continue;
    const worldType = String(recMeta.world_type ?? '');
    if (worldQualifiesForMode(worldType, targetMode)) {
      const dateStr = typeof recMeta.start_time === 'string' && /^\d{4}-\d{2}-\d{2}/.test(recMeta.start_time)
        ? recMeta.start_time.slice(0, 10)
        : null;
      qualifying.push({
        id: `rsprox.com:${uuid}`,
        date: dateStr,
        revision: Number.isInteger(recMeta.revision) ? recMeta.revision : null,
        worldType,
      });
    }
  }

  qualifying.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.id.localeCompare(a.id));
  const newest = qualifying[0] ?? null;
  return {
    query: label,
    eventHits,
    qualifyingRecordings: qualifying.length,
    newestQualifyingId: newest ? newest.id : null,
    newestQualifyingDate: newest ? newest.date : null,
    newestQualifyingRevision: newest ? newest.revision : null,
    newestQualifyingWorldType: newest ? newest.worldType : null,
  };
}

export function wikiTitleFromUrl(wikiUrl) {
  const m = String(wikiUrl ?? '').match(/\/w\/([^#?]+)/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]).replace(/_/g, ' ');
  } catch {
    return m[1].replace(/_/g, ' ');
  }
}

export async function batchQueryWikiRevisions(titles, { fetchImpl = fetch, baseDelayMs = BASE_RETRY_MS } = {}) {
  const unique = [...new Set(titles.filter(Boolean))];
  const byInputTitle = new Map();

  for (let i = 0; i < unique.length; i += WIKI_BATCH_SIZE) {
    const chunk = unique.slice(i, i + WIKI_BATCH_SIZE);
    const resp = await fetchWithRetry(
      `${WIKI_API_URL}?action=query&prop=revisions&rvprop=timestamp|ids&redirects=1&format=json&titles=${encodeURIComponent(chunk.join('|'))}`,
      { headers: { 'User-Agent': USER_AGENT } },
      { fetchImpl, baseDelayMs },
    );
    const json = await resp.json();
    if (json.error) {
      throw new Error(`Wiki API revisions batch error: ${json.error.info ?? json.error.code}`);
    }
    const normalizedMap = new Map((json.query?.normalized ?? []).map(r => [r.from, r.to]));
    const redirectMap = new Map((json.query?.redirects ?? []).map(r => [r.from, r.to]));
    const pagesByTitle = new Map();
    for (const page of Object.values(json.query?.pages ?? {})) {
      if (page && typeof page.title === 'string') {
        pagesByTitle.set(page.title, page);
      }
    }

    for (const rawTitle of chunk) {
      let cur = normalizedMap.get(rawTitle) ?? rawTitle;
      const seen = new Set();
      while (redirectMap.has(cur) && !seen.has(cur)) {
        seen.add(cur);
        cur = redirectMap.get(cur);
      }
      const page = pagesByTitle.get(cur);
      if (!page || page.missing !== undefined || page.invalid !== undefined) {
        byInputTitle.set(rawTitle, { resolvedTitle: null, revid: null, pageTimestamp: null });
      } else {
        const rev = page.revisions?.[0] ?? {};
        byInputTitle.set(rawTitle, {
          resolvedTitle: page.title,
          revid: Number.isInteger(rev.revid) ? rev.revid : null,
          pageTimestamp: typeof rev.timestamp === 'string' ? rev.timestamp : null,
        });
      }
    }
    if (i + WIKI_BATCH_SIZE < unique.length) await sleep(100);
  }

  return byInputTitle;
}

export async function queryWikiChangeDate(resolvedTitle, { fetchImpl = fetch, baseDelayMs = BASE_RETRY_MS } = {}) {
  if (!resolvedTitle) return null;
  const secResp = await fetchWithRetry(
    `${WIKI_API_URL}?action=parse&page=${encodeURIComponent(resolvedTitle)}&redirects=1&prop=sections&format=json`,
    { headers: { 'User-Agent': USER_AGENT } },
    { fetchImpl, baseDelayMs },
  );
  const secJson = await secResp.json();
  if (secJson.error) {
    throw new Error(`Wiki API sections error for ${resolvedTitle}: ${secJson.error.info ?? secJson.error.code}`);
  }
  const chgSec = (secJson.parse?.sections ?? []).find(s => /^(?:Changes|Update history)$/i.test(s.line));
  if (!chgSec) return null;
  const wtResp = await fetchWithRetry(
    `${WIKI_API_URL}?action=parse&page=${encodeURIComponent(resolvedTitle)}&redirects=1&section=${encodeURIComponent(chgSec.index)}&prop=wikitext&format=json`,
    { headers: { 'User-Agent': USER_AGENT } },
    { fetchImpl, baseDelayMs },
  );
  const wtJson = await wtResp.json();
  if (wtJson.error) {
    throw new Error(`Wiki API wikitext error for ${resolvedTitle}: ${wtJson.error.info ?? wtJson.error.code}`);
  }
  return extractLatestWikiChangeDate(wtJson.parse?.wikitext?.['*'] ?? '');
}

export async function queryWiki(wikiUrl, { fetchImpl = fetch, baseDelayMs = BASE_RETRY_MS } = {}) {
  const title = wikiTitleFromUrl(wikiUrl);
  if (!title) {
    return { url: wikiUrl, revid: null, pageTimestamp: null, latestChangeDate: null };
  }
  const revResp = await fetchWithRetry(
    `${WIKI_API_URL}?action=query&prop=revisions&rvprop=timestamp|ids&redirects=1&format=json&titles=${encodeURIComponent(title)}`,
    { headers: { 'User-Agent': USER_AGENT } },
    { fetchImpl, baseDelayMs },
  );
  const revJson = await revResp.json();
  const page = Object.values(revJson.query?.pages ?? {})[0];
  if (!page || page.missing !== undefined) {
    return { url: wikiUrl, revid: null, pageTimestamp: null, latestChangeDate: null };
  }
  const rev = page.revisions?.[0] ?? {};
  const latestChangeDate = await queryWikiChangeDate(page.title, { fetchImpl, baseDelayMs });
  return {
    url: wikiUrl,
    revid: Number.isInteger(rev.revid) ? rev.revid : null,
    pageTimestamp: typeof rev.timestamp === 'string' ? rev.timestamp : null,
    latestChangeDate,
  };
}

async function runPool(tasks, concurrency, worker) {
  let nextIndex = 0;
  const results = new Array(tasks.length);
  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
    while (nextIndex < tasks.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await worker(tasks[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

export function mergePartialRefreshIndex({ existingIndex, allTracked, refreshedByKey, cacheTarget, today }) {
  if (!existingIndex || typeof existingIndex !== 'object' || !existingIndex.items || typeof existingIndex.items !== 'object') {
    throw new Error('Existing generated-index.json is missing a valid items map; run a full refresh without --item.');
  }
  if (existingIndex.cacheTarget && cacheTarget && existingIndex.cacheTarget !== cacheTarget) {
    throw new Error(
      `Cannot use --item across a cacheTarget change (${existingIndex.cacheTarget} != ${cacheTarget}); run a full refresh without --item.`,
    );
  }

  const items = {};
  const checkedDates = [];
  for (const entry of allTracked) {
    const next = refreshedByKey.get(entry.key) ?? existingIndex.items[entry.key];
    if (!next) {
      throw new Error(
        `Cannot use --item because unrefreshed item "${entry.key}" is missing from generated-index.json; run a full refresh without --item.`,
      );
    }
    items[entry.key] = next;
    if (typeof next.checkedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(next.checkedDate)) {
      checkedDates.push(next.checkedDate);
    }
  }

  if (typeof existingIndex.generatedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(existingIndex.generatedDate)) {
    checkedDates.push(existingIndex.generatedDate);
  }
  checkedDates.sort();
  const effectiveGeneratedDate = checkedDates[0] ?? today;

  return {
    schemaVersion: 2,
    generatedBy: 'scripts/refresh-parity-ledger.mjs',
    generatedDate: effectiveGeneratedDate,
    cacheTarget: existingIndex.cacheTarget ?? cacheTarget,
    itemCount: allTracked.length,
    items,
  };
}

async function main() {
  const rawArgs = process.argv.slice(2);
  let dryRun = false;
  let includeRsproxCom = false;
  let concurrency = DEFAULT_CONCURRENCY;
  const itemFilters = new Set();
  for (let i = 0; i < rawArgs.length; i += 1) {
    const arg = rawArgs[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--include-rsprox-com') {
      includeRsproxCom = true;
    } else if (arg === '--concurrency' && i + 1 < rawArgs.length) {
      const parsed = Number(rawArgs[i + 1]);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_CONCURRENCY) {
        console.error(`Invalid --concurrency (expected integer 1..${MAX_CONCURRENCY}): ${rawArgs[i + 1]}`);
        process.exit(2);
      }
      concurrency = parsed;
      i += 1;
    } else if (arg === '--item' && i + 1 < rawArgs.length) {
      itemFilters.add(rawArgs[i + 1]);
      i += 1;
    } else {
      console.error(
        `Unknown argument: ${arg}\nUsage: node scripts/refresh-parity-ledger.mjs [--dry-run] [--include-rsprox-com] [--concurrency 1..${MAX_CONCURRENCY}] [--item "<Category>/<Item>"]`,
      );
      process.exit(2);
    }
  }
  if (itemFilters.size > 0) includeRsproxCom = true;
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const progressPath = path.join(root, 'docs', 'progress', 'osrs-progress.json');
  const outPath = path.join(root, 'docs', 'parity', 'generated-index.json');
  const targetTxtPath = path.join(root, 'server', 'target.txt');

  const progress = JSON.parse(readFileSync(progressPath, 'utf8'));
  const cacheTarget = existsSync(targetTxtPath) ? readFileSync(targetTxtPath, 'utf8').trim() : null;
  const generatedDate = new Date().toISOString().slice(0, 10);

  const allTracked = [];
  for (const cat of progress.categories) {
    for (const item of cat.items) {
      if (!item.parity) continue;
      allTracked.push({
        key: `${cat.name}/${item.name}`,
        name: item.name,
        wikiUrl: item.wiki,
        wikiTitle: wikiTitleFromUrl(item.wiki),
        searchHints: item.parity.searchHints,
        targetMode: item.parity.targetMode,
      });
    }
  }

  let existingIndex = null;
  let tracked = allTracked;
  if (itemFilters.size > 0) {
    if (!existsSync(outPath)) {
      console.error(`Cannot use --item without an existing ${outPath}; run a full refresh first.`);
      process.exit(1);
    }
    existingIndex = JSON.parse(readFileSync(outPath, 'utf8'));
    if (existingIndex.cacheTarget && cacheTarget && existingIndex.cacheTarget !== cacheTarget) {
      console.error(
        `Cannot use --item across a cacheTarget change (${existingIndex.cacheTarget} != ${cacheTarget}); run a full refresh without --item.`,
      );
      process.exit(1);
    }
    const validKeys = new Set(allTracked.map(t => t.key));
    for (const filterKey of itemFilters) {
      if (!validKeys.has(filterKey)) {
        console.error(`Unknown parity-tracked item for --item: "${filterKey}"`);
        process.exit(2);
      }
    }
    for (const entry of allTracked) {
      if (!itemFilters.has(entry.key) && !existingIndex.items?.[entry.key]) {
        console.error(
          `Cannot use --item because unrefreshed item "${entry.key}" is missing from ${outPath}; run a full refresh without --item.`,
        );
        process.exit(1);
      }
    }
    tracked = allTracked.filter(t => itemFilters.has(t.key));
  }

  // Step 1: Batch-fetch Wiki revisions for all unique titles
  const revByInputTitle = await batchQueryWikiRevisions(tracked.map(t => t.wikiTitle));

  // Step 2: Fetch Wiki Changes/Update history date once per resolved title
  const resolvedTitles = [
    ...new Set([...revByInputTitle.values()].map(r => r.resolvedTitle).filter(Boolean)),
  ];
  const changeDateByResolved = new Map();
  let wikiDone = 0;
  await runPool(resolvedTitles, concurrency, async resolvedTitle => {
    const changeDate = await queryWikiChangeDate(resolvedTitle);
    changeDateByResolved.set(resolvedTitle, changeDate);
    wikiDone += 1;
    if (!dryRun && wikiDone % 100 === 0) {
      console.error(`Wiki progress: ${wikiDone}/${resolvedTitles.length} pages`);
    }
  });

  // Step 3: Query rsprox.net politely (rate-limited API; cap concurrency to avoid 429 bursts)
  const rsproxResults = new Map();
  let rsproxDone = 0;
  const rsproxConcurrency = Math.min(concurrency, RSPROX_MAX_CONCURRENCY);
  await runPool(tracked, rsproxConcurrency, async entry => {
    const publicArchive = await queryRsprox(entry.searchHints, entry.targetMode);
    rsproxResults.set(entry.key, publicArchive);
    rsproxDone += 1;
    if (!dryRun && rsproxDone % 100 === 0) {
      console.error(`RSProx progress: ${rsproxDone}/${tracked.length} items`);
    }
    if (tracked.length > 1) await sleep(250);
  });

  // Step 4 (optional / default for --item): Query rsprox.com rev 241-243 sanitized event index
  const rsproxComResults = new Map();
  if (includeRsproxCom) {
    const recordingCache = new Map();
    await runPool(tracked, RSPROX_MAX_CONCURRENCY, async entry => {
      const comSummary = await queryRsproxCom(entry.key, entry.name, entry.targetMode, { recordingCache });
      rsproxComResults.set(entry.key, comSummary);
      if (tracked.length > 1) await sleep(600);
    });
  }

  // Assemble in deterministic inventory order
  const refreshedByKey = new Map();
  for (const entry of tracked) {
    const revInfo = revByInputTitle.get(entry.wikiTitle) ?? { resolvedTitle: null, revid: null, pageTimestamp: null };
    const latestChangeDate = revInfo.resolvedTitle ? (changeDateByResolved.get(revInfo.resolvedTitle) ?? null) : null;
    const record = {
      checkedDate: generatedDate,
      wiki: {
        url: entry.wikiUrl,
        revid: revInfo.revid,
        pageTimestamp: revInfo.pageTimestamp,
        latestChangeDate,
      },
      publicArchive: rsproxResults.get(entry.key),
    };
    if (rsproxComResults.has(entry.key)) {
      record.rsproxCom = rsproxComResults.get(entry.key);
    }
    refreshedByKey.set(entry.key, record);
  }

  let output;
  if (existingIndex) {
    output = mergePartialRefreshIndex({
      existingIndex,
      allTracked,
      refreshedByKey,
      cacheTarget,
      today: generatedDate,
    });
  } else {
    const items = {};
    for (const entry of allTracked) {
      items[entry.key] = refreshedByKey.get(entry.key);
    }
    output = {
      schemaVersion: 2,
      generatedBy: 'scripts/refresh-parity-ledger.mjs',
      generatedDate,
      cacheTarget,
      itemCount: allTracked.length,
      items,
    };
  }

  if (dryRun) {
    console.log(JSON.stringify(output, null, 2));
  } else {
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
    console.log(
      `Refreshed ${outPath}: ${tracked.length}/${allTracked.length} parity-tracked item(s) updated (${output.generatedDate}, cache ${output.cacheTarget ?? 'unknown'}).`,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
