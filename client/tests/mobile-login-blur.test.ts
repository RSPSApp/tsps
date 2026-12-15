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
        assert.equal(loginState.username, "player", "the typed value is still saved on unexpected blur");
    } finally {
        for (const [index, name] of ["window", "document"].entries()) {
            const descriptor = originals[index];
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else delete (globalThis as any)[name];
        }
        dom.window.close();
    }
});

async function createMobileLoginHost(loginState: Record<string, any>) {
    const handlers = await import("../render/render/handlers");
    const mobileLogin = await import("../render/render/mobileLogin");
    const host: Record<string, any> = {
        osrsClient: {
            loginState,
            isOnLoginScreen: () => true,
        },
        mobileLoginInputFocused: false,
        mobileLoginKeyboardOpen: false,
        allowMobileLoginInputBlur: false,
        shouldUseMobileLoginInput: () => loginState.useInput !== false,
        updateMobileLoginViewportBaseline: () => {},
        isMobileLoginKeyboardOpen: () => false,
        ensureMobileLoginInput: () => mobileLogin.ensureMobileLoginInput(host as any),
        syncMobileLoginInput: (focus: boolean) => mobileLogin.syncMobileLoginInput(host as any, focus),
        getActiveLoginFieldValue: () =>
            loginState.currentLoginField === 0 ? loginState.username : loginState.password,
        syncMobileLoginInputPosition: () => {},
        onMobileLoginInput: (event: Event) => handlers.onMobileLoginInput(host as any, event),
        onMobileLoginInputFocus: () => handlers.onMobileLoginInputFocus(host as any),
        onMobileLoginInputBlur: () => handlers.onMobileLoginInputBlur(host as any),
    };
    return { host, mobileLogin };
}

test("a client-started blur after tapping Login keeps the typed password", async () => {
    const dom = new JSDOM("<!doctype html><body></body>", {
        url: "http://localhost/?mobile=1",
        pretendToBeVisual: true,
    });
    const originals = ["window", "document"].map((name) =>
        Object.getOwnPropertyDescriptor(globalThis, name),
    );
    Object.assign(globalThis, { window: dom.window, document: dom.window.document });
    try {
        const loginState = {
            extension: undefined,
            currentLoginField: 1,
            username: "playerone",
            password: "",
            useInput: true,
            savePersistedLoginState: () => {},
        };
        const { host, mobileLogin } = await createMobileLoginHost(loginState);
        const { requestMobileLoginKeyboard, syncMobileLoginInput } = mobileLogin;

        requestMobileLoginKeyboard(host as any, 1);
        const input = host.mobileLoginInput as HTMLInputElement;
        assert.equal(document.activeElement, input);
        input.value = "secret";
        input.dispatchEvent(new dom.window.Event("input"));
        assert.equal(loginState.password, "secret");

        // Tapping Login clears virtualKeyboardVisible, then the frame sync clears and blurs
        // the hidden field before sendLoginRequest reads the login state.
        loginState.useInput = false;
        syncMobileLoginInput(host as any, false);
        assert.equal(loginState.password, "secret", "the own blur must not save the cleared input");
    } finally {
        for (const [index, name] of ["window", "document"].entries()) {
            const descriptor = originals[index];
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else delete (globalThis as any)[name];
        }
        dom.window.close();
    }
});

test("switching to the password field while the hidden input is focused keeps the old password", async () => {
    const dom = new JSDOM("<!doctype html><body></body>", {
        url: "http://localhost/?mobile=1",
        pretendToBeVisual: true,
    });
    const originals = ["window", "document"].map((name) =>
        Object.getOwnPropertyDescriptor(globalThis, name),
    );
    Object.assign(globalThis, { window: dom.window, document: dom.window.document });
    try {
        const loginState = {
            extension: undefined,
            currentLoginField: 0,
            username: "playerone",
            password: "secret",
            virtualKeyboardVisible: true,
            savePersistedLoginState: () => {},
        };
        const { host, mobileLogin } = await createMobileLoginHost(loginState);
        const { requestMobileLoginKeyboard } = mobileLogin;

        requestMobileLoginKeyboard(host as any, 0);
        const input = host.mobileLoginInput as HTMLInputElement;
        assert.equal(document.activeElement, input);
        assert.equal(input.value, "playerone");

        loginState.virtualKeyboardVisible = false; // keyboard hidden without blurring the input
        requestMobileLoginKeyboard(host as any, 1);

        assert.equal(loginState.password, "secret", "the username must not overwrite the password");
        assert.equal(input.value, "secret");
        assert.equal(input.type, "password");
    } finally {
        for (const [index, name] of ["window", "document"].entries()) {
            const descriptor = originals[index];
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else delete (globalThis as any)[name];
        }
        dom.window.close();
    }
});
