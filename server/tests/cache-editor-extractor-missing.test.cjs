// Run after `yarn build`, from server/: node --test tests/cache-editor-extractor-missing.test.cjs
//
// Browser-hosted worlds do not ship server/scripts, so the Model Extractor can be absent: the cache
// editor's plugin must still load, and only an extract call reports that it is unavailable.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Module = require("node:module");

test("a world without the Model Extractor still loads the cache editor and fails only extract calls", () => {
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function (request, ...rest) {
    if (/model-extractor[\\/]ModelExtractor\.cjs$/.test(request)) {
      throw Object.assign(new Error(`Cannot find module '${request}'`), { code: "MODULE_NOT_FOUND" });
    }
    return resolve.call(this, request, ...rest);
  };
  try {
    const { createExtract } = require("../plugins/tools/cache-editor/Extract.CacheEditor.cjs");
    require("../plugins/tools/cache-editor/Authoring.CacheEditor.plugin.js");
    const extract = createExtract({}, "unused-root");
    for (const call of [() => extract.details("item", 4151), () => extract.extract("item", 4151, "whip")]) {
      assert.throws(call, (failure) => failure.status === 501 && /Model Extractor is not available/.test(failure.message));
    }
    assert.throws(() => extract.details("varbit", 1), /nothing to extract/, "other validation still applies");
  } finally {
    Module._resolveFilename = resolve;
  }
});
test("a module the extractor needs that is missing still reports its own error", () => {
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function (request, parent, ...rest) {
    if (request === "./animations.cjs" && /ModelExtractor\.cjs$/.test(parent?.filename ?? "")) {
      const failure = new Error(`Cannot find module '${request}'\nRequire stack:\n- ${parent.filename}`);
      throw Object.assign(failure, { code: "MODULE_NOT_FOUND", requireStack: [parent.filename] });
    }
    return resolve.call(this, request, parent, ...rest);
  };
  try {
    for (const key of Object.keys(require.cache)) if (/model-extractor[\\/]|Extract\.CacheEditor\.cjs$/.test(key)) delete require.cache[key];
    const { createExtract } = require("../plugins/tools/cache-editor/Extract.CacheEditor.cjs");
    const extract = createExtract({}, "unused-root");
    assert.throws(() => extract.details("item", 4151), (failure) => failure.status !== 501 && /animations\.cjs/.test(failure.message));
  } finally {
    Module._resolveFilename = resolve;
  }
});
