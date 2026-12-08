import { strict as assert } from "node:assert";

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import { GameState } from "../game/login/GameState";
import { GameStateMachine } from "../game/state/GameStateMachine";

import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { SettingsTransferView } from "@runelite/client/ui/plugin/SettingsTransferView";

async function main(): Promise<void> {
    const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost" });
    Object.assign(globalThis, {
        window: dom.window,
        document: dom.window.document,
        IS_REACT_ACT_ENVIRONMENT: true,
    });
    dom.window.confirm = () => true;
    const bus = new EventBus();
    const config = new ConfigManager(bus, dom.window.localStorage);
    const stateMachine = new GameStateMachine(GameState.LOGIN_SCREEN);
    const root = createRoot(document.getElementById("root")!);
    let back = 0;
    let reloads = 0;

    const button = (label: string): HTMLButtonElement => {
        const found = [...document.querySelectorAll("button")]
            .find((entry) => entry.textContent?.trim() === label);
        assert.ok(found, `no ${label} button`);
        return found as HTMLButtonElement;
    };
    const textarea = (): HTMLTextAreaElement =>
        document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Settings JSON"]')!;

    await act(() => root.render(
        React.createElement(SettingsTransferView, {
            configManager: config,
            stateMachine,
            onBack: () => { back++; },
            onImported: () => { reloads++; },
        }),
    ));

    try {
        assert.ok(document.body.textContent?.includes("Settings transfer"));
        assert.ok(document.body.textContent?.includes("display and quality settings"));

        config.setConfiguration("xpglobes", "Orb size", "55");
        config.setConfiguration("runelite", "xpglobesplugin", "true");
        await act(() => button("Prepare export").click());
        const exported = JSON.parse(textarea().value);
        assert.equal(exported.format, "tsps-client-settings");
        assert.deepEqual(exported.entries, [
            { group: "runelite", key: "xpglobesplugin", value: "true" },
            { group: "xpglobes", key: "Orb size", value: "55" },
        ]);
        assert.ok(document.body.textContent?.includes("Prepared 2 settings"));

        // Every live/connecting state blocks import before storage or confirmation, while export stays available.
        for (const state of [GameState.LOGGED_IN, GameState.LOADING_GAME, GameState.CONNECTING,
            GameState.RECONNECTING, GameState.CONNECTION_LOST]) {
            await act(() => { stateMachine.transition(state, true); });
            assert.equal(button("Import").disabled, true, `state ${state} cannot import`);
            assert.equal(button("Prepare export").disabled, false);
            config.setConfiguration("xpglobes", "Orb size", "60");
            await act(() => button("Import").click());
            assert.equal(config.getConfiguration("xpglobes", "Orb size"), "60");
            assert.equal(reloads, 0);
        }
        await act(() => { stateMachine.transition(GameState.LOGIN_SCREEN, true); });
        // A transition during the confirmation must also refuse the import before writes.
        dom.window.confirm = () => { stateMachine.transition(GameState.CONNECTING, true); return true; };
        await act(() => button("Import").click());
        assert.equal(config.getConfiguration("xpglobes", "Orb size"), "60");
        assert.equal(reloads, 0);
        dom.window.confirm = message => { assert.match(String(message), /reload/i); return true; };
        await act(() => { stateMachine.transition(GameState.LOGIN_SCREEN, true); });

        // Change one value, then import the prepared file: the file wins.
        config.setConfiguration("xpglobes", "Orb size", "60");
        await act(() => button("Import").click());
        assert.equal(config.getConfiguration("xpglobes", "Orb size"), "55");
        assert.equal(reloads, 1, "a successful import reloads before plugins can overwrite it");
        assert.ok(document.body.textContent?.includes("Imported 2 settings"));

        const backButton = document.querySelector<HTMLButtonElement>(".rl-plugin-config-back")!;
        await act(() => backButton.click());
        assert.equal(back, 1);
    } finally {
        await act(() => root.unmount());
        config.destroy();
    }
}

void main().then(() => {
    console.info("Settings transfer view prepares an export and imports it over local settings");
});
