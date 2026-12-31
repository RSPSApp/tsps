import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolveAssetRows } from "../custom/PluginAssets";
import { test } from "node:test";
import { LoginRenderer } from "../game/login/LoginRenderer";
import { drawTitleBackgroundToCtx } from "../game/login/renderer/render/background";
import type { RenderContext } from "../game/login/renderer/host";
import { state } from "../network/serverConnection/state";

test("boot appearance applies settings and falls back on errors, timeout and stale responses", async (t) => {
    const originalFetch = globalThis.fetch;
    const originalBitmap = globalThis.createImageBitmap;
    const originalUrl = state.lastUrl;
    const originalConfig = state.webRtcConfig;
    // Exercise appearance loading without constructing a canvas.
    const renderer = Object.create(LoginRenderer.prototype) as LoginRenderer;
    try {
        state.lastUrl = "ws://localhost:43702";
        state.webRtcConfig = undefined;
        let closed = 0;
        const image = { close: () => closed++ } as ImageBitmap;
        globalThis.createImageBitmap = async () => image;
        const clientProfile = { name: "World", required: ["real-weather"] };
        let profile: unknown;
        let hidden = false;
        const select = () => renderer.refreshClientBackground((value, hideWorldList) => {
            profile = value;
            hidden = hideWorldList;
        });
        globalThis.fetch = async () => Response.json({ clientProfile, hideWorldList: true, jpg: "YQ==", showFlames: false, showLogo: false });
        await select();
        assert.deepEqual(profile, clientProfile);
        assert.equal(hidden, true);
        assert.equal(renderer.customTitleBackgroundImage, image);
        assert.equal(renderer.showLoginFlames, false);
        assert.equal(renderer.showClientLogo, false);

        globalThis.fetch = async () => { throw new Error("offline"); };
        await select();
        assert.equal(profile, undefined);
        assert.equal(hidden, false);
        assert.equal(closed, 1);
        assert.equal(renderer.customTitleBackgroundImage, undefined);
        assert.equal(renderer.showLoginFlames, true);
        assert.equal(renderer.showClientLogo, true);

        globalThis.fetch = async () => Response.json({ jpg: "invalid!", showFlames: false });
        await renderer.refreshClientBackground();
        assert.equal(renderer.showLoginFlames, true, "invalid image retains defaults");

        let finish!: (response: Response) => void;
        globalThis.fetch = () => new Promise(resolve => { finish = resolve; });
        const hash = createHash("sha256").update("model").digest("hex");
        const appearance = select();
        await new Promise(resolve => setImmediate(resolve));
        let release!: (response: Response) => void;
        let requests = 0;
        globalThis.fetch = () => new Promise(resolve => { requests++; release = resolve; });
        const rows = [{ hash, assets: [{ kind: "model", id: 5000000, range: [0, 5] }] }];
        const mapping = resolveAssetRows(rows, () => {});
        finish(Response.json({ assetPacks: [hash] }));
        await appearance;
        assert.equal(requests, 1);
        release(new Response("model"));
        assert.deepEqual((await mapping)[0].rows, [{ id: 5000000, data: btoa("model") }]);

        const oldMapping = resolveAssetRows(rows, () => {});
        globalThis.fetch = () => new Promise(resolve => { finish = resolve; });
        const stale = select();
        await assert.rejects(oldMapping, /abort/i);
        await new Promise(resolve => setImmediate(resolve));
        globalThis.fetch = async () => Response.json({ clientProfile: { name: "Invalid", required: ["../bad"] } });
        await select();
        finish(Response.json({ clientProfile, hideWorldList: true }));
        await stale;
        assert.equal(hidden, false);
        assert.equal(profile, undefined);
        globalThis.fetch = () => new Promise(resolve => { finish = resolve; });
        t.mock.timers.enable({ apis: ["setTimeout"] });
        const pending = renderer.refreshClientBackground();
        await new Promise(resolve => setImmediate(resolve));
        t.mock.timers.tick(3500);
        assert.equal(renderer.loginAppearancePending, true, "a slow world still has time to respond");
        assert.equal(renderer.showLoginFlames, false);
        assert.equal(renderer.showClientLogo, false);
        renderer.titleBackgroundImage = image;
        drawTitleBackgroundToCtx(renderer, { drawImage: () => assert.fail("painted default art while waiting") } as unknown as RenderContext);
        finish(Response.json({ jpg: "YQ==", showFlames: false, showLogo: false }));
        await pending;
        assert.equal(renderer.customTitleBackgroundImage, image, "slow world art appears once decoded");
        assert.equal(renderer.loginAppearancePending, false);
        assert.equal(renderer.showLoginFlames, false);

        const timedOut = renderer.refreshClientBackground();
        await new Promise(resolve => setImmediate(resolve));
        t.mock.timers.tick(30_000);
        await timedOut;
        assert.equal(renderer.loginAppearancePending, false);
        assert.equal(renderer.showLoginFlames, true);
        finish(Response.json({ showFlames: false }));
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(renderer.showLoginFlames, true, "late response cannot overwrite defaults");

        let decoded!: (image: ImageBitmap) => void;
        globalThis.fetch = async () => Response.json({ jpg: "YQ==", showFlames: false });
        globalThis.createImageBitmap = () => new Promise(resolve => { decoded = resolve; });
        const decoding = renderer.refreshClientBackground();
        await new Promise(resolve => setImmediate(resolve));
        t.mock.timers.tick(30_000);
        await decoding;
        assert.equal(renderer.customTitleBackgroundImage, undefined, "slow decoding also times out");
        decoded(image);
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(closed, 3, "late decoded bitmap is released");
        assert.equal(renderer.showLoginFlames, true);

        globalThis.fetch = async () => Response.json({ showFlames: false, showLogo: false });
        await renderer.refreshClientBackground();
        assert.equal(renderer.showLoginFlames, false, "settings also work without custom art");
        assert.equal(renderer.showClientLogo, false);
    } finally {
        globalThis.fetch = originalFetch;
        globalThis.createImageBitmap = originalBitmap;
        state.lastUrl = originalUrl;
        state.webRtcConfig = originalConfig;
    }
});
