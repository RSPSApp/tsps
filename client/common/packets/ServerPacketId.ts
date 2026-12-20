/**
 * Server-to-Client Packet IDs - Binary protocol matching OSRS reference
 *
 * Each packet type has a unique opcode for binary encoding.
 * This replaces the JSON { type: "...", payload: {...} } format.
 */
export const enum ServerPacketId {
    // ========================================
    // CORE PROTOCOL (0-19)
    // ========================================
    WELCOME = 0,
    TICK = 1,
    HANDSHAKE = 2,
    LOGIN_RESPONSE = 3,
    LOGOUT_RESPONSE = 4,
    PATH_RESPONSE = 5,
    PLUGIN_MESSAGE = 6,
    CHARACTER_LIST = 7,
    CHARACTER_RESULT = 8,

    // ========================================
    // PLAYER/NPC SYNC (20-39)
    // ========================================
    PLAYER_SYNC = 20,
    NPC_INFO = 21,
    ANIM = 22,
    MOVEMENT_POSITION = 23,
    NPC_ANIM_SPECIFIC = 24,
    NPC_SPOTANIM_SPECIFIC = 25,
    NPC_HEADICON_SPECIFIC = 26,

    // ========================================
    // VARPS/VARBITS (40-49)
    // ========================================
    VARP_SMALL = 40, // varp with value 0-255
    VARP_LARGE = 41, // varp with value outside byte range
    VARBIT = 42,
    VARP_BATCH = 43, // multiple varps in one packet
    VARP_LONG = 44, // 64-bit varp (rev 241: GE offer price)

    // ========================================
    // INVENTORY/ITEMS (50-69)
    // ========================================
    INVENTORY_SNAPSHOT = 50,
    INVENTORY_SLOT = 51,
    BANK_SNAPSHOT = 52,
    BANK_SLOT = 53,
    INVENTORY_STOP_TRANSMIT = 56, // discard a client container; later updates recreate it
    GROUND_ITEMS = 54,
    GROUND_ITEMS_DELTA = 55,

    // ========================================
    // SKILLS (70-79)
    // ========================================
    SKILLS_SNAPSHOT = 70,
    SKILLS_DELTA = 71,

    // ========================================
    // COMBAT/EFFECTS (80-99)
    // ========================================
    COMBAT_STATE = 80,
    RUN_ENERGY = 81,
    HITSPLAT = 82,
    SPOT_ANIM = 83,
    PROJECTILES = 84,
    SPELL_RESULT = 85,
    DEBUG_PACKET = 86,
    DESTINATION = 87,
    PLAYER_OPTION = 88,
    HINT_ARROW = 89,
    ATTACK_TIMER = 90, // ticks until the local player's next attack (not an OSRS packet)

    // ========================================
    // INTERFACES/WIDGETS (100-119)
    // ========================================
    WIDGET_OPEN = 100,
    WIDGET_CLOSE = 101,
    WIDGET_SET_ROOT = 102,
    WIDGET_OPEN_SUB = 103,
    WIDGET_CLOSE_SUB = 104,
    WIDGET_SET_TEXT = 105,
    WIDGET_SET_HIDDEN = 106,
    WIDGET_SET_ITEM = 107,
    WIDGET_SET_NPC_HEAD = 108,
    WIDGET_SET_FLAGS_RANGE = 109,
    WIDGET_RUN_SCRIPT = 110,
    WIDGET_SET_FLAGS = 111,
    WIDGET_SET_FLAGS_RANGE_V2 = 112, // IF_SETEVENTS_V2: the flags plus a transmit mask for ops 1-32
    WIDGET_SET_ANGLE = 113, // IF_SETANGLE: model angle and zoom (112 went to IF_SETEVENTS_V2 on main)
    WIDGET_SET_ANIMATION = 114,
    WIDGET_SET_PLAYER_HEAD = 115,
    WIDGET_SET_ROTATE_SPEED = 116, // IF_SETROTATESPEED: model x/y rotation speed per graphics cycle
    WIDGET_SET_MODEL = 117,
    WIDGET_SET_POSITION = 118,
    WIDGET_SET_COLOUR = 119,
    WIDGET_SET_ACTIONS = 171, // uid(4), count(1), native operation labels

    // ========================================
    // CHAT/MESSAGES (120-129)
    // ========================================
    CHAT_MESSAGE = 120,
    FRIENDS_CHAT_UPDATE = 121,
    CHAT_FILTER_SETTINGS = 122,
    TRIGGER_ONDIALOGABORT = 123, // runs every interface's onDialogAbort, closing chatbox prompts
    CLAN_SETTINGS_FULL = 124,
    CLAN_CHANNEL_FULL = 125,
    CLAN_CHANNEL_DELTA = 126,
    CLAN_SETTINGS_DELTA = 127,
    CLAN_VAR = 128, // id(2) + value(4): %varclan

    // ========================================
    // WORLD UPDATES (130-149)
    // ========================================
    LOC_CHANGE = 130,
    LOC_ADD_CHANGE = 134,
    LOC_DEL = 135,
    LOC_ANIM = 136,
    CAMERA_CONTROL = 137,
    LOC_MERGE = 138, // temporary player/loc model attachment
    SOUND = 131,
    PLAY_JINGLE = 132,
    PLAY_SONG = 133,
    REBUILD_REGION = 140,
    REBUILD_NORMAL = 141,
    REBUILD_WORLDENTITY = 142,
    WORLDENTITY_INFO = 143,
    REGION_REPLACEMENT = 144,
    SET_INTERACTION_MODE = 145, // OSRS set_interaction_mode: what tile/entity clicks do in a world
    RESET_INTERACTION_MODE = 146, // OSRS reset_interaction_mode: drops a world's own mode
    REGION_REPLACEMENT_COMPRESSED = 147, // deflated REGION_REPLACEMENT payload; dense regions do not fit raw
    HIDE_NPC_OPS = 148, // OSRS set_hide_npc_actions: one global boolean hiding NPC menu actions
    HIDE_OBJ_OPS = 149, // OSRS set_item_ops_disabled (ground items): one global boolean hiding ground-item menu actions

    // ========================================
    // SHOP/TRADE (150-169)
    // ========================================
    SHOP_OPEN = 150,
    SHOP_SLOT = 151,
    SHOP_CLOSE = 152,
    SHOP_MODE = 153,
    TRADE_REQUEST = 154,
    TRADE_OPEN = 155,
    TRADE_UPDATE = 156,
    TRADE_CLOSE = 157,

    // ========================================
    // SCRIPTS (170-179)
    // ========================================
    RUN_CLIENT_SCRIPT = 170,

    // ========================================
    // SMITHING (180-189)
    // ========================================
    SMITHING_OPEN = 180,
    SMITHING_MODE = 181,
    SMITHING_CLOSE = 182,

    // ========================================
    // COLLECTION LOG (190-199)
    // ========================================
    COLLECTION_LOG_SNAPSHOT = 190,

    // ========================================
    // NOTIFICATIONS (200-209)
    // ========================================
    NOTIFICATION = 200,

    // ========================================
    // GAMEMODE (210-219)
    // ========================================
    GAMEMODE_DATA = 210,

    // ========================================
    // SYSTEM (220-249)
    // ========================================
    SYSTEM_UPDATE = 220,
    URL_OPEN = 221, // OSRS url_open: open a web page in the player's browser
    CLIENT_CONFIG_SYNC = 222, // account-backed web client settings snapshot (rl.config.*)

    // ========================================
    // DEBUG (250-255)
    // ========================================
    DEBUG = 250,
}

/**
 * Packet length constants
 * -1 = variable byte (1 byte length prefix)
 * -2 = variable short (2 byte length prefix)
 * positive = fixed length
 */
export const SERVER_PACKET_LENGTHS: Record<ServerPacketId, number> = {
    [ServerPacketId.PLUGIN_MESSAGE]: -2,
    [ServerPacketId.WELCOME]: 8, // tickMs(4) + serverTime(4)
    [ServerPacketId.TICK]: 8, // tick(4) + time(4)
    [ServerPacketId.HANDSHAKE]: -1,
    [ServerPacketId.LOGIN_RESPONSE]: -1,
    [ServerPacketId.LOGOUT_RESPONSE]: -1,
    [ServerPacketId.PATH_RESPONSE]: -1,
    [ServerPacketId.CHARACTER_LIST]: -2,
    [ServerPacketId.CHARACTER_RESULT]: -1,

    [ServerPacketId.PLAYER_SYNC]: -2,
    [ServerPacketId.MOVEMENT_POSITION]: 18,
    [ServerPacketId.NPC_ANIM_SPECIFIC]: 5, // index(2) + id(2) + delay(1)
    [ServerPacketId.NPC_SPOTANIM_SPECIFIC]: 9, // index(2) + id(2) + slot(1) + height(2) + delay(2)
    [ServerPacketId.NPC_HEADICON_SPECIFIC]: 7, // index(2) + slot(1) + archive(2) + frame(2)
    [ServerPacketId.NPC_INFO]: -2,
    [ServerPacketId.ANIM]: 22, // 11 shorts for animation IDs

    [ServerPacketId.VARP_SMALL]: 3, // varpId(2) + value(1)
    [ServerPacketId.VARP_LARGE]: 6, // varpId(2) + value(4)
    [ServerPacketId.VARBIT]: 6, // varbitId(2) + value(4)
    [ServerPacketId.VARP_BATCH]: -1,
    [ServerPacketId.VARP_LONG]: 10, // varpId(2) + value(8)

    [ServerPacketId.INVENTORY_SNAPSHOT]: -2,
    // Quantity is encoded OSRS-style: 1 byte, or 255 + int (variable length).
    [ServerPacketId.INVENTORY_SLOT]: -1,
    [ServerPacketId.BANK_SNAPSHOT]: -2,
    [ServerPacketId.BANK_SLOT]: -1,
    [ServerPacketId.INVENTORY_STOP_TRANSMIT]: 2,
    [ServerPacketId.GROUND_ITEMS]: -2,
    [ServerPacketId.GROUND_ITEMS_DELTA]: -2,

    [ServerPacketId.SKILLS_SNAPSHOT]: -1,
    [ServerPacketId.SKILLS_DELTA]: -1,

    [ServerPacketId.COMBAT_STATE]: -1,
    // percent(1) + running(1) + units(2) + weight kg(2 signed) + stamina ticks(2) + stamina active(2)
    [ServerPacketId.RUN_ENERGY]: 10,
    [ServerPacketId.HITSPLAT]: -1,
    [ServerPacketId.SPOT_ANIM]: -1,
    [ServerPacketId.PROJECTILES]: -2,
    [ServerPacketId.SPELL_RESULT]: -2,
    [ServerPacketId.DEBUG_PACKET]: -2,
    [ServerPacketId.PLAYER_OPTION]: -1,
    [ServerPacketId.DESTINATION]: 4, // worldX(2) + worldY(2)
    [ServerPacketId.HINT_ARROW]: 7, // type(1) + a(2) + b(2) + c(1) + d(1)
    [ServerPacketId.ATTACK_TIMER]: 1, // ticks(1)

    [ServerPacketId.WIDGET_OPEN]: 3, // groupId(2) + modal(1)
    [ServerPacketId.WIDGET_CLOSE]: 2, // groupId(2)
    [ServerPacketId.WIDGET_SET_ROOT]: 2, // groupId(2)
    // Custom open_sub payload can include initial varp/varbit/hidden UID state.
    [ServerPacketId.WIDGET_OPEN_SUB]: -2,
    [ServerPacketId.WIDGET_CLOSE_SUB]: 4, // targetUid(4)
    [ServerPacketId.WIDGET_SET_TEXT]: -2,
    [ServerPacketId.WIDGET_SET_ACTIONS]: -2,
    [ServerPacketId.WIDGET_SET_MODEL]: 8, // uid(4) + raw modelId(4)
    [ServerPacketId.WIDGET_SET_POSITION]: 8, // uid(4) + x(2) + y(2)
    [ServerPacketId.WIDGET_SET_ANGLE]: 10, // uid(4) + angleX(2) + angleY(2) + zoom(2)
    [ServerPacketId.WIDGET_SET_ROTATE_SPEED]: 8, // uid(4) + speedY(2, high) + speedX(2, low)
    [ServerPacketId.WIDGET_SET_COLOUR]: 6, // uid(4) + 15-bit rgb colour(2)
    [ServerPacketId.WIDGET_SET_HIDDEN]: 5, // uid(4) + hidden(1)
    [ServerPacketId.WIDGET_SET_ITEM]: 10, // uid(4) + itemId(2) + quantity(4)
    [ServerPacketId.WIDGET_SET_NPC_HEAD]: 6, // uid(4) + npcId(2)
    [ServerPacketId.WIDGET_SET_FLAGS_RANGE]: 12, // uid(4) + fromSlot(2) + toSlot(2) + flags(4)
    [ServerPacketId.WIDGET_SET_FLAGS_RANGE_V2]: 16, // uid(4) + fromSlot(2) + toSlot(2) + flags(4) + ops(4)
    [ServerPacketId.WIDGET_RUN_SCRIPT]: -2, // scriptId(4) + args (variable)
    [ServerPacketId.WIDGET_SET_FLAGS]: 8, // uid(4) + flags(4)
    [ServerPacketId.WIDGET_SET_ANIMATION]: 6, // uid(4) + animId(2)
    [ServerPacketId.WIDGET_SET_PLAYER_HEAD]: 4, // uid(4)

    [ServerPacketId.CHAT_MESSAGE]: -2, // var-short: tutorial/quest game messages exceed 255 bytes
    [ServerPacketId.FRIENDS_CHAT_UPDATE]: -2,
    [ServerPacketId.CHAT_FILTER_SETTINGS]: 3, // public(1) + private(1) + trade(1)
    [ServerPacketId.TRIGGER_ONDIALOGABORT]: 0,
    [ServerPacketId.CLAN_SETTINGS_FULL]: -2,
    [ServerPacketId.CLAN_CHANNEL_FULL]: -2,
    [ServerPacketId.CLAN_CHANNEL_DELTA]: -2,
    [ServerPacketId.CLAN_SETTINGS_DELTA]: -2,
    [ServerPacketId.CLAN_VAR]: 6,

    [ServerPacketId.LOC_CHANGE]: -1,
    [ServerPacketId.LOC_ADD_CHANGE]: -1,
    [ServerPacketId.LOC_DEL]: -1,
    [ServerPacketId.LOC_MERGE]: 18, // loc/tile/shape + player index + cycle interval + signed bounds
    [ServerPacketId.LOC_ANIM]: 10, // locId(2) + x(2) + y(2) + level(1) + shape/rot(1) + animId(2)
    [ServerPacketId.CAMERA_CONTROL]: -1,
    [ServerPacketId.SOUND]: -1,
    [ServerPacketId.PLAY_JINGLE]: 5, // jingleId(2) + delay(3, IME)
    // Music fade params: trackId, outDelay, outDur, inDelay, inDur
    [ServerPacketId.PLAY_SONG]: 10, // trackId(2) + outDelay(2) + outDur(2) + inDelay(2) + inDur(2)

    [ServerPacketId.REBUILD_REGION]: -2,
    [ServerPacketId.REBUILD_NORMAL]: -2,
    [ServerPacketId.REBUILD_WORLDENTITY]: -2,
    [ServerPacketId.WORLDENTITY_INFO]: -1, // count(1) + per-entity updates + new spawns
    [ServerPacketId.REGION_REPLACEMENT]: -2,
    [ServerPacketId.REGION_REPLACEMENT_COMPRESSED]: -2, // regionId(2) + flags(1) + lengths(8) + deflated data
    [ServerPacketId.SET_INTERACTION_MODE]: 4, // worldId(2) + tileMode(1) + entityMode(1)
    [ServerPacketId.RESET_INTERACTION_MODE]: 2, // worldId(2)
    [ServerPacketId.HIDE_NPC_OPS]: 1, // hidden(1)
    [ServerPacketId.HIDE_OBJ_OPS]: 1, // hidden(1)

    [ServerPacketId.SHOP_OPEN]: -2,
    [ServerPacketId.SHOP_SLOT]: -1,
    [ServerPacketId.SHOP_CLOSE]: 0,
    [ServerPacketId.SHOP_MODE]: -1,
    [ServerPacketId.TRADE_REQUEST]: -1,
    [ServerPacketId.TRADE_OPEN]: -2,
    [ServerPacketId.TRADE_UPDATE]: -2,
    [ServerPacketId.TRADE_CLOSE]: -1,

    [ServerPacketId.RUN_CLIENT_SCRIPT]: -2,

    [ServerPacketId.SMITHING_OPEN]: -2, // mode(1) + title(var) + options(var) + quantityMode(1) + customQuantity(4)
    [ServerPacketId.SMITHING_MODE]: 5, // quantityMode(1) + customQuantity(4)
    [ServerPacketId.SMITHING_CLOSE]: 0,

    [ServerPacketId.COLLECTION_LOG_SNAPSHOT]: -2, // count(2) + slots(var)

    [ServerPacketId.NOTIFICATION]: -1, // kind(1) + title(var) + message(var) + itemId(2) + quantity(4) + durationMs(2)

    [ServerPacketId.GAMEMODE_DATA]: -2,

    [ServerPacketId.SYSTEM_UPDATE]: 4, // remainingCentis(4, big-endian)
    [ServerPacketId.URL_OPEN]: -2, // url(string)
    [ServerPacketId.CLIENT_CONFIG_SYNC]: -2, // utf-8 JSON { entries }

    [ServerPacketId.DEBUG]: -2,
};
