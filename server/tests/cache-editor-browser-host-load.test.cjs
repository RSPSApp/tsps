// Run after `yarn build`: node --test tests/cache-editor-browser-host-load.test.cjs
//
// A browser-hosted world mounts server/plugins but not server/scripts. The Cache Editor authoring
// plugin must still load there; only an actual extraction request needs the standalone Model
// Extractor (issue #8819).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Module = require("node:module");

test("the Cache Editor authoring plugin loads without server/scripts, and extraction answers 503", () => {
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function (request, parent, ...rest) {
    if (String(request).includes("scripts/model-extractor/ModelExtractor.cjs")) {
      const failure = new Error(`Cannot find module '${request}'`);
      failure.code = "MODULE_NOT_FOUND";
      throw failure;
    }
    return resolve.call(this, request, parent, ...rest);
  };
  const extractPath = require.resolve("../plugins/tools/cache-editor/Extract.CacheEditor.cjs");
  const authoringPath = require.resolve("../plugins/tools/cache-editor/Authoring.CacheEditor.plugin.js");
  delete require.cache[extractPath];
  delete require.cache[authoringPath];
  try {
    const Extract = require(extractPath);
    const Authoring = require(authoringPath);
    assert.equal(typeof Extract.createExtract, "function");
    assert.equal(typeof Authoring.createAuthoring, "function", "the authoring plugin itself loads");
    assert.equal(typeof Authoring.createAuthoring({}, "/tmp").handle, "function");
    let failure = null;
    try {
      Extract.createExtract({}, "/tmp").details("item", 4151);
    } catch (caught) {
      failure = caught;
    }
    assert.equal(failure?.status, 503);
    assert.match(failure?.message ?? "", /Model Extractor/);
  } finally {
    Module._resolveFilename = resolve;
    delete require.cache[extractPath];
    delete require.cache[authoringPath];
  }
});
