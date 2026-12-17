/**
 * Chat operations
 *
 * Stack behavior per opcode (from reference):
 * 5000 CHAT_GETFILTER_PUBLIC: pop 0, push 1 int (publicChatMode)
 * 5001 CHAT_SETFILTER: pop 3 ints (public, private, trade), push 0
 * 5002 CHAT_SENDABUSEREPORT: pop 1 string + 2 ints, push 0
 * 5003 CHAT_GETHISTORY_BYTYPEANDLINE: pop 2 ints, push 3 ints + 3 strings
 * 5004 CHAT_GETHISTORY_BYUID: pop 1 int, push 3 ints + 3 strings
 * 5005 CHAT_GETFILTER_PRIVATE: pop 0, push 1 int (privateChatMode, -1 if null)
 * 5008 CHAT_SENDPUBLIC: pop 1 string + 1 int, push 0
 * 5009 CHAT_SENDPRIVATE: pop 2 strings, push 0
 * 5010 CHAT_SENDCLAN: pop 1 string + 2 ints, push 0
 * 5015 CHAT_PLAYERNAME: pop 0, push 1 string
 * 5016 CHAT_GETFILTER_TRADE: pop 0, push 1 int (tradeChatMode)
 * 5017 CHAT_GETHISTORYLENGTH: pop 1 int, push 1 int
 * 5018 CHAT_GETNEXTUID: pop 1 int, push 1 int
 * 5019 CHAT_GETPREVUID: pop 1 int, push 1 int
 * 5020 DOCHEAT: pop 1 string, push 0
 * 5021 CHAT_SETMESSAGEFILTER: pop 1 string, push 0
 * 5022 CHAT_GETMESSAGEFILTER: pop 0, push 1 string
 * 5023 WRITECONSOLE: pop 1 string, push 0
 * 5024 CHAT_SETTIMESTAMPS: pop 1 int, push 0
 * 5025 CHAT_GETTIMESTAMPS: pop 0, push 1 int
 * 5030 CHAT_GETHISTORYEX_BYTYPEANDLINE: pop 2 ints, push 4 ints + 4 strings
 * 5031 CHAT_GETHISTORYEX_BYUID: pop 1 int, push 4 ints + 4 strings
 * The 7th value of the four history ops is the timestamp string proc 4742 affixes to a line
 * when chat_gettimestamps != 0 (setting 119 "Chat timestamps"); the 8th is its epoch seconds.
 */
import { LISTENED_CLAN_TYPE, OWN_CLAN_TYPE } from "../../../common/social/Clans";
import { VARBIT_ROOF_REMOVAL } from "../../../common/vars";
import { sendChat, sendChatFilter, sendClanChat, sendPrivateMessage, sendReportAbuse } from "../../../network/ServerConnection";
import { chatHistory, formatChatTimestamp } from "../ChatHistory";
import { Opcodes } from "../Opcodes";
import { listHasPlayer } from "../SocialSort";
import type { HandlerContext, HandlerMap } from "./HandlerTypes";

/** What chat_send passes to chat_sendclan for a clan the player belongs to. */
const CLAN_CHAT_TYPE = 3;
/** chat_send's guest line (`///`, chatbox mode 3). */
const GUEST_CHAT_TYPE = 4;

/**
 * The 6th value of the chat history instructions: 1 when the sender is a friend, 2 when ignored,
 * else 0. It follows the lists as they are now, so adding or removing a friend re-colours the
 * lines already in the chatbox.
 */
function senderStatus(ctx: HandlerContext, sender: string): number {
    if (!sender) return 0;
    if (listHasPlayer(ctx.friendList, sender)) return 1;
    return listHasPlayer(ctx.ignoreList, sender) ? 2 : 0;
}

/** The chat type of a line the client itself prints (console output). */
const CONSOLE_CHAT_TYPE = 99;

/**
 * The commands the client acts on itself before the line goes to the server: `::toggleroof`,
 * `::renderself`, `::mouseovertext` and `::displayfps` each flip a client setting. Names match
 * whatever the case.
 */
function runClientCommand(ctx: HandlerContext, command: string, osrsClient: any): void {
    if (!osrsClient) return;
    const name = command.toLowerCase();
    if (name === "toggleroof") {
        const hidden = osrsClient.roofsHidden !== true;
        osrsClient.setRoofsHidden?.(hidden);
        // The settings interface reads the roof setting from its varbit.
        try {
            ctx.varManager?.setVarbit?.(VARBIT_ROOF_REMOVAL, hidden ? 1 : 0);
        } catch {
            /* varManager optional on some hosts */
        }
        chatHistory.addMessage(
            CONSOLE_CHAT_TYPE,
            hidden ? "Roofs are now all hidden" : "Roofs will only be removed selectively",
        );
    } else if (name === "renderself") {
        osrsClient.renderSelf = osrsClient.renderSelf === false;
    } else if (name === "mouseovertext") {
        osrsClient.showMouseOverText = osrsClient.showMouseOverText === false;
    } else if (name === "displayfps") {
        osrsClient.toggleDisplayFps?.();
    }
}

export function registerChatOps(handlers: HandlerMap): void {
    // CHAT_GETFILTER_PUBLIC (5000): Returns public chat mode
    handlers.set(Opcodes.CHAT_GETFILTER_PUBLIC, (ctx) => {
        ctx.pushInt(ctx.publicChatMode);
    });

    // CHAT_SETFILTER (5001): Sets all three chat filters
    // Pops: publicMode, privateMode, tradeMode
    handlers.set(Opcodes.CHAT_SETFILTER, (ctx) => {
        ctx.intStackSize -= 3;
        const publicMode = ctx.intStack[ctx.intStackSize];
        const privateMode = ctx.intStack[ctx.intStackSize + 1];
        const tradeMode = ctx.intStack[ctx.intStackSize + 2];

        // Update local state
        ctx.publicChatMode = publicMode;
        ctx.privateChatMode = privateMode;
        ctx.tradeChatMode = tradeMode;

        sendChatFilter(publicMode, privateMode, tradeMode);
        ctx.setChatFilter?.(publicMode, privateMode, tradeMode);
    });

    // CHAT_SENDABUSEREPORT (5002): the report form's submit (interface 875, script 5105).
    // Pops: 1 string (reported name), 2 ints (rule, mute flag). The native op sends
    // SEND_SNAPSHOT with the rule id one less than the script's value (RSProx SendSnapshot).
    handlers.set(Opcodes.CHAT_SENDABUSEREPORT, (ctx) => {
        const name = ctx.stringStack[--ctx.stringStackSize];
        ctx.intStackSize -= 2;
        const rule = ctx.intStack[ctx.intStackSize] | 0;
        const muteFlag = ctx.intStack[ctx.intStackSize + 1] | 0;
        sendReportAbuse(name ?? "", rule - 1, muteFlag === 1);
    });

    // CHAT_GETHISTORY_BYTYPEANDLINE (5003): Gets message by type and line
    // Pops: type, line (2 ints)
    // Pushes: count, cycle, sender, prefix, text, friendStatus, timestamp_str, timestamp_int (4 ints + 4 strings)
    // Note: Real CS2 scripts expect 8 values, not 6 as originally documented
    handlers.set(Opcodes.CHAT_GETHISTORY_BYTYPEANDLINE, (ctx) => {
        ctx.intStackSize -= 2;
        const type = ctx.intStack[ctx.intStackSize];
        const line = ctx.intStack[ctx.intStackSize + 1];

        const msg = chatHistory.getFullByTypeAndLine(type, line);
        if (msg) {
            ctx.pushInt(msg.count);
            ctx.pushInt(msg.cycle);
            ctx.pushString(msg.sender);
            ctx.pushString(msg.prefix);
            ctx.pushString(msg.text);
            ctx.pushInt(senderStatus(ctx, msg.sender));
            ctx.pushString(formatChatTimestamp(msg.timestamp, ctx.chatTimestampMode)); // affixed by proc 4742
            ctx.pushInt(Math.floor(msg.timestamp / 1000)); // arrival, seconds since the epoch
        } else {
            ctx.pushInt(-1);
            ctx.pushInt(0);
            ctx.pushString("");
            ctx.pushString("");
            ctx.pushString("");
            ctx.pushInt(0);
            ctx.pushString("");
            ctx.pushInt(0);
        }
    });

    // CHAT_GETHISTORY_BYUID (5004): Gets message by UID
    // Pops: uid (1 int)
    // Pushes: type, cycle, sender, prefix, text, friendStatus, timestamp_str, timestamp_int (4 ints + 4 strings)
    // Note: Real CS2 scripts expect 8 values, not 6 as originally documented
    handlers.set(Opcodes.CHAT_GETHISTORY_BYUID, (ctx) => {
        const uid = ctx.intStack[--ctx.intStackSize];
        const msg = chatHistory.getByUid(uid);

        if (msg) {
            ctx.pushInt(msg.type);
            ctx.pushInt(msg.cycle);
            ctx.pushString(msg.from);
            ctx.pushString(msg.prefix);
            ctx.pushString(msg.text);
            ctx.pushInt(senderStatus(ctx, msg.from));
            ctx.pushString(formatChatTimestamp(msg.timestamp, ctx.chatTimestampMode)); // affixed by proc 4742
            ctx.pushInt(Math.floor(msg.timestamp / 1000)); // arrival, seconds since the epoch
        } else {
            ctx.pushInt(-1);
            ctx.pushInt(0);
            ctx.pushString("");
            ctx.pushString("");
            ctx.pushString("");
            ctx.pushInt(0);
            ctx.pushString("");
            ctx.pushInt(0);
        }
    });

    // CHAT_GETFILTER_PRIVATE (5005): Returns private chat mode (-1 if not set)
    handlers.set(Opcodes.CHAT_GETFILTER_PRIVATE, (ctx) => {
        ctx.pushInt(ctx.privateChatMode);
    });

    // CHAT_SENDPUBLIC (5008): Sends public or legacy Chat-channel messages.
    // Revision 237's cached script uses chat type 2 and prepends "/" for the
    // legacy channel; CHAT_SENDCLAN is reserved for the newer Clan channels.
    // Type 1 is autochat: the cache timer (proc 552) repeats the phrase in
    // varcstring 358 every 150 client cycles, and the encoder flags it so
    // listeners see message type 90/91 rather than ordinary public chat.
    // Pops: message (string), type (int)
    handlers.set(Opcodes.CHAT_SENDPUBLIC, (ctx) => {
        const message = ctx.stringStack[--ctx.stringStackSize];
        const chatType = ctx.intStack[--ctx.intStackSize];
        const friendsChatMessage =
            chatType === 2 && message?.startsWith("/") ? message.slice(1) : message;
        if (friendsChatMessage?.trim()) {
            sendChat(
                friendsChatMessage,
                chatType === 2 ? "friends_chat" : "public",
                chatType | 0,
            );
            // Clear the chat input buffer (varcstring 335) after sending
            ctx.varManager.setVarcString(335, "");
        }
    });

    // CHAT_SENDPRIVATE (5009): Sends private message
    // Pops: recipient (string), message (string)
    handlers.set(Opcodes.CHAT_SENDPRIVATE, (ctx) => {
        ctx.stringStackSize -= 2;
        const recipient = ctx.stringStack[ctx.stringStackSize];
        const message = ctx.stringStack[ctx.stringStackSize + 1];
        sendPrivateMessage(recipient, message);
    });

    // CHAT_SENDCLAN (5010): a line for one of the modern Clan channels, which are separate from
    // the legacy Chat-channel system. chat_send passes chat type 3 with the clan's type: 0 for
    // the player's own clan (rsprox 322: MessagePublic type=3, clanType=0), another number for
    // any further clan they belong to (a Group Ironman group is clan type 1). Chat type 4 is the
    // clan they are a guest of. Every clan type is sent on; the server decides who hears it.
    // Pops: message (string), chatType (int), clanType (int)
    handlers.set(Opcodes.CHAT_SENDCLAN, (ctx) => {
        const message = ctx.stringStack[--ctx.stringStackSize];
        const clanType = ctx.intStack[--ctx.intStackSize];
        const chatType = ctx.intStack[--ctx.intStackSize];
        if (!message?.trim()) return;
        // Clan type 1 (a Group Ironman group) stays unsent: the server's group chat adds its own
        // "|" mark to a line that chat_send has already marked.
        if (chatType === CLAN_CHAT_TYPE && clanType >= 0 && clanType !== 1) {
            sendClanChat(message, clanType);
            ctx.varManager.setVarcString(335, "");
        } else if (chatType === GUEST_CHAT_TYPE && clanType === OWN_CLAN_TYPE) {
            sendClanChat(message, LISTENED_CLAN_TYPE);
            ctx.varManager.setVarcString(335, "");
        }
    });

    // CHAT_PLAYERNAME (5015): Returns local player's name
    handlers.set(Opcodes.CHAT_PLAYERNAME, (ctx) => {
        const scriptId =
            typeof ctx.currentScriptId === "number" && Number.isFinite(ctx.currentScriptId)
                ? ctx.currentScriptId | 0
                : -1;
        const resolved = ctx.resolveChatPlayerName?.(scriptId);
        ctx.pushString(
            typeof resolved === "string" && resolved.length > 0
                ? resolved
                : (ctx.localPlayerName ?? ""),
        );
    });

    // CHAT_GETFILTER_TRADE (5016): Returns trade chat mode
    handlers.set(Opcodes.CHAT_GETFILTER_TRADE, (ctx) => {
        ctx.pushInt(ctx.tradeChatMode);
    });

    // CHAT_GETHISTORYLENGTH (5017): Returns message count for type
    handlers.set(Opcodes.CHAT_GETHISTORYLENGTH, (ctx) => {
        const type = ctx.intStack[--ctx.intStackSize];
        ctx.pushInt(chatHistory.getLength(type));
    });

    // CHAT_GETNEXTUID (5018): Returns next message UID after given one
    // In OSRS this returns the "last chat ID" for the message's channel
    handlers.set(Opcodes.CHAT_GETNEXTUID, (ctx) => {
        const currentUid = ctx.intStack[--ctx.intStackSize];
        const msg = chatHistory.getByUid(currentUid);
        if (msg) {
            ctx.pushInt(chatHistory.getNextUid(msg.type, currentUid));
        } else {
            ctx.pushInt(-1);
        }
    });

    // CHAT_GETPREVUID (5019): Returns previous message UID before given one
    handlers.set(Opcodes.CHAT_GETPREVUID, (ctx) => {
        const currentUid = ctx.intStack[--ctx.intStackSize];
        const msg = chatHistory.getByUid(currentUid);
        if (msg) {
            ctx.pushInt(chatHistory.getPrevUid(msg.type, currentUid));
        } else {
            ctx.pushInt(-1);
        }
    });

    // DOCHEAT (5020): Executes a cheat command
    // Pops: command (string)
    // In OSRS, this handles :: commands - the CS2 script strips the :: prefix
    handlers.set(Opcodes.DOCHEAT, (ctx) => {
        const command = ctx.stringStack[--ctx.stringStackSize];
        const trimmed = typeof command === "string" ? command.trim() : "";
        if (!trimmed) return;
        const osrsClient = (globalThis as any)?.osrsClient;
        runClientCommand(ctx, trimmed, (ctx.widgetManager as any)?.osrsClient ?? osrsClient);
        // RuneLite-shaped event for plugins; then the legacy engine hook, then the server.
        osrsClient?.runeLite?.postCommandExecuted?.(trimmed);
        // Client plugins may claim a command (e.g. ::317) and consume it locally.
        if (osrsClient?.clientPlugins?.handleClientCommand?.(trimmed)) {
            return;
        }
        // Send command to server with :: prefix restored for server-side handling
        sendChat("::" + trimmed, "public", 0);
    });

    // CHAT_SETMESSAGEFILTER (5021): Sets the message filter string
    handlers.set(Opcodes.CHAT_SETMESSAGEFILTER, (ctx) => {
        const filter = ctx.stringStack[--ctx.stringStackSize];
        ctx.messageFilter = filter.toLowerCase().trim();
    });

    // CHAT_GETMESSAGEFILTER (5022): Returns the message filter string
    handlers.set(Opcodes.CHAT_GETMESSAGEFILTER, (ctx) => {
        ctx.pushString(ctx.messageFilter);
    });

    // WRITECONSOLE (5023): Writes text to console
    // Pops: text (string)
    handlers.set(Opcodes.WRITECONSOLE, (ctx) => {
        const text = ctx.stringStack[--ctx.stringStackSize];
        if (ctx.writeConsole) {
            ctx.writeConsole(text);
        } else {
            console.log(text);
        }
    });

    // CHAT_SETTIMESTAMPS (5024): Sets chat timestamp mode
    handlers.set(Opcodes.CHAT_SETTIMESTAMPS, (ctx) => {
        ctx.chatTimestampMode = ctx.intStack[--ctx.intStackSize] | 0;
    });

    // CHAT_GETTIMESTAMPS (5025): Returns chat timestamp mode
    handlers.set(Opcodes.CHAT_GETTIMESTAMPS, (ctx) => {
        ctx.pushInt(ctx.chatTimestampMode | 0);
    });

    // CHAT_GETHISTORYEX_BYTYPEANDLINE (5030): Extended message info by type/line
    // Pops: type, line (2 ints)
    // Pushes: count, cycle, sender, prefix, text, friendStatus, clan, timestamp (4 ints + 4 strings)
    handlers.set(Opcodes.CHAT_GETHISTORYEX_BYTYPEANDLINE, (ctx) => {
        ctx.intStackSize -= 2;
        const type = ctx.intStack[ctx.intStackSize];
        const line = ctx.intStack[ctx.intStackSize + 1];

        const msg = chatHistory.getFullByTypeAndLine(type, line);
        if (msg) {
            ctx.pushInt(msg.count);
            ctx.pushInt(msg.cycle);
            ctx.pushString(msg.sender);
            ctx.pushString(msg.prefix);
            ctx.pushString(msg.text);
            ctx.pushInt(senderStatus(ctx, msg.sender));
            ctx.pushString(formatChatTimestamp(msg.timestamp, ctx.chatTimestampMode)); // affixed by proc 4742
            ctx.pushInt(Math.floor(msg.timestamp / 1000)); // arrival, seconds since the epoch
        } else {
            ctx.pushInt(-1);
            ctx.pushInt(0);
            ctx.pushString("");
            ctx.pushString("");
            ctx.pushString("");
            ctx.pushInt(0);
            ctx.pushString("");
            ctx.pushInt(0);
        }
    });

    // CHAT_GETHISTORYEX_BYUID (5031): Extended message info by UID
    // Pops: uid (1 int)
    // Pushes: type, cycle, sender, prefix, text, friendStatus, clan, timestamp (4 ints + 4 strings)
    handlers.set(Opcodes.CHAT_GETHISTORYEX_BYUID, (ctx) => {
        const uid = ctx.intStack[--ctx.intStackSize];
        const msg = chatHistory.getByUid(uid);

        if (msg) {
            ctx.pushInt(msg.type);
            ctx.pushInt(msg.cycle);
            ctx.pushString(msg.from);
            ctx.pushString(msg.prefix);
            ctx.pushString(msg.text);
            ctx.pushInt(senderStatus(ctx, msg.from));
            ctx.pushString(formatChatTimestamp(msg.timestamp, ctx.chatTimestampMode)); // affixed by proc 4742
            ctx.pushInt(Math.floor(msg.timestamp / 1000)); // arrival, seconds since the epoch
        } else {
            ctx.pushInt(-1);
            ctx.pushInt(0);
            ctx.pushString("");
            ctx.pushString("");
            ctx.pushString("");
            ctx.pushInt(0);
            ctx.pushString("");
            ctx.pushInt(0);
        }
    });
}
