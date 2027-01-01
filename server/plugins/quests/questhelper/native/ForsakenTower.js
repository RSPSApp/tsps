// Generated from the Quest Helper Hub plugin by server/scripts/sync-quest-helper.cjs.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.towerVariables = void 0;
exports.towerStep = towerStep;
exports.towerVariables = {
    "theforsakentower.PowerPuzzle": Array.from({ length: 36 }, (_, i) => 7811 + i),
    "theforsakentower.AltarPuzzle": [7847, 7848, 7849],
    "theforsakentower.JugPuzzle": [],
    "theforsakentower.PotionPuzzle": [],
};
// Moving four discs west to centre takes 15 moves. Picking up a disc and
// putting it down are separate steps with a different set of masks.
function pylonSteps() {
    const table = new Map();
    const masks = [15, 0, 0], visits = [0, 0, 0];
    const change = (pole, delta) => {
        table.set(masks.join(","), ["rebalance" + "WCE"[pole], visits[pole]++]);
        masks[pole] += delta;
    };
    const move = (size, from, to) => {
        if (!size)
            return;
        const spare = 3 - from - to;
        move(size - 1, from, spare);
        change(from, -(1 << (size - 1)));
        change(to, 1 << (size - 1));
        move(size - 1, spare, to);
    };
    move(4, 0, 1);
    return table;
}
const pylons = pylonSteps();
const pours = {
    "-1,-1": "syncStep", "0,0": "fill5Gallon", "5,0": "use5GallonOn8", "0,5": "fill5Gallon2",
    "5,5": "use5GallonOn82", "2,8": "empty8Gallon", "2,0": "use5GallonOn83", "0,2": "fill5Gallon3",
    "5,2": "use5GallonOn84", "0,7": "fill5Gallon4", "5,7": "use5GallonOn85",
};
function observeJugs(jugs, text) {
    const transfer = text.match(/^You add (\d) gallons? of coolant to your ([58])-gallon jug\. (?:It now contains (\d) gallons? of coolant\. )?Your ([58])-gallon jug is left (?:empty|with (\d) gallons? of coolant)/);
    const check = text.match(/^The ([58])-gallon jug (?:contains (\d) gallons? of coolant|is empty)/);
    const empty = text.match(/^You empty the ([58])-gallon jug/);
    const fill = text.match(/^You fill up your ([58])-gallon jug/);
    if (transfer) {
        jugs[transfer[2]] = Number(transfer[3] ?? transfer[1]);
        jugs[transfer[4]] = Number(transfer[5] ?? 0);
    }
    else if (check)
        jugs[check[1]] = Number(check[2] ?? 0);
    else if (empty)
        jugs[empty[1]] = 0;
    else if (fill)
        jugs[fill[1]] = Number(fill[1]);
}
function towerStep(n, index, snapshot, memory, check, widget) {
    const has = (r) => check(r.ref);
    if (n.solvedPositions)
        return index;
    if (n.rebalanceW) {
        if (has(n.inBasement))
            return n.goUpLadder.ref;
        if (has(n.inFloor1))
            return n.goUpToSecondFloor.ref;
        if (!has(n.inSecondFloor))
            return n.goUpStairs.ref;
        const masks = [7847, 7848, 7849].map(id => snapshot.varbits?.[id]);
        if (!masks.every(Number.isInteger))
            return;
        const move = pylons.get(masks.join(","));
        return move ? n[move[0]][move[1]].ref : n.restartStep.ref;
    }
    if (n.jugs) {
        const jugs = memory.jugs ?? (memory.jugs = Object.fromEntries(n.jugs));
        observeJugs(jugs, widget?.(12648450)?.text?.replaceAll("<br>", " ") ?? "");
        const small = has(n.fiveGallon), large = has(n.eightGallon);
        if (!small)
            jugs[5] = 0;
        if (!large)
            jugs[8] = 0;
        if (has(n.inBasement))
            return n.goUpToGroundFloor.ref;
        if (has(n.inFirstFloor))
            return n.goDownToGroundFloor.ref;
        if (has(n.inSecondFloor))
            return n.goDownToFirstFloor.ref;
        if (has(n.missingTinderbox))
            return n.searchCupboardTinderbox.ref;
        if (has(n.hasFilledWithFuel))
            return n.lightFurnace.ref;
        if (!small || !large)
            return n.searchCupboardJug.ref;
        if (jugs[5] === 4)
            return n.use5GallonOnFurnace.ref;
        return n[pours[jugs[5] + "," + jugs[8]] ?? "restartPuzzle"].ref;
    }
    const fluid = "Cleansing fluid";
    if (widget?.(19070985)?.text?.startsWith(fluid + " is directly left of"))
        memory.fluid = 1;
    const adjacent = widget?.(19070986)?.text?.match(/^(.*) is next to (.*)\./);
    const right = widget?.(19070987)?.text?.match(/^(.*) is directly right of (.*)\./);
    if (adjacent?.[1] === fluid)
        memory.fluid = 2;
    else if (adjacent?.[2] === fluid)
        memory.fluid = 3;
    if (right?.[1] === fluid)
        memory.fluid = 5;
    else if (right?.[2] === fluid)
        memory.fluid = 4;
    if (has(n.inBasement))
        return n.goUpLadder.ref;
    if (has(n.inSecondFloor))
        return n.goDownToFirstFloor.ref;
    if (!has(n.inFirstFloor))
        return n.goUpStairs.ref;
    if (has(n.cleanedRefinery))
        return n.activateRefinery.ref;
    if (!has(n.triedToActivate))
        return n.inspectRefinery.ref;
    if (memory.fluid)
        return (has(n.hasFluids[memory.fluid]) ? n.useFluidOnRefinery : n.getFluid).ref;
    return (has(n.oldNotes) ? n.readNote : n.searchPotionCupboard).ref;
}
