import assert from "node:assert/strict";

import type { LoginRendererHost } from "../game/login/renderer/host";
import { drawLogoToCtx } from "../game/login/renderer/render/drawUtils";
import { getLogicalFirePositions, getTitleArtScene, getTitleBackgroundLayout } from "../game/login/renderer/layout/geometry";

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

// A viewport with the 765x503 scene centred in it at `sceneScale`, as the login layout puts it.
const host = (art: { w: number; h: number; cache: boolean }, w: number, h: number, sceneScale = 1) =>
    ({
        containerX: 0,
        containerWidth: w,
        containerHeight: h,
        contentOriginX: Math.floor((w - 765 * sceneScale) / 2),
        contentOriginY: Math.floor((h - 503 * sceneScale) / 2),
        contentScale: sceneScale,
        SCENE_WIDTH: 765,
        SCENE_HEIGHT: 503,
        titleBackgroundImage: { width: art.w, height: art.h },
        titleBackgroundFromCache: art.cache,
    }) as unknown as LoginRendererHost;

// What drawLogoToCtx paints for the cache's logo sprite (293x115, yOffset 15) on `view`: the screen
// rectangle of the image it draws, from a context that tracks translate and scale.
const drawnLogo = (view: LoginRendererHost) => {
    const sprite = { subWidth: 293, subHeight: 115, xOffset: 2, yOffset: 15 };
    const image = { width: 293, height: 115 };
    const host = Object.assign(Object.create(view as object), {
        showClientLogo: true,
        logoSprite: sprite,
        hardcoreLogoSprite: undefined,
        spriteCache: new WeakMap([[sprite as never, image as never]]),
        LOGIN_BOX_CENTER: 382,
        TITLEBOX_Y: 170,
        renderOffsetY: 0,
        renderScale: 1,
        safeInsets: { top: 0, right: 0, bottom: 0, left: 0 },
    }) as LoginRendererHost;
    let m = { x: 0, y: 0, s: 1 };
    const stack: (typeof m)[] = [];
    let rect: { top: number; foot: number } | undefined;
    const ctx = {
        save: () => stack.push({ ...m }),
        restore: () => { m = stack.pop()!; },
        translate: (x: number, y: number) => { m = { x: m.x + x * m.s, y: m.y + y * m.s, s: m.s }; },
        scale: (k: number) => { m = { ...m, s: m.s * k }; },
        drawImage: (img: { height: number }, _x: number, y: number) => { rect = { top: m.y + y * m.s, foot: m.y + (y + img.height) * m.s }; },
    };
    drawLogoToCtx(host, ctx as never);
    return rect!;
};

const TITLEWIDE = { w: 1089, h: 671, cache: true }; // titlewide.png and its mirror
const TITLE = { w: 765, h: 503, cache: true }; // title.jpg and its mirror
const BUNDLED = { w: 1089, h: 503, cache: false }; // public/images/loading-bg.jpg

// Any viewport, wide, tall, small or large (1065x829 is a non-maximised window with a docked
// sidebar panel, where the art once stopped at the scene's top and left a black band above it):
// the cache's art covers it, never smaller than the scene, and the flames and logo stay on it.
const VIEWPORTS = [
    [1920, 1080, 1], [2000, 1148, 1], [1200, 760, 1], [3840, 2160, 1.5],
    [1065, 829, 1], [800, 1400, 1], [781, 519, 1], [2560, 600, 1], [500, 900, 0.6], [765, 503, 1],
    [2560, 950, 1], [3440, 1300, 1], [1920, 700, 1], [3840, 1080, 1],
    [3840, 950, 1], [3440, 1000, 1], [2560, 800, 1], [1920, 600, 1], [1600, 500, 1],
];
for (const art of [TITLEWIDE, TITLE]) {
    for (const [w, h, sceneScale] of VIEWPORTS) {
        const view = host(art, w, h, sceneScale);
        const bg = getTitleBackgroundLayout(view);
        const label = `${art.w}x${art.h} in ${w}x${h} at ${sceneScale}`;
        assert.ok(bg.scale >= sceneScale - 1e-9, `${label}: not smaller than the scene`);
        assert.ok(bg.drawX <= 1e-9 && bg.drawY <= 1e-9 && bg.drawX + bg.drawW >= w - 1e-9 && bg.drawY + bg.drawH >= h - 1e-9, `${label}: covers the viewport`);
        const fire = getLogicalFirePositions(view);
        const crop = (art.w - 765) / 2;
        assert.ok(close(fire.scale, bg.scale), `${label}: flames scale with the art`);
        assert.ok(close(fire.leftX, bg.drawX + (crop - 22) * bg.scale), `${label}: left flame on the art`);
        assert.ok(close(fire.rightX, bg.drawX + (crop + 659) * bg.scale), `${label}: right flame on the art`);
        assert.ok(close(fire.y, bg.drawY), `${label}: flames at the art's top`);
        const scene = getTitleArtScene(view);
        assert.ok(close(scene.scale, bg.scale) && close(scene.x, bg.drawX + crop * bg.scale), `${label}: the logo grows with the art`);
        // The art stays centred on the scene across, and once grown its top stays on screen.
        assert.ok(Math.abs(bg.drawX + bg.drawW / 2 - w / 2) <= 1, `${label}: centred across`);
        if (bg.scale > sceneScale + 1e-9) assert.ok(close(bg.drawY, 0), `${label}: a grown art keeps its top on screen`);
        // The logo as drawLogoToCtx really draws it (the cache's sprite is 115 tall with a yOffset of 15):
        // whole on screen, and its foot above the login box.
        const drawn = drawnLogo(view);
        assert.ok(drawn.top >= -1e-9, `${label}: the logo's top is on screen`);
        assert.ok(drawn.foot <= view.contentOriginY + 170 * sceneScale + 1e-9, `${label}: the logo's foot is above the login box (${drawn.foot})`);
    }
}

// The wide art keeps the flames inside it, where title.jpg's edges cut them off.
const wide = getTitleBackgroundLayout(host(TITLEWIDE, 1920, 1080));
const wideFire = getLogicalFirePositions(host(TITLEWIDE, 1920, 1080));
assert.ok(wideFire.leftX >= wide.drawX && wideFire.rightX + 128 * wideFire.scale <= wide.drawX + wide.drawW, "flames inside titlewide");

// A viewport too small for the art whole: its classic part lies under the scene, flames at -22 and 659.
for (const art of [TITLEWIDE, TITLE, BUNDLED]) {
    const fire = getLogicalFirePositions(host(art, 765, 503));
    assert.equal(fire.leftX, -22, `${art.w}x${art.h}: left flame`);
    assert.equal(fire.rightX, 659, `${art.w}x${art.h}: right flame`);
    assert.equal(fire.y, 0, `${art.w}x${art.h}: flames at the scene's top`);
    assert.equal(fire.scale, 1, `${art.w}x${art.h}: flames drawn 1:1`);
    const scene = getTitleArtScene(host(art, 765, 503));
    assert.deepEqual([scene.x, scene.y, scene.scale], [0, 0, 1], `${art.w}x${art.h}: the logo stays on the scene`);
}

console.log("login-title-fire: ok");
