// Run after `yarn build`: node --test tests/archived-hosted-world-cache.test.cjs
//
// A browser-hosted world runs on a copy of the cache with the configs, the maps and the names, and no index of models
// or client scripts. The additions every world has (data/definitions/cache-additions.json) carry some of both.
const assert = require('node:assert/strict');
const path = require('node:path');
const { afterEach, before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { IndexType } = require('../dist/game/cache/codec/rs/cache/IndexType');
const { ArchivedDefinitionRegistry } = require('../dist/game/cache/codec/rs/config/ArchivedDefinitionRegistry');

const META_INDEX = 255;
const MISSING = [IndexType.DAT2.models, IndexType.DAT2.clientScript];
let store, read;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  store = CachePipeline.getStore();
  read = store.read;
});
afterEach(() => {
  store.read = read;
  CacheDefinitions.state = undefined;
});

/** The store answers for a missing index as FileStore does: no bytes. */
function withoutModelsAndScripts() {
  store.read = function (index, archive) {
    const missing = index === META_INDEX ? MISSING.includes(archive) : MISSING.includes(index);
    return missing ? new Int8Array(0) : read.call(this, index, archive);
  };
  CacheDefinitions.state = undefined;
}

test('the definitions load on a cache without models and scripts, additions included', () => {
  const [bundle] = CacheDefinitions.getCacheAdditions();
  assert.ok(bundle.files.some((file) => file.kind === 'script' && file.expectedCurrentCrc !== undefined), 'the additions replace a script');
  const full = CacheDefinitions.getDefinitionArchiveFiles().length;
  withoutModelsAndScripts();
  assert.ok(CacheDefinitions.getObjId('xmas26_wrapping_paper') > 0);
  assert.equal(CacheDefinitions.getDefinitionArchiveFiles().length, full, 'every carried file is still served');
});

test('a script that differs from the one a bundle was made for is still refused where the cache has scripts', () => {
  const [bundle] = CacheDefinitions.getCacheAdditions();
  const { archiveContext } = CacheDefinitions.getState();
  const files = bundle.files.map((file) => file.kind === 'script' && file.expectedCurrentCrc !== undefined
    ? { ...file, expectedCurrentCrc: file.expectedCurrentCrc ^ 1 } : file);
  assert.throws(() => new ArchivedDefinitionRegistry(archiveContext).replace([{ ...bundle, files }]),
    /Archived script \d+ does not match the current cache file/);
});