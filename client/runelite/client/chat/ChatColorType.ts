/** RuneLite's `ChatColorType`: a message type's normal or highlight colour, for `ChatMessageBuilder.append`. */
export class ChatColorType {
    static readonly NORMAL = new ChatColorType("NORMAL");
    static readonly HIGHLIGHT = new ChatColorType("HIGHLIGHT");

    private constructor(private readonly value: string) {}

    name(): string {
        return this.value;
    }
}
