import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import "./browser-self";

require.extensions[".glsl"] = (module, file) => { module.exports = fs.readFileSync(file, "utf8"); };
for (const ext of [".png", ".jpg", ".webp"]) require.extensions[ext] = (module, file) => { module.exports = file; };
const { renderTransparentPass } = require("../render/render/frame/render2");
const { ClientPluginManager } = require("../game/plugins/ClientPluginManager");

test("the actual transparent world pass can compose coplanar layers without updating scene depth", () => {
    let depthWrite = true;
    let depth = 0.7;
    let drawn = 0;
    const changes: boolean[] = [];
    const host = {
        osrsClient: { clientPlugins: { transparentWorldDepthWrite: () => false } },
        gl: { DEPTH_WRITEMASK: 2930, getParameter: () => depthWrite },
        app: { depthMask(value: boolean) { depthWrite = value; changes.push(value); } },
        renderGeometryPass(alpha: boolean) {
            assert.equal(alpha, true);
            // The same floor's material layers can differ by one depth unit
            // after projection/raster interpolation. Both are ahead of opaque scenery.
            for (const fragmentDepth of [0.5, 0.5 + 1 / 0xffffff]) {
                if (fragmentDepth <= depth) {
                    drawn++;
                    if (depthWrite) depth = fragmentDepth;
                }
            }
        },
    };
    renderTransparentPass(host);
    assert.equal(drawn, 2, "the first blended material must not reject the next material's fragments");
    assert.equal(depth, 0.7, "opaque scene depth still supplies occlusion");
    assert.equal(depthWrite, true, "the following actor pass retains its depth policy");
    assert.deepEqual(changes, [false, true]);
});

test("world alpha state restores on errors and preserves default and shadow passes", () => {
    for (const initial of [false, true]) for (const throws of [false, true]) {
        let depthWrite = initial;
        const host = {
            osrsClient: { clientPlugins: { transparentWorldDepthWrite: () => false } },
            gl: { DEPTH_WRITEMASK: 2930, getParameter: () => depthWrite },
            app: { depthMask(value: boolean) { depthWrite = value; } },
            renderGeometryPass() { assert.equal(depthWrite, false); if (throws) throw new Error("draw failed"); },
        };
        if (throws) assert.throws(() => renderTransparentPass(host), /draw failed/);
        else renderTransparentPass(host);
        assert.equal(depthWrite, initial);
    }
    for (const shadow of [false, true]) {
        const host = {
            hdShadowFrustum: shadow ? {} : undefined,
            osrsClient: { clientPlugins: { transparentWorldDepthWrite: () => shadow ? false : true } },
            app: { depthMask() { assert.fail("default and shadow depth writes must remain unchanged"); } },
            renderGeometryPass(alpha: boolean) { assert.equal(alpha, true); },
        };
        renderTransparentPass(host);
    }
});

test("transparent world depth policy follows active plugin choices and defaults to the base renderer", () => {
    const manager = new ClientPluginManager();
    let enabled = false;
    manager.add({ transparentWorldDepthWrite: () => enabled ? false : undefined });
    assert.equal(manager.transparentWorldDepthWrite(), true);
    enabled = true;
    assert.equal(manager.transparentWorldDepthWrite(), false);
    enabled = false;
    assert.equal(manager.transparentWorldDepthWrite(), true);
});
