import type { WidgetNode } from "./WidgetNode";

/** A new model takes the place of whatever head or player the widget showed. */
export function clearModelFlags(widget: WidgetNode): void {
    Object.assign(widget, {
        isNpcChathead: false,
        npcTypeId: undefined,
        isPlayerChathead: false,
        isPlayerModel: false,
        playerAppearance: undefined,
        playerModelKeepEquipment: undefined,
    });
}
