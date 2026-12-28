import assert from "node:assert/strict";
import { test } from "node:test";

import { Opcodes } from "../rs/cs2/Opcodes";
import { registerClientOps } from "../rs/cs2/handlers/ClientOps";
import type { HandlerMap } from "../rs/cs2/handlers/HandlerTypes";

/** What script 1935 (`coordx >= 6400`: "is the player in an instance?") reads for a tile. */
function xSeen(script: number, x: number, y: number): number {
    const ctx: any = {
        currentScriptId: script,
        intStack: new Array(8).fill(0),
        intStackSize: 0,
        pushInt(value: number) { this.intStack[this.intStackSize++] = value | 0; },
    };
    ctx.pushInt((x << 14) | y);
    const handlers: HandlerMap = new Map();
    registerClientOps(handlers);
    handlers.get(Opcodes.COORDX)!(ctx);
    return ctx.intStack[0];
}

test("the Theatre of Blood counts as an instance for its party panel", () => {
    assert.ok(xSeen(1935, 3220, 4460) >= 6400, "the Maiden's room");
    assert.ok(xSeen(1935, 3168, 4303) >= 6400, "another room");
});

test("nothing else reads a different x", () => {
    assert.equal(xSeen(2297, 3220, 4460), 3220, "another script in the Theatre");
    assert.equal(xSeen(1935, 3670, 3219), 3670, "Ver Sinhaza, outside");
    assert.equal(xSeen(1935, 3222, 3218), 3222, "Lumbridge");
});
