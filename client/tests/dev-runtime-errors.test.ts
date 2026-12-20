import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const { shouldShowRuntimeError } = createRequire(__filename)("../config/devRuntimeErrors.js");

test("the dev overlay ignores opaque browser-injected Script error events", () => {
    // webpack-dev-server rebuilds the filter from its source text in the browser client.
    const serialized = new Function(
        `var callback = ${shouldShowRuntimeError.toString()};\nreturn callback;`,
    )() as (error: unknown) => boolean;

    for (const filter of [shouldShowRuntimeError, serialized]) {
        assert.equal(filter(new Error("Script error.")), false);
        assert.equal(filter(new Error("Script error")), false);
        assert.equal(filter(new Error("  Script error.  ")), false);

        assert.equal(filter(new Error("Script error. at x")), true);
        assert.equal(filter(new Error("boom")), true);
        assert.equal(filter(new Error("")), true);
        assert.equal(filter(undefined), true);
    }
});

test("the dev overlay still ignores AbortError", () => {
    const abort = new DOMException("aborted", "AbortError");
    assert.equal(shouldShowRuntimeError(abort), false);
    assert.equal(
        shouldShowRuntimeError(new DOMException("not aborted", "TimeoutError")),
        true,
    );
});
