// Generated from the Quest Helper Hub plugin by server/scripts/sync-quest-helper.cjs.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.supportsStep = supportsStep;
exports.present = present;
const Bank_1 = require("./Bank");
const Puzzles_1 = require("./Puzzles");
const Evaluate_1 = require("./Evaluate");
const targetKinds = {
    "steps.NpcStep": "npc",
    "steps.ObjectStep": "object",
    "steps.ItemStep": "item",
    "steps.DetailedQuestStep": "tile",
    "steps.WidgetStep": "tile",
    "steps.TileStep": "tile",
    "steps.DigStep": "tile",
    "steps.EmoteStep": "tile",
    "steps.NpcEmoteStep": "npc",
    "steps.MultiNpcStep": "npc",
    "steps.NpcFollowerStep": "npc",
    "steps.SailStep": "tile",
    "steps.WorldEntityStep": "tile",
    "steps.QuestSyncStep": "tile",
    "steps.QuestStep": "tile",
};
function supportsStep(node) {
    if (node.type.startsWith("helpers."))
        return (0, Puzzles_1.supportsPuzzle)(node);
    return !!targetKinds[node.type] || ["steps.ConditionalStep", "steps.PuzzleWrapperStep",
        "steps.BoardShipStep", "steps.PortTaskStep", "steps.ReorderableConditionalStep"].includes(node.type);
}
function ids(values) {
    return [...new Set(values.filter(id => Number.isInteger(id) && id >= 0))];
}
function point(tile) {
    if (tile && tile[2] >= 0 && tile[2] <= 3)
        return { x: tile[0], y: tile[1], plane: tile[2] };
}
function reward(r) {
    switch (r.type) {
        case "rewards.QuestPointReward":
            return { type: "QUEST_POINT", text: r.points + (r.points === 1 ? " Quest Point" : " Quest Points") };
        case "rewards.UnlockReward":
            return { type: "UNLOCK", text: r.unlock };
        case "rewards.ItemReward":
            return { type: "ITEM", text: (r.quantity > 1 ? r.quantity + " x " : "") + r.name };
        case "rewards.ExperienceReward":
            if (!r.skill)
                return;
            const skill = r.skill[0] + r.skill.slice(1).toLowerCase();
            return { type: "EXPERIENCE", text: r.experience.toLocaleString("en-US") + " " + skill + " Experience" + (r.lamp ? " Lamp" : "") };
    }
}
function present(graph, index, request, memory = {}) {
    const raw = graph.nodes[index];
    if (!raw || !supportsStep(raw))
        return;
    const kind = targetKinds[raw.baseStep ?? raw.type];
    if (!kind)
        return;
    const { snapshot, session, sequence, questKey } = request;
    const path = memory.path ?? [index];
    const puzzle = (0, Puzzles_1.puzzleView)(graph, path, request, memory, id => (0, Evaluate_1.findWidget)(snapshot.widgets ?? [], id));
    const step = puzzle.step;
    const shown = path.map(i => graph.nodes[i])
        .find(n => n.shouldConsiderSubStepsForSidebarHighlight === false && !n.passthroughText) ?? step;
    if (puzzle.overrides.size) {
        graph = { ...graph, nodes: graph.nodes.slice() };
        for (const [ref, value] of puzzle.overrides)
            graph.nodes[ref] = value;
    }
    const node = (r) => graph.nodes[r?.ref];
    const rows = (refs) => (refs ?? []).map(node).filter(Boolean);
    // Presentation checks must not latch a future step's one-shot condition.
    const view = { ...memory, passed: { ...memory.passed }, profile: { ...memory.profile } };
    const check = (r) => r && (0, Evaluate_1.checkRequirement)(graph, r.ref, snapshot, view);
    const itemIds = (r) => ids([r.id, ...(r.alternateItems ?? [])]);
    function requirements(refs) {
        const result = [];
        for (const ref of new Set((refs ?? []).map(r => r?.ref))) {
            const r = graph.nodes[ref];
            if (!r || check(r.conditionToHide))
                continue;
            const item = r.type.startsWith("requirements.item.") && Number.isInteger(r.id);
            const label = r.displayText ?? r.name ?? r.text ?? r.quest?.replaceAll("_", " ");
            if (typeof label !== "string" || !label)
                continue;
            const quantity = (0, Evaluate_1.adjustedQuantity)(r, memory);
            const name = item && quantity >= 0 ? quantity + " x " + label : label;
            const met = check({ ref });
            result.push({
                name, met: met === true, state: met == null ? "neutral" : met ? "pass" : "fail",
                ...(item && { ids: itemIds(r), quantity }),
                ...(typeof r.tooltip === "string" && { tooltip: r.tooltip }),
            });
        }
        return result;
    }
    /** QuestStep, DetailedQuestStep and ConditionalStep.makeOverlayHint: the on-screen panel's lines. */
    function overlayPanel(text) {
        const line = (left, leftColor) => ({ kind: "line", left, ...(leftColor && { leftColor }) });
        const body = (values) => values.filter(Boolean).map(value => line(personalize(value), "#bebebe"));
        // The steps that lead to this one put their text before it, and their requirements after its own.
        const outer = path.filter(i => i !== index).map(i => graph.nodes[i]).filter(n => n.type !== "steps.PuzzleWrapperStep");
        const listed = (title, refs = []) => {
            const lines = refs.filter(Boolean).filter((r, i, all) => all.findIndex(other => other.ref === r.ref) === i).flatMap(ref => {
                const [row] = requirements([ref]), r = node(ref);
                if (!row)
                    return [];
                const coloured = (left) => ({ ...line(left), state: row.state });
                return [coloured(row.name),
                    ...(r.mustBeEquipped ? [coloured("(equipped)")] : r.mustBeUnequipped ? [coloured("(unequipped)")] : []),
                    ...(row.ids && row.tooltip && !row.met ? [line("- " + row.tooltip, "#808080")] : [])];
            });
            return lines.length ? [line(title), ...lines] : [];
        };
        return [
            line(graph.name ?? questKey), ...body(outer.flatMap(n => n.text ?? [])), ...(text[0] ? [line("")] : []),
            ...body(step.overlayText?.length ? step.overlayText : text),
            ...(step.hideRequirements ? [] : [
                ...listed("Requirements:", [...(step.requirements ?? []), ...outer.flatMap(n => n.requirements ?? [])]),
                ...listed("Recommended:", step.recommended), ...listed("Teleports:", step.teleport),
            ]),
        ];
    }
    const required = requirements(step.requirements);
    const mapPoint = point(node(step.definedPoint)?.worldPoint);
    const id = kind === "npc" ? step.npcID : kind === "object" ? step.objectID : undefined;
    const targetIds = kind === "item" ? ids(required.flatMap(r => r.quantity >= 0 ? r.ids ?? [] : []))
        : ids([id, ...(step.alternateNpcIDs ?? step.alternateObjectIDs ?? [])]);
    const targets = [];
    if (mapPoint || targetIds.length)
        targets.push({
            kind, ...mapPoint, ...(id >= 0 && { id }), ...(targetIds.length && { ids: targetIds }),
            ...(kind === "npc" && step.maxRoamRange > 0 && { roam: step.maxRoamRange }),
        });
    for (const tile of rows(step.markedTiles)) {
        const at = point(tile.worldPoint);
        if (at)
            targets.push({ kind: "tile", marked: true, ...at });
    }
    const choiceRules = new Map(), widgetHighlights = puzzle.highlights;
    const personalize = (value) => value.replace(/\{playerName\}/g, () => snapshot.localPlayer?.name ?? "");
    for (const rule of puzzle.rules)
        choiceRules.set(JSON.stringify(rule), rule);
    for (const text of puzzle.choices)
        choiceRules.set(text, { groupId: 219, childId: 1, text, number: true });
    if (step.type === "helpers.quests.dreammentor.SelectingCombatGear") {
        const ids = (0, Evaluate_1.cyrisusEquipment)(snapshot);
        const bank = (0, Evaluate_1.findWidget)(snapshot.widgets ?? [], 17039402);
        for (const [child, item] of (bank?.dynamicChildren ?? bank?.children ?? []).entries()) {
            if (ids?.includes(item?.itemId))
                widgetHighlights.push({ kind: "step", id: 17039402, child });
        }
    }
    const inventory = [], always = [], outsideQuestTab = [];
    for (const current of path.map(i => i === index ? step : graph.nodes[i])) {
        for (const c of rows(node(current.choices)?.choices).concat(rows(node(current.widgetChoices)?.choices))) {
            if (c.expectedPreviousLine && !snapshot.dialogueHistory?.at(-1)?.includes(c.expectedPreviousLine))
                continue;
            const text = c.varbitId >= 0
                ? c.varbitValueToAnswer?.find(([v]) => v === snapshot.varbits?.[c.varbitId])?.[1]
                : typeof c.choice === "string" ? personalize(c.choice) : c.choice;
            if (c.varbitId >= 0 && text == null)
                continue;
            const rule = {
                groupId: c.groupId, childId: c.childId, number: !!c.shouldNumber,
                ...(c.choiceById >= 0 && { id: c.choiceById }), ...(text != null && { text }),
                ...(c.pattern?.regex && { pattern: c.pattern.regex }),
                ...(c.textChange != null && { replace: c.textChange, whole: c.type === "steps.choice.WidgetTextChange" }),
                ...(c.excludedStrings && { excludes: c.excludedStrings, excludeGroupId: c.excludedGroupId, excludeChildId: c.excludedChildId }),
            };
            choiceRules.set(JSON.stringify(rule), rule);
        }
        for (const w of rows(current.widgetDetails))
            widgetHighlights.push({
                kind: "step", id: (w.groupID << 16) | w.childID, ...(w.childChildID >= 0 && { child: w.childChildID }),
            });
        if (current.hideRequirements)
            continue;
        for (const w of rows(current.widgetsToHighlight)) {
            if (w.spellName)
                widgetHighlights.push({ kind: "spell", id: (218 << 16) | 3, name: w.spellName });
            else if (w.interfaceID != null)
                widgetHighlights.push({
                    kind: "widget", id: w.interfaceID, ...(w.childChildId >= 0 && { child: w.childChildId }),
                    ...(w.checkChildren && { children: true }), itemId: w.itemIdRequirement, modelId: w.modelIdRequirement,
                    text: w.requiredText, name: w.nameToCheckFor,
                });
        }
        for (const r of rows(current.requirements)) {
            if (!r.type.startsWith("requirements.item."))
                continue;
            (current === step ? outsideQuestTab : always).push(...itemIds(r));
            if (r.highlightInInventory && !check(r.conditionToHide))
                inventory.push(...itemIds(r));
        }
    }
    function containsActive(ref, seen = new Set()) {
        if (path.includes(ref.ref))
            return true;
        if (seen.has(ref.ref))
            return false;
        seen.add(ref.ref);
        return node(ref)?.substeps?.some((child) => child && containsActive(child, seen)) ?? false;
    }
    let panelIndex = 0;
    const locks = memory.sectionLocks = new Map();
    const stage = graph.varbit != null ? snapshot.varbits?.[graph.varbit] : snapshot.varps?.[graph.varp] ?? 0;
    function section(p) {
        const hidden = !!check(p.hideCondition);
        const lock = node(p.lockingQuestSteps);
        const lockable = !!lock && (!p.vars || p.vars.includes(stage));
        const automatic = lock && check(lock.lockingCondition) === true;
        if (lockable && !automatic)
            locks.set(panelIndex, p.lockingQuestSteps.ref);
        let active = false;
        const steps = [];
        for (const ref of p.steps ?? []) {
            const child = node(ref);
            if (!child || check(child.conditionToHide))
                continue;
            const current = !hidden && !active && containsActive(ref);
            active || (active = current);
            steps.push({ text: child.text ?? [], active: current, faded: !!check(child.fadeCondition) });
        }
        return {
            index: panelIndex++, title: p.header, active, hidden, steps, lockable,
            ...(lock && { locked: automatic || (memory.locked?.[p.lockingQuestSteps.ref] ?? lock.locked), unlockable: !automatic }),
            requirements: requirements(p.requirements), recommended: requirements(p.recommended),
            ...(p.panelDetails && { children: rows(p.panelDetails).map(section) }),
        };
    }
    const replaced = (0, Evaluate_1.eventText)(graph, snapshot, index, memory);
    const panels = rows(graph.panels).filter(p => typeof p.header === "string");
    return {
        protocol: 1, session, sequence, questKey, sourceCommit: graph.sourceCommit, status: "active", diagnostics: [],
        activeStep: {
            id: "com.questhelper." + step.type + ":" + (step.id ?? index), text: (replaced ?? shown.text ?? []).map(personalize), targets, mapPoint,
            requirements: required, recommended: requirements(step.recommended), teleports: requirements(step.teleport),
            hideWorldArrow: !!step.hideWorldArrow, hideRequirements: !!step.hideRequirements,
            dialogueChoices: puzzle.choices.length ? puzzle.choices.map(text => ({ text })) : rows(node(step.choices)?.choices).map(c => ({ text: personalize(c.choice ?? String(c.choiceById)) })),
            choiceRules: [...choiceRules.values()], widgetHighlights, inventoryHighlights: ids(inventory),
            bankHighlights: { always: ids(always), outsideQuestTab: ids(outsideQuestTab) },
            geItems: step.geInterfaceIcon, widgets: [], overlays: puzzle.overlays, ...puzzle.route,
        },
        panels: panels.map(p => ({ title: p.header, text: rows(p.steps).flatMap(s => s.text ?? []) })),
        sections: panels.map(section),
        overlayPanel: overlayPanel(replaced ?? step.text ?? []),
        ...(request.bankTab === true && { bankTab: (0, Bank_1.bankTab)(graph, panels, snapshot, view, check) }),
        overview: {
            name: graph.name ?? questKey, generalRequirements: requirements(graph.requires),
            itemRequirements: requirements(graph.items), itemRecommended: requirements(graph.recommended),
            combatRequirements: graph.combat ?? [], rewards: rows(graph.rewards).map(reward).filter(Boolean),
        },
    };
}
