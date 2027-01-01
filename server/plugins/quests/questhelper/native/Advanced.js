// Generated from the Quest Helper Hub plugin by server/scripts/sync-quest-helper.cjs.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.advancedVariables = void 0;
exports.advancedStep = advancedStep;
exports.advancedView = advancedView;
exports.advancedEvents = advancedEvents;
exports.advancedVariables = {
    "monkeymadnessii.MM2Sabotage": [],
    "monkeymadnessii.AgilityDungeonSteps": [],
    "theheartofdarkness.LockedChestPuzzle": [],
    "theheartofdarkness.ChestCodeStep": [],
    "secretsofthenorth.ArrowChestPuzzleStep": [],
    "deserttreasureii.GolemPuzzleStep": [15165, 15166, 15167, 15168, 15169, 15170, 15171, 15172],
    "deserttreasureii.MemoryPuzzle": [15212, 15213, 15214, 15215, 15216, 15217],
    "deserttreasureii.GrowthPuzzleStep": [15203, 15204, 15205, 15206, 15207, 15208, 15209],
    "deserttreasureii.PerseriyaSteps": [],
    "deserttreasureii.SucellusSteps": [],
    "deserttreasureii.WhispererSteps": [],
    "deserttreasureii.VardorvisSteps": [],
    "dragonslayerii.MapPuzzle": Array.from({ length: 63 }, (_, i) => 6156 + i),
    "dragonslayerii.CryptPuzzle": [6152, 6154, 6153, 6155],
    "thepathofglouphrie.MonolithPuzzle": [],
    "thepathofglouphrie.YewnocksPuzzle": [],
    "thepathofglouphrie.DiscInsertionStep": [],
    "theeyesofglouphrie.PuzzleStep": [2502, 2510, 2511, 2512, 2513, 2539, 2540, 2541, 2542],
    "whileguthixsleeps.WeightStep": [10936, 10937],
    "whileguthixsleeps.HerblorePuzzle": [
        10860, 10861, 10862, 10863, 10864, 10865, 10866, 10867, 10868, 10869, 10913, 10924, 10925, 10926, 10927, 10928,
    ],
};
function discs(graph, n, snapshot, memory, widget) {
    const v = snapshot.varbits, p = snapshot.varps ?? {};
    const unlocked = v[2502] === 2;
    const targets = unlocked ? [v[2511], v[2512], v[2513]] : [v[2510]];
    memory.discs = undefined;
    if (targets.every((value, i) => value === v[(unlocked ? 2540 : 2539) + i]))
        return (unlocked ? n.clickAnswer2 : n.clickAnswer1).ref;
    const ids = (r) => itemIds(graph, r);
    const inventory = new Map();
    for (const item of snapshot.inventory)
        inventory.set(item.id, (inventory.get(item.id) ?? 0) + item.quantity);
    let remaining = inventory;
    const needed = [];
    const slots = [[p[850]], [p[851], p[852]], [p[853], p[854], p[855]]];
    for (const [i, target] of targets.entries()) {
        const options = [n.shapeValues, n.shapeValues3, n.shapeValues4][i].find(([value]) => value === target)?.[1];
        if (!options)
            return;
        let best = -1, pending = [], next = remaining;
        // Match each physical disc at most once. Prefer combinations already inserted on ties.
        for (const combo of (i === 0 ? [[options]] : options)) {
            const available = new Map(remaining);
            const inserted = unlocked ? slots[i].slice() : [];
            let score = 0;
            const missing = [];
            for (const r of combo) {
                const choices = ids(r);
                const match = choices.find((id) => available.get(id));
                if (match != null) {
                    score++;
                    available.set(match, available.get(match) - 1);
                }
                const slot = i === 0 ? inserted.findIndex((id) => choices.includes(id)) : inserted.indexOf(match);
                if (slot >= 0)
                    inserted.splice(slot, 1);
                else
                    missing.push(r);
            }
            if (score > best || (score === best && missing.length < pending.length)) {
                best = score;
                pending = missing;
                next = available;
            }
        }
        needed.push(pending);
        remaining = next;
    }
    const grouped = new Map();
    for (const r of needed.flat()) {
        const item = graph.nodes[r.ref];
        grouped.set(item.id, { ref: r.ref, quantity: (grouped.get(item.id)?.quantity ?? 0) + 1 });
    }
    const requirements = [...grouped.values()];
    memory.discs = { requirements };
    if (requirements.some((r) => ids(r).reduce((sum, id) => sum + (inventory.get(id) ?? 0), 0) < r.quantity))
        return n.getPieces.ref;
    const machine = widget?.(unlocked ? 12386304 : 12124160);
    if (!machine || machine.hidden)
        return n.solvePuzzle.ref;
    const row = needed.findIndex((group) => group.some((r) => ids(r).includes(p[856])));
    if (row >= 0)
        return (unlocked ? [n.clickDiscHole2, n.clickDiscHole3, n.clickDiscHole4][row] : n.clickDiscHole).ref;
    const first = needed.flat()[0];
    if (!first)
        return;
    memory.discs.select = ids(first);
    return n.insertDisc.ref;
}
function advancedStep(graph, index, snapshot, memory, events, check, widget) {
    const n = graph.nodes[index], v = snapshot.varbits ?? {};
    const key = n.type.split(".").slice(-2).join(".");
    if (exports.advancedVariables[key].some((id) => !Number.isInteger(v[id])))
        return;
    switch (key) {
        case "theheartofdarkness.LockedChestPuzzle": {
            if (!memory.heartCode && widget) {
                const letters = whiteText(widget, 392, 43, 74, /<col=FAF9F6>([A-Z])/);
                const goalValues = letters.map((letter, i) => n["letter" + (i + 1)]?.indexOf(letter));
                if (letters.length === 4 && goalValues.every((i) => i >= 0))
                    memory.heartCode = { goalValues, answer: letters.join("") };
            }
            if (!memory.heartCode)
                return n.readBook.ref;
            return (check(n.inChestInterface.ref) ? n.solveChest : n.openChest).ref;
        }
        case "monkeymadnessii.AgilityDungeonSteps": {
            const met = (key) => check(n[key].ref);
            const route = memory.dungeon;
            if (route) {
                route.target = undefined;
                route.point = undefined;
                route.path = undefined;
            }
            if (met("inCavesSection4")) {
                const kruk = met("openedShortcut");
                const target = (kruk ? n.goToKruk : n.openShortcut).ref;
                if (route) {
                    route.target = target;
                    route.point = kruk
                        ? route.v2[6]
                            ? [2548, 9225, 1]
                            : [2531, 9227, 1]
                        : route.v2[6]
                            ? [2544, 9232, 1]
                            : [2534, 9240, 1];
                    route.path = n[(kruk ? "pathToKrukV" : "pathToShortcutV") + (route.v2[6] ? 2 : 1)];
                }
                return target;
            }
            if (met("inKrukRoom"))
                return n.fightKruk.ref;
            if (met("openedShortcut"))
                return n.enterShortcut.ref;
            if (met("inCavesSection3")) {
                if (route)
                    route.path = dungeonPath(n, route);
                return n.traverseDungeonThirdSection.ref;
            }
            if (met("inCavesSection2"))
                return (met("hasBronzeKey") ? n.openBronzeDoor : n.getKey).ref;
            for (const i of [1, 2, 3, 4])
                if (met("inFallArea" + i))
                    return n["leaveFallArea" + i].ref;
            if (route) {
                const a = route.v2;
                const link = a[1] === a[2] ? (a[1] ? n.pathConnectingPath1V1ToV2 : n.pathConnectingPath1V2ToV1) : [];
                route.path = [
                    ...(a[1] ? n.path1V2 : n.path1V1),
                    ...link,
                    ...(a[2] ? n.path2V2 : n.path2V1),
                    ...n.pathMaze,
                    ...(a[3] ? n.path3V2 : n.path3V1),
                ];
            }
            return n.traverseDungeonFirstSection.ref;
        }
        case "deserttreasureii.MemoryPuzzle":
            return v[15217] < 5 ? n.steps[v[15212 + v[15217]]]?.ref : undefined;
        case "dragonslayerii.CryptPuzzle": {
            if (!memory.busts) {
                const plaque = widget?.(49020930);
                const story = (plaque?.staticChildren ?? plaque?.children ?? []).map((w) => w?.text ?? "").join(" ");
                const lookup = (table) => table.find(([text]) => story.includes(text))?.[1];
                const north = lookup(n.locations), south = lookup(n.weaponsSouth), west = lookup(n.weaponsWest);
                const east = [n.AIVAS, n.CAMORRA, n.ROBERT, n.TRISTAN].find((id) => ![north, south, west].includes(id));
                if (!north || !south || !west || !east || new Set([north, south, west, east]).size !== 4)
                    return n.inspectTomb.ref;
                memory.busts = [north, east, south, west];
            }
            memory.place = undefined;
            const i = exports.advancedVariables[key].findIndex((id, i) => v[id] !== memory.busts[i]);
            if (i < 0)
                return n.inspectTomb.ref;
            const bust = memory.busts[i];
            const ref = (table) => table.find(([id]) => id === bust)[1];
            const holding = check(ref(n.bustsConditions).ref);
            if (holding == null)
                return;
            if (!holding)
                return ref(n.getBustSteps).ref;
            memory.place = ref(n.items);
            return [n.placeBustNorth, n.placeBustEast, n.placeBustSouth, n.placeBustWest][i].ref;
        }
        case "thepathofglouphrie.MonolithPuzzle":
            return monolith(n, snapshot, check);
        case "thepathofglouphrie.YewnocksPuzzle":
            return yewnock(graph, n, snapshot, memory, check, widget);
        case "theeyesofglouphrie.PuzzleStep":
            return discs(graph, n, snapshot, memory, widget);
        case "whileguthixsleeps.WeightStep": {
            if (!Number.isFinite(snapshot.weight))
                return;
            const carried = snapshot.inventory.reduce((sum, item) => sum + ([1, 2, 5][item.id - 29527] ?? 0), 0);
            const diff = Math.trunc(snapshot.weight) - v[10936] - v[10937];
            if (!diff)
                return n.openDoor.ref;
            const inside = check(n.inWeightRoom.ref);
            if (inside == null)
                return;
            if (diff === 2 * carried)
                return (inside ? n.crossOverBrokenWallNorth : n.useWeights).ref;
            if (diff > 0 && diff < 2 * carried)
                return n.dropWeights.ref;
            if (!inside)
                return n.crossOverBrokenWall.ref;
            const amount = diff < 0 ? -diff : diff - 2 * carried;
            return (amount >= 5 ? n.take5Kg : amount >= 2 ? n.take2Kg : n.take1Kg).ref;
        }
        case "whileguthixsleeps.HerblorePuzzle": {
            memory.statue = undefined;
            for (const i of [3, 0, 6, 1, 7, 4, 2, 5]) {
                const location = n.locations[i];
                const recipe = n.dolmens[v[10860 + i] - 1];
                const state = v[location[0]];
                if (recipe && recipe[2] !== -1 ? state === recipe[2] : state === 3 || state === 35)
                    continue;
                if (recipe)
                    memory.statue = { location, recipe };
                return n.steps[i].ref;
            }
            return n.placeDolmens.ref;
        }
    }
    return index;
}
function advancedView(graph, index, snapshot, memory, widget, step, highlights, overlays, overrides) {
    const n = graph.nodes[index];
    const v = snapshot.varbits;
    if (n.type.endsWith(".AgilityDungeonSteps") && memory.dungeon) {
        const { target, point, path } = memory.dungeon;
        if (target != null && point) {
            step.definedPoint = { ref: graph.nodes.length };
            overrides.set(step.definedPoint.ref, { worldPoint: point });
        }
        if (path)
            markRoute(graph, step, overrides, path);
    }
    if (n.type.endsWith(".ArrowChestPuzzleStep") && memory.arrows)
        step.text = memory.arrows.text;
    if (n.type.endsWith(".theheartofdarkness.ChestCodeStep") && memory.heartCode)
        step.text = ["Open the chest using the code " + memory.heartCode.answer + "."];
    if (n.type.endsWith(".WhispererSteps")) {
        const hasBlocker = snapshot.inventory.some((item) => item.id === graph.nodes[n.shadowBlocker.ref].id && item.quantity > 0);
        if (hasBlocker || widget((229 << 16) | 1)?.text === "You search the workbench, but find nothing of interest.")
            (memory.profile ?? (memory.profile = {})).dt2Blockerinbench = String(!hasBlocker);
    }
    if (n.type.endsWith(".GrowthPuzzleStep")) {
        const active = v[15209];
        memory.highestRift = Math.max(memory.highestRift ?? 0, active);
        step.alternateObjectIDs = [];
        for (let i = active; i < (active < memory.highestRift ? active + 1 : 6); i++) {
            const rune = n.runeIDs[v[15203 + i] - 1];
            if (rune != null)
                step.alternateObjectIDs.push(rune);
        }
    }
    if (n.type.endsWith(".GolemPuzzleStep")) {
        for (let i = 0; i < n.goalPositions.length; i++) {
            const current = v[15165 + i], goal = n.goalPositions[7 - i];
            if (current === goal)
                continue;
            for (const child of [current, goal])
                highlights.push({ kind: "step", id: 54919200, child });
            return;
        }
        step.text = ["Click the power-on button to finish the puzzle."];
        highlights.push({ kind: "step", id: 54919172 });
    }
    if (n.type.endsWith(".CryptPuzzle") && memory.place) {
        step.requirements = [memory.place];
        step.iconItemID = graph.nodes[memory.place.ref].id;
    }
    if (n.type.endsWith(".dragonslayerii.MapPuzzle")) {
        const id = 19988482, grid = widget(id);
        const bounds = (i) => (grid?.dynamicChildren ?? grid?.children)?.[i]?.bounds;
        const positions = n.currentPositionsVarbits;
        let expected = 0;
        for (const [i, bit] of positions.entries()) {
            if (bit < 0)
                continue;
            expected++;
            if (snapshot.varbits[bit] === expected)
                continue;
            const j = positions.findIndex((b, k) => k > i && b >= 0 && snapshot.varbits[b] === expected);
            if (j < 0)
                return;
            for (const child of [i, j])
                highlights.push({ kind: "step", id, child });
            const a = bounds(i), b = bounds(j);
            if (a && b)
                overlays.push({
                    kind: "line",
                    x: a.x + a.width / 2,
                    y: a.y + a.height / 2,
                    x2: b.x + b.width / 2,
                    y2: b.y + b.height / 2,
                });
            return;
        }
        step.text = ["Click the highlighted tiles to rotate them to complete the puzzle."];
        n.currentRotationVarbits.forEach((bit, child) => {
            const rotation = snapshot.varbits[bit];
            if (bit < 0 || !rotation)
                return;
            highlights.push({ kind: "step", id, child });
            const b = bounds(child);
            if (b)
                overlays.push({
                    kind: "text",
                    text: String((4 - rotation) % 4),
                    x: b.x + b.width / 2,
                    y: b.y + b.height / 2,
                });
        });
    }
    if (n.type.endsWith(".YewnocksPuzzle") && memory.machine) {
        const { selection, buttons, text } = memory.machine;
        if (selection)
            step.requirements = selection;
        if (text)
            step.text = [text];
        if (buttons) {
            step.widgetDetails = [];
            for (const id of buttons)
                highlights.push({ kind: "step", id });
        }
        if (step.type.endsWith(".DiscInsertionStep") && selection) {
            const side = widget(55836672);
            (side?.dynamicChildren ?? side?.children ?? snapshot.inventory).forEach((item, i) => {
                if (item && selection.some((r) => itemIds(graph, r).includes(item.itemId ?? item.id)))
                    highlights.push({ kind: "step", id: 55836672, child: item.slot ?? i });
            });
        }
    }
    if (n.type.endsWith(".theeyesofglouphrie.PuzzleStep") && memory.discs) {
        step.requirements = memory.discs.requirements;
        for (const r of step.requirements)
            overrides.set(r.ref, { ...graph.nodes[r.ref], quantity: r.quantity });
        if (memory.discs.select) {
            step.widgetDetails = [];
            snapshot.inventory.forEach((item, i) => {
                if (memory.discs.select.includes(item.id))
                    highlights.push({ kind: "step", id: 12124160, child: item.slot ?? i });
            });
        }
    }
    if (n.type.endsWith(".HerblorePuzzle") && memory.statue) {
        const { location: [, point, direction, path], recipe: [name, id, , items], } = memory.statue;
        step.definedPoint = { ref: graph.nodes.length };
        overrides.set(step.definedPoint.ref, { worldPoint: point });
        step.alternateObjectIDs = [id, id + 1];
        markRoute(graph, step, overrides, path);
        step.requirements = items;
        step.text = [
            "Use the " +
                name.toLowerCase() +
                " potion ingredients on the statue up the " +
                direction +
                " You can get ingredients by using your druid pouch on the druid spirits around the area.",
        ];
    }
}
function whiteText(widget, group, from, to, pattern) {
    const lines = [];
    for (let i = from; i <= to; i++) {
        const line = widget((group << 16) | i);
        if (!line)
            break;
        const match = line.text?.match(pattern);
        if (match)
            lines.push(match[1]);
    }
    return lines;
}
function advancedEvents(graph, snapshot, memory, events, check, widget, inside) {
    if (graph.variant === "MONKEY_MADNESS_II") {
        const dungeon = graph.nodes.find((n) => n.type.endsWith(".AgilityDungeonSteps"));
        if (dungeon && snapshot.localPlayer)
            updateDungeon(graph, dungeon, snapshot.localPlayer, memory, check, inside);
        const sabotage = graph.nodes.find((n) => n.type.endsWith(".MM2Sabotage"));
        if (!sabotage)
            return;
        const count = [1, 2, 3, 4, 5, 6].filter((i) => !check(sabotage["placedSatchel" + i].ref)).length;
        const quantities = (memory.quantities ?? (memory.quantities = new Map()));
        for (const r of [sabotage.filledSatchelCurrentQuantity, sabotage.satchelCurrentQuantity])
            quantities.set(graph.nodes[r.ref], count);
        return;
    }
    const b = graph.bindings;
    if (!b)
        return;
    const passed = (memory.passed ?? (memory.passed = {}));
    const stats = (memory.statues ?? (memory.statues = {}));
    for (const e of events) {
        if (e.type !== "chatMessage" || !["MESBOX", 115].includes(e.typeId ?? e.chatType) || !snapshot.localPlayer)
            continue;
        const word = e.message?.match(/<col=0000b2>([A-Za-z]+) /)?.[1];
        const pos = ["Zema", "Oma", "Yeya", "Naui"].indexOf(word);
        if (pos < 0)
            continue;
        b.elementalStatueDetails.forEach((r, i) => {
            const statue = graph.nodes[r.ref];
            if (!inside(snapshot.localPlayer, graph.nodes[statue.elementZone.ref]))
                return;
            stats[b.statueActivateSteps[pos].ref] = statue;
            passed[statue.hasBeenInspected.ref] = true;
            (memory.requiredValues ?? (memory.requiredValues = new Map())).set(graph.nodes[b.activateStatueRequirements[pos].ref], i + 1);
        });
    }
    if (!passed[b.hasReadCompletedNote.ref]) {
        const match = widget(52953099)?.text?.match(/([A-Za-z]+) - ([A-Za-z]+) - ([A-Za-z]+)/);
        if (match) {
            memory.janus = { index: b.tellJanusPasscode.ref, choices: match.slice(1).map((s) => s + ".") };
            passed[b.hasReadCompletedNote.ref] = true;
        }
    }
    if (!passed[b.knowPoemSolution.ref]) {
        const directions = whiteText(widget, 808, 8, 18, /<col=faf9f6>([A-Za-z]+)/).map((word) => ["Makt", "Takam", "Uitt", "Silam"].indexOf(word));
        if (directions.length !== 4 || directions.includes(-1))
            return;
        const arrows = graph.nodes[b.inputArrows.ref];
        const buttons = new Map(arrows.directionToWidgetId);
        const expectedValues = [0];
        directions.forEach((dir, i) => expectedValues.push(expectedValues[i] + (dir << (2 * i))));
        memory.arrows = {
            expectedValues,
            expectedButtonToPress: [...directions.map((dir) => buttons.get(dir)), arrows.CONFIRM_BUTTON_ID],
            text: [
                "The solution to this puzzle is " +
                    directions.map((dir) => ["Up", "Right", "Down", "Left"][dir]).join(" ") +
                    ".",
            ],
        };
        passed[b.knowPoemSolution.ref] = true;
    }
}
// Render the guide's waypoints through the same marked tiles as ordinary step hints.
function markRoute(graph, step, overrides, path) {
    step.markedTiles = path.map((worldPoint, i) => {
        const ref = graph.nodes.length + 1 + i;
        overrides.set(ref, { worldPoint });
        return { ref };
    });
}
function updateDungeon(graph, n, player, memory, check, inside) {
    const state = (memory.dungeon ?? (memory.dungeon = { v2: {}, wrong: {}, known: {} }));
    for (const [i, side] of [
        [1, "South"],
        [2, "North"],
        [3, "South"],
        [4, "North"],
        [6, "West"],
    ]) {
        if (check(n["path" + i + side + "IsWrong"].ref))
            state.v2[i] = true;
    }
    for (const [name, from, , start, end, wrong] of n.routes) {
        if (check(wrong.ref))
            state.wrong[name] = true;
        if (state.last && inside(state.last, graph.nodes[start.ref]) && inside(player, graph.nodes[end.ref]))
            state.known[from] = name;
    }
    state.last = { x: player.x, y: player.y, plane: player.plane };
}
// Only remember a successful crossing for the session that observed it. Never follow a loop.
function dungeonPath(n, state) {
    const path = [...(state.v2[4] ? n.path4V2 : n.path4V1)];
    const seen = new Set();
    let id = state.v2[4] ? 0 : 2;
    while (!seen.has(id) && n.fifthSectionMap[id]) {
        seen.add(id);
        const names = [state.known[id], ...n.fifthSectionMap[id]];
        const name = names.find((s) => s && !state.wrong[s] && !seen.has(Number(s.split("E")[1])));
        if (!name)
            break;
        const route = n.routes.find((r) => r[0] === name);
        if (!route)
            break;
        path.push(...route[6]);
        id = route[2];
    }
    return path;
}
function itemIds(graph, r) {
    const item = graph.nodes[r.ref];
    return [item.id, ...(item.alternateItems ?? [])];
}
function monolith(n, snapshot, check) {
    const at = (x, y, id = 49584) => snapshot.objects?.some((o) => o.id === id &&
        o.x === snapshot.baseX + x &&
        o.y === snapshot.baseY + y &&
        o.plane === snapshot.localPlayer?.plane);
    const shapes = new Map(n.shapes);
    const count = snapshot.inventory.reduce((sum, o) => sum + (shapes.has(o.id) ? o.quantity : 0), 0);
    const has = (id) => snapshot.inventory.some((o) => o.id === id && o.quantity > 0);
    if (at(53, 53) && check(n.inStartZone.ref))
        return n.pushSouthernMonolithUp.ref;
    if (count < 3)
        return n.getFirstShapes.ref;
    if (has(28573)) {
        if (at(51, 61))
            return n.pushSWMonolithNorth.ref;
        if (at(55, 65, 49586))
            return (at(51, 64) ? n.pushNWMonolithEast : n.pushSmallMonolithSouth).ref;
        return (at(53, 65) ? n.pushNWMonolithWest : n.openChestForCrystalChimeSeed).ref;
    }
    if (has(28574)) {
        if (count < 9)
            return n.getThirdShapes.ref;
        if (!check(n.crystalChime.ref))
            return n.inspectSingingBowl.ref;
        return (at(55, 61) ? n.pushSEMonolithWest : n.unlockTheGate).ref;
    }
    if (at(51, 61))
        return n.pushSWMonolithNorth.ref;
    if (at(51, 64))
        return n.pushNWMonolithEast.ref;
    return (count < 6 ? n.getSecondShapes : n.picklockChestForFirstKey).ref;
}
function yewnock(graph, n, snapshot, memory, check, widget) {
    const hint = (memory.machine = {});
    const p = snapshot.varps ?? {};
    const values = new Map(n.discToValue);
    const inventory = new Map();
    let count = 0;
    for (const item of snapshot.inventory)
        if (values.has(item.id)) {
            inventory.set(item.id, (inventory.get(item.id) ?? 0) + item.quantity);
            count += item.quantity;
        }
    if (count < 3)
        return n.getMoreDiscs.ref;
    if (!values.has(p[3997]) || !values.has(p[3998]) || !values.has(p[3999]))
        return n.clickMachineOnce.ref;
    const first = values.get(p[3997]) + values.get(p[3998]);
    const second = values.get(p[3999]);
    const single = new Map(n.valueToRequirement).get(first);
    const pairs = new Map(n.valueToDoubleDiscRequirement).get(second);
    if (!single || !pairs?.length)
        return n.getMoreDiscs.ref;
    // Reserve a physical disc per slot, then look for an exchange using only spare discs.
    function take(stock, r) {
        const id = itemIds(graph, r).find((id) => stock.get(id));
        if (id == null)
            return false;
        stock.set(id, stock.get(id) - 1);
        return true;
    }
    const haveFirst = take(inventory, single);
    let needs = [single], remaining = inventory;
    if (haveFirst) {
        let best = -1;
        for (const pair of pairs) {
            const [a, b = a] = graph.nodes[pair.ref].itemRequirements;
            const stock = new Map(inventory);
            const missing = [a, b].filter((r) => !take(stock, r));
            if (!missing.length) {
                if (!check(n.machineOpen.ref))
                    return n.clickMachine.ref;
                const solution = [single, a, b];
                const slot = solution.findIndex((r, i) => !itemIds(graph, r).includes(p[3994 + i]));
                if (slot < 0)
                    return n.machineSubmit.ref;
                if (p[3994 + slot] > 0)
                    return n.machineReset.ref;
                hint.selection = [solution[slot]];
                hint.buttons = [(848 << 16) | (19 + slot)];
                return n.machineInsertDisc.ref;
            }
            if (2 - missing.length > best) {
                remaining = stock;
                needs = missing;
                best = 2 - missing.length;
            }
            else if (best === 0)
                needs.push(...missing);
        }
    }
    const exchanges = new Map(n.valuePossibleSingleDiscExchangesRequirements);
    const input = needs
        .flatMap((r) => exchanges.get(values.get(graph.nodes[r.ref].id)) ?? [])
        .find((r) => remaining.get(graph.nodes[r.ref].id));
    if (check(n.exchangerOpen.ref)) {
        const output = [55640085, 55640088, 55640091, 55640094].find((id) => needs.some((r) => itemIds(graph, r).includes(widget?.(id)?.itemId)));
        if (output != null) {
            hint.buttons = [55640099, output];
            return n.exchangerConfirm.ref;
        }
        const inserted = [55640072, 55640077, 55640082].map((id) => widget?.(id)?.itemId).filter((id) => id > 0);
        if (inserted.length) {
            if (inserted.length !== 1 || !input || !itemIds(graph, input).includes(inserted[0]))
                return n.exchangerReset.ref;
            hint.text =
                "Click the exchange button until a " +
                    needs.map((r) => graph.nodes[r.ref].name).join(" or ") +
                    " appears.";
            return n.exchangerExchange.ref;
        }
        if (input) {
            hint.selection = [input];
            hint.buttons = [55640072];
            return n.exchangerInsertDisc.ref;
        }
    }
    if (!input) {
        hint.selection = needs;
        return n.getMoreDiscs.ref;
    }
    hint.text =
        (haveFirst ? "A solution" : "A partial solution") +
            " has been calculated, " +
            (check(n.machineOpen.ref)
                ? "exit the machine interface & click Yewnock's exchanger."
                : "click Yewnock's exchanger to start exchanging discs.");
    return n.useExchanger.ref;
}
