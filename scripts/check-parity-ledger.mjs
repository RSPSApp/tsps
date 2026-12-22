import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildCensusSummary } from './run-parity-censuses.mjs';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ASPECT_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RECORDING_ID_RE = /^(?:(?:\d{3}\/)?[0-9]{1,8}|rsprox\.com:[0-9a-f]{32}|local [0-9T-]{8,20}|unnumbered-local:[a-z0-9-]+)$/;
const PROTOCOL_RSPROX_REF_RE = /^rsprox:(?:(?:\d{3}\/)?[0-9]{1,8}|rsprox\.com:[0-9a-f]{32}|local [0-9T-]{8,20}|unnumbered-local:[a-z0-9-]+)$/;
const RSPROX_COM_ID_RE = /^rsprox\.com:[0-9a-f]{32}$/;
export const SEARCH_HINT_RE =
  /^(?:(?:message|text):.*\S.*|(?:npc|obj|loc|mapsquare|varp|varbit|interface|seq|spotanim|midi|synth|jingle|clientscript|ambience):\d+)$/;
const PUBLIC_NUMERIC_ID_RE = /^[0-9]{1,8}$/;
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/;
const CACHE_TARGET_RE = /^osrs-\d+_\d{4}-\d{2}-\d{2}$/;
const WIKI_URL_RE = /^https:\/\/oldschool\.runescape\.wiki\/w\/.+/;
const PUBLIC_URL_RE = /^https?:\/\//i;

const FORBIDDEN_PATTERNS = [
  { label: 'Windows drive path', re: /(?:^|[\s"'`(=:])[A-Za-z]:[\\/]/ },
  { label: 'UNC path', re: /(?:^|[\s"'`(=:])\\\\[^\\\s]+\\[^\\\s]+/ },
  { label: 'file URI', re: /\bfile:\/\/\//i },
  { label: 'local home directory path', re: /(?:^|[\s"'`(=:])(?:~\/|\/(?:Users|home)\/)/ },
  { label: 'raw transcript directory path', re: /rsprox_transcripts\//i },
  { label: 'raw transcript tick line', re: /\[\d+\]\s+(?:npc|player)=\(index=\d+/i },
  {
    label: 'private Discord link',
    re: /https?:\/\/(?:(?:canary|ptb)\.)?(?:discord(?:app)?\.com\/channels\/|cdn\.discordapp\.com\/|media\.discordapp\.net\/)/i,
  },
];

const NORMAL_WORLD_ALLOWLIST = [
  /^-$/,
  /^normal(?:\s+(?:members\s+)?world(?:\s+\d+)?)?$/i,
  /^main(?:\s+game)?(?:\s+world(?:\s+\d+)?)?$/i,
  /^ordinary(?:\s+members'?[\s]+world)?$/i,
  /^members$/i,
  /^free$/i,
  /^trade\s*-\s*(?:free|members)$/i,
  /^forestry$/i,
  /^\d+\s+skill\s+total$/i,
];

const LEAGUES_WORLD_ALLOWLIST = [
  /\bleagues?\b/i,
  /\btrailblazer\b/i,
  /\bshattered\s+relics\b/i,
  /\braging\s+echoes\b/i,
  /\bdemonic\s+pacts\b/i,
  /\btwisted\s+league\b/i,
];

const DEADMAN_WORLD_ALLOWLIST = [/\b(?:deadman|dmm)\b/i];
const PVP_WORLD_ALLOWLIST = [/\bpvp\b/i];
const F2P_WORLD_ALLOWLIST = [/^(?:free|f2p|trade\s*-\s*free)$/i];
const NON_STANDARD_FOR_PVP_F2P_RE = /\b(leagues?|deadman|dmm|grid\s*master|beta|tournament|speedrun)/i;

export const VALID_STATES = new Set([
  'unimplemented',
  'unverified',
  'cache-verified',
  'wiki-verified',
  'rsprox-partial',
  'rsprox-full',
  'known-divergence',
  'stale',
]);
export const VALID_PROVENANCE = new Set(['seeded-from-pr', 'seeded-from-docs', 'audited']);
export const VALID_TARGET_MODES = new Set(['normal', 'leagues', 'deadman', 'pvp', 'f2p', 'other']);
export const VALID_VISIBILITY = new Set(['public', 'local']);

export const VALID_PROTOCOL_GROUPS = new Set([
  'protocol-merged',
  'protocol-limited',
  'protocol-camera-gap',
  'protocol-audio-gap',
  'protocol-deferred',
  'engine-invariant',
]);

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertExactKeys(obj, allowed, label) {
  assert.ok(isPlainObject(obj), `${label}: must be an object`);
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(obj)) {
    assert.ok(allowedSet.has(key), `${label}: unexpected property "${key}"`);
  }
}

function readJsonStrict(filePath, label) {
  const raw = readFileSync(filePath, 'utf8');
  if (raw.charCodeAt(0) === 0xfeff) {
    assert.fail(`${label}: file starts with a UTF-8 BOM (save as UTF-8 without BOM)`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    assert.fail(`${label}: invalid JSON (${err.message})`);
  }
}

function maxAllowedIsoDate() {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return tomorrow.toISOString().slice(0, 10);
}

function assertIsoDate(value, label, { allowFuture = false } = {}) {
  assert.ok(typeof value === 'string' && ISO_DATE_RE.test(value), `${label}: expected YYYY-MM-DD date`);
  const parsed = new Date(`${value}T00:00:00Z`);
  assert.ok(
    !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value),
    `${label}: invalid calendar date "${value}"`,
  );
  if (!allowFuture) {
    const ceiling = maxAllowedIsoDate();
    assert.ok(value <= ceiling, `${label}: date "${value}" is in the future (after ${ceiling})`);
  }
}

function assertSafeStrings(value, label) {
  if (typeof value === 'string') {
    for (const { label: patLabel, re } of FORBIDDEN_PATTERNS) {
      assert.ok(!re.test(value), `${label}: contains forbidden ${patLabel}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertSafeStrings(value[i], `${label}[${i}]`);
    }
    return;
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      assertSafeStrings(v, `${label}.${k}`);
    }
  }
}

function createPathChecker(repoRoot) {
  const dirCache = new Map();
  function listDir(dir) {
    if (!dirCache.has(dir)) {
      dirCache.set(dir, existsSync(dir) ? new Set(readdirSync(dir)) : null);
    }
    return dirCache.get(dir);
  }
  function check(relPath, { allowDirectory = false } = {}) {
    if (typeof relPath !== 'string' || relPath.length === 0) return { ok: false, reason: 'empty path' };
    if (relPath.includes('\\')) return { ok: false, reason: `use forward slashes in "${relPath}"` };
    if (relPath.startsWith('/') || path.isAbsolute(relPath)) return { ok: false, reason: `path must be repo-relative "${relPath}"` };
    const normalized = allowDirectory ? relPath.replace(/\/+$/, '') : relPath;
    if (!normalized) return { ok: false, reason: `empty path "${relPath}"` };
    const segments = normalized.split('/');
    if (segments.includes('..') || segments.includes('') || segments.includes('.')) {
      return { ok: false, reason: `invalid path segment in "${relPath}"` };
    }
    let cur = repoRoot;
    for (const seg of segments) {
      const entries = listDir(cur);
      if (!entries) return { ok: false, reason: `referenced file does not exist "${relPath}"` };
      if (!entries.has(seg)) return { ok: false, reason: `referenced file does not exist with exact case "${relPath}"` };
      cur = path.join(cur, seg);
    }
    const st = statSync(cur);
    if (allowDirectory ? !st.isFile() && !st.isDirectory() : !st.isFile()) {
      return { ok: false, reason: `referenced path is not a regular file "${relPath}"` };
    }
    return { ok: true, normalized };
  }
  return {
    check,
    assertExists(relPath, label, opts = {}) {
      const res = check(relPath, opts);
      assert.ok(res.ok, `${label}: ${res.reason}`);
      return res.normalized;
    },
  };
}

export function worldQualifiesForMode(worldActivity, targetMode) {
  const trimmed = typeof worldActivity === 'string' ? worldActivity.trim() : '';
  if (!trimmed) return false;
  if (targetMode === 'normal') {
    return NORMAL_WORLD_ALLOWLIST.some(re => re.test(trimmed));
  }
  if (targetMode === 'leagues') {
    return LEAGUES_WORLD_ALLOWLIST.some(re => re.test(trimmed));
  }
  if (targetMode === 'deadman') {
    return DEADMAN_WORLD_ALLOWLIST.some(re => re.test(trimmed));
  }
  if (targetMode === 'pvp') {
    return !NON_STANDARD_FOR_PVP_F2P_RE.test(trimmed) && PVP_WORLD_ALLOWLIST.some(re => re.test(trimmed));
  }
  if (targetMode === 'f2p') {
    return !NON_STANDARD_FOR_PVP_F2P_RE.test(trimmed) && F2P_WORLD_ALLOWLIST.some(re => re.test(trimmed));
  }
  return false;
}

function checkGitAvailable(root) {
  try {
    execFileSync('git', ['--version'], { cwd: root, stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

function isShallowRepo(root) {
  try {
    const out = execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    return out === 'true';
  } catch {
    return false;
  }
}

function validateGeneratedEntry(entry, label) {
  assertExactKeys(entry, ['checkedDate', 'wiki', 'publicArchive', 'rsproxCom'], label);
  assertIsoDate(entry.checkedDate, `${label}.checkedDate`);

  assertExactKeys(entry.wiki, ['url', 'revid', 'pageTimestamp', 'latestChangeDate'], `${label}.wiki`);
  assert.ok(typeof entry.wiki.url === 'string' && WIKI_URL_RE.test(entry.wiki.url), `${label}.wiki.url: invalid OSRS Wiki URL`);
  if (entry.wiki.revid !== null) {
    assert.ok(Number.isInteger(entry.wiki.revid) && entry.wiki.revid >= 1, `${label}.wiki.revid: positive integer or null`);
  }
  if (entry.wiki.pageTimestamp !== null) {
    assert.ok(typeof entry.wiki.pageTimestamp === 'string' && !Number.isNaN(Date.parse(entry.wiki.pageTimestamp)), `${label}.wiki.pageTimestamp: valid ISO timestamp`);
  }
  if (entry.wiki.latestChangeDate !== null) {
    assertIsoDate(entry.wiki.latestChangeDate, `${label}.wiki.latestChangeDate`);
  }

  const pa = entry.publicArchive;
  assertExactKeys(
    pa,
    [
      'query',
      'totalHits',
      'qualifyingHits',
      'newestQualifyingId',
      'newestQualifyingDate',
      'newestQualifyingRevision',
      'newestQualifyingWorldActivity',
    ],
    `${label}.publicArchive`,
  );
  assert.ok(typeof pa.query === 'string' && pa.query.trim().length > 0, `${label}.publicArchive.query: required`);
  assert.ok(Number.isInteger(pa.totalHits) && pa.totalHits >= 0, `${label}.publicArchive.totalHits: non-negative integer`);
  assert.ok(
    Number.isInteger(pa.qualifyingHits) && pa.qualifyingHits >= 0 && pa.qualifyingHits <= pa.totalHits,
    `${label}.publicArchive.qualifyingHits: must be in [0, totalHits]`,
  );
  if (pa.qualifyingHits === 0) {
    assert.equal(pa.newestQualifyingId, null, `${label}.publicArchive.newestQualifyingId must be null when qualifyingHits is 0`);
    assert.equal(pa.newestQualifyingDate, null, `${label}.publicArchive.newestQualifyingDate must be null when qualifyingHits is 0`);
    assert.equal(pa.newestQualifyingRevision, null, `${label}.publicArchive.newestQualifyingRevision must be null when qualifyingHits is 0`);
    assert.equal(pa.newestQualifyingWorldActivity, null, `${label}.publicArchive.newestQualifyingWorldActivity must be null when qualifyingHits is 0`);
  } else {
    if (pa.newestQualifyingId !== null) {
      assert.ok(typeof pa.newestQualifyingId === 'string' && PUBLIC_NUMERIC_ID_RE.test(pa.newestQualifyingId), `${label}.publicArchive.newestQualifyingId: invalid id`);
    }
    if (pa.newestQualifyingDate !== null) {
      assertIsoDate(pa.newestQualifyingDate, `${label}.publicArchive.newestQualifyingDate`);
      assert.ok(
        pa.newestQualifyingDate <= entry.checkedDate,
        `${label}.publicArchive: newestQualifyingDate (${pa.newestQualifyingDate}) cannot be after checkedDate (${entry.checkedDate})`,
      );
    }
  }

  if (entry.rsproxCom !== undefined) {
    const rc = entry.rsproxCom;
    assertExactKeys(
      rc,
      [
        'query',
        'eventHits',
        'qualifyingRecordings',
        'newestQualifyingId',
        'newestQualifyingDate',
        'newestQualifyingRevision',
        'newestQualifyingWorldType',
      ],
      `${label}.rsproxCom`,
    );
    assert.ok(typeof rc.query === 'string' && rc.query.trim().length > 0, `${label}.rsproxCom.query: required`);
    assert.ok(Number.isInteger(rc.eventHits) && rc.eventHits >= 0, `${label}.rsproxCom.eventHits: non-negative integer`);
    assert.ok(
      Number.isInteger(rc.qualifyingRecordings) && rc.qualifyingRecordings >= 0,
      `${label}.rsproxCom.qualifyingRecordings: non-negative integer`,
    );
    if (rc.qualifyingRecordings === 0) {
      assert.equal(rc.newestQualifyingId, null, `${label}.rsproxCom.newestQualifyingId must be null when qualifyingRecordings is 0`);
      assert.equal(rc.newestQualifyingDate, null, `${label}.rsproxCom.newestQualifyingDate must be null when qualifyingRecordings is 0`);
      assert.equal(rc.newestQualifyingRevision, null, `${label}.rsproxCom.newestQualifyingRevision must be null when qualifyingRecordings is 0`);
      assert.equal(rc.newestQualifyingWorldType, null, `${label}.rsproxCom.newestQualifyingWorldType must be null when qualifyingRecordings is 0`);
    } else {
      assert.ok(
        typeof rc.newestQualifyingId === 'string' && RSPROX_COM_ID_RE.test(rc.newestQualifyingId),
        `${label}.rsproxCom.newestQualifyingId: expected rsprox.com:<32-hex>`,
      );
      if (rc.newestQualifyingDate !== null) {
        assertIsoDate(rc.newestQualifyingDate, `${label}.rsproxCom.newestQualifyingDate`);
        assert.ok(
          rc.newestQualifyingDate <= entry.checkedDate,
          `${label}.rsproxCom: newestQualifyingDate (${rc.newestQualifyingDate}) cannot be after checkedDate (${entry.checkedDate})`,
        );
      }
      if (rc.newestQualifyingRevision !== null) {
        assert.ok(
          Number.isInteger(rc.newestQualifyingRevision) && rc.newestQualifyingRevision >= 200 && rc.newestQualifyingRevision <= 400,
          `${label}.rsproxCom.newestQualifyingRevision: expected integer in [200, 400] or null`,
        );
      }
    }
  }
}

function validateCensusSummary(census, currentCacheTarget, trackedCount) {
  assertSafeStrings(census, 'census summary');
  assertExactKeys(
    census,
    ['schemaVersion', 'generatedBy', 'cacheTarget', 'npcs', 'itemsAndWeapons', 'worldAndAudio', 'inventory'],
    'census summary',
  );
  assert.equal(census.schemaVersion, 1, 'census summary: schemaVersion must be 1');
  assert.equal(census.generatedBy, 'scripts/run-parity-censuses.mjs', 'census summary: unexpected generatedBy');
  if (census.cacheTarget !== null) {
    assert.ok(CACHE_TARGET_RE.test(census.cacheTarget), 'census summary.cacheTarget: invalid format');
  }
  if (currentCacheTarget && census.cacheTarget !== currentCacheTarget) {
    assert.fail(
      `census summary.cacheTarget (${census.cacheTarget}) does not match server/target.txt (${currentCacheTarget})`,
    );
  }
  assert.ok(isPlainObject(census.npcs), 'census summary.npcs: must be object');
  assert.ok(isPlainObject(census.itemsAndWeapons), 'census summary.itemsAndWeapons: must be object');
  assert.ok(isPlainObject(census.worldAndAudio), 'census summary.worldAndAudio: must be object');
  assert.ok(isPlainObject(census.inventory), 'census summary.inventory: must be object');
  assert.equal(
    census.inventory.parityTrackedItems,
    trackedCount,
    `census summary.inventory.parityTrackedItems (${census.inventory.parityTrackedItems}) must match tracked items (${trackedCount})`,
  );
}

function validateProtocolAndEngine(proto, currentCacheTarget, pathChecker) {
  assertSafeStrings(proto, 'protocol-and-engine.json');
  assertExactKeys(
    proto,
    [
      'schemaVersion',
      'sourceIssue',
      'reconciledDate',
      'reconciledCommit',
      'reconciledRevision',
      'checkedAgainstCacheTarget',
      'scopeNotes',
      'entries',
    ],
    'protocol-and-engine.json',
  );
  assert.equal(proto.schemaVersion, 1, 'protocol-and-engine.json: schemaVersion must be 1');
  assert.ok(typeof proto.sourceIssue === 'string' && PUBLIC_URL_RE.test(proto.sourceIssue), 'protocol-and-engine.json.sourceIssue: public URL required');
  assertIsoDate(proto.reconciledDate, 'protocol-and-engine.json.reconciledDate');
  assert.ok(typeof proto.reconciledCommit === 'string' && COMMIT_SHA_RE.test(proto.reconciledCommit), 'protocol-and-engine.json.reconciledCommit: 40-char lowercase git SHA required');
  assert.ok(
    Number.isInteger(proto.reconciledRevision) && proto.reconciledRevision >= 200 && proto.reconciledRevision <= 400,
    'protocol-and-engine.json.reconciledRevision: integer in [200, 400] required',
  );
  assert.ok(
    typeof proto.checkedAgainstCacheTarget === 'string' && CACHE_TARGET_RE.test(proto.checkedAgainstCacheTarget),
    'protocol-and-engine.json.checkedAgainstCacheTarget: invalid format',
  );
  if (currentCacheTarget && proto.checkedAgainstCacheTarget !== currentCacheTarget) {
    assert.fail(
      `protocol-and-engine.json.checkedAgainstCacheTarget (${proto.checkedAgainstCacheTarget}) does not match server/target.txt (${currentCacheTarget})`,
    );
  }
  assert.ok(typeof proto.scopeNotes === 'string' && proto.scopeNotes.trim().length > 0, 'protocol-and-engine.json.scopeNotes: required');
  assert.ok(Array.isArray(proto.entries) && proto.entries.length > 0, 'protocol-and-engine.json.entries: non-empty array required');

  const seenIds = new Set();
  for (const entry of proto.entries) {
    const label = `protocol-and-engine.json#${entry?.id ?? '<unnamed>'}`;
    assertExactKeys(
      entry,
      ['id', 'group', 'name', 'state', 'issueRef', 'prRefs', 'docs', 'evidenceRefs', 'audit', 'summary', 'remainingGap'],
      label,
    );
    assert.ok(typeof entry.id === 'string' && ASPECT_ID_RE.test(entry.id), `${label}: invalid id`);
    assert.ok(!seenIds.has(entry.id), `${label}: duplicate id`);
    seenIds.add(entry.id);
    assert.ok(VALID_PROTOCOL_GROUPS.has(entry.group), `${label}: invalid group "${entry.group}"`);
    assert.ok(typeof entry.name === 'string' && entry.name.trim().length > 0, `${label}: invalid name`);
    assert.ok(VALID_STATES.has(entry.state), `${label}: invalid state "${entry.state}"`);
    if (entry.issueRef !== null) {
      assert.ok(typeof entry.issueRef === 'string' && /^#\d+$/.test(entry.issueRef), `${label}.issueRef: expected "#<number>" or null`);
    }
    assert.ok(
      Array.isArray(entry.prRefs) && entry.prRefs.every(r => typeof r === 'string' && /^#\d+$/.test(r)),
      `${label}.prRefs: array of "#<number>" strings required`,
    );
    assert.ok(Array.isArray(entry.docs), `${label}.docs: must be array`);
    for (let i = 0; i < entry.docs.length; i += 1) {
      pathChecker.assertExists(entry.docs[i], `${label}.docs[${i}]`);
    }
    assert.ok(
      Array.isArray(entry.evidenceRefs) && entry.evidenceRefs.every(r => typeof r === 'string' && r.trim().length > 0),
      `${label}.evidenceRefs: array of non-empty strings required`,
    );
    let hasRsproxRecordingRef = false;
    for (let i = 0; i < entry.evidenceRefs.length; i += 1) {
      const ref = entry.evidenceRefs[i];
      if (PROTOCOL_RSPROX_REF_RE.test(ref)) {
        hasRsproxRecordingRef = true;
      } else {
        pathChecker.assertExists(ref, `${label}.evidenceRefs[${i}] (expected rsprox:<recording-id> or existing repo doc path)`);
      }
    }
    if (entry.audit !== undefined) {
      assertExactKeys(entry.audit, ['ref', 'date'], `${label}.audit`);
      assert.ok(typeof entry.audit.ref === 'string' && entry.audit.ref.trim().length > 0, `${label}.audit.ref: required`);
      assertIsoDate(entry.audit.date, `${label}.audit.date`);
    }
    if (entry.state === 'rsprox-partial') {
      assert.ok(
        hasRsproxRecordingRef,
        `${label}: rsprox-partial requires at least one rsprox:<recording-id> entry in evidenceRefs`,
      );
    }
    if (entry.state === 'rsprox-full') {
      assert.ok(
        hasRsproxRecordingRef,
        `${label}: rsprox-full requires at least one rsprox:<recording-id> entry in evidenceRefs`,
      );
      assert.ok(entry.audit !== undefined, `${label}: rsprox-full requires an audit object {ref, date}`);
    }
    assert.ok(typeof entry.summary === 'string' && entry.summary.trim().length > 0, `${label}.summary: required`);
    assert.ok(typeof entry.remainingGap === 'string' && entry.remainingGap.trim().length > 0, `${label}.remainingGap: required`);
  }
}

export function validateLedger({ repoRoot, progressPath, generatedIndexPath, censusPath, protocolPath, checkDrift = false } = {}) {
  const root = repoRoot ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const resolvedProgressPath = progressPath ?? path.join(root, 'docs', 'progress', 'osrs-progress.json');
  const resolvedGeneratedPath = generatedIndexPath ?? path.join(root, 'docs', 'parity', 'generated-index.json');
  const resolvedCensusPath = censusPath ?? null;
  const resolvedProtocolPath = protocolPath ?? path.join(root, 'docs', 'parity', 'protocol-and-engine.json');
  const pathChecker = createPathChecker(root);

  assert.ok(existsSync(resolvedProgressPath), `Missing progress inventory: ${resolvedProgressPath}`);
  assert.ok(existsSync(resolvedGeneratedPath), `Missing generated parity index: ${resolvedGeneratedPath} (run: node scripts/refresh-parity-ledger.mjs)`);

  const progress = readJsonStrict(resolvedProgressPath, 'docs/progress/osrs-progress.json');
  const generated = readJsonStrict(resolvedGeneratedPath, 'docs/parity/generated-index.json');

  assertSafeStrings(generated, 'generated-index.json');
  assertExactKeys(generated, ['schemaVersion', 'generatedBy', 'generatedDate', 'cacheTarget', 'itemCount', 'items'], 'generated-index.json');
  assert.equal(generated.schemaVersion, 2, 'generated-index.json: schemaVersion must be 2');
  assert.equal(generated.generatedBy, 'scripts/refresh-parity-ledger.mjs', 'generated-index.json: unexpected generatedBy');
  assertIsoDate(generated.generatedDate, 'generated-index.json.generatedDate');
  if (generated.cacheTarget !== null) {
    assert.ok(CACHE_TARGET_RE.test(generated.cacheTarget), 'generated-index.json.cacheTarget: invalid format');
  }
  assert.ok(isPlainObject(generated.items), 'generated-index.json.items: must be an object');

  const targetTxtPath = path.join(root, 'server', 'target.txt');
  const currentCacheTarget = existsSync(targetTxtPath) ? readFileSync(targetTxtPath, 'utf8').trim() : null;
  if (currentCacheTarget && generated.cacheTarget !== currentCacheTarget) {
    assert.fail(
      `generated-index.json.cacheTarget (${generated.cacheTarget}) does not match server/target.txt (${currentCacheTarget}); run: node scripts/refresh-parity-ledger.mjs`,
    );
  }

  const indexAgeDays = Math.floor((Date.now() - Date.parse(`${generated.generatedDate}T00:00:00Z`)) / (24 * 60 * 60 * 1000));
  const indexStaleWarning =
    indexAgeDays > 14
      ? `generated-index.json is ${indexAgeDays} day(s) old (generatedDate ${generated.generatedDate}); run: node scripts/refresh-parity-ledger.mjs`
      : null;

  const gitAvailable = checkDrift ? checkGitAvailable(root) : false;
  const shallow = checkDrift && gitAvailable ? isShallowRepo(root) : false;

  const trackedItems = [];
  const untrackedItems = [];
  const seenKeys = new Set();
  const driftWarnings = [];
  const driftSkipped = [];
  const staleImplementedInWarnings = [];
  const commitChangedFilesCache = new Map();

  for (const cat of progress.categories) {
    for (const item of cat.items) {
      if (item.parity === undefined) {
        untrackedItems.push(`${cat.name}/${item.name}`);
        continue;
      }
      const key = `${cat.name}/${item.name}`;
      const parity = item.parity;
      seenKeys.add(key);

      assertSafeStrings(parity, `${key}.parity`);
      assertExactKeys(
        parity,
        [
          'schemaVersion',
          'targetMode',
          'searchHints',
          'verifiedCommit',
          'verifiedCacheTarget',
          'docs',
          'wikiConflicts',
          'captureRequest',
          'aspects',
        ],
        `${key}.parity`,
      );
      assert.equal(parity.schemaVersion, 2, `${key}.parity: schemaVersion must be 2`);
      assert.ok(VALID_TARGET_MODES.has(parity.targetMode), `${key}.parity.targetMode: invalid "${parity.targetMode}"`);
      assert.ok(
        Array.isArray(parity.searchHints) &&
          parity.searchHints.length > 0 &&
          parity.searchHints.every(h => typeof h === 'string' && SEARCH_HINT_RE.test(h)),
        `${key}.parity.searchHints: non-empty array of valid typed hints required (integer id for id prefixes, e.g. 'npc:13685', or single-line non-empty 'message:'/'text:')`,
      );
      assert.ok(
        typeof parity.verifiedCommit === 'string' && COMMIT_SHA_RE.test(parity.verifiedCommit),
        `${key}.parity.verifiedCommit: expected 40-char lowercase git SHA`,
      );
      assert.ok(
        typeof parity.verifiedCacheTarget === 'string' && CACHE_TARGET_RE.test(parity.verifiedCacheTarget),
        `${key}.parity.verifiedCacheTarget: expected format osrs-<rev>_YYYY-MM-DD`,
      );
      assert.ok(
        Array.isArray(parity.wikiConflicts) && parity.wikiConflicts.every(s => typeof s === 'string' && s.trim().length > 0),
        `${key}.parity.wikiConflicts: array of non-empty strings required`,
      );
      if (parity.docs !== undefined) {
        assert.ok(Array.isArray(parity.docs), `${key}.parity.docs: must be array`);
        for (let i = 0; i < parity.docs.length; i += 1) {
          pathChecker.assertExists(parity.docs[i], `${key}.parity.docs[${i}]`);
        }
      }

      // Check item.implementedIn paths: strict hard error for curated items (any non-seeded aspect or RSProx citation),
      // explicit warning for pre-existing dead paths on purely seeded-from-docs items.
      const implFiles = Array.isArray(item.implementedIn) ? item.implementedIn : [];
      const isCuratedItem =
        Array.isArray(parity.aspects) &&
        parity.aspects.some(
          a => a && (a.provenance !== 'seeded-from-docs' || (Array.isArray(a.rsprox) && a.rsprox.length > 0)),
        );
      const normalizedImplFiles = [];
      for (let i = 0; i < implFiles.length; i += 1) {
        const res = pathChecker.check(implFiles[i], { allowDirectory: true });
        if (res.ok) {
          normalizedImplFiles.push(res.normalized);
        } else if (isCuratedItem) {
          assert.fail(`${key}.implementedIn[${i}]: ${res.reason}`);
        } else {
          staleImplementedInWarnings.push({ key, path: implFiles[i], reason: res.reason });
          const cleanMissing = typeof implFiles[i] === 'string' ? implFiles[i].replace(/\/+$/, '') : '';
          if (cleanMissing) normalizedImplFiles.push(cleanMissing);
        }
      }

      // Verify matching generated entry
      const genEntry = generated.items[key];
      assert.ok(genEntry !== undefined, `${key}: missing from docs/parity/generated-index.json (run: node scripts/refresh-parity-ledger.mjs)`);
      validateGeneratedEntry(genEntry, `generated-index.json/${key}`);
      if (item.wiki) {
        assert.equal(genEntry.wiki.url, item.wiki, `${key}: generated wiki URL differs from osrs-progress.json`);
      }
      const expectedQuery = parity.searchHints.join(' OR ');
      assert.equal(
        genEntry.publicArchive.query,
        expectedQuery,
        `${key}: generated publicArchive.query ("${genEntry.publicArchive.query}") does not match parity.searchHints ("${expectedQuery}"); run: node scripts/refresh-parity-ledger.mjs`,
      );

      // Capture request
      const cr = parity.captureRequest;
      assertExactKeys(cr, ['needed', 'targetMode', 'steps'], `${key}.parity.captureRequest`);
      assert.equal(typeof cr.needed, 'boolean', `${key}.parity.captureRequest.needed: boolean required`);
      assert.ok(VALID_TARGET_MODES.has(cr.targetMode), `${key}.parity.captureRequest.targetMode: invalid`);
      assert.ok(Array.isArray(cr.steps) && cr.steps.every(s => typeof s === 'string' && s.trim().length > 0), `${key}.parity.captureRequest.steps: invalid`);
      if (cr.needed) {
        assert.ok(cr.steps.length > 0, `${key}.parity.captureRequest: steps required when needed=true`);
      }

      // Drift check across item.implementedIn + parity.docs
      if (checkDrift) {
        if (currentCacheTarget && parity.verifiedCacheTarget !== currentCacheTarget) {
          driftWarnings.push(`${key}: cache target drift (${parity.verifiedCacheTarget} != ${currentCacheTarget})`);
        }
        if (!gitAvailable) {
          driftSkipped.push(`${key}: git unavailable on PATH`);
        } else {
          if (!commitChangedFilesCache.has(parity.verifiedCommit)) {
            let changedSet = null;
            try {
              execFileSync('git', ['cat-file', '-e', `${parity.verifiedCommit}^{commit}`], { cwd: root, stdio: 'pipe' });
              const raw = execFileSync('git', ['diff', '--name-only', `${parity.verifiedCommit}..HEAD`], {
                cwd: root,
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
              }).trim();
              changedSet = new Set(raw ? raw.split(/\r?\n/).filter(Boolean) : []);
            } catch {
              changedSet = null;
            }
            commitChangedFilesCache.set(parity.verifiedCommit, changedSet);
          }
          const changedSet = commitChangedFilesCache.get(parity.verifiedCommit);
          if (changedSet === null) {
            driftSkipped.push(
              `${key}: verifiedCommit ${parity.verifiedCommit.slice(0, 12)} not in local history${shallow ? ' (shallow clone)' : ''}`,
            );
          } else {
            const boundPaths = [...new Set([...normalizedImplFiles, ...(parity.docs ?? [])])];
            if (boundPaths.length > 0 && changedSet.size > 0) {
              const matched = new Set();
              for (const changedFile of changedSet) {
                for (const bound of boundPaths) {
                  if (changedFile === bound || changedFile.startsWith(`${bound}/`)) {
                    matched.add(changedFile);
                    break;
                  }
                }
              }
              if (matched.size > 0) {
                driftWarnings.push(`${key}: ${matched.size} bound file(s) changed since ${parity.verifiedCommit.slice(0, 12)}`);
              }
            }
          }
        }
      }

      // Aspects
      assert.ok(Array.isArray(parity.aspects) && parity.aspects.length > 0, `${key}.parity.aspects: non-empty array required`);
      const seenAspects = new Set();

      for (const aspect of parity.aspects) {
        const aspectLabel = `${key}#${aspect?.id ?? '<unnamed>'}`;
        assertExactKeys(
          aspect,
          ['id', 'name', 'state', 'provenance', 'targetMode', 'audit', 'wikiChangeReviewed', 'rsprox', 'uncovered', 'notes'],
          aspectLabel,
        );
        assert.ok(typeof aspect.id === 'string' && ASPECT_ID_RE.test(aspect.id), `${aspectLabel}: invalid id`);
        assert.ok(!seenAspects.has(aspect.id), `${aspectLabel}: duplicate aspect id`);
        seenAspects.add(aspect.id);
        assert.ok(typeof aspect.name === 'string' && aspect.name.trim().length > 0, `${aspectLabel}: invalid name`);
        assert.ok(VALID_STATES.has(aspect.state), `${aspectLabel}: invalid state "${aspect.state}"`);
        assert.ok(VALID_PROVENANCE.has(aspect.provenance), `${aspectLabel}: invalid provenance "${aspect.provenance}"`);
        assert.ok(VALID_TARGET_MODES.has(aspect.targetMode), `${aspectLabel}: invalid targetMode "${aspect.targetMode}"`);
        assert.ok(
          aspect.targetMode === parity.targetMode || (parity.targetMode === 'normal' && aspect.targetMode === 'leagues'),
          `${aspectLabel}: aspect.targetMode "${aspect.targetMode}" must match parity.targetMode "${parity.targetMode}" (except leagues variants inside a normal item)`,
        );
        assert.ok(Array.isArray(aspect.uncovered) && aspect.uncovered.every(s => typeof s === 'string' && s.trim().length > 0), `${aspectLabel}.uncovered: must be array of non-empty strings`);
        if (aspect.notes !== undefined) {
          assert.equal(typeof aspect.notes, 'string', `${aspectLabel}.notes: must be string`);
        }

        if (aspect.audit !== undefined) {
          assertExactKeys(aspect.audit, ['ref', 'date'], `${aspectLabel}.audit`);
          assert.ok(typeof aspect.audit.ref === 'string' && aspect.audit.ref.trim().length > 0, `${aspectLabel}.audit.ref: required`);
          assertIsoDate(aspect.audit.date, `${aspectLabel}.audit.date`);
        }
        if (aspect.provenance === 'audited') {
          assert.ok(aspect.audit !== undefined, `${aspectLabel}: provenance "audited" requires an audit object {ref, date}`);
        }

        if (aspect.wikiChangeReviewed !== undefined) {
          assertExactKeys(aspect.wikiChangeReviewed, ['reviewedDate', 'latestChangeDate', 'reason'], `${aspectLabel}.wikiChangeReviewed`);
          assertIsoDate(aspect.wikiChangeReviewed.reviewedDate, `${aspectLabel}.wikiChangeReviewed.reviewedDate`);
          assertIsoDate(aspect.wikiChangeReviewed.latestChangeDate, `${aspectLabel}.wikiChangeReviewed.latestChangeDate`);
          assert.ok(
            aspect.wikiChangeReviewed.reviewedDate >= aspect.wikiChangeReviewed.latestChangeDate,
            `${aspectLabel}.wikiChangeReviewed: reviewedDate (${aspect.wikiChangeReviewed.reviewedDate}) cannot predate latestChangeDate (${aspect.wikiChangeReviewed.latestChangeDate})`,
          );
          assert.ok(typeof aspect.wikiChangeReviewed.reason === 'string' && aspect.wikiChangeReviewed.reason.trim().length > 0, `${aspectLabel}.wikiChangeReviewed.reason: required`);
        }

        if (aspect.state === 'known-divergence' || aspect.state === 'stale') {
          assert.ok(
            typeof aspect.notes === 'string' && aspect.notes.trim().length > 0,
            `${aspectLabel}: state "${aspect.state}" requires a non-empty notes explanation`,
          );
        }

        assert.ok(Array.isArray(aspect.rsprox), `${aspectLabel}.rsprox: must be array`);
        const qualifyingCaptures = [];
        const seenCaptureIds = new Set();
        for (let i = 0; i < aspect.rsprox.length; i += 1) {
          const cap = aspect.rsprox[i];
          const capLabel = `${aspectLabel}.rsprox[${i}]`;
          assertExactKeys(
            cap,
            ['id', 'visibility', 'revision', 'captureDate', 'worldActivity', 'qualifiesForTargetMode', 'covered', 'excerptRef'],
            capLabel,
          );
          assert.ok(typeof cap.id === 'string' && RECORDING_ID_RE.test(cap.id), `${capLabel}.id: invalid recording id "${cap.id}"`);
          assert.ok(!seenCaptureIds.has(cap.id), `${capLabel}.id: duplicate capture id "${cap.id}"`);
          seenCaptureIds.add(cap.id);
          assert.ok(VALID_VISIBILITY.has(cap.visibility), `${capLabel}.visibility: invalid`);
          if (cap.revision !== null) {
            assert.ok(
              Number.isInteger(cap.revision) && cap.revision >= 200 && cap.revision <= 400,
              `${capLabel}.revision: expected integer in [200, 400] or null`,
            );
          }
          const revPrefixMatch = cap.id.match(/^(\d{3})\//);
          if (revPrefixMatch) {
            assert.equal(
              cap.revision,
              Number(revPrefixMatch[1]),
              `${capLabel}: id revision prefix (${revPrefixMatch[1]}) must match revision (${cap.revision})`,
            );
          }
          if (cap.captureDate !== null) {
            assertIsoDate(cap.captureDate, `${capLabel}.captureDate`);
          }
          assert.ok(typeof cap.worldActivity === 'string' && cap.worldActivity.trim().length > 0, `${capLabel}.worldActivity: required`);
          assert.equal(typeof cap.qualifiesForTargetMode, 'boolean', `${capLabel}.qualifiesForTargetMode: boolean required`);
          assert.ok(
            Array.isArray(cap.covered) && cap.covered.length > 0 && cap.covered.every(s => typeof s === 'string' && s.trim().length > 0),
            `${capLabel}.covered: non-empty array of observed behaviours required`,
          );
          if (cap.excerptRef !== undefined) {
            assert.ok(typeof cap.excerptRef === 'string' && cap.excerptRef.trim().length > 0, `${capLabel}.excerptRef: non-empty string`);
            if (!PUBLIC_URL_RE.test(cap.excerptRef)) {
              const pathPart = cap.excerptRef.split('#')[0];
              pathChecker.assertExists(pathPart, `${capLabel}.excerptRef`);
            }
          }

          if (cap.qualifiesForTargetMode) {
            assert.ok(
              worldQualifiesForMode(cap.worldActivity, aspect.targetMode),
              `${capLabel}: worldActivity "${cap.worldActivity}" does not qualify for targetMode "${aspect.targetMode}"`,
            );
            qualifyingCaptures.push(cap);
          }
        }

        // Anti-false-green invariants
        if (aspect.state === 'unimplemented') {
          assert.equal(
            qualifyingCaptures.length,
            0,
            `${aspectLabel}: unimplemented aspect cannot carry qualifying RSProx captures`,
          );
        }

        if (aspect.state === 'rsprox-partial') {
          assert.ok(
            qualifyingCaptures.length > 0,
            `${aspectLabel}: rsprox-partial requires at least one qualifying RSProx capture (temporary-world corroboration alone does not qualify)`,
          );
        }

        if (aspect.state === 'rsprox-full') {
          assert.equal(
            aspect.provenance,
            'audited',
            `${aspectLabel}: rsprox-full requires provenance "audited" (never "${aspect.provenance}")`,
          );
          assert.ok(qualifyingCaptures.length > 0, `${aspectLabel}: rsprox-full requires at least one qualifying RSProx capture`);
          assert.equal(aspect.uncovered.length, 0, `${aspectLabel}: rsprox-full cannot have open uncovered items`);
          const latestWikiChange = genEntry.wiki.latestChangeDate;
          if (latestWikiChange !== null) {
            const newestDate = qualifyingCaptures
              .map(c => c.captureDate)
              .filter(Boolean)
              .sort()
              .at(-1);
            const changeReviewedCoversLatest =
              aspect.wikiChangeReviewed !== undefined &&
              aspect.wikiChangeReviewed.latestChangeDate >= latestWikiChange;
            assert.ok(
              (newestDate && newestDate >= latestWikiChange) || changeReviewedCoversLatest,
              `${aspectLabel}: rsprox-full requires a qualifying captureDate >= wiki.latestChangeDate (${latestWikiChange}) or a matching wikiChangeReviewed entry; newest is ${newestDate ?? 'null'}`,
            );
          }
        }
      }

      trackedItems.push({ category: cat.name, name: item.name, key, parity, generated: genEntry });
    }
  }

  assert.ok(trackedItems.length > 0, 'No items with a parity block found in docs/progress/osrs-progress.json');
  assert.equal(generated.itemCount, trackedItems.length, `generated-index.json.itemCount (${generated.itemCount}) must match tracked items (${trackedItems.length})`);
  for (const genKey of Object.keys(generated.items)) {
    assert.ok(seenKeys.has(genKey), `generated-index.json contains stale entry "${genKey}" with no item.parity in osrs-progress.json`);
  }

  let censusSummary = null;
  if (resolvedCensusPath) {
    assert.ok(existsSync(resolvedCensusPath), `Missing census summary file: ${resolvedCensusPath}`);
    censusSummary = readJsonStrict(resolvedCensusPath, 'census summary');
    validateCensusSummary(censusSummary, currentCacheTarget, trackedItems.length);
  } else if (existsSync(path.join(root, 'server', 'data', 'definitions', 'npc-spawns.json'))) {
    censusSummary = buildCensusSummary(root, { progressPath: resolvedProgressPath });
    validateCensusSummary(censusSummary, currentCacheTarget, trackedItems.length);
  }

  let protocolAndEngine = null;
  if (existsSync(resolvedProtocolPath)) {
    protocolAndEngine = readJsonStrict(resolvedProtocolPath, 'docs/parity/protocol-and-engine.json');
    validateProtocolAndEngine(protocolAndEngine, currentCacheTarget, pathChecker);
  }

  return {
    trackedItems,
    untrackedItems,
    generatedDate: generated.generatedDate,
    indexStaleWarning,
    currentCacheTarget,
    driftWarnings,
    driftSkipped,
    staleImplementedInWarnings,
    shallow,
    censusSummary,
    protocolAndEngine,
  };
}

export function formatReport({
  trackedItems,
  untrackedItems = [],
  generatedDate,
  indexStaleWarning = null,
  currentCacheTarget,
  driftWarnings = [],
  driftSkipped = [],
  staleImplementedInWarnings = [],
  shallow = false,
  censusSummary = null,
  protocolAndEngine = null,
  fullQueues = false,
}) {
  const aspectCounts = Object.fromEntries([...VALID_STATES].map(s => [s, 0]));
  let totalAspects = 0;
  let mainModeAspects = 0;
  let variantModeAspects = 0;
  const captureNeeded = [];
  const captureReady = [];
  const textMentionLeads = [];
  const missingWikiItems = [];
  const staleAspects = [];
  const wikiStaleAlerts = [];
  const undatedCaptureAlerts = [];

  for (const { category, name, parity, generated } of trackedItems) {
    let hasNonFullAspect = false;
    const latestWikiChange = generated.wiki.latestChangeDate;
    if (generated.wiki.revid === null) {
      missingWikiItems.push({ category, name, url: generated.wiki.url });
    }

    for (const aspect of parity.aspects) {
      totalAspects += 1;
      const isMainMode = aspect.targetMode === parity.targetMode;
      if (isMainMode) {
        mainModeAspects += 1;
        aspectCounts[aspect.state] += 1;
        if (aspect.state !== 'rsprox-full' && aspect.state !== 'known-divergence') {
          hasNonFullAspect = true;
        }
      } else {
        variantModeAspects += 1;
      }
      if (aspect.state === 'stale') {
        staleAspects.push({ category, name, aspect: aspect.id, notes: aspect.notes });
      }
      let aspectNewestDate = null;
      let aspectHasUndated = false;
      for (const cap of aspect.rsprox) {
        if (cap.qualifiesForTargetMode) {
          if (cap.captureDate) {
            if (!aspectNewestDate || cap.captureDate > aspectNewestDate) {
              aspectNewestDate = cap.captureDate;
            }
          } else {
            aspectHasUndated = true;
          }
        }
      }
      if (latestWikiChange) {
        const reviewedLatest =
          aspect.wikiChangeReviewed !== undefined &&
          aspect.wikiChangeReviewed.latestChangeDate >= latestWikiChange;
        if (!reviewedLatest) {
          if (aspectNewestDate && latestWikiChange > aspectNewestDate) {
            wikiStaleAlerts.push({
              category,
              name: `${name}#${aspect.id}`,
              latestChangeDate: latestWikiChange,
              newestQualifyingDate: aspectNewestDate,
            });
          } else if (aspectHasUndated && !aspectNewestDate) {
            undatedCaptureAlerts.push({
              category,
              name: `${name}#${aspect.id}`,
              latestChangeDate: latestWikiChange,
            });
          }
        }
      }
    }

    if (parity.captureRequest.needed) {
      captureNeeded.push({
        category,
        name,
        targetMode: parity.captureRequest.targetMode,
        hints: parity.searchHints,
        steps: parity.captureRequest.steps,
      });
    }
    const pa = generated.publicArchive;
    const rc = generated.rsproxCom;
    const hasTypedIdHint = parity.searchHints.some(h => !h.toLowerCase().startsWith('text:'));
    const hasRsproxComQual = Boolean(rc && rc.qualifyingRecordings > 0);
    if (hasNonFullAspect && (pa.qualifyingHits > 0 || hasRsproxComQual)) {
      const useComAsNewest =
        hasRsproxComQual &&
        (pa.qualifyingHits === 0 || (rc.newestQualifyingDate ?? '') >= (pa.newestQualifyingDate ?? ''));
      const newestId = useComAsNewest ? rc.newestQualifyingId : pa.newestQualifyingId;
      const newestDate = useComAsNewest ? rc.newestQualifyingDate : pa.newestQualifyingDate;
      const source = useComAsNewest ? 'rsprox.com' : 'rsprox.net';
      const predatesWiki = Boolean(latestWikiChange) && Boolean(newestDate) && newestDate < latestWikiChange;
      const entry = {
        category,
        name,
        source,
        qualifyingHits: (pa.qualifyingHits ?? 0) + (rc?.qualifyingRecordings ?? 0),
        newestId,
        newestDate,
        predatesWiki,
        wikiChangeDate: latestWikiChange,
      };
      if (hasTypedIdHint || (hasRsproxComQual && rc.query.startsWith('key='))) {
        captureReady.push(entry);
      } else {
        textMentionLeads.push(entry);
      }
    }
  }

  const implemented = mainModeAspects - aspectCounts.unimplemented;
  const wikiOrBetter =
    aspectCounts['wiki-verified'] +
    aspectCounts['cache-verified'] +
    aspectCounts['rsprox-partial'] +
    aspectCounts['rsprox-full'];
  const rsproxCaptureBacked = aspectCounts['rsprox-partial'] + aspectCounts['rsprox-full'];
  const rsproxFull = aspectCounts['rsprox-full'];
  const pct = n => (mainModeAspects === 0 ? '0.0%' : `${((n / mainModeAspects) * 100).toFixed(1)}%`);

  const queueLimit = fullQueues ? Infinity : 15;
  const readyShown = captureReady.slice(0, queueLimit);
  const neededShown = captureNeeded.slice(0, queueLimit);

  const lines = [
    `TSPS 1:1 Parity Ledger Report (index generated: ${generatedDate}, cache target: ${currentCacheTarget ?? 'unknown'})`,
    `Parity-tracked items: ${trackedItems.length} | Aspects: ${totalAspects} (main-mode: ${mainModeAspects}, mode-variants: ${variantModeAspects})`,
    '',
    'Headline Parity Bars (main-mode aspects):',
    `  1. Implemented:           ${implemented}/${mainModeAspects} (${pct(implemented)})`,
    `  2. Wiki/Cache Verified+:  ${wikiOrBetter}/${mainModeAspects} (${pct(wikiOrBetter)})`,
    `  3. RSProx Capture-Backed: ${rsproxCaptureBacked}/${mainModeAspects} (${pct(rsproxCaptureBacked)})`,
    `  Audited 1:1 complete (RSProx Full): ${rsproxFull}/${mainModeAspects} (${pct(rsproxFull)})`,
    `  (unimplemented=${aspectCounts.unimplemented}, unverified=${aspectCounts.unverified}, known-divergence=${aspectCounts['known-divergence']}, stale=${aspectCounts.stale})`,
  ];

  if (censusSummary) {
    const n = censusSummary.npcs;
    const iw = censusSummary.itemsAndWeapons;
    const wa = censusSummary.worldAndAudio;
    const fmtPct = v => Number(v).toFixed(1);
    lines.push(
      '',
      'Entity & Data Census Highlights (computed live via scripts/run-parity-censuses.mjs):',
      `  NPCs: ${n.uniqueSpawnedNpcIds} unique numeric spawned (${n.totalSpawnEntries} spawns, ${n.keyedSpawnEntries} keyed), ${n.spawnedMonsterIds}/${n.monstersCompleteCount} spawned monsters`,
      `    - RSProx captured animations: ${n.capturedAnimations.coveringSpawnedMonsters}/${n.spawnedMonsterIds} spawned monsters (${fmtPct(n.capturedAnimations.coveringSpawnedMonstersPct)}%)`,
      `    - RSProx captured death ticks: ${n.capturedDeathTicks.coveringSpawnedMonsters}/${n.spawnedMonsterIds} spawned monsters (${fmtPct(n.capturedDeathTicks.coveringSpawnedMonstersPct)}%)`,
      `    - RSProx captured combat sounds: ${n.capturedCombatSounds.coveringSpawnedMonsters}/${n.spawnedMonsterIds} spawned monsters (${fmtPct(n.capturedCombatSounds.coveringSpawnedMonstersPct)}%)`,
      `    - NPC examines: ${n.examines.coveringSpawned}/${n.uniqueSpawnedNpcIds} spawned (${fmtPct(n.examines.coveringSpawnedPct)}%) | Dialogue index: ${n.dialogueIndex.coveringSpawned}/${n.uniqueSpawnedNpcIds} (${fmtPct(n.dialogueIndex.coveringSpawnedPct)}%)`,
      `    - Audit CSV rows (see docs/audits/npc-wander-and-aggression.md for applied status): ${n.auditCsvRowCounts.npcWanderFindingsCsvRows} rows`,
      `  Items & Weapons: ${iw.itemGameplayTotal} gameplay items, ${iw.weaponStatsTotal} weapon-stats | Audit CSV rows (see docs/audits/weapons.md): ${iw.auditCsvRowCounts.weaponCensusFindingsCsvRows} findings rows, ${iw.auditCsvRowCounts.weaponStanceUnverifiedCsvRows} unverified stance rows`,
      `  World & Audio: ${wa.objectExaminesTotal} object examines, ${wa.shopsTotal} shops, ${wa.groundItemsTotal} ground items, ${wa.musicAreasTotal} music areas, ${wa.interfaceLayoutsTotal} interface layouts`,
    );
  }

  if (protocolAndEngine) {
    const protoCounts = Object.fromEntries([...VALID_STATES].map(s => [s, 0]));
    for (const entry of protocolAndEngine.entries) {
      protoCounts[entry.state] += 1;
    }
    const openGaps = protocolAndEngine.entries.filter(e => e.state === 'unimplemented');
    const stateSummary = [...VALID_STATES].map(s => `${s}=${protoCounts[s]}`).join(', ');
    lines.push(
      '',
      `Protocol & Engine Parity (docs/parity/protocol-and-engine.json, ${protocolAndEngine.entries.length} entries, reconciled ${protocolAndEngine.reconciledDate} rev ${protocolAndEngine.reconciledRevision}):`,
      `  States: ${stateSummary}`,
      `  Unimplemented protocol slices (${openGaps.length}): ${openGaps.map(e => e.name).join('; ')}`,
    );
  }

  lines.push(
    '',
    `Capture Ready Queue (typed-id / indexed hits on rsprox.net & rsprox.com, ${captureReady.length} items):`,
    ...(readyShown.length > 0
      ? readyShown.map(
          entry =>
            `  - [${entry.category}] ${entry.name}: ${entry.qualifyingHits} qualifying hit(s) on ${entry.source} (newest id=${entry.newestId ?? 'unknown'}, date=${entry.newestDate ?? 'unknown'}${entry.predatesWiki ? `; predates Wiki change ${entry.wikiChangeDate}` : ''})`,
        )
      : ['  (none)']),
  );
  if (captureReady.length > readyShown.length) {
    lines.push(`  ... and ${captureReady.length - readyShown.length} more (pass --full-queues to list all)`);
  }

  if (textMentionLeads.length > 0) {
    const textShown = textMentionLeads.slice(0, fullQueues ? Infinity : 10);
    lines.push(
      '',
      `Unverified Text-Mention Leads (text:-only hints; replace with typed IDs before auditing, ${textMentionLeads.length} items):`,
      ...textShown.map(
        entry =>
          `  - [${entry.category}] ${entry.name}: ${entry.qualifyingHits} text-match hit(s) (newest id=${entry.newestId ?? 'unknown'}, date=${entry.newestDate ?? 'unknown'})`,
      ),
    );
    if (textMentionLeads.length > textShown.length) {
      lines.push(`  ... and ${textMentionLeads.length - textShown.length} more (pass --full-queues to list all)`);
    }
  }

  lines.push('', `Capture Needed Queue (${captureNeeded.length} items):`);
  for (const entry of neededShown) {
    lines.push(`  - [${entry.category}] ${entry.name} (${entry.targetMode}) | hints: ${entry.hints.join(', ')}`);
    for (const step of entry.steps) {
      lines.push(`      * ${step}`);
    }
  }
  if (captureNeeded.length > neededShown.length) {
    lines.push(`  ... and ${captureNeeded.length - neededShown.length} more (pass --full-queues to list all)`);
  }

  lines.push('', 'Stale, Wiki-Update & Drift Status:');
  if (indexStaleWarning) {
    lines.push(`  Index freshness warning: ${indexStaleWarning}`);
  }
  if (staleAspects.length > 0) {
    lines.push(`  Stale aspects (${staleAspects.length}):`);
    for (const s of staleAspects) {
      lines.push(`    - [${s.category}] ${s.name}#${s.aspect}: ${s.notes}`);
    }
  }
  if (wikiStaleAlerts.length > 0) {
    lines.push(`  Wiki update newer than newest dated qualifying capture (${wikiStaleAlerts.length}):`);
    for (const alert of wikiStaleAlerts) {
      lines.push(
        `    - [${alert.category}] ${alert.name}: Wiki changed ${alert.latestChangeDate} > newest dated capture ${alert.newestQualifyingDate}`,
      );
    }
  }
  if (undatedCaptureAlerts.length > 0) {
    lines.push(`  Stale-suspect (qualifying captures lack recorded captureDate, ${undatedCaptureAlerts.length}):`);
    for (const alert of undatedCaptureAlerts) {
      lines.push(
        `    - [${alert.category}] ${alert.name}: Wiki changed ${alert.latestChangeDate}; qualifying capture date unknown`,
      );
    }
  }
  if (driftWarnings.length > 0) {
    lines.push(`  Code/cache drift warnings (${driftWarnings.length}):`);
    for (const warning of driftWarnings) {
      lines.push(`    - ${warning}`);
    }
  }
  if (driftSkipped.length > 0) {
    lines.push(`  Git drift skipped for ${driftSkipped.length} item(s)${shallow ? ' (shallow clone)' : ''}:`);
    for (const skip of driftSkipped) {
      lines.push(`    - ${skip}`);
    }
  }
  if (untrackedItems.length > 0) {
    lines.push(`  Inventory items without parity block (${untrackedItems.length}): ${untrackedItems.slice(0, 10).join(', ')}${untrackedItems.length > 10 ? ` ... and ${untrackedItems.length - 10} more` : ''}`);
  }
  if (missingWikiItems.length > 0) {
    lines.push(`  Unresolved OSRS Wiki URLs (${missingWikiItems.length}):`);
    for (const m of missingWikiItems) {
      lines.push(`    - [${m.category}] ${m.name}: ${m.url}`);
    }
  }
  if (staleImplementedInWarnings.length > 0) {
    const shownStale = staleImplementedInWarnings.slice(0, queueLimit);
    lines.push(`  Stale implementedIn paths in osrs-progress.json (${staleImplementedInWarnings.length}):`);
    for (const w of shownStale) {
      lines.push(`    - ${w.key}: ${w.path}`);
    }
    if (staleImplementedInWarnings.length > shownStale.length) {
      lines.push(`    ... and ${staleImplementedInWarnings.length - shownStale.length} more (pass --full-queues to list all)`);
    }
  }
  if (
    !indexStaleWarning &&
    untrackedItems.length === 0 &&
    missingWikiItems.length === 0 &&
    staleAspects.length === 0 &&
    wikiStaleAlerts.length === 0 &&
    undatedCaptureAlerts.length === 0 &&
    driftWarnings.length === 0 &&
    driftSkipped.length === 0 &&
    staleImplementedInWarnings.length === 0
  ) {
    lines.push('  (none)');
  }

  return lines.join('\n');
}

function main() {
  const knownFlags = new Set(['--report', '--check-drift', '--full-queues']);
  const rawArgs = process.argv.slice(2);
  for (const arg of rawArgs) {
    if (!knownFlags.has(arg)) {
      console.error(`Unknown argument: ${arg}\nUsage: node scripts/check-parity-ledger.mjs [--report] [--check-drift] [--full-queues]`);
      process.exit(2);
    }
  }
  const args = new Set(rawArgs);
  const checkDrift = args.has('--check-drift');
  const report = args.has('--report');
  const fullQueues = args.has('--full-queues');
  const result = validateLedger({ checkDrift });
  const aspectCount = result.trackedItems.reduce((sum, it) => sum + it.parity.aspects.length, 0);

  if (report) {
    console.log(formatReport({ ...result, fullQueues }));
  } else {
    const extras = [];
    if (result.censusSummary) extras.push('census summary');
    if (result.protocolAndEngine) extras.push(`${result.protocolAndEngine.entries.length} protocol/engine entries`);
    const extraSuffix = extras.length > 0 ? `, plus ${extras.join(' and ')}` : '';
    console.log(
      `Parity ledger valid: ${result.trackedItems.length} parity-tracked items, ${aspectCount} aspects (index ${result.generatedDate})${extraSuffix}.`,
    );
    if (result.staleImplementedInWarnings.length > 0) {
      console.log(`Note: ${result.staleImplementedInWarnings.length} pre-existing stale implementedIn path(s) in osrs-progress.json (use --report to inspect).`);
    }
    if (checkDrift) {
      if (result.driftWarnings.length > 0) {
        console.log(`Drift warnings (${result.driftWarnings.length}):`);
        for (const w of result.driftWarnings) console.log(`  - ${w}`);
      }
      if (result.driftSkipped.length > 0) {
        console.log(`Drift skipped (${result.driftSkipped.length}):`);
        for (const s of result.driftSkipped) console.log(`  - ${s}`);
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
