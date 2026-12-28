/**
 * What every part of clans shares: membership, the channel and the packets (docs/clans.md).
 * The clan is persistent (Store.Clans.js); the channel is who is listening right now.
 */

const Store = require("./Store.Clans");
const PERMISSIONS = require("./data/permissions.json");

const OWN_CLAN = 0;
const LISTENED_CLAN = -1;
const CLAN_NOTICE_MESSAGE_TYPE = 43;
const CHANNEL_INTRO = "To talk in your clan's channel, start each line of chat with // or /c.";

// clan_affinitystatus and its guest twin: 1 No current clan, 3 loaded (rsprox 3886, script 4288).
const CLAN_STATUS_VARBIT = 933;
const GUEST_CLAN_STATUS_VARBIT = 12164;
const NO_CLAN = 1;
const CLAN_LOADED = 3;
const HOME_WORLD_VARBIT = 12167; // clan_transmit_homeworld
const GUEST_HOME_WORLD_VARBIT = 12168; // clan_transmit_guest_homeworld
const LOAD_AS_GUEST_VARBIT = 12165; // clan_transmit_loadasguest
const APPLYING_VARBIT = 12166; // clan_transmit_guestisapplying
/** The clan is inviting applications (rsprox 2778 tick 181 sets it in varp 3019). */
const RECRUITER_VARBIT = 12170; // clan_i_am_recruiter

const RANK_RECRUIT = 0;
const RANK_ADMINISTRATOR = 100;
const RANK_DEPUTY_OWNER = 125;
const RANK_OWNER = 126;
const RANK_ANYONE = -1;
const NO_SLOT = 0xffff;
const MAX_MEMBERS = 500; // Wiki: Clan

/** Live's day count: 2026-01-07 is day 8715 (rsprox 3886 settings 8). */
const RUNE_DAY_EPOCH_MS = Date.UTC(2002, 1, 27);
const DAY_MS = 86400000;
/** Wiki: Clan. Resigning takes this long, and an owner away this long resigns by themselves. */
const RESIGN_MS = 7 * DAY_MS;
const OWNER_ABSENT_MS = 90 * DAY_MS;

/** script 4302: bits 0-9 hold rank 0's title, an index into enum 3797 (24 Recruit). */
const RANK_TITLES_SETTING = 1;
const RECRUIT_TITLE = 24;
const TITLE_SETTINGS = [1, 2, 3, 4, 5, 102, 103, 104];
const HOME_WORLD_SETTING = 6;
const LAST_SEEN_DAY_SETTING = 8; // today's day, sent with a member's last seen (rsprox 3886 tick 664)
/** A member's extra info bits 0-12 are their last seen day, less this (rsprox 3886: 1835 on day 8715). */
const LAST_SEEN_OFFSET = 6880;
const LAST_SEEN_END_BIT = 12;

// Permission settings, stored as rank + 2 (`clan_permission_get`; rsprox 3886 has 102 for an Administrator).
const SETTING_PERMISSIONS = 12;
const SETTING_ASSIGN_RANKS = 14;
const SETTING_EXPEL = 15;
const SETTING_TITLES = 16;
const SETTING_RECRUIT = 17;
const SETTING_BAN = 18;
const STRUCT_TALK = 2954;
const STRUCT_KICK = 2955;
const COFFER_DEPOSIT_SETTING = 19;
const PERMISSION_ROWS = PERMISSIONS.filter((row) => row.setting !== null && !row.special);
/** Guest minimums share one setting: combat bits 0-6, total 7-18, QP 19-29 (clan_permissions_buttonresynch). */
const GUEST_RULES_SETTING = 26;
/** Plain values, with rsprox 3886's clan's numbers for the level-ups (66-69) and defaults otherwise. */
const VALUE_DEFAULTS = { 7: 0, 11: 1049601, 31: 100000, 65: 100000, 66: 30, 67: 40, 68: 70, 69: 5, 98: 100000, 101: 0, 110: 0, 111: 0, 112: 0 };

/** Channels by clan key, built as players join: { clan, updateNum, users: [{ player, rank, guest }] }. */
const channels = new Map();
const channelOfPlayer = new Map();
const guestChannelOfPlayer = new Map();
/** Who has a clan up on Guest Clan: player -> clan, and clan key -> players. */
const guestClanOfPlayer = new Map();
const guestViewers = new Map();

let core = null;
let emit = () => {};
let onJoined = () => {};
let onLeft = () => {};

function init(apiCore, emitEvent = () => {}) {
  core = apiCore;
  emit = emitEvent;
}

/** The Ironman plugin's answer: "none", "ironman", "ultimate", "hardcore" and so on. */
function ironmanMode(player) {
  const query = { player, mode: "none" };
  emit("ironman:mode", query);
  return query.mode ?? "none";
}

/** Who hears of a member joining or leaving: Broadcasts.Clans.js. */
function setMembershipListeners(joined, left) {
  onJoined = joined;
  onLeft = left;
}

/** The home world and everyone's world: presence is single-world (social-chat-and-following.md). */
function worldNumber() {
  return core.GameConstants.WORLD_NUMBER;
}

function runeDay(now = Date.now()) {
  return Math.floor((now - RUNE_DAY_EPOCH_MS) / DAY_MS);
}

function accountOf(player) {
  return player.getUsername().toLowerCase();
}

/**
 * The name others see for a member, applicant or ban. What is saved is the account and its login
 * name, so a rename needs nothing rewritten. An account with no display name is shown as the game
 * shows it everywhere: its `spelling` with each run of spaces and underscores as one space.
 */
function shownName(account, spelling) {
  return core.DisplayNames.entryOf(account)?.name ?? core.Misc.formatDisplayName(String(spelling ?? ""));
}

/** The name saved with an account: its login name, or what a bot shows, which DisplayNames does not hold. */
function savedNameOf(player) {
  return core.DisplayNames.entryOf(player.getUsername()) ? player.getUsername() : player.getDisplayName();
}

/** An account key as a login name is spelt. */
function loginNameOf(account) {
  return core.Misc.fixName(account.replace(/ /g, "_"));
}

function clanOf(player) {
  return Store.byMember(accountOf(player));
}

function memberOf(clan, account) {
  return clan.members.find((member) => member.account === account);
}

function ownerOf(clan) {
  return clan.members.find((member) => member.rank === RANK_OWNER);
}

function onlinePlayer(account) {
  return core.World.getPlayers().search((player) => accountOf(player) === account) ?? null;
}

/**
 * An account is saved in the spelling its login name has, and an older one can have extra spaces
 * ("Grey  Cat"). accountOf gives that spelling back; a name from anywhere else goes through these two.
 */
function memberNamed(clan, name) {
  const key = core.DisplayNames.key(name);
  return clan.members.find((member) => core.DisplayNames.key(member.account) === key);
}

function playerNamed(name) {
  const key = core.DisplayNames.key(name);
  return core.World.getPlayers().search((player) => core.DisplayNames.key(player.getUsername()) === key) ?? null;
}

function isOnline(player) {
  return core.World.getPlayers().search((other) => other === player) != null;
}

/** Wiki: Clan: the next highest rank, and between equals whoever joined first. */
function successorOf(clan) {
  let best = null;
  for (const member of clan.members) {
    if (member.rank === RANK_OWNER) continue;
    if (!best || member.rank > best.rank || (member.rank === best.rank && member.joinRuneDay < best.joinRuneDay)) {
      best = member;
    }
  }
  return best;
}

/** A new clan's rank for a permission: the row's minimum, else as rsprox 3886's clan has it. */
function defaultRank(row) {
  if (row.minRank !== null) return row.minRank;
  if (row.category.startsWith("Notifications") || row.setting === COFFER_DEPOSIT_SETTING) return RANK_RECRUIT;
  return RANK_ADMINISTRATOR;
}

function permissionRank(clan, setting) {
  const saved = clan.permissions?.[setting];
  return saved ?? defaultRank(PERMISSION_ROWS.find((row) => row.setting === setting));
}

function rowByStruct(struct) {
  return PERMISSIONS.find((row) => row.struct === struct);
}

/** Talk and kick live on the clan itself, as the packets carry them. */
function rowRank(clan, row) {
  if (row.struct === STRUCT_TALK) return clan.talkRank;
  if (row.struct === STRUCT_KICK) return clan.kickRank;
  return permissionRank(clan, row.setting);
}

function titleSetting(clan, setting) {
  return clan.titles?.[setting] ?? (setting === RANK_TITLES_SETTING ? RECRUIT_TITLE : 0);
}

function settingValue(clan, setting) {
  return clan.values?.[setting] ?? VALUE_DEFAULTS[setting] ?? 0;
}

function setSettingValue(clan, setting, value) {
  clan.values = { ...clan.values, [setting]: value };
  sendSettingsDelta(clan, [{ type: "int_setting", setting, value }]);
}

function guestRules(clan) {
  const value = clan.values?.[GUEST_RULES_SETTING] ?? 0;
  return { combat: value & 0x7f, total: (value >>> 7) & 0xfff, qp: (value >>> 19) & 0x7ff, iron: (value >>> 30) & 3 };
}

function setGuestRules(clan, rules) {
  setSettingValue(clan, GUEST_RULES_SETTING, (rules.combat & 0x7f) | ((rules.total & 0xfff) << 7) | ((rules.qp & 0x7ff) << 19) | ((rules.iron & 3) << 30));
}

function memberExtraInfo(member) {
  return (member.lastSeenDay ?? LAST_SEEN_OFFSET) - LAST_SEEN_OFFSET;
}

function settingsSnapshot(clan) {
  const ownerSlot = clan.members.findIndex((member) => member.rank === RANK_OWNER);
  const successor = clan.resignDueAt ? successorOf(clan) : null;
  return {
    updateNum: clan.updateNum,
    creationTime: clan.creationTime,
    name: clan.name,
    allowGuests: clan.allowGuests,
    talkRank: clan.talkRank,
    kickRank: clan.kickRank,
    ownerSlot: ownerSlot < 0 ? NO_SLOT : ownerSlot,
    replacementOwnerSlot: successor ? clan.members.indexOf(successor) : NO_SLOT,
    members: clan.members.map((member) => ({
      name: shownName(member.account, member.name),
      rank: member.rank,
      extraInfo: memberExtraInfo(member),
      joinRuneDay: member.joinRuneDay,
      muted: member.muted,
    })),
    banned: (clan.banned ?? []).map((name) => shownName(name, name)),
    settings: [
      ...TITLE_SETTINGS.map((id) => ({ id, value: titleSetting(clan, id) })),
      { id: HOME_WORLD_SETTING, value: worldNumber() },
      { id: LAST_SEEN_DAY_SETTING, value: runeDay() },
      ...PERMISSION_ROWS.map((row) => ({ id: row.setting, value: permissionRank(clan, row.setting) + 2 })),
      { id: GUEST_RULES_SETTING, value: clan.values?.[GUEST_RULES_SETTING] ?? 0 },
      ...Object.keys(VALUE_DEFAULTS).map((id) => ({ id: Number(id), value: settingValue(clan, Number(id)) })),
    ],
  };
}

/** Named as in their chat lines: the client finds a line's speaker in the channel by name. */
function channelUser({ player, rank }) {
  return { name: player.getDisplayName(), rank, world: worldNumber() };
}

function channelSnapshot(channel) {
  const { clan, updateNum, users } = channel;
  return {
    key: clan.key,
    updateNum,
    name: clan.name,
    talkRank: clan.talkRank,
    kickRank: clan.kickRank,
    users: users.map(channelUser),
  };
}

function send(player, packet) {
  player.getSession().sendClientPacket(packet);
}

function sendNotice(player, text) {
  player.getPacketSender().sendTypedMessage(CLAN_NOTICE_MESSAGE_TYPE, text);
}

function sendVarClan(player, id, value) {
  send(player, core.encodeClanVar(id, value));
}

function userClanType(user) {
  return user.guest ? LISTENED_CLAN : OWN_CLAN;
}

function sendDelta(channel, event) {
  channel.updateNum++;
  for (const user of channel.users) {
    send(user.player, core.encodeClanChannelDelta(userClanType(user), channel.clan.key, channel.updateNum, [event]));
  }
}

function sendChannelFull(channel) {
  const snapshot = channelSnapshot(channel);
  for (const user of channel.users) send(user.player, core.encodeClanChannelFull(userClanType(user), snapshot));
}

function addUser(player, clan, user, seats) {
  let channel = channels.get(clan.key);
  if (!channel) {
    channel = { clan, updateNum: 0, users: [] };
    channels.set(clan.key, channel);
  }
  sendDelta(channel, { type: "add", user: channelUser(user) });
  channel.users.push(user);
  seats.set(player, channel);
  send(player, core.encodeClanChannelFull(userClanType(user), channelSnapshot(channel)));
}

function joinChannel(player, clan, member) {
  if (channelOfPlayer.has(player)) return;
  addUser(player, clan, { player, rank: member.rank, guest: false }, channelOfPlayer);
}

function joinGuestChannel(player, clan) {
  if (guestChannelOfPlayer.has(player)) return;
  addUser(player, clan, { player, rank: RANK_ANYONE, guest: true }, guestChannelOfPlayer);
}

function removeUser(player, seats, guest) {
  const channel = seats.get(player);
  if (!channel) return;
  seats.delete(player);
  const index = channel.users.findIndex((user) => user.player === player && user.guest === guest);
  channel.users.splice(index, 1);
  if (channel.users.length === 0) channels.delete(channel.clan.key);
  else sendDelta(channel, { type: "delete", index });
}

function removeFromChannel(player) {
  removeUser(player, channelOfPlayer, false);
}

function removeFromGuestChannel(player) {
  if (!guestChannelOfPlayer.has(player)) return;
  removeUser(player, guestChannelOfPlayer, true);
  send(player, core.encodeClanChannelFull(LISTENED_CLAN, null));
}

function channelOf(player) {
  return channelOfPlayer.get(player);
}

function guestChannelOf(player) {
  return guestChannelOfPlayer.get(player);
}

function channelFor(clan) {
  return channels.get(clan.key);
}

function guestClanOf(player) {
  return guestClanOfPlayer.get(player);
}

/** The clan goes up on the player's Guest Clan tab: its settings, loaded status and home world. */
function addGuestViewer(player, clan) {
  guestClanOfPlayer.set(player, clan);
  let viewers = guestViewers.get(clan.key);
  if (!viewers) {
    viewers = new Set();
    guestViewers.set(clan.key, viewers);
  }
  viewers.add(player);
  send(player, core.encodeClanSettingsFull(LISTENED_CLAN, settingsSnapshot(clan)));
  player.getPacketSender().sendVarbit(GUEST_CLAN_STATUS_VARBIT, CLAN_LOADED).sendVarbit(GUEST_HOME_WORLD_VARBIT, worldNumber());
}

function removeGuestViewer(player) {
  removeFromGuestChannel(player);
  const clan = guestClanOfPlayer.get(player);
  if (!clan) return;
  guestClanOfPlayer.delete(player);
  guestViewers.get(clan.key)?.delete(player);
  send(player, core.encodeClanSettingsFull(LISTENED_CLAN, null));
  player.getPacketSender().sendVarbit(GUEST_CLAN_STATUS_VARBIT, NO_CLAN).sendVarbit(GUEST_HOME_WORLD_VARBIT, 0);
  clearGuestScreenVarbits(player);
}

/** The Guest Info screen's "loaded as guest" and "applying" flags go back to 0. */
function clearGuestScreenVarbits(player) {
  player.getPacketSender().sendVarbit(LOAD_AS_GUEST_VARBIT, 0).sendVarbit(APPLYING_VARBIT, 0);
}

/** The account's pending application to the clan, if any, is withdrawn (it became a member). */
function dropApplication(clan, account) {
  if (!(clan.applicants ?? []).some((entry) => entry.account === account)) return;
  clan.applicants = clan.applicants.filter((entry) => entry.account !== account);
  Store.save();
}

/** A login's starting point: nothing up on the Guest Clan tab, and the client told so. */
function resetGuestView(player) {
  send(player, core.encodeClanSettingsFull(LISTENED_CLAN, null));
  send(player, core.encodeClanChannelFull(LISTENED_CLAN, null));
  player.getPacketSender().sendVarbit(GUEST_CLAN_STATUS_VARBIT, NO_CLAN).sendVarbit(GUEST_HOME_WORLD_VARBIT, 0);
}

function sendClan(player, clan) {
  send(player, core.encodeClanSettingsFull(OWN_CLAN, clan ? settingsSnapshot(clan) : null));
  player
    .getPacketSender()
    .sendVarbit(CLAN_STATUS_VARBIT, clan ? CLAN_LOADED : NO_CLAN)
    .sendVarbit(HOME_WORLD_VARBIT, clan ? worldNumber() : 0)
    .sendVarbit(RECRUITER_VARBIT, clan?.inviting ? 1 : 0);
  // Join, leave, kick and disband all come through here; the worn motif follows the clan.
  player.getUpdateFlag?.()?.flag?.(core.Flag.APPEARANCE);
}

/** The changes as live sends them, saved, to everyone online in the clan. */
function sendSettingsDelta(clan, updates) {
  clan.updateNum++;
  Store.save();
  const packet = core.encodeClanSettingsDelta(OWN_CLAN, clan.updateNum, updates);
  for (const member of clan.members) {
    const player = onlinePlayer(member.account);
    if (player) send(player, packet);
  }
  const forViewers = core.encodeClanSettingsDelta(LISTENED_CLAN, clan.updateNum, updates);
  for (const player of guestViewers.get(clan.key) ?? []) send(player, forViewers);
}

/** A channel member's rank follows their clan rank. */
function refreshChannel(clan) {
  const channel = channels.get(clan.key);
  if (!channel) return;
  for (const user of channel.users) {
    const member = user.guest ? null : memberOf(clan, accountOf(user.player));
    if (member) user.rank = member.rank;
  }
  channel.updateNum++;
  sendChannelFull(channel);
}

/** Tells everyone online in the clan the whole clan again, for changes with no delta. */
function refreshClan(clan) {
  clan.updateNum++;
  Store.save();
  for (const member of clan.members) {
    const player = onlinePlayer(member.account);
    if (player) sendClan(player, clan);
  }
  const forViewers = core.encodeClanSettingsFull(LISTENED_CLAN, settingsSnapshot(clan));
  for (const player of guestViewers.get(clan.key) ?? []) send(player, forViewers);
  refreshChannel(clan);
}

/** "display-names:changed": every clan that lists the player, as a member, a guest or a ban, is sent again with the new name. */
function renamed(player) {
  const account = accountOf(player);
  const guestClan = guestChannelOf(player)?.clan;
  for (const clan of Store.all()) {
    if (memberOf(clan, account) || isBanned(clan, account)) refreshClan(clan);
    else if (clan === guestClan) refreshChannel(clan);
  }
}

function setMemberRank(clan, member, rank) {
  member.rank = rank;
  sendSettingsDelta(clan, [{ type: "member_rank", index: clan.members.indexOf(member), rank }]);
  refreshChannel(clan);
}

function setMemberMuted(clan, member, muted) {
  member.muted = muted;
  sendSettingsDelta(clan, [{ type: "member_muted", index: clan.members.indexOf(member), muted }]);
}

function setRowRank(clan, row, rank) {
  if (row.struct === STRUCT_TALK) clan.talkRank = rank;
  else if (row.struct === STRUCT_KICK) clan.kickRank = rank;
  else {
    clan.permissions = { ...clan.permissions, [row.setting]: rank };
    sendSettingsDelta(clan, [{ type: "int_setting", setting: row.setting, value: rank + 2 }]);
    return;
  }
  refreshClan(clan);
}

function setBanned(clan, names) {
  clan.banned = names;
  refreshClan(clan);
}

function setTitles(clan, titles) {
  clan.titles = Object.fromEntries(titles);
  sendSettingsDelta(clan, [...titles].map(([setting, value]) => ({ type: "int_setting", setting, value })));
}

/** A member logging in, as rsprox 3886 tick 664 has it. */
function noteSeen(clan, member) {
  const day = runeDay();
  member.lastSeenDay = day;
  sendSettingsDelta(clan, [
    {
      type: "member_extra_info",
      index: clan.members.indexOf(member),
      value: memberExtraInfo(member),
      startBit: 0,
      endBit: LAST_SEEN_END_BIT,
    },
    { type: "int_setting", setting: LAST_SEEN_DAY_SETTING, value: day },
  ]);
}

function newMember(player, rank) {
  return {
    account: accountOf(player),
    name: savedNameOf(player),
    rank,
    joinRuneDay: runeDay(),
    lastSeenDay: runeDay(),
    muted: false,
    leftChannel: false,
  };
}

/** The players' new clan, with the first of them as its owner. */
function createClan(name, players) {
  const clan = Store.create({
    name,
    creationTime: runeDay(),
    updateNum: 1,
    allowGuests: true,
    talkRank: RANK_ANYONE,
    kickRank: RANK_ADMINISTRATOR,
    ownerLastSeen: Date.now(),
    resignDueAt: 0,
    bansByAccount: true,
    members: players.map((player, index) => newMember(player, index === 0 ? RANK_OWNER : RANK_RECRUIT)),
  });
  for (const player of players) enterClan(player, clan);
  return clan;
}

/** A guest of the clan leaves its guest channel first (a member is in its channel once), and its application is withdrawn. */
function enterClan(player, clan) {
  if (guestClanOf(player)?.key === clan.key) removeGuestViewer(player);
  dropApplication(clan, accountOf(player));
  sendClan(player, clan);
  joinChannel(player, clan, memberOf(clan, accountOf(player)));
  sendNotice(player, CHANNEL_INTRO);
}

function addMember(clan, player, rank = RANK_RECRUIT) {
  const member = newMember(player, rank);
  clan.members.push(member);
  sendSettingsDelta(clan, [{ type: "add_member", name: shownName(member.account, member.name), joinRuneDay: member.joinRuneDay }]);
  onJoined(clan, shownName(member.account, member.name));
  enterClan(player, clan);
}

/** An application accepted while its maker is away. */
function addOfflineMember(clan, account, name) {
  const day = runeDay();
  dropApplication(clan, account);
  clan.members.push({ account, name, rank: RANK_RECRUIT, joinRuneDay: day, lastSeenDay: day, muted: false, leftChannel: false });
  sendSettingsDelta(clan, [{ type: "add_member", name: shownName(account, name), joinRuneDay: day }]);
  onJoined(clan, shownName(account, name));
}

/** The member's channel and clan go, whether they are online or not. */
function removeMember(clan, account) {
  const index = clan.members.findIndex((member) => member.account === account);
  if (index < 0) return;
  const [removed] = clan.members.splice(index, 1);
  const player = onlinePlayer(account);
  if (player) {
    removeFromChannel(player);
    send(player, core.encodeClanChannelFull(OWN_CLAN, null));
    sendClan(player, null);
  }
  sendSettingsDelta(clan, [{ type: "delete_member", index }]);
  onLeft(clan, shownName(removed.account, removed.name));
}

/** Bans are saved as login names, so they follow the account through a rename. */
function isBanned(clan, username) {
  const account = core.DisplayNames.key(username);
  return (clan.banned ?? []).some((banned) => core.DisplayNames.key(banned) === account);
}

/** Bans saved before that hold the name as typed: once, at startup, a display name becomes its account's, listed once. */
function settleStoredBans() {
  let changed = false;
  for (const clan of Store.all()) {
    if (clan.bansByAccount) continue;
    const banned = (clan.banned ?? []).map((name) => {
      const account = core.DisplayNames.ownerOf(name);
      return account && account !== core.DisplayNames.key(name) ? loginNameOf(account) : name;
    });
    clan.banned = [...new Map(banned.map((name) => [core.DisplayNames.key(name), name])).values()];
    clan.bansByAccount = true;
    changed = true;
  }
  if (changed) Store.save();
}

function deleteClan(clan) {
  for (const player of [...(guestViewers.get(clan.key) ?? [])]) removeGuestViewer(player);
  guestViewers.delete(clan.key);
  for (const member of clan.members) {
    const player = onlinePlayer(member.account);
    if (player) {
      removeFromChannel(player);
      send(player, core.encodeClanChannelFull(OWN_CLAN, null));
    }
  }
  channels.delete(clan.key);
  Store.remove(clan);
  for (const member of clan.members) {
    const player = onlinePlayer(member.account);
    if (player) sendClan(player, null);
  }
}

/**
 * Finishes a resignation that is due, and replaces an owner who has been away too long at once
 * (rsprox has the message; Wiki: Clan). Runs when a member logs in or opens the settings, which is
 * when it can matter. The old owner's new rank is ours. A clan with nobody else in it is deleted
 * when its resignation ends.
 */
function settleOwnership(clan, now = Date.now()) {
  const owner = ownerOf(clan);
  const successor = successorOf(clan);
  const absent = now - clan.ownerLastSeen >= OWNER_ABSENT_MS;
  const resigned = clan.resignDueAt && now >= clan.resignDueAt;
  if (resigned && !successor) {
    deleteClan(clan);
    return;
  }
  if (!owner || !successor || (!absent && !resigned)) return;
  owner.rank = RANK_DEPUTY_OWNER;
  successor.rank = RANK_OWNER;
  clan.resignDueAt = 0;
  clan.ownerLastSeen = now;
  refreshClan(clan);
  if (!absent || resigned) return;
  const notice = `${shownName(owner.account, owner.name)} has been inactive for over 90 days. The new Clan Owner is <col=ef1020>${shownName(successor.account, successor.name)}</col>.`;
  for (const member of clan.members) onlinePlayer(member.account)?.sendMessage(notice);
}

function reset() {
  channels.clear();
  channelOfPlayer.clear();
  guestChannelOfPlayer.clear();
  guestClanOfPlayer.clear();
  guestViewers.clear();
  Store.reset();
}

module.exports = {
  CHANNEL_INTRO,
  GUEST_CLAN_STATUS_VARBIT,
  LISTENED_CLAN,
  MAX_MEMBERS,
  OWN_CLAN,
  RECRUITER_VARBIT,
  RANK_ADMINISTRATOR,
  RANK_OWNER,
  RANK_RECRUIT,
  RESIGN_MS,
  SETTING_ASSIGN_RANKS,
  SETTING_BAN,
  SETTING_EXPEL,
  SETTING_PERMISSIONS,
  SETTING_RECRUIT,
  SETTING_TITLES,
  accountOf,
  ironmanMode,
  addGuestViewer,
  addMember,
  addOfflineMember,
  channelFor,
  channelOf,
  clanOf,
  clearGuestScreenVarbits,
  createClan,
  deleteClan,
  enterClan,
  guestChannelOf,
  guestClanOf,
  guestRules,
  init,
  isBanned,
  isOnline,
  joinChannel,
  joinGuestChannel,
  loginNameOf,
  memberNamed,
  memberOf,
  noteSeen,
  onlinePlayer,
  ownerOf,
  permissionRank,
  playerNamed,
  refreshClan,
  removeFromChannel,
  removeFromGuestChannel,
  removeGuestViewer,
  removeMember,
  renamed,
  reset,
  resetGuestView,
  rowByStruct,
  rowRank,
  runeDay,
  savedNameOf,
  send,
  sendClan,
  sendNotice,
  sendVarClan,
  setBanned,
  setGuestRules,
  setMembershipListeners,
  setSettingValue,
  settingValue,
  setMemberMuted,
  setMemberRank,
  setRowRank,
  setTitles,
  settleOwnership,
  settleStoredBans,
  shownName,
  titleSetting,
  worldNumber,
};
