import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { overlaysForRootInterface } from "../ui/devoverlay/WidgetsOverlay";

// The Welcome Screen (root interface 378) hides the loaded scene behind black. Overlays that draw
// over the scene and under interfaces are painted on the interface canvas, which is transparent
// around the Welcome Screen's widgets, so ground item labels showed there after login.
const ground = { name: "ground items", drawBelowWidgets: true };
const markers = { name: "ground markers", drawBelowWidgets: true };
const fps = { name: "fps" };
const cross = { name: "click cross", drawBeforeMenu: true };
const all = [ground, fps, markers, cross];

assert.deepEqual(overlaysForRootInterface(all, 378), [fps, cross],
    "the Welcome Screen draws no scene overlay; overlays above interfaces stay");
for (const root of [161, 164, 165, 548, -1]) {
    assert.deepEqual(overlaysForRootInterface(all, root), all, `root ${root} draws every overlay`);
}

// Both renderers hide the scene under the same root, and the overlay pass asks before it draws.
const root = path.resolve(__dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
for (const file of ["render/render/frame/render.ts", "render/webgpu/ui/presentation.ts", "ui/devoverlay/WidgetsOverlay.ts"]) {
    assert.match(read(file), /const WELCOME_SCREEN_GROUP_ID = 378;/, file);
}
assert.match(read("ui/devoverlay/WidgetsOverlay.ts"),
    /const allWidgetOverlays: WidgetOverlay\[\] = overlaysForRootInterface\(/);

console.log("welcome-screen-overlays: ok");
