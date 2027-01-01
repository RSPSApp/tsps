import type { ChatMessageType } from "./ChatMessageType";

/** RuneLite's `net.runelite.api.MessageNode`: a line of the chatbox. Call `client.refreshChat()` after a change. */
export interface MessageNode {
    getId(): number;
    getType(): ChatMessageType;
    getName(): string;
    setName(name: string): void;
    /** The channel the message came through, or null. */
    getSender(): string | null;
    setSender(sender: string | null): void;
    getValue(): string;
    setValue(value: string): void;
    getRuneLiteFormatMessage(): string | null;
    /** Text the chatbox shows in place of the value. `ChatMessageBuilder` makes it. */
    setRuneLiteFormatMessage(message: string | null): void;
    /** When it arrived, in seconds since the epoch. */
    getTimestamp(): number;
    setTimestamp(seconds: number): void;
}
