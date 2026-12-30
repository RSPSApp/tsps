"use strict";

// The `read` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Chat

const { Messages, toRegex, track } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkReadChat {
  /**
   * Chat and game messages, oldest first: `{ serial, tick, type, from, text }`. `types` filters
   * (game, typed, public, private, request, special); `limit` keeps the newest.
   */
  getChat({ types, from, limit = 100 } = {}) {
    const view = track(this.player(), this.core.World);
    let chat = view.chat;
    if (types) chat = chat.filter((entry) => types.includes(entry.type));
    if (from) {
      const regex = toRegex(from);
      chat = chat.filter((entry) => entry.from && regex.test(entry.from));
    }
    return chat.slice(-limit);
  }

  /** Messages this SDK has not returned from getNewChat before. */
  getNewChat(options = {}) {
    const view = track(this.player(), this.core.World);
    const fresh = this.getChat({ ...options, limit: Infinity }).filter((entry) => entry.serial > (this.chatSeen ?? 0));
    this.chatSeen = view.chatSerial;
    return fresh;
  }

  /** Recent chat from one player. */
  getChatFrom(name, limit = 100) {
    return this.getChat({ from: name, limit });
  }

  /**
   * A clan of one type as the clan packets told the client (CLANSETTINGS and CLANCHANNEL, full and delta): 0 your clan, 1 your
   * Group Ironman group (affined), 2 a guest clan. `{ name, owner, members: [{ name, rank, muted, extraInfo }], vars: { id: value },
   * channel: { name, users: [{ name, rank, world }] } | null }`, or null when the client has none of that type.
   */
  getClan(clanType = 0) {
    const clan = track(this.player(), this.core.World).clans?.[clanType];
    const settings = clan?.settings;
    if (!settings && !clan?.channel) return null;
    return {
      name: settings?.name ?? clan.channel?.name ?? null,
      owner: settings?.members[settings.ownerSlot]?.name ?? null,
      members: (settings?.members ?? []).map((member) => ({ ...member })),
      vars: { ...(settings?.vars ?? {}) },
      channel: clan?.channel ? { name: clan.channel.name, users: clan.channel.users.map((user) => ({ ...user })) } : null,
    };
  }

  /**
   * The chat-channel the player is in, as its tab lists it: `{ name, owner, rank, kickRank, members: [{ name, world, rank }] }`
   * (`rank` is the player's own; the owner's is 7), or null outside one.
   */
  getChatChannel() {
    const channel = track(this.player(), this.core.World).chatChannel;
    return channel ? { ...channel, members: channel.members.map((member) => ({ ...member })) } : null;
  }

  /** Everything else the client was told, in order: `{ serial, tick, method, args }`. */
  getClientEvents({ method, sinceSerial = 0, limit = 100 } = {}) {
    const events = track(this.player(), this.core.World).events
      .filter((entry) => entry.serial > sinceSerial && (!method || entry.method === method));
    return events.slice(-limit);
  }
}

module.exports = { Sdk: SdkReadChat };
