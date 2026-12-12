import { strict as assert } from "node:assert";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { layoutWorldMapPoint } from "@runelite/client/ui/overlay/worldmap/worldMapLayout";
import { ARROW_ROTATIONS, QuestHelperWorldMapPoint, trimToSubImage, worldMapArrowRotation } from "../game/plugins/questhelper/QuestHelperWorldMapPoint";
import { IndexedSprite } from "../rs/sprite/IndexedSprite";
import { parseHelperResponse } from "../game/plugins/questhelper/QuestHelperProtocol";

// DirectionArrow.renderWorldMapArrow, for a 100x100 view at 10,10 (java.awt.Rectangle: right and bottom edges outside).
const view = { x: 10, y: 10, w: 100, h: 100 };
const cases: [number, number, number | null][] = [
    [50, 50, null], [10, 10, null], [109, 109, null],
    [5, 5, 225], [5, 200, 135], [5, 50, 180],
    [200, 5, 315], [200, 200, 45], [200, 50, 0],
    [50, 5, 270], [50, 200, 90],
    // On the right or bottom edge: outside the rectangle, but not past getMaxX/getMaxY, so no new angle.
    [110, 50, null], [50, 110, null],
];
for (const [x, y, rotation] of cases) assert.equal(worldMapArrowRotation(view, { x, y }), rotation, `${x},${y}`);
assert.equal(worldMapArrowRotation(view, undefined), null, "no draw point: no rotation");

// QuestHelperWorldMapPoint: the clue arrow with the quest icon over it, anchored at the arrow's tip.
const canvas = (width: number, height: number, tag: string): any => ({ width, height, tag });
const arrows = new Map(ARROW_ROTATIONS.map(r => [r, canvas(49, 49, `arrow${r}`)]));
let backgroundLoaded = false;
const images: any = { iconBackground: () => (backgroundLoaded ? canvas(32, 39, "clue_arrow") : null), questImage: () => canvas(25, 25, "quest"), arrow: (r: number) => arrows.get(r as any) ?? null };
const point = new QuestHelperWorldMapPoint(new WorldPoint(3208, 3213, 0), images);
assert.equal(point.getName(), "Quest Helper");
assert.ok(point.isSnapToEdge() && point.isJumpOnClick(), "snaps to the edge and jumps on click");
assert.equal(point.getImage()?.tag, "quest", "the icon alone until the arrow has loaded");
backgroundLoaded = true;
assert.equal(point.getImage()?.width, 32, "composed again once the arrow is in (no DOM: the arrow stands in)");
assert.deepEqual(point.getImagePoint(), { x: 16, y: 39 }, "anchored at the bottom middle, the arrow's tip");

// Off the map it snaps to the edge and shows the step arrow at its angle.
const off = layoutWorldMapPoint(point, { x: -50, y: 50 }, { x: 0, y: 0, w: 100, h: 100 });
assert.ok(off?.snapped);
assert.equal(point.getImage()?.tag, "arrow0", "snapped: the quest step arrow");
assert.equal(point.getImagePoint(), null, "centred while snapped");
point.rotateArrow(180);
assert.equal(point.getImage()?.tag, "arrow180", "rotating while snapped swaps the arrow");
layoutWorldMapPoint(point, { x: 50, y: 50 }, { x: 0, y: 0, w: 100, h: 100 });
assert.equal(point.getImage()?.width, 32, "back on the map: the marker again");
point.rotateArrow(90);
assert.equal(point.getImage()?.width, 32, "rotating while on the map keeps the marker");
layoutWorldMapPoint(point, { x: 50, y: 500 }, { x: 0, y: 0, w: 100, h: 100 });
assert.equal(point.getImage()?.tag, "arrow90", "and the next snap uses the latest angle");

// The bridge's mapPoint passes the response checks; a malformed one is refused.
const response = (mapPoint: unknown) => ({ type: "result", protocol: 1, session: "s", sequence: 1, questKey: "q", sourceCommit: "c", status: "active", panels: [], diagnostics: [], sections: [],
    activeStep: { id: "a", text: [], targets: [], requirements: [], dialogueChoices: [], widgets: [], overlays: [], mapPoint } });
assert.deepEqual((parseHelperResponse(response({ x: 3210, y: 3222, plane: 1 })) as any).activeStep.mapPoint, { x: 3210, y: 3222, plane: 1 });
assert.equal(parseHelperResponse(response({ x: "3210", y: 3222, plane: 1 })), null);

// The quest icon (sprite 776 frame 0) is a 22x22 sub-image at (6,7) of a 33x36 canvas. Upstream composes
// the trimmed 22x22 image (SpritePixels.getWidth/getHeight), so the icon must not keep the canvas padding.
{
    const sprite = Object.assign(new IndexedSprite(), { width: 33, height: 36, subWidth: 22, subHeight: 22, xOffset: 6, yOffset: 7, pixels: new Uint8Array(22 * 22).fill(1) });
    trimToSubImage(sprite).normalize();
    assert.deepEqual([sprite.width, sprite.height, sprite.subWidth, sprite.subHeight, sprite.xOffset, sprite.yOffset, sprite.pixels.length, sprite.pixels.every(p => p === 1)], [22, 22, 22, 22, 0, 0, 484, true]);
}

console.log("quest helper world map point passed");
