// What the files in this folder use of the rest of the client, in one place.

// ---- What draws and listens ----
export type { ClientPlugin, OverlayMenuEntry, WidgetOverlay, WidgetOverlayDrawContext } from "../game/plugins/ClientPluginManager";
export type { SimpleMenuEntry } from "../ui/menu/MenuEngine";
export type { WidgetManager } from "../widgets/WidgetManager";
export type { WidgetNode } from "../widgets/WidgetNode";
export { ClientState } from "../game/ClientState";
/** Says something to the server, as the player would in the chat. */
export { sendChat } from "../network/serverConnection/outgoing/inventoryChat";

// ---- Windows ----
export { collectInputWidgetsAtPoint } from "../game/widgets/interaction/widgetClickProbe";

/** The running client, or nothing while it starts. */
export const client = (): any => (globalThis as any).__osrsClient;
