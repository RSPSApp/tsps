// Generated from the Quest Helper Hub plugin by server/scripts/sync-quest-helper.cjs.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.locateKey = locateKey;
exports.locateBoss = locateBoss;
function distance(p, x, y) {
    return Math.max(Math.abs(p.x - x), Math.abs(p.y - y));
}
function observe(search, player, temperatures, event, radius) {
    const message = event.message;
    if (!player || event.type !== "chatMessage" || ![0, "GAMEMESSAGE"].includes(event.typeId ?? event.chatType)
        || typeof message !== "string")
        return;
    const temperature = temperatures.find(([text]) => message.includes(text));
    if (!temperature)
        return;
    const [, min, max] = temperature;
    const previous = search.previous;
    search.candidates = search.candidates.filter(([, [x, y]]) => {
        const range = distance(player, x, y);
        if (range + radius <= min || range - radius > max)
            return false;
        if (!previous || !/ last time\.?$/.test(message))
            return true;
        // Rectangle's far corner is origin + width, one beyond the last included tile.
        const corners = [-radius, radius + 1];
        const closer = (a, b) => corners.every(dx => corners.every(dy => distance(a, x + dx, y + dy) < distance(b, x + dx, y + dy)));
        if (message.includes("and warmer"))
            return !closer(previous, player);
        if (message.includes("but colder"))
            return !closer(player, previous);
        if (message.includes("and the same temperature as"))
            return !closer(previous, player) && !closer(player, previous);
        return true;
    });
    search.previous = { x: player.x, y: player.y };
}
function locateKey(node, snapshot, events, memory) {
    const mask = snapshot.varbits?.[1391];
    if (!Number.isInteger(mask))
        return;
    if (memory.keySearch?.mask !== mask) {
        memory.keySearch = { mask, candidates: node.locations.filter(([bit]) => !(mask & (1 << bit))) };
    }
    for (const event of events)
        observe(memory.keySearch, snapshot.localPlayer, node.temperatures, event, 6);
}
function locateBoss(node, snapshot, events, memory, check) {
    var _a, _b;
    const timer = snapshot.varbits?.[6062];
    if (!Number.isInteger(timer))
        return;
    if (!memory.arena || timer > memory.arena.timer)
        memory.arena = { timer, searches: {} };
    const arena = memory.arena;
    arena.timer = timer;
    const gods = ["Saradomin", "Guthix", "Zamorak"];
    const remaining = gods.filter(god => check(node["finished" + god].ref) !== true);
    if (remaining.length === 1)
        arena.choice = remaining[0].toUpperCase();
    const search = (_a = arena.searches)[_b = node.godToFind] ?? (_a[_b] = { candidates: node.locations });
    for (const event of events) {
        if (event.type === "dialogueChoice" && gods.includes(event.text))
            arena.choice = event.text.toUpperCase();
        if (arena.choice === node.godToFind)
            observe(search, snapshot.localPlayer, node.temperatures, event, 1);
    }
}
