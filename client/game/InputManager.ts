import { HapticEvent, haptic, setHapticTouchSource } from "./input/Haptics";
import { vec2 } from "gl-matrix";

import { TouchInputAdapter } from "./input/TouchInputAdapter";
import type { TouchPressMenu } from "./input/TouchPressMenu";
import type { TouchItemDrag } from "./input/TouchGestureRecognizer";
import { ClientState } from "./ClientState";
import { afkLogoutMinutes, minimenuLongPressMs } from "./settings/allSettingsClient";

/**
 * OSRS internal key code mapping table.
 * Maps Java/DOM keyCode to OSRS internal codes.
 * Index = DOM keyCode, Value = OSRS internal code (-1 = unmapped)
 */
// prettier-ignore
const OSRS_KEY_MAP: number[] = [
    -1, -1, -1, -1, -1, -1, -1, -1, 85, 80, 84, -1, 91, 84, -1, -1, // 0-15 (8=backspace->85, 9=tab->80, 10=enter->84, 13=enter->84)
    81, 82, 86, -1, -1, -1, -1, -1, -1, -1, -1, 13, -1, -1, -1, -1, // 16-31 (16=shift->81, 17=ctrl->82, 18=alt->86, 27=escape->13)
    83, 104, 105, 103, 102, 96, 98, 97, 99, -1, -1, -1, -1, -1, -1, -1, // 32-47 (32=space->83, 33=pgup->104, 34=pgdn->105, 35=end->103, 36=home->102, 37=left->96, 38=up->98, 39=right->97, 40=down->99)
    25, 16, 17, 18, 19, 20, 21, 22, 23, 24, -1, -1, -1, -1, -1, -1, // 48-63 (48-57 = digits 0-9 -> 25, 16-24)
    -1, 48, 68, 66, 50, 34, 51, 52, 53, 39, 54, 55, 56, 70, 69, 40, // 64-79 (65-90 = A-Z letters)
    41, 32, 35, 49, 36, 38, 67, 33, 65, 37, 64, -1, -1, -1, -1, -1, // 80-95
    228, 231, 227, 233, 224, 219, 225, 230, 226, 232, 89, 87, -1, 88, 229, 90, // 96-111 (numpad)
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, -1, -1, -1, 101, // 112-127 (F1-F12 -> 1-12, 127=delete->101)
];

/**
 * Convert DOM keyCode to OSRS internal key code.
 */
function toOsrsKeyCode(domKeyCode: number): number {
    if (domKeyCode >= 0 && domKeyCode < OSRS_KEY_MAP.length) {
        return OSRS_KEY_MAP[domKeyCode];
    }
    return -1;
}

/** Finger travel equivalent to one mouse-wheel notch (CSS px). */
const PINCH_PX_PER_WHEEL_NOTCH = 20;
/** A mouse wheel notch's deltaY (pixel mode). */
/** The wheel delta browsers report for one notch. */
export const WHEEL_NOTCH_DELTA = 100;

/** A wheel delta as whole notches, the unit OSRS scripts and scroll lists count in (at least one). */
export function wheelNotches(delta: number): number {
    if (delta === 0) return 0;
    return Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / WHEEL_NOTCH_DELTA));
}

/** Wheel events further apart than this, or turning the other way, start a new gesture. */
export const WHEEL_GESTURE_GAP_MS = 200;

/**
 * Turns browser wheel events into whole notches, the unit the native client scrolls in.
 *
 * A mouse wheel reports about 100 per notch on Windows and a few pixels per notch on macOS; a
 * trackpad reports a stream of small pixel deltas, many per frame. Counting every frame that
 * had any movement as a notch made a trackpad scroll a list several rows per frame.
 *
 * A wheel's clicks are told from a pixel stream per event (see discreteWheelNotches) and count
 * as they come, however small their delta and however fast the spin. For a pixel stream the
 * travel of one gesture is added up: its first event is a notch at once, and each further 100
 * of travel is another.
 */
export class WheelNotchCounter {
    private travel = 0;
    private emitted = 0;
    private lastEventMs = Number.NEGATIVE_INFINITY;

    /** The whole notches (signed) a wheel event adds. */
    addEvent(event: WheelEventDeltas, timeMs: number): number {
        const clicks = discreteWheelNotches(event);
        if (clicks === undefined) return this.add(event.deltaY, timeMs);
        this.reset();
        return clicks;
    }

    /** The whole notches (signed) this much pixel travel adds. */
    add(deltaY: number, timeMs: number): number {
        if (!deltaY || !Number.isFinite(deltaY)) return 0;
        const sign = Math.sign(deltaY);
        if (timeMs - this.lastEventMs > WHEEL_GESTURE_GAP_MS || sign !== Math.sign(this.travel)) {
            this.travel = 0;
            this.emitted = 0;
        }
        this.lastEventMs = timeMs;
        this.travel += deltaY;
        // Half a unit of slack: wheels report 100.0002 and the like.
        const due = Math.max(1, Math.ceil((Math.abs(this.travel) - 0.5) / WHEEL_NOTCH_DELTA));
        const notches = due - this.emitted;
        this.emitted = due;
        return notches === 0 ? 0 : notches * sign;
    }

    reset(): void {
        this.travel = 0;
        this.emitted = 0;
        this.lastEventMs = Number.NEGATIVE_INFINITY;
    }
}

export interface WheelEventDeltas {
    deltaY: number;
    /** 0 pixels, 1 lines, 2 pages. */
    deltaMode?: number;
    /** The legacy value Chrome and Safari still send: 120 per wheel click, upwards positive. */
    wheelDeltaY?: number;
}

/** The lines a wheel click scrolls by default where the browser reports lines (Firefox). */
const LINES_PER_WHEEL_CLICK = 3;
const LEGACY_WHEEL_CLICK = 120;

/**
 * The clicks (signed, down positive) of an event that comes from a wheel with detents, or
 * undefined for a pixel stream (a trackpad or a free-spinning wheel).
 *
 * - Lines or pages: a wheel; three lines a click, a page one.
 * - Pixels with a legacy delta that is a whole number of 120s: Chrome and Safari send that for a
 *   wheel click whatever the pixel delta (about 100 on Windows, a few on macOS). A trackpad's
 *   legacy delta is three times its pixels, which is left to the pixel count even when it
 *   happens to land on 120.
 */
export function discreteWheelNotches(event: WheelEventDeltas): number | undefined {
    const { deltaY } = event;
    if (!deltaY || !Number.isFinite(deltaY)) return undefined;
    const sign = Math.sign(deltaY);
    if (event.deltaMode === 1) return sign * Math.max(1, Math.round(Math.abs(deltaY) / LINES_PER_WHEEL_CLICK));
    if (event.deltaMode === 2) return sign * Math.max(1, Math.round(Math.abs(deltaY)));
    const legacy = Math.abs(event.wheelDeltaY ?? 0);
    if (legacy === 0 || legacy % LEGACY_WHEEL_CLICK !== 0 || legacy === Math.abs(deltaY) * 3) return undefined;
    return sign * (legacy / LEGACY_WHEEL_CLICK);
}

/**
 * The whole notches the wheel turned this frame. An input source without a counter (a test
 * double) falls back to one notch per 100 of delta, at least one.
 */
export function inputWheelNotches(input: { wheelDeltaY: number; wheelNotchesY?: number }): number {
    return typeof input.wheelNotchesY === "number" ? input.wheelNotchesY : wheelNotches(input.wheelDeltaY);
}

/**
 * Forced-landscape portrait mode (useSafariLandscapeLock) rotates the root 90deg clockwise.
 * getBoundingClientRect then returns swapped (rotated) dimensions.
 */
export function isIosLandscapeRotated(): boolean {
    const root = typeof document !== "undefined" ? document.documentElement : undefined;
    return (
        root?.dataset?.iosSafariForceLandscape === "1" &&
        root?.dataset?.iosSafariForceLandscapeRotated === "1"
    );
}

/** `clamp: false` keeps a position past the canvas edge, for drags that go on outside it. */
export function getMousePos(container: HTMLElement, event: MouseEvent | Touch, clamp = true): vec2 {
    const rect = container.getBoundingClientRect();

    // When rotated, use clientWidth/clientHeight for the unrotated layout dimensions.
    const isIosRotated = isIosLandscapeRotated();

    // Use getBoundingClientRect dimensions for baseW/baseH so that viewport-space
    // coordinates (event.clientX - rect.left) are correctly scaled to canvas buffer
    // coordinates. getBoundingClientRect includes CSS zoom, while clientWidth does not —
    // mixing the two produces a coordinate that is off by the zoom factor.
    // Exception: iOS forced-landscape, where the rect is rotated so clientWidth gives
    // the unrotated dimension we need for the rotation remapping below.
    const baseW = isIosRotated
        ? container.clientWidth || container.offsetWidth || rect.width
        : rect.width > 0
          ? rect.width
          : container.clientWidth || container.offsetWidth;
    const baseH = isIosRotated
        ? container.clientHeight || container.offsetHeight || rect.height
        : rect.height > 0
          ? rect.height
          : container.clientHeight || container.offsetHeight;

    let cssX = event.clientX - rect.left;
    let cssY = event.clientY - rect.top;

    if (isIosRotated) {
        // Inverse of: local -> screen, rotate +90deg around center.
        // screenX = localH - localY
        // screenY = localX
        // => localX = screenY
        // => localY = localH - screenX
        const rotatedX = cssY;
        const rotatedY = baseH - cssX;
        cssX = rotatedX;
        cssY = rotatedY;
    }

    if (clamp) {
        cssX = Math.max(0, Math.min(baseW, cssX));
        cssY = Math.max(0, Math.min(baseH, cssY));
    }

    // Scale from CSS coordinates to canvas internal coordinates
    // This handles cases where canvas is CSS-scaled (displayed size != internal resolution)
    const canvas = container as HTMLCanvasElement;
    const scaleX = canvas.width && baseW ? canvas.width / baseW : 1;
    const scaleY = canvas.height && baseH ? canvas.height / baseH : 1;
    const x = Math.floor(cssX * scaleX);
    const y = Math.floor(cssY * scaleY);
    return [x, y];
}

export function getAxisDeadzone(axis: number, zone: number): number {
    if (Math.abs(axis) < zone) {
        return 0;
    } else if (axis < 0) {
        return axis + zone;
    } else {
        return axis - zone;
    }
}

/**
 * Click modes:
 * - 0: No click / released
 * - 1: Left mouse button
 * - 2: Right mouse button
 */
export const ClickMode = {
    NONE: 0,
    LEFT: 1,
    RIGHT: 2,
} as const;

/** A key for the widgets' onKey handlers. */
export type KeyEvent = {
    keyTyped: number;
    keyPressed: number;
    code: string;
    /** Skips the chatbox's own typing listener (see KeyRemapper). */
    chatBlocked?: true;
    /** Reaches nothing but the text being typed (see MobileChatKeyboard). */
    textOnly?: boolean;
    /** Stands for the keys of an edit, which are worked out one by one as the game takes them. */
    edit?: () => Iterable<KeyEvent>;
};

export interface InputKeyHandler {
    /** `left` is "key" when a plugin consumed the character it types. */
    onKeyDown?(event: KeyboardEvent, left?: KeyLeft): boolean;
    /** A plugin consumed the key, but not the character it types. */
    onCharacter?(event: KeyboardEvent): boolean;
    onKeyUp?(event: KeyboardEvent): boolean;
}

/**
 * Rewrites keys before filters, handlers or the game see them (RuneLite's Key Remapping
 * listener). Each method returns the key to use instead, null to drop it, or undefined to keep it.
 */
export interface KeyRemapper {
    remapKeyDown(event: KeyboardEvent): KeyboardEvent | null | undefined;
    remapKeyUp(event: KeyboardEvent): KeyboardEvent | null | undefined;
    /** Checked before each key is remapped: while true, it doesn't reach the chatbox's typing. */
    isChatInputBlocked(): boolean;
    /** The frame's queued keys have reached the game and are about to be cleared. */
    keysProcessed?(): void;
}

/** What is left of a key press for the client: see `InputManager.offerKey`. */
export type KeyLeft = "all" | "key" | "character" | "nothing";

/** RuneLite plugins' input listeners, as far as an input filter doesn't serve them. */
export interface PluginInput {
    keyDown(event: KeyboardEvent): KeyLeft;
    /** True when a listener consumed it. */
    keyUp(event: KeyboardEvent): boolean;
    /** The game lost the keyboard. */
    focusLost(): void;
    /** The mouse came over the game or left it. */
    mouseCrossed(entered: boolean, event: MouseEvent): void;
}

export interface InputMouseHandler {
    onMouseDown?(event: MouseEvent): void;
    onMouseMove?(event: MouseEvent): void;
}

/**
 * OSRS-parity input manager.
 *
 * Mouse state:
 * - mouseX, mouseY: Current mouse position
 * - clickMode1: Raw click mode, set on press, cleared each frame (transferred to clickMode3)
 * - clickMode2: Held mode, persists while button held, 0 when released
 * - clickMode3: Frame-synchronized click (single-frame pulse from clickMode1)
 * - clickX, clickY: Raw click position (transferred to saveClickX/Y)
 * - saveClickX, saveClickY: Frame-synchronized click position
 * - mouseWheelDown: Middle button held
 * - mouseWheelX, mouseWheelY: Middle button drag origin
 * - idleTime: Frames since last input (for AFK detection)
 * - clickTime: Timestamp of last click
 *
 * Keyboard state:
 * - keyArray[128]: Key states (1=pressed, 0=released)
 * - charQueue: Queue of typed characters
 */
/**
 * UI frames a tap keeps its pointer position after the finger lifts: long enough for the press,
 * the release and a menu the tap opens to be handled where it landed. The mobile client clears
 * its active touch position on the input pass after the release in the same way.
 */
export const TOUCH_HOVER_RELEASE_FRAMES = 4;

export class InputManager {
    private static readonly SYNTHETIC_MOUSE_SUPPRESS_MS = 700;

    element?: HTMLElement;

    // When true, double-click may request Pointer Lock (hides cursor).
    enablePointerLock: boolean = false;
    private readonly keyHandlers = new Set<InputKeyHandler>();
    private readonly mouseHandlers = new Set<InputMouseHandler>();
    private readonly inputFilters = new Set<(type: string, event: MouseEvent | KeyboardEvent) => boolean>();

    addInputFilter(filter: (type: string, event: MouseEvent | KeyboardEvent) => boolean): () => void {
        this.inputFilters.add(filter);
        return () => { this.inputFilters.delete(filter); };
    }

    pluginInput?: PluginInput;
    /** The presses of which plugins consumed either the key or its character. */
    private readonly partlyConsumed = new WeakMap<KeyboardEvent, KeyLeft>();

    /**
     * Gives plugins a key press before the client's hotkeys, Key Remapping and the game. The game still
     * hears of Shift, and that the player isn't idle.
     */
    offerKey(event: KeyboardEvent): KeyLeft {
        if (!this.pluginInput || event.target !== this.element) return "all";
        const left = this.pluginInput.keyDown(event);
        if (left === "nothing") {
            this.setShiftHeld(event.shiftKey === true || event.keyCode === 16);
            event.preventDefault();
            this.noteActivity();
            this.lastKeyTimeMs = this.lastInputTimeMs;
        } else if (left !== "all") {
            this.partlyConsumed.set(event, left);
        }
        return left;
    }

    private filterInput(type: string, event: MouseEvent | KeyboardEvent): boolean {
        for (const filter of this.inputFilters) if (filter(type, event)) return true;
        return false;
    }
    private interactionPointerOverride?: { x: number; y: number; widgets: boolean };
    private contextMenuAnchorOverride?: { x: number; y: number };

    // === OSRS Mouse State ===

    /** Current mouse X position */
    mouseX: number = -1;
    /** Current mouse Y position */
    mouseY: number = -1;

    /** Raw click mode, set on mousedown, cleared per frame to clickMode3 */
    clickMode1: number = ClickMode.NONE;
    /** Held mode, persists while button held, 0 on release */
    clickMode2: number = ClickMode.NONE;
    /** Frame-synchronized click mode (single-frame pulse) */
    clickMode3: number = ClickMode.NONE;

    /** Raw click X position */
    clickX: number = -1;
    /** Raw click Y position */
    clickY: number = -1;
    /** Frame-synchronized click X position */
    saveClickX: number = -1;
    /** Frame-synchronized click Y position */
    saveClickY: number = -1;
    /** The middle button turns the camera (mousecam, from varbit 4134 being 0). */
    mouseCamEnabled: boolean = true;
    /** Middle mouse click X position for the current frame */
    middleClickX: number = -1;
    /** Middle mouse click Y position for the current frame */
    middleClickY: number = -1;
    /** Monotonic middle-click pulse sequence */
    middleClickSequence: number = 0;

    /** Middle mouse button held */
    mouseWheelDown: boolean = false;
    /** Middle mouse drag start X */
    mouseWheelX: number = -1;
    /** Middle mouse drag start Y */
    mouseWheelY: number = -1;
    /**
     * The right button turns the camera when dragged (Camera plugin, off by default). A right
     * press is held back until it either moves past RIGHT_DRAG_THRESHOLD, which turns the camera
     * like a middle drag, or is released, which then plays the press as the usual right-click.
     */
    get rightDragCamera(): boolean {
        return this._rightDragCamera;
    }
    set rightDragCamera(enabled: boolean) {
        this._rightDragCamera = enabled;
        // Turned off mid-press: the held-back press and any drag end here, not on a later move.
        if (!enabled) this.cancelRightGesture();
    }
    private _rightDragCamera = false;
    /** A held-back right press: where it went down and the event for the mouse handlers. */
    private pendingRightPress?: { x: number; y: number; event: MouseEvent };
    /** The current camera drag is the right button's, not the middle's. */
    private rightCameraDragging = false;
    /** Per-frame accumulated middle-mouse drag delta for camera rotation. */
    private _cameraDragDeltaX: number = 0;
    private _cameraDragDeltaY: number = 0;

    /** Frames since last user input */
    idleTime: number = 0;
    /** Timestamp of last click */
    clickTime: number = 0;
    /** Monotonic timestamp of the last key press, in ms (RuneLite's keyboard idle ticks). */
    private lastKeyTimeMs: number =
        typeof performance !== "undefined" ? performance.now() : Date.now();

    /**
     * Monotonic timestamp of last user input (mouse/key/touch/wheel), in ms.
     * Used for CS2 `idletimer_get` (opcode 3328) which is based on real time, not frame count.
     */
    private lastInputTimeMs: number =
        typeof performance !== "undefined" ? performance.now() : Date.now();
    /** Device option 23. 5 minutes until the AFK logout row says otherwise. */
    private idleLogoutMs = 300_000;
    /** When the logout was requested, so a later frame does not ask again until new input. */
    private idleLogoutAtMs = -1;
    /** After a refusal, wait out the combat hold before asking again. */
    private idleLogoutRetryAtMs = 0;
    /** Fired once when the idle window reaches zero. */
    onIdleLogout?: () => void;

    /** Accumulated wheel delta for current frame */
    wheelDeltaY: number = 0;
    private readonly wheelNotchCounter = new WheelNotchCounter();
    private countedWheelNotches = 0;
    /** The wheelDeltaY the counted notches belong to. */
    private countedWheelDeltaY = 0;

    /**
     * The whole wheel notches of this frame (see WheelNotchCounter); cleared with the wheel. A
     * wheelDeltaY set from outside the wheel events counts one notch per 100, at least one.
     */
    get wheelNotchesY(): number {
        return this.wheelDeltaY === this.countedWheelDeltaY ? this.countedWheelNotches : wheelNotches(this.wheelDeltaY);
    }
    /** Continuous wheel/pinch delta accepted by viewport zoom, after foreground UI ownership. */
    viewportWheelDeltaY: number = 0;
    wheelCamDeltaX: number = 0;
    wheelCamDeltaY: number = 0;

    // === Pinch-to-zoom state ===
    /** Whether a pinch gesture is active (2 fingers on screen) */
    private isPinching: boolean = false;
    /** Initial distance between two touch points when pinch started */
    private pinchStartDistance: number = 0;
    /** Last known distance between two touch points */
    private lastPinchDistance: number = 0;
    /** Center point of pinch gesture */
    private pinchCenterX: number = 0;
    private pinchCenterY: number = 0;
    /** Continuous pinch wheel units this frame; positive zooms out. */
    pinchZoomDelta: number = 0;
    private pinchWheelDeltaY: number = 0;
    private pinchZoomRemainder: number = 0;
    /** Finger travel (CSS px, + = pinch in) not yet turned into wheel notches. */
    private pinchNotchRemainder: number = 0;

    // === Touch scroll state (for mobile lists) ===
    /** Previous touch Y position for scroll velocity calculation */
    private prevTouchY: number = -1;
    /** Previous touch timestamp for velocity calculation */
    private prevTouchTime: number = 0;
    /** Touch scroll velocity Y (pixels/frame) */
    touchScrollVelocityY: number = 0;
    /** Whether touch scrolling is active */
    isTouchScrolling: boolean = false;
    /** Timestamp of the most recent touch interaction (used to suppress synthetic mouse events). */
    private lastTouchInputTimeMs: number = -1;

    /** One-finger gesture → click / camera mapping (pinch stays in this class). */
    private readonly touchAdapter: TouchInputAdapter = new TouchInputAdapter(this);
    /**
     * After a touch tap, keep clickMode2 LEFT for one full UI frame so widgets
     * see down (clickMode3) then up (clickMode2 LEFT → NONE), matching mouse clicks.
     */
    private touchTapReleaseAfterFrames: number = 0;
    private touchWidgetDragging = false;
    /** The last touch press came from a finger that had already moved: a drag, never a click. */
    touchPressMoved: boolean = false;
    /**
     * This gesture may open the soft keyboard, so its default is kept: Safari 27 only opens the
     * keyboard from the tap's click, and cancelling the touch suppresses that click.
     */
    private keyboardClickPending = false;

    // === Keyboard State ===

    /** Key states array (indexed by char code, 1=pressed 0=released) */
    keyArray: number[] = new Array(128).fill(0);
    /** Character queue for typed input */
    private charQueue: number[] = new Array(128).fill(0);
    /** Read index for charQueue circular buffer */
    private readIndex: number = 0;
    /** Write index for charQueue circular buffer */
    private writeIndex: number = 0;

    /** Map of held keys by code (for camera controls etc) */
    keys: Map<string, boolean> = new Map();
    /** Key events queued this frame (for widget onKey handlers). */
    keyEvents: KeyEvent[] = [];
    /** At most one: WASD camera's (All Settings > Controls). */
    keyRemapper?: KeyRemapper;
    /** While this says so, characters go to nothing that is typed in: they move the free camera. */
    isTypingOff?: () => boolean;
    /**
     * The Key Remapping plugin's, used in place of `keyRemapper` while it is on. Keys pressed on the
     * game are remapped before the side-panel hotkeys see them (onRemappedHotkey).
     */
    keyRemapping?: KeyRemapper;
    /** The F-key and Esc hotkeys, for a key Key Remapping let through; true when they took it. */
    onRemappedHotkey?: (event: KeyboardEvent) => boolean;
    /** The game has handled the frame's keys, and they are cleared. */
    onKeysProcessed?: () => void;
    /** OSRS key codes pressed this frame, for widget key-down listeners (if_setonkeydown). */
    keyDownCodes: number[] = [];
    /** OSRS key codes released this frame, for widget key-up listeners (if_setonkeyup). */
    keyUpCodes: number[] = [];
    /** Shift key state (also OSRS keybind 81, ClientState.isShiftPressed; see setShiftHeld) */
    shiftDown: boolean = false;
    /** Shift went down or up: menus that follow it (shift-click drop) must be rebuilt. */
    onShiftChanged?: () => void;

    // === OSRS Internal Key State (for CS2 KEYHELD/KEYPRESSED opcodes) ===

    /** Key states by OSRS internal key code (1=held, 0=released) */
    osrsKeyState: number[] = new Array(256).fill(0);
    /** Keys pressed this frame by OSRS internal code (for wasKeyPressed) */
    osrsKeyPressedThisFrame: Set<number> = new Set();

    // === Touch/Pointer State ===
    isTouch: boolean = false;

    /**
     * Reports whether this gesture starts on something draggable (canvas coordinates), and whether
     * it drags at once, once the finger moves, or after a short hold (in a scrolling list).
     */
    onCanvasTouchStart?: (x: number, y: number) => TouchItemDrag;
    /** A long press, before its right-click is queued for the next UI frame. */
    onCanvasTouchLongPress?: (x: number, y: number) => void;
    /** A stationary tap inside the real touchend event, where iOS permits keyboard focus. */
    onCanvasTouchTap?: (x: number, y: number) => void;
    /**
     * True while something anchored at the pointer still needs it after a tap (an open menu
     * closes when the pointer leaves it). Set by the client.
     */
    keepsTouchHover?: () => boolean;
    /** What the finger landed on, for the menu a long press opens (TouchPressMenu). */
    touchPressMenu?: TouchPressMenu;
    /** UI frames until a lifted tap stops hovering where it landed; 0 when none is pending. */
    private touchHoverReleaseAfterFrames = 0;
    /**
     * True when the gesture starting here can open the soft keyboard. Its touch default is kept
     * so the browser delivers the compatibility click that Safari 27 requires for keyboard focus.
     */
    onCanvasTapKeepsDefault?: (x: number, y: number) => boolean;
    /** The compatibility click of a keyboard tap (canvas coordinates), before any frame runs. */
    onCanvasTapClick?: (x: number, y: number) => void;
    onCanvasTouchCancel?: () => void;

    /** The widgets under the last left press, as they were before any script answered it. */
    pressWidgetHits?: readonly { uid?: number; type?: number; noClickThrough?: boolean }[];

    // === Delta tracking for camera ===
    lastMouseX: number = -1;
    lastMouseY: number = -1;
    deltaMouseX: number = 0;
    deltaMouseY: number = 0;

    // === Gamepad ===
    gamepadIndex?: number;

    // === Legacy compatibility (for gradual migration) ===
    /** @deprecated Use saveClickX/saveClickY with clickMode3 */
    get leftClickX(): number {
        if (this.clickMode3 !== ClickMode.LEFT) return -1;
        return this.interactionPointerOverride?.x ?? this.saveClickX;
    }
    /** @deprecated Use saveClickX/saveClickY with clickMode3 */
    get leftClickY(): number {
        if (this.clickMode3 !== ClickMode.LEFT) return -1;
        return this.interactionPointerOverride?.y ?? this.saveClickY;
    }
    /** @deprecated Use saveClickX/saveClickY with clickMode3 */
    get pickX(): number {
        if (this.clickMode3 !== ClickMode.RIGHT) return -1;
        return this.interactionPointerOverride?.x ?? this.saveClickX;
    }
    /** @deprecated Use saveClickX/saveClickY with clickMode3 */
    get pickY(): number {
        if (this.clickMode3 !== ClickMode.RIGHT) return -1;
        return this.interactionPointerOverride?.y ?? this.saveClickY;
    }
    /** @deprecated Use mouseWheelX/Y with isDragging check */
    get dragX(): number {
        return this.clickMode2 === ClickMode.LEFT ? this.mouseWheelX : -1;
    }
    /** @deprecated Use mouseWheelX/Y with isDragging check */
    get dragY(): number {
        return this.clickMode2 === ClickMode.LEFT ? this.mouseWheelY : -1;
    }
    /** @deprecated Use mouseWheelX/Y with isCameraDragging check */
    get middleDragX(): number {
        return this.mouseWheelDown ? this.mouseWheelX : -1;
    }
    /** @deprecated Use mouseWheelX/Y with isCameraDragging check */
    get middleDragY(): number {
        return this.mouseWheelDown ? this.mouseWheelY : -1;
    }

    init(element: HTMLElement) {
        setHapticTouchSource(() => this.isTouch);
        if (this.element) {
            this.cleanUp();
        }
        this.element = element;

        window.addEventListener("gamepadconnected", this.onGamepadConnected);
        window.addEventListener("gamepaddisconnected", this.onGamepadDisconnected);

        element.addEventListener("dblclick", this.onDoubleClick);
        element.addEventListener("keydown", this.onKeyDown);
        element.addEventListener("keyup", this.onKeyUp);
        element.addEventListener("mousedown", this.onMouseDown);
        element.addEventListener("mousemove", this.onMouseMove);
        element.addEventListener("mouseup", this.onMouseUp);
        element.addEventListener("mouseenter", this.onMouseEnter);
        element.addEventListener("mouseleave", this.onMouseLeave);
        const nonPassive: AddEventListenerOptions = { passive: false };
        element.addEventListener("wheel", this.onWheel, nonPassive);
        element.addEventListener("touchstart", this.onTouchStart, nonPassive);
        element.addEventListener("touchmove", this.onTouchMove, nonPassive);
        element.addEventListener("touchend", this.onTouchEnd, nonPassive);
        element.addEventListener("touchcancel", this.onTouchCancel, nonPassive);
        element.addEventListener("contextmenu", this.onContextMenu);
        element.addEventListener("focusout", this.onFocusOut);
        element.addEventListener("click", this.onClick);
    }

    cleanUp() {
        if (!this.element) return;

        window.removeEventListener("gamepadconnected", this.onGamepadConnected);
        window.removeEventListener("gamepaddisconnected", this.onGamepadDisconnected);

        this.element.removeEventListener("dblclick", this.onDoubleClick);
        this.element.removeEventListener("keydown", this.onKeyDown);
        this.element.removeEventListener("keyup", this.onKeyUp);
        this.element.removeEventListener("mousedown", this.onMouseDown);
        this.element.removeEventListener("mousemove", this.onMouseMove);
        this.element.removeEventListener("mouseup", this.onMouseUp);
        this.element.removeEventListener("mouseenter", this.onMouseEnter);
        this.element.removeEventListener("mouseleave", this.onMouseLeave);
        this.element.removeEventListener("wheel", this.onWheel);
        this.element.removeEventListener("touchstart", this.onTouchStart);
        this.element.removeEventListener("touchmove", this.onTouchMove);
        this.element.removeEventListener("touchend", this.onTouchEnd);
        this.element.removeEventListener("touchcancel", this.onTouchCancel);
        this.element.removeEventListener("contextmenu", this.onContextMenu);
        this.element.removeEventListener("focusout", this.onFocusOut);
        this.element.removeEventListener("click", this.onClick);
        this.cancelRightGesture();
        this.removeDocumentGrab();
        this.touchAdapter.destroy();

        this.element = undefined;
    }

    /**
     * When false, one-finger drag scrolls / cancels tap but does not orbit the camera.
     * Typically disabled on the login screen so world-select lists remain scrollable.
     */
    setTouchCameraOrbitEnabled(enabled: boolean): void {
        this.touchAdapter.setCameraOrbitEnabled(enabled);
    }

    // === Touch adapter sinks (called from TouchInputAdapter only) ===

    /** True while a finger is down that may still lift as a tap: not a drag, orbit or long press. */
    isTouchTapPending(): boolean {
        return this.touchAdapter.isTapPending();
    }

    /** A finger landed that may become a long press: the next frame records what is under it. */
    beginTouchPress(x: number, y: number): void {
        this.touchPressMenu = { x, y, held: false };
    }

    /** The touch became something else. A press whose hold is over stays for its right click. */
    dropTouchPress(): void {
        if (!this.touchPressMenu?.held) this.touchPressMenu = undefined;
    }

    applyTouchPointerMove(x: number, y: number): void {
        this.mouseX = x;
        this.mouseY = y;
    }

    applyTouchTap(x: number, y: number): void {
        this.onCanvasTouchTap?.(x, y);
        this.touchPressMoved = false;
        this.clickX = x;
        this.clickY = y;
        this.clickTime = Date.now();
        this.clickMode1 = ClickMode.LEFT;
        // Hold LEFT for one UI frame so onPointerDown/Up both fire (see onFrameEnd).
        this.clickMode2 = ClickMode.LEFT;
        this.touchTapReleaseAfterFrames = 1;
        this.touchHoverReleaseAfterFrames = TOUCH_HOVER_RELEASE_FRAMES;
        this.mouseX = x;
        this.mouseY = y;
    }

    beginTouchWidgetDrag(x: number, y: number): void {
        this.touchWidgetDragging = true;
        this.touchPressMoved = this.mouseX !== x || this.mouseY !== y;
        this.clickX = x;
        this.clickY = y;
        this.clickTime = Date.now();
        this.clickMode1 = ClickMode.LEFT;
        this.clickMode2 = ClickMode.LEFT;
        this.touchTapReleaseAfterFrames = 0;
    }

    endTouchWidgetDrag(): void {
        this.touchWidgetDragging = false;
        // A quick tap may begin and end between UI frames; preserve its press for one frame.
        if (this.clickMode1 === ClickMode.LEFT) this.touchTapReleaseAfterFrames = 1;
        else this.clickMode2 = ClickMode.NONE;
        // A tap on a draggable item ends here, not in applyTouchTap.
        this.touchHoverReleaseAfterFrames = TOUCH_HOVER_RELEASE_FRAMES;
    }

    applyTouchLongPress(x: number, y: number): void {
        this.onCanvasTouchLongPress?.(x, y);
        // A menu that is still open was pressed on itself, and stays as it is.
        if (this.keepsTouchHover?.()) this.touchPressMenu = undefined;
        else if (this.touchPressMenu) this.touchPressMenu.held = true;
        // The long-press opens the minimenu on the next UI frame.
        haptic(HapticEvent.MINIMENU_OPEN);
        this.clickX = x;
        this.clickY = y;
        this.clickTime = Date.now();
        this.clickMode1 = ClickMode.RIGHT;
        this.clickMode2 = ClickMode.RIGHT;
        this.mouseX = x;
        this.mouseY = y;
    }

    beginTouchCameraDrag(x: number, y: number): void {
        this.clickMode1 = ClickMode.NONE;
        this.clickMode2 = ClickMode.NONE;
        this.isTouchScrolling = false;
        this.touchScrollVelocityY = 0;
        this.prevTouchY = -1;
        this.mouseWheelDown = true;
        this.mouseWheelX = x;
        this.mouseWheelY = y;
        this.mouseX = x;
        this.mouseY = y;
    }

    addTouchCameraDragDelta(x: number, y: number, deltaX: number, deltaY: number): void {
        this._cameraDragDeltaX += deltaX;
        this._cameraDragDeltaY += deltaY;
        this.mouseWheelDragged(deltaX, -deltaY);
        this.mouseWheelX = x;
        this.mouseWheelY = y;
        this.mouseX = x;
        this.mouseY = y;
    }

    endTouchCameraDrag(): void {
        this.touchHoverReleaseAfterFrames = TOUCH_HOVER_RELEASE_FRAMES;
        this.mouseWheelDown = false;
        this._dragStartX = -1;
        this._dragStartY = -1;
    }

    applyTouchScrollSample(y: number, deltaY: number, deltaTimeMs: number): void {
        if (deltaTimeMs <= 0) return;
        this.isTouchScrolling = true;
        this.touchScrollVelocityY = (deltaY / deltaTimeMs) * 16;
        this.prevTouchY = y;
        this.prevTouchTime =
            typeof performance !== "undefined" ? performance.now() : Date.now();
    }

    cancelTouchGesture(): void {
        if (this.touchWidgetDragging) {
            this.onCanvasTouchCancel?.();
            this.clickMode1 = ClickMode.NONE;
            this.clickMode3 = ClickMode.NONE;
            this.touchWidgetDragging = false;
        }
        this.clickMode2 = ClickMode.NONE;
        this.mouseWheelDown = false;
        this._dragStartX = -1;
        this._dragStartY = -1;
        this.touchTapReleaseAfterFrames = 0;
    }

    // === OSRS-style helpers ===

    isShiftDown(): boolean {
        return this.shiftDown;
    }

    /**
     * Records Shift from every key and mouse event, before any filter or handler can consume the
     * event, so widget input and the menus (keybind 81) never disagree.
     */
    private setShiftHeld(down: boolean): void {
        this.shiftDown = down;
        if (ClientState.isShiftPressed() === down) return;
        ClientState.setKeybindState(81, down);
        this.onShiftChanged?.();
    }

    isKeyDown(key: string): boolean {
        return this.keys.has(key);
    }

    isKeyDownEvent(key: string): boolean {
        return !!this.keys.get(key);
    }

    /** Check if left mouse is currently held (OSRS: clickMode2 == 1) */
    isDragging(): boolean {
        return this.clickMode2 === ClickMode.LEFT;
    }

    /** Check if middle mouse is currently held for camera */
    isCameraDragging(): boolean {
        return this.mouseWheelDown;
    }

    isPointerLock(): boolean {
        return document.pointerLockElement === this.element;
    }

    addKeyHandler(handler: InputKeyHandler): () => void {
        this.keyHandlers.add(handler);
        return () => this.keyHandlers.delete(handler);
    }

    activeKeyRemapper(): KeyRemapper | undefined {
        return this.keyRemapping ?? this.keyRemapper;
    }

    /** This key's hotkeys wait until it is remapped: Key Remapping is on and the game has the key. */
    remapsBeforeHotkeys(event: KeyboardEvent): boolean {
        return this.keyRemapping !== undefined && event.target === this.element;
    }

    /** The key to process in place of `event`, or null when the remapper dropped it. */
    private remapKey(event: KeyboardEvent, down: boolean): KeyboardEvent | null {
        const remapper = this.activeKeyRemapper();
        if (!remapper) return event;
        const remapped = down ? remapper.remapKeyDown(event) : remapper.remapKeyUp(event);
        return remapped === undefined ? event : remapped;
    }

    addMouseHandler(handler: InputMouseHandler): () => void {
        this.mouseHandlers.add(handler);
        return () => this.mouseHandlers.delete(handler);
    }

    setInteractionPointerOverride(x: number, y: number, widgets = false): void {
        this.interactionPointerOverride = { x, y, widgets };
    }

    clearInteractionPointerOverride(): void {
        this.interactionPointerOverride = undefined;
    }

    hasInteractionPointerOverride(): boolean {
        return this.interactionPointerOverride !== undefined;
    }

    isWidgetInteractionPointer(): boolean {
        return this.interactionPointerOverride?.widgets === true;
    }

    setContextMenuAnchorOverride(x: number, y: number): void {
        this.contextMenuAnchorOverride = { x, y };
    }

    clearContextMenuAnchorOverride(): void {
        this.contextMenuAnchorOverride = undefined;
    }

    getContextMenuAnchor(fallbackX: number, fallbackY: number): { x: number; y: number } {
        return this.contextMenuAnchorOverride ?? { x: fallbackX, y: fallbackY };
    }

    getInteractionMouseX(): number {
        return this.interactionPointerOverride?.x ?? this.mouseX;
    }

    getInteractionMouseY(): number {
        return this.interactionPointerOverride?.y ?? this.mouseY;
    }

    releasePointerLock(): void {
        if (this.isPointerLock()) {
            document.exitPointerLock();
        }
    }

    isFocused(): boolean {
        return this.mouseX !== -1 && this.mouseY !== -1;
    }

    hasMovedMouse(): boolean {
        return this.lastMouseX !== this.mouseX || this.lastMouseY !== this.mouseY;
    }
    /** Flush all buffered key events and char queue (call when transitioning away from game) */
    flushInput(): void {
        this.readIndex = this.writeIndex;
        this.keyEvents.length = 0;
        this.keyDownCodes.length = 0;
        this.keyUpCodes.length = 0;
    }

    /** Queues an edit made on the mobile soft keyboard for widget onKey handlers. */
    enqueueEdit(edit: () => Iterable<KeyEvent>): void {
        this.keyEvents.push({ keyTyped: -1, keyPressed: 0, code: "Unidentified", edit });
        this.noteActivity();
        // Typed text (a paste, the mobile keyboard) is keyboard input.
        this.lastKeyTimeMs = this.lastInputTimeMs;
    }

    /** A key, click, wheel notch, or controller stick counts as activity. */
    noteActivity(): void {
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();
    }

    /** Combat (and anything else) can refuse once. Ask again after that hold while still idle. */
    noteIdleLogoutRefused(): void {
        this.idleLogoutAtMs = this.lastInputTimeMs - 1;
        this.idleLogoutRetryAtMs = this.nowMs() + 9_600;
    }

    /**
     * Inject an OSRS internal key press (Enter/Backspace/Escape/etc) for onKey handlers.
     * One-shot pulse — does not leave the key in a held state.
     */
    enqueueOsrsKeyPress(osrsKeyCode: number, code: string = "Unidentified"): void {
        const key = osrsKeyCode | 0;
        if (key < 0) return;
        this.keyEvents.push({
            keyTyped: key,
            keyPressed: 0,
            code,
        });
        if (key >= 0 && key < this.osrsKeyState.length) {
            this.osrsKeyPressedThisFrame.add(key);
        }
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();
        this.lastKeyTimeMs = this.lastInputTimeMs;
    }

    /** Read next character from queue (OSRS: readChar) */
    readChar(): number {
        if (this.writeIndex === this.readIndex) return -1;
        const char = this.charQueue[this.readIndex];
        this.readIndex = (this.readIndex + 1) & 0x7f;
        return char;
    }

    /**
     * Check if a key is currently held by OSRS internal key code.
     * Used by CS2 KEYHELD opcode (3500).
     */
    isKeyHeld(osrsKeyCode: number): boolean {
        if (osrsKeyCode < 0 || osrsKeyCode >= this.osrsKeyState.length) {
            return false;
        }
        return this.osrsKeyState[osrsKeyCode] === 1;
    }

    /**
     * Check if a key was pressed this frame by OSRS internal key code.
     * Used by CS2 KEYPRESSED opcode (3501).
     */
    wasKeyPressed(osrsKeyCode: number): boolean {
        return this.osrsKeyPressedThisFrame.has(osrsKeyCode);
    }

    getDeltaMouseX(): number {
        if (this.isPointerLock()) return this.deltaMouseX;
        if (this.isDragging()) return this._dragStartX - this.mouseX;
        return 0;
    }

    getDeltaMouseY(): number {
        if (this.isPointerLock()) return this.deltaMouseY;
        if (this.isDragging()) return this._dragStartY - this.mouseY;
        return 0;
    }

    getDeltaCameraX(): number {
        return this._cameraDragDeltaX;
    }

    getDeltaCameraY(): number {
        return this._cameraDragDeltaY;
    }

    /** Drop this frame's camera-drag delta when a UI element claims the gesture. */
    consumeCameraDrag(): void {
        this._cameraDragDeltaX = 0;
        this._cameraDragDeltaY = 0;
    }

    getGamepad(): Gamepad | null {
        if (this.gamepadIndex === undefined) return null;
        const gamepads = navigator.getGamepads();
        return gamepads ? gamepads[this.gamepadIndex] : null;
    }

    // === Internal drag tracking ===
    private _dragStartX: number = -1;
    private _dragStartY: number = -1;

    // === Event Handlers ===

    private nowMs(): number {
        return typeof performance !== "undefined" ? performance.now() : Date.now();
    }

    /** Milliseconds since the last key press. */
    getKeyboardIdleMs(): number {
        return Math.max(0, this.nowMs() - this.lastKeyTimeMs);
    }

    /**
     * Milliseconds left before the AFK logout. The row (device option 23) chooses 5 to 30 minutes.
     */
    getIdleLogoutRemainingMs(): number {
        const elapsed = Math.max(0, this.nowMs() - this.lastInputTimeMs);
        const remaining = this.idleLogoutMs - elapsed;
        return remaining > 0 ? remaining | 0 : 0;
    }

    /** The AFK logout row. A value outside 5, 10, 15, 20, 25 and 30 minutes stays at 5. */
    setIdleLogoutMinutes(minutes: number): void {
        this.idleLogoutMs = afkLogoutMinutes(minutes) * 60_000;
    }

    /** Minimenu long-press. 0 keeps the 600 ms hold. */
    setMinimenuLongPressMs(ms: number): void {
        this.touchAdapter.setConfig({ holdMs: minimenuLongPressMs(ms) });
    }

    private onGamepadConnected = (event: GamepadEvent) => {
        this.gamepadIndex = event.gamepad.index;
    };

    private onGamepadDisconnected = (_event: GamepadEvent) => {
        this.gamepadIndex = undefined;
    };

    requestPointerLock(): void {
        if (!document.pointerLockElement && this.element) {
            try {
                void Promise.resolve(this.element.requestPointerLock()).catch(() => {});
            } catch {}
        }
    }

    private onDoubleClick = (_event: MouseEvent) => {
        if (!this.enablePointerLock) return;
        this.requestPointerLock();
    };

    /** Whether the browser's mouse events now only repeat a touch. */
    shouldSuppressSyntheticMouse(): boolean {
        const lastTouch = this.lastTouchInputTimeMs;
        if (lastTouch < 0) return false;
        return this.nowMs() - lastTouch <= InputManager.SYNTHETIC_MOUSE_SUPPRESS_MS;
    }

    /**
     * Mouse button pressed - OSRS GameApplet.mousePressed
     */
    private onMouseDown = (event: MouseEvent) => {
        // The compatibility mousedown of a keyboard tap would move focus back to the canvas and
        // hide the keyboard; cancel its default and keep it out of the game. Only honour it in
        // the synthetic-mouse window: a tap whose click never reached the canvas must not swallow
        // a later real mouse press (iPad trackpad/mouse).
        if (this.keyboardClickPending) {
            if (!this.shouldSuppressSyntheticMouse()) {
                this.keyboardClickPending = false;
            } else {
                event.preventDefault();
                return;
            }
        }
        if (this.filterInput("mousePressed", event)) return;
        if (!this.element) return;
        if (this.shouldSuppressSyntheticMouse()) return;

        const [x, y] = getMousePos(this.element, event);
        // Keep modifier state in sync even if key events were missed due to focus.
        this.setShiftHeld(event.shiftKey === true);
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();
        this.clickX = x;
        this.clickY = y;
        this.clickTime = Date.now();

        // Middle mouse: camera pan, unless "Middle mouse button controls the camera" is off
        if (event.button === 1) {
            this.middleClickX = x;
            this.middleClickY = y;
            this.middleClickSequence++;
            this.mouseX = x;
            this.mouseY = y;
            this.isTouch = false;
            event.preventDefault();
            if (this.mouseCamEnabled) {
                this.mouseWheelDown = true;
                this.mouseWheelX = x;
                this.mouseWheelY = y;
                this.installDocumentGrab();
                return;
            }
            // With the camera option off, OSRS reads the middle button as a left click.
        }

        // Right drag turns the camera (Camera plugin): hold the press until it moves or lifts.
        if (event.button === 2 && this.rightDragCamera && !this.mouseWheelDown) {
            this.pendingRightPress = { x, y, event };
            this.mouseX = x;
            this.mouseY = y;
            this.isTouch = false;
            event.preventDefault();
            this.installDocumentGrab();
            return;
        }

        // Right click
        if (event.button === 2) {
            this.clickMode1 = ClickMode.RIGHT;
            this.clickMode2 = ClickMode.RIGHT;
        }
        // Left click
        else if (event.button === 0 || event.button === 1) {
            this.clickMode1 = ClickMode.LEFT;
            this.clickMode2 = ClickMode.LEFT;
            this._dragStartX = x;
            this._dragStartY = y;
        }

        this.mouseX = x;
        this.mouseY = y;
        this.isTouch = false;
        for (const handler of this.mouseHandlers) handler.onMouseDown?.(event);
        this.installDocumentGrab();
    };

    /**
     * Mouse released - OSRS GameApplet.mouseReleased
     */
    private onMouseUp = (event: MouseEvent) => {
        if (this.filterInput("mouseReleased", event)) return;
        if (!this.element) return;
        if (this.shouldSuppressSyntheticMouse()) return;

        const [x, y] = getMousePos(this.element, event);
        // Keep modifier state in sync even if key events were missed due to focus.
        this.setShiftHeld(event.shiftKey === true);
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();
        // Another button lifting doesn't end a right-button camera drag.
        const keepRightDrag = this.rightCameraDragging && event.button !== 2;
        if (event.button === 2) this.releaseRightButton();
        this.clickMode2 = ClickMode.NONE;
        if (!keepRightDrag) this.mouseWheelDown = false;
        this._dragStartX = -1;
        this._dragStartY = -1;
        this.mouseX = x;
        this.mouseY = y;
        // The right button is still held: keep catching its release outside the canvas.
        if (!this.isRightCameraDrag()) this.removeDocumentGrab();
    };

    /**
     * The right button lifted. A held-back press that never became a drag is a plain click:
     * it plays now, at the spot it went down, so the menu opens as it would have on the press.
     */
    private releaseRightButton(): void {
        const press = this.pendingRightPress;
        this.pendingRightPress = undefined;
        this.rightCameraDragging = false;
        if (!press) return;
        this.clickX = press.x;
        this.clickY = press.y;
        this.clickTime = Date.now();
        this.clickMode1 = ClickMode.RIGHT;
        for (const handler of this.mouseHandlers) handler.onMouseDown?.(press.event);
    }

    /**
     * Ends the right-button gesture without a click: the window lost focus, the input was torn
     * down, the option was turned off, or the button turned out to be up (a missed release).
     */
    private cancelRightGesture(): void {
        if (this.rightCameraDragging) this.mouseWheelDown = false;
        this.pendingRightPress = undefined;
        this.rightCameraDragging = false;
        if (this.clickMode2 === ClickMode.NONE && !this.mouseWheelDown) this.removeDocumentGrab();
    }

    /**
     * A move with the right button up while its gesture is still on means its release never
     * reached us: end the gesture so hovering doesn't turn the camera. The same goes for a
     * middle-button drag (not a touch drag, which reuses the camera grab).
     */
    private checkRightButtonHeld(event: MouseEvent): void {
        if (typeof event.buttons !== "number") return;
        if (this.isRightCameraDrag()) {
            if ((event.buttons & 2) === 0) this.cancelRightGesture();
        } else if (this.mouseWheelDown && !this.isTouch && (event.buttons & 4) === 0) {
            this.mouseWheelDown = false;
            if (this.clickMode2 === ClickMode.NONE) this.removeDocumentGrab();
        }
    }

    /** A held-back right press moved far enough: it turns the camera instead of clicking. */
    private startRightCameraDrag(x: number, y: number): boolean {
        const press = this.pendingRightPress;
        if (!press) return false;
        if (!this._rightDragCamera) {
            this.cancelRightGesture();
            return false;
        }
        if (Math.hypot(x - press.x, y - press.y) < InputManager.RIGHT_DRAG_THRESHOLD) return false;
        this.pendingRightPress = undefined;
        this.rightCameraDragging = true;
        this.mouseWheelDown = true;
        this.mouseWheelX = press.x;
        this.mouseWheelY = press.y;
        return true;
    }

    /**
     * A move with a camera button held (OSRS: mouseDragged). It runs for moves outside the canvas
     * too, so a drag keeps turning the camera when the cursor leaves it, as AWT's grab does. The
     * position isn't clamped to the canvas, or the camera would stop at its edge.
     */
    private dragCamera(event: MouseEvent): void {
        if (!this.element || (!this.mouseWheelDown && !this.pendingRightPress)) return;
        const [x, y] = getMousePos(this.element, event, false);
        this.startRightCameraDrag(x, y);
        if (!this.mouseWheelDown) return;
        const deltaX = this.mouseWheelX - x;
        const deltaY = this.mouseWheelY - y;
        this._cameraDragDeltaX += deltaX;
        this._cameraDragDeltaY += deltaY;
        this.mouseWheelDragged(deltaX, -deltaY);
        this.mouseWheelX = x;
        this.mouseWheelY = y;
    }

    /** True while the right button is held to turn the camera, or might be about to. */
    isRightCameraDrag(): boolean {
        return this.rightCameraDragging || this.pendingRightPress !== undefined;
    }

    /** Pixels a right press moves before it turns the camera rather than opening the menu. */
    static readonly RIGHT_DRAG_THRESHOLD = 5;

    /**
     * Mouse moved - OSRS GameApplet.mouseMoved
     */
    private onMouseMove = (event: MouseEvent) => {
        if (this.filterInput("mouseMoved", event)) return;
        if (!this.element) return;
        if (this.shouldSuppressSyntheticMouse()) return;

        const [x, y] = getMousePos(this.element, event);
        // Keep modifier state in sync even if key events were missed due to focus.
        this.setShiftHeld(event.shiftKey === true);
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();
        // A locked pointer reports the spot it was locked at. While a plugin aims with its own
        // pointer (the backquote crosshair), keep the mouse there, so scripts that read the mouse
        // (the game's mouseover tooltip) and widget hover follow the crosshair between frames.
        const aim = this.isPointerLock() ? this.interactionPointerOverride : undefined;
        this.mouseX = aim?.x ?? x;
        this.mouseY = aim?.y ?? y;

        if (this.isPointerLock()) {
            this.deltaMouseX -= event.movementX;
            this.deltaMouseY -= event.movementY;
        }

        this.checkRightButtonHeld(event);
        this.dragCamera(event);

        this.isTouch = false;
        for (const handler of this.mouseHandlers) handler.onMouseMove?.(event);
    };

    /**
     * Mouse exited - OSRS GameApplet.mouseExited
     * only sets coordinates to -1, does NOT reset button state.
     * Java AWT's implicit mouse grab means mouseReleased still fires outside
     * the component — our document-level grab listeners handle that.
     */
    private onMouseLeave = (event: MouseEvent) => {
        this.pluginInput?.mouseCrossed(false, event);
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();
        this.mouseX = -1;
        this.mouseY = -1;
    };

    private onMouseEnter = (event: MouseEvent) => this.pluginInput?.mouseCrossed(true, event);

    // ── Document-level mouse grab (Java AWT implicit grab parity) ──
    // Java AWT delivers mouseDragged/mouseReleased to the component even when
    // the cursor is outside it, as long as a button was pressed on that component.
    // The web only fires these events on the element itself, so we install
    // temporary document-level listeners while a button is held.

    private _docGrabInstalled = false;

    private installDocumentGrab() {
        if (this._docGrabInstalled) return;
        this._docGrabInstalled = true;
        document.addEventListener("mousemove", this.onDocGrabMove, true);
        document.addEventListener("mouseup", this.onDocGrabUp, true);
    }

    private removeDocumentGrab() {
        if (!this._docGrabInstalled) return;
        this._docGrabInstalled = false;
        document.removeEventListener("mousemove", this.onDocGrabMove, true);
        document.removeEventListener("mouseup", this.onDocGrabUp, true);
    }

    /** Document-level mousemove: the cursor is outside the canvas, but a held button still drags. */
    private onDocGrabMove = (event: MouseEvent) => {
        if (!this.element) return;
        // If the event target is within our element, the element's own onMouseMove handles it.
        if (this.element.contains(event.target as Node)) return;
        // The same gates as the canvas's own moves: an input filter (an overlay drag) or a
        // touch's synthetic mouse events must not turn the camera from outside the canvas either.
        if (this.filterInput("mouseMoved", event)) return;
        if (this.shouldSuppressSyntheticMouse()) return;

        const [x, y] = getMousePos(this.element, event);
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();
        this.mouseX = x;
        this.mouseY = y;
        this.checkRightButtonHeld(event);
        this.dragCamera(event);
    };

    /** Document-level mouseup — catches releases that occur outside the canvas. */
    private onDocGrabUp = (event: MouseEvent) => {
        // Another button lifting mid right-drag: keep the grab for the right button's release.
        const keepRightDrag = this.isRightCameraDrag() && event.button !== 2;
        if (!keepRightDrag) this.removeDocumentGrab();
        if (!this.element) return;
        // If released inside our element, the element's own onMouseUp handles it.
        if (this.element.contains(event.target as Node)) return;

        const [x, y] = getMousePos(this.element, event);
        this.setShiftHeld(event.shiftKey === true);
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();
        if (event.button === 2) this.releaseRightButton();
        this.clickMode2 = ClickMode.NONE;
        if (!(keepRightDrag && this.rightCameraDragging)) this.mouseWheelDown = false;
        this._dragStartX = -1;
        this._dragStartY = -1;
        this.mouseX = x;
        this.mouseY = y;
    };

    private onWheel = (event: WheelEvent) => {
        if (this.filterInput("mouseWheelMoved", event)) { event.preventDefault(); return; }
        event.preventDefault();
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();
        // Keyboard interface selection can park mouseX/Y on a focused control between
        // wheel events. A stationary physical cursor must still scroll the list beneath it.
        if (this.element && !this.isPointerLock() && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
            const [x, y] = getMousePos(this.element, event);
            this.mouseX = x;
            this.mouseY = y;
        }
        if (this.mouseWheelDown) {
            this.wheelCamDeltaX += event.deltaX;
            this.wheelCamDeltaY += event.deltaY;
        } else {
            this.addWheelNotches(this.wheelNotchCounter.addEvent(event as WheelEventDeltas, this.lastInputTimeMs));
            this.wheelDeltaY += event.deltaY;
            this.countedWheelDeltaY = this.wheelDeltaY;
        }
    };

    // Callback for mouse wheel camera drag (can be overridden)
    mouseWheelDragged(_deltaX: number, _deltaY: number) {
        // Override in subclass or set callback
    }

    // === Touch handlers ===

    /**
     * Calculate the distance between two touch points
     */
    private getTouchDistance(touch1: Touch, touch2: Touch): number {
        const dx = touch2.clientX - touch1.clientX;
        const dy = touch2.clientY - touch1.clientY;
        return Math.sqrt(dx * dx + dy * dy);
    }

    /**
     * Calculate the center point between two touch points (in canvas coordinates)
     */
    private getTouchCenter(touch1: Touch, touch2: Touch): [number, number] {
        if (!this.element) return [0, 0];
        const [x1, y1] = getMousePos(this.element, touch1);
        const [x2, y2] = getMousePos(this.element, touch2);
        return [((x1 + x2) / 2) | 0, ((y1 + y2) / 2) | 0];
    }

    /**
     * Touch events list every active touch on the page, including fingers
     * resting on HUD overlays like the movement joystick. Those must never pinch
     * or drag the camera, so gestures only count touches on the game surface.
     */
    private gameTouches(event: TouchEvent): Touch[] {
        if (!this.element) return [];
        return Array.from(event.touches).filter((touch) => touch.target === this.element);
    }

    private onTouchStart = (event: TouchEvent) => {
        if (!this.element) return;
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();
        this.lastTouchInputTimeMs = this.lastInputTimeMs;
        this.isTouch = true;
        this.touchHoverReleaseAfterFrames = 0;

        const game = this.gameTouches(event);

        // Two-finger pinch gesture starts here, from game-surface fingers only.
        if (game.length === 2) {
            this.touchAdapter.onCancel();
            this.keyboardClickPending = false;
            this.isPinching = true;
            const distance = this.getTouchDistance(game[0], game[1]);
            this.pinchStartDistance = distance;
            this.lastPinchDistance = distance;
            this.pinchNotchRemainder = 0;
            this.pinchZoomRemainder = 0;
            const [cx, cy] = this.getTouchCenter(game[0], game[1]);
            this.pinchCenterX = cx;
            this.pinchCenterY = cy;
            // Point at pinch center so UI (minimap / widgets) hit-tests like a wheel event.
            this.mouseX = cx;
            this.mouseY = cy;
            event.preventDefault();
            return;
        }

        // Single touch — gesture FSM decides tap / long-press / orbit.
        const [x, y] = getMousePos(this.element, game[0]);
        this.prevTouchY = y;
        this.prevTouchTime = performance.now();
        this.touchScrollVelocityY = 0;
        this.isTouchScrolling = false;
        let widgetDrag: TouchItemDrag = false;
        try {
            widgetDrag = this.onCanvasTouchStart?.(x, y) ?? false;
        } catch {}
        let keepsDefault = false;
        try {
            keepsDefault = this.onCanvasTapKeepsDefault?.(x, y) ?? false;
        } catch {}
        this.keyboardClickPending = keepsDefault && widgetDrag === false;
        const uiScale = (this.element as { __uiRenderScale?: number } | undefined)?.__uiRenderScale;
        this.touchAdapter.setConfig({ pointerScale: typeof uiScale === "number" && uiScale > 0 ? uiScale : 1 });
        this.touchAdapter.onFingerDown(x, y, this.lastInputTimeMs, false, widgetDrag);
        if (!this.keyboardClickPending) event.preventDefault();
    };

    private onTouchMove = (event: TouchEvent) => {
        if (!this.element) return;
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();
        this.lastTouchInputTimeMs = this.lastInputTimeMs;

        // Keep coarse widget scrolling and continuous camera zoom from the same gesture.
        const game = this.gameTouches(event);
        if (this.isPinching && game.length === 2) {
            const distance = this.getTouchDistance(game[0], game[1]);
            const delta = distance - this.lastPinchDistance;
            this.pinchZoomDelta += -delta * WHEEL_NOTCH_DELTA / PINCH_PX_PER_WHEEL_NOTCH;
            // Widgets keep discrete notches; the camera also receives the continuous travel.
            this.pinchNotchRemainder += -delta;
            while (Math.abs(this.pinchNotchRemainder) >= PINCH_PX_PER_WHEEL_NOTCH) {
                const sign = Math.sign(this.pinchNotchRemainder);
                this.addWheelNotches(sign);
                this.wheelDeltaY += sign * WHEEL_NOTCH_DELTA;
                this.countedWheelDeltaY = this.wheelDeltaY;
                this.pinchWheelDeltaY += sign * WHEEL_NOTCH_DELTA;
                this.pinchNotchRemainder -= sign * PINCH_PX_PER_WHEEL_NOTCH;
            }
            this.lastPinchDistance = distance;
            const [cx, cy] = this.getTouchCenter(game[0], game[1]);
            this.pinchCenterX = cx;
            this.pinchCenterY = cy;
            this.mouseX = cx;
            this.mouseY = cy;
            event.preventDefault();
            return;
        }

        // A HUD finger (e.g. the movement joystick) moves freely without orbiting
        // the camera; only a lone game-surface finger drives the gesture FSM.
        if (game.length === 1 && !this.isPinching) {
            const [x, y] = getMousePos(this.element, game[0]);
            this.touchAdapter.onFingerMove(x, y, this.lastInputTimeMs);
            // A keyboard tap keeps the browser's default until it stops being a tap, so the
            // browser can still deliver its click. Once it drags, cancel like any other touch.
            if (this.keyboardClickPending) {
                if (this.touchAdapter.isTapPending()) return;
                this.keyboardClickPending = false;
            }
        }
        event.preventDefault();
    };

    private onTouchEnd = (event: TouchEvent) => {
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();
        this.lastTouchInputTimeMs = this.lastInputTimeMs;

        // If we were pinching and now have less than 2 game fingers, end the pinch
        const game = this.gameTouches(event);
        if (this.isPinching && game.length < 2) {
            this.isPinching = false;
            this.keyboardClickPending = false;
            this.pinchStartDistance = 0;
            this.lastPinchDistance = 0;
            // If one game finger remains, start a fresh one-finger gesture: it may orbit the camera,
            // but lifting it is the end of the pinch, not a tap where it rests.
            if (game.length === 1 && this.element) {
                const [x, y] = getMousePos(this.element, game[0]);
                this.prevTouchY = y;
                this.prevTouchTime = performance.now();
                this.touchScrollVelocityY = 0;
                this.isTouchScrolling = false;
                this.touchAdapter.onFingerDown(x, y, this.lastInputTimeMs, true);
            }
            event.preventDefault();
            return;
        }

        // Lift of a game-surface finger ends its gesture; a HUD finger lifting
        // (movement joystick) must not cancel an active camera drag or tap.
        const ended = Array.from(event.changedTouches).find((touch) => touch.target === this.element);
        if (ended && this.element) {
            // Keep the default only for a keyboard tap: its compatibility click is what opens
            // the keyboard in Safari 27, where focus from touchend alone does not.
            const keepsDefault = this.keyboardClickPending && this.touchAdapter.isTapPending();
            if (!keepsDefault) this.keyboardClickPending = false;
            const [x, y] = getMousePos(this.element, ended);
            this.touchAdapter.onFingerUp(x, y, this.lastInputTimeMs);
            // Reset touch scroll tracking (but keep velocity for momentum)
            this.prevTouchY = -1;
            this.prevTouchTime = 0;
            // Note: touchScrollVelocityY is intentionally kept for momentum scrolling
            if (!keepsDefault) event.preventDefault();
        }
        // Only a HUD finger lifted; the game gesture, if any, is untouched.
    };

    private onTouchCancel = (event: TouchEvent) => {
        this.touchAdapter.onCancel();
        this.keyboardClickPending = false;
        this.isPinching = false;
        this.touchScrollVelocityY = 0;
        this.isTouchScrolling = false;
        event.preventDefault();
    };

    /**
     * The compatibility click of a keyboard tap. Safari 27 shows the soft keyboard only for a
     * focus made inside the click, not inside touchend, so this focuses before the next frame.
     */
    private onClick = (event: MouseEvent) => {
        if (!this.keyboardClickPending || !this.element) return;
        // A click outside the synthetic-mouse window is a later real press, not this tap's
        // compatibility click: forget the pending tap rather than focusing the keyboard.
        if (!this.shouldSuppressSyntheticMouse()) {
            this.keyboardClickPending = false;
            return;
        }
        this.keyboardClickPending = false;
        const [x, y] = getMousePos(this.element, event);
        try {
            this.onCanvasTapClick?.(x, y);
        } catch {}
    };

    private onContextMenu = (event: MouseEvent) => {
        event.preventDefault();
        // Position already captured in onMouseDown
    };

    // === Keyboard handlers - OSRS GameApplet.keyPressed/keyReleased ===

    onKeyDown = (event: KeyboardEvent, prioritizeChat = false) => {
        this.setShiftHeld(event.shiftKey === true || event.keyCode === 16);
        const left = this.partlyConsumed.get(event);
        // Read before remapping, so the Enter that ends typing still reaches the chat it sends.
        // The construction build menu (prioritizeChat) owns every key: nothing is remapped there.
        let chatBlocked = !prioritizeChat && this.activeKeyRemapper()?.isChatInputBlocked() === true;
        const hotkeysWait = !prioritizeChat && this.remapsBeforeHotkeys(event);
        // A consumed key is no hotkey any more, also not the one it is remapped to.
        const remapped = prioritizeChat || left === "character" ? event : this.remapKey(event, true);
        if (!remapped) {
            event.preventDefault();
            return;
        }
        event = remapped;
        if (hotkeysWait && left !== "character" && this.onRemappedHotkey?.(event)) return;
        // A character that opened the chat line ("/" with Key Remapping) is typed into it.
        if (chatBlocked && event.key.length === 1) chatBlocked = this.activeKeyRemapper()?.isChatInputBlocked() === true;
        const tag = chatBlocked ? { chatBlocked: true as const } : undefined;
        if (this.filterInput("keyPressed", event)) return;
        event.preventDefault();
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();
        this.lastKeyTimeMs = this.lastInputTimeMs;

        // A held Shift/Ctrl/Alt auto-repeats keydown. It is already held; queueing each repeat as a
        // key press re-ran every onKey script and redrew all widgets many times a second (#845).
        if (event.repeat && (event.keyCode === 16 || event.keyCode === 17 || event.keyCode === 18)) return;

        if (!prioritizeChat) {
            for (const handler of this.keyHandlers) {
                if (left === "character" ? handler.onCharacter?.(event) : handler.onKeyDown?.(event, left)) return;
            }
        }

        const keyCode = event.keyCode;
        const charCode =
            !event.ctrlKey && !event.altKey && !event.metaKey && event.key.length === 1
                ? event.key.charCodeAt(0) | 0
                : 0;
        const osrsKeyCode = left === "character" ? -1 : toOsrsKeyCode(keyCode);

        // Track OSRS internal key state for KEYHELD/KEYPRESSED opcodes.
        if (osrsKeyCode !== -1) {
            if (osrsKeyCode > 0 && osrsKeyCode < 128) {
                this.keyArray[osrsKeyCode] = 1;
            }
            this.osrsKeyState[osrsKeyCode] = 1;
            this.osrsKeyPressedThisFrame.add(osrsKeyCode);
            // Ours: a held key's auto-repeat doesn't run key-down listeners again, so holding
            // Ctrl+M opens the World Map once.
            if (!event.repeat) this.keyDownCodes.push(osrsKeyCode);
            if (osrsKeyCode === 82) {
                ClientState.setKeybindState(osrsKeyCode, true);
            }
        }

        // widget onKey receives either an internal key code OR a typed character.
        // For typed characters: keyTyped = -1, keyPressed = charCode.
        // For key presses: keyTyped = osrsKeyCode, keyPressed = 0.
        //
        // Space is both a typed character (for chat/input) and OSRS key 83 (used by
        // chatbox dialog continue scripts, e.g. script 55). Emit the key-press event
        // first so onKey handlers see keyTyped=83, then the typed character.
        if (charCode >= 32) {
            if (osrsKeyCode === 83) {
                this.keyEvents.push({
                    keyTyped: osrsKeyCode,
                    keyPressed: 0,
                    code: event.code,
                    ...tag,
                });
            }
            if (left !== "key" && (prioritizeChat || !this.isTypingOff?.())) {
                this.keyEvents.push({
                    keyTyped: -1,
                    keyPressed: charCode,
                    code: event.code,
                    ...tag,
                });
                this.charQueue[this.writeIndex] = charCode;
                this.writeIndex = (this.writeIndex + 1) & 0x7f;
            }
        } else if (osrsKeyCode !== -1) {
            this.keyEvents.push({
                keyTyped: osrsKeyCode,
                keyPressed: 0,
                code: event.code,
                ...tag,
            });
        }

        // Track by code for camera controls
        if (left !== "character") this.keys.set(event.code, true);
    };

    private onKeyUp = (event: KeyboardEvent) => {
        // Shift is read from the raw key, as on press.
        if (event.keyCode === 16) this.setShiftHeld(false);
        const consumed = this.pluginInput?.keyUp(event) === true;
        // A remapped key is released as the key it was pressed as.
        const remapped = this.remapKey(event, false);
        if (!remapped) {
            event.preventDefault();
            return;
        }
        event = remapped;
        // Consuming a release must not leave native camera, modifier or CS2 keys held.
        const keyCode = event.keyCode;

        this.releaseKey(keyCode, event.code);

        if (consumed || this.filterInput("keyReleased", event)) return;
        event.preventDefault();
        this.idleTime = 0;
        this.lastInputTimeMs = this.nowMs();

        for (const handler of this.keyHandlers) if (handler.onKeyUp?.(event)) return;
    };

    /** Stops holding a key, for the camera, Ctrl and the cache's key-up listeners. */
    releaseKey(keyCode: number, code: string): void {
        const osrsKeyCode = toOsrsKeyCode(keyCode);
        if (osrsKeyCode !== -1) {
            if (osrsKeyCode > 0 && osrsKeyCode < 128) {
                this.keyArray[osrsKeyCode] = 0;
            }
            this.osrsKeyState[osrsKeyCode] = 0;
            if (osrsKeyCode === 82) {
                ClientState.setKeybindState(osrsKeyCode, false);
            }
            this.keyUpCodes.push(osrsKeyCode);
        }
        this.keys.delete(code);
    }

    private onFocusOut = () => {
        this.pluginInput?.focusLost();
        // Clear all key states on focus loss (OSRS: focusLost)
        for (let i = 0; i < 128; i++) {
            this.keyArray[i] = 0;
        }
        // Clear OSRS internal key states; key-up listeners see every held key released.
        for (let i = 0; i < this.osrsKeyState.length; i++) {
            if (this.osrsKeyState[i] === 1) this.keyUpCodes.push(i);
            this.osrsKeyState[i] = 0;
        }
        this.osrsKeyPressedThisFrame.clear();
        this.setShiftHeld(false);
        this.keys.clear();
        ClientState.setKeybindState(82, false);
        this.resetMouse();
    };

    resetMouse() {
        this.cancelRightGesture();
        this.mouseX = -1;
        this.mouseY = -1;
        this.clickMode2 = ClickMode.NONE;
        this.mouseWheelDown = false;
        this._dragStartX = -1;
        this._dragStartY = -1;
        this.removeDocumentGrab();
    }

    /**
     * Called at start of each game loop iteration - OSRS game loop pattern:
     *
     * ```java
     * clickMode3 = clickMode1;
     * saveClickX = clickX;
     * saveClickY = clickY;
     * clickMode1 = 0;
     * processGameLoop();
     * ```
     */
    onFrameStart() {
        this.viewportWheelDeltaY = 0;
        // Transfer click state for this frame
        this.clickMode3 = this.clickMode1;
        this.saveClickX = this.clickX;
        this.saveClickY = this.clickY;
        this.clickMode1 = ClickMode.NONE;
    }

    getCameraZoomDelta(): number {
        return this.wheelDeltaY - this.pinchWheelDeltaY + this.pinchZoomDelta;
    }

    consumePinchZoomIncrement(increment: number): number {
        const delta = this.getCameraZoomDelta() * increment / WHEEL_NOTCH_DELTA + this.pinchZoomRemainder;
        const whole = Math.trunc(delta);
        this.pinchZoomRemainder = delta - whole;
        return whole * Math.sign(this.getCameraZoomDelta());
    }

    /** Adds counted notches; a delta set from outside before them is counted the simple way first. */
    private addWheelNotches(notches: number): void {
        if (this.wheelDeltaY !== this.countedWheelDeltaY) this.countedWheelNotches = wheelNotches(this.wheelDeltaY);
        this.countedWheelNotches += notches;
    }

    clearWheel(): void {
        this.wheelDeltaY = 0;
        this.countedWheelDeltaY = 0;
        this.countedWheelNotches = 0;
        this.pinchZoomDelta = 0;
        this.pinchWheelDeltaY = 0;
    }

    /**
     * Called at end of each frame
     */
    onFrameEnd() {
        // Update key event tracking (transition from "just pressed" to "held")
        for (const key of this.keys.keys()) {
            this.keys.set(key, false);
        }

        // Update drag positions for delta calculation
        if (this.isDragging() && !this.isTouch) {
            this._dragStartX = this.mouseX;
            this._dragStartY = this.mouseY;
        }
        // The camera drag origin isn't reset here: every move sets it (dragCamera, the touch drag),
        // and mouseX is clamped to the canvas or -1 once the cursor leaves it.

        // Clear per-frame deltas
        this.deltaMouseX = 0;
        this.deltaMouseY = 0;
        this.clearWheel();
        this.viewportWheelDeltaY = 0;
        this.wheelCamDeltaX = 0;
        this.wheelCamDeltaY = 0;
        this._cameraDragDeltaX = 0;
        this._cameraDragDeltaY = 0;
        this.middleClickX = -1;
        this.middleClickY = -1;
        this.lastMouseX = this.mouseX;
        this.lastMouseY = this.mouseY;

        // Clear key events queue
        this.activeKeyRemapper()?.keysProcessed?.();
        this.keyEvents.length = 0;
        this.keyDownCodes.length = 0;
        this.keyUpCodes.length = 0;

        // Clear per-frame OSRS key pressed tracking (for wasKeyPressed)
        this.osrsKeyPressedThisFrame.clear();
        this.onKeysProcessed?.();

        // The long press's right click has had its frame.
        if (this.touchPressMenu?.held && this.clickMode1 !== ClickMode.RIGHT) this.touchPressMenu = undefined;

        // Finish synthetic touch-tap hold after UI has processed clickMode3 + clickMode2.
        if (this.touchTapReleaseAfterFrames > 0) {
            this.touchTapReleaseAfterFrames--;
            if (this.touchTapReleaseAfterFrames === 0 && this.clickMode2 === ClickMode.LEFT) {
                this.clickMode2 = ClickMode.NONE;
            }
        }

        // A finger that has lifted is not a resting cursor: without this the tapped button's
        // mouse-over (its tooltip, its highlight) stayed until the next touch somewhere else.
        if (this.touchHoverReleaseAfterFrames > 0 && --this.touchHoverReleaseAfterFrames === 0) {
            const held = this.clickMode2 !== ClickMode.NONE || this.mouseWheelDown || this.touchWidgetDragging;
            if (this.isTouch && !held && !this.keepsTouchHover?.()) {
                this.mouseX = -1;
                this.mouseY = -1;
            }
        }

        // Increment idle time
        this.idleTime++;
        if (this.getIdleLogoutRemainingMs() === 0
            && this.idleLogoutAtMs < this.lastInputTimeMs
            && this.nowMs() >= this.idleLogoutRetryAtMs) {
            this.idleLogoutAtMs = this.nowMs();
            this.onIdleLogout?.();
        }
    }

    /** @deprecated Use onFrameStart() for  */
    clearPick() {
        // No-op for compatibility
    }
}
