import type { KeyEvent } from "@runelite/awt/KeyEvent";

/** RuneLite's `KeyListener`, for `keyManager.registerKeyListener()`. Every method may be left out. */
export interface KeyListener {
    /** A character, also one that `keyPressed` consumed the key of. */
    keyTyped?(event: KeyEvent): void;
    /** A key goes down, and again while it is held. `event.consume()` keeps it from the game. */
    keyPressed?(event: KeyEvent): void;
    keyReleased?(event: KeyEvent): void;
    /** False, as without it: no keys at the login screen. */
    isEnabledOnLoginScreen?(): boolean;
    /** The game lost the keyboard: a key that is held now is never released. */
    focusLost?(): void;
}
