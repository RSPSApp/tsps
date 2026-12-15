import assert from "node:assert/strict";
import { test } from "node:test";

import { JSDOM } from "jsdom";

// Blurring the hidden login input (for example, dismissing the iOS keyboard or moving focus
// away) must not synchronously focus it again from inside the blur event. That re-entered
// focus processing and dispatched extra browser-injected focus-handler errors.
test("mobile login blur saves the field without refocusing from the blur event", async () => {
    const dom = new JSDOM("<!doctype html><body></body>", {
        url: "http://localhost/?mobile=1",
        pretendToBeVisual: true,
    });
    const originals = ["window", "document"].map((name) =>
        Object.getOwnPropertyDescriptor(globalThis, name),
    );
    Object.assign(globalThis, { window: dom.window, document: dom.window.document });
    try {
        const { onMobileLoginInputBlur } = await import("../render/render/handlers");
        const input = document.createElement("input");
        input.type = "text";
        input.value = "player";
        document.body.appendChild(input);

        let focusCalls = 0;
        input.focus = (() => {
            focusCalls++;
        }) as any;

        const loginState = {
            extension: undefined,
            currentLoginField: 0,
            username: "",
            password: "",
            savePersistedLoginState: () => {},
        };
        const host = {
            mobileLoginInput: input,
            mobileLoginInputFocused: true,
            mobileLoginKeyboardOpen: true,
            allowMobileLoginInputBlur: false,
            preserveMobileLoginInputModeOnBlur: true,
            osrsClient: { loginState },
            shouldUseMobileLoginInput: () => true,
            ensureMobileLoginInput: () => input,
            getActiveLoginFieldValue: () => (loginState.currentLoginField === 0 ? loginState.username : loginState.password),
            syncMobileLoginInputPosition: () => {},
        } as any;

        onMobileLoginInputBlur(host);

        assert.equal(focusCalls, 0, "blur must not refocus the hidden input");
        assert.equal(host.mobileLoginInputFocused, false);
        assert.equal(host.mobileLoginKeyboardOpen, false);
        assert.equal(host.allowMobileLoginInputBlur, false);
        assert.equal(host.preserveMobileLoginInputModeOnBlur, false);
        assert.equal(loginState.username, "player", "the typed value is still saved on blur");
    } finally {
        for (const [index, name] of ["window", "document"].entries()) {
            const descriptor = originals[index];
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else delete (globalThis as any)[name];
        }
        dom.window.close();
    }
});
