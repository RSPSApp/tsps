/** OSRS chatbox channel ids that trigger client-side actions. */
export const enum ChatMessageType {
    /** Yellow notice above the chat box. The client stamps CHAT_LASTBROADCAST_TIME on arrival. */
    BROADCAST = 14,
    /** Clicking this line makes the client send OPPLAYER2 (Trade). */
    TRADE_REQUEST = 101,
}
