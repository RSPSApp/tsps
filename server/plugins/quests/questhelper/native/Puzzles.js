// Generated from the Quest Helper Hub plugin by server/scripts/sync-quest-helper.cjs.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requiredPuzzleVarbits = requiredPuzzleVarbits;
exports.supportsPuzzle = supportsPuzzle;
exports.puzzleStep = puzzleStep;
exports.puzzleView = puzzleView;
// Helper-specific logic from Zoinkwiz/quest-helper at the revision pinned in NOTICE.json.
// References and ids are shared across sessions. Never edit a node in the exported graph.
const CastleDrakan_1 = require("./CastleDrakan");
const ForsakenTower_1 = require("./ForsakenTower");
const PuzzleGrids_1 = require("./PuzzleGrids");
const Advanced_1 = require("./Advanced");
const Arrav_1 = require("./Arrav");
const TowerOfLife_1 = require("./TowerOfLife");
const HotCold_1 = require("./HotCold");
const dyes = { red: 1763, yellow: 1765, blue: 1767, orange: 1769, green: 1771, purple: 1773 };
const flagParts = ["top", "bottom", "skull"];
const variables = {
    ...Advanced_1.advancedVariables,
    ...ForsakenTower_1.towerVariables,
    "thebloodmoonrises.CastleDrakanGoalStep": [],
    "thebloodmoonrises.CastleDrakanActionStep": [],
    "thebloodmoonrises.CastleDrakanRoomStep": [],
    "thebloodmoonrises.DrakanClockSolver": [],
    "thebloodmoonrises.DrakanClockSolver$ClockRotationStep": [],
    "thebloodmoonrises.GildedBookPuzzle": [15550, 15551, 15552, 15553, 15554, 15555, 15556, 15557],
    ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => ["treesolvers.TreeSolver" + (i + 1), []])),
    "themagearenaii.MageArenaBossStep": [6062],
    "sinsofthefather.ValveStep": [],
    "sinsofthefather.DoorPuzzleStep": [],
    "akingdomdivided.XericsLookoutStepper": [],
    "akingdomdivided.StatuePuzzle": [12306, 12307, 12308, 12309],
    "akingdomdivided.StonePuzzleStep": [],
    "lunardiplomacy.BringLunarItems": [],
    "lunardiplomacy.MimicChallenge": [2419, 2420],
    "lunardiplomacy.NumberChallenge": [2417, 2421],
    "lunardiplomacy.ChanceChallenge": [2411, 2399, 2404, 2403, 2400, 2402, 2401],
    "lunardiplomacy.MemoryChallenge": [2412, 2413, 2414, 2415],
    "toweroflife.PressureMachine": [3347, 3348, 3349, 3350, 3351, 3352, 3353, 3355, 3356, 3357],
    "toweroflife.PipeMachine": [3341, 3342, 3343, 3344, 3345],
    "toweroflife.Cage": [],
    "rubblesolvers.RubbleSolverOne": [],
    "rubblesolvers.RubbleSolverTwo": [],
    "rubblesolvers.RubbleSolverThree": [],
    "rubblesolvers.RubbleSolverFour": [],
    "thecurseofarrav.TilePuzzleSolver": [],
    "thecurseofarrav.MetalDoorSolver": [],
    "songoftheelves.CadarnLightPuzzle": [],
    "songoftheelves.CrwysLightPuzzle": [],
    "songoftheelves.AmloddLightPuzzle": [],
    "songoftheelves.MeilyrLightPuzzle": [],
    "songoftheelves.HefinLightPuzzle": [],
    "songoftheelves.TrahaearnLightPuzzle": [],
    "songoftheelves.IorwerthLightPuzzle": [],
    "songoftheelves.BaxtorianPuzzle": [],
    "piratestreasure.RumSmugglingStep": [],
    "recruitmentdrive.SirRenItchoodStep": [666],
    "recruitmentdrive.DoorPuzzle": [666],
    "recruitmentdrive.MissCheeversStep": [],
    "recruitmentdrive.MsHynnAnswerDialogQuizStep": [667],
    "recruitmentdrive.LadyTableStep": [667],
    "enchantedkey.EnchantedKeyDigStep": [1391],
    "icthlarinslittlehelper.DoorPuzzleStep": Array.from({ length: 20 }, (_, i) => 420 + i),
    "scrambled.EggSolver": [],
    "scrambled.EggSolver$EggPieceStep": [],
    "templeoftheeye.RuneEnergyStep": [],
    "ghostsahoy.DyeShipSteps": [],
    "troubledtortugans.RepairTown": [],
    "betweenarock.PuzzleStep": [],
    "theslugmenace.PuzzleStep": [12155, 12157, 12159],
    "hazeelcult.HazeelValves": [],
    "elementalworkshopii.ConnectPipes": [],
    "demonslayer.IncantationStep": [2562, 2563, 2564, 2565, 2566],
    "shadowofthestorm.IncantationStep": [1373, 1374, 1375, 1376, 1377],
    "myarmsbigadventure.AddDung": [2791],
    "myarmsbigadventure.AddCompost": [2792],
    "thefremennikisles.KillTrolls": [3312],
    "insearchofknowledge.FeedingAimeri": [8393],
    "swansong.FishMonkfish": [2105],
    "swansong.FixWall": [2100, 2101, 2102, 2103, 2104],
    "rumdeal.SlugSteps": [1354],
    "deserttreasure.GiveItems": [368, 371, 369, 370, 365, 366, 367],
    "inaidofthemyreque.FillBurghCrate": [1976, 1991, 1992, 1993],
    "enlightenedjourney.TaverleyBalloonFlight": [2882, 2883, 2884],
    "enlightenedjourney.GiveAugusteItems": [],
    "priestinperil.BringDrezelPureEssenceStep": [],
    "biohazard.GiveIngredientsToHelpersStep": [],
    "watchtower.SkavidChoice": [],
    "dreammentor.SelectingCombatGear": [],
    "beneathcursedsands.TombRiddle": [13862, 13861, 13860, 13859],
    "ratcatchers.RatCharming": [1420, 1413],
    "coldwar.PenguinEmote": [3307, 3300, 3301, 3302],
    "olafsquest.PaintingWall": [3541, 3542, 3543, 3544],
    "tribaltotem.PuzzleStep": [14807, 14808, 14809, 14810],
    "kingsransom.LockpickPuzzle": [3894, 3895, 3896, 3897, 3901, 3902, 3903, 3904, 3905],
    "secretsofthenorth.AskAboutRitual": [14743, 14744],
    "secretsofthenorth.TellAboutMurder": [14731, 14730, 14732],
    "secretsofthenorth.SolveChestCode": [],
    "secretsofthenorth.SolveDoorCode": [],
    "thefremenniktrials.CombinationPuzzle": [],
};
const key = (node) => node.type.split(".").slice(-2).join(".");
function requiredPuzzleVarbits(node) {
    if (key(node) === "thebloodmoonrises.DrakanClockSolver")
        return [node.bigHandVarbit, node.smallHandVarbit];
    return node.type.startsWith("helpers.") ? variables[key(node)] ?? [] : [];
}
function supportsPuzzle(node) {
    return !!variables[key(node)] || key(node) === "lairoftarnrazorlor.TarnRoute"
        || (node.type.endsWith(".ArrowChestPuzzleStep") && !!node.expectedButtonToPress?.length)
        || (node.type.endsWith(".ChestCodeStep") && !!node.goalValues?.length && !!node.text?.length);
}
function amount(graph, ref, snapshot) {
    const item = graph.nodes[ref.ref];
    return snapshot.inventory.reduce((total, i) => total + (i.id === item.id || item.alternateItems?.includes(i.id) ? i.quantity : 0), 0);
}
function puzzleStep(graph, index, snapshot, memory, events, check, widget) {
    const n = graph.nodes[index];
    const v = snapshot.varbits ?? {};
    if (key(n).startsWith("treesolvers.TreeSolver"))
        return n.conditionalStep.ref;
    if (ForsakenTower_1.towerVariables[key(n)])
        return (0, ForsakenTower_1.towerStep)(n, index, snapshot, memory, check, widget);
    if (Advanced_1.advancedVariables[key(n)])
        return (0, Advanced_1.advancedStep)(graph, index, snapshot, memory, events, check, widget);
    switch (key(n)) {
        case "thebloodmoonrises.CastleDrakanRoomStep": return (0, CastleDrakan_1.castleDoor)(graph.nodes, n, check);
        case "thebloodmoonrises.DrakanClockSolver": return (0, CastleDrakan_1.clockStep)(n, v, memory);
        case "themagearenaii.MageArenaBossStep":
            (0, HotCold_1.locateBoss)(n, snapshot, events, memory, check);
            return index;
        case "rubblesolvers.RubbleSolverOne":
        case "rubblesolvers.RubbleSolverTwo":
        case "rubblesolvers.RubbleSolverThree":
        case "rubblesolvers.RubbleSolverFour":
            return n.conditionalStep.ref;
        case "thecurseofarrav.MetalDoorSolver":
            return (0, Arrav_1.arravDoor)(n, memory, widget ?? (() => undefined));
        case "thecurseofarrav.TilePuzzleSolver": {
            const path = memory.arravPath = (0, Arrav_1.arravPath)(snapshot);
            if (!path)
                return n.fallbackStep.ref;
            const west = path[path.length - 1][0];
            const player = snapshot.localPlayer;
            return player.x <= west ? n.finishPuzzleStep.ref : n.pathStep.ref;
        }
        case "songoftheelves.BaxtorianPuzzle": {
            const pillars = n.pillars.map((r) => graph.nodes[r.ref]);
            const state = memory.baxtorian ?? (memory.baxtorian = { answers: {}, placed: {} });
            const hint = widget?.(15007747)?.text;
            const answers = new Map(n.items);
            if (hint) {
                const i = pillars.findIndex(p => p.answerText && hint.includes(p.answerText));
                if (i >= 0) {
                    const clue = hint.replace(pillars[i].answerText, "");
                    if (answers.has(clue))
                        state.answers[i] = clue;
                    const remaining = n.unknownItems.filter((id) => !Object.values(state.answers).includes(id));
                    if (remaining.length === 1)
                        state.answers[pillars.length - 1] = remaining[0];
                }
            }
            const placed = widget?.(12648450)?.text?.match(/You place the (.+?) on the pillar[.]/)?.[1];
            const matches = (ref) => {
                const item = graph.nodes[ref.ref];
                return item.itemRequirements ? item.itemRequirements.some(matches) : placed.includes(item.name);
            };
            for (const event of events) {
                if (event.type !== "graphicsObjectCreated" || event.id !== 86 || !placed)
                    continue;
                const i = pillars.findIndex(({ wp }) => event.x === wp[0] && event.y === wp[1] && event.plane === wp[2]);
                if (i >= 0)
                    for (const [id, ref] of answers)
                        if (matches(ref))
                            state.placed[i] = id;
            }
            for (const [i, pillar] of pillars.entries()) {
                if (pillar.answerText && !state.answers[i])
                    return pillar.inspectStep.ref;
                if (!pillar.answerText || state.answers[i] !== state.placed[i]) {
                    state.item = answers.get(state.answers[i]);
                    return pillar.useStep.ref;
                }
            }
            return;
        }
        case "enchantedkey.EnchantedKeyDigStep":
            (0, HotCold_1.locateKey)(n, snapshot, events, memory);
            return index;
        case "sinsofthefather.ValveStep": {
            if (!memory.flow) {
                const total = Number(widget?.(40960007)?.text?.match(/\d+/)?.[0]);
                for (let north = Math.min(Math.floor(total / n.GALLONS_NORTH), 5); north > 0; north--) {
                    const south = (total - north * n.GALLONS_NORTH) / n.GALLONS_SOUTH;
                    if (Number.isInteger(south)) {
                        memory.flow = { North: north, South: south };
                        break;
                    }
                }
            }
            const flow = memory.flow;
            if (!flow)
                return n.readNote.ref;
            const menu = widget?.(12255235);
            const message = widget?.(15007747)?.text;
            for (const side of ["South", "North"]) {
                if (!check(n["at" + side + "Valve"].ref))
                    continue;
                if (menu)
                    flow[side + "Done"] = (menu.dynamicChildren ?? menu.children ?? []).some((w) => w?.text === flow[side] + " (current)");
                else if (message?.includes("You set the valve"))
                    flow[side + "Done"] = message.includes(String(flow[side]));
            }
            const next = !flow.SouthDone ? "South" : !flow.NorthDone ? "North" : undefined;
            if (!next)
                return n.cutTree.ref;
            return n["set" + next + "Valve" + (check(n["at" + next + "Valve"].ref) ? "" : "NoHighlight")].ref;
        }
        case "akingdomdivided.StonePuzzleStep": {
            const clues = memory.stones ?? (memory.stones = {});
            const found = widget?.(15007747);
            const match = !found?.hidden && found?.text?.match(/'([ROSE])[^']*?(\d)'/);
            if (match)
                clues[match[1]] = match[2];
            const next = [..."ERSO"].find(letter => !clues[letter]);
            if (next)
                return n["check" + next + "Stone"].ref;
            const here = check(n.inPanelZone.ref);
            return here == null ? undefined : (here ? n.checkPanel : n.squeezeThroughVines).ref;
        }
        case "akingdomdivided.StatuePuzzle": {
            const cities = ["HOSIDIUS", "ARCEUUS", "SHAYZIEN", "LOVAKENGJ", "PISCARILIUS"];
            const panel = widget?.(15007747);
            if (!memory.cityOrder && !panel?.hidden) {
                const order = panel?.text?.toUpperCase().split(/[^A-Z]+/).filter((word) => cities.includes(word));
                if (order?.length === 5 && new Set(order).size === 5)
                    memory.cityOrder = order;
            }
            const upstairs = check(n.inLeglessFaunF1.ref);
            if (upstairs == null)
                return;
            if (!memory.cityOrder)
                return (upstairs ? n.checkPanel : n.climbUpPillarLeglessFaun).ref;
            const statues = requiredPuzzleVarbits(n).map(id => v[id]);
            if (!statues.every(Number.isInteger))
                return;
            if (statues.some((value, i) => value && value !== cities.indexOf(memory.cityOrder[i]) + 1))
                return n.invalidState.ref;
            if (upstairs)
                return n.climbDownLeglessFaun.ref;
            const next = statues.indexOf(0);
            return new Map(n.statueMap).get(memory.cityOrder[next < 0 ? 4 : next])?.ref;
        }
        case "lunardiplomacy.NumberChallenge": {
            if (v[2417] == null || v[2421] == null)
                return;
            const pair = ["79", "37", "67", "15", "20", "45", "16", "34", "34", "36", "31", "89", "48", "51", "54", "51"][v[2417]];
            return pair ? n["press" + pair[v[2421] === 0 ? 0 : 1]].ref : n.catchStep.ref;
        }
        case "lunardiplomacy.MimicChallenge":
            if (v[2419] == null || (v[2419] && v[2420] == null))
                return;
            return ([n.talk, n.cry, n.bow, n.dance, n.wave, n.think][v[2419] ? v[2420] : 0] ?? n.talk).ref;
        case "lunardiplomacy.ChanceChallenge": {
            const [goal, ...states] = requiredPuzzleVarbits(n).map(id => v[id]);
            if (goal == null)
                return;
            const solution = new Map(n.solutions).get(goal);
            if (!solution)
                return n.talk.ref;
            if (!states.every(Number.isInteger))
                return;
            const i = [1, 6, 5, 2, 4, 3].findIndex((face, i) => (states[i] ? 7 - face : face) !== solution[i]);
            return i === -1 ? n.talk.ref : n["spinD" + (i + 1)].ref;
        }
        case "lunardiplomacy.BringLunarItems": {
            const items = [n.sealOfPassage];
            for (const name of ["amulet", "boots", "cape", "gloves", "helm", "legs", "ring", "torso"]) {
                const given = check(n["handedIn" + name[0].toUpperCase() + name.slice(1)].ref);
                if (given == null)
                    return;
                if (!given)
                    items.push(n[name]);
            }
            memory.lunarItems = items;
            return index;
        }
        case "scrambled.EggSolver": return n.solvePuzzle.ref;
        case "templeoftheeye.RuneEnergyStep": {
            const energy = memory.energy ?? (memory.energy = { order: [], position: 0 });
            for (const e of events) {
                if (e.type !== "chatMessage" || ![0, "GAMEMESSAGE"].includes(e.chatType ?? e.typeId) || !e.message)
                    continue;
                if (e.message.includes(n.failedText))
                    energy.position = 0;
                if (!e.message.includes(n.endText) || energy.position >= n.runicEnergies.length)
                    continue;
                const match = n.runicEnergies.find((r) => e.message.includes(graph.nodes[r.ref].name));
                if (match)
                    energy.order[energy.position++] = match.ref;
            }
            return index;
        }
        case "ghostsahoy.DyeShipSteps": {
            const flag = memory.flag ?? (memory.flag = { goal: {}, current: {} });
            const mast = widget?.(15007747)?.text?.match(/The (top|bottom|skull) (?:emblem|half of the flag) is coloured (\w+)\./);
            if (mast && dyes[mast[2]])
                flag.goal[mast[1]] = mast[2];
            const inspection = widget?.(12648450)?.text ?? "";
            for (const [, part, colour] of inspection.matchAll(/(?:The |dye the )(top|bottom|skull) (?:emblem|of the flag) (?:is )?(\w+)\./g)) {
                if (dyes[colour] || colour === "white")
                    flag.current[part] = colour;
            }
            const deck = check(n.onDeck.ref), mastLevel = check(n.onTopOfShip.ref);
            if (!flagParts.every(part => flag.goal[part]))
                return (deck ? n.goUpToMast : mastLevel ? n.searchMast : n.goUpToDeckForMast).ref;
            const i = flagParts.findIndex(part => flag.goal[part] !== flag.current[part]);
            if (i >= 0)
                return [n.dyeTop, n.dyeBottom, n.dyeSkull][i].ref;
            return (mastLevel ? n.goDownToMan : deck ? n.talkToMan : n.goUpToMan).ref;
        }
        case "troubledtortugans.RepairTown": {
            const repairs = [
                ["KrillStall", 1, 1, 2], ["KrillWall", 0, 2, 2], ["StromWall", 0, 2, 2],
                ["StromCrates", 2, 0, 1], ["CocoStall", 1, 1, 2], ["CocoCrates", 2, 0, 1],
            ];
            const needed = [0, 0, 0];
            let task;
            for (const [name, ...cost] of repairs) {
                const repaired = check(n["repaired" + name].ref);
                if (repaired === undefined)
                    return;
                if (repaired)
                    continue;
                task ?? (task = n["repair" + name]);
                cost.forEach((count, i) => needed[i] += count);
            }
            memory.repairNeeds = needed;
            const missing = [n.seaShells, n.tortuganScutes, n.jatobaLogs].map((r, i) => Math.max(0, needed[i] - amount(graph, r, snapshot)));
            const free = 28 - snapshot.inventory.filter((i) => i.id >= 0 && i.quantity > 0).length;
            const next = missing.findIndex(count => count > 0);
            if (next >= 0 && free >= missing.reduce((a, b) => a + b))
                return [n.gatherShells, n.gatherScutes, n.chopJatobaTrees][next].ref;
            return task?.ref;
        }
        case "hazeelcult.HazeelValves": {
            const menu = widget?.((219 << 16) | 1);
            const text = (menu?.dynamicChildren ?? menu?.children)?.[0]?.text ?? widget?.((229 << 16) | 3)?.text;
            const valves = [1, 2, 3, 4, 5];
            const here = valves.find(i => check(n["atValve" + i].ref));
            if (here && (text?.includes("left") || text?.includes("right"))) {
                const id = graph.nodes[n["solved" + here].ref].runeliteIdentifier;
                (memory.profile ?? (memory.profile = {}))[id] = String(text.includes("left") === (here === 3));
            }
            const next = valves.find(i => memory.profile?.[graph.nodes[n["solved" + i].ref].runeliteIdentifier] !== "true");
            (memory.passed ?? (memory.passed = {}))[n.solved.ref] = !next;
            return next ? n["turnValve" + next + (here === next ? "" : "NoDialog")].ref : n.catchState.ref;
        }
        case "beneathcursedsands.TombRiddle": {
            if (!memory.urns) {
                const plaque = widget?.((749 << 16) | 2);
                const text = (plaque?.staticChildren ?? plaque?.children ?? []).map((w) => w?.text ?? "").join(" ");
                const match = (options, before, after = "") => options.find(([word]) => text.includes(before + word + after))?.[1];
                const urns = [match(n.gods, "", " arrived just before"), match(n.gods, "arrived just before the "),
                    match(n.items, "To the one that arrived first, he offered "), match(n.items, "The one that was offered ")];
                if (!urns.every(Number.isInteger))
                    return n.inspectPlaque.ref;
                memory.urns = urns;
            }
            const bits = requiredPuzzleVarbits(n);
            if (bits.some(id => v[id] == null))
                return;
            const i = bits.findIndex((id, i) => v[id] !== memory.urns[i]);
            if (i === -1)
                return n.pullLever.ref;
            const emblem = new Map(n.emblems).get(memory.urns[i]);
            if (!emblem || !check(emblem.ref))
                return n.obtainEmblems.ref;
            return [n.placeNorthernUrn, n.placeCentreNorthUrn, n.placeCentreSouthUrn, n.placeSouthernUrn][i].ref;
        }
        case "ratcatchers.RatCharming": {
            if (!Number.isInteger(v[1420]))
                return;
            for (const [i, requirement] of n.noteRequirements.entries()) {
                const correct = check(requirement.ref);
                if (correct == null)
                    return;
                if (correct)
                    continue;
                if (v[1420] !== i)
                    return (v[1420] < i ? n.goNext : n.goPrevious).ref;
                if (i === 4 && v[1413] === 0)
                    return n.clickOctave.ref;
                return n.noteSteps[i].ref;
            }
            return n.clickDone.ref;
        }
        case "biohazard.GiveIngredientsToHelpersStep": {
            const options = [[n.sulphuricBroline, n.giveHopsBroline], [n.liquidHoney, n.giveChancyHoney], [n.ethenea, n.giveVinciEthenea]];
            const held = options.filter(([item]) => check(item.ref));
            const npc = snapshot.npcs?.find((a) => a.index === snapshot.localPlayer.interactingIndex);
            const chosen = held.find(([, r]) => graph.nodes[r.ref].npcID === npc?.id)
                ?? held.find(([, r]) => r.ref === memory.biohazard) ?? held[0];
            if (chosen)
                memory.biohazard = chosen[1].ref;
            return memory.biohazard;
        }
        case "swansong.FishMonkfish": {
            const left = 6 - v[2105] - amount(graph, n.cookedMonkfish, snapshot);
            if (!Number.isFinite(left))
                return;
            return (left <= 0 ? n.talkToArnoldWithMonkfish
                : amount(graph, n.rawMonkfish, snapshot) >= left ? n.cookMonkfish : n.fishMonkfish).ref;
        }
        case "swansong.FixWall": {
            const walls = requiredPuzzleVarbits(n).map(id => v[id]);
            if (walls.some(x => x !== 0 && x !== 1))
                return;
            const left = walls.filter(x => !x).length;
            if (!left)
                return;
            return (amount(graph, n.ironSheets, snapshot) < left ? n.useIronBar : n["repairWall" + (walls.indexOf(0) + 1)]).ref;
        }
        case "rumdeal.SlugSteps": {
            const left = 5 - v[1354];
            if (!Number.isFinite(left))
                return;
            return (left <= 0 ? n.pullPressureLever : amount(graph, n.sluglings, snapshot) >= left
                ? n.pressureSluglings : n.getSluglings).ref;
        }
        case "enlightenedjourney.TaverleyBalloonFlight": {
            const delta = n.sections[v[2884] - 1]?.[v[2882] + 1] - v[2883];
            if (!Number.isFinite(delta))
                return;
            return (delta === 0 ? n.goStraight : delta === 1 ? n.burnLog : delta > 1 ? n.dropSand
                : delta === -1 ? n.pullRope : n.pullRedRope).ref;
        }
        case "demonslayer.IncantationStep":
        case "shadowofthestorm.IncantationStep": {
            if (memory.incantation?.index !== index || events.some(e => e.menuOption === "Chant"))
                memory.incantation = { index, next: 0 };
            return n.incantationStep?.ref ?? index;
        }
        default: return supportsPuzzle(n) ? index : undefined;
    }
}
// Make a small session-local patch for dynamic text, quantities and widget hints.
function puzzleView(graph, path, request, memory, widget) {
    const { snapshot } = request;
    const v = snapshot.varbits ?? {};
    const step = { ...graph.nodes[path[path.length - 1]] };
    const highlights = [], overlays = [];
    const overrides = new Map();
    const statue = memory.statues?.[path[path.length - 1]];
    if (statue) {
        step.definedPoint = { ref: graph.nodes.length };
        overrides.set(step.definedPoint.ref, { worldPoint: statue.statuePos });
        step.text = ["Activate the " + statue.elementName + " statue in the west of the room."];
    }
    const choices = [];
    if (memory.janus?.index === path[path.length - 1])
        choices.push(...memory.janus.choices);
    const rules = [];
    const mark = (id) => highlights.push({ kind: "step", id });
    const quantity = (r, count) => {
        if (r && Number.isFinite(count))
            overrides.set(r.ref, { ...graph.nodes[r.ref], quantity: Math.max(0, count) });
    };
    for (const index of path) {
        const n = graph.nodes[index];
        if (!n.type.startsWith("helpers."))
            continue;
        const bits = requiredPuzzleVarbits(n).map(id => v[id]);
        if (bits.some(value => !Number.isInteger(value)))
            continue;
        if (Advanced_1.advancedVariables[key(n)])
            (0, Advanced_1.advancedView)(graph, index, snapshot, memory, widget, step, highlights, overlays, overrides);
        switch (key(n)) {
            case "thecurseofarrav.TilePuzzleSolver":
                if (memory.arravPath && n.pathStep.ref === path[path.length - 1]) {
                    step.linePoints = memory.arravPath;
                }
                break;
            case "thecurseofarrav.MetalDoorSolver": {
                const button = graph.nodes[step.widgetDetails?.[0]?.ref]?.childID;
                if (![21, 22].includes(button) || !memory.doorClicks)
                    break;
                const box = widget((903 << 16) | button)?.bounds;
                if (box)
                    overlays.push({ kind: "text", text: String(memory.doorClicks), x: box.x + box.width / 2 - 4, y: box.y + box.height / 2 + 4 });
                break;
            }
            case "songoftheelves.BaxtorianPuzzle": {
                const item = memory.baxtorian?.item;
                if (item && n.pillars.some((r) => graph.nodes[r.ref].useStep.ref === path[path.length - 1])) {
                    step.requirements = [item];
                    step.iconItemID = graph.nodes[item.ref].id;
                }
                break;
            }
            case "toweroflife.PressureMachine":
            case "toweroflife.PipeMachine":
            case "toweroflife.Cage": {
                const button = (0, TowerOfLife_1.towerHint)(key(n), v, widget);
                if (button)
                    mark(button);
                break;
            }
            case "thebloodmoonrises.GildedBookPuzzle":
                (0, CastleDrakan_1.bookSwap)(step, bits, widget(63045637), highlights, overlays);
                break;
            case "thebloodmoonrises.DrakanClockSolver$ClockRotationStep": {
                if (memory.turns === 0) {
                    step.text = ["You're done with the clock puzzle!"];
                    step.widgetsToHighlight = [];
                    break;
                }
                const bounds = widget((n.groupID << 16) | n.widgetID)?.bounds;
                if (bounds && memory.turns)
                    overlays.push({ kind: "text", text: String(memory.turns),
                        x: bounds.x + bounds.width / 2 - 4, y: bounds.y + bounds.height / 2 + 7 });
                break;
            }
            case "themagearenaii.MageArenaBossStep": {
                const search = memory.arena?.searches[n.godToFind];
                if (!search?.previous)
                    break;
                if (search.candidates.length === 1) {
                    const [, worldPoint, area] = search.candidates[0];
                    step.definedPoint = { ref: graph.nodes.length };
                    overrides.set(step.definedPoint.ref, { worldPoint });
                    step.searchArea = { minX: worldPoint[0] - 14, maxX: worldPoint[0] + 14, minY: worldPoint[1] - 14, maxY: worldPoint[1] + 14, minPlane: 0, maxPlane: 0 };
                    step.text = [n.goFightTextStart + n.abilityDetail, area];
                    step.requirements = [...n.baseRequirements, n.staff];
                }
                else if (!search.candidates.length) {
                    step.text = [...n.text, "Unable to establish spawn location."];
                }
                else {
                    const areas = new Set(search.candidates.map((r) => r[2]));
                    step.text = [...n.text, "Possible locations:", ...areas];
                }
                break;
            }
            case "enchantedkey.EnchantedKeyDigStep": {
                const locations = memory.keySearch?.candidates;
                if (locations?.length === 1) {
                    step.definedPoint = { ref: graph.nodes.length };
                    overrides.set(step.definedPoint.ref, { worldPoint: locations[0][1] });
                }
                break;
            }
            case "icthlarinslittlehelper.DoorPuzzleStep": {
                const tiles = bits.map(b => (b + 1) % 2);
                for (let row = 0; row < 4; ++row) {
                    const offset = row * 5;
                    const match = n.solutions.map((r) => graph.nodes[r.ref]).find((s) => s.rowValue.every((value, col) => value === tiles[offset + col]));
                    if (!match)
                        continue;
                    for (let col = 0; col < 5; ++col) {
                        if (!match.solution[col])
                            continue;
                        mark((147 << 16) | (9 + offset + col));
                        // Each click also flips the adjacent columns in the next two rows.
                        for (let y = row + 1; y <= row + 2 && y < 4; ++y) {
                            for (let x = Math.max(0, col - 1); x <= col + 1 && x < 5; ++x)
                                tiles[5 * y + x] ^= 1;
                        }
                    }
                }
                break;
            }
            case "recruitmentdrive.LadyTableStep": {
                const statue = graph.nodes[n.statues[bits[0]]?.ref];
                if (!statue)
                    break;
                step.text = ["Click the " + statue.text + " once it appears."];
                overrides.set(n.definedPoint.ref, { worldPoint: statue.point });
                break;
            }
            case "recruitmentdrive.MsHynnAnswerDialogQuizStep":
                if (bits[0] && n.answers[bits[0]])
                    step.text = [n.text[0] + " The answer is " + n.answers[bits[0]] + "."];
                break;
            case "recruitmentdrive.DoorPuzzle": {
                const owner = path.map(i => graph.nodes[i]).find(p => p.enterDoorCode?.ref === index);
                const word = owner?.answers?.[bits[0]];
                if (!word || !bits[0])
                    break;
                let complete = true;
                for (let i = 0; i < 4; ++i) {
                    const letter = widget(18677803 + i)?.text?.[0];
                    if (letter === word[i])
                        continue;
                    complete = false;
                    if (!letter)
                        continue;
                    const delta = letter.charCodeAt(0) - 65 - word.charCodeAt(i);
                    const right = ((delta % 26) + 26) % 26 < ((-delta % 26) + 26) % 26;
                    mark(18677807 + i * 2 + Number(right));
                }
                if (complete)
                    mark(18677816);
                break;
            }
            case "theforsakentower.PowerPuzzle":
                bits.forEach((value, child) => {
                    const goal = n.solvedPositions[child];
                    if (goal === 4 ? value !== 0 && value !== 2 : value !== goal)
                        highlights.push({ kind: "step", id: 40894466, child });
                });
                break;
            case "theforsakentower.PotionPuzzle":
                if (memory.fluid && path.includes(n.getFluidRealStep.ref)) {
                    step.text = ["Take Fluid " + memory.fluid + " from the table."];
                    rules.push({ groupId: 187, childId: 3, id: memory.fluid - 1, number: false });
                }
                if (memory.fluid && path.includes(n.useFluidOnRefineryRealStep.ref)) {
                    step.requirements = [...(step.requirements ?? []), n.fluids[memory.fluid]];
                }
                break;
            case "sinsofthefather.ValveStep":
                for (const side of ["North", "South"]) {
                    const name = "set" + side + "Valve";
                    if (!path.includes(n[name].ref) && !path.includes(n[name + "NoHighlight"].ref))
                        continue;
                    const turns = memory.flow[side];
                    step.text = ["Set the " + side.toLowerCase() + " valve to " + turns + "."];
                    if (path.includes(n[name].ref)) {
                        for (const text of [String(turns), turns + " (current)"])
                            rules.push({ groupId: 187, childId: 3, text, number: false });
                    }
                }
                break;
            case "sinsofthefather.DoorPuzzleStep":
                if (widget(43581472)) {
                    const cells = (0, PuzzleGrids_1.tombButtons)(widget);
                    if (cells)
                        for (const child of cells)
                            highlights.push({ kind: "step", id: 43581472, child });
                    else
                        step.text = [...step.text, "Unable to calculate an answer for this puzzle. Good luck!"];
                }
                break;
            case "lunardiplomacy.MemoryChallenge":
                step.linePoints = (0, PuzzleGrids_1.cloudTrail)(bits, memory, snapshot.localPlayer);
                break;
            case "akingdomdivided.StonePuzzleStep":
                if (path.includes(n.checkPanel.ref))
                    step.text = [...step.text, "Enter code: " + [..."ROSE"].map(letter => memory.stones[letter]).join("")];
                break;
            case "lunardiplomacy.BringLunarItems":
                if (memory.lunarItems)
                    step.requirements = memory.lunarItems;
                break;
            case "templeoftheeye.RuneEnergyStep": {
                const state = memory.energy;
                const energy = state && graph.nodes[state.order[state.position]];
                if (energy) {
                    step.alternateObjectIDs = [energy.id];
                    step.definedPoint = { ref: graph.nodes.length };
                    overrides.set(step.definedPoint.ref, { worldPoint: energy.wp });
                }
                break;
            }
            case "scrambled.EggSolver$EggPieceStep": {
                const root = widget(60424192)?.bounds, pieces = widget(60424199);
                const piece = (pieces?.dynamicChildren ?? pieces?.children ?? []).find((w) => w?.modelId === n.modelID);
                step.widgetsToHighlight = [];
                if (!root || !piece?.bounds || snapshot.config?.showWidgetHints === false)
                    break;
                overlays.push({ kind: "rect", ...piece.bounds });
                if (!Number.isInteger(piece.rotationY))
                    break;
                if (piece.rotationY === 0) {
                    const x = root.x + n.positionX, y = root.y + n.positionY;
                    overlays.push({ kind: "text", text: "move here", x, y }, { kind: "rect", x, y, width: 50, height: 50 });
                }
                else {
                    overlays.push({ kind: "text", text: "click to rotate " + Math.floor((2048 - piece.rotationY) / 256) + " times",
                        x: piece.bounds.x, y: piece.bounds.y });
                }
                break;
            }
            case "ghostsahoy.DyeShipSteps": {
                const i = [n.dyeTop, n.dyeBottom, n.dyeSkull].findIndex(r => r.ref === path[path.length - 1]);
                const colour = memory.flag?.goal[flagParts[i]];
                if (!colour)
                    break;
                const ref = graph.nodes.length;
                overrides.set(ref, { ...graph.nodes[n.modelShip.ref], id: dyes[colour], name: colour[0].toUpperCase() + colour.slice(1) + " dye" });
                step.requirements = [{ ref }, n.modelShip];
                step.text = ["Dye the " + flagParts[i] + (i === 2 ? " on" : " of") + " the model ship's flag " + colour + ". If you already have, inspect the ship."];
                choices.push(["Top half", "Bottom half", "Skull emblem"][i]);
                break;
            }
            case "troubledtortugans.RepairTown":
                if (memory.repairNeeds)
                    [n.seaShells, n.tortuganScutes, n.jatobaLogs].forEach((r, i) => quantity(r, memory.repairNeeds[i]));
                break;
            case "betweenarock.PuzzleStep":
            case "theslugmenace.PuzzleStep": {
                // Both puzzles isolate one piece, orient it, then slide it into place.
                // Torn paper targets the first piece. Schematics use fixed positions.
                if (!snapshot.varps)
                    break;
                const paper = !!n.FLIP_BUTTON;
                const group = (paper ? 462 : 114) << 16;
                const varp = (id) => snapshot.varps[id] ?? 0;
                const pieces = n.pieces.map((entries) => Object.fromEntries(entries));
                const moves = pieces.map((part, i) => {
                    const id = 876 + i * 4;
                    const w = paper ? undefined : widget((113 << 16) | part[n.PIECE_ID]);
                    if (!paper && (!w || ![w.animationId, w.originalX, w.originalY].every(Number.isInteger)))
                        return;
                    const target = paper ? undefined : Object.fromEntries(n.solvedPieces[i]);
                    if (paper && varp(id + 2) !== 1)
                        return n.FLIP_BUTTON;
                    if (paper ? varp(id + 3) !== 1 : w.animationId !== target[n.ROTATE])
                        return n.ROTATE_BUTTON;
                    const x = paper ? varp(id) - varp(876) : w.originalX - target[n.HORIZONTAL];
                    const y = paper ? varp(id + 1) - varp(877) : w.originalY - target[n.VERTICAL];
                    const tolerance = paper ? 2 : 4;
                    return x < -tolerance ? n.RIGHT_BUTTON : x > tolerance ? n.LEFT_BUTTON :
                        y > tolerance ? n.UP_BUTTON : y < -tolerance ? n.DOWN_BUTTON : 0;
                });
                if (moves.includes(undefined))
                    break;
                const current = moves[0] ? 0 : moves[1] ? 1 : 2;
                const changes = pieces.filter((part, i) => (paper ? bits[i] : varp(part[n.SELECTED])) !== Number(i === current));
                for (const part of changes)
                    highlights.push({ kind: "step", id: group | part[n.SELECT_BUTTON], ...(paper ? { child: 3 } : {}) });
                if (!changes.length && moves[current])
                    mark(group | moves[current]);
                break;
            }
            case "elementalworkshopii.ConnectPipes":
                if (snapshot.config?.showWidgetHints === false)
                    break;
                for (const [a, b] of [[17170474, 17170469], [17170473, 17170472], [17170470, 17170471]]) {
                    const from = widget(a)?.bounds, to = widget(b)?.bounds;
                    if (!from || !to)
                        continue;
                    mark(a);
                    mark(b);
                    overlays.push({ kind: "line", x: from.x + from.width / 2, y: from.y + from.height / 2,
                        x2: to.x + to.width / 2, y2: to.y + to.height / 2 });
                }
                break;
            case "demonslayer.IncantationStep":
            case "shadowofthestorm.IncantationStep": {
                if (new Set(bits).size !== 5)
                    break;
                const delrith = !!n.incantationStep;
                const words = delrith ? Object.fromEntries(n.words) : ["Caldar", "Nahudu", "Agrith-Naar", "Camerinthum", "Tarren"];
                const order = (n.reverse ? bits.reverse() : bits).map(i => words[i]);
                if (!order.every(word => typeof word === "string"))
                    break;
                step.text = [step.text[0], "Say the following in order: " + order.join(", ")];
                if (!delrith)
                    step.text.push("If the highlight feels wrong, click the demonic sigil again.");
                const state = memory.incantation;
                if (!state)
                    break;
                if (widget((217 << 16) | 6)?.text === "Now what was that incantation again?")
                    state.next = 0;
                const menu = widget((219 << 16) | 1);
                const active = (menu?.dynamicChildren ?? menu?.children)?.[2]?.text === words[1];
                if (active && (!state.open || request.events?.some((e) => e.type === "widgetLoaded" && e.groupId === 219))) {
                    state.current = order[state.next++];
                }
                state.open = active;
                if (active && state.current)
                    choices.push(state.current);
                break;
            }
            case "watchtower.SkavidChoice": {
                const question = widget((231 << 16) | 6)?.text;
                const answer = new Map([["Bidith ig...", "Cur."], ["Ar cur...", "Gor."], ["Gor nod...", "Tanath."], ["Cur tanath...", "Bidith."]]).get(question);
                if (answer)
                    memory.skavid = answer;
                if (memory.skavid)
                    choices.push(memory.skavid);
                break;
            }
            case "beneathcursedsands.TombRiddle": {
                const urn = [n.placeNorthernUrn, n.placeCentreNorthUrn, n.placeCentreSouthUrn, n.placeSouthernUrn]
                    .findIndex(r => r.ref === path[path.length - 1]);
                if (urn >= 0)
                    step.requirements = [new Map(n.emblems).get(memory.urns[urn])];
                break;
            }
            case "secretsofthenorth.ArrowChestPuzzleStep": {
                const state = snapshot.varcInts?.[1120], value = snapshot.varcInts?.[1119];
                const { expectedValues, expectedButtonToPress } = memory.arrows ?? n;
                if (Number.isInteger(state) && Number.isInteger(value) && expectedValues?.length && expectedButtonToPress?.length) {
                    const button = expectedValues[state] === value ? expectedButtonToPress[state] : n.RESET_BUTTON_ID;
                    if (Number.isInteger(button))
                        mark((n.GROUP_ID << 16) | button);
                }
                break;
            }
            case "secretsofthenorth.TellAboutMurder":
            case "secretsofthenorth.AskAboutRitual": {
                const questions = bits.length === 2
                    ? ["Why would the killer come here?", "What is this ritual you keep talking about?"]
                    : ["The window was broken from the outside.", "Ceril was stabbed from behind.", "A hidden room above us was broken into."];
                choices.push(...questions.filter((_, i) => bits[i] !== 1));
                break;
            }
            case "coldwar.PenguinEmote":
                if (bits[0] >= 0 && bits[0] < 3)
                    mark((223 << 16) | (8 + bits[bits[0] + 1]));
                break;
            case "olafsquest.PaintingWall": {
                const [right, bottom, left, top] = bits;
                const id = right !== 4 ? 14 : bottom === 3 && left === 2 && top === 3 ? 13
                    : bottom === 3 && left === 3 && top === 4 ? 16 : bottom !== 4 ? 15 : top !== 4 ? 13 : left !== 4 ? 16 : 17;
                mark((253 << 16) | id);
                break;
            }
            case "kingsransom.LockpickPuzzle": {
                const answer = bits.slice(0, 4);
                step.text = [n.text[0], ...answer.map((value, i) => "Tumbler " + (i + 1) + ": " + value + ".")];
                const i = answer.findIndex((value, i) => value !== bits[4 + i]);
                const child = i < 0 ? n.TRY_LOCK : bits[8] !== i + 1 ? n.TUMBLER_WIDGETS[i]
                    : bits[4 + i] > answer[i] ? n.DOWN_WIDGET : n.UP_WIDGET;
                mark((588 << 16) | child);
                break;
            }
            case "tribaltotem.PuzzleStep":
            case "thefremenniktrials.CombinationPuzzle": {
                const tribal = bits.length > 0;
                const group = tribal ? 0 : 298 << 16;
                const arrows = [];
                for (const name of ["ONE", "TWO", "THREE", "FOUR"]) {
                    const current = tribal ? bits[arrows.length] : widget(group | n["SLOT_" + name])?.text?.charCodeAt(0);
                    if (!Number.isInteger(current))
                        break;
                    const target = n["ENTRY_" + name];
                    const delta = (current - (tribal ? target : target.charCodeAt(0)) + 26) % 26;
                    arrows.push(delta === 0 ? 0 : n["ARROW_" + name + ((delta < 13) === tribal ? "_LEFT" : "_RIGHT")]);
                }
                if (arrows.length !== 4)
                    break;
                if (!arrows.some(Boolean))
                    arrows.push(n.COMPLETE);
                for (const child of arrows)
                    if (child)
                        mark(group | child);
                break;
            }
            case "secretsofthenorth.SolveChestCode":
            case "secretsofthenorth.SolveDoorCode":
            case "deserttreasureii.ChestCodeStep":
            case "theheartofdarkness.ChestCodeStep": {
                const goal = key(n) === "theheartofdarkness.ChestCodeStep" ? memory.heartCode?.goalValues ?? n.goalValues
                    : n.goalValues ?? (n.type.endsWith("SolveChestCode") ? [7, 4, 0, 2] : [3, 5, 9, 4, 7]);
                if (!goal?.length)
                    break;
                const size = n.SIZE_OF_LOOP ?? 10;
                const current = goal.map((_, i) => snapshot.varcInts?.[1113 + i]);
                if (!current.every(Number.isInteger))
                    break;
                if (current.every((value, i) => value === goal[i]))
                    mark((809 << 16) | 5);
                goal.forEach((value, i) => {
                    const delta = (current[i] - value + size) % size;
                    if (delta)
                        mark((809 << 16) | (7 * i + (delta < size / 2 ? 3 : 4)));
                });
                break;
            }
            case "thefremennikisles.KillTrolls":
                step.text = ["Kill " + bits[0] + " trolls to continue."];
                break;
            case "priestinperil.BringDrezelPureEssenceStep": {
                const left = 60 - snapshot.varps?.[302];
                if (!Number.isFinite(left))
                    break;
                step.text = ["Bring Drezel " + left + " UNNOTED rune/pure essence in the underground of the Salve Temple."];
                step.requirements = [n.essence];
                quantity(n.essence, left);
                break;
            }
            case "myarmsbigadventure.AddDung":
            case "myarmsbigadventure.AddCompost": {
                const left = (n.dung ? 3 : 7) - bits[0];
                step.text = ["Add " + left + (n.dung ? " ugthanki dung" : " supercompost") + " on My Arm's soil patch."];
                step.requirements = [n.dung ?? n.compost, n.spade];
                quantity(step.requirements[0], left);
                break;
            }
            case "insearchofknowledge.FeedingAimeri":
                quantity(n.requirements[0], 5 - bits[0]);
                break;
            case "swansong.FishMonkfish":
                quantity(n.cookedMonkfish, 6 - bits[0]);
                quantity(n.rawMonkfish, 6 - bits[0] - amount(graph, n.cookedMonkfish, snapshot));
                break;
            case "swansong.FixWall":
                quantity(n.ironSheets, bits.filter(x => !x).length);
                quantity(n.ironBars, bits.filter(x => !x).length);
                break;
            case "rumdeal.SlugSteps":
                quantity(n.sluglings, 5 - bits[0]);
                break;
            case "enlightenedjourney.GiveAugusteItems": {
                const given = [n.givenSandbags, n.givenSilk, n.givenRedDye, n.givenYellowDye, n.givenBowl];
                step.requirements = n.requirements?.filter((_, i) => v[graph.nodes[given[i].ref].varbitID] !== 1);
                break;
            }
            case "deserttreasure.GiveItems": {
                const refs = [n.bones, n.bloodRune, n.ashes, n.charcoal, n.magicLogs, n.steelBars, n.moltenGlass];
                step.requirements = refs.filter((ref, i) => {
                    const remaining = [1, 1, 1, 1, 12, 6, 6][i] - bits[i];
                    quantity(ref, remaining);
                    return remaining > 0;
                });
                if (!step.requirements.length)
                    step.text = ["Talk to Eblis in the east of the Bandit Camp."];
                break;
            }
            case "inaidofthemyreque.FillBurghCrate":
                quantity(n.requirements[0], 3 - bits[3]);
                quantity(n.requirements[1], 10 - bits[1]);
                quantity(n.requirements[2], 10 - bits[2]);
                if (v[1990] >= 165)
                    step.text = ["Fill the crate with 3 tinderboxes, 10 bronze axes, and 10 raw " +
                            (bits[0] === 1 ? "mackerel." : "snails (can be lean, thin or fat).")];
                break;
        }
    }
    const route = {};
    const tile = ([x, y, plane]) => ({ x, y, plane });
    if (step.linePoints?.length) {
        route.linePoints = step.linePoints.map(tile);
        if (step.worldLinePoints?.length > 1)
            route.worldLinePoints = step.worldLinePoints.map(tile);
        if (step.hideMinimapLines)
            route.hideMinimapLines = true;
    }
    if (step.searchArea)
        route.highlightZones = [step.searchArea];
    else if (step.highlightZones?.length)
        route.highlightZones = step.highlightZones.map((r) => {
            const { minX, maxX, minY, maxY, minPlane, maxPlane } = graph.nodes[r.ref];
            return { minX, maxX, minY, maxY, minPlane, maxPlane };
        });
    return { step, overrides, choices, highlights, overlays, rules, route };
}
