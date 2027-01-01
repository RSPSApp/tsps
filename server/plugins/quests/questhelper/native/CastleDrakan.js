// Generated from the Quest Helper Hub plugin by server/scripts/sync-quest-helper.cjs.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.castleDoor = castleDoor;
exports.clockStep = clockStep;
exports.bookSwap = bookSwap;
// Prefer fewer doors, then a shorter walk across rooms. Visiting an edge
// (not just a room) matters when two doors land on opposite sides of a room.
function castleDoor(nodes, step, check) {
    const network = nodes[step.network.ref];
    const rooms = new Map(network.rooms);
    const start = [...rooms.values()].find(room => check(nodes[room.ref].location.ref));
    if (!start)
        return step.unknownRoomStep.ref;
    const destination = rooms.get(step.destination)?.ref;
    if (start.ref === destination)
        return step.arrivedStep.ref;
    const edges = new Map(network.edges.map(([from, list]) => [from.ref, list]));
    function search(locked) {
        const queue = [];
        const visited = new Set();
        function leave(room, route) {
            for (const { ref } of edges.get(room) ?? []) {
                const edge = nodes[ref];
                if (visited.has(ref) || (!locked && edge.available && !check(edge.available.ref)))
                    continue;
                const from = route && nodes[route.edge].landsAt;
                const to = edge.location;
                const distance = from && to ? Math.max(Math.abs(from[0] - to[0]), Math.abs(from[1] - to[1])) : 0;
                queue.push({ first: route?.first ?? ref, edge: ref, crossings: (route?.crossings ?? 0) + 1, walked: (route?.walked ?? 0) + distance });
            }
        }
        leave(start.ref);
        while (queue.length) {
            queue.sort((a, b) => a.crossings - b.crossings || a.walked - b.walked);
            const route = queue.shift();
            if (visited.has(route.edge))
                continue;
            visited.add(route.edge);
            const room = nodes[route.edge].to.ref;
            if (room === destination)
                return nodes[route.first].step.ref;
            leave(room, route);
        }
    }
    return search(false) ?? search(true) ?? step.noRouteStep.ref;
}
function clockStep(n, v, memory) {
    for (const hand of ["big", "small"]) {
        const current = v[n[hand + "HandVarbit"]];
        if (!Number.isInteger(current))
            return;
        const clockwise = (n[hand + "HandTarget"] - current + 12) % 12;
        if (!clockwise)
            continue;
        memory.turns = Math.min(clockwise, 12 - clockwise);
        const prefix = hand === "big" ? "rotateBigHand" : "rotateSmallHand";
        return n[prefix + (clockwise < 6 ? "Clockwise" : "AntiClockwise")].ref;
    }
    memory.turns = 0;
    return n.rotateBigHandClockwise.ref;
}
function bookSwap(step, slots, shelf, highlights, overlays) {
    const to = slots.findIndex((value, i) => value !== i + 1);
    if (to === -1) {
        step.text = ["Close the widget"];
        return;
    }
    const from = slots.indexOf(to + 1);
    if (from < 0 || !shelf)
        return;
    const children = shelf.dynamicChildren ?? shelf.children ?? [];
    const a = children[from]?.bounds, b = children[to]?.bounds;
    if (!a || !b)
        return;
    for (const child of [from, to])
        highlights.push({ kind: "step", id: 63045637, child });
    const x = a.x + a.width / 2, y = a.y + a.height / 2, x2 = b.x + b.width / 2, y2 = b.y + b.height / 2;
    overlays.push({ kind: "line", x, y, x2, y2 });
    const angle = Math.atan2(y2 - y, x2 - x);
    for (const delta of [-0.5, 0.5])
        overlays.push({ kind: "line", x: x2 - 10 * Math.cos(angle + delta), y: y2 - 10 * Math.sin(angle + delta), x2, y2 });
}
