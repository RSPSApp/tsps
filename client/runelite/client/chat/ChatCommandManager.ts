/*
 * Copyright (c) 2019, Adam <Adam@sigterm.info>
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
import { ChatMessageType } from "@runelite/api/ChatMessageType";
import { ChatMessage } from "@runelite/api/events";
import type { EventBus } from "@runelite/client/eventbus/EventBus";

/** What players say, and not the game, nor a repeated line. */
const SAID: ReadonlySet<number> = new Set([
    ChatMessageType.PUBLICCHAT, ChatMessageType.MODCHAT, ChatMessageType.FRIENDSCHAT, ChatMessageType.PRIVATECHAT, ChatMessageType.MODPRIVATECHAT,
    ChatMessageType.PRIVATECHATOUT, ChatMessageType.CLAN_CHAT, ChatMessageType.CLAN_GUEST_CHAT, ChatMessageType.CLAN_GIM_CHAT,
]);

/** Gets the message and its text, the command included. */
export type ChatCommandHandler = (chatMessage: ChatMessage, message: string) => unknown;

/**
 * RuneLite's ChatCommandManager: runs a function when anyone in the chat says a command, such as
 * `!kc`. The function usually puts the answer in the message's node.
 */
export class ChatCommandManager {
    private readonly commands = new Map<string, { execute: ChatCommandHandler; isAsync: boolean }>();

    constructor(eventBus: EventBus) {
        eventBus.subscribe(ChatMessage, (event) => this.onChatMessage(event));
    }

    registerCommand(command: string, execute: ChatCommandHandler): void {
        this.commands.set(command.toLowerCase(), { execute, isAsync: false });
    }

    /** Runs it after the line is in the chatbox. */
    registerCommandAsync(command: string, execute: ChatCommandHandler): void {
        this.commands.set(command.toLowerCase(), { execute, isAsync: true });
    }

    unregisterCommand(command: string): void {
        this.commands.delete(command.toLowerCase());
    }

    private onChatMessage(event: ChatMessage): void {
        if (!SAID.has(event.getType())) return;
        const message = event.getMessage(), name = message.split(" ", 1)[0].toLowerCase();
        const command = this.commands.get(name);
        if (!command) return;
        const run = async () => {
            try {
                await command.execute(event, message);
            } catch (error) {
                console.error(`[ChatCommandManager] ${name} failed`, error);
            }
        };
        if (command.isAsync) setTimeout(run);
        else void run();
    }
}
