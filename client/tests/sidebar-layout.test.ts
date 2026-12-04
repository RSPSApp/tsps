import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ConfigManager } from "@runelite/client/config/ConfigManager";
import type { ConfigStorage } from "@runelite/client/config/ConfigStorage";
import { RuneLiteConfig } from "@runelite/client/config/RuneLiteConfig";
import { ConfigPanel } from "@runelite/client/ui/config/ConfigPanel";
import { dockedMinWidth, dockedPanelFits, railWidth } from "@runelite/client/ui/SidebarLayout";

const stored = new Map<string, string>();
const storage: ConfigStorage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => void stored.set(key, value),
    removeItem: (key) => void stored.delete(key),
    key: (index) => [...stored.keys()][index] ?? null,
    get length() {
        return stored.size;
    },
};
const configManager = new ConfigManager(undefined, storage);
const config = configManager.getConfig(RuneLiteConfig);

// --- RuneLite's proportions unless the player asks for larger icons: a 26 wide strip beside a
// 242 wide panel at any pixel density.
assert.equal(config.largeSidebarIcons(), false, "off by default");
assert.equal(railWidth(false), 26);
assert.equal(railWidth(true), 39);
{
    const css = readFileSync(new URL("../game/sidebar/Sidebar.css", import.meta.url), "utf8");
    assert.doesNotMatch(css, /min-resolution/, "the strip is not enlarged by pixel density alone");
    assert.match(css, /\.rl-sidebar\.large-icons \{\s*--sidebar-rail-zoom: 1\.5;/);
}

// --- A panel docks only while the game keeps its 765 beside it.
assert.equal(dockedMinWidth(false), 765 + 26 + 242);
assert.equal(dockedMinWidth(true), 765 + 39 + 242);
assert.equal(dockedPanelFits(1033, false), true);
assert.equal(dockedPanelFits(1032, false), false);
assert.equal(dockedPanelFits(1033, true), false, "larger icons need more room");

// --- The setting's row says when the window overrides it.
{
    const render = (): string => renderToStaticMarkup(createElement(ConfigPanel, { descriptor: RuneLiteConfig, configManager }));
    const g = globalThis as { window?: unknown };
    const before = g.window;
    try {
        g.window = { innerWidth: 1280, addEventListener() {}, removeEventListener() {} };
        assert.doesNotMatch(render(), /rl-config-warning/, "a wide window: nothing to say");
        g.window = { innerWidth: 900, addEventListener() {}, removeEventListener() {} };
        assert.match(render(), /<span class="rl-config-warning">This window is narrower than 1033 px, so panels open over the game\.<\/span>/);
        configManager.setConfigValue(RuneLiteConfig, "largeSidebarIcons", true);
        assert.match(render(), /narrower than 1046 px/);
    } finally {
        g.window = before;
    }
}

console.log("sidebar-layout: ok");
