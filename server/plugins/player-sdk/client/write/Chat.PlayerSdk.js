"use strict";

// The `write` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Chat

const { Messages, chunk } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkWriteChat {
  /** Public chat. Long text is split into lines the chatbox takes (80 characters). */
  say(text) {
    const chunks = chunk(String(text), 80);
    // A line that is not a command never turns into one when it is split: the server reads each chat line on its own, tags
    // stripped, and runs one that starts with "::" with the account's rights. Nothing of such a line is sent.
    if (!Messages.typesCommand(text) && chunks.some((part) => Messages.typesCommand(part))) {
      throw new Error("say: split into chat lines, this text would send one the server runs as a command ('::'); nothing was sent");
    }
    for (const part of chunks) this.send(Messages.say(part));
    return { success: true, chunks: chunks.length };
  }

  /** Say something in public chat. */
  sendSay(text) {
    return this.say(text);
  }

  /** A private message to any online player. */
  dm(name, text) {
    const chunks = chunk(String(text), 80);
    for (const part of chunks) this.send(Messages.privateMessage(name, part));
    return { success: true, chunks: chunks.length };
  }

  /** Send a private message to a player. */
  sendPrivateMessage(name, text) {
    return this.dm(name, text);
  }

  /** Set the chat filters: public, private and trade chat modes (0 on, 1 friends, 2 off, 3 hide...). */
  sendChatFilter(publicMode, privateMode, tradeMode) {
    return this.send(Messages.chatFilter(publicMode, privateMode, tradeMode));
  }

  /** Say something in the clan chat channel the player is in. */
  sendClanChat(text, clanType = 0) {
    return this.send(Messages.clanChat(text, clanType));
  }

  /** Kick, ban or mute a member of the clan channel (the player needs the rank). */
  sendClanChannelAction(action, name, value = 0) {
    return this.send(Messages.clanChannelAction(action, name, value));
  }

  /** A friends chat or friends list click: `{ action: "join" | "leave" | "kick" | "add_friend" | "remove_friend" | "set_friend_rank" | "add_ignore" | "remove_ignore", name?, rank? }`. */
  sendFriendsChatAction(action) {
    return this.send(Messages.friendsChatAction(action));
  }

  /** Report a player for breaking a rule (optionally muting them for the reporter). */
  sendReportAbuse(name, ruleId, mute = false) {
    return this.send(Messages.reportAbuse(name, ruleId, mute));
  }
}

module.exports = { Sdk: SdkWriteChat };
