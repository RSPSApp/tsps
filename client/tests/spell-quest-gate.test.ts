import assert from "node:assert/strict";
import { ObjType } from "../rs/config/objtype/ObjType";
import { registerClientOps } from "../rs/cs2/handlers/ClientOps";
import { Opcodes } from "../rs/cs2/Opcodes";
import { _51_ARDOUGNE_TELEPORT } from "../runelite/api/gameval/ItemID";
import { ELENAQUEST } from "../runelite/api/gameval/VarPlayerID";

const spell: any = Object.create(ObjType.prototype);
Object.defineProperty(spell, "id", { value: 25511 });
spell.params = new Map([[596, 1], [1189, 81]]);
spell.post();
assert.equal(spell.params.get(1189), 81, "spells keep the cache's quest requirement");

const item: any = Object.create(ObjType.prototype);
item.params = new Map([[1189, 81]]);
item.post();
assert.equal(item.params.has(1189), true);

const thrall: any = Object.create(ObjType.prototype);
Object.defineProperty(thrall, "id", { value: 25511 });
thrall.params = new Map([[596, 1], [365, 558], [366, 5], [367, 556], [368, 10], [369, 564], [370, 1]]);
thrall.post();
assert.deepEqual([...thrall.params.entries()].filter(([key]) => key >= 365 && key <= 370 || key === 606 || key === 607), [
    [365, 25818], [366, 1], [367, 558], [368, 5], [369, 556], [370, 10], [606, 564], [607, 1],
]);

const handlers = new Map();
registerClientOps(handlers as never);
const invTotal = handlers.get(Opcodes.INV_TOTAL) as (ctx: any) => void;

const bookRequirementCount = (scriptId: number, backpackBooks: number, equippedBooks: number, backpackGrimoires = 0, equippedGrimoires = 0, itemId = 25818, inventoryId = 93): number => {
    const ctx: any = {
        currentScriptId: scriptId,
        intStack: Int32Array.from([inventoryId, itemId]),
        intStackSize: 2,
        getInventory: (id: number) => id === 93
            ? { count: (item: number) => item === 25818 ? backpackBooks : item === 26551 ? backpackGrimoires : 0 }
            : id === 94
                ? { count: (item: number) => item === 25818 ? equippedBooks : item === 26551 ? equippedGrimoires : 0 }
                : undefined,
        pushInt(value: number) {
            this.intStack[this.intStackSize++] = value;
        },
    };
    invTotal(ctx);
    return ctx.intStack[0];
};

assert.equal(bookRequirementCount(19, 0, 1), 1);
assert.equal(bookRequirementCount(19, 0, 0, 1), 1, "inventory grimoire fulfils the thrall book requirement");
assert.equal(bookRequirementCount(19, 1, 0), 1);
assert.equal(bookRequirementCount(19, 0, 0, 0, 1), 1, "equipped grimoire also matches server eligibility");
assert.equal(bookRequirementCount(19, 0, 0), 0);
assert.equal(bookRequirementCount(19, 2, 1, 3, 1), 7, "counts remain additive across both inventories");
assert.equal(bookRequirementCount(9346, 0, 0, 1), 0, "ordinary inventory scripts do not substitute a grimoire for the book");
assert.equal(bookRequirementCount(19, 0, 0, 1, 0, 26551), 1, "counting the grimoire itself is unchanged");
assert.equal(bookRequirementCount(19, 0, 0, 1, 0, 25819), 0, "noted book does not qualify");
assert.equal(bookRequirementCount(19, 0, 0, 1, 0, 25818, 94), 0, "equipment inventory requests are not rewritten");
assert.equal(bookRequirementCount(9346, 0, 1), 0);
assert.equal(bookRequirementCount(9346, 1, 0), 1);

console.log("spell quest gate test passed");

// Run the same cache predicate the spell icon and spellbook filter use.
{
    const { createCacheVm } = require("../scripts/cache/cs2-sweep");
    const { vm } = createCacheVm();
    const varps = vm.context.varManager;
    const bypass = 6244;
    const questRequirement = vm.context.loadScript(4128);
    for (const [stage, worldBypasses, expected] of [[0, 0, 0], [30, 0, 1], [0, 1, 1], [0, 0, 0]]) {
        varps.setVarp(ELENAQUEST, stage);
        varps.setVarp(bypass, worldBypasses);
        vm.run(questRequirement, [_51_ARDOUGNE_TELEPORT]);
        assert.equal(vm.lastError, null);
        assert.equal(vm.intStackSize, 1);
        assert.equal(vm.intStack[0], expected, `Plague City stage ${stage}, bypass ${worldBypasses}`);
        assert.equal(varps.getVarp(ELENAQUEST), stage, "spell availability must not rewrite quest progress");
    }
}

// Run the cache requirement script itself, as the thrall icon and component tooltip do.
{
    const { createCacheVm } = require("../scripts/cache/cs2-sweep");
    const { Inventory } = require("../rs/inventory/Inventory");
    const { vm } = createCacheVm();
    assert.equal(vm.context.objTypeLoader.load(26551).name, "Arcane grimoire");
    const backpack = new Inventory(28);
    const equipment = new Inventory(14);
    vm.context.inventories = new Map([[93, backpack], [94, equipment]]);
    for (const [carried, worn, expected] of [[-1, -1, 0], [26551, -1, 1], [-1, 26551, 1], [25818, -1, 1], [-1, 25818, 1], [26552, -1, 0]]) {
        backpack.setSlot(0, carried, carried < 0 ? 0 : 1);
        equipment.setSlot(5, worn, worn < 0 ? 0 : 1);
        vm.run(vm.context.loadScript(19), [25818, 25511, 0]);
        assert.equal(vm.lastError, null);
        assert.equal(vm.intStackSize, 1);
        assert.equal(vm.intStack[0], expected, `native thrall requirement with carried ${carried} and worn ${worn}`);
    }
}
console.log("native cache thrall book requirement passed");
