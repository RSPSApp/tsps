// Generated from the Quest Helper Hub plugin by server/scripts/sync-quest-helper.cjs.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.supportsEvents = supportsEvents;
exports.requiredEventVarbits = requiredEventVarbits;
exports.adjustedQuantity = adjustedQuantity;
exports.eventText = eventText;
exports.cyrisusEquipment = cyrisusEquipment;
exports.requiredConditionVarbits = requiredConditionVarbits;
exports.supportsCondition = supportsCondition;
exports.findWidget = findWidget;
exports.checkRequirement = checkRequirement;
exports.selectStep = selectStep;
const Advanced_1 = require("./Advanced");
const Puzzles_1 = require("./Puzzles");
const eventVarbits = {
    THE_HEART_OF_DARKNESS: [],
    CURSE_OF_THE_EMPTY_LORD: [815],
    SHEEP_SHEARER: [],
    THE_GREAT_BRAIN_ROBBERY: [3399, 3400],
    HIS_FAITHFUL_SERVANTS: [464],
    RAG_AND_BONE_MAN_I: [],
    RAG_AND_BONE_MAN_II: [],
    THE_FINAL_DAWN: [16677],
};
function supportsEvents(variant, graph) {
    if (variant === "THE_HEART_OF_DARKNESS")
        return !!graph?.bindings?.elementalStatueDetails;
    if (variant === "CURSE_OF_THE_EMPTY_LORD")
        return graph?.profiles?.length === 3;
    return Object.prototype.hasOwnProperty.call(eventVarbits, variant);
}
function requiredEventVarbits(graph) {
    return eventVarbits[graph.variant] ?? [];
}
function adjustedQuantity(n, memory) {
    return memory.quantities?.get(n) ?? n.quantity;
}
function eventText(graph, _snapshot, index, memory) {
    const roots = graph.bindings?.placeRoots?.ref;
    if (roots == null || (roots !== index && graph.nodes[roots].solvingStep?.ref !== index))
        return;
    const moon = memory.moon;
    if (moon?.north != null && moon.south != null)
        return ["Place " + (moon.north + moon.south) + " roots in the moon statue."];
    return ["Have Itzla move between both the north and south platforms to see how many braziers are lit around the room total. Put that many into the statue."];
}
const braziers = [[1296, 9457], [1289, 9457], [1286, 9454], [1282, 9449], [1282, 9443], [1286, 9438], [1289, 9435], [1296, 9435]];
const brothers = ["Ahrim", "Dharok", "Verac", "Guthan", "Karil", "Torag"];
// Upstream callbacks change shared requirements. Apply these changes to the current session only.
function updateRequirements(graph, stage, snapshot, memory, events) {
    const b = graph.bindings;
    if (!b)
        return;
    const passed = memory.passed ?? (memory.passed = {});
    const vars = snapshot.varbits ?? {};
    const set = (r, count) => (memory.quantities ?? (memory.quantities = new Map())).set(graph.nodes[r.ref], count);
    const check = (r) => checkRequirement(graph, r.ref, snapshot, memory);
    switch (graph.variant) {
        case "SHEEP_SHEARER": {
            const remaining = stage > 1 ? 21 - stage : 20;
            set(b.totalBallsNeeded, remaining);
            set(b.totalWoolNeeded, remaining);
            passed[b.skipIfFullInventory.ref] = snapshot.inventory.filter((item) => item.id >= 0 && item.quantity > 0).length === 28;
            break;
        }
        case "THE_GREAT_BRAIN_ROBBERY":
            if (Number.isInteger(vars[3400]))
                set(b.neededStaples, 30 - vars[3400]);
            if (Number.isInteger(vars[3399]))
                set(b.neededJars, 3 - vars[3399]);
            break;
        case "RAG_AND_BONE_MAN_I":
        case "RAG_AND_BONE_MAN_II": {
            const remaining = (graph.variant === "RAG_AND_BONE_MAN_I" ? 8 : 27) - b.bones.filter(check).length;
            const vinegar = graph.nodes[b.potOfVinegar.ref].id;
            const owned = [snapshot.inventory, snapshot.equipment, snapshot.bank].reduce((count, items) => count + (items ?? []).reduce((n, i) => n + (i.id === vinegar ? i.quantity : 0), 0), 0);
            set(b.potOfVinegarNeeded, remaining);
            set(b.potNeeded, remaining - owned);
            set(b.jugOfVinegarNeeded, remaining - owned);
            break;
        }
        case "HIS_FAITHFUL_SERVANTS": {
            const reset = vars[464] === 0 && memory.barrowsKills !== 0;
            memory.barrowsKills = vars[464];
            const message = "You've found a hidden tunnel, do you want to enter?";
            const discovered = findWidget(snapshot.widgets ?? [], (229 << 16) | 3)?.text === message
                || events.some(e => e.type === "chatMessage" && (e.typeId === 115 || e.chatType === "MESBOX") && e.message === message);
            for (const name of brothers) {
                const id = b["is" + name + "Tunnel"].ref;
                if (reset)
                    passed[id] = false;
                if (discovered && check(b["in" + name]))
                    passed[id] = true;
            }
            break;
        }
        case "THE_FINAL_DAWN": {
            if (!check(b.inMoonPuzzleRoom) || !Number.isInteger(vars[16677]) || !snapshot.objects)
                break;
            if (!memory.moon || memory.moon.progress !== vars[16677])
                memory.moon = { progress: vars[16677] };
            const moon = memory.moon;
            const at = (id, x, y) => snapshot.objects.some((o) => o.id === id && o.x === x && o.y === y && o.plane === 1);
            const lit = () => braziers.filter(([x, y]) => at(56710, x, y)).length;
            if (moon.north == null || moon.south == null) {
                if (!at(56707, 1296, 9455))
                    moon.north = lit();
                else if (!at(56708, 1292, 9454))
                    moon.south = lit();
            }
            passed[b.northPlatformSolutionKnown.ref] = moon.north != null;
            passed[b.southPlatformSolutionKnown.ref] = moon.south != null;
            set(b.kindling, moon.north != null && moon.south != null ? moon.north + moon.south : -1);
        }
    }
}
const dreamSlots = [3627, 3628, 3629, 3630, 3631];
// CyrisusBankItem stores [varbit value, widget id]. Preserve the pinned source's chainbody pair.
const outfits = [
    [[15, 1149], [2, 4712], [27, 4714], [30, 2577], [19, 4151]],
    [[16, 3385], [3, 4736], [26, 4970], [31, 4129], [21, 861]],
    [[17, 2581], [3140, 1], [28, 2497], [29, 6920], [20, 4675]],
];
function cyrisusSet({ skills }) {
    const melee = skills?.ATTACK?.real + skills?.STRENGTH?.real;
    const ranged = skills?.RANGED?.real * 1.5;
    const magic = skills?.MAGIC?.real * 1.5;
    if (![melee, ranged, magic].every(Number.isFinite))
        return;
    return outfits[melee >= Math.max(ranged, magic) ? 0 : ranged > magic ? 1 : 2];
}
function cyrisusEquipment(snapshot) {
    return cyrisusSet(snapshot)?.map(pair => pair[1]);
}
function requiredConditionVarbits(n) {
    if (n.type === "helpers.quests.dreammentor.CyrisusBankConditional")
        return dreamSlots;
    return [n.varbitID, n.varbitId, ...(n.dockVarbits ?? [])].filter(id => Number.isInteger(id) && id >= 0);
}
const slots = {
    EMPTY_HANDS: [3, 5], BARE_HANDS: [3, 5, 9], HEAD: [0], CAPE: [1], AMULET: [2], WEAPON: [3],
    BODY: [4], SHIELD: [5], LEGS: [7], GLOVES: [9], BOOTS: [10], RING: [12], AMMO: [13],
};
function supportsCondition(n) {
    switch (n.type) {
        case "requirements.ComplexRequirement":
        case "requirements.conditional.Conditions":
        case "requirements.item.ItemRequirements":
            return ["AND", "OR", "NOR", "NAND"].includes(n.logicType);
        case "requirements.ConfigRequirement": return typeof n.configKey === "string";
        case "requirements.item.KeyringRequirement":
        case "requirements.item.TeleportItemRequirement":
        case "requirements.item.FollowerItemRequirement":
        case "requirements.item.ItemRequirement": return !n.isChargedItem || n.charges != null;
        case "requirements.npc.DialogRequirement": return !n.mustBeActive || Number.isInteger(n.chatModalId);
        case "requirements.player.PrayerRequirement":
        case "requirements.player.SpellbookRequirement": return Number.isInteger(n.varbitID);
        case "requirements.npc.NoFollowerRequirement": return Number.isInteger(n.varPlayerID);
        case "requirements.player.ShipInPortRequirement": return !!n.dockVarbits?.length && Number.isInteger(n.portId);
        case "requirements.quest.QuestRequirement":
            return n.minimumVarValue == null || Number.isInteger(n.varPlayerID) || Number.isInteger(n.varbitID);
        case "requirements.runelite.RuneliteRequirement":
            return !!n.requirements?.length || /^mm2(?:agilitywrongwayS\d+E\d+|path[1-6]v[1-3])$/.test(n.runeliteIdentifier) || n.runeliteIdentifier === "dt2Blockerinbench" || /^hazeelvalves[1-5]$/.test(n.runeliteIdentifier);
        case "helpers.quests.scrambled.EggSolver$EggPieceRequirement": return Number.isInteger(n.widgetId);
        case "helpers.quests.thebloodmoonrises.CastleDrakanRoomNetwork$1": return !!n.location;
        case "helpers.quests.dreammentor.CyrisusBankConditional":
        case "requirements.location.TileIsLoadedRequirement":
        case "requirements.item.ItemOnTileConsideringSceneLoadRequirement":
        case "requirements.npc.NpcRequirement":
        case "requirements.npc.NpcInteractingRequirement":
        case "requirements.npc.NpcInteractingWithNpcRequirement":
        case "requirements.npc.FollowerRequirement":
        case "requirements.player.WeightRequirement":
        case "requirements.player.PrayerPointRequirement":
        case "requirements.player.SkillRequirement":
        case "requirements.widget.WidgetModelRequirement":
        case "requirements.widget.WidgetSpriteRequirement":
        case "requirements.widget.WidgetTextRequirement":
        case "requirements.widget.WidgetPresenceRequirement":
        case "requirements.ChatMessageRequirement":
        case "requirements.MesBoxRequirement":
        case "requirements.item.NoItemRequirement": return true;
        case "requirements.player.FreeInventorySlotRequirement": return n.inventoryID === 93;
        case "requirements.item.ItemOnTileRequirement":
        case "requirements.player.InInstanceRequirement":
        case "requirements.npc.NpcHintArrowRequirement":
        case "requirements.conditional.NpcCondition":
        case "requirements.conditional.ObjectCondition":
        case "requirements.ManualRequirement":
        case "requirements.var.VarplayerRequirement":
        case "requirements.var.VarbitRequirement":
        case "requirements.zone.ZoneRequirement": return true;
        default: return false;
    }
}
function compare(value, op, target) {
    switch (op) {
        case "EQUAL": return value === target;
        case "NOT_EQUAL": return value !== target;
        case "GREATER": return value > target;
        case "GREATER_EQUAL": return value >= target;
        case "LESS": return value < target;
        case "LESS_EQUAL": return value <= target;
    }
}
function inside(point, zone) {
    if (zone.perimeter) {
        // PolyZone uses Path2D.contains(x,y), independent of plane.
        let winding = 0;
        let [ax, ay] = zone.perimeter[zone.perimeter.length - 1];
        for (const [bx, by] of zone.perimeter) {
            if ((ay > point.y) !== (by > point.y) && point.x < ax + (point.y - ay) * (bx - ax) / (by - ay)) {
                winding += by > ay ? 1 : -1;
            }
            ax = bx;
            ay = by;
        }
        return winding !== 0;
    }
    return point.x >= zone.minX && point.x <= zone.maxX && point.y >= zone.minY && point.y <= zone.maxY
        && point.plane >= zone.minPlane && point.plane <= zone.maxPlane;
}
// Match SnapshotClient.indexWidgetTree, including the first occurrence of a repeated id.
function findWidget(widgets, id) {
    for (const widget of widgets) {
        if (!widget)
            continue;
        if (widget.id === id)
            return widget;
        for (const key of ["children", "staticChildren", "dynamicChildren", "nestedChildren"]) {
            if (!Array.isArray(widget[key]))
                continue;
            const child = findWidget(widget[key], id);
            if (child)
                return child;
        }
    }
}
function matchesDialog(n, line, point) {
    const text = line.replace(/<[^>]*>/g, "").replace(/\u00a0/g, " ");
    const name = n.talkerName === "{playerName}" ? point?.name : n.talkerName;
    return (!n.talkerName || !!name && text.includes(name + "|")) && n.text.some((part) => text.includes(part));
}
function rememberMessages(graph, snapshot, memory, events) {
    const lines = snapshot.dialogueHistory ?? [];
    const chat = events.filter(e => e.type === "chatMessage" && typeof e.message === "string");
    const passed = memory.passed ?? (memory.passed = {});
    function matches(n, e) {
        const type = e.typeId ?? e.chatType ?? 0;
        const valid = n.type === "requirements.MesBoxRequirement"
            ? type === "MESBOX" || type === 115
            : ["GAMEMESSAGE", "ENGINE", "SPAM", 0, 4, 105].includes(type);
        return valid && n.messages.some((part) => e.message.includes(part))
            && (!n.condition || checkRequirement(graph, n.condition.ref, snapshot, memory) === true);
    }
    graph.nodes.forEach((n, id) => {
        if (n.type === "requirements.npc.DialogRequirement") {
            if (!n.mustBeActive && lines.some(line => matchesDialog(n, line, snapshot.localPlayer)))
                passed[id] = true;
            for (const e of chat) {
                const type = e.typeId ?? e.chatType;
                if (type === "DIALOG" || type === 114 || (n.allowMesbox && (type === "MESBOX" || type === 115))) {
                    passed[id] = (!n.mustBeActive && passed[id]) || matchesDialog(n, e.message, snapshot.localPlayer);
                }
            }
            if (n.mustBeActive && passed[id]) {
                const modal = findWidget(snapshot.widgets ?? [], n.chatModalId);
                if (!modal || modal.hidden)
                    delete passed[id];
            }
        }
        else if (n.type === "requirements.ChatMessageRequirement" || n.type === "requirements.MesBoxRequirement") {
            for (const e of chat) {
                if (!passed[id])
                    passed[id] = matches(n, e);
                else if (n.invalidateRequirement && matches(graph.nodes[n.invalidateRequirement.ref], e))
                    delete passed[id];
            }
        }
    });
}
function widgetMatches(n, widgets) {
    let widget = findWidget(widgets, (n.groupId << 16) | n.childId);
    if (widget && n.childChildId >= 0) {
        const children = widget.dynamicChildren ?? widget.children ?? [];
        widget = children.find((child, i) => child && (child.index >= 0 ? child.index : i) === n.childChildId);
    }
    if (!widget)
        return false;
    if (n.type === "requirements.widget.WidgetModelRequirement")
        return widget.modelId === n.id;
    if (n.type === "requirements.widget.WidgetSpriteRequirement")
        return widget.spriteId === n.id;
    if (!n.text)
        return true;
    if (widget.hidden)
        return false;
    const contains = (w) => n.text.some((part) => w.text?.includes(part));
    if (contains(widget))
        return true;
    if (!n.checkChildren)
        return false;
    const children = widget.staticChildren ?? widget.children ?? [];
    const ranged = n.min >= 0 && n.max >= 0;
    return children.some((w, i) => w && (!ranged || i >= n.min && i < n.max) && contains(w));
}
function readVariable(n, snapshot) {
    if (n.varbitID != null)
        return snapshot.varbits?.[n.varbitID];
    // The client sends only nonzero varps.
    if (n.varPlayerID != null && snapshot.varps)
        return snapshot.varps[n.varPlayerID] ?? 0;
}
function checkRequirement(graph, ref, snapshot, memory = {}) {
    const visiting = new Set();
    function check(id) {
        const n = graph.nodes[id];
        if (!n || !supportsCondition(n) || visiting.has(id))
            return undefined;
        if (memory.passed?.[id])
            return true;
        visiting.add(id);
        const result = evaluate(n, id);
        visiting.delete(id);
        if (result && n.onlyNeedToPassOnce && !n.operation)
            (memory.passed ?? (memory.passed = {}))[id] = true;
        return result;
    }
    function following(ids) {
        if (!Array.isArray(snapshot.npcs))
            return undefined;
        if (!snapshot.npcs.length)
            return false;
        if (!Number.isInteger(snapshot.localPlayer?.index))
            return undefined;
        return snapshot.npcs.some((npc) => npc.interactingIndex === 65536 + snapshot.localPlayer.index && ids.includes(npc.id));
    }
    function evaluate(n, id) {
        const point = snapshot.localPlayer;
        switch (n.type) {
            case "helpers.quests.scrambled.EggSolver$EggPieceRequirement": {
                if (!snapshot.widgets)
                    return undefined;
                const pieces = findWidget(snapshot.widgets, n.widgetId);
                return (pieces?.dynamicChildren ?? pieces?.children ?? []).some((c) => c?.modelId === n.modelID);
            }
            case "helpers.quests.thebloodmoonrises.CastleDrakanRoomNetwork$1": return check(n.location.ref);
            case "helpers.quests.dreammentor.CyrisusBankConditional": {
                const equipment = cyrisusSet(snapshot);
                if (!equipment || !dreamSlots.every(key => Number.isInteger(snapshot.varbits?.[key])))
                    return undefined;
                return dreamSlots.every((key, i) => snapshot.varbits[key] === equipment[i][0]);
            }
            case "requirements.ConfigRequirement": {
                const value = snapshot.config?.[n.configKey] ?? n.configDefault;
                return typeof value === "boolean" ? value : undefined;
            }
            case "requirements.runelite.RuneliteRequirement": {
                const key = n.runeliteIdentifier;
                for (const [value, when] of n.requirements) {
                    const met = check(when.ref);
                    if (met === undefined)
                        return undefined;
                    if (met)
                        (memory.profile ?? (memory.profile = {}))[key] = value;
                }
                return (memory.profile?.[key] ?? n.initValue) === n.expectedValue;
            }
            case "requirements.ComplexRequirement":
            case "requirements.conditional.Conditions":
            case "requirements.item.ItemRequirements": {
                const parts = (n.conditions ?? n.itemRequirements ?? n.requirements ?? []).map((part) => part ? check(part.ref) : !!n.conditions);
                if (parts.includes(undefined))
                    return undefined;
                const count = parts.filter(Boolean).length;
                if (n.operation)
                    return compare(count, n.operation, n.quantity);
                switch (n.logicType) {
                    case "AND": return count === parts.length;
                    case "NAND": return count < parts.length;
                    case "OR": return count > 0;
                    case "NOR": return count === 0;
                }
                return undefined;
            }
            case "requirements.item.NoItemRequirement": {
                for (const slot of n.slots) {
                    const any = slot === "ANY_EQUIPPED_AND_INVENTORY";
                    if (any || slot === "ANY_INVENTORY") {
                        if (!snapshot.inventory)
                            return undefined;
                        if (snapshot.inventory.some((item) => item.id >= 0))
                            return false;
                        if (!any)
                            continue;
                    }
                    if (!snapshot.equipment)
                        return undefined;
                    const all = any || slot === "ANY_EQUIPPED";
                    if (!all && !slots[slot])
                        return undefined;
                    if (snapshot.equipment.some((item) => item.id >= 0 && (all || slots[slot].includes(item.slot))))
                        return false;
                }
                return true;
            }
            case "requirements.item.KeyringRequirement":
            case "requirements.item.TeleportItemRequirement":
            case "requirements.item.FollowerItemRequirement":
            case "requirements.item.ItemRequirement": {
                if (n.followerIDs && following(n.followerIDs))
                    return true;
                const ids = new Set([n.id, ...(n.alternateItems ?? [])]);
                let total = 0;
                const count = (items = []) => {
                    for (const item of items)
                        if (ids.has(item.id))
                            total += n.charges?.[item.id] ?? item.quantity;
                };
                if (!n.mustBeEquipped)
                    count(snapshot.inventory);
                if (!n.mustBeUnequipped)
                    count(snapshot.equipment);
                if (n.shouldCheckBank)
                    count(snapshot.bank);
                if (total >= adjustedQuantity(n, memory))
                    return true;
                return n.additionalOptions ? check(n.additionalOptions.ref) : false;
            }
            case "requirements.player.SkillRequirement": {
                const skill = snapshot.skills?.[n.skill];
                if (!Number.isInteger(skill?.real))
                    return undefined;
                return (n.canBeBoosted ? Math.max(skill.real, skill.boosted ?? skill.real) : skill.real) >= n.requiredLevel;
            }
            case "requirements.player.PrayerPointRequirement": {
                const level = snapshot.skills?.PRAYER?.boosted;
                return Number.isInteger(level) ? level >= n.level : undefined;
            }
            case "requirements.player.WeightRequirement":
                return Number.isFinite(snapshot.weight) ? compare(snapshot.weight, n.operation, n.weight) : undefined;
            case "requirements.player.ShipInPortRequirement": {
                const docks = n.dockVarbits.map((id) => snapshot.varbits?.[id]);
                if (docks.includes(n.portId))
                    return true;
                return docks.every(Number.isInteger) ? false : undefined;
            }
            case "requirements.player.PrayerRequirement":
            case "requirements.player.SpellbookRequirement": {
                const value = snapshot.varbits?.[n.varbitID];
                if (!Number.isInteger(value))
                    return undefined;
                return value === (n.prayer ? 1 : ["NORMAL", "ANCIENT", "LUNAR", "ARCEUUS"].indexOf(n.spellBook));
            }
            case "requirements.quest.QuestRequirement": {
                const value = readVariable(n, snapshot);
                if (n.minimumVarValue != null)
                    return value != null && Number.isInteger(value) ? value >= n.minimumVarValue : undefined;
                const status = snapshot.questStates?.[n.quest] ?? snapshot.questStates?.[n.questId];
                if (status == null)
                    return undefined;
                return status === n.requiredState || (n.requiredState === "IN_PROGRESS" && status === "FINISHED");
            }
            case "requirements.var.VarbitRequirement":
            case "requirements.var.VarplayerRequirement": {
                const value = readVariable(n, snapshot);
                if (value == null || !Number.isInteger(value))
                    return undefined;
                if (n.bitPosition >= 0)
                    return Boolean(value & (1 << n.bitPosition)) === n.bitIsSet;
                const shifted = n.bitShiftRight >= 0 ? value >> n.bitShiftRight : value;
                const values = n.values ?? [memory.requiredValues?.get(n) ?? n.requiredValue];
                return values.some(v => compare(shifted, n.operation, v));
            }
            case "requirements.zone.ZoneRequirement":
                if (!point || snapshot.instanceTemplateChunks)
                    return undefined;
                return n.zones.some((zone) => inside(point, graph.nodes[zone.ref])) === n.checkInZone;
            case "requirements.location.TileIsLoadedRequirement": {
                const tile = graph.nodes[n.definedPoint?.ref]?.worldPoint;
                if (!tile || snapshot.instanceTemplateChunks || !Number.isInteger(snapshot.baseX) || !Number.isInteger(snapshot.baseY))
                    return undefined;
                const x = tile[0] - snapshot.baseX, y = tile[1] - snapshot.baseY;
                return x >= 0 && x < 103 && y >= 0 && y < 103;
            }
            case "requirements.item.ItemOnTileConsideringSceneLoadRequirement":
            case "requirements.item.ItemOnTileRequirement": {
                const tile = graph.nodes[n.definedPoint?.ref]?.worldPoint;
                if (!point || (n.definedPoint && (!tile || snapshot.instanceTemplateChunks)))
                    return undefined;
                const found = snapshot.groundItems?.some((i) => i.plane === point.plane && n.itemID.includes(i.id)
                    && (!tile || (tile[0] === i.x && tile[1] === i.y && tile[2] === i.plane)));
                if (!n.tileLoadedReq || found === undefined)
                    return found;
                const loaded = check(n.tileLoadedReq.ref);
                if (loaded === undefined)
                    return undefined;
                const { baseX, baseY } = snapshot;
                if (!memory.scene || memory.scene.baseX !== baseX || memory.scene.baseY !== baseY) {
                    memory.scene = { baseX, baseY, visited: {}, found: {} };
                }
                const { visited, found: observed } = memory.scene;
                if (loaded && Math.max(Math.abs(tile[0] - point.x), Math.abs(tile[1] - point.y)) <= n.MAX_ZONE)
                    visited[id] = true;
                if (!loaded || visited[id])
                    observed[id] = found;
                return observed[id] ?? true;
            }
            case "requirements.npc.NoFollowerRequirement":
                return snapshot.varps ? snapshot.varps[n.varPlayerID] === -1 : undefined;
            case "requirements.npc.NpcInteractingRequirement":
            case "requirements.npc.FollowerRequirement": return following(n.npcIDs ?? n.followers);
            case "requirements.npc.NpcInteractingWithNpcRequirement":
                return snapshot.npcs?.some((npc) => snapshot.npcs.some((target) => target.index === npc.interactingIndex && target.interactingIndex === npc.index && n.npcNames.includes(target.name)));
            case "requirements.npc.NpcRequirement": {
                if (!Array.isArray(snapshot.npcs) || n.zone && snapshot.instanceTemplateChunks)
                    return undefined;
                const first = snapshot.npcs.find((npc) => (npc.id === n.npcID || npc.transformedId === n.npcID)
                    && (!n.npcName || npc.name === n.npcName));
                return !!first && (!n.zone || inside(first, graph.nodes[n.zone.ref]) !== n.checkNotInZone);
            }
            case "requirements.npc.NpcHintArrowRequirement":
                if (n.zone && snapshot.instanceTemplateChunks)
                    return undefined;
                if (!Number.isInteger(snapshot.hintArrowNpcIndex))
                    return undefined;
                return snapshot.npcs?.some((npc) => npc.index === snapshot.hintArrowNpcIndex
                    && n.npcIDs.includes(npc.id) && (!n.zone || inside(npc, graph.nodes[n.zone.ref])));
            case "requirements.conditional.NpcCondition":
                if (n.zone && snapshot.instanceTemplateChunks)
                    return undefined;
                return snapshot.npcs?.some((npc) => npc.id === n.npcID && (!n.zone ||
                    (inside(npc, graph.nodes[n.zone.ref]) && (n.animationIDRequired == null || npc.animation === n.animationIDRequired))));
            case "requirements.conditional.ObjectCondition":
                if (!point || snapshot.instanceTemplateChunks)
                    return undefined;
                return snapshot.objects?.some((o) => o.plane === point.plane
                    && (n.objectIDs.includes(-1) || n.objectIDs.includes(o.id))
                    && (!n.onlyCheckGameObjects || o.type == null || o.type === "game" || (o.type >= 9 && o.type !== 22))
                    && (!n.zone || inside(o, graph.nodes[n.zone.ref]))
                    && (n.maxDistanceFromPlayer === -1 || Math.max(Math.abs(o.x - point.x), Math.abs(o.y - point.y)) < n.maxDistanceFromPlayer));
            case "requirements.widget.WidgetModelRequirement":
            case "requirements.widget.WidgetSpriteRequirement":
            case "requirements.widget.WidgetPresenceRequirement":
            case "requirements.widget.WidgetTextRequirement":
                return Array.isArray(snapshot.widgets) ? widgetMatches(n, snapshot.widgets) : undefined;
            case "requirements.player.FreeInventorySlotRequirement":
                return 28 - snapshot.inventory.filter((i) => i.id >= 0 && i.quantity > 0).length >= n.numSlotsFree;
            case "requirements.player.InInstanceRequirement": return !!snapshot.instanceTemplateChunks;
            case "requirements.ManualRequirement": return n.shouldPass;
            case "requirements.npc.DialogRequirement":
                return !n.mustBeActive && (snapshot.dialogueHistory ?? []).some((line) => matchesDialog(n, line, point));
            case "requirements.MesBoxRequirement":
            case "requirements.ChatMessageRequirement": return false;
        }
    }
    return check(ref);
}
function selectStep(graph, stage, snapshot, memory = {}, events = []) {
    rememberMessages(graph, snapshot, memory, events);
    updateRequirements(graph, stage, snapshot, memory, events);
    if (graph.variant === "THE_HEART_OF_DARKNESS" || graph.variant === "MONKEY_MADNESS_II") {
        (0, Advanced_1.advancedEvents)(graph, snapshot, memory, events, ref => checkRequirement(graph, ref, snapshot, memory), id => findWidget(snapshot.widgets ?? [], id), inside);
    }
    const path = memory.path = [];
    let id = graph.root?.ref ?? graph.stages?.find(([value]) => value === stage)?.[1].ref;
    while (id !== undefined && !path.includes(id)) {
        const node = graph.nodes[id];
        if (node?.kind !== "step")
            return undefined;
        path.push(id);
        if (!["steps.ConditionalStep", "steps.PuzzleWrapperStep", "steps.ReorderableConditionalStep", "steps.BoardShipStep", "steps.PortTaskStep"].includes(node.type)
            && !(node.baseStep === "steps.ConditionalStep" && node.steps && node.type !== "helpers.quests.demonslayer.IncantationStep"
                && node.type !== "helpers.quests.whileguthixsleeps.HerblorePuzzle")) {
            if (!node.type.startsWith("helpers."))
                return id;
            const next = (0, Puzzles_1.puzzleStep)(graph, id, snapshot, memory, events, ref => checkRequirement(graph, ref, snapshot, memory), widgetId => findWidget(snapshot.widgets ?? [], widgetId));
            if (next === id)
                return id;
            id = next;
            continue;
        }
        if (node.type === "helpers.quests.piratestreasure.RumSmugglingStep") {
            const passed = memory.passed ?? (memory.passed = {});
            const met = (r) => checkRequirement(graph, r.ref, snapshot, memory);
            const reset = (...refs) => { for (const r of refs)
                delete passed[r.ref]; };
            if (met(node.haveYouCompletedyourTaskYet)) {
                reset(node.fillCrateWithBananasChat, node.fillCrateBananas, node.filledCrateWithBananasAndRum);
            }
            if ((met(node.hadRumOffKaramja) && met(node.hasRumOffKaramja) === false) || met(node.lostRum)) {
                reset(node.haveShippedRum, node.stashedRum, node.hadRumOffKaramja, node.lostRum);
                passed[node.atStart.ref] = true;
            }
            if (met(node.crateSent)) {
                met(node.haveShippedRum);
                reset(node.employed, node.fillCrateWithBananasChat, node.filledCrateWithBananasAndRum, node.crateSent);
            }
        }
        const branches = node.steps;
        let fallback = branches.find(([when]) => !when)?.[1].ref;
        let last = fallback;
        for (const [when, target] of branches) {
            const child = graph.nodes[target.ref];
            if (!child)
                return undefined;
            if (child.lockingCondition) {
                const locked = checkRequirement(graph, child.lockingCondition.ref, snapshot, memory);
                if (locked === undefined)
                    return undefined;
                if (locked)
                    (memory.locked ?? (memory.locked = {}))[target.ref] = true;
            }
            if (memory.locked?.[target.ref] ?? child.locked) {
                if (!when)
                    fallback = undefined;
                if (child.blocker) {
                    fallback = last;
                    break;
                }
            }
            else if (!when && node.type === "steps.ReorderableConditionalStep" && child.id != null) {
                // An explicitly ordered default is a normal sidebar entry and takes its place in priority.
                fallback = target.ref;
                break;
            }
            else if (when) {
                const match = checkRequirement(graph, when.ref, snapshot, memory);
                if (match === undefined)
                    return undefined;
                last = target.ref;
                if (match) {
                    fallback = last;
                    break;
                }
            }
        }
        id = fallback ?? last;
    }
    return undefined;
}
