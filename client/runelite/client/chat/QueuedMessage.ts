import type { ChatMessageType } from "@runelite/api/ChatMessageType";

interface QueuedMessageFields {
    type?: ChatMessageType;
    value?: string;
    name?: string;
    sender?: string | null;
    runeLiteFormattedMessage?: string;
    timestamp?: number;
}

/** RuneLite's `QueuedMessage`: a chat message for `ChatMessageManager.queue`, made with `builder()`. */
export class QueuedMessage {
    constructor(readonly type: ChatMessageType, private readonly fields: Readonly<QueuedMessageFields>) {}

    static builder(): QueuedMessageBuilder {
        return new QueuedMessageBuilder();
    }

    getType(): ChatMessageType {
        return this.type;
    }

    getValue(): string | null {
        return this.fields.value ?? null;
    }

    getName(): string | null {
        return this.fields.name ?? null;
    }

    getSender(): string | null {
        return this.fields.sender ?? null;
    }

    getRuneLiteFormattedMessage(): string | null {
        return this.fields.runeLiteFormattedMessage ?? null;
    }

    /** Seconds since the epoch, or 0 for the moment it is added. */
    getTimestamp(): number {
        return this.fields.timestamp ?? 0;
    }
}

class QueuedMessageBuilder {
    private readonly fields: QueuedMessageFields = {};

    type(type: ChatMessageType): this {
        this.fields.type = type;
        return this;
    }

    value(value: string): this {
        this.fields.value = value;
        return this;
    }

    name(name: string): this {
        this.fields.name = name;
        return this;
    }

    sender(sender: string | null): this {
        this.fields.sender = sender;
        return this;
    }

    runeLiteFormattedMessage(message: string): this {
        this.fields.runeLiteFormattedMessage = message;
        return this;
    }

    timestamp(seconds: number): this {
        this.fields.timestamp = seconds;
        return this;
    }

    build(): QueuedMessage {
        const { type } = this.fields;
        if (type === undefined) throw new Error("A QueuedMessage needs a type");
        return new QueuedMessage(type, { ...this.fields });
    }
}
