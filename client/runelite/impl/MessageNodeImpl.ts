import { ChatMessageType } from "@runelite/api/ChatMessageType";
import type { IterableHashTable } from "@runelite/api/IterableHashTable";
import type { MessageNode } from "@runelite/api/MessageNode";
import type { ChatHistoryStore, ChatMessage } from "../../rs/cs2/ChatHistory";

/** Group Ironman chat comes in as clan chat with this before the text. */
const GROUP_MARK = "|";
const GROUP_TYPES = new Map<number, ChatMessageType>([
    [ChatMessageType.CLAN_CHAT, ChatMessageType.CLAN_GIM_CHAT],
    [ChatMessageType.CLAN_MESSAGE, ChatMessageType.CLAN_GIM_MESSAGE],
]);

const nodes = new WeakMap<ChatMessage, MessageNodeImpl>();

/** The same node for a message each time. */
export function messageNode(message: ChatMessage): MessageNodeImpl {
    let node = nodes.get(message);
    if (!node) nodes.set(message, node = new MessageNodeImpl(message));
    return node;
}

/** The type and text the engine keeps for a plugin's message. */
export function toEngineMessage(type: ChatMessageType, value: string): [type: number, text: string] {
    for (const [clan, group] of GROUP_TYPES) if (type === group) return [clan, GROUP_MARK + value];
    return [type, value];
}

/** The type and text a plugin gets for one of the engine's. */
export function fromEngineMessage({ type, text }: Pick<ChatMessage, "type" | "text">): [type: ChatMessageType, value: string] {
    const group = text.startsWith(GROUP_MARK) ? GROUP_TYPES.get(type) : undefined;
    return group === undefined ? [type as ChatMessageType, text] : [group, text.slice(GROUP_MARK.length)];
}

class MessageNodeImpl implements MessageNode {
    constructor(readonly message: ChatMessage) {}

    private isGroup(): boolean {
        return fromEngineMessage(this.message)[0] !== this.message.type;
    }

    getId(): number {
        return this.message.uid;
    }

    getType(): ChatMessageType {
        return fromEngineMessage(this.message)[0];
    }

    getName(): string {
        return this.message.from;
    }

    setName(name: string): void {
        this.message.from = name;
    }

    getSender(): string | null {
        return this.message.prefix || null;
    }

    setSender(sender: string | null): void {
        this.message.prefix = sender ?? "";
    }

    getValue(): string {
        return fromEngineMessage(this.message)[1];
    }

    setValue(value: string): void {
        this.message.text = this.isGroup() ? GROUP_MARK + value : value;
    }

    getRuneLiteFormatMessage(): string | null {
        const format = this.message.runeLiteFormatMessage ?? null;
        return this.isGroup() && format?.startsWith(GROUP_MARK) ? format.slice(GROUP_MARK.length) : format;
    }

    setRuneLiteFormatMessage(message: string | null): void {
        // Marked as the text is, for what reads it from the history.
        this.message.runeLiteFormatMessage = message !== null && this.isGroup() ? GROUP_MARK + message : message;
    }

    getTimestamp(): number {
        return Math.floor(this.message.timestamp / 1000);
    }

    setTimestamp(seconds: number): void {
        this.message.timestamp = seconds * 1000;
    }
}

/** `client.getMessages()`: every message in the chat history by id, oldest first. */
export function messageTable(history: ChatHistoryStore): IterableHashTable<MessageNode> {
    return {
        get(hash) {
            const message = history.getByUid(hash);
            return message ? messageNode(message) : null;
        },
        put(node, hash) {
            history.putMessageHash((node as MessageNodeImpl).message, BigInt(hash));
        },
        *[Symbol.iterator]() {
            for (const message of history.getAllMessageNodes()) yield messageNode(message);
        },
    };
}
