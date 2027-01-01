// Generated from the Quest Helper Hub plugin by server/scripts/sync-quest-helper.cjs.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.arravDoor = arravDoor;
exports.arravPath = arravPath;
const strips = ["7964", "5310", "2863", "0647", "4364", "2219", "2326", "4381", "9309"];
const models = [50567, 50542, 50540, 50557, 50562, 50555, 50568, 50566, 50575, 50553];
const group = 903 << 16;
function arravDoor(node, memory, widget) {
    const code = widget(15007747)?.text?.match(/It reads ([A-I]{4})[.]/)?.[1];
    if (code)
        memory.doorPassword = [2, 1, 3, 0].map((column, i) => Number(strips[code.charCodeAt(i) - 65][column]));
    const password = memory.doorPassword;
    if (!password)
        return node.readCode.ref;
    const passed = memory.passed ?? (memory.passed = {});
    const current = models.indexOf(widget(group | 25)?.modelId);
    let target = -1;
    for (const [i, name] of ["First", "Second", "Third", "Fourth"].entries()) {
        const correct = widget(group | (26 + i))?.text === String(password[i]);
        passed[node[name.toLowerCase() + "NumberCorrect"].ref] = correct;
        passed[node["input" + name + "Correct"].ref] = current === password[i];
        if (!correct && target < 0)
            target = password[i];
    }
    const up = (target - current + 10) % 10;
    const down = (current - target + 10) % 10;
    passed[node.shouldClickDownInteadOfUp.ref] = down < up;
    memory.doorClicks = target >= 0 && current >= 0 ? Math.min(up, down) : 0;
    return node.solvePuzzle.ref;
}
// One breadth-first traversal from the east edge. A tile belongs to exactly one of the
// two compatible colour pairs, so paths from different entry points can share visits.
function arravPath(snapshot) {
    const tiles = snapshot.objects?.filter((o) => o.plane === snapshot.localPlayer?.plane
        && o.id >= 50294 && o.id <= 50297);
    if (!tiles || tiles.length < 144)
        return;
    const x0 = Math.min(...tiles.map(t => t.x)), y0 = Math.min(...tiles.map(t => t.y));
    const colors = new Map();
    for (const o of tiles) {
        const x = o.x - x0, y = o.y - y0;
        if (x < 12 && y < 12)
            colors.set(x * 12 + y, o.id % 2);
    }
    if (colors.size !== 144)
        return;
    const queue = Array.from({ length: 12 }, (_, y) => 132 + y);
    const parent = new Map(queue.map(id => [id, -1]));
    for (const id of queue) {
        const x = Math.floor(id / 12), y = id % 12;
        if (x === 0) {
            const path = [];
            for (let i = id; i >= 0; i = parent.get(i))
                path.push([x0 + Math.floor(i / 12), y0 + i % 12, snapshot.localPlayer.plane]);
            return path.reverse();
        }
        for (const next of [id - 12, y > 0 ? id - 1 : -1, id + 12, y < 11 ? id + 1 : -1]) {
            if (parent.has(next) || colors.get(next) !== colors.get(id))
                continue;
            parent.set(next, id);
            queue.push(next);
        }
    }
}
