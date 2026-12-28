import assert from "node:assert/strict";
import { crc32 } from "node:zlib";
import { createMinimapGeometry, minimapHeadingAt, minimapRotation, minimapRotation14, minimapTileAt } from "../game/scene/minimapProjection";
import { MinimapRenderer } from "../widgets/gl/MinimapRenderer";
import { MinimapRaster } from "../widgets/gl/minimapRaster";

const minimap = createMinimapGeometry({
    plane: 0, scale: 1, zoom: 2,
    worldX: 3200, worldY: 3200, centerX: 100, centerY: 100,
    project: (x, y) => ({ x: 100 + x / 2, y: 100 + y / 2 }),
    contains: (x, y) => Math.hypot(x - 100, y - 100) < 70,
});
assert.deepEqual(minimap.worldToMinimap(3219, 3200), [138, 100]);
assert.deepEqual(minimap.worldToMinimap(3239, 3200), [178, 100], "zoomed out, the reach is still 80 minimap pixels");
assert.equal(minimap.worldToMinimap(3240, 3200), undefined);
assert.equal(minimap.worldToMinimap(3232, 3224), undefined, "the cutoff is radial");
assert.deepEqual(minimap.projectMarker?.(3221, 3200), { x: 142, y: 100, edge: false, angle: 0 });
const edge = minimap.projectMarker?.(3300, 3200);
assert.ok(edge?.edge && edge.x > 163 && edge.x < 164);
assert.equal(edge.y, 100);

const zoomedIn = createMinimapGeometry({
    plane: 0, scale: 1, zoom: 8,
    worldX: 3200, worldY: 3200, centerX: 100, centerY: 100,
    project: (x, y) => ({ x: 100 + x * 2, y: 100 + y * 2 }),
    contains: (x, y) => Math.hypot(x - 100, y - 100) < 70,
});
assert.deepEqual(zoomedIn.worldToMinimap(3209, 3200), [172, 100], "RuneLite does not clip against the mask");
assert.equal(zoomedIn.worldToMinimap(3210, 3200), undefined, "zoomed in, ten tiles are 80 minimap pixels");
assert.equal(zoomedIn.projectMarker?.(3210, 3200)?.edge, true);

/** The geometry the client makes: positions go through the renderer that turns the ground. */
function geometryAt(zoom: number, scale: number, cameraYaw: number, worldX: number, worldY: number) {
    const renderer: MinimapRenderer = Object.assign(Object.create(MinimapRenderer.prototype), { preparedPrograms: new Set() });
    renderer.begin(76 * scale, 76 * scale, 76 * scale, cameraYaw, (zoom / 4) * scale);
    return createMinimapGeometry({ plane: 0, scale, zoom, worldX, worldY, centerX: 76 * scale, centerY: 76 * scale,
        project: (x, y) => renderer.relativeToScreen(x, y), contains: () => true });
}
const YAWS = [0, 100, 160, 256, 420, 512, 777, 1024, 1300, 1900];

// A marked tile sits on the tile the minimap draws, at any zoom, camera angle and interface scale.
for (const zoom of [2, 2.75, 4, 8]) for (const [x, y] of [[32.5, 32.5], [32.3, 31.8]]) {
    const terrain = new Uint32Array(64 * 64 * 2);
    terrain[(34 * 64 + 35) * 2] = 0xff;
    const raster = new MinimapRaster();
    const fineX = Math.floor(x * 128), fineY = Math.floor(y * 128);
    raster.update([{ baseX: 0, baseY: 0, size: 64, terrain, walls: new Uint8Array(), sprites: new Int16Array() }],
        undefined, { fineX, fineY, zoom, maskWidth: 152, maskHeight: 152 });
    const middle = raster.side >> 1;
    for (const yaw of YAWS) {
        // The ground's shader: each minimap pixel looks up the one picture pixel it turns to.
        const { cos16, sin16 } = minimapRotation(yaw);
        let sumX = 0, sumY = 0, count = 0;
        for (let py = 0; py < 152; py++) for (let px = 0; px < 152; px++) {
            const dx = px - 76, dy = py - 76;
            const column = ((dx * cos16 + dy * sin16) >> 16) + middle, row = ((dy * cos16 - dx * sin16) >> 16) + middle;
            if (raster.pixels[row * raster.side + column] !== 0xff0000ff) continue;
            sumX += px + 0.5; sumY += py + 0.5; count++;
        }
        assert.ok(count > 0, `zoom ${zoom} yaw ${yaw}: the tile is drawn`);
        for (const scale of [1, 1.5, 2]) {
            const [markX, markY] = geometryAt(zoom, scale, yaw, fineX / 128, fineY / 128).worldToMinimap(35.5, 34.5)!;
            const off = Math.hypot(markX / scale - sumX / count, markY / scale - sumY / count);
            assert.ok(off <= 2.5, `zoom ${zoom} yaw ${yaw} scale ${scale} at ${x},${y}: ${off} from the drawn tile`);
        }
    }
}

// Quest Helper points its arrow along two points two tiles apart, so they must not be rounded.
for (const zoom of [2, 4, 8]) for (const yaw of YAWS) {
    const geometry = geometryAt(zoom, 1, yaw, 3200.5, 3200.5);
    const direction = (reach: number) => {
        const [x0, y0] = geometry.worldToMinimap(3200.5, 3200.5)!;
        const [x1, y1] = geometry.worldToMinimap(3200.5 + reach * 0.94, 3200.5 + reach * 0.34)!;
        return Math.atan2(y1 - y0, x1 - x0);
    };
    assert.ok(Math.abs(Math.sin(direction(2) - direction(9))) < 1e-6, `zoom ${zoom} yaw ${yaw}: the same direction near and far`);
}

// Clicks: Python_RS's checksum of the client's own Java sums, tile x, tile y and helm heading.
{
    const values: number[] = [];
    for (let quarter = 8; quarter <= 32; quarter++) for (let percent = 100; percent <= 400; percent++) for (let density = 1; density <= 3; density++) {
        const rotation = minimapRotation14((quarter * 503 + percent * 137 + density * 601) & 16383);
        const fineX = 3200 * 128 + ((percent * 23 + density) & 127), fineY = 3200 * 128 + ((quarter * 13 + percent * 19) & 127);
        const dx = ((percent * 7 + density * 17) % 99) - 49, dy = ((quarter * 5 + percent * 3 + density * 7) % 99) - 49;
        const tile = minimapTileAt(rotation, quarter / 4, fineX, fineY, dx, dy);
        values.push(tile.x, tile.y, minimapHeadingAt(rotation, dx, dy));
    }
    assert.equal(crc32(Buffer.from(Int32Array.from(values).buffer)), 415824452);
}
