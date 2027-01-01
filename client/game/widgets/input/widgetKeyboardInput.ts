import { processWidgetShortcutInput } from "./widgetShortcutInput";
import { chatHistory } from "../../../rs/cs2/ChatHistory";
import type { ScriptEvent } from "../../../rs/cs2/Cs2Vm";
import { Opcodes } from "../../../rs/cs2/Opcodes";
import { VARBIT_KEYBINDING_ESC_TO_CLOSE } from "../../../common/vars";
import { collectWidgetsWithKeyHandlers } from "../../../widgets/menu/utils";
import { ClientPacket, createPacket, queuePacket } from "../../../network/packet";
import { sendChat } from "../../../network/serverConnection/outgoing/inventoryChat";
import type { WidgetInputControllerDeps, WidgetInputFrame } from "./widgetInputTypes";
import type { WidgetManager } from "../../../widgets/WidgetManager";
import type { KeyEvent } from "../../InputManager";
import { ENTERED_AMOUNT, parseEnteredAmount } from "./enteredAmount";

/** chatbox:0, whose key listener (script 73) types into the chat line and sends it. */
const CHATBOX_TYPING_UID = (162 << 16) | 0;

/** Puts a typed key into a line of text, for the chat, the chatbox prompts and most search boxes. */
const TYPE_KEY_SCRIPT = 74;

/** Whether a key listener types the key. Every other one acts on it, as dialogue options and menus do. */
function typesText(deps: WidgetInputControllerDeps, w: any): boolean {
    // A plugin's listener gets every key.
    if (typeof w.onKey?.[0] === "function") return true;
    const script = deps.getCs2Vm().context.loadScript(w.eventHandlers?.onKey?.scriptId ?? w.onKey?.[0]);
    return !!script?.instructions.some((opcode, i) => opcode === Opcodes.APPEND_CHAR ||
        (opcode === Opcodes.INVOKE && script.intOperands[i] === TYPE_KEY_SCRIPT));
}

/** The frame's keys. Those of an edit on a phone's keyboard follow from what the game made of the last one. */
function* typedKeys(input: WidgetInputFrame["input"]): Generator<KeyEvent> {
    for (const keyEvent of input.keyEvents) {
        if (keyEvent.edit) yield* keyEvent.edit();
        else yield keyEvent;
    }
}

/** The dynamic child holding a build menu option's number, "1:", which script 1631 writes. */
const BUILD_OPTION_NUMBER_SLOT = 6;

/**
 * A number key picks the build menu option with that number, through the option's own key listener
 * (script 1632: flash, click sound, resume). Script 1631 numbers only the options the player can
 * build; false for any other key.
 */
function pickBuildMenuOption(
    deps: WidgetInputControllerDeps,
    widgetManager: WidgetManager,
    keyEvent: KeyEvent,
): boolean {
    const number = keyEvent.keyPressed - 48;
    if (number < 1 || number > 9) return false;
    for (const w of widgetManager.getGroup?.(458)?.widgetsByUid.values() ?? []) {
        if (!w.eventHandlers?.onKey || widgetManager.isEffectivelyHidden(w.uid)) continue;
        const label = w.children?.find((child) => child?.childIndex === BUILD_OPTION_NUMBER_SLOT);
        if (label?.text !== `${number}:`) continue;
        deps.getCs2Vm().invokeEventHandler(w, "onKey",
            { mouseX: 0, mouseY: 0, keyTyped: keyEvent.keyTyped, keyPressed: keyEvent.keyPressed });
        return true;
    }
    return false;
}

/** The construction build menu (458) is open: it owns every key. */
function isConstructionOpen(widgetManager: WidgetManager): boolean {
    return widgetManager.rootInterface === 458 || [...widgetManager.interfaceParents.values()]
        .some((parent) => (parent.group | 0) === 458);
}

export function processConstructionKeyboardInput(
    deps: WidgetInputControllerDeps,
    input: WidgetInputFrame["input"],
    widgetManager: WidgetManager,
): boolean {
    if (isConstructionOpen(widgetManager)) {
        // Script 73 rejects hidden chat layers before touching VarC 335.
        // The build modal has no text field: keep using the normal chat
        // buffer and sender without depending on its widget visibility.
        const vars = deps.getVarManager();
        const vm = deps.getCs2Vm();
        vm.inputDialogType = 0;
        vm.inputDialogWidgetId = -1;
        vm.inputDialogString = "";
        deps.setPendingInputDialogAction(null);
        deps.setPendingTradeQuantityAction(null);
        for (const keyEvent of typedKeys(input)) {
            const text = vars.getVarcString(335) ?? "";
            if (keyEvent.keyTyped === 13) {
                queuePacket(createPacket(ClientPacket.IF_CLOSE));
                deps.getCs2Vm().deferIfClose();
            } else if (keyEvent.keyTyped === 85) {
                vars.setVarcString(335, text.slice(0, -1));
            } else if (keyEvent.keyTyped === 84) {
                if (text.trim()) {
                    const friendsChat = text.startsWith("/") && !text.startsWith("//");
                    sendChat(friendsChat ? text.slice(1) : text, friendsChat ? "friends_chat" : "public", friendsChat ? 2 : 0);
                    vars.setVarcString(335, "");
                    vm.context?.hideMobileKeyboard?.(); // As script 73 does.
                }
            } else if (!text && !keyEvent.textOnly && pickBuildMenuOption(deps, widgetManager, keyEvent)) {
                // With a message already started, digits are part of it.
                continue;
            } else if (keyEvent.keyPressed >= 32 && text.length < 80) {
                vars.setVarcString(335, text + String.fromCharCode(keyEvent.keyPressed));
            }
        }
        const chat = widgetManager.findWidget(162, 0);
        if (chat) deps.executeScriptListener(chat, [223]); // Native chat-buffer redraw.
        return true;
    }
    return false;
}

/**
 * Varc MESLAYERMODE (VarClientID): the chatbox input mode, 0 when no prompt is open. Every prompt
 * mode is positive; before any prompt has been opened the varc is unset, which reads -1 here.
 */
const VARC_MESLAYERMODE = 5;

export function processWidgetKeyboardInput(
    deps: WidgetInputControllerDeps,
    frame: WidgetInputFrame,
    widgetManager: WidgetManager,
): void {
    const { input, mx, my } = frame;
    const shortcutMode = deps.getCs2Vm().widgetKeyInputMode;
    const dialogOwnsKeys = deps.getCs2Vm().inputDialogType > 1 ||
        deps.getPendingInputDialogAction() !== null || deps.getPendingTradeQuantityAction() !== null;
    const shortcutKeys = !dialogOwnsKeys && !isConstructionOpen(widgetManager)
        ? processWidgetShortcutInput(deps, frame, widgetManager) : new Set<number>();
    processWidgetKeyDownUpInput(deps, frame, widgetManager);
    if (input.keyEvents.length > 0) {
        if (processConstructionKeyboardInput(deps, input, widgetManager)) return;
        const dialogActive = (
            deps.getCs2Vm().inputDialogType > 1 ||
            deps.getPendingInputDialogAction() !== null ||
            deps.getPendingTradeQuantityAction() !== null
        );
        // A chatbox prompt the server opened (Enter amount, Enter name, a text answer: VarC
        // MESLAYERMODE is set to a mode) takes the keys, not a custom window's search box behind it.
        // Unset (-1 here, until a prompt first opens) is no prompt: a search box takes them.
        const chatboxPromptOpen = (deps.getVarManager().getVarcInt(VARC_MESLAYERMODE) | 0) > 0;
        const customInterfaceSearchHandled =
            !dialogActive && !chatboxPromptOpen &&
            deps.getCustomInterfaces().handleSearchKeyEvents(typedKeys(input));

        // Process keyboard input for active dialog before widget handlers
        if (dialogActive) {
            for (const keyEvent of typedKeys(input)) {
                // OSRS internal key codes: 84 = Enter, 85 = Backspace, 13 = Escape
                const OSRS_KEY_ENTER = 84;
                const OSRS_KEY_BACKSPACE = 85;
                const OSRS_KEY_ESCAPE = 13;

                if (keyEvent.keyTyped === OSRS_KEY_BACKSPACE) {
                    // Backspace - remove last character
                    if (deps.getCs2Vm().inputDialogString.length > 0) {
                        deps.getCs2Vm().inputDialogString = deps.getCs2Vm().inputDialogString.slice(
                            0,
                            -1,
                        );
                        // Update VarC string 335 (chatbox input) for CS2 scripts to read
                        deps.getVarManager().setVarcString(335, deps.getCs2Vm().inputDialogString);
                        // The native chatbox input overlay reads VarC 335.
                        // Do not inject a history line for pending trade X input.
                        if (!deps.getPendingTradeQuantityAction()) {
                            chatHistory.addMessage(
                                "game",
                                `Enter amount: ${deps.getCs2Vm().inputDialogString}_`,
                            );
                        }
                    }
                } else if (keyEvent.keyTyped === OSRS_KEY_ESCAPE) {
                    // Escape - cancel dialog
                    deps.getCs2Vm().inputDialogType = 0;
                    deps.getCs2Vm().inputDialogWidgetId = -1;
                    deps.getCs2Vm().inputDialogString = "";
                    deps.getVarManager().setVarcString(335, "");
                    // Clear any pending widget action since user cancelled
                    if (deps.getPendingInputDialogAction() || deps.getPendingTradeQuantityAction()) {
                        chatHistory.addMessage("game", "Input cancelled.");
                        console.log("[InputDialog] Cancelled, clearing pending action");
                        deps.setPendingInputDialogAction(null);
                        deps.setPendingTradeQuantityAction(null);
                    }
                } else if (keyEvent.keyTyped === OSRS_KEY_ENTER) {
                    // Enter - submit dialog
                    if (
                        deps.getCs2Vm().inputDialogString.length > 0 &&
                        deps.getCs2Vm().onInputDialogComplete
                    ) {
                        const value = parseEnteredAmount(deps.getCs2Vm().inputDialogString);
                        console.log(`[InputDialog] Submitting value: ${value}`);
                        deps.getCs2Vm().onInputDialogComplete?.("count", value);
                    } else if (deps.getPendingInputDialogAction() || deps.getPendingTradeQuantityAction()) {
                        // No input but pending action - cancel
                        chatHistory.addMessage("game", "No amount entered.");
                        deps.setPendingInputDialogAction(null);
                        deps.setPendingTradeQuantityAction(null);
                    }
                    // Clear dialog state
                    deps.getCs2Vm().inputDialogType = 0;
                    deps.getCs2Vm().inputDialogWidgetId = -1;
                    deps.getCs2Vm().inputDialogString = "";
                    deps.getVarManager().setVarcString(335, "");
                } else if (keyEvent.keyPressed > 0) {
                    const char = String.fromCharCode(keyEvent.keyPressed);
                    // Quantity dialogs take digits, then at most one k, m or b
                    if (
                        (deps.getPendingInputDialogAction() || deps.getPendingTradeQuantityAction()) &&
                        !ENTERED_AMOUNT.test(deps.getCs2Vm().inputDialogString + char)
                    ) {
                        continue;
                    }
                    // Limit input length (OSRS limits vary by dialog type, 12 for counts, 80 for names)
                    const maxLen = deps.getCs2Vm().inputDialogType === 3 ? 80 : 12;
                    if (deps.getCs2Vm().inputDialogString.length < maxLen) {
                        deps.getCs2Vm().inputDialogString += char;
                        // Update VarC string 335 for CS2 scripts to read
                        deps.getVarManager().setVarcString(335, deps.getCs2Vm().inputDialogString);
                        // The native chatbox input overlay reads VarC 335.
                        if (!deps.getPendingTradeQuantityAction()) {
                            chatHistory.addMessage(
                                "game",
                                `Enter amount: ${deps.getCs2Vm().inputDialogString}_`,
                            );
                        }
                    }
                }
            }

            // The dialog above is the sole owner of these key events.
            // Do not forward them to widget onKey listeners as well: the
            // chatbox input script would append the same digit a second time.
            return;
        }

        if (customInterfaceSearchHandled) {
            return;
        }

        // Escape closes the open modal when the "Esc closes current interface"
        // keybinding is enabled (varbit 4681, set from All Settings).
        const OSRS_KEY_ESCAPE = 13;
        if (
            input.keyEvents.some((keyEvent) => keyEvent.keyTyped === OSRS_KEY_ESCAPE) &&
            !shortcutKeys.has(OSRS_KEY_ESCAPE) && (shortcutMode === 0 || shortcutMode === undefined) &&
            deps.getVarManager().getVarbit(VARBIT_KEYBINDING_ESC_TO_CLOSE) !== 0
        ) {
            if (closeOpenModal(widgetManager, deps.getCs2Vm())) return;
        }

        const keyWidgetsByUid = collectVisibleKeyWidgets(frame, widgetManager);

        // Widget setters and variable transmit handlers redraw what actually changes.
        // A key listener alone must not force a full repaint (held camera keys repeat).
        for (const keyEvent of typedKeys(input)) {
            for (const w of keyWidgetsByUid.values()) {
                // WASD camera mode: dialogues and other listeners still get the key.
                if (keyEvent.chatBlocked && ((w.uid ?? 0) | 0) === CHATBOX_TYPING_UID) continue;
                if (keyEvent.textOnly && !typesText(deps, w)) continue;
                const keyCtx: Partial<ScriptEvent> = {
                    mouseX: mx - (w._absX ?? w.x ?? 0),
                    mouseY: my - (w._absY ?? w.y ?? 0),
                    keyTyped: keyEvent.keyTyped,
                    keyPressed: keyEvent.keyPressed,
                };
                if (w.eventHandlers?.onKey) {
                    deps.getCs2Vm().invokeEventHandler(w, "onKey", keyCtx);
                } else if (w.onKey) {
                    deps.executeScriptListener(w, w.onKey, keyCtx);
                }
            }
        }
    }
}

/**
 * Every visible widget with a key listener, from the root interface and the mounted
 * sub-interfaces (the chatbox input, for one), which are separate widget trees. Some trees
 * reach the same widget by two paths (IF1 `children` and parentUid-indexed children), so the
 * result is keyed by uid.
 */
function collectVisibleKeyWidgets(
    frame: WidgetInputFrame,
    widgetManager: WidgetManager,
    hasHandler?: (w: any) => boolean,
): Map<number, any> {
    const { allRoots, visibleMap, getStaticChildren } = frame;
    const keyWidgetsByUid = new Map<number, any>();
    const collect = (root: any) => {
        for (const w of collectWidgetsWithKeyHandlers(root, visibleMap, getStaticChildren, hasHandler)) {
            const uid = (w?.uid ?? 0) | 0;
            if (uid !== 0) keyWidgetsByUid.set(uid, w);
        }
    };
    for (const root of allRoots) collect(root);
    for (const [containerUid, parent] of widgetManager.interfaceParents) {
        if (!parent) continue;
        // Skip if the container (or any ancestor) is hidden.
        if (widgetManager.isEffectivelyHidden(containerUid)) continue;
        // Root interface is already covered by allRoots.
        if ((parent.group | 0) === (widgetManager.rootInterface | 0)) continue;
        for (const root of widgetManager.getAllGroupRoots(parent.group)) collect(root);
    }
    return keyWidgetsByUid;
}

const hasKeyDownOrUpListener = (w: any): boolean =>
    !!(w.eventHandlers?.onKeyDown || w.eventHandlers?.onKeyUp);

/**
 * Key-down and key-up listeners (if_setonkeydown / if_setonkeyup) run for every key pressed or
 * released this frame, with the key's code as event_keycode: the minimap's Ctrl+M opens the
 * World Map this way, and some interfaces follow Shift being held.
 */
function processWidgetKeyDownUpInput(
    deps: WidgetInputControllerDeps,
    frame: WidgetInputFrame,
    widgetManager: WidgetManager,
): void {
    const { input } = frame;
    if (input.keyDownCodes.length === 0 && input.keyUpCodes.length === 0) return;
    if (isConstructionOpen(widgetManager)) return;
    const widgets = collectVisibleKeyWidgets(frame, widgetManager, hasKeyDownOrUpListener);
    if (widgets.size === 0) return;
    const vm = deps.getCs2Vm();
    const dispatch = (codes: number[], eventType: "onKeyDown" | "onKeyUp") => {
        for (const keyCode of codes) {
            for (const w of widgets.values()) {
                if (!w.eventHandlers?.[eventType]) continue;
                vm.invokeEventHandler(w, eventType, {
                    mouseX: frame.mx - (w._absX ?? w.x ?? 0),
                    mouseY: frame.my - (w._absY ?? w.y ?? 0),
                    keyTyped: keyCode,
                    keyPressed: 0,
                });
            }
        }
    };
    dispatch(input.keyDownCodes, "onKeyDown");
    dispatch(input.keyUpCodes, "onKeyUp");
}

/** Whether a modal interface (bank, shop, ...) is open: what Esc and the B button would close. */
export function hasOpenModal(widgetManager: Pick<WidgetManager, "interfaceParents">): boolean {
    for (const parent of widgetManager.interfaceParents.values()) {
        if (parent && (parent.type === 0 || parent.type === 3)) return true;
    }
    return false;
}

/**
 * Closes the open modal interface (bank, shop, ...) as the server expects, returning whether one
 * was open. Shared by Esc and the controller's B button.
 */
export function closeOpenModal(
    widgetManager: Pick<WidgetManager, "interfaceParents">,
    cs2Vm: { deferIfClose(): void },
): boolean {
    if (!hasOpenModal(widgetManager)) return false;
    // IF_CLOSE (55): a 0-byte payload that decodes server-side to {type: "interface_close"},
    // handled in NetworkBuilder.ts via Player.closeInterruptibleInterfaces(). Esc and IF1 close
    // buttons (handleWidgetActionCloseButton) both close through here.
    queuePacket(createPacket(ClientPacket.IF_CLOSE));
    cs2Vm.deferIfClose();
    return true;
}
