import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock } from "node:test";
import { runInNewContext } from "node:vm";

import { Notifier } from "../runelite/client/Notifier";
import { registerServiceWorker } from "../serviceWorkerRegistration";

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
    active: undefined as object | undefined,
    showNotification: async (_title: string, options: { body: string }) => { shown.push({ data: "", ...options, close() {} }); },
};
const page = { hidden: true, hasFocus: () => !page.hidden };
const serviceWorker = { getRegistration: async () => registration, ready: undefined as unknown, register: undefined as unknown };
for (const [name, value] of Object.entries({
    Notification: PageNotification,
    document: page,
    window: {
        location: { pathname: "/play/" },
        focus: () => focused.push("notifying tab's own window"),
        addEventListener: (_event: string, onLoad: () => void) => onLoad(),
    },
    navigator: { serviceWorker },
})) Object.defineProperty(globalThis, name, { configurable: true, value });

/** Registers the worker as a deployed build does; the browser answers when the test says so. */
function install(): { activate(): void; refuse(): void } {
    registration.active = undefined;
    let activate!: () => void, refuse!: () => void;
    serviceWorker.ready = new Promise((resolve) => {
        activate = () => {
            registration.active = { postMessage: (data: object) => void deliver("message", { data, source: tabs[1] }) };
            resolve(registration);
        };
    });
    serviceWorker.register = () => new Promise((_resolve, reject) => { refuse = () => reject(new Error("not allowed")); });
    process.env.NODE_ENV = "production";
    registerServiceWorker();
    return { activate, refuse };
}

async function main(): Promise<void> {
    const notifier = new Notifier({ addGameMessage: () => {} });
    const settle = () => new Promise((resolve) => setImmediate(resolve));

    notifier.notify("You are now idle!");
    await settle();
    assert.deepEqual([pageNotifications.length, shown.length], [1, 0], "a page that can show a notification does so itself");
    pageNotifications[0].onclick!();
    assert.deepEqual(focused, ["notifying tab's own window"]);

    // Chrome on Android, first in a build that registers no worker.
    refuses = true;
    mock.timers.enable({ apis: ["setTimeout"] });
    const alerts = async () => { await settle(); return shown.splice(0).map(({ body }) => body); };
    notifier.notify("no worker");
    await settle();

    // A new visitor's worker is still installing.
    let worker = install();
    notifier.notify("one");
    notifier.notify("two");
    assert.deepEqual(await alerts(), []);
    worker.activate();
    assert.deepEqual(await alerts(), ["one", "two"], "alerts wait for the first worker");
    notifier.notify("three");
    assert.deepEqual(await alerts(), ["three"]);

    worker = install();
    notifier.notify("seen in the game");
    page.hidden = false;
    worker.activate();
    assert.deepEqual(await alerts(), [], "the player came back meanwhile");
    page.hidden = true;

    worker = install();
    notifier.notify("not allowed any more");
    PageNotification.permission = "denied";
    worker.activate();
    assert.deepEqual(await alerts(), [], "the player took the permission back meanwhile");
    PageNotification.permission = "granted";

    worker = install();
    notifier.notify("old");
    await settle();
    mock.timers.tick(10_000);
    await settle();
    notifier.notify("new");
    worker.activate();
    assert.deepEqual(await alerts(), ["new"], "an alert waits ten seconds at most");

    const warn = mock.method(console, "warn", () => {});
    worker = install();
    notifier.notify("refused");
    worker.refuse();
    await settle();
    worker.activate();
    assert.deepEqual(await alerts(), [], "no alert waits for a worker the browser refused");
    assert.equal(warn.mock.callCount(), 1);
    notifier.notify("later");
    assert.deepEqual(await alerts(), ["later"], "unless another tab registered it since");

    worker = install();
    worker.activate();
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
