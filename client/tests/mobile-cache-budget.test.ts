import assert from "node:assert/strict";
import test from "node:test";

import {
    MOBILE_SPARSE_CACHE_BUDGET_BYTES,
    MOBILE_SPARSE_CACHE_BUDGET_MB,
    resolveMobileCacheBudgetBytes,
} from "../game/performance/MobileCacheBudget";

test("the sparse-cache test cap is always on for handheld devices and desktop stays unlimited", () => {
    assert.equal(MOBILE_SPARSE_CACHE_BUDGET_MB, 48);
    assert.equal(MOBILE_SPARSE_CACHE_BUDGET_BYTES, 48 * 1_048_576);
    assert.equal(resolveMobileCacheBudgetBytes(true), 48 * 1_048_576);
    assert.equal(resolveMobileCacheBudgetBytes(false), undefined);
});
