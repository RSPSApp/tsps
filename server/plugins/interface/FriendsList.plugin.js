const { FriendsChatManager, FriendsChatRank, CHAT_FILTERS_ATTRIBUTE, CHAT_BUTTONS, FRIENDS_PANEL_ATTRIBUTE } = require("./FriendsChatManager");
const SideTabOptions = require("./SideTabOptions");

let pluginApi = null;

/**
 * friends-chat:channel - { player } or { key } -> reply `channel` (the chat-channel the player
 * is in, or with that key, or null: key, ownerName, name, members, kickRank, rankOf(member))
 * and `ranks` (FriendsChatRank).
 */
function describeChannel(request) {
  if (!request) return;
  if (request.key) request.channel = FriendsChatManager.channelByKey(request.key);
  else if (request.player) request.channel = FriendsChatManager.channelOf(request.player);
  request.ranks = FriendsChatRank;
}

/** friends-chat:join - { player, owner, notify } -> reply `joined`. */
function joinChannel(request) {
  if (!request?.player) return;
  request.joined = FriendsChatManager.join(request.player, request.owner, request.notify !== false);
}

/** friends-chat:leave - { player, notify }. */
function leaveChannel(request) {
  if (request?.player) FriendsChatManager.leave(request.player, request.notify !== false);
}

/** Tells other plugins a member left a chat-channel (left, kicked, or logged out). */
function announceLeave(player, channelKey) {
  pluginApi?.emitCustomEvent("friends-chat:left", { player, channelKey });
}

/**
 * "friends-chat:joined" ({ player, channelKey, rejoin }): the counterpart of "friends-chat:left".
 * `rejoin` is true for the return to the player's last channel at login, not a join they made.
 */
function announceJoin(player, channelKey, { rejoin = false } = {}) {
  pluginApi?.emitCustomEvent("friends-chat:joined", { player, channelKey, rejoin });
}

/**
 * "friends-chat:system-channel" ({ key, channel }): runs a chat-channel no player owns under `key`
 * ({ ownerName, channelName, entryRank?, talkRank?, kickRank?, admits?(player) }), or ends it
 * when channel is null.
 */
function systemChannel({ key, channel }) {
  if (!key) return;
  if (channel) FriendsChatManager.registerSystemChannel(key, channel);
  else FriendsChatManager.removeSystemChannel(key);
}

/** "friends:send-private-message" ({ sender, recipient, text, sent }): a message sent for a player, such as a bot's reply. */
function sendPrivateMessage(event) {
  const { sender, recipient, text } = event ?? {};
  if (!sender || !recipient || !FriendsChatManager.allowChat(sender, String(text ?? ""))) return;
  event.sent = FriendsChatManager.deliverPrivateMessage(sender, recipient, text);
}

/** "display-names:changed" ({ player, previous, name }). */
function showChangedDisplayName({ player }) {
  if (player) FriendsChatManager.onDisplayNameChanged(player);
}

const FRIENDS_LIST_GROUP = 429; // friends

/** A click on the Game, Channel or Clan button: saves the filter it sets (see FriendsChatManager.handleChatFilterClick). */
function chatFilterButton({ player, buttonId, opId, action }) {
  return FriendsChatManager.handleChatFilterClick(player, buttonId, opId ?? action);
}

/** The saved chat filters, once the game frame is up (see FriendsChatManager.restoreChatFilters). */
function restoreChatFilters({ player }) {
  FriendsChatManager.restoreChatFilters(player);
}

const FRIENDS_SIDE_TAB = 9;
const OTHER_LIST_OPTION = 2;

/** The tab stone's "Ignore List", or "Friends List" while that is shown (rsprox 241/911413 tick 152). */
function stoneOption({ player, opId }) {
  if (opId !== OTHER_LIST_OPTION) return false;
  SideTabOptions.bringForward(player, FRIENDS_SIDE_TAB);
  FriendsChatManager.showPanel(player, player.getAttribute(FRIENDS_PANEL_ATTRIBUTE) !== 1);
  return true;
}

function restoreFriendsPanel({ player }) {
  FriendsChatManager.restorePanel(player);
}

function restoreFriendsPanelOnMount({ player, group }) {
  if (group === FRIENDS_LIST_GROUP) FriendsChatManager.restorePanel(player);
}

module.exports = {
  name: "FriendsList",
  description: "Friends list and friends chat: private messages, chat filters and friends-chat channels.",
  register(api) {
    api.onCustomEvent("friends:send-private-message", sendPrivateMessage);
    pluginApi = api;
    FriendsChatManager.memberRemoved = announceLeave;
    FriendsChatManager.memberAdded = announceJoin;
    api.onCustomEvent("friends-chat:system-channel", systemChannel);
    api.onCustomEvent("friends-chat:channel", describeChannel);
    api.onCustomEvent("friends-chat:join", joinChannel);
    api.onCustomEvent("friends-chat:leave", leaveChannel);
    api.onCustomEvent("display-names:changed", showChangedDisplayName);
    api.persistAttribute(CHAT_FILTERS_ATTRIBUTE);
    api.persistAttribute(FRIENDS_PANEL_ATTRIBUTE, 0);
    api.onInterfaceActionButton(CHAT_BUTTONS, chatFilterButton);
    api.onInterfaceActionButton(SideTabOptions.stones(FRIENDS_SIDE_TAB), stoneOption);
    api.onCustomEvent("player:bootstrap-complete", restoreChatFilters);
    api.onCustomEvent("player:bootstrap-complete", restoreFriendsPanel);
    api.onCustomEvent("gameframe:ready", restoreFriendsPanel);
    api.onCustomEvent("gameframe:tab-mounted", restoreFriendsPanelOnMount);

    api.onPlayerLogin(({ player }) => {
      FriendsChatManager.onLogin(player);
    });

    api.onPlayerLogout(({ player }) => {
      FriendsChatManager.onLogout(player);
    });

    api.onSocialPacket((event) => {
      const { player, packet } = event;
      if (packet.type === "friends_chat_action") {
        FriendsChatManager.handleAction(player, packet.action);
      } else if (packet.type === "private_message") {
        // Delivered messages are announced, so a plugin can answer for its player (AI bots).
        const delivered = FriendsChatManager.handlePrivateMessage(player, packet.recipient, packet.text);
        if (delivered) {
          api.emitCustomEvent("friends:private-message", { sender: player, recipient: delivered.recipient, text: delivered.text });
        }
      } else if (packet.type === "chat_filter") {
        FriendsChatManager.setChatFilters(player, packet.publicMode, packet.privateMode, packet.tradeMode);
      } else if (packet.type === "chat" && packet.messageType === "friends_chat") {
        FriendsChatManager.handleChat(player, packet.text);
      } else {
        return; // public_chat and other packets are not ours
      }
      // Do NOT mark public_chat or other packet types as handled — let them
      // continue to their proper handlers. The old catch-all else broke public chat.
      if (packet.type === "friends_chat_action" || packet.type === "private_message" || packet.type === "chat_filter" || (packet.type === "chat" && packet.messageType === "friends_chat")) {
        event.handled = true;
      }
    });

    api.onInterfaceActionClick((event) => {
      if (FriendsChatManager.handleWidgetAction(
        event.player,
        event.groupId ?? -1,
        event.childId ?? -1,
        event.option,
        event.opId ?? event.action,
      )) {
        event.handled = true;
      }
    });
  },
};
