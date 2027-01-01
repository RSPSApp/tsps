// Generated from the Quest Helper Hub plugin by server/scripts/sync-quest-helper.cjs.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.tombButtons = tombButtons;
exports.cloudTrail = cloudTrail;
// A Kakurasu cell contributes its one-based position to each axis.
// At most three of the 32 possible row masks have any one sum.
function tombButtons(widget) {
    const sums = (offset) => Array.from({ length: 5 }, (_, i) => {
        const text = widget((665 << 16) | (offset + i))?.text;
        return /^\d+$/.test(text) ? Number(text) : NaN;
    });
    const rows = sums(26), columns = sums(19);
    if (![...rows, ...columns].every(Number.isInteger))
        return;
    const masks = Array.from({ length: 32 }, (_, i) => 31 - i);
    const options = rows.map(sum => masks.filter(mask => columns.reduce((total, _, i) => total + ((mask & (1 << i)) ? i + 1 : 0), 0) === sum));
    const answer = [];
    function solve(row, left) {
        if (row === 5)
            return left.every(total => total === 0);
        for (const mask of options[row]) {
            const next = left.map((total, i) => total - ((mask & (1 << i)) ? row + 1 : 0));
            if (next.some(total => total < 0) || !solve(row + 1, next))
                continue;
            for (let i = 0; i < 5; i++)
                if (mask & (1 << i))
                    answer.push(row * 5 + i);
            return true;
        }
        return false;
    }
    return solve(0, columns) ? answer.sort((a, b) => a - b) : undefined;
}
// Visit south, east, west in upstream order. Only reveal tiles already walked.
function cloudTrail(columns, memory, player) {
    const key = columns.join(",");
    if (memory.cloud?.key !== key) {
        const start = columns.findIndex(mask => mask & 128);
        const route = [];
        const visit = (x, y) => {
            const bit = 1 << y;
            if (!(columns[x] & bit))
                return false;
            columns[x] &= ~bit;
            route.push([1731 + 3 * x, 5085 + 3 * y, 2]);
            if (!y || visit(x, y - 1) || visit(x + 1, y) || visit(x - 1, y))
                return true;
            route.pop();
            columns[x] |= bit;
            return false;
        };
        if (start >= 0 && visit(start, 7)) {
            route.unshift([1731 + 3 * start, 5108, 2]);
            route.push([route[route.length - 1][0], 5083, 2]);
        }
        memory.cloud = { key, route, count: 0 };
    }
    const trail = memory.cloud;
    const tile = trail.route[trail.count];
    if (tile && tile[0] === player?.x && tile[1] === player?.y && tile[2] === player?.plane)
        trail.count++;
    return trail.route.slice(0, trail.count);
}
