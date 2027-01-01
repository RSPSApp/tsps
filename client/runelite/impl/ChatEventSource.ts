import { ChatMessage } from "@runelite/api/events";
import type { ChatHistoryStore } from "../../rs/cs2/ChatHistory";
import { fromEngineMessage, messageNode } from "./MessageNodeImpl";

/**
 * Posts a ChatMessage for every line that enters the chat history: the server's, public chat, a
 * script's and a plugin's. Dialogue pages come from the server as type 114, so opening their
 * interface must not post them again. The event has the text as it came, also when a plugin has
 * rewritten the line by then; its message node has what is shown.
 */
export function bindChatEvents(history: ChatHistoryStore, post: (event: ChatMessage) => void): () => void {
    const added: Parameters<typeof history.addedListeners.add>[0] = (message, received) => {
        const node = messageNode(message), [type, text] = fromEngineMessage(received);
        post(new ChatMessage(type, received.from, text, received.prefix || null, node, node.getTimestamp()));
    };
    history.addedListeners.add(added);
    return () => history.addedListeners.delete(added);
}
