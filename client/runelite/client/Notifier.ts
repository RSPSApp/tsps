import { ChatMessageType } from "@runelite/api/ChatMessageType";
import type { ConfigChanged } from "@runelite/api/events";

import { serviceWorkerReady } from "../../serviceWorkerRegistration";
import { ChatColorType } from "./chat/ChatColorType";
import { ChatMessageBuilder } from "./chat/ChatMessageBuilder";
import { QueuedMessage } from "./chat/QueuedMessage";
import { Notification as NotificationSetting } from "./config/Notification";

/** Where RuneLite's Notifier sends a notification here: the game's chat and the browser. */
type NotifierClient = { addGameMessage(message: string): void };

/** The part of ConfigManager the permission prompt listens to. */
type ConfigSource = { addListener(listener: (event: ConfigChanged) => void): () => void };

/** ChatColorType.HIGHLIGHT for a console message (opaque chatbox). */
const HIGHLIGHT = "ff0000";
const APP_NAME = "RuneLite";
/** How long an alert waits for a new visitor's worker; after that it is old news. */
const WORKER_WAIT_MS = 10_000;
/**
 * Keys of settings that turn a notification on: Ground Items' notify*, Chat Notifications'
 * notifyOn*, Boosts, Regen Meter and Idle Notifier's *Notification. Thresholds, word lists and
 * colours do not count.
 */
const NOTIFICATION_KEY = /notif/i;
/**
 * Idle Notifier's animationidle / interactionidle / movementidle. Only in its own group: runtime
 * keys elsewhere can end in "idle" too (Bank Tags' icon_<tag> for a tag named "idle").
 */
const IDLE_NOTIFIER_GROUP = "idlenotifier";
const IDLE_KEY = /idle$/i;
/** A mode setting set to notify (Implings' per-impling "Notify"). */
const NOTIFY_VALUE = /^notify$/i;
/** Values that leave a notification setting off. */
const OFF_VALUES = new Set(["", "false", "off", "none", "0"]);

let permissionAsked = false;

/** True when this change turns a notification setting on. */
export function turnsNotificationOn(group: string, key: string, value: string | undefined): boolean {
    if (value === undefined || OFF_VALUES.has(value.toLowerCase())) return false;
    if (NOTIFY_VALUE.test(value) || NOTIFICATION_KEY.test(key)) return true;
    return group === IDLE_NOTIFIER_GROUP && IDLE_KEY.test(key);
}

function canAskPermission(): boolean {
    return typeof window !== "undefined" && typeof Notification !== "undefined"
        && Notification.permission === "default";
}

function requestPermission(): void {
    try {
        void Notification.requestPermission()?.catch(() => {});
    } catch {}
}

/**
 * The browser asks for notification permission only after a user gesture, so it is asked on the
 * first click in the page after something first wants to notify.
 */
function askPermissionOnNextClick(): void {
    if (permissionAsked || !canAskPermission()) return;
    permissionAsked = true;
    window.addEventListener("pointerdown", requestPermission, { once: true, capture: true });
}

/** True while the page has a user gesture to spend (always true where the browser cannot say). */
function hasUserActivation(): boolean {
    const activation = typeof navigator === "undefined"
        ? undefined
        : (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    return activation === undefined || activation.isActive;
}

/**
 * Asks for notification permission on the click that turns a notification setting on, so the
 * prompt comes while the player is choosing notifications, not on a later unrelated click after
 * the first notification was already lost. A change from another tab (no gesture) is ignored.
 * It asks once: while the answer is "default", every matching change (each keystroke in a number
 * field) would otherwise prompt again, and Chrome blocks a site whose prompts keep being dismissed.
 * The next-click fallback (askPermissionOnNextClick) still asks once more.
 */
export function watchNotificationSettings(config: ConfigSource): () => void {
    let asked = false;
    return config.addListener((event) => {
        if (asked) return;
        if (!turnsNotificationOn(event.getGroup(), event.getKey(), event.getNewValue())) return;
        if (!canAskPermission() || !hasUserActivation()) return;
        // The next-click fallback stays armed: a dismissed prompt leaves the permission "default".
        asked = true;
        requestPermission();
    });
}

/** Browser notifications are for a game that is hidden or unfocused, once allowed. */
function wantsNotification(): boolean {
    // Another desktop window can take focus without making this page hidden.
    return Notification.permission === "granted" && (document.hidden || !document.hasFocus());
}

/**
 * Shows the browser notification; a click brings this tab forward. Android Chrome refuses
 * `new Notification()`, so there the service worker shows it. The worker gets the text as a
 * message, because that tells it which tab a click belongs to.
 */
async function show(message: string): Promise<void> {
    try {
        const notification = new Notification(APP_NAME, { body: message });
        notification.onclick = () => {
            window.focus();
            notification.close();
        };
        return;
    } catch {}
    await Promise.race([serviceWorkerReady, new Promise((resolve) => setTimeout(resolve, WORKER_WAIT_MS))]);
    // Asked for anew: another tab may have registered the worker since this one tried.
    const registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
    if (wantsNotification()) registration?.active?.postMessage({ title: APP_NAME, body: message });
}

/** A notification as a chat message: a highlighted line from the client. */
export function notificationMessage(message: string): QueuedMessage {
    return QueuedMessage.builder()
        .type(ChatMessageType.CONSOLE)
        .name(APP_NAME)
        .runeLiteFormattedMessage(new ChatMessageBuilder().append(ChatColorType.HIGHLIGHT).append(message).build())
        .build();
}

/**
 * RuneLite's Notifier (`inject(Notifier)`): a highlighted chat message, and (in place of the tray
 * notification) a browser notification while the game is hidden or unfocused, once allowed.
 */
export class Notifier {
    /** `showInChat` adds the chat message; without it the client adds a game message. */
    constructor(private readonly client: NotifierClient, private readonly showInChat?: (message: string) => void) {}

    notify(message: string): void;
    /** Notifies only when the setting is on. */
    notify(setting: NotificationSetting, message: string): void;
    notify(first: string | NotificationSetting, second?: string): void {
        if (first instanceof NotificationSetting && !first.isEnabled()) return;
        const message = first instanceof NotificationSetting ? second! : first;
        try {
            if (this.showInChat) this.showInChat(message);
            else this.client.addGameMessage(`<col=${HIGHLIGHT}>${message}</col>`);
        } catch {}
        if (typeof Notification === "undefined" || typeof document === "undefined") return;
        if (Notification.permission === "default") {
            askPermissionOnNextClick();
            return;
        }
        if (wantsNotification()) void show(message);
    }
}
