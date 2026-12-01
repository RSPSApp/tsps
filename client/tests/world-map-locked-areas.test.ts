import assert from "node:assert/strict";
import { test } from "node:test";
import { clearWorldOverlays, getLeagueLockedAreas, loadFromPayload } from "../common/gamemode/GamemodeContentStore";
import { LOCKED_SHADE, drawLockedAreas } from "../game/worldMap/WorldMapLockedAreas";

test("the locked ground is shaded where it shows, cut to the map's window, with north at the top", () => {
    const drawn: number[][] = [];
    // Two pixels a tile; screen y grows southwards.
    drawLockedAreas({
        renderer: { drawRect: (x, y, w, h, color) => { assert.equal(color, LOCKED_SHADE); drawn.push([x, y, w, h].map(Math.round)); } },
        bounds: { x: 0, y: 0, w: 100, h: 100 },
        worldToScreen: (x, y) => (x > 1000 || y > 60 ? undefined : { x: x * 2, y: 100 - y * 2 }),
    }, [[0, 0, 9, 9], [40, 40, 59, 59], [200, 0, 209, 9], [2000, 0, 2009, 9], [0, 30, 9, 200]]);
    // The last rect starts on the map but runs past its edge (y 60): it is drawn up to the edge (and the window), not skipped.
    assert.deepEqual(drawn, [[0, 80, 20, 20], [80, 0, 20, 20], [0, 0, 20, 40]]);
});

test("the server's list replaces the last one, and a new world clears it", () => {
    const send = (rows: unknown[]) => loadFromPayload({ gamemodeId: "server", datasets: [{ key: "leagueLockedAreas", rows }] });
    send([[3200, 3200, 3263, 3263]]);
    assert.deepEqual(getLeagueLockedAreas(), [[3200, 3200, 3263, 3263]]);
    send([]);
    assert.deepEqual(getLeagueLockedAreas(), []);
    send([[1, 2, 3, 4], "junk", [1, 2]]);
    assert.deepEqual(getLeagueLockedAreas(), [[1, 2, 3, 4]]);
    clearWorldOverlays();
    assert.deepEqual(getLeagueLockedAreas(), []);
});
