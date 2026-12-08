import { BANKPIN_KEYPAD, CHATMENU, REPORTABUSE, WORLDMAP } from "@runelite/api/gameval/InterfaceID";
import { CHATINPUT, DISPLAYNAME_INPUT_LISTENING, WORLDMAP_SEARCHING } from "@runelite/api/gameval/VarClientID";
import type { ConfigOf } from "@runelite/client/config/ConfigItem";
import { Keybind, VK_UNDEFINED } from "@runelite/client/config/Keybind";
import type { KeyRemapper } from "../../InputManager";
import { type ArrowKey, asArrowKey } from "../../input/CameraKeys";
import { CHAT_LINE_PARTS, drawLockedChatLine, hasKeyListener, redrawChatLine, type WasdCameraClient } from "../../input/WasdCamera";
import type { KeyRemappingConfig } from "./KeyRemappingConfig";

/** chatbox:universe, whose key listener (script 73) types into the chat line. */
const CHATBOX_UNIVERSE_UID = 162 << 16;
/** The name-change screen (displayname_menu). */
const DISPLAYNAME_GROUP = 980;
/** The construction build menu, which sends every key to chat. */
const BUILD_MENU_GROUP = 458;
/** All Settings and the Collection Log, and the varbits both set while their search has the keys (script 1701). */
const SEARCHABLE_GROUPS = [134, 621];
const SEARCHING_VARBITS = [16073, 16074];

const CAMERA_KEYS = {
    up: { code: "ArrowUp", keyCode: 38 },
    down: { code: "ArrowDown", keyCode: 40 },
    left: { code: "ArrowLeft", keyCode: 37 },
    right: { code: "ArrowRight", keyCode: 39 },
} as const;
const F_KEYS = (["f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12"] as const)
    .map((name, index) => [name, { code: name.toUpperCase(), keyCode: 112 + index }] as const);
const ESCAPE: ArrowKey = { code: "Escape", keyCode: 27 };
/** `key` is "Space", not " ": a remapped key types no character. */
const SPACE: ArrowKey = { code: "Space", keyCode: 32 };
const CONTROL: ArrowKey = { code: "ControlLeft", key: "Control", keyCode: 17 };

export type KeyRemappingClient = WasdCameraClient;

/** RuneLite's KeyRemappingListener and the plugin state it uses. */
export class KeyRemapping implements KeyRemapper {
    private typing = false;
    /** Keys pressed as another key, released as it; null for a press that went no further. */
    private readonly held = new Map<string, ArrowKey | null>();
    /** The draft is cleared once the keys typed before it have reached the chat line. */
    private clearDraftPending = false;
    private redrawPending = false;
    private lineLocked = false;

    constructor(
        private readonly client: KeyRemappingClient,
        private readonly config: ConfigOf<typeof KeyRemappingConfig>,
        /** Something else takes the keys now (First Person, a RuneLite chatbox input). */
        private readonly keysTakenElsewhere: () => boolean = () => false,
    ) {}

    attach(): void {
        this.typing = false;
        this.clearDraftPending = this.client.isLoggedIn();
        this.redrawPending = true;
        this.client.inputManager.keyRemapping = this;
    }

    detach(): void {
        if (this.client.inputManager.keyRemapping !== this) return;
        this.client.inputManager.keyRemapping = undefined;
        this.releaseHeld();
        redrawChatLine(this.client);
    }

    isTyping(): boolean {
        return this.typing;
    }

    remapKeyDown(event: KeyboardEvent): KeyboardEvent | null | undefined {
        // A fresh press: forget a release the game never saw (the window lost focus).
        if (!event.repeat) this.held.delete(event.code);
        // Escape held after leaving a message still closes nothing.
        else if (this.held.get(event.code) === null) return null;
        if (!this.chatboxFocused()) return undefined;
        if (this.typing) return this.typingKeyDown(event);

        const mapped = this.mappedKey(event);
        if (mapped && mapped.keyCode !== event.keyCode) {
            this.held.set(event.code, mapped);
            return asArrowKey(event, mapped);
        }
        if (!event.repeat && opensChat(event)) this.setTyping(true);
        return undefined;
    }

    remapKeyUp(event: KeyboardEvent): KeyboardEvent | null | undefined {
        const mapped = this.held.get(event.code);
        if (mapped === undefined) return undefined;
        this.held.delete(event.code);
        // Its repeats went through as itself once a prompt or the chat line took the keys.
        const input = this.client.inputManager;
        if (input.keys.has(event.code)) input.releaseKey(event.keyCode, event.code);
        return mapped && asArrowKey(event, mapped);
    }

    isChatInputBlocked(): boolean {
        return this.client.inputManager.keyRemapping === this && !this.typing && this.chatboxFocused();
    }

    keysProcessed(): void {
        if (this.clearDraftPending) {
            this.clearDraftPending = false;
            this.client.varManager.setVarcString(CHATINPUT, "");
            this.redrawPending = true;
        }
        const locked = this.isChatInputBlocked();
        if (!this.redrawPending && locked === this.lineLocked) return;
        this.lineLocked = locked;
        this.redrawPending = false;
        redrawChatLine(this.client);
    }

    /** RuneLite's setChatboxInput callback. */
    chatLineRedrawn(): void {
        if (this.isChatInputBlocked()) drawLockedChatLine(this.client.widgetManager);
    }

    /** Lets go of keys held as another key, so a changed setting leaves none stuck. */
    releaseHeld(): void {
        for (const key of this.held.values()) if (key) this.client.inputManager.releaseKey(key.keyCode, key.code);
        this.held.clear();
    }

    private typingKeyDown(event: KeyboardEvent): null | undefined {
        if (event.code === "Escape") {
            // Leaves the message and closes nothing.
            this.held.set(event.code, null);
            this.clearDraftPending = true;
            this.setTyping(false);
            return null;
        }
        if (isEnter(event)) {
            if (!event.repeat) this.setTyping(false);
        } else if (event.code === "Backspace" && !this.client.varManager.getVarcString(CHATINPUT)) {
            this.setTyping(false);
        }
        return undefined;
    }

    /** The key a press stands for; as in RuneLite, a later match replaces an earlier one. */
    private mappedKey(event: KeyboardEvent): ArrowKey | undefined {
        // Not with Cmd: macOS sends no release for a key pressed with it.
        if (event.metaKey && Keybind.fromEvent(event).keyCode !== VK_UNDEFINED) return undefined;
        const config = this.config;
        const dialogOpen = this.isDialogOpen();
        const optionsOpen = this.isOpen(CHATMENU);
        let mapped: ArrowKey | undefined;
        if (config.cameraRemap()) {
            for (const name of ["up", "down", "left", "right"] as const) {
                if (!config[name]().matches(event)) continue;
                mapped = CAMERA_KEYS[name];
                break;
            }
        }
        // Not while a dialogue listens for number keys.
        if (config.fkeyRemap() && !dialogOpen) {
            const fKey = F_KEYS.find(([name]) => config[name]().matches(event));
            if (fKey) mapped = fKey[1];
            else if (config.esc().matches(event)) mapped = ESCAPE;
        }
        // The options dialogue never listens for space, and may listen for the key itself.
        if (dialogOpen && !optionsOpen && config.space().matches(event)) mapped = SPACE;
        if (!optionsOpen && config.control().matches(event)) mapped = CONTROL;
        return mapped;
    }

    /**
     * RuneLite's chatboxFocused: nothing but the chatbox takes typed keys. A prompt takes the
     * chatbox's key listener away. Ours: also the client's own prompts, the build menu, First
     * Person and the editor's free camera.
     */
    private chatboxFocused(): boolean {
        const client = this.client;
        const widgets = client.widgetManager;
        if (!widgets || !client.isLoggedIn() || !client.followPlayerCamera) return false;
        if (client.isWidgetTextInputActive() || this.keysTakenElsewhere()) return false;
        if (!hasKeyListener(widgets.getWidgetByUid(CHATBOX_UNIVERSE_UID))) return false;
        const vars = client.varManager;
        // Closing either screen with its input focused leaves its varc at 1.
        if (vars.getVarcInt(WORLDMAP_SEARCHING) === 1 && this.isOpen(WORLDMAP)) return false;
        if (vars.getVarcInt(DISPLAYNAME_INPUT_LISTENING) === 1 && this.isOpen(DISPLAYNAME_GROUP)) return false;
        if (this.isOpen(REPORTABUSE) || widgets.rootInterface === BUILD_MENU_GROUP || this.isOpen(BUILD_MENU_GROUP)) return false;
        return !(SEARCHING_VARBITS.every((id) => vars.getVarbit(id) === 1) && SEARCHABLE_GROUPS.some((id) => this.isOpen(id)));
    }

    /**
     * RuneLite's isDialogOpen: the chat line's own parts are hidden, as script 73 checks, or the bank
     * PIN is open. A chatbox hidden as a whole (closed chat) is not a dialogue.
     */
    private isDialogOpen(): boolean {
        const widgets = this.client.widgetManager;
        return this.isOpen(BANKPIN_KEYPAD) || CHAT_LINE_PARTS.some((uid) => {
            const part = widgets.getWidgetByUid(uid);
            return !part || part.hidden === true || part.isHidden === true;
        });
    }

    private isOpen(group: number): boolean {
        for (const parent of this.client.widgetManager.interfaceParents.values()) if ((parent.group | 0) === group) return true;
        return false;
    }

    private setTyping(typing: boolean): void {
        this.typing = typing;
        this.redrawPending = true;
    }
}

const isEnter = (event: KeyboardEvent): boolean => event.code === "Enter" || event.code === "NumpadEnter";

/** Enter, "/" or ":". By character, so they work on every keyboard layout (AltGr is Ctrl+Alt). */
function opensChat(event: KeyboardEvent): boolean {
    if (isEnter(event)) return true;
    return (event.key === "/" || event.key === ":") && event.ctrlKey === event.altKey && !event.metaKey;
}
