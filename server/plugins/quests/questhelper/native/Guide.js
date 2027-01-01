// Generated from the Quest Helper Hub plugin by server/scripts/sync-quest-helper.cjs.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.guides = exports.progressVarbits = exports.sourceCommit = exports.attribution = void 0;
exports.guideFor = guideFor;
exports.progressOf = progressOf;
exports.evaluate = evaluate;
// Shared by the Hub client and the Player SDK. The caller owns one session per selection.
const Evaluate_1 = require("./Evaluate");
const Present_1 = require("./Present");
const Puzzles_1 = require("./Puzzles");
exports.attribution = require("./NOTICE.json");
const graphs = require("./guides.json");
const progress = require("./progress.json");
exports.sourceCommit = Object.values(graphs)[0].sourceCommit;
exports.progressVarbits = [...new Set(progress.flatMap(p => p.varbit == null ? [] : [p.varbit]))];
function guideFor(key, variant) {
    const graph = Object.prototype.hasOwnProperty.call(graphs, key) ? graphs[key] : undefined;
    if (!variant || graph?.variant === variant)
        return graph;
    return graphs[key + ":" + variant];
}
function required(g) {
    const ids = new Set();
    if (g.varbit != null)
        ids.add(g.varbit);
    for (const option of [g, ...(g.profiles ?? [])])
        for (const gate of option.when ?? [])
            if (gate.varbit != null)
                ids.add(gate.varbit);
    for (const graph of [g, ...(g.profiles ?? []).map((p) => p.graph)]) {
        for (const id of (0, Evaluate_1.requiredEventVarbits)(graph))
            ids.add(id);
        for (const node of graph.nodes) {
            for (const id of [...(0, Evaluate_1.requiredConditionVarbits)(node), ...(0, Puzzles_1.requiredPuzzleVarbits)(node)])
                if (Number.isInteger(id) && id >= 0)
                    ids.add(id);
        }
    }
    return [...ids];
}
exports.guides = Object.values(graphs).map(g => ({
    ...g.metadata, questKey: g.quest, name: g.name, questId: g.questId,
    helperVariant: g.variant, helperClass: g.helper, supported: true,
    requiredVarbits: required(g),
}));
function stageOf(g, snapshot) {
    // Varps are sparse on both clients. A missing varbit can also mean a missing cache definition.
    return g.varbit != null ? snapshot.varbits?.[g.varbit] : snapshot.varps?.[g.varp] ?? 0;
}
function progressOf(snapshot) {
    const states = {};
    const rows = [];
    for (const p of progress) {
        const stage = stageOf(p, snapshot);
        if (stage == null || p.quest === "recipe_for_disaster" && p.variant !== "RECIPE_FOR_DISASTER_FINALE")
            continue;
        const status = stage >= p.end ? "FINISHED" : stage <= p.start ? "NOT_STARTED" : "IN_PROGRESS";
        states[p.variant] = status;
        if (states[p.quest] != null)
            continue;
        states[p.quest] = status;
        if (p.questId >= 0)
            states[p.questId] = status;
        rows.push({ questKey: p.quest, status, stage });
    }
    return { states, rows };
}
function profile(g, snapshot) {
    if (!g.when)
        return g;
    const matches = (gate) => {
        if (gate.varbit != null && gate.min != null) {
            const value = snapshot.varbits?.[gate.varbit];
            return Number.isFinite(value) && (value >= gate.min) === gate.pass;
        }
        if (gate.varbit != null)
            return snapshot.varbits?.[gate.varbit] === gate.value;
        if (gate.gender != null)
            return (snapshot.localPlayer?.gender ?? snapshot.gender) === gate.gender;
        if (gate.questId != null) {
            const state = snapshot.questStates?.[gate.questId];
            return state != null && (state === "FINISHED") === gate.pass;
        }
        const skill = snapshot.skills?.[gate.skill];
        const level = gate.stat === "max" ? Math.max(skill?.real, skill?.boosted) : skill?.[gate.stat];
        return Number.isFinite(level) && (level >= gate.min) === gate.pass;
    };
    if (g.when.every(matches))
        return g;
    return g.profiles?.find((p) => p.when.every(matches))?.graph;
}
// The journal marks handed-in ingredients with strikethrough. This also works after reconnecting.
function journalHistory(widgets = []) {
    const history = [];
    const visit = (widget) => {
        if (!widget || widget.hidden)
            return;
        if ((widget.id >>> 16) === 119 && typeof widget.text === "string" && widget.text.includes("<str>")) {
            const line = widget.text.replace(/<[^>]*>/g, "").trim();
            if (line === "a bucket of milk")
                history.push("Here's a bucket of milk.");
            if (line === "an egg")
                history.push("Here's a fresh egg.");
            if (line === "a pot of flour")
                history.push("Here's a pot of flour.");
        }
        for (const key of ["children", "staticChildren", "dynamicChildren", "nestedChildren"])
            if (Array.isArray(widget[key]))
                widget[key].forEach(visit);
    };
    widgets.forEach(visit);
    return history;
}
function evaluate(request, session) {
    const { questKey, helperVariant, events, config } = request;
    const graph = guideFor(questKey, helperVariant);
    if (!graph)
        return undefined;
    const { states, rows } = progressOf(request.snapshot);
    const snapshot = { ...request.snapshot, config: config ?? request.snapshot.config, questStates: { ...states, ...request.snapshot.questStates } };
    const empty = { protocol: 1, sourceCommit: exports.sourceCommit, session: request.session, sequence: request.sequence, questKey,
        diagnostics: [], activeStep: null, panels: [], questProgress: rows };
    // Joining one gang ends the opposite guide, but the journal still tracks the whole quest.
    const otherGang = graph.variant === "SHIELD_OF_ARRAV_PHOENIX_GANG" && snapshot.varps?.[146] >= 3
        || graph.variant === "SHIELD_OF_ARRAV_BLACK_ARM_GANG" && snapshot.varps?.[145] >= 6;
    if (otherGang || snapshot.questStates[questKey] === "FINISHED") {
        const status = otherGang || session.active ? "closed" : "complete";
        session.active = false;
        if (status === "closed")
            return { ...empty, status };
        const text = ["Quest completed!"];
        return { ...empty, status, panels: [{ title: graph.name, text }],
            activeStep: { id: "quest-completed", text, targets: [], requirements: [], dialogueChoices: [], widgets: [], overlays: [] } };
    }
    if (questKey === "cooks_assistant")
        snapshot.dialogueHistory = [
            ...(snapshot.dialogueHistory ?? []), ...journalHistory(snapshot.widgets)
        ];
    const g = profile(graph, snapshot);
    const stage = stageOf(graph, snapshot);
    if (!g || stage == null)
        return { ...empty, status: "unavailable" };
    if (session.profile !== g) {
        session.profile = g;
        session.memory = {};
    }
    const memory = session.memory ?? (session.memory = {});
    const ref = memory.sectionLocks?.get(request.lockSection?.section);
    if (ref != null && typeof request.lockSection.locked === "boolean")
        (memory.locked ?? (memory.locked = {}))[ref] = request.lockSection.locked;
    const id = (0, Evaluate_1.selectStep)(g, stage, snapshot, memory, events ?? []);
    const result = id == null ? undefined : (0, Present_1.present)(g, id, { ...request, snapshot }, session.memory);
    if (!result)
        return { ...empty, status: "unavailable" };
    session.active = true;
    return { ...result, questProgress: rows };
}
