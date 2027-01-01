const { GameConstants } = require("../../src/main/typescript/elvarg/game/GameConstants");
const { World } = require("../../src/main/typescript/elvarg/game/World");
const { encodeChatMessage, encodeFriendsChatSnapshot, privateMessageFrom } = require("../../src/main/typescript/elvarg/net/protocol/ClientProtocol");
const { Misc } = require("../../src/main/typescript/elvarg/util/Misc");
const { DisplayNames } = require("../../src/main/typescript/elvarg/game/entity/impl/player/DisplayNames");
const { PlayerPunishment } = require("../../src/main/typescript/elvarg/util/PlayerPunishment");
const { Task } = require("../../src/main/typescript/elvarg/game/task/Task");
const { TaskManager } = require("../../src/main/typescript/elvarg/game/task/TaskManager");
const FriendsChatRank = {
    Unranked: -1,
    Friend: 0,
    Recruit: 1,
    Corporal: 2,
    Sergeant: 3,
    Lieutenant: 4,
    Captain: 5,
    General: 6,
    Owner: 7,
    JagexModerator: 127,
};
const MAX_CHANNEL_MEMBERS = 500;
const KICK_BAN_MS = 60 * 60 * 1000;
const FRIENDS_CHAT_MESSAGE_TYPE = 9;
/**
 * [public, private, trade, game, channel, clan] chat filters, saved so they survive a relog. The first
 * three are the modes the client sends in its chat_filter packet. The others are varbits the chatbox's
 * scripts set in the client (cache scripts 175 and 184), so the server only learns of a change from the
 * click: game is the Game tab's Filter (varbit game_filter), 1 for Filtered; channel (varbit 928) and clan
 * (varbit 929) are 0 On, 1 Friends, 2 Off. A save missing an entry has it On.
 */
const CHAT_FILTERS_ATTRIBUTE = "chat.filters";
/** chatbox:chat_game; its op 2 is Filter, op 1 only switches to the tab. */
const CHAT_GAME_BUTTON = (162 << 16) | 7;
/** chatbox:chat_friendschat (the Channel button) and chatbox:chat_clan: ops 3, 4 and 5 are On, Friends and Off. */
const CHAT_CHANNEL_BUTTON = (162 << 16) | 19;
const CHAT_CLAN_BUTTON = (162 << 16) | 23;
const CHAT_BUTTONS = [CHAT_GAME_BUTTON, CHAT_CHANNEL_BUTTON, CHAT_CLAN_BUTTON];
const CHAT_GAME_FILTER_OP = 2;
const CHAT_FIRST_MODE_OP = 3;
const CHAT_LAST_MODE_OP = 5;
/**
 * Varbit chat_filter_private (bits 13-15 of varp 1054, with the channel and clan filters): the private mode, 0 On,
 * 1 Friends, 2 Off. The client's SET_CHATFILTERSETTINGS changes it in the client, and the server answers with it
 * on the same tick (rsprox.net 233/00755 tick 199, 237/04029 tick 49). The server sends varp 1054 whole when it
 * sets the channel or clan varbit, so it must keep these bits too: with them 0 the write turned the client's
 * private mode back to On.
 */
const PRIVATE_FILTER_VARBIT = 13674;
/** game_filter (varp 1055 bit 6). */
const GAME_FILTER_VARBIT = 26;
/** chat_filter_friendschat (varp 1054 bits 0-2). */
const CHANNEL_FILTER_VARBIT = 928;
/** chat_filter_clanchat (varp 1054 bits 3-5). */
const CLAN_FILTER_VARBIT = 929;
/** Positions in chat.filters. */
const GAME_FILTER_INDEX = 3;
const CHANNEL_FILTER_INDEX = 4;
const CLAN_FILTER_INDEX = 5;
/** Position in chat.filters and varbit of each client-owned filter. */
const CLIENT_FILTERS = new Map([
    [CHAT_GAME_BUTTON, { index: GAME_FILTER_INDEX, varbit: GAME_FILTER_VARBIT }],
    [CHAT_CHANNEL_BUTTON, { index: CHANNEL_FILTER_INDEX, varbit: CHANNEL_FILTER_VARBIT }],
    [CHAT_CLAN_BUTTON, { index: CLAN_FILTER_INDEX, varbit: CLAN_FILTER_VARBIT }],
]);
const CLIENT_FILTER_INDEXES = [...CLIENT_FILTERS.values()].map(({ index }) => index);
const CLAN_CHAT_ATTRIBUTE = "clan-chat:channel";
const FRIENDS_CHAT_NOTIFICATION_TYPE = 11;
const SETUP_NOTICE_MESSAGE_TYPE = 30;
const CHANNEL_CHANGE_NOTICE = "Changes will take effect on your friends channel in the next 60 seconds.";
/** rsprox 754 and 753: setup changes reach the channel 100 ticks after the first one. */
const SETUP_CHANGE_TICKS = 100;
/** rsprox 763: a join is answered on the next tick. */
const JOIN_DELAY_TICKS = 1;
const MAIN_MODAL_TARGET_UID = (161 << 16) | 16;
const SOCIAL_TAB_TARGET_UID = (161 << 16) | 85;
// Cache241 toplevel_redraw907 reads friends_panel to select the social tab icon.
const FRIENDS_PANEL_VARBIT = 6516;
/** 1 while the social tab shows the ignore list; kept across logins (rsprox 227/00242 logs in on it). */
const FRIENDS_PANEL_ATTRIBUTE = "friends-list:panel";
const FRIENDS_LIST_GROUP = 429;
const IGNORE_LIST_GROUP = 432;
const RANK_OPTIONS = [
    "Anyone",
    "Any friends",
    "Recruit+",
    "Corporal+",
    "Sergeant+",
    "Lieutenant+",
    "Captain+",
    "General+",
    "Only me",
];
function accountName(value) {
    const key = String(value ?? "")
        .replace(/_/g, " ")
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase();
    if (key.length < 1 || key.length > 12 || !/^[a-z0-9 ]+$/.test(key))
        return undefined;
    const encoded = Misc.stringToLongBigInt(key);
    if (encoded <= 0n)
        return undefined;
    return { key, display: Misc.formatText(key.replace(/ /g, "_")), encoded };
}
/** The account a player typed or clicked by its display name (or its login name, when it shows that). */
function typedAccount(value) {
    return accountName(DisplayNames.resolve(String(value ?? "")) ?? "");
}
/** The name others see for an account, given its key; `fallback` when it hasn't chosen one. */
function shownName(key, fallback) {
    return DisplayNames.entryOf(key)?.name ?? fallback;
}
function channelName(value) {
    const name = String(value ?? "").trim().replace(/\s+/g, " ");
    if (name.length < 1 || name.length > 12 || !/^[a-z0-9 _-]+$/i.test(name))
        return undefined;
    return name;
}
function rankFromOption(option) {
    const index = RANK_OPTIONS.findIndex((value) => value.toLowerCase() === option.trim().toLowerCase());
    return index < 0 ? undefined : index - 1;
}
function optionFromWidget(groupId, componentId, opId) {
    if (groupId === 429 && componentId === 1 && opId === 1)
        return "View Ignore List";
    if (groupId === 432 && componentId === 1 && opId === 1)
        return "View Friends List";
    if (groupId === 7 && componentId === 20 && opId === 1)
        return "Setup";
    if (groupId !== 94)
        return undefined;
    if (componentId === 10)
        return ["Set prefix", "Disable"][opId - 1];
    if (componentId === 13 || componentId === 16)
        return RANK_OPTIONS[opId - 1];
    if (componentId === 19 && opId >= 4)
        return RANK_OPTIONS[opId - 1];
    return undefined;
}
function afterTicks(ticks, action) {
    TaskManager.submit(new (class extends Task {
        constructor() {
            super(ticks);
        }
        execute() {
            this.stop();
            action();
        }
    })());
}
function rankLabel(rank) {
    return RANK_OPTIONS[Math.max(-1, Math.min(7, rank)) + 1] ?? "Anyone";
}
class FriendsChatManager {
    static getOwnedChannel(player) {
        const owner = accountName(player.getUsername());
        return owner && !this.systemProfiles.has(owner.key) ? this.channels.get(owner.key) : undefined;
    }
    static channels = new Map();
    static membershipByPlayer = new Map();
    static temporaryBans = new Map();
    static offlinePlayerIds = new Set();
    /** Who has asked to join and is waiting for the answer, by player index. */
    static pendingJoins = new Map();
    /** Owner key -> the setup the channel takes when its delay ends. */
    static pendingSetups = new Map();
    /**
     * Channels a plugin runs that no player owns (Grouping's activity and group channels), by key.
     * Their key wins over an account of the same name, nobody holds the Owner rank in them, a
     * profile's `admits(player)` decides who may enter, and a login rejoins them by key. Keys are
     * compared as names are (DisplayNames.key): the cache writes "osrs ba" with a no-break space,
     * and a typed name has an ordinary one.
     */
    static systemProfiles = new Map();
    /**
     * Registers or updates a system channel: { ownerName, channelName, entryRank, talkRank, kickRank,
     * admits(player), rankOf(player) }. rankOf, when given, is each member's rank (else Unranked).
     */
    static registerSystemChannel(rawKey, fields) {
        const key = DisplayNames.key(rawKey);
        const profile = {
            system: true,
            ownerKey: key,
            ownerName: fields.ownerName,
            channelName: fields.channelName,
            entryRank: fields.entryRank ?? FriendsChatRank.Unranked,
            talkRank: fields.talkRank ?? FriendsChatRank.Unranked,
            kickRank: fields.kickRank ?? FriendsChatRank.Owner,
            friends: new Set(),
            ignores: new Set(),
            friendRanks: new Map(),
            admits: fields.admits,
            rankOf: fields.rankOf,
        };
        this.systemProfiles.set(key, profile);
        const channel = this.channels.get(key);
        if (channel) {
            channel.profile = profile;
            this.broadcastChannel(key);
        }
    }
    /** Ends a system channel: its members are removed, as from a disabled channel. */
    static removeSystemChannel(rawKey) {
        const key = DisplayNames.key(rawKey);
        this.systemProfiles.delete(key);
        const channel = this.channels.get(key);
        if (channel)
            this.closeChannel({ key }, channel);
    }
    /** The system channel a typed or stored name means, if any. */
    static systemOwner(raw) {
        const key = DisplayNames.key(String(raw ?? ""));
        const profile = this.systemProfiles.get(key);
        return profile ? { key, display: profile.ownerName, system: true } : undefined;
    }
    static onLogin(player) {
        // encodeGameframeBootstrap mounts Friends429 on every login; restorePanel swaps in the
        // ignore list after it when that was the last one shown.
        player.getPacketSender().sendVarbit(FRIENDS_PANEL_VARBIT, 0);
        this.offlinePlayerIds.delete(player.getIndex());
        const filters = player.getAttribute(CHAT_FILTERS_ATTRIBUTE);
        if (Array.isArray(filters) && filters.length >= 3)
            player.getRelations().setChatModes(filters[0], filters[1], filters[2]);

        this.sendFilterVarbits(player);
        player.getRelations().onLogin(player);
        this.refreshOwnedChannel(player);
        this.sendSnapshot(player);
        this.refreshFriendWatchers(player.getLongUsername(), player);
        const lastOwner = player.getRelations().getFriendsChatLastOwner();
        if (lastOwner) {
            this.join(player, lastOwner, true, { rejoin: true });
        }
    }
    static onLogout(player) {
        if (this.offlinePlayerIds.has(player.getIndex()))
            return;
        this.offlinePlayerIds.add(player.getIndex());
        this.pendingJoins.delete(player.getIndex());
        const ownerKey = this.membershipByPlayer.get(player.getIndex());
        if (ownerKey)
            this.removeMember(ownerKey, player.getIndex());
        this.refreshOwnedChannel(player);
        this.refreshFriendWatchers(player.getLongUsername(), player);
    }
    static handleAction(player, action) {
        switch (action.action) {
            case "join":
                this.requestJoin(player, action.name);
                return;
            case "leave":
                this.leave(player, true);
                return;
            case "kick":
                this.kick(player, action.name);
                return;
            case "add_friend":
            case "remove_friend":
            case "set_friend_rank":
            case "add_ignore":
            case "remove_ignore":
                this.handleRelationAction(player, action);
                return;
        }
    }
    static handlePrivateMessage(player, rawRecipient, rawText) {
        const recipientName = typedAccount(rawRecipient);
        const text = this.cleanMessage(rawText, 160);
        if (!text || !this.allowChat(player, text))
            return;
        // No account: a name nobody has, or the login name of a player who shows another name now.
        if (!recipientName || !player.getRelations().hasFriend(recipientName.encoded)) {
            this.gameMessage(player, "Please add that player to your friends list first.");
            return;
        }
        const recipient = this.onlinePlayer(recipientName);
        if (!recipient || !recipient.getRelations().canReceivePrivateMessageFrom(player)) {
            this.gameMessage(player, "This player is currently offline.");
            return;
        }
        if (player.getRelations().getStatus() === 2) {
            // OSRS forces private chat to Friends when you send a PM; route
            // through setChatFilters so the change survives a relog.
            const relations = player.getRelations();
            this.setChatFilters(player, relations.getPublicChatMode(), 1, relations.getTradeChatMode());
        }
        this.deliverPrivateMessage(player, recipient, text);
        return { recipient, text };
    }
    /**
     * Shows `text` to both sides of a private message. The recipient's own privacy settings
     * still apply; whether the sender may message them (friends list) is the caller's check.
     */
    static deliverPrivateMessage(sender, recipient, rawText) {
        // The OSRS client sentence-cases private and friends chat messages as it decodes them
        // (clan and group messages are shown as typed).
        const text = Misc.escapeTags(Misc.sentenceCase(this.cleanMessage(rawText, 160)));
        if (!text || !recipient?.getRelations?.().canReceivePrivateMessageFrom(sender))
            return false;
        // Incoming lines carry the sender's chat icons, as live MESSAGE_PRIVATE's chatCrownType.
        // The echo has no crown: the recipient's icons stay off the sender's "To" line.
        recipient.getSession().sendClientPacket(encodeChatMessage("private_in", text, privateMessageFrom(sender), "", sender.getIndex(), 3));
        sender.getSession().sendClientPacket(encodeChatMessage("private_out", text, recipient.getDisplayName(), "", recipient.getIndex(), 6));
        return true;
    }
    /** A client-owned filter's saved value (0 when none is saved). */
    static clientFilter(player, index) {
        const filters = player.getAttribute(CHAT_FILTERS_ATTRIBUTE);
        const value = Array.isArray(filters) ? filters[index] : 0;
        return Number.isInteger(value) && value > 0 ? value : 0;
    }
    static saveChatFilters(player, overrides = {}) {
        const relations = player.getRelations();
        const saved = CLIENT_FILTER_INDEXES.map((index) => overrides[index] ?? this.clientFilter(player, index));
        player.setAttribute(CHAT_FILTERS_ATTRIBUTE, [relations.getPublicChatMode(), relations.getStatus(), relations.getTradeChatMode(), ...saved]);
    }
    /**
     * A click on the Game tab's Filter (op 2: flips game_filter on the same tick, 0 -> 1 -> 0, as captured in
     * rsprox.net 237/04060 tick 1212 and 237/01104 tick 11764) or on a Channel or Clan button's On, Friends or Off
     * (ops 3 to 5). The client sets the varbit itself too; this is what saves it. False for any other op.
     */
    static handleChatFilterClick(player, buttonId, opId) {
        const filter = CLIENT_FILTERS.get(buttonId);
        if (!filter)
            return false;
        let value;
        if (buttonId === CHAT_GAME_BUTTON) {
            if (opId !== CHAT_GAME_FILTER_OP)
                return false;
            value = this.clientFilter(player, filter.index) ? 0 : 1;
        }
        else {
            if (!Number.isInteger(opId) || opId < CHAT_FIRST_MODE_OP || opId > CHAT_LAST_MODE_OP)
                return false;
            value = opId - CHAT_FIRST_MODE_OP;
        }
        this.saveChatFilters(player, { [filter.index]: value });
        player.getPacketSender().sendVarbit(filter.varbit, value);
        return true;
    }
    /**
     * Sends the saved filters once the game frame is up. Live sends the private chat mode here, after
     * the frame's IF_OPENTOP and before FRIENDLIST_LOADED (rsprox.net 237/04029 tick 2, 237/01104 tick 6),
     * and the official client forgets a private mode that arrived before it, then reports "On" and saves it
     * over the choice. The varbits went out before the frame already (sendFilterVarbits) and are repeated
     * here. PlayerRelations.onLogin still sends the modes once before the frame as well; the client ignores
     * that one.
     */
    static restoreChatFilters(player) {
        player.getRelations().sendPrivateStatus();
        this.sendFilterVarbits(player);
    }
    /**
     * The saved filters' varbits. They go out before the game frame too, as varp 1054 does on live (tick 0 of rsprox.com
     * f31903ebe79747f59829d457af41bf24 and 0f128412a4894985b15d03f0064ab75b, normal worlds): the chatbox's script compares the
     * private mode with varbit 13674 as it opens, and with that at 0 it sets the mode to On and reports it.
     */
    static sendFilterVarbits(player) {
        if (player.getRelations().getStatus())
            player.getPacketSender().sendVarbit(PRIVATE_FILTER_VARBIT, player.getRelations().getStatus());
        for (const { index, varbit } of CLIENT_FILTERS.values()) {
            const value = this.clientFilter(player, index);
            if (value)
                player.getPacketSender().sendVarbit(varbit, value);
        }
    }
    static setChatFilters(player, publicMode, privateMode, tradeMode) {
        const relations = player.getRelations();
        const previousStatus = relations.getStatus();
        relations.setChatModes(publicMode, privateMode, tradeMode);
        this.saveChatFilters(player);
        // A private mode change is answered with the friendnotification line, then the varbit, on the same tick as
        // the click (rsprox.net 233/00755 tick 199, 229/02567 tick 531, 237/04029 tick 49, 227/01757 tick 5378);
        // the client sending the mode it already has, as it does at login, or changing only Public or Trade, gets neither.
        if (relations.getStatus() !== previousStatus) {
            player.getSession().sendClientPacket(encodeChatMessage("game", CHANNEL_CHANGE_NOTICE, "", "", -1, SETUP_NOTICE_MESSAGE_TYPE));
            player.getPacketSender().sendVarbit(PRIVATE_FILTER_VARBIT, relations.getStatus());
        }
        this.sendSnapshot(player);
        this.refreshFriendWatchers(player.getLongUsername(), player);
    }
    static handleChat(player, rawText) {
        const ownerKey = this.membershipByPlayer.get(player.getIndex());
        const channel = ownerKey ? this.channels.get(ownerKey) : undefined;
        if (!channel) {
            this.notification(player, "You are not currently in a chat-channel.");
            return;
        }
        const typed = this.cleanMessage(rawText, 160);
        if (!typed || !this.allowChat(player, typed))
            return;
        const text = Misc.escapeTags(Misc.sentenceCase(typed));
        const rank = this.memberRank(channel.profile, player);
        if (rank !== FriendsChatRank.JagexModerator && rank < channel.profile.talkRank) {
            this.notification(player, "You are not a high enough rank to talk in this chat-channel.");
            return;
        }
        for (const member of channel.members.values()) {
            if (this.offlinePlayerIds.has(member.getIndex()) ||
                member.getRelations().hasIgnore(player.getLongUsername())) {
                continue;
            }
            member.getSession().sendClientPacket(encodeChatMessage("channel", text, this.chatName(player), channel.profile.channelName, player.getIndex(), FRIENDS_CHAT_MESSAGE_TYPE));
        }
    }
    /**
     * Live logs in on the list last shown (rsprox 227/00242: friends_panel 1 and ignore (432) in
     * side9, and again after the welcome screen). Every mount of Friends429 comes here after it.
     */
    static restorePanel(player) {
        if (player.getAttribute(FRIENDS_PANEL_ATTRIBUTE) !== 1)
            return;
        player.getPacketSender()
            .sendVarbit(FRIENDS_PANEL_VARBIT, 1)
            .sendSubInterface(SOCIAL_TAB_TARGET_UID, IGNORE_LIST_GROUP, 1);
    }
    /** Swaps the friends tab between the friends list and the ignore list. */
    static showPanel(player, ignoreList) {
        player.setAttribute(FRIENDS_PANEL_ATTRIBUTE, ignoreList ? 1 : 0);
        player.getPacketSender()
            .sendVarbit(FRIENDS_PANEL_VARBIT, ignoreList ? 1 : 0)
            .sendSubInterface(SOCIAL_TAB_TARGET_UID, ignoreList ? IGNORE_LIST_GROUP : FRIENDS_LIST_GROUP, 1);
    }
    static handleWidgetAction(player, groupId, componentId, rawOption, rawOpId) {
        const option = String(rawOption ?? "").trim() ||
            optionFromWidget(groupId, componentId, Math.trunc(rawOpId)) || "";
        const normalized = option.toLowerCase();
        if (groupId === FRIENDS_LIST_GROUP && normalized === "view ignore list") {
            this.showPanel(player, true);
            return true;
        }
        if (groupId === IGNORE_LIST_GROUP && normalized === "view friends list") {
            this.showPanel(player, false);
            return true;
        }
        if (groupId === 7) {
            if (normalized === "setup") {
                this.openSetup(player);
                return true;
            }
            if (normalized === "join") {
                this.requestName(player, "Enter the name of the chat-channel owner:", (name) => this.requestJoin(player, name));
                return true;
            }
            if (normalized === "leave") {
                this.leave(player, true);
                return true;
            }
            return false;
        }
        if (groupId !== 94)
            return false;
        if (normalized === "set prefix") {
            this.requestName(player, "Enter a name for your chat-channel:", (name) => this.setOwnChannelName(player, name));
            return true;
        }
        if (normalized === "disable") {
            this.disableOwnChannel(player);
            return true;
        }
        if (normalized === "back" || normalized === "close") {
            player.getPacketSender().closeInterface(94);
            return true;
        }
        const rank = rankFromOption(option);
        if (rank === undefined)
            return false;
        const setRanks = {
            13: (relations) => relations.setFriendsChatRanks(rank, relations.getFriendsChatTalkRank(), relations.getFriendsChatKickRank()),
            16: (relations) => relations.setFriendsChatRanks(relations.getFriendsChatEntryRank(), rank, relations.getFriendsChatKickRank()),
            19: (relations) => relations.setFriendsChatRanks(relations.getFriendsChatEntryRank(), relations.getFriendsChatTalkRank(), rank),
        }[componentId];
        if (!setRanks)
            return false;
        if (this.setupIsLive(player)) {
            this.changeSetup(player, setRanks);
        }
        else {
            setRanks(player.getRelations());
            this.persist(player);
            this.syncSetupText(player);
        }
        return true;
    }
    static sendSnapshot(player) {
        if (this.offlinePlayerIds.has(player.getIndex()))
            return;
        const relations = player.getRelations();
        const friends = relations.getFriendList().map((encoded) => {
            const display = Misc.formatName(Misc.longToString(encoded));
            const online = this.onlinePlayer({
                key: display.toLowerCase(),
                display,
                encoded,
            });
            const visible = online?.getRelations().isVisibleTo(player) === true;
            return {
                name: online?.getDisplayName() ?? shownName(display, display),
                previousName: DisplayNames.previousNameOf(display),
                world: visible ? GameConstants.WORLD_NUMBER : 0,
                rank: relations.getFriendRank(encoded),
                isOnline: visible,
            };
        }).sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || a.name.localeCompare(b.name));
        const ignores = relations.getIgnoreList()
            .map((encoded) => {
                const display = Misc.formatName(Misc.longToString(encoded));
                return { name: shownName(display, display), previousName: DisplayNames.previousNameOf(display) };
            })
            .sort((a, b) => a.name.localeCompare(b.name));
        const snapshot = { friends, ignores };
        const ownerKey = this.membershipByPlayer.get(player.getIndex());
        const channel = ownerKey ? this.channels.get(ownerKey) : undefined;
        if (channel) {
            snapshot.channel = {
                name: channel.profile.channelName,
                owner: shownName(channel.ownerKey, channel.profile.ownerName),
                minKickRank: channel.profile.kickRank,
                localRank: this.memberRank(channel.profile, player),
                members: Array.from(channel.members.values())
                    .filter((member) => !this.offlinePlayerIds.has(member.getIndex()))
                    .map((member) => ({
                    name: member.getDisplayName(),
                    world: GameConstants.WORLD_NUMBER,
                    rank: this.memberRank(channel.profile, member),
                }))
                    .sort((a, b) => a.name.localeCompare(b.name)),
            };
        }
        player.getSession().sendClientPacket(encodeFriendsChatSnapshot(snapshot));
    }
    static handleRelationAction(player, action) {
        const target = typedAccount(action.name);
        if (!target) {
            this.gameMessage(player, "Unable to find a player with that name.");
            return;
        }
        const relations = player.getRelations();
        const wasIgnored = relations.hasIgnore(target.encoded);
        if (action.action === "add_friend")
            relations.addFriend(target.encoded);
        else if (action.action === "remove_friend")
            relations.deleteFriend(target.encoded);
        else if (action.action === "set_friend_rank") {
            if (!relations.setFriendRank(target.encoded, action.rank)) {
                this.gameMessage(player, "This player is not on your friends list.");
            }
        }
        else if (action.action === "add_ignore")
            relations.addIgnore(target.encoded);
        else
            relations.deleteIgnore(target.encoded);
        this.persist(player);
        this.sendSnapshot(player);
        this.refreshFriendWatchers(player.getLongUsername(), player);
        const ownerKey = accountName(player.getUsername())?.key;
        if (ownerKey && !this.systemProfiles.has(ownerKey)) {
            this.refreshOwnedChannel(player);
            if (action.action === "add_ignore" && !wasIgnored && relations.hasIgnore(target.encoded)) {
                const channel = this.channels.get(ownerKey);
                const member = channel && Array.from(channel.members.values()).find((candidate) => candidate.getLongUsername() === target.encoded);
                if (member) {
                    member.getRelations().setFriendsChatLastOwner("");
                    this.removeMember(ownerKey, member.getIndex());
                    this.sendSnapshot(member);
                }
            }
        }
    }
    /** A player's own request to join, as the Join Chat button sends it. */
    static requestJoin(player, rawOwnerName) {
        const index = player.getIndex();
        if (this.membershipByPlayer.has(index)) {
            this.notification(player, "Please wait until you are logged out of your previous chat-channel.");
            return;
        }
        if (this.pendingJoins.has(index))
            return;
        this.pendingJoins.set(index, player);
        this.notification(player, "Attempting to join chat-channel...");
        afterTicks(JOIN_DELAY_TICKS, () => {
            if (this.pendingJoins.get(index) !== player)
                return;
            this.pendingJoins.delete(index);
            // A system channel's name is never someone's display name.
            const system = this.systemOwner(rawOwnerName);
            this.join(player, system ? system.key : DisplayNames.resolve(String(rawOwnerName ?? "")) ?? "", true);
        });
    }
    /**
     * Puts a player in a chat-channel. `rejoin` marks the return to their last channel at login, which
     * `memberAdded` passes on so a listener can tell it from a join the player made.
     */
    static join(player, rawOwnerName, notify, { rejoin = false } = {}) {
        const ownerName = this.systemOwner(rawOwnerName) ?? accountName(rawOwnerName);
        if (!ownerName) {
            if (notify)
                this.notification(player, "The channel you tried to join does not exist.");
            return false;
        }
        let channel = this.channels.get(ownerName.key);
        const profile = channel?.profile ?? this.loadOwnerProfile(ownerName);
        if (!profile?.channelName) {
            if (notify)
                this.notification(player, "The channel you tried to join does not exist.");
            return false;
        }
        if (rejoin)
            this.notification(player, "Attempting to join chat-channel...");
        const memberName = accountName(player.getUsername());
        const rank = this.memberRank(profile, player);
        const privileged = rank === FriendsChatRank.JagexModerator;
        if (!privileged && (profile.ignores.has(memberName.encoded) || (profile.admits && !profile.admits(player)))) {
            if (notify)
                this.notification(player, "You are not allowed to join this user's chat-channel.");
            return false;
        }
        const bannedUntil = this.temporaryBans.get(ownerName.key)?.get(memberName.key) ?? 0;
        if (!privileged && bannedUntil > Date.now()) {
            if (notify)
                this.notification(player, "You are temporarily banned from this chat-channel.");
            return false;
        }
        if (!privileged && rank < profile.entryRank) {
            if (notify)
                this.notification(player, "You do not have a high enough rank to join this chat-channel.");
            return false;
        }
        const previous = this.membershipByPlayer.get(player.getIndex());
        if (previous === ownerName.key) {
            this.sendSnapshot(player);
            return true;
        }
        if (previous)
            this.removeMember(previous, player.getIndex());
        if (!channel) {
            channel = { ownerKey: ownerName.key, profile, members: new Map() };
            this.channels.set(ownerName.key, channel);
        }
        if (channel.members.size >= MAX_CHANNEL_MEMBERS) {
            const candidate = Array.from(channel.members.values())
                .filter((member) => this.memberRank(profile, member) < rank)
                .sort((a, b) => this.memberRank(profile, a) - this.memberRank(profile, b))[0];
            if (!candidate) {
                if (notify)
                    this.notification(player, "This chat-channel is currently full.");
                return false;
            }
            candidate.getRelations().setFriendsChatLastOwner("");
            this.removeMember(ownerName.key, candidate.getIndex());
            this.sendSnapshot(candidate);
            this.notification(candidate, "You have been removed from this channel.");
        }
        channel.members.set(player.getIndex(), player);
        player.setAttribute(CLAN_CHAT_ATTRIBUTE, channel);
        this.membershipByPlayer.set(player.getIndex(), ownerName.key);
        // A system channel is found again by its key, which may be no one's name.
        player.getRelations().setFriendsChatLastOwner(profile.system ? ownerName.key : profile.ownerName);
        this.persist(player);
        if (notify) {
            this.notification(player, `Now talking in chat-channel ${profile.channelName}`);
            this.notification(player, "To talk, start each line of chat with the / symbol.");
        }
        this.broadcastChannel(ownerName.key);
        this.memberAdded?.(player, ownerName.key, { rejoin });
        return true;
    }
    static leave(player, notify) {
        const ownerKey = this.membershipByPlayer.get(player.getIndex());
        this.pendingJoins.delete(player.getIndex());
        player.getRelations().setFriendsChatLastOwner("");
        this.persist(player);
        if (!ownerKey) {
            this.sendSnapshot(player);
            return;
        }
        this.removeMember(ownerKey, player.getIndex());
        this.sendSnapshot(player);
        if (notify)
            this.notification(player, "You have left the channel.");
    }
    static kick(player, rawTargetName) {
        const ownerKey = this.membershipByPlayer.get(player.getIndex());
        const channel = ownerKey ? this.channels.get(ownerKey) : undefined;
        const targetName = typedAccount(rawTargetName);
        if (!ownerKey || !channel || !targetName)
            return;
        const kickerRank = this.memberRank(channel.profile, player);
        if (kickerRank !== FriendsChatRank.JagexModerator &&
            kickerRank < Math.max(FriendsChatRank.Corporal, channel.profile.kickRank)) {
            this.notification(player, "You are not a high enough rank to kick from this chat-channel.");
            return;
        }
        const target = Array.from(channel.members.values()).find((member) => member.getLongUsername() === targetName.encoded);
        if (!target || target === player || this.memberRank(channel.profile, target) >= kickerRank) {
            this.notification(player, "You can only kick chat-channel members with a lower rank.");
            return;
        }
        let bans = this.temporaryBans.get(ownerKey);
        if (!bans) {
            bans = new Map();
            this.temporaryBans.set(ownerKey, bans);
        }
        bans.set(targetName.key, Date.now() + KICK_BAN_MS);
        target.getRelations().setFriendsChatLastOwner("");
        this.persist(target);
        this.notification(target, "You have been kicked from the channel.");
        this.removeMember(ownerKey, target.getIndex());
        this.sendSnapshot(target);
    }
    static removeMember(ownerKey, playerId) {
        const channel = this.channels.get(ownerKey);
        if (!channel)
            return;
        const member = channel.members.get(playerId);
        member?.setAttribute(CLAN_CHAT_ATTRIBUTE, null);
        channel.members.delete(playerId);
        this.membershipByPlayer.delete(playerId);
        if (channel.members.size === 0) {
            // A channel with a change on the way keeps its old setup until the change lands.
            if (!this.pendingSetups.has(ownerKey))
                this.channels.delete(ownerKey);
            this.temporaryBans.delete(ownerKey);
        }
        else {
            this.broadcastChannel(ownerKey);
        }
        if (member)
            this.memberRemoved?.(member, ownerKey);
    }
    /**
     * A plugin-facing view of the chat-channel a player is in, or null: its key (the owner's
     * name), display name, members, and each member's rank in it.
     */
    static channelOf(player) {
        return this.channelByKey(this.membershipByPlayer.get(player.getIndex()));
    }
    /** The same view of a chat-channel by its key, or null if no one is in it. */
    static channelByKey(ownerKey) {
        const channel = ownerKey ? this.channels.get(ownerKey) : undefined;
        if (!channel)
            return null;
        return {
            key: ownerKey,
            ownerName: channel.profile.ownerName,
            name: channel.profile.channelName,
            members: Array.from(channel.members.values()),
            kickRank: Math.max(FriendsChatRank.Corporal, channel.profile.kickRank),
            rankOf: (member) => this.memberRank(channel.profile, member),
        };
    }
    static setOwnChannelName(player, rawName) {
        const name = channelName(rawName);
        if (!name) {
            this.notification(player, "Invalid chat-channel name entered!");
            return;
        }
        if (this.setupIsLive(player)) {
            this.changeSetup(player, (relations) => relations.setFriendsChatChannelName(name));
            return;
        }
        // rsprox 749, 754: switching a disabled channel on is immediate and doesn't join it.
        player.getRelations().setFriendsChatChannelName(name);
        this.persist(player);
        this.syncSetupText(player);
        this.notification(player, "Your chat-channel has now been enabled!");
        this.notification(player, `Join your channel by clicking 'Join Chat' and typing: ${player.getDisplayName()}`);
    }
    static disableOwnChannel(player) {
        if (this.setupIsLive(player))
            this.changeSetup(player, (relations) => relations.setFriendsChatChannelName(""));
    }
    /** The channel is on, or is on until a change that is already on its way lands. */
    static setupIsLive(player) {
        const owner = accountName(player.getUsername());
        return !!owner && (!!player.getRelations().getFriendsChatChannelName() || this.pendingSetups.has(owner.key));
    }
    /**
     * Saves a setup change now, and has the channel take it when the delay ends. The channel
     * keeps its old name and ranks until then, for whoever joins in the meantime (rsprox 753).
     */
    static changeSetup(player, change) {
        const owner = accountName(player.getUsername());
        if (!owner)
            return;
        const before = this.profileFromPlayer(player, owner);
        const relations = player.getRelations();
        change(relations);
        this.persist(player);
        this.syncSetupText(player);
        const firstChange = !this.pendingSetups.has(owner.key);
        this.pendingSetups.set(owner.key, {
            channelName: relations.getFriendsChatChannelName(),
            entryRank: relations.getFriendsChatEntryRank(),
            talkRank: relations.getFriendsChatTalkRank(),
            kickRank: relations.getFriendsChatKickRank(),
        });
        if (!firstChange)
            return;
        if (!this.channels.has(owner.key))
            this.channels.set(owner.key, { ownerKey: owner.key, profile: before, members: new Map() });
        player.getSession().sendClientPacket(encodeChatMessage("game", CHANNEL_CHANGE_NOTICE, "", "", -1, SETUP_NOTICE_MESSAGE_TYPE));
        afterTicks(SETUP_CHANGE_TICKS, () => this.applySetup(owner));
    }
    static applySetup(owner) {
        const setup = this.pendingSetups.get(owner.key);
        const channel = this.channels.get(owner.key);
        this.pendingSetups.delete(owner.key);
        if (!setup || !channel)
            return;
        channel.profile = { ...channel.profile, ...setup };
        if (!setup.channelName) {
            this.closeChannel(owner, channel);
            return;
        }
        if (channel.members.size === 0) {
            this.channels.delete(owner.key);
            this.temporaryBans.delete(owner.key);
            return;
        }
        this.broadcastChannel(owner.key);
    }
    static closeChannel(owner, channel) {
        this.channels.delete(owner.key);
        this.temporaryBans.delete(owner.key);
        const online = this.onlinePlayer(owner);
        if (online)
            this.notification(online, "Your chat-channel has now been disabled!");
        for (const member of channel.members.values()) {
            member.setAttribute(CLAN_CHAT_ATTRIBUTE, null);
            this.membershipByPlayer.delete(member.getIndex());
            member.getRelations().setFriendsChatLastOwner("");
            this.persist(member);
            this.notification(member, "You have been removed from this channel.");
            this.sendSnapshot(member);
            this.memberRemoved?.(member, owner.key);
        }
    }
    static openSetup(player) {
        player.getPacketSender().sendSubInterface(MAIN_MODAL_TARGET_UID, 94, 0);
        this.syncSetupText(player);
    }
    static syncSetupText(player) {
        const relations = player.getRelations();
        player.getPacketSender()
            .sendString(relations.getFriendsChatChannelName() || "Chat disabled", (94 << 16) | 10)
            .sendString(rankLabel(relations.getFriendsChatEntryRank()), (94 << 16) | 13)
            .sendString(rankLabel(relations.getFriendsChatTalkRank()), (94 << 16) | 16)
            .sendString(rankLabel(relations.getFriendsChatKickRank()), (94 << 16) | 19);
    }
    static requestName(player, title, callback) {
        player.setEnteredSyntaxAction({ execute: callback });
        player.getPacketSender().sendEnterInputPrompt(title);
    }
    static refreshOwnedChannel(player) {
        const owner = accountName(player.getUsername());
        const channel = owner ? this.channels.get(owner.key) : undefined;
        if (!owner || !channel || this.systemProfiles.has(owner.key))
            return;
        const { channelName: name, entryRank, talkRank, kickRank } = channel.profile;
        channel.profile = this.profileFromPlayer(player, owner);
        // Friends and ignores apply at once; the setup waits for its delay.
        if (this.pendingSetups.has(owner.key))
            Object.assign(channel.profile, { channelName: name, entryRank, talkRank, kickRank });
        this.broadcastChannel(owner.key);
    }
    static loadOwnerProfile(owner) {
        const system = this.systemProfiles.get(owner.key);
        if (system)
            return system;
        const online = this.onlinePlayer(owner);
        if (online)
            return this.profileFromPlayer(online, owner);
        try {
            // The owner this world means: the league character on a league world (docs/leagues.md).
            const save = GameConstants.PLAYER_PERSISTENCE.load(owner.display, GameConstants.WORLD_PROFILE);
            return save ? this.profileFromSave(save, owner) : undefined;
        }
        catch {
            return undefined;
        }
    }
    static profileFromPlayer(player, owner) {
        const relations = player.getRelations();
        return {
            ownerKey: owner.key,
            ownerName: player.getUsername(),
            channelName: relations.getFriendsChatChannelName(),
            entryRank: relations.getFriendsChatEntryRank(),
            talkRank: relations.getFriendsChatTalkRank(),
            kickRank: relations.getFriendsChatKickRank(),
            friends: new Set(relations.getFriendList()),
            ignores: new Set(relations.getIgnoreList()),
            friendRanks: new Map(relations.getFriendList().map((name) => [name, relations.getFriendRank(name)])),
        };
    }
    static profileFromSave(save, owner) {
        const friends = new Set();
        const ignores = new Set();
        for (const value of save.getFriends?.() ?? []) {
            try {
                friends.add(BigInt(value));
            }
            catch { }
        }
        for (const value of save.getIgnores?.() ?? []) {
            try {
                ignores.add(BigInt(value));
            }
            catch { }
        }
        const friendRanks = new Map();
        for (const [value, rank] of Object.entries(save.getFriendRanks?.() ?? {})) {
            try {
                const encoded = BigInt(value);
                if (friends.has(encoded))
                    friendRanks.set(encoded, Math.max(0, Math.min(6, rank | 0)));
            }
            catch { }
        }
        return {
            ownerKey: owner.key,
            ownerName: owner.display,
            channelName: save.getFriendsChatChannelName?.() ?? "",
            entryRank: save.getFriendsChatEntryRank?.() ?? -1,
            talkRank: save.getFriendsChatTalkRank?.() ?? -1,
            kickRank: save.getFriendsChatKickRank?.() ?? 2,
            friends,
            ignores,
            friendRanks,
        };
    }
    static memberRank(profile, player) {
        if ((player.getRights()?.getId?.() ?? 0) > 0)
            return FriendsChatRank.JagexModerator;
        if (profile.system)
            return profile.rankOf?.(player) ?? FriendsChatRank.Unranked;
        if (player.getLongUsername() === accountName(profile.ownerName)?.encoded)
            return FriendsChatRank.Owner;
        if (!profile.friends.has(player.getLongUsername()))
            return FriendsChatRank.Unranked;
        return profile.friendRanks.get(player.getLongUsername()) ?? FriendsChatRank.Friend;
    }
    static onlinePlayer(name) {
        const player = World.getPlayers().search((candidate) => accountName(candidate.getUsername())?.key === name.key) ?? undefined;
        return player && !this.offlinePlayerIds.has(player.getIndex()) ? player : undefined;
    }
    static refreshFriendWatchers(friend, excluded) {
        World.getPlayers().forEach((player) => {
            if (player && player !== excluded && !this.offlinePlayerIds.has(player.getIndex()) &&
                player.getRelations().hasFriend(friend)) {
                this.sendSnapshot(player);
            }
        });
    }
    /**
     * A player's display name changed: whoever lists them, as a friend or as ignored, or shares a
     * channel with them sees the new one. Every rename reaches them, so the official client can
     * always match the entry by the name just given up.
     */
    static onDisplayNameChanged(player) {
        if (this.offlinePlayerIds.has(player.getIndex()))
            return;
        this.sendSnapshot(player);
        const renamed = player.getLongUsername();
        World.getPlayers().forEach((other) => {
            if (other && other !== player && !this.offlinePlayerIds.has(other.getIndex()) &&
                (other.getRelations().hasFriend(renamed) || other.getRelations().hasIgnore(renamed))) {
                this.sendSnapshot(other);
            }
        });
        const ownerKey = this.membershipByPlayer.get(player.getIndex());
        if (ownerKey)
            this.broadcastChannel(ownerKey);
        const owned = accountName(player.getUsername())?.key;
        if (owned && owned !== ownerKey)
            this.broadcastChannel(owned);
    }
    static broadcastChannel(ownerKey) {
        const channel = this.channels.get(ownerKey);
        if (!channel)
            return;
        for (const member of channel.members.values())
            this.sendSnapshot(member);
    }
    /**
     * What a player typed, on one line, trimmed and cut. "<", ">" and "@" stay as typed (a message can
     * pass here twice), so whatever sends the text escapes them last, with Misc.escapeTags.
     */
    static cleanMessage(value, maxLength) {
        return Misc.typedText(value, maxLength);
    }
    /** The name a friends, clan or group chat line shows: chat icons, then the display name, as in a private message. */
    static chatName(player) {
        return privateMessageFrom(player);
    }
    static allowChat(player, text) {
        if (PlayerPunishment.muted(player.getUsername()) || PlayerPunishment.IPMuted(player.getHostAddress())) {
            this.gameMessage(player, "You are muted and cannot chat.");
            return false;
        }
        // The filter reads the text without its brackets, as public chat's does, so a bracket can't
        // split a blocked word.
        if (Misc.blockedWord(text.replace(/[<>]/g, ""))) {
            this.gameMessage(player, "Your message did not make it past the filter.");
            return false;
        }
        return true;
    }
    static persist(player) {
        try {
            GameConstants.PLAYER_PERSISTENCE.requestSave(player, "clan-roster");
        }
        catch (error) {
            console.warn(`[social] failed to save ${player.getUsername()}`, error);
        }
    }
    static gameMessage(player, text) {
        player.sendMessage(text);
    }
    static notification(player, text) {
        player.getSession().sendClientPacket(encodeChatMessage("game", text, "", "", -1, FRIENDS_CHAT_NOTIFICATION_TYPE));
    }
}

module.exports = { FriendsChatManager, FriendsChatRank, CHAT_FILTERS_ATTRIBUTE, CHAT_BUTTONS, CLAN_CHAT_ATTRIBUTE, accountName, typedAccount, FRIENDS_PANEL_ATTRIBUTE };