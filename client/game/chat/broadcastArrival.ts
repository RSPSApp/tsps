import { ChatMessageType } from "../../common/chat/ChatMessageType";
import { CHAT_LASTBROADCAST_TIME } from "../../runelite/api/gameval/VarClientID";

/**
 * Live OSRS stamps varc 55 (CHAT_LASTBROADCAST_TIME) to the client clock when a type-14
 * message arrives. ChatSplitBuilder then draws that line in yellow above the chat box
 * while the stamp is newer than varc 202 and within 3000 clocks (~60s).
 */
export function stampBroadcastArrival(
    chatType: number | undefined,
    setVarcInt: (id: number, value: number) => void,
    clock: number,
): void {
    if (chatType === ChatMessageType.BROADCAST) {
        setVarcInt(CHAT_LASTBROADCAST_TIME, clock);
    }
}
