/*
 * Copyright (c) 2017, Tomas Slusny <slusnucky@gmail.com>
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
 * ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
import { ChatMessageType as T } from "@runelite/api/ChatMessageType";
import type { ChatMessageType } from "@runelite/api/ChatMessageType";
import type { Client } from "@runelite/api/Client";
import * as VarbitID from "@runelite/api/gameval/VarbitID";
import * as V from "@runelite/api/gameval/VarPlayerID";
import type { QueuedMessage } from "./QueuedMessage";

const TUTORIAL_ISLAND_REGIONS = new Set([12336, 12335, 12592, 12080, 12079, 12436]);
const CLOSING_COLOR_TAG = "</col>";

/** A pair is for the opaque chatbox and the see-through one. */
type Pair = readonly [opaque: number, transparent: number];

/** What `<colNORMAL>` and `<colHIGHLIGHT>` become in a type's messages. */
interface TypeColors {
    normal: Pair;
    highlight: Pair;
    /** The varps of the player's own choice in the game's settings: the colour plus 1, or 0 for none. */
    settings?: Pair;
}

const PUBLIC: TypeColors = {
    normal: [0x0000ff, 0x9090ff], highlight: [0x000000, 0xffffff],
    settings: [V.OPTION_CHAT_COLOUR_PUBLIC_OPAQUE, V.OPTION_CHAT_COLOUR_PUBLIC_TRANSPARENT],
};
const PRIVATE: TypeColors = {
    normal: [0x7f0000, 0xbf2020], highlight: [0x002783, 0xffffff],
    settings: [V.OPTION_CHAT_COLOUR_PRIVATE_OPAQUE, V.OPTION_CHAT_COLOUR_PRIVATE_TRANSPARENT],
};
const CHANNEL = { normal: [0x7f0000, 0xef5050], highlight: [0x000000, 0xffffff] } satisfies TypeColors;
const CHANNEL_INFO = { normal: [0x000000, 0xffffff], highlight: [0xff0000, 0xff0000] } satisfies TypeColors;
const EXAMINE: TypeColors = { normal: [0x000000, 0xffffff], highlight: [0x0000ff, 0x00ff00] };

/** Other types, game messages among them, have no colours of their own: both tags do nothing there. */
const COLORS = new Map<ChatMessageType, TypeColors>([
    [T.PUBLICCHAT, PUBLIC], [T.MODCHAT, PUBLIC],
    [T.PRIVATECHAT, PRIVATE], [T.PRIVATECHATOUT, PRIVATE], [T.MODPRIVATECHAT, PRIVATE],
    [T.FRIENDSCHAT, { ...CHANNEL, settings: [V.OPTION_CHAT_COLOUR_FRIENDSCHAT_OPAQUE, V.OPTION_CHAT_COLOUR_FRIENDSCHAT_TRANSPARENT] }],
    [T.CLAN_CHAT, { ...CHANNEL, settings: [V.OPTION_CHAT_COLOUR_CLANCHAT_OPAQUE, V.OPTION_CHAT_COLOUR_CLANCHAT_TRANSPARENT] }],
    [T.CLAN_GUEST_CHAT, { ...CHANNEL, settings: [V.OPTION_CHAT_COLOUR_GUESTCLAN_OPAQUE, V.OPTION_CHAT_COLOUR_GUESTCLAN_TRANSPARENT] }],
    [T.CLAN_GIM_CHAT, { ...CHANNEL, settings: [V.OPTION_CHAT_COLOUR_GIMCHAT_OPAQUE, V.OPTION_CHAT_COLOUR_GIMCHAT_TRANSPARENT] }],
    [T.FRIENDSCHATNOTIFICATION, CHANNEL_INFO], [T.CLAN_GUEST_MESSAGE, CHANNEL_INFO],
    [T.CLAN_MESSAGE, { ...CHANNEL_INFO, settings: [V.OPTION_CHAT_COLOUR_CLANBROADCAST_OPAQUE, V.OPTION_CHAT_COLOUR_CLANBROADCAST_TRANSPARENT] }],
    [T.CLAN_GIM_MESSAGE, { ...CHANNEL_INFO, settings: [V.OPTION_CHAT_COLOUR_GIMBROADCAST_OPAQUE, V.OPTION_CHAT_COLOUR_GIMBROADCAST_TRANSPARENT] }],
    [T.CONSOLE, { normal: [0x000000, 0xffffff], highlight: [0xef1020, 0xef1020] }],
    [T.ITEM_EXAMINE, EXAMINE], [T.NPC_EXAMINE, EXAMINE], [T.OBJECT_EXAMINE, EXAMINE],
]);

const colorTag = (rgb: number): string => `<col=${rgb.toString(16).padStart(6, "0")}>`;

/** RuneLite's `ChatMessageManager` (`inject(ChatMessageManager)`): adds plugins' messages to the chatbox. */
export class ChatMessageManager {
    private queued: QueuedMessage[] = [];

    constructor(private readonly client: Client) {}

    queue(message: QueuedMessage): void {
        this.queued.push(message);
    }

    /** Adds what was queued before now. The client calls this each client tick. */
    process(): void {
        if (this.queued.length === 0) return;
        const messages = this.queued;
        // A plugin that answers a message with another one is heard on the next tick.
        this.queued = [];
        for (const message of messages) {
            // A listener's error must not lose the other messages.
            try {
                this.add(message);
            } catch (error) {
                console.error("[ChatMessageManager] A message could not be added", error);
            }
        }
    }

    private add(message: QueuedMessage): void {
        const player = this.client.getLocalPlayer();
        if (player && TUTORIAL_ISLAND_REGIONS.has(player.getWorldLocation().getRegionID())) return;

        const formatted = message.getRuneLiteFormattedMessage();
        const line = this.client.addChatMessage(
            message.getType(), message.getName() ?? "", formatted ?? message.getValue() ?? "", message.getSender());
        line.setRuneLiteFormatMessage(formatted);
        if (message.getTimestamp() !== 0) line.setTimestamp(message.getTimestamp());
    }

    /** The chatbox scripts' "chatMessageBuilding": puts a line's RuneLite text, with its colours, in place of its value. */
    onScriptCallback(eventName: string): void {
        if (eventName !== "chatMessageBuilding") return;
        const ints = this.client.getIntStack(), intSize = this.client.getIntStackSize();
        const node = this.client.getMessages().get(ints[intSize - 1]);
        const format = node?.getRuneLiteFormatMessage();
        if (!node || format === null || format === undefined) return;
        const type = node.getType();
        const mark = type === T.CLAN_GIM_CHAT || type === T.CLAN_GIM_MESSAGE ? "|" : "";
        this.client.getObjectStack()[this.client.getObjectStackSize() - 2] =
            mark + this.formatRuneLiteMessage(format, type, ints[intSize - 2] === 1);
    }

    /** `splitPrivate`: a line of the split private chat, which has its own colour. */
    formatRuneLiteMessage(format: string, type: ChatMessageType, splitPrivate: boolean): string {
        const colors = COLORS.get(type);
        if (!colors) return format;
        const background = this.client.isResized() && this.client.getVarbitValue(VarbitID.CHATBOX_TRANSPARENCY) !== 0 ? 1 : 0;
        const chosen = colors.settings ? this.client.getVarpValue(colors.settings[background]) : 0;
        const normal = splitPrivate ? CLOSING_COLOR_TAG : colorTag(chosen !== 0 ? chosen - 1 : colors.normal[background]);
        return format.replaceAll("<colNORMAL>", normal).replaceAll("<colHIGHLIGHT>", colorTag(colors.highlight[background]));
    }
}
