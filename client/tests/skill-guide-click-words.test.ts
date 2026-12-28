import assert from "node:assert/strict";
import { test } from "node:test";
import { createScriptEvent, ExecutionState } from "../rs/cs2/Cs2Vm";
import { Opcodes } from "../rs/cs2/Opcodes";
import { resolveTextTemplates } from "../rs/font/textTemplates";
import { createCacheVm } from "../scripts/cache/cs2-sweep";

// The skill guide (interface 860, script 9150) splits each overview into one widget per word
// (scripts 9183, 9187). The overview starts with <bool_m=0> and later says
// <cond,!bool_m,click,tap>. Native string_split (opcode 8018) places templates before
// splitting, so the desktop words stay "click" and "clicking".
test("the skill guide overview says click, not tap, on desktop", () => {
    const { vm } = createCacheVm();
    const errors: string[] = [];
    vm.logError = (error: any) => errors.push(`${error?.message} script=${error?.scriptId} pc=${error?.pc}`);
    vm.context.widgetManager.rootInterface = 161;
    vm.context.widgetManager.getGroup(860);
    const texts: string[] = [];
    const setText = vm.handlers.get(Opcodes.CC_SETTEXT);
    vm.handlers.set(Opcodes.CC_SETTEXT, (ctx: any, ...rest: any[]) => {
        texts.push(String(ctx.stringStack[ctx.stringStackSize - 1]));
        return setText(ctx, ...rest);
    });
    for (const skill of [4, 7, 13, 15, 18]) {
        vm.executionState = ExecutionState.FINISHED;
        vm.intStackSize = vm.stringStackSize = 0;
        vm.runScriptEvent(createScriptEvent({ args: [9150, skill, (860 << 16) | 14] }), 2_000_000);
    }
    assert.deepEqual(errors, []);
    const words = texts.map((text) => resolveTextTemplates(text));
    assert.ok(words.includes("click"), "no click word drawn");
    assert.ok(words.includes("clicking"), "no clicking word drawn");
    assert.deepEqual(words.filter((word) => word === "tap" || word === "tapping"), []);
});
