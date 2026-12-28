import assert from "node:assert/strict";
import { test } from "node:test";
import { createScriptEvent, ExecutionState } from "../rs/cs2/Cs2Vm";
import { resolveTextTemplates } from "../rs/font/textTemplates";
import { createCacheVm } from "../scripts/cache/cs2-sweep";

// Issue #7965: each skill of the stats tab (interface 320) runs script 393 on load, which builds
// its hover tooltip (395) and hands it to script 992 as onMouseRepeat arguments. The values
// string defines int_0 twice: first the skill's XP, then the next level's XP.
test("the stats tab tooltip shows the XP, the next level's XP and what remains", () => {
    const { vm } = createCacheVm();
    const errors: string[] = [];
    vm.logError = (error: any) => errors.push(`${error?.message} script=${error?.scriptId} pc=${error?.pc}`);
    const XP = 167_490; // Thieving 55, as in the issue's screenshot.
    vm.context.getStatXp = () => XP;
    vm.context.getStatBase = vm.context.getStatLevel = vm.context.getStatBoosted = () => 55;
    const widgetManager = vm.context.widgetManager;
    widgetManager.rootInterface = 320;
    const tooltips = new Map<string, string>();
    for (const widget of widgetManager.getGroup(320).widgetsByUid.values()) {
        const onLoad = widget.onLoad;
        if (!Array.isArray(onLoad) || onLoad[0] !== 393) continue;
        vm.executionState = ExecutionState.FINISHED;
        vm.intStackSize = vm.stringStackSize = 0;
        vm.runScriptEvent(createScriptEvent({ args: [393, widget.uid, ...onLoad.slice(2)], widget }), 200000);
        const repeat = widget.onMouseRepeat;
        if (Array.isArray(repeat) && repeat[0] === 992) tooltips.set(String(repeat[4]).split(" ")[0], String(repeat[5]));
    }
    assert.deepEqual(errors, []);
    assert.equal(tooltips.size, 24, [...tooltips.keys()].join(","));
    const thieving = tooltips.get("Thieving");
    assert.ok(thieving, [...tooltips.keys()].join(","));
    assert.equal(resolveTextTemplates(thieving), "167,490|184,040|16,550");
});
