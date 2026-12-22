import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";

test("the sprite editor uploads PNGs and previews the stored image without a game login", async () => {
    const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/", pretendToBeVisual: true });
    const names = ["window", "document", "navigator", "HTMLElement", "FileReader", "fetch", "IS_REACT_ACT_ENVIRONMENT"] as const;
    const previous = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    const posts: unknown[] = [];
    const asset = { kind: "sprite", id: 2000000, name: "supporter.png", hash: "abc", size: 12, width: 12, height: 10 };
    let uploaded = false;
    let root: { unmount(): void } | undefined;
    let React: typeof import("react") | undefined;
    const { state } = await import("../network/serverConnection/state");
    const oldUrl = state.lastUrl, oldRtc = state.webRtcConfig;
    try {
        Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
            FileReader: dom.window.FileReader, IS_REACT_ACT_ENVIRONMENT: true });
        Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator });
        state.lastUrl = "ws://example.test:43594"; state.webRtcConfig = undefined;
        globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
            const url = new URL(String(input));
            let body: unknown;
            if (url.pathname === "/api/cache-kinds") body = { kinds: [] };
            else if (url.pathname === "/api/cache-assets") body = { kind: url.searchParams.get("kind"), total: uploaded ? 1 : 0, offset: 0, limit: 100, cache: [], mine: uploaded ? [asset] : [] };
            else if (url.pathname === "/api/sprites/2000000") body = { id: asset.id, png: "c3ByaXRl" };
            else if (url.pathname === "/assets" && init?.method === "POST") {
                posts.push(JSON.parse(String(init.body))); uploaded = true; body = { asset };
            } else throw new Error(`Unexpected request ${url}`);
            return { ok: true, json: async () => body } as Response;
        }) as typeof fetch;
        React = await import("react");
        const { createRoot } = await import("react-dom/client");
        const { CacheEditor } = await import("../custom/cache-editor/CacheEditor");
        const mounted = createRoot(document.getElementById("root")!); root = mounted;
        await React.act(async () => mounted.render(React!.createElement(CacheEditor, {})));
        const button = (text: string) => [...document.querySelectorAll("button")].find(b => b.textContent === text)!;
        await React.act(async () => button("Assets").click());
        const select = document.getElementById("cache-editor-asset-kind") as HTMLSelectElement;
        await React.act(async () => { select.value = "sprite"; select.dispatchEvent(new dom.window.Event("change", { bubbles: true })); });
        assert.equal(button("Import local").disabled, false);
        assert.equal(button("Import from asset library").disabled, true, "sprites do not use the Blender library");
        const fileInput = document.querySelector<HTMLInputElement>('input[aria-label="Choose a PNG sprite"]')!;
        assert.match(fileInput.accept, /image\/png/);
        Object.defineProperty(fileInput, "files", { value: [new dom.window.File(["sprite"], "supporter.png", { type: "image/png" })] });
        await React.act(async () => {
            fileInput.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
            await new Promise(resolve => setTimeout(resolve, 30));
        });
        assert.deepEqual(posts, [{ kind: "sprite", name: "supporter.png", data: "c3ByaXRl" }]);
        assert.equal(document.querySelector('img[alt="supporter.png"]')?.getAttribute("src"), "data:image/png;base64,c3ByaXRl");
        assert.match(document.body.textContent!, /12 × 10 px/);
        assert.match(document.body.textContent!, /restart the server to apply it/);
    } finally {
        if (root && React) await React.act(async () => root!.unmount());
        state.lastUrl = oldUrl; state.webRtcConfig = oldRtc;
        for (const name of names) { const descriptor = previous.get(name); if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); }
        dom.window.close();
    }
});
