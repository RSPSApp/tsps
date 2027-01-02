// Generated from the Quest Helper Hub plugin by server/scripts/sync-quest-helper.cjs.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.bankTab = bankTab;
// QuestHelperBankTagService and BankTabItem. The bank displays every requirement,
// while the Grand Exchange uses only IDs from the missing-items pass.
const Evaluate_1 = require("./Evaluate");
function bankTab(graph, panels, snapshot, memory, check) {
    if (!panels.length)
        return { sections: [], missingItems: [] };
    const node = (ref) => graph.nodes[ref.ref];
    const visible = (ref) => !check(node(ref).conditionToHide);
    const quantities = new Map();
    const stacks = new Map();
    for (const container of [snapshot.equipment, snapshot.inventory, snapshot.bank]) {
        for (const item of container ?? []) {
            if (!item || item.id < 0 || item.quantity <= 0)
                continue;
            quantities.set(item.id, (quantities.get(item.id) ?? 0) + item.quantity);
            stacks.set(item.id, (stacks.get(item.id) ?? 0) + 1);
        }
    }
    function allIds(item) {
        return [...new Set([item.id, ...item.alternateItems ?? []])];
    }
    // Unlike the tick on the tab, an alternative can qualify while stored in the bank.
    function owned(ref) {
        const item = node(ref);
        if (item.itemRequirements) {
            const parts = item.itemRequirements;
            return item.logicType === "AND" ? parts.every(owned) : parts.some(owned);
        }
        const count = allIds(item).reduce((sum, id) => sum + (item.charges?.[id] != null
            ? item.charges[id] * (stacks.get(id) ?? 0) : quantities.get(id) ?? 0), 0);
        return count >= (0, Evaluate_1.adjustedQuantity)(item, memory);
    }
    function expand(ref, name) {
        const item = node(ref);
        const parts = item.itemRequirements;
        if (parts) {
            if (item.logicType === "AND")
                return parts.flatMap(part => expand(part));
            if (item.logicType !== "OR")
                return [];
            const candidates = parts.filter(visible);
            const match = candidates.find(owned);
            if (match)
                return expand(match);
            return candidates.length ? expand(candidates[0], name ?? item.name) : expand(parts[0]);
        }
        const ids = allIds(item);
        if (item.displayItemId == null && ids.includes(-1))
            return [];
        const id = quantities.has(item.displayItemId) ? item.displayItemId : ids.find(id => quantities.has(id)) ?? item.id;
        const displayId = id === -1 ? item.displayItemId : id;
        return [{
                quantity: (0, Evaluate_1.adjustedQuantity)(item, memory), text: name ?? item.name, displayId, itemIds: [displayId],
                ...(item.tooltip != null && { details: item.tooltip }), met: check(ref) === true,
            }];
    }
    const shown = panels.filter(panel => !check(panel.hideCondition));
    function sections(onlyMissing) {
        const result = [];
        const filter = (refs, fallback = false) => (refs ?? []).filter(ref => {
            const item = ref && node(ref);
            return item?.type.startsWith("requirements.item.") && Number.isInteger(item.id) && visible(ref)
                && (!onlyMissing || !(fallback ? check(ref) : owned(ref)));
        });
        const rows = (refs) => refs.flatMap(ref => expand(ref));
        const recommended = filter(graph.recommended);
        if (recommended.length)
            result.push({ name: "Recommended items", items: rows(recommended), recommendedItems: [] });
        for (const panel of shown) {
            const items = filter(panel.requirements);
            if (items.length)
                result.push({
                    name: panel.header, items: rows(items), recommendedItems: rows(filter(panel.recommended)),
                });
        }
        // The upstream fallback evaluates carried items, even when a bank snapshot is present.
        if (!result.length || (result.length === 1 && result[0].name === "Recommended items")) {
            result.push({ name: "Required items", items: rows(filter(graph.items, true)), recommendedItems: [] });
        }
        return result;
    }
    const missing = sections(true).flatMap(section => section.items.map(item => item.displayId));
    return { sections: sections(false), missingItems: [...new Set(missing)] };
}
