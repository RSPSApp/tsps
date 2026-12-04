import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import type { ConfigStorage } from "@runelite/client/config/ConfigStorage";
import { PluginConfigView } from "@runelite/client/ui/plugin/PluginConfigView";

// A plugin's settings view, after RuneLite's ConfigPanel.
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
const descriptor = ConfigGroup("viewtest", {
    distance: ConfigItem<number>({ name: "Draw distance", description: "How far the scene is drawn.", default: 25, units: "tiles" }),
    fog: ConfigItem<boolean>({ name: "Dynamic fog", default: true }),
    mode: ConfigItem<string>({ name: "Renderer", default: "AUTO", enum: { AUTO: "AUTO", WEBGL: "WEBGL" } }),
    note: ConfigItem<string>({ name: "Note", default: "" }),
});
const render = (props: Record<string, unknown> = {}): string =>
    renderToStaticMarkup(
        createElement(PluginConfigView, { name: "GPU", descriptor, configManager, onBack: () => {}, ...props } as never),
    );

// --- Header: back arrow, name, and the plugin's switch at the right. No Reset up there.
{
    const html = render({ description: "Renders on the GPU.", enabled: true, onToggle: () => {} });
    const header = html.slice(html.indexOf("rl-plugin-config-header"), html.indexOf("rl-plugin-config-body"));
    assert.match(header, /title="GPU:\nRenders on the GPU\."/, "the name's tooltip carries the description");
    assert.match(header, /role="switch" aria-checked="true" aria-label="Disable GPU"/);
    assert.doesNotMatch(header, />Reset</, "Reset is not in the header");
    assert.match(render({ enabled: false, onToggle: () => {} }), /aria-checked="false" aria-label="Enable GPU"/);
    assert.doesNotMatch(render(), /role="switch"/, "no switch when the view cannot toggle (client settings)");
}

// --- Reset then Back come after the last setting, inside the scrolling body.
{
    const html = render();
    const body = html.slice(html.indexOf("rl-plugin-config-body"));
    const last = body.lastIndexOf("rl-config-item");
    const reset = body.indexOf(">Reset<");
    const back = body.indexOf(">Back<");
    assert.ok(last >= 0 && reset > last && back > reset, "settings, Reset, Back");
}

// A custom settings view keeps the hub's switch and footer without rendering the standard rows.
{
    const html = render({ enabled: true, onToggle: () => {}, children: createElement("p", null, "Forecast") });
    const body = html.slice(html.indexOf("rl-plugin-config-body"));
    assert.match(html, /role="switch" aria-checked="true"/);
    assert.doesNotMatch(body, /Draw distance/);
    assert.ok(body.indexOf(">Forecast<") >= 0 && body.indexOf(">Forecast<") < body.indexOf(">Reset<")
        && body.indexOf(">Reset<") < body.indexOf(">Back<"));
}

// --- A row is the name with its control beside it; the description is the row's tooltip.
{
    const html = render();
    assert.match(
        html,
        /<div class="rl-config-item" title="Draw distance:\nHow far the scene is drawn\."><label class="rl-config-row"><span class="rl-config-name">Draw distance<\/span><span class="rl-config-control">/,
    );
    assert.match(html, /<input type="number"[^>]*value="25"\/><span class="rl-config-units">tiles<\/span>/);
    assert.match(html, /<span class="rl-config-name">Dynamic fog<\/span><span class="rl-config-control"><input type="checkbox"/);
    assert.match(html, /<div class="rl-config-item"><label class="rl-config-row">/, "no tooltip without a description");
    assert.match(html, /<label class="rl-config-row below"><span class="rl-config-name">Note<\/span>/, "text goes below its name");
}

// --- The description stays on the page only where nothing can hover.
{
    const css = readFileSync(new URL("../game/sidebar/SidebarPanels.css", import.meta.url), "utf8");
    assert.match(css, /\.rl-config-description \{\s*display: none;/);
    assert.match(css, /@media \(hover: none\) \{\s*\.rl-config-description \{\s*display: block;/);
}

console.log("plugin-config-view: ok");
