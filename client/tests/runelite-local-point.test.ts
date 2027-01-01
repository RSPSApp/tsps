import assert from "node:assert/strict";
import { Point } from "@runelite/api/Point";
import { Color } from "@runelite/awt/Color";
import { RecordingGraphics2D } from "@runelite/awt/Graphics2D";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { Perspective } from "@runelite/api/Perspective";
import { ColorUtil } from "@runelite/client/util/ColorUtil";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { ClientState } from "../game/ClientState";

Object.assign(ClientState, { baseX: 3200, baseY: 3400, plane: 1 });
// A flat projection: 10 pixels a tile from the scene's corner, and each tile up is 10 pixels up.
const heights: number[] = [];
const osrs: any = {
    sceneGeometry: {
        tileHeight: (_x: number, _y: number, plane: number) => (heights.push(plane), -plane),
        worldToScreen: (x: number, height: number, y: number) => [(x - 3200) * 10, (y - 3400) * 10 + height * 10],
    },
    minimapGeometry: { plane: 1, worldToMinimap: (x: number, y: number) => [x - 3200, y - 3400] },
};
const client = new ClientImpl(osrs);
const view = client.getTopLevelWorldView();

// --- LocalPoint ------------------------------------------------------------------------------------
const local = LocalPoint.fromWorld(client, new WorldPoint(3205, 3410, 1))!;
assert.deepEqual([local.getX(), local.getY(), local.getWorldView()], [5 * 128 + 64, 10 * 128 + 64, 0], "the tile's centre");
assert.deepEqual([local.getSceneX(), local.getSceneY()], [5, 10]);
assert.ok(LocalPoint.fromWorld(view, 3205, 3410)!.equals(local));
assert.equal(LocalPoint.fromWorld(client, new WorldPoint(3205, 3410, 0)), null, "another plane");
assert.equal(LocalPoint.fromWorld(view, 3199, 3410), null);
assert.equal(LocalPoint.fromWorld(view, 3304, 3410), null, "one tile past the scene");
assert.ok(LocalPoint.fromWorld(view, 3303, 3410));
assert.equal(local.distanceTo(local.plus(3, 4)), 5);
assert.equal(local.distanceTo(new LocalPoint(0, 0, 7)), Number.MAX_SAFE_INTEGER, "another world view");
assert.ok(view.contains(local) && view.contains(new WorldPoint(3200, 3400, 1)));
assert.ok(!view.contains(new WorldPoint(3200, 3400, 0)) && !view.contains(new LocalPoint(-1, 0)) && !view.contains(new LocalPoint(0, 0, 7)));

// --- Perspective takes it --------------------------------------------------------------------------
assert.deepEqual(Perspective.localToCanvas(client, local, 1), new Point(55, 95));
assert.deepEqual(Perspective.localToCanvas(client, local, 0, 128), new Point(55, 95), "plane 0, a tile up");
assert.deepEqual(Perspective.localToCanvas(client, new WorldPoint(3205, 3410, 1), 0), new Point(55, 95), "the WorldPoint form is unchanged");
assert.deepEqual(Perspective.getCanvasTilePoly(client, local)!.points, [[50, 90], [60, 90], [60, 100], [50, 100]]);
assert.deepEqual(Perspective.getCanvasTilePoly(client, new WorldPoint(3205, 3410, 1))!.points, [[50, 90], [60, 90], [60, 100], [50, 100]]);
assert.deepEqual(Perspective.getCanvasTileAreaPoly(client, local, 3)!.points, [[40, 80], [70, 80], [70, 110], [40, 110]], "centred on the point");
assert.deepEqual(Perspective.getCanvasTileAreaPoly(client, 3205, 3410, 1, 2)!.points, [[50, 90], [70, 90], [70, 110], [50, 110]], "from the corner tile");
assert.deepEqual(Perspective.getCanvasTileAreaPoly(client, local, 1, 1, 0, 128)!.points, [[50, 90], [60, 90], [60, 100], [50, 100]], "a tile up");
assert.equal(Perspective.getTileHeight(client, local, 2), -256);
const graphics = new RecordingGraphics2D({ stringWidth: (text) => text.length * 6, getHeight: () => 16 });
assert.deepEqual(Perspective.getCanvasTextLocation(client, graphics, local, "abcd", 0), new Point(43, 95));
assert.deepEqual(Perspective.getCanvasTextLocation(client, new WorldPoint(3205, 3410, 1), 24, 0), new Point(43, 95));
assert.deepEqual(Perspective.getCanvasImageLocation(client, local, { width: 10, height: 6 }, 0), new Point(50, 92));
assert.deepEqual(Perspective.localToMinimap(client, local), new Point(5.5, 10.5));
assert.equal(Perspective.localToCanvas(client, new LocalPoint(64, 64, 7), 1), null, "a boat's points are not on the main scene");

// --- ColorUtil -------------------------------------------------------------------------------------
const orange = new Color(255, 144, 64, 128);
assert.equal(ColorUtil.wrapWithColorTag("Hi", orange), "<col=ff9040>Hi</col>");
assert.equal(ColorUtil.toHexColor(new Color(0, 0, 10)), "#00000a");
assert.equal(ColorUtil.colorToAlphaHexCode(orange), "80ff9040");
assert.ok(ColorUtil.fromHex("#ff9040")!.equals(new Color(255, 144, 64)));
assert.ok(ColorUtil.fromHex("80ff9040")!.equals(orange));
assert.equal(ColorUtil.fromHex("nope"), null);
assert.ok(ColorUtil.fromString(String(orange.getRGB() | 0))!.equals(orange), "as config saves it");
assert.ok(ColorUtil.fromString("0x10ff00")!.equals(new Color(16, 255, 0, 0)));
assert.equal(ColorUtil.fromString("4294967295"), null, "past an int");
assert.ok(ColorUtil.colorWithAlpha(orange, 300).equals(new Color(255, 144, 64)));
assert.ok(ColorUtil.colorLerp(new Color(0, 0, 0, 0), new Color(100, 200, 50), 0.5).equals(new Color(50, 100, 25, 128)));
assert.ok(ColorUtil.isAlphaHex("#80ff9040") && !ColorUtil.isAlphaHex("#ff9040") && ColorUtil.isHex("0xff"));

console.log("runelite-local-point: ok");
