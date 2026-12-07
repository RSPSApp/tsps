import assert from "node:assert/strict";
import { test } from "node:test";

import {
    CHATBOX_TAB_UIDS,
    keyboardTapKindAt,
    pendingKeyboardTapFor,
} from "../game/chat/keyboardTap";

const uid = (group: number, child: number) => (group << 16) | child;
const probe = (shows: ReadonlySet<number>) => ({
    widgetShowsKeyboard: (widget: any) => shows.has(widget?.uid),
});

test("a keyboard-button tap while the keyboard is open does not keep the click", () => {
    assert.equal(pendingKeyboardTapFor("button", true), undefined,
        "the frame's toggle must close it, not the click reopen it");
    assert.equal(pendingKeyboardTapFor("button", false), "button");
    assert.equal(pendingKeyboardTapFor("chat", true), "chat");
    assert.equal(pendingKeyboardTapFor("menu", true), "menu",
        "a menu row decides for itself, including Hide keyboard");
});

test("chat tabs switch instead of opening the keyboard", () => {
    // The tab's op handler reaches mobile_keyboardshow behind a conditional prompt branch (script
    // 175 -> 548 -> 1983 -> 1838), so the probe reports it as a keyboard button. A tab tap must
    // still be left to the tab's own op.
    for (const child of [4, 7, 11, 15, 19, 23, 27]) {
        const tab = { uid: uid(162, child) };
        assert.equal(
            keyboardTapKindAt([tab], probe(new Set([tab.uid])), () => false),
            undefined,
            `tab 162:${child}`,
        );
        assert.equal(CHATBOX_TAB_UIDS.has(tab.uid), true);
    }

    assert.equal(
        keyboardTapKindAt([{ uid: uid(162, 57) }], probe(new Set([uid(162, 57)])), () => false),
        "button",
        "the chatbox keyboard button still opens it",
    );
    assert.equal(
        keyboardTapKindAt([{ uid: uid(162, 44) }], probe(new Set()), () => false),
        "chat",
        "the input line still opens chat",
    );
    assert.equal(
        keyboardTapKindAt(
            [{ uid: uid(162, 4) }, { uid: uid(162, 44) }],
            probe(new Set([uid(162, 4)])),
            () => false,
        ),
        "chat",
        "a tab does not shadow the input line behind it",
    );
    assert.equal(
        keyboardTapKindAt(
            [{ uid: uid(162, 4) }],
            probe(new Set([uid(162, 4)])),
            (hidden) => hidden === uid(162, 4),
        ),
        undefined,
        "a hidden tab is skipped",
    );
});
