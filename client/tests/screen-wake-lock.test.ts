import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    pretendToBeVisual: true,
    url: "http://localhost/",
});

Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
});
Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)", maxTouchPoints: 5 },
});

type Sentinel = {
    released: boolean;
    release: () => Promise<void>;
    addEventListener: (type: "release", listener: () => void) => void;
    dispatchRelease: () => void;
};

function createWakeLock(options?: { rejectOnce?: boolean; deferFirst?: boolean }) {
    const requests: string[] = [];
    const sentinels: Sentinel[] = [];
    let rejectOnce = options?.rejectOnce === true;
    let settleFirst = () => {};
    const firstGate = options?.deferFirst
        ? new Promise<void>((resolve) => {
              settleFirst = resolve;
          })
        : null;
    const wakeLock = {
        request: async (type: "screen") => {
            requests.push(type);
            if (firstGate && requests.length === 1) await firstGate;
            if (rejectOnce) {
                rejectOnce = false;
                throw new DOMException("gesture required", "NotAllowedError");
            }
            const listeners: Array<() => void> = [];
            const sentinel: Sentinel = {
                released: false,
                release: async () => {
                    if (sentinel.released) return;
                    sentinel.released = true;
                    for (const listener of listeners) listener();
                },
                addEventListener: (_type, listener) => {
                    listeners.push(listener);
                },
                dispatchRelease: () => {
                    sentinel.released = true;
                    for (const listener of listeners) listener();
                },
            };
            sentinels.push(sentinel);
            return sentinel;
        },
    };
    return { wakeLock, requests, sentinels, settleFirst };
}

function setVisibility(state: "visible" | "hidden") {
    Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => state,
    });
    document.dispatchEvent(new dom.window.Event("visibilitychange"));
}

async function flush() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
}

void (async () => {
const { installScreenWakeLock } = await import("../game/ScreenWakeLock");

// Handheld page in the foreground keeps the screen awake, including before any tap.
{
    const fake = createWakeLock();
    setVisibility("visible");
    const stop = installScreenWakeLock({
        enabled: true,
        document,
        window,
        wakeLock: fake.wakeLock,
    });
    await flush();
    assert.deepEqual(fake.requests, ["screen"]);
    assert.equal(fake.sentinels[0]?.released, false, "the visible client holds the lock");

    // Leaving the foreground is when OSRS lets the device dim or lock.
    setVisibility("hidden");
    await flush();
    assert.equal(fake.sentinels[0]?.released, true, "hiding the page releases the lock");

    setVisibility("visible");
    await flush();
    assert.equal(fake.requests.length, 2, "returning to the page asks for the lock again");
    assert.equal(fake.sentinels[1]?.released, false);

    stop();
    await flush();
    assert.equal(fake.sentinels[1]?.released, true, "teardown releases the lock");
}

// A desktop page does not take the lock.
{
    const fake = createWakeLock();
    setVisibility("visible");
    const stop = installScreenWakeLock({
        enabled: false,
        document,
        window,
        wakeLock: fake.wakeLock,
    });
    await flush();
    assert.equal(fake.requests.length, 0);
    stop();
}

// Browsers without the API are left alone.
{
    setVisibility("visible");
    const stop = installScreenWakeLock({
        enabled: true,
        document,
        window,
        wakeLock: null,
    });
    stop();
}

// A rejected request waits for a tap, then holds the lock.
{
    const fake = createWakeLock({ rejectOnce: true });
    setVisibility("visible");
    const stop = installScreenWakeLock({
        enabled: true,
        document,
        window,
        wakeLock: fake.wakeLock,
    });
    await flush();
    assert.equal(fake.requests.length, 1);
    assert.equal(fake.sentinels.length, 0);
    document.dispatchEvent(new dom.window.Event("pointerdown"));
    await flush();
    assert.equal(fake.requests.length, 2);
    assert.equal(fake.sentinels[0]?.released, false);
    stop();
}

// If the platform drops the lock while the page is still visible, take it again.
{
    const fake = createWakeLock();
    setVisibility("visible");
    const stop = installScreenWakeLock({
        enabled: true,
        document,
        window,
        wakeLock: fake.wakeLock,
    });
    await flush();
    fake.sentinels[0].dispatchRelease();
    await flush();
    assert.equal(fake.requests.length, 2);
    assert.equal(fake.sentinels[1]?.released, false);
    stop();
}

// A request that finishes after the page hid must not keep the screen awake.
{
    let resolveRequest: ((sentinel: Sentinel) => void) | undefined;
    const late: Sentinel = {
        released: false,
        release: async () => {
            late.released = true;
        },
        addEventListener: () => {},
        dispatchRelease: () => {},
    };
    const wakeLock = {
        request: () =>
            new Promise<Sentinel>((resolve) => {
                resolveRequest = resolve;
            }),
    };
    setVisibility("visible");
    const stop = installScreenWakeLock({
        enabled: true,
        document,
        window,
        wakeLock,
    });
    setVisibility("hidden");
    resolveRequest?.(late);
    await flush();
    assert.equal(late.released, true, "a lock granted after hide is released");
    stop();
}

// pagehide releases the lock and does not immediately take it back while the document
// still reports itself visible, which is what happens when a phone backgrounds the page.
{
    const fake = createWakeLock();
    setVisibility("visible");
    const stop = installScreenWakeLock({
        enabled: true,
        document,
        window,
        wakeLock: fake.wakeLock,
    });
    await flush();
    window.dispatchEvent(new dom.window.Event("pagehide"));
    await flush();
    assert.equal(fake.sentinels[0]?.released, true, "pagehide releases the lock");
    assert.equal(fake.requests.length, 1, "pagehide does not immediately request the lock again");
    window.dispatchEvent(new dom.window.Event("pageshow"));
    await flush();
    assert.equal(fake.requests.length, 2, "pageshow asks for the lock again");
    assert.equal(fake.sentinels[1]?.released, false);
    stop();
}

const fire = (target: EventTarget, type: string) => {
    target.dispatchEvent(new dom.window.Event(type));
};
const transitions = [
    {
        name: "hide/show",
        leave: () => setVisibility("hidden"),
        back: () => setVisibility("visible"),
    },
    {
        name: "freeze/resume",
        leave: () => fire(document, "freeze"),
        back: () => fire(document, "resume"),
    },
    {
        name: "pagehide/pageshow",
        leave: () => fire(window, "pagehide"),
        back: () => fire(window, "pageshow"),
    },
];

function installDeferred(rejectOnce = false) {
    const fake = createWakeLock({ rejectOnce, deferFirst: true });
    setVisibility("visible");
    const stop = installScreenWakeLock({
        enabled: true,
        document,
        window,
        wakeLock: fake.wakeLock,
    });
    return { ...fake, stop };
}

// Returning before the first request settles still ends with a held lock.
for (const { name, leave, back } of transitions) {
    {
        const fake = installDeferred();
        leave();
        back();
        back();
        fake.settleFirst();
        await flush();
        assert.equal(fake.sentinels[0]?.released, true, `${name}: the stale lock is released`);
        assert.equal(fake.requests.length, 2, `${name}: one replacement is requested`);
        assert.equal(fake.sentinels[1]?.released, false, `${name}: the replacement is held`);
        fake.stop();
    }

    // A request refused because the page left is retried the same way.
    {
        const fake = installDeferred(true);
        leave();
        back();
        fake.settleFirst();
        await flush();
        assert.equal(fake.requests.length, 2, `${name}: a refused stale request is retried`);
        assert.equal(fake.sentinels[0]?.released, false, `${name}: the replacement is held`);
        fake.stop();
    }

    // Leaving again before the stale request settles cancels the replacement.
    {
        const fake = installDeferred();
        leave();
        back();
        leave();
        fake.settleFirst();
        await flush();
        assert.equal(fake.sentinels[0]?.released, true);
        assert.equal(fake.requests.length, 1, `${name}: no replacement after leaving again`);
        fake.stop();
    }

    // Teardown before the stale request settles cancels the replacement.
    {
        const fake = installDeferred();
        leave();
        back();
        fake.stop();
        fake.settleFirst();
        await flush();
        assert.equal(fake.sentinels[0]?.released, true);
        assert.equal(fake.requests.length, 1, `${name}: no replacement after teardown`);
    }
}

// The pageshow of a normal load shares the pending request, and a refusal waits for a tap.
{
    const fake = installDeferred(true);
    fire(window, "pageshow");
    fake.settleFirst();
    await flush();
    assert.equal(fake.requests.length, 1, "a current request is not retried on its own");
    fake.stop();
}

console.log("screen-wake-lock: ok");
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
