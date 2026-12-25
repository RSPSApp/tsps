import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { Notifier } from "../runelite/client/Notifier";

// The real service worker, with two tabs of the game open. The one that notifies isn't the first in its list.
const listeners = new Map<string, (event: any) => void>();
const shown: { body: string; data: string; close(): void }[] = [];
const focused: string[] = [];
const tabs = ["other tab", "notifying tab"].map((id) => (
    { id, url: `https://rsps.app/play/#${id}`, focus: async () => { focused.push(id); } }));
runInNewContext(readFileSync(new URL("../public/service-worker.js", import.meta.url), "utf8"), {
    self: {
        addEventListener: (name: string, listener: (event: any) => void) => listeners.set(name, listener),
        registration: {
            scope: "https://rsps.app/play/",
            showNotification: async (_title: string, options: { body: string; data: string }) => { shown.push({ ...options, close() {} }); },
        },
        clients: { matchAll: async () => tabs },
    },
});
const deliver = async (name: string, event: object) => {
    let done: Promise<void> | undefined;
    listeners.get(name)?.({ ...event, waitUntil: (promise: Promise<void>) => { done = promise; } });
    await done;
};

// The notifying tab, in the background.
const pageNotifications: { body: string; onclick?: () => void }[] = [];
let refuses = false;
class PageNotification {
    static permission = "granted";
    onclick?: () => void;
    body: string;
    constructor(_title: string, options: { body: string }) {
        if (refuses) throw new TypeError("Illegal constructor. Use ServiceWorkerRegistration.showNotification() instead.");
        this.body = options.body;
        pageNotifications.push(this);
    }
    close() {}
}
const registration = {
    active: { postMessage: (data: object) => void deliver("message", { data, source: tabs[1] }) },
    showNotification: async (_title: string, options: { body: string }) => { shown.push({ data: "", ...options, close() {} }); },
};
for (const [name, value] of Object.entries({
    Notification: PageNotification,
    document: { hidden: true, hasFocus: () => false },
    window: { focus: () => focused.push("notifying tab's own window") },
    navigator: { serviceWorker: { getRegistration: async () => registration } },
})) Object.defineProperty(globalThis, name, { configurable: true, value });

async function main(): Promise<void> {
    const notifier = new Notifier({ addGameMessage: () => {} });
    const settle = () => new Promise((resolve) => setImmediate(resolve));

    notifier.notify("You are now idle!");
    await settle();
    assert.deepEqual([pageNotifications.length, shown.length], [1, 0], "a page that can show a notification does so itself");
    pageNotifications[0].onclick!();
    assert.deepEqual(focused, ["notifying tab's own window"]);

    // Chrome on Android.
    refuses = true;
    focused.length = 0;
    notifier.notify("You are out of prayer points!");
    await settle();
    assert.deepEqual(shown.map(({ body }) => body), ["You are out of prayer points!"], "else the worker shows it");
    await deliver("notificationclick", { notification: shown[0] });
    assert.deepEqual(focused, ["notifying tab"], "a click brings the tab that notified forward");

    tabs.pop();
    focused.length = 0;
    await deliver("notificationclick", { notification: shown[0] });
    assert.deepEqual(focused, ["other tab"], "or another one of the game when that is closed");
}

main().then(
    () => console.log("Browser notifications passed"),
    (error) => { console.error(error); process.exit(1); },
);
