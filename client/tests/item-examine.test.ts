import { strict as assert } from "node:assert";
import { itemExamineText, type ItemExamineDefinition } from "../game/itemExamine";

// Cache-shaped rows for the three gold bar forms and a few edge cases.
const DEFS: Record<number, ItemExamineDefinition> = {
    2357: { name: "Gold bar", examine: "It's a bar of gold." },
    2358: { name: "Gold bar", noteTemplate: 799 },
    13890: { name: "Gold bar", placeholderTemplate: 14401, placeholder: 2357 },
    1: { name: "Toolkit", examine: "Good for repairing broken cannons." },
    2: { name: "No text" },
    3: { name: "Missing base", placeholderTemplate: 1, placeholder: 999 },
    4: { name: "null", examine: "null" },
};

const load = (id: number) => DEFS[id];

assert.equal(itemExamineText(2357, load), "It's a bar of gold.", "a real item keeps its cache examine");
assert.equal(itemExamineText(2358, load), "Swap this note at any bank for the equivalent item", "a note uses the shared line");
assert.equal(itemExamineText(13890, load), "It's a bar of gold.", "a placeholder examines as its real item");
assert.equal(itemExamineText(2, load), "No text", "an item with no examine falls back to its name");
assert.equal(itemExamineText(3, load), null, "a placeholder whose base is unknown has nothing to show");
assert.equal(itemExamineText(4, load), null, "a null item has nothing to show");
assert.equal(itemExamineText(999, load), null, "an unknown item has nothing to show");

console.log("item-examine tests passed");
