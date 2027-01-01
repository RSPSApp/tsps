import { ChatMessage } from "@runelite/api/events";
import type { ChatHistoryStore } from "../../rs/cs2/ChatHistory";
import { messageNode } from "./MessageNodeImpl";

/**
 * Posts a ChatMessage for every line that enters the chat history: the server's, public chat, a
 * script's and a plugin's. Dialogue pages come from the server as type 114, so opening their
 * interface must not post them again.
 */
export function bindChatEvents(history: ChatHistoryStore, post: (event: ChatMessage) => void): () => void {
    const added: Parameters<typeof history.addedListeners.add>[0] = (message) => {
        const node = messageNode(message);
        post(new ChatMessage(node.getType(), node.getName(), node.getValue(), node.getSender(), node, node.getTimestamp()));
    };
    history.addedListeners.add(added);
    return () => history.addedListeners.delete(added);
}
