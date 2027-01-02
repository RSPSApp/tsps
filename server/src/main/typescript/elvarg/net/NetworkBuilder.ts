import { createServer } from "http";
import { WebSocketServer } from "ws";
import { GameConstants } from "../game/GameConstants";
import { World } from "../game/World";
import { Server } from "../Server";
import { CrossFloor } from "../game/CrossFloor";
import { Music } from "../game/Music";
import { Player } from "../game/entity/impl/player/Player";
import type { NPC } from "../game/entity/impl/npc/NPC";
import { PlayerSave } from "../game/entity/impl/player/persistence/PlayerSave";
import { DisplayNames } from "../game/entity/impl/player/DisplayNames";
import { Appearance } from "../game/model/Appearance";
import { Flag } from "../game/model/Flag";
import { Location } from "../game/model/Location";
import { PlayerStatus } from "../game/model/PlayerStatus";
import { PlayerRights } from "../game/model/rights/PlayerRights";
import { isMembersWorld } from "../game/definition/WorldDefinition";
import { PluginManager } from "../plugins/PluginManager";
import { NetworkConstants } from "./NetworkConstants";
import { WIRE_PROTOCOL_VERSION } from "./protocol/WireProtocolVersion";
import { Misc } from "../util/Misc";
import { PlayerPunishment } from "../util/PlayerPunishment";
import { BinaryChannel, HeadlessBinaryChannel, MAX_GAME_MESSAGE_BYTES, WebSocketBinaryChannel } from "./BinaryChannel";
import { BrowserHostHttpBridge, BROWSER_HOST_BRIDGE_HTML } from "./BrowserHostHttpBridge";
import { BotPlayerSession } from "./BotPlayerSession";
import { PlayerSession } from "./PlayerSession";
import type { QueuedWorldClick } from "./PlayerSession";
import { CachePipeline } from "../game/cache/CachePipeline";
import { ContentApi } from "./http/ContentApi";
import { GatewayTarget } from "./http/GatewayTarget";
import { CacheDefinitions } from "../game/cache/CacheDefinitions";
import { SIDE_TAB_STONE_CHILDREN } from "./protocol/SideTabStones";
import {
  CREATION_MENU_GROUP_ID,
  CREATION_MENU_FIRST_ITEM_COMPONENT,
  CREATION_MENU_MAX_QUANTITY,
  CREATION_MENU_LAST_ITEM_ATTRIBUTE,
  creationMenuRemembersLastItem,
  type SubInterfaceMount,
} from "./packet/PacketSender";
import { Equipment } from "../game/model/container/impl/Equipment";
import { MapRegionReplacementManager } from "../game/collision/MapRegionReplacementManager";
import {
  decodeClientPackets,
  MAIN_INVENTORY_GROUP_ID,
  MAIN_INVENTORY_WIDGET_UID,
  MOBILE_CLIENT_ATTRIBUTE,
  NATIVE_CLIENT_ATTRIBUTE,
  HANDSHAKE_CAPABILITY_NATIVE_CLIENT,
  HANDSHAKE_CAPABILITY_SEARCH_HIDE_PARAM,
  SEARCH_HIDE_PARAM_ATTRIBUTE,
  XPDROPS_ENABLED_ATTRIBUTE,
  dataOrbsHidden,
  encodeDefaultAnimations,
  encodeGameframeBootstrap,
  encodeHandshake,
  encodeLoginResponse,
  encodePlaySong,
  encodeVarp,
  encodeWelcome,
  PlayerAppearance,
  SONG_NO_FADES,
  resolveGameframeRoot,
  encodePluginMessage,
  encodeTriggerOnDialogAbort,
  ChatType,
} from "./protocol/ClientProtocol";
import {
  WORLD_MAP_CLOSE_WIDGET_ID,
  WORLD_MAP_KEYBOARD_CLOSE_WIDGET_ID,
  isWorldMapOrbWidget,
} from "./protocol/WorldMapProtocol";
import { ObjectActionPacketListener } from "./packet/impl/ObjectActionPacketListener";
import { NPCOptionPacketListener } from "./packet/impl/NPCOptionPacketListener";
import { ChatPacketListener } from "./packet/impl/ChatPacketListener";
import { PlayerOptionPacketListener } from "./packet/impl/PlayerOptionPacketListener";
import { MagicOnPlayerPacketListener } from "./packet/impl/MagicOnPlayerPacketListener";
import { LunarSpells } from "../game/content/combat/magic/LunarSpells";
import { MagicOnItemPacketListener } from "./packet/impl/MagicOnItemPacketListener";
import { UseItemPacketListener } from "./packet/impl/UseItemPacketListener";
import { ItemActionPacketListener } from "./packet/impl/ItemActionPacketListener";
import { EquipPacketListener } from "./packet/impl/EquipPacketListener";
import { DropItemPacketListener } from "./packet/impl/DropItemPacketListener";
import { SwitchItemSlotPacketListener } from "./packet/impl/SwitchItemSlotPacketListener";
import { PickupItemPacketListener } from "./packet/impl/PickupItemPacketListener";
import { SecondGroundItemOptionPacketListener } from "./packet/impl/SecondGroundItemOptionPacketListener";
import { ItemDefinition } from "../game/definition/ItemDefinition";
import { examineItem } from "../game/content/ExaminePrice";
import { ItemOnGroundManager } from "../game/entity/impl/grounditem/ItemOnGroundManager";
import { shipExamineText } from "../game/content/sailing/ShipExamines";
import { BoatManager } from "../game/content/sailing/BoatManager";
import { Sailing } from "../game/content/sailing/Sailing";
import { Bank } from "../game/model/container/impl/Bank";
import { InterfaceActionClickOpcode } from "./packet/impl/InterfaceActionClickOpcode";
import { ChangeAppearancePacketListener } from "./packet/impl/ChangeAppearancePacketListener";
import { NpcDefinition } from "../game/definition/NpcDefinition";
import { ObjectDefinition } from "../game/definition/ObjectDefinition";
import { Emotes } from "../game/content/Emotes";
import { BonusManager } from "../game/model/equipment/BonusManager";
import { ShopManager } from "../game/model/container/shop/ShopManager";
import { CombatSpecial } from "../game/content/combat/CombatSpecial";
import { WeaponInterfaceManager } from "../game/content/combat/WeaponInterfaceManager";
import { PrayerHandler } from "../game/content/PrayerHandler";
import { QuickPrayers } from "../game/content/QuickPrayers";
import { Autocasting } from "../game/content/combat/magic/Autocasting";
import { EffectSpells } from "../game/content/combat/magic/EffectSpells";
import { CombatSpells } from "../game/content/combat/magic/CombatSpells";
import { TeleportHandler } from "../game/model/teleportation/TeleportHandler";
import { ArceuusSpells } from "../game/content/combat/magic/ArceuusSpells";
import { SpellTeleports } from "../game/content/combat/magic/SpellTeleports";
import { MAIN_PROFILE, otherProfiles, type PlayerProfile } from "../game/entity/impl/player/persistence/PlayerProfile";
import { Accounts } from "../game/entity/impl/player/Accounts";
import type { PluginLoginExtension, PluginLoginPending } from "../plugins/PluginTypes";
import {
  LOGIN_FLAG_CHARACTER_SELECT,
  LOGIN_FLAG_RECONNECT,
  LOGIN_FLAG_REMEMBER,
  LOGIN_FLAG_SESSION,
  LOGIN_FLAG_TOKEN,
  LOGIN_TOKENS_ATTRIBUTE,
  checkLoginToken,
  issueLoginToken,
  readLoginTokens,
  revokeLoginToken,
  type LoginTokenEntry,
} from "./login/LoginTokens";
import { SessionTokens, type SessionToken } from "./login/SessionTokens";
import { PasswordUtil } from "../util/PasswordUtil";
import { LoginLimiter, sharedAddressKey, TOO_MANY_ATTEMPTS, TOO_MANY_ATTEMPTS_MESSAGE } from "./login/LoginLimiter";

const OBJECT_ACTIONS = new ObjectActionPacketListener();
const NPC_ACTIONS = new NPCOptionPacketListener();
const MAGIC_ITEMS = new MagicOnItemPacketListener();
type ClientMessages = ReturnType<typeof decodeClientPackets>;
type InventoryTarget = Extract<ClientMessages[number], { type: "widget_target" }>;

function inventoryTargetContext(player: Player, packet: InventoryTarget) {
  return {
    teleportStarts: player.getTeleportStarts(),
    teleportSerial: player.getTeleportSerial(),
    location: player.getLocation().clone(),
    privateArea: player.getPrivateArea(),
    interfaceOpens: player.getInterfaceOpens(),
    interruptibleOpens: player.getPacketSender().getInterruptibleInterfaceOpens(),
    item: player.getInventory().getItems()[packet.targetSlot],
  };
}

function canTargetInventory(player: Player): boolean {
  return !player.isDyingReturn() && player.getHitpoints() > 0 && !player.isTeleportingReturn();
}
const CONNECTIONS = new WeakMap<Player, ClientConnection>();

/** Runs already-decoded messages through a logged-in player's own dispatch, as if their client sent them. */
export function dispatchClientMessages(player: Player, messages: ClientMessages): boolean {
  const connection = CONNECTIONS.get(player);
  if (!connection) return false;
  connection.inject(messages);
  return true;
}

/**
 * Gives a server bot (BotPlayerSession) the same input pipeline a client has, so the player SDK
 * can drive it with client messages: they queue, wait out animation stalls and run at the start
 * of its turn like a player's clicks. Nothing is sent back; the bot keeps its own session.
 */
export function attachBotInput(player: Player): boolean {
  if (CONNECTIONS.has(player)) return true;
  if (!player.isPlayerBot?.()) return false;
  new ClientConnection(new HeadlessBinaryChannel()).bindBotPlayer(player);
  return true;
}

/** Temporarily routes one client's input/output to an existing headless character. */
export function controlPlayer(owner: Player, target: Player, released: () => void, options: { readOnly?: boolean } = {}): boolean {
  return CONNECTIONS.get(owner)?.controlPlayer(target, released, options) ?? false;
}

/** Runs `send` for a client that is not the player's own; the frames it was sent. */
function captureFrames(player: Player, send: (frames: Buffer[]) => void): Buffer[] {
  const frames: Buffer[] = [];
  const capture = new PlayerSession({ readyState: 1, connected: true, send: () => {} } as any);
  capture.sendClientPacket = (frame: Buffer) => { frames.push(frame); return true; };
  player.sendTo(capture, () => send(frames));
  return frames;
}

/**
 * What every client is sent as it connects, whoever logs in: the greeting and the world's custom content. No login handler runs
 * for it: a plugin whose client content comes at login (custom items, models, definitions) answers "client:content" { player }.
 */
export function clientContent(player: Player): Buffer[] {
  return captureFrames(player, (frames) => {
    frames.push(
      encodePluginMessage("protocol:version", { version: WIRE_PROTOCOL_VERSION }),
      encodeWelcome(GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE, Date.now()),
    );
    PluginManager.emitCustomEvent("client:content", { player });
  });
}

/** What a client that starts watching `player` now is sent after that, before its first scene: the login's gameframe, stats, items, varps. */
export function clientSnapshot(player: Player): Buffer[] {
  const sent = [...player.getPacketSender().sentVarps()];
  return captureFrames(player, (frames) => {
    frames.push(encodeLoginResponse(true, -1, "", player.getDisplayName(), ""), ...loginFrames(player, false));
    player.getPacketSender()
      .sendInterfaceScript(828, [isMembersWorld() ? 1 : 0])
      .sendItemContainer(player.getInventory(), 3214)
      .sendItemContainer(player.getEquipment(), Equipment.INVENTORY_INTERFACE_ID)
      .sendSkillsSnapshot()
      .sendRunEnergy();
    const tile = player.getLocation();
    MapRegionReplacementManager.sendVisibleReplacementsToPlayer(player, tile.getX(), tile.getY());
    for (const [id, value] of sent) frames.push(encodeVarp(id, value));
  });
}

/** The volume varps: music, sound effects, area sounds and master. */
const VOLUME_VARPS = [168, 169, 872, 3796];

/** What a client that starts watching `player` needs to hear them: their volumes, and the song that already plays, from its start. */
export function soundSnapshot(player: Player): Buffer[] {
  const settings = player.getAudioSettings();
  const song = player.getSession().getSentSong();
  return [
    ...VOLUME_VARPS.map((varp) => encodeVarp(varp, settings[varp])),
    ...(song >= 0 && song !== Music.SILENCE_TRACK ? [encodePlaySong(song, SONG_NO_FADES)] : []),
  ];
}

function playerAppearance(player: Player): PlayerAppearance {
  const look = player.getAppearanceLook();
  const displayEquipment = player.getEquipment().getItems();
  return {
    gender: look[Appearance.GENDER] ?? 0,
    hidden: player.isAppearanceHidden(),
    pronouns: player.getAppearance().getPronouns(),
    colors: [
      look[Appearance.HAIR_COLOUR],
      look[Appearance.TORSO_COLOUR],
      look[Appearance.LEG_COLOUR],
      look[Appearance.FEET_COLOUR],
      look[Appearance.SKIN_COLOUR],
    ].map((value) => value ?? 0),
    kits: [
      look[Appearance.HEAD],
      look[Appearance.BEARD],
      look[Appearance.CHEST],
      look[Appearance.ARMS],
      look[Appearance.HANDS],
      look[Appearance.LEGS],
      look[Appearance.FEET],
    ].map((value) => value ?? -1),
    equip: player.getAppearanceEquipmentIds(),
    equipQty: displayEquipment.map((item) => item?.getAmount?.() ?? 0),
    headIcons: {
      skull: player.getHeadSkullIcon(),
      prayer: player.getAppearance().getHeadHint(),
    },
  };
}

/** The start of the world for a client with no interface at all, not even a gameframe: one that only looks at a place. */
export function sceneOnlySnapshot(player: Player): Buffer[] {
  return captureFrames(player, (frames) => {
    frames.push(encodeLoginResponse(true, -1, "", player.getDisplayName(), ""), ...handshakeFrames(player, false));
    const tile = player.getLocation();
    MapRegionReplacementManager.sendVisibleReplacementsToPlayer(player, tile.getX(), tile.getY());
  });
}

function handshakeFrames(player: Player, admin: boolean): Buffer[] {
  return [
    encodeHandshake(player.getIndex(), player.getUsername(), admin, playerAppearance(player), player.getChatIcons(), isMembersWorld()),
    encodeDefaultAnimations(),
  ];
}

/** The handshake and the gameframe: how every client's world starts. */
function loginFrames(player: Player, admin = PlayerRights.hasAdminRights(player)): Buffer[] {
  return [
    ...handshakeFrames(player, admin),
    // 548/164/161 - what the "Game client layout" dropdown (Settings.plugin.js)
    // stores; the client maps the standard mounts onto the chosen layout.
    // Mobile clients resolve to the stock mobile toplevel (601) instead.
    ...encodeGameframeBootstrap(player.getUsername(), resolveGameframeRoot(player), player.getAttribute(XPDROPS_ENABLED_ATTRIBUTE) === true,
      GameConstants.WORLD_TYPE.label, !dataOrbsHidden(player), World.getProcessCycle()),
  ];
}

export function releasePlayerControl(player: Player): boolean {
  return CONNECTIONS.get(player)?.releasePlayerControl() ?? false;
}

/** The parked owner of a controlled player left the world: the controlled player is released, the connection closed. */
export function endPlayerControl(player: Player): boolean {
  return CONNECTIONS.get(player)?.endPlayerControl() ?? false;
}

/** Logs a player in through the normal login path with no client attached. Closing their session logs them out. */
export async function connectHeadlessClient(username: string, password: string): Promise<{ player?: Player; error?: string }> {
  const connection = new ClientConnection(new HeadlessBinaryChannel());
  connection.inject([
    { type: "login", username, password, revision: CachePipeline.getActive().revision, flags: 0 },
    { type: "handshake", name: username, clientType: 0, capabilities: 0 },
  ]);
  await connection.idle();
  const player = connection.getPlayer();
  return player ? { player } : { error: connection.getLoginFailure() ?? "Login did not complete." };
}

/** The name a player typed to log in, as shown in game. Underscores alone have always led to the save "player" (PlayerPersistence's normalizeUsername). */
function typedLoginName(rawUsername: string): string {
  return Misc.formatDisplayName(rawUsername) || (rawUsername.trim() ? "player" : "");
}

/** "Log out" on the remembered-account screen: the server drops that browser's token from this world's character's save. */
async function forgetLoginToken(rawUsername: string, token: string): Promise<void> {
  const username = typedLoginName(rawUsername);
  const protocolName = Misc.formatNameForProtocol(username);
  if (protocolName.length < 1 || protocolName.length > 12 || !Misc.isValidName(protocolName)) return;
  const profile = GameConstants.WORLD_PROFILE;
  // Remembered logins live on the account's primary, whichever character name was typed.
  let owner = username;
  try {
    const account = Accounts.accountOf(username);
    owner = (account && Accounts.primaryOf(account)) || username;
  } catch (error) {
    console.warn(`[login] could not read the account of ${username}`, error);
  }
  const online = World.getPlayerByName(owner);
  if (online) {
    const entries = readLoginTokens(online.getAttribute(LOGIN_TOKENS_ATTRIBUTE), Date.now());
    const check = checkLoginToken(entries, token);
    if (check.kind === "valid") online.setAttribute(LOGIN_TOKENS_ATTRIBUTE, revokeLoginToken(entries, check.index));
    return;
  }
  try {
    // Only a token the account holds causes a write, so made-up requests cost nothing.
    const save = GameConstants.PLAYER_PERSISTENCE.load(owner, profile);
    if (!save || checkLoginToken(readLoginTokens(save.attributes?.[LOGIN_TOKENS_ATTRIBUTE], Date.now()), token).kind !== "valid") return;
    await GameConstants.PLAYER_PERSISTENCE.updateOffline(owner, (stored) => {
      const entries = readLoginTokens(stored.attributes?.[LOGIN_TOKENS_ATTRIBUTE], Date.now());
      const check = checkLoginToken(entries, token);
      if (check.kind !== "valid") return;
      stored.attributes = { ...(stored.attributes ?? {}), [LOGIN_TOKENS_ATTRIBUTE]: revokeLoginToken(entries, check.index) };
    }, "login-token", profile);
  } catch (error) {
    console.warn(`[login] could not forget a login token for ${username}`, error);
  }
}

const CLOSE_ON_INTERFACE_CLOSE_ATTRIBUTE = "interface:close-on-interface-close";
/** The combat tab (combat_interface) and its auto-retaliate and special attack buttons. */
const COMBAT_INTERFACE = 593;
// Groups whose clicks are player actions that close an open chat (closesChatBeforeAction).
const WORN_ITEMS_GROUP_ID = 387;
const EQUIPMENT_STATS_GROUP_ID = 84;
const PRAYER_BOOK_GROUP_ID = 541;
const EMOTES_GROUP_ID = 216;
const EMOTE_CONTENTS_CHILD = 2;
/** A play on the emote tab, for the "emote" message, which carries only the emote's slot. */
const emoteTabClick = (slot: number) => ({
  type: "widget_action" as const, widgetId: (EMOTES_GROUP_ID << 16) | EMOTE_CONTENTS_CHILD,
  groupId: EMOTES_GROUP_ID, childId: EMOTE_CONTENTS_CHILD, buttonNum: 1, slot,
});
const COMBAT_AUTO_RETALIATE_CHILD = 32;
/**
 * The combat tab's special attack bar. Rev 241 moved the visible bar to 57 (under 39); 41 is
 * the older bar, now under a container the cache keeps hidden. 67 is the offhand bar.
 */
const COMBAT_SPECIAL_ATTACK_CHILDREN = new Set([41, 57]);
const COMBAT_OFFHAND_SPECIAL_ATTACK_CHILD = 67;
/**
 * The special-attack orb on the desktop and mobile HUDs: op1 uses the weapon, op2 the offhand.
 * Rev 241's CS2 predicts %sa_attack (varp 301) locally, so the button is what makes the server
 * decide, as live does.
 */
const SPECIAL_ATTACK_ORB_COMPONENTS = [
  "orbs:specbutton",
  "orbs_nomap:specbutton",
  "orbs_osm:specbutton",
  "orbs_osm_nomap:specbutton",
];
let specialAttackOrbIds: Set<number> | undefined;

function isSpecialAttackOrb(widgetId: number): boolean {
  if (!CachePipeline.isInitialized()) return false;
  specialAttackOrbIds ??= new Set(
    SPECIAL_ATTACK_ORB_COMPONENTS
      .map((name) => CacheDefinitions.getComponentId(name))
      .filter((id): id is number => id !== null),
  );
  return specialAttackOrbIds.has(widgetId);
}

/**
 * All Settings "Ctrl+click to invert run mode" (row 207), varbit 13132 `runinvert_mode` (enum
 * 4074): 0 Never, 1 Walk -> Run Only, 2 Run -> Walk Only, 3 Always. Live starts it at Always.
 */
const RUN_INVERT_MODE_VARBIT = 13132;
const RUN_INVERT_WALK_TO_RUN = 1;
const RUN_INVERT_RUN_TO_WALK = 2;

/** Whether a Ctrl-click may invert the player's run mode, walking or running as they are. */
export function runInvertAllowed(player: Player, running: boolean): boolean {
  if (!CachePipeline.isInitialized()) return true;
  const mode = player.getPacketSender().getVarbit(RUN_INVERT_MODE_VARBIT);
  return (mode & (running ? RUN_INVERT_RUN_TO_WALK : RUN_INVERT_WALK_TO_RUN)) !== 0;
}

/**
 * The run choice a click's key byte asks for: whether to run, or null to follow the run setting.
 * Ctrl (1) inverts the run mode as row 207 allows; Ctrl+Shift (2) is a staff teleport that
 * plugins take over, and walks like a Ctrl-click for everyone else. The inversion holds for
 * this click's walk only; the run setting and orb stay as they are.
 */
export function clickRunOverride(player: Player, modifierFlags: number): boolean | null {
  if (modifierFlags !== 2 && (modifierFlags & 1) === 0) return null;
  const running = player.isRunningReturn();
  if (!runInvertAllowed(player, running)) return null;
  return !running && player.getRunEnergy() > 0;
}

/** Clicks that walk the player to what they target; a walk click ("move") sets its own run choice. */
const INTERACTION_CLICKS = new Set<string>([
  "npc_option",
  "object_option",
  "player_option",
  "ground_item_action",
  "world_entity_option",
  "item_on_player",
  "item_on_npc",
  "item_on_object",
  "item_on_ground",
  "spell_on_player",
  "spell_on_npc",
  "spell_on_object",
  "spell_on_ground",
  "inventory_use_on",
]);

/** A click with a red X: an interaction click, not an Examine or an item used on another in the inventory. */
function isRedXClick(packet: ClientMessages[number]): boolean {
  if (!INTERACTION_CLICKS.has(packet.type)) return false;
  if (packet.type === "inventory_use_on") return packet.target.kind !== "inventory";
  if (packet.type === "ground_item_action") return packet.option?.toLowerCase() !== "examine";
  return true;
}

/** The client puts its destination on the tile clicked. */
function marksDestination(packet: ClientMessages[number]): boolean {
  return packet.type === "move" || isRedXClick(packet);
}

/** The NPC a red-X click is on, by its world index; undefined for any other click. */
function clickedNpcIndex(packet: ClientMessages[number]): number | undefined {
  switch (packet.type) {
    case "npc_option": return packet.index;
    case "item_on_npc":
    case "spell_on_npc": return packet.targetIndex;
    case "inventory_use_on": return packet.target.kind === "npc" ? packet.target.id : undefined;
    default: return undefined;
  }
}

/**
 * The NPC a red-X click is on, if the click gets to it (NPCOptionPacketListener.clickDropReason):
 * a click dropped before it is handled (an NPC that isn't there, another player's, out of sight)
 * leaves the NPC the player last interacted with as it was.
 */
function clickedNpc(player: Player, packet: ClientMessages[number]): NPC | undefined {
  const index = clickedNpcIndex(packet);
  const npc = index === undefined ? undefined : World.getNpcs().get(index);
  const option = packet.type === "npc_option" ? packet.clickType : undefined;
  return npc && NPCOptionPacketListener.clickDropReason(player, npc, option) === null ? npc : undefined;
}

/** Clicks that walk the player somewhere, replacing their interaction. */
const WALK_CLICKS = new Set<string>(["move", "world_map_click", "pathfind", "teleport"]);

/**
 * Clicks on the world, which leave a scene's held chat box open. Recorded for objects and NPCs; Ours: spells, players and
 * ground items follow them.
 */
const SCENE_HELD_CLICKS = new Set<string>([
  "object_option", "npc_option", "player_option", "ground_item_action", "item_on_object", "item_on_npc", "item_on_player",
  "item_on_ground", "spell_on_object", "spell_on_npc", "spell_on_player", "spell_on_ground",
]);
const isSceneHeldClick = (packet: ReturnType<typeof decodeClientPackets>[number]): boolean =>
  SCENE_HELD_CLICKS.has(packet.type) || (packet.type === "inventory_use_on" && packet.target.kind !== "inventory");

const WORLD_INTERACTIONS = new Set([
  "move",
  "pathfind",
  "teleport",
  "world_map_click",
  "npc_option",
  "object_option",
  "world_entity_option",
  "player_option",
  "ground_item_action",
  "inventory_action",
  "inventory_use_on",
  "item_on_player",
  "item_on_npc",
  "item_on_object",
  "spell_on_npc",
  "spell_on_player",
  "spell_on_object",
  "item_on_ground",
  "spell_on_ground",
]);

/**
 * Packets acted on as they arrive: connection upkeep, logging in, client-plugin traffic (voice
 * signalling), free movement's real-time input (its client runs at most a tick ahead of the
 * server's answer) and logout, which World answers on the tick itself. A logged-in player's other
 * packets wait for the start of their next turn, as live OSRS acts on input on the next tick.
 */
const IMMEDIATE_PACKETS = new Set([
  "hello",
  "ping",
  "raw",
  "login",
  "login_forget",
  "character_select",
  "character_create",
  "character_delete",
  "handshake",
  "plugin_message",
  "movement_input",
  "logout",
]);

/** Immediate packets still taken during a shutdown: they change nothing, or (login, handshake) are answered with a refusal. */
const SHUTDOWN_PACKETS = new Set(["hello", "ping", "login", "handshake", "logout"]);

/** OSRS login response 14, "The server is being updated.": the browser and the gateway both show it. */
const SERVER_UPDATING = 14;
const SERVER_UPDATING_MESSAGE = "The server is being updated. Please wait 1 minute and try again.";
/** The response for an error loading the profile: a character with an unused recovery file (docs/player-saves.md). */
const BEING_RESTORED = 24;
const BEING_RESTORED_MESSAGE = "Your character is being restored. Please contact staff.";

/**
 * What a dying player's client is still answered on (`Player.isInputHeldByDeath`): connection upkeep, leaving, chat,
 * examining and closing a window. Free movement answers its own input for a player with no hitpoints left.
 */
const DYING_PACKETS = new Set([
  "hello", "ping", "raw", "login", "login_forget", "character_select", "character_create", "character_delete", "handshake",
  "logout", "plugin_message", "movement_input", "chat", "clan_chat", "clan_channel_action", "friends_chat_action",
  "private_message", "chat_filter", "report_abuse", "examine_npc", "examine_object", "examine_world_entity", "interface_close", "widget",
]);

/**
 * Ours, they work while dying as always: the side tabs, the music tab, and the settings tab's own choices, which touch
 * nothing but the player's preferences. The settings tab's buttons that open a window (All Settings, House Options, the
 * bond pouch) are not among them.
 */
const DYING_SETTINGS = [
  "skull_prevention", "acceptaid", "attack_priority_player_buttons", "attack_priority_npc_buttons", "display_dynamic_setting_1_buttons",
  ...["master", "music", "sound", "areasounds"].map((volume) => `${volume}_slider_bobble`),
  "master_icon", "music_icon", "sound_icon", "areasound_icon",
];
let dyingButtons: Set<number> | undefined;

/** The run toggle, the attack style and auto retaliate: varps a click changes in the client before the server hears of it. */
const VARP_RUN = 173, VARP_ATTACK_STYLE = 43, VARP_AUTO_RETALIATE = 172, VARP_SPECIAL_ATTACK = 301;

/** Packets the client sends on its own, which don't count as the player's input. */
const NON_INPUT_PACKETS = new Set([
  "hello",
  "ping",
  "login",
  "handshake",
  "logout",
  "raw",
  "varp_transmit",
  "plugin_message",
  "local_trigger",
]);

type PendingLogin = PluginLoginPending;

class LoginRejection extends Error {
  constructor(public readonly code: number, message: string) { super(message); }
}

/** The pendingNames key for a name: the protocol form of its login key. */
function pendingKey(name: string): string {
  return Misc.formatNameForProtocol(DisplayNames.key(name));
}

/** Whether this character name is on the ban list (it can't enter the world). */
function isBanned(name: string): boolean {
  return PlayerPunishment.banned(name);
}

/** Whether `username` is one of `DEV_USERNAME`'s accounts (comma-separated). */
export function isConfiguredDeveloperUsername(username: string): boolean {
  const name = username.toLowerCase();
  return (process.env.DEV_USERNAME ?? "")
    .split(",")
    .some((developer) => developer.trim() !== "" && developer.trim().toLowerCase() === name);
}

export class NetworkBuilder {
  public initialize(port: number): WebSocketServer | undefined {
    const browserHost = process.env.BROWSER_HOST === "1";
    const browserHostBridge = browserHost
      ? new BrowserHostHttpBridge((channel) => new ClientConnection(channel))
      : undefined;
    const http = createServer((request, response) => {
      response.setHeader("Access-Control-Allow-Origin", "*");
      if (browserHostBridge) {
        if (request.method === "GET" && request.url === "/") {
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.end(BROWSER_HOST_BRIDGE_HTML);
          return;
        }
        if (browserHostBridge.handle(request, response)) return;
      }
      if (request.url?.startsWith("/services/")) {
        const event = { request, response, handled: false };
        if (!browserHost) PluginManager.emitCustomEvent("http:request", event);
        if (!event.handled) response.writeHead(404).end();
        return;
      }
      const content = ContentApi.resolve(
        request.method ?? "GET",
        request.url ?? "",
        request.headers["if-none-match"]
      );
      if (content) {
        response.statusCode = content.status;
        for (const [header, value] of Object.entries(content.headers)) {
          response.setHeader(header, value);
        }
        response.end(content.body);
        return;
      }
      const gatewayTarget = GatewayTarget.resolve(request.url ?? "", port);
      if (gatewayTarget) {
        response.setHeader("Content-Type", gatewayTarget.contentType);
        response.end(gatewayTarget.body);
        return;
      }
      if (request.url === "/regions") {
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify({ regions: MapRegionReplacementManager.getRegionIds() }));
        return;
      }
      // Terrain-only replacements have no pack (the .pack format needs object
      // data too); the map editor fetches their raw terrain bytes here instead.
      const terrainMatch = /^\/regions\/(\d+)\.terrain$/.exec(request.url ?? "");
      if (terrainMatch) {
        const terrain = MapRegionReplacementManager.getReplacementMapData(
          Number(terrainMatch[1]))?.terrainData;
        if (!terrain) {
          response.statusCode = 404;
          response.end();
          return;
        }
        response.setHeader("Content-Type", "application/octet-stream");
        response.setHeader("Content-Length", terrain.length);
        response.end(Buffer.from(terrain));
        return;
      }
      const match = /^\/regions\/(\d+)\.pack$/.exec(request.url ?? "");
      const pack = match ? MapRegionReplacementManager.getRegionPack(Number(match[1])) : null;
      if (!pack) {
        response.statusCode = 404;
        response.end();
        return;
      }
      response.setHeader("Content-Type", "application/octet-stream");
      response.setHeader("Content-Length", pack.length);
      response.end(pack);
    });
    const server = new WebSocketServer({
      server: http,
      perMessageDeflate: false,
      maxPayload: MAX_GAME_MESSAGE_BYTES + (browserHost ? 8 : 0),
    });
    server.on("connection", (socket, request) => {
      if (browserHostBridge) browserHostBridge.attachStream(socket, request);
      else new ClientConnection(new WebSocketBinaryChannel(socket, request));
    });
    server?.on("listening", () => console.info(`[network] client websocket listening on ${port}`));
    server?.on("error", (error) => console.error("[network] websocket error", error));
    http.listen(port, process.env.WEBSOCKET_BIND_HOST || undefined);
    if (!browserHost) {
      // node-datachannel is a native addon; only require it outside the
      // WebContainer sandbox, which cannot load native modules.
      const { WebRtcGameConnector } = require("./webrtc/WebRtcGameConnector") as typeof import("./webrtc/WebRtcGameConnector");
      WebRtcGameConnector.startFromEnv(
        (channel) => new ClientConnection(channel),
        World.getNetworkPlayerCount
      );
    }
    return server;
  }
}

export class ClientConnection {
  private static readonly pendingNames = new Set<string>();

  /** Whether a login with this name is between its checks and entering the world. */
  public static isLoginPending(name: string): boolean {
    return ClientConnection.pendingNames.has(pendingKey(name));
  }
  /**
   * A logged-in connection that sends nothing for this long is dead: the client pings every 5 s
   * while the server talks. A phone that sleeps or changes network never closes its socket (a
   * tunnel keeps the server's end open too), and its player stayed in the world, so logging back
   * in failed with "already logged in".
   */
  private static readonly IDLE_TIMEOUT_MS = 30_000;
  private static readonly IDLE_CHECK_MS = 5_000;
  private lastFrameAt = Date.now();
  /** Set by the first ping: a client from before the keepalive is never timed out. */
  private sendsKeepalive = false;
  private idleCheck?: ReturnType<typeof setInterval>;
  /**
   * A login that never reaches the handshake (a player left on the character picker) holds its
   * account and character names; the connection is closed after this long so they are released.
   */
  public static readonly PENDING_LOGIN_TIMEOUT_MS = 5 * 60_000;
  private pendingLoginTimeout?: ReturnType<typeof setTimeout>;
  private pending?: PendingLogin;
  /** PlayerPersistence.offlineWriteMark() as the login began reading saves. */
  private offlineWriteMark = 0;
  private loginExtension?: PluginLoginExtension;
  /** The pendingNames keys this connection holds: its account and the character it will enter. */
  private reservedNames: string[] = [];
  private player?: Player;
  private control?: { owner: Player; target: Player; targetSession: PlayerSession; targetConnection?: ClientConnection; released: () => void; readOnly: boolean };

  public controlPlayer(target: Player, released: () => void, options: { readOnly?: boolean } = {}): boolean {
    const owner = this.player;
    if (this.closed || this.control || !owner || owner === target || !owner.isRegistered() || !target.isRegistered() ||
        !(target.getSession() instanceof BotPlayerSession || target.getSession().getChannel() instanceof HeadlessBinaryChannel) ||
        World.getRemovePlayerQueue().includes(target) || World.getRemovePlayerQueue().includes(owner) ||
        owner.busy() || target.busy()) return false;
    // A watched bot goes on playing: its clicks keep their own connection (inject), made now if it had none.
    if (options.readOnly) attachBotInput(target);
    this.control = { owner, target, targetSession: target.getSession(), targetConnection: CONNECTIONS.get(target), released, readOnly: options.readOnly === true };
    if (this.control.readOnly) {
      this.turnPackets = [];
      this.stalledInput = null;
    }
    owner.getTrading().closeTrade();
    owner.getSession().flushPackets();
    owner.getMovementQueue().reset();
    owner.setFollowing(null);
    owner.setSession(new PlayerSession({ readyState: 3 }));
    CONNECTIONS.delete(owner);
    try {
      this.bindControlledPlayer(target);
    } catch (error) {
      this.releasePlayerControl();
      throw error;
    }
    return true;
  }

  public releasePlayerControl(): boolean {
    const control = this.control;
    if (!control) return false;
    this.control = undefined;
    control.target.getSession().flushPackets();
    control.target.setSession(control.targetSession);
    if (control.targetConnection) CONNECTIONS.set(control.target, control.targetConnection);
    else CONNECTIONS.delete(control.target);
    try {
      this.bindControlledPlayer(control.owner);
    } finally {
      control.released();
    }
    return true;
  }

  /**
   * The parked owner was removed (kicked, banned, its own logout): the controlled player gets its own session back and
   * this connection, the owner's, closes. It isn't re-attached to the removed owner, whose later close would queue and
   * save it again, possibly over a fresh login of the same account, and which a ban would leave open.
   */
  public endPlayerControl(): boolean {
    const control = this.control;
    if (!control) return false;
    this.control = undefined;
    try {
      control.target.getSession().flushPackets();
      control.target.setSession(control.targetSession);
      if (control.targetConnection) CONNECTIONS.set(control.target, control.targetConnection);
      else CONNECTIONS.delete(control.target);
    } finally {
      control.released();
    }
    this.player = undefined;
    this.cleanup("control-owner-removed");
    this.channel.close(1000, "logged out");
    return true;
  }

  /** Input only: the bot's own session stays, and runs this connection's turn queue. */
  /** Bound to a server bot (bindBotPlayer): its input is the player SDK's clicks, not a socket. */
  private botInput = false;

  public bindBotPlayer(player: Player): void {
    this.player = player;
    this.botInput = true;
    player.getSession().setTurnPacketProcessor(
      () => this.processTurnPackets(), () => this.hasTurnInput(), () => this.lastQueuedWorldClick(), () => this.holdsWorldClick(),
    );
    CONNECTIONS.set(player, this);
  }

  private bindControlledPlayer(player: Player): void {
    this.turnPackets = [];
    this.clicksForRespawn = [];
    this.stalledInput = null;
    this.player = player;
    const session = new PlayerSession(this.channel);
    session.setPlayer(player);
    const watched = this.control?.readOnly ? this.control.targetConnection : undefined;
    session.setTurnPacketProcessor(
      () => { this.processTurnPackets(); watched?.processTurnPackets(); },
      () => this.hasTurnInput() || watched?.hasTurnInput() === true,
      // A watcher's own clicks are dropped: the watched player's are the ones that run.
      () => (watched ?? this).lastQueuedWorldClick(),
      () => (watched ?? this).holdsWorldClick(),
    );
    player.setSession(session);
    CONNECTIONS.set(player, this);
    player.setNeedsPlacement(true);
    World.refreshActiveRegions();
    this.sendPlayerBootstrap();
    player.getPacketSender().replayVarps();
  }

  private pluginMessageWindow = 0;
  private pluginMessageCount = 0;
  private warnedUnresolvedInventoryAction = false;
  private closed = false;
  private loginFailure?: string;
  /** The reconnect token this connection was given or resumed with. */
  private session?: { account: string; entry: SessionToken };
  private input = Promise.resolve();
  private queuedInputFrames = 0;
  /** Packets received since this player's last turn (see IMMEDIATE_PACKETS). */
  private turnPackets: ClientMessages = [];
  private readonly queuedQuestions = new WeakMap<ClientMessages[number], { serial: number; plainItem: boolean }>();
  private readonly queuedAmounts = new WeakMap<ClientMessages[number], ReturnType<Player["getEnteredAmountAction"]>>();
  /** The mount a queued interface click was made on: by its turn, the same group can be open anew. */
  private readonly queuedMounts = new WeakMap<ClientMessages[number], SubInterfaceMount | null>();
  /**
   * A click held while an attack animation stalls the player (Wiki: Animation stall). Only one
   * is kept: the last click made during the lock is the one that runs, on the tick it releases.
   */
  private stalledInput: ClientMessages[number] | null = null;
  private readonly receivedDuringStall = new WeakMap<ClientMessages[number], "interaction" | "other">();
  private readonly heldInventoryTargets = new WeakMap<InventoryTarget, ReturnType<typeof inventoryTargetContext>>();

  private rememberHeldInventoryTarget(player: Player, packet: InventoryTarget): void {
    if (!this.heldInventoryTargets.has(packet)) {
      this.heldInventoryTargets.set(packet, inventoryTargetContext(player, packet));
    }
  }

  private heldInventoryTargetIsCurrent(player: Player, packet: InventoryTarget): boolean {
    const held = this.heldInventoryTargets.get(packet);
    if (!held) return true;
    const now = inventoryTargetContext(player, packet);
    return held.teleportStarts === now.teleportStarts && held.teleportSerial === now.teleportSerial &&
      held.location.equals(now.location) && held.privateArea === now.privateArea &&
      held.interfaceOpens === now.interfaceOpens && held.interruptibleOpens === now.interruptibleOpens &&
      held.item === now.item && now.item?.getId() === packet.targetItemId && now.item.getAmount() > 0;
  }

  constructor(private readonly channel: BinaryChannel) {
    channel.onData((frame) => {
      if (this.closed) return;
      this.lastFrameAt = Date.now();
      if (frame.length > MAX_GAME_MESSAGE_BYTES || this.queuedInputFrames >= NetworkConstants.PACKET_QUEUE_LIMIT) {
        console.warn("[network] client input limit exceeded", { bytes: frame.length, queued: this.queuedInputFrames });
        this.cleanup("input_limit");
        channel.close(1008, "input limit");
        return;
      }
      this.queuedInputFrames++;
      this.input = this.input.then(() => this.handle(frame)).catch((error) => {
        console.warn("[network] client packet rejected", error);
      }).finally(() => {
        this.queuedInputFrames--;
      });
    });
    channel.onError((error) => {
      console.warn(`[network] ${channel.kind} client error`, error.message);
      this.cleanup("socket_error");
    });
    channel.onClose(() => this.cleanup("socket_close"));
    // Existing clients ignore unknown plugin channels. Keep the fixed welcome unchanged,
    // and announce before extensions or welcome can release the client's queued credentials.
    this.send(encodePluginMessage("protocol:version", { version: WIRE_PROTOCOL_VERSION }));
    try {
      this.loginExtension = PluginManager.createLoginExtension({
        send: (packet) => this.send(packet),
        pending: () => this.pending,
        isActive: (pending) => this.pending === pending && !this.player && !this.closed,
        reserveName: (name) => this.reservePendingName(pendingKey(name)),
        releaseName: (name) => {
          const key = pendingKey(name);
          if (this.reservedNames.includes(key)) {
            this.reservedNames = this.reservedNames.filter((reserved) => reserved !== key);
            ClientConnection.pendingNames.delete(key);
          }
        },
        isNameBusy: (name) => {
          const key = pendingKey(name);
          return !!World.getPlayerByName(name)
            || World.getAddPlayerQueue().some((player) => Misc.formatNameForProtocol(player.getUsername()) === key)
            || (ClientConnection.pendingNames.has(key) && !this.reservedNames.includes(key));
        },
        reject: (code, message) => { throw new LoginRejection(code, message); },
      });
    } catch (error) {
      console.error("[login] extension setup failed", error);
      this.cleanup("login_extension_error");
      channel.close(1011, "Login extension failed");
      return;
    }
    this.send(encodeWelcome(GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE, Date.now()));
  }

  private async handle(frame: Buffer): Promise<void> {
    if (this.closed) return;
    let packets;
    try {
      packets = decodeClientPackets(frame);
    } catch (error) {
      console.warn("[network] rejected malformed client packet", (error as Error).message);
      this.cleanup("malformed_packet");
      this.channel.close(1002, "malformed packet");
      return;
    }
    await this.dispatch(packets);
  }

  public inject(messages: ClientMessages): void {
    // Watching is read-only for the viewer alone: what the watched player's own script clicks goes by its own connection.
    if (this.control?.readOnly && this.control.targetConnection) return this.control.targetConnection.inject(messages);
    // A server bot's clicks have no network to decode in order: they reach its turn queue now, as a client's packets that arrived
    // before the tick do, so a click its brain makes is acted on at its turn in the same tick (the brain runs before the turns).
    if (this.botInput) {
      this.dispatch(messages).catch((error) => console.warn("[network] injected client packet rejected", error));
      return;
    }
    this.input = this.input.then(() => this.dispatch(messages)).catch((error) => {
      console.warn("[network] injected client packet rejected", error);
    });
  }

  /**
   * A bot answers a prompt without a screen of its own; whoever watches it (the panel's Watch) drew the box, and a client
   * closes its box only when its own player presses Enter. So once the answer is acted on, the box is closed there without
   * answering (trigger_ondialogabort runs meslayer_ondialogabort), unless the answer opened another prompt (a PIN keypad).
   * Sent after the answer, not when it arrives: the click that opens a prompt (Withdraw-X) comes in the same tick, before it.
   */
  private closeAnsweredPrompt(): void {
    if (this.botInput && this.player && !this.player.getPacketSender().hasInputPrompt()) {
      this.player.getSession().sendClientPacket(encodeTriggerOnDialogAbort());
    }
  }

  public idle(): Promise<void> {
    return this.input;
  }

  public getPlayer(): Player | undefined {
    return this.player;
  }

  public getLoginFailure(): string | undefined {
    return this.loginFailure;
  }

  /**
   * Acts on the packets received since this player's last turn, at the start of their turn.
   * They run even after a disconnect: input that arrived still counts while the player is held
   * in the world.
   */
  /** Clicks are waiting for this player's next turn. */
  public hasTurnInput(): boolean {
    return this.turnPackets.length > 0 || this.stalledInput != null || this.clicksForRespawn.length > 0;
  }

  /** A click on the world waits for an animation to end. */
  public holdsWorldClick(): boolean {
    return this.stalledInput != null && marksDestination(this.stalledInput);
  }

  /**
   * The walk and red-X clicks waiting for this player's turn: the last one's kind, and the NPC the
   * last NPC click that gets to its NPC is on; null when there are none, or when an animation stall
   * holds them past it. The last click wins, as in the dispatch: a walk click after a Take replaces
   * it, a Take after a walk click replaces the walk; an NPC click tags its NPC whatever comes after it.
   */
  public lastQueuedWorldClick(): QueuedWorldClick | null {
    const player = this.player;
    if (!player || player.getCombat().isAnimationStalled()) return null;
    let kind: QueuedWorldClick["kind"] | undefined;
    let npc: NPC | undefined;
    for (const packet of this.turnPackets) {
      if (WALK_CLICKS.has(packet.type)) kind = "walk";
      else if (isRedXClick(packet)) {
        kind = "interaction";
        npc = clickedNpc(player, packet) ?? npc;
      }
    }
    return kind ? { kind, npc } : null;
  }

  /**
   * Prayer clicks made while dying, which act on the tick after the respawn, in the order they were made (rsprox
   * 227/00086 ticks 26128-26135).
   */
  private clicksForRespawn: ClientMessages = [];
  /** The first turn after the death that `clicksForRespawn` waited for. */
  private respawnCycle = -1;

  private worksWhileDying(packet: ClientMessages[number]): boolean {
    if (DYING_PACKETS.has(packet.type)) return true;
    if (packet.type === "varp_transmit") {
      return packet.varpId !== VARP_RUN && packet.varpId !== VARP_ATTACK_STYLE && packet.varpId !== VARP_AUTO_RETALIATE;
    }
    if (packet.type !== "widget_action" && packet.type !== "widget_drag" && packet.type !== "local_trigger") return false;
    dyingButtons ??= new Set([
      ...DYING_SETTINGS.map((name) => CacheDefinitions.getComponentId(`settings_side:${name}`)).filter((id): id is number => id !== null),
      ...Object.entries(SIDE_TAB_STONE_CHILDREN).flatMap(([root, stones]) => stones.map((stone) => (Number(root) << 16) | stone)),
    ]);
    const widgetId = packet.type === "widget_drag" ? packet.sourceWidgetId : packet.widgetId;
    return dyingButtons.has(widgetId) || widgetId >>> 16 === CacheDefinitions.getInterfaceId("music");
  }

  /** A click made while dying: kept for the respawn, or dropped with what the client changed by itself sent back. */
  private holdForRespawn(player: Player, packet: ClientMessages[number]): void {
    const prayer = packet.type === "widget_action" && (QuickPrayers.isToggleClick(packet.groupId, packet.childId, packet.buttonNum ?? 0) ||
      (packet.groupId === PRAYER_BOOK_GROUP_ID && PrayerHandler.prayerIdForChild(packet.childId, player) !== null));
    if (prayer) {
      if (this.clicksForRespawn.length < NetworkConstants.PACKET_QUEUE_LIMIT) this.clicksForRespawn.push(packet);
      return;
    }
    const sender = player.getPacketSender();
    if (packet.type === "inventory_move" || packet.type === "widget_drag") {
      player.getInventory().refreshItems();
    } else if (packet.type === "varp_transmit" && packet.varpId === VARP_RUN) {
      sender.sendRunStatus();
    } else if (packet.type === "varp_transmit") {
      sender.sendConfig(packet.varpId, sender.getVarp(packet.varpId));
    } else if (packet.type === "widget_action" && (packet.groupId === COMBAT_INTERFACE || isSpecialAttackOrb(packet.widgetId))) {
      for (const varp of [VARP_ATTACK_STYLE, VARP_AUTO_RETALIATE, VARP_SPECIAL_ATTACK]) sender.sendConfig(varp, sender.getVarp(varp));
    }
  }

  /** The clicks a death held, on the tick after its respawn. */
  private takeClicksForRespawn(): ClientMessages {
    if (this.player?.isInputHeldByDeath?.() === true) this.respawnCycle = -1;
    if (this.clicksForRespawn.length === 0 || this.player?.isInputHeldByDeath?.() === true) return [];
    const cycle = World.getProcessCycle();
    if (this.respawnCycle < 0) this.respawnCycle = cycle;
    if (cycle === this.respawnCycle) return [];
    const clicks = this.clicksForRespawn;
    this.clicksForRespawn = [];
    this.respawnCycle = -1;
    return clicks;
  }

  public processTurnPackets(): void {
    this.turnPackets.unshift(...this.takeClicksForRespawn());
    if (this.turnPackets.length === 0 && this.stalledInput == null) {
      this.player?.getPacketSender?.().flushAfterInterfaceRemoval?.();
      return;
    }
    const packets: ClientMessages = [];
    let heldClick = this.stalledInput;
    let replayIndex = 0;
    // Coalesce clicks received during the lock, even on its final interval. A widget
    // action received before release can open a newer interface or start a teleport.
    for (const packet of this.turnPackets) {
      const arrival = this.receivedDuringStall.get(packet);
      if (arrival === "interaction") {
        heldClick = packet;
      } else {
        packets.push(packet);
      }
      if (arrival) replayIndex = packets.length;
    }
    this.turnPackets = [];
    this.stalledInput = null;
    if (heldClick) packets.splice(replayIndex, 0, heldClick);
    // None of these await, so they all run now, inside the player's turn.
    this.dispatch(packets, true).catch((error) => {
      console.warn("[network] client packet rejected", error);
    });
    this.player?.getPacketSender?.().flushAfterInterfaceRemoval?.();
  }

  /** Only the native option fallback needs this check. Plugins handle their own prompts first. */
  private optionReplyIsCurrent(packet: ClientMessages[number], groupId: number): boolean {
    if (groupId !== 219) return true;
    const clicked = this.queuedMounts.get(packet);
    // Direct dispatch has no entry. A queued reply with no menu has a null entry.
    return clicked === undefined || clicked === this.player?.getPacketSender().getSubInterfaceAt((162 << 16) | 568);
  }

  private async dispatch(packets: ClientMessages, turn = false): Promise<void> {
    // Frames already queued on the input chain can outlive the socket (a handshake
    // buffered before a disconnect, for example). A closed connection must not act
    // on them or build a player for a socket that is already gone.
    if (this.closed && !turn) return;
    const dispatchedPlayer = this.player;
    for (const packet of packets) {
      if ((dispatchedPlayer && this.player !== dispatchedPlayer) || (this.closed && !turn)) return;
      if (dispatchedPlayer?.hasLeftWorld?.()) return;
      if (this.control?.readOnly && !["ping", "hello", "logout"].includes(packet.type)) continue;
      // A spell selected on the inventory uses the same action and interface rules as an inventory click.
      const inventoryTarget = packet.type === "widget_target" && (packet.targetWidgetId >>> 16) === MAIN_INVENTORY_GROUP_ID;
      const worldInteraction = inventoryTarget || WORLD_INTERACTIONS.has(packet.type);
      if (this.player && inventoryTarget && !canTargetInventory(this.player)) continue;
      if (!turn && marksDestination(packet)) this.player?.getMovementQueue().worldClicked();
      if (!turn && this.player && !IMMEDIATE_PACKETS.has(packet.type)) {
        if (this.turnPackets.length >= NetworkConstants.PACKET_QUEUE_LIMIT) {
          console.warn("[network] client turn packet limit exceeded", { queued: this.turnPackets.length });
          this.cleanup("input_limit");
          this.channel.close(1008, "input limit");
          return;
        }
        if (this.player.getCombat().isAnimationStalled()) {
          if (worldInteraction && this.player.getCombat().isHeldStall()) continue;
          this.receivedDuringStall.set(packet, worldInteraction ? "interaction" : "other");
          if (inventoryTarget) this.rememberHeldInventoryTarget(this.player, packet);
        }
        // A later turn can already have a new question in the same widget.
        const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
          : packet.type === "widget_action" ? packet.groupId : -1;
        if (group === 219 || group === CREATION_MENU_GROUP_ID || group === 193) {
          this.queuedQuestions.set(packet, {
            serial: this.player.getTeleportSerial(),
            plainItem: group === 193 && !this.player.getDialogueManager().isAwaitingAnswer(),
          });
        }
        if (group >= 0) {
          const mounts = this.player.getPacketSender().getOpenSubInterfaces();
          this.queuedMounts.set(packet, mounts.find((mount) => mount.groupId === group) ?? null);
        }
        if (packet.type === "dialogue_amount") this.queuedAmounts.set(packet, this.player.getEnteredAmountAction());
        this.turnPackets.push(packet);
        continue;
      }
      if (turn && (packet.type === "dialogue_continue" || packet.type === "widget_action")) {
        const queued = this.queuedQuestions.get(packet);
        // An item box shares its Continue with the first button. Only a plain line at both ends can continue.
        if (queued && queued.serial !== this.player?.getTeleportSerial() &&
            (!queued.plainItem || this.player?.getDialogueManager().isAwaitingAnswer())) continue;
      }
      // The world stands still during a shutdown. Queued clicks wait for a turn, so only these could act on it.
      if (!turn && Server.isShuttingDown() && !SHUTDOWN_PACKETS.has(packet.type)) continue;
      if (this.player?.isInputHeldByDeath?.() === true && !this.worksWhileDying(packet)) {
        this.holdForRespawn(this.player, packet);
        continue;
      }
      if (this.player) LunarSpells.expireSpellbookSwap(this.player);
      if (this.player && !NON_INPUT_PACKETS.has(packet.type)) this.player.lastInputCycle = World.getProcessCycle();
      if (this.player && PluginManager.hasCustomEventListeners("player:input")) {
        // "player:input" carries the original window or amount action before a queued reply is consumed.
        const input = { player: this.player, packet, clickedMount: this.queuedMounts.get(packet),
          clickedAmount: this.queuedAmounts.get(packet), handled: false };
        PluginManager.emitCustomEvent("player:input", input);
        if (input.handled) continue;
      }
      if (this.player && worldInteraction) {
        if (inventoryTarget && !this.heldInventoryTargetIsCurrent(this.player, packet)) continue;
        if (this.player.getCombat().isAnimationStalled()) {
          // Wiki: Animation stall. A full stall does not let the player perform actions, so the
          // click is held rather than dropped and runs on the tick the animation ends. The last
          // one made during the lock is the one kept, as the client only ever has one queued.
          // A content-held stall (an agility obstacle) drops it instead, as live does (rsprox
          // 241/1001438 ticks 19815-19828).
          if (!this.player.getCombat().isHeldStall()) {
            if (inventoryTarget) this.rememberHeldInventoryTarget(this.player, packet);
            this.stalledInput = packet;
          }
          continue;
        }
        if (this.player.getStatus() === PlayerStatus.TRADING) continue;
        const input = { player: this.player, packet, handled: false };
        PluginManager.emitCustomEvent("player:world-input", input);
        if (input.handled) continue;
        // A scene holding the player keeps its chat box through a click on the world; an inventory
        // option closes it (server/docs/dialogue-click-close.md, "Held boxes").
        const canMove = this.player.getMovementQueue().getMobility().canMove();
        const sceneKeepsChat = !canMove && isSceneHeldClick(packet) && this.player.getPacketSender().isChatboxHeld();
        if (
          (packet.type !== "move" || canMove) && !sceneKeepsChat &&
          !(packet.type === "inventory_action" && EquipPacketListener.preservesInterfaceOnEquip(this.player))
        ) {
          this.player.closeInterruptibleInterfaces();
        }
      }
      if (this.loginExtension?.packet) {
        try {
          const handled = this.loginExtension.packet(packet);
          if (handled === true || (handled && await handled)) continue;
        } catch (error) {
          console.error("[login] extension packet failed", error);
          this.cleanup("login_extension_error");
          this.channel.close(1011, "Login extension failed");
          return;
        }
      }
      // A Ctrl-click on an NPC, object, ground item or player inverts the run mode for the walk
      // to it, as on a walk click; every such click replaces the last one's choice.
      if (this.player && INTERACTION_CLICKS.has(packet.type)
        && !(packet.type === "inventory_use_on" && packet.target.kind === "inventory")
        && !(packet.type === "ground_item_action" && packet.option?.toLowerCase() === "examine")) {
        const modifierFlags = "modifierFlags" in packet ? packet.modifierFlags ?? 0 : 0;
        this.player.getMovementQueue().setClickRunOverride(clickRunOverride(this.player, modifierFlags));
      }
      // The NPC a red-X click gets to becomes the one the player last interacted with, reached or not.
      if (this.player && isRedXClick(packet)) {
        const npc = clickedNpc(this.player, packet);
        if (npc) this.player.setLastInteractedNpc(npc);
      }
      switch (packet.type) {
        case "plugin_message": {
          if (!this.player) continue;
          const now = Date.now();
          if (now - this.pluginMessageWindow >= 1000) {
            this.pluginMessageWindow = now;
            this.pluginMessageCount = 0;
          }
          if (++this.pluginMessageCount > 64) continue;
          if (packet.channel === "entity-examine") {
            const { type, probeId, kind, id, index } = packet.data;
            if (type === "probe" && Number.isSafeInteger(probeId)) {
              const supported = PluginManager.hasCustomEventListeners("world:npc-examine");
              this.player.getSession().sendClientPacket(encodePluginMessage(packet.channel, {
                type: supported ? "supported" : "unavailable", probeId,
              }));
            } else if (kind === "npc" && Number.isInteger(id) && Number.isInteger(index)) {
              this.examineNpc(Number(id), Number(index));
            }
            continue;
          }
          const event = { player: this.player, channel: packet.channel, data: packet.data, handled: false };
          PluginManager.emitCustomEvent("network:plugin-message", event);
          if (!event.handled) this.player.getSession().sendClientPacket(encodePluginMessage(packet.channel, { type: "unavailable" }));
          continue;
        }
        case "movement_input":
          if (this.player && this.player.getStatus() !== PlayerStatus.TRADING) {
            const input = { player: this.player, packet, handled: false };
            PluginManager.emitCustomEvent("player:before-movement-input", input);
            if (!input.handled) PluginManager.emitCustomEvent("player:movement-input", input);
          }
          continue;
        case "move":
          this.walk(packet.worldX, packet.worldY, packet.modifierFlags, packet.run === true);
          continue;
        case "set_heading":
          if (this.player) BoatManager.setHelmHeading(this.player, packet.heading);
          continue;
        case "npc_option":
          if (this.player) NPC_ACTIONS.executeOption(this.player, packet.index, packet.clickType);
          continue;
        case "world_entity_option":
          if (this.player) {
            // Forged/foreign/out-of-range world-entity indices never reach plugin handlers.
            const boat = BoatManager.getBoat(packet.index);
            const root = BoatManager.rootLocation(this.player);
            if (boat && BoatManager.canSeeBoat(this.player, boat)
              && root.isWithinDistance(new Location(boat.tileX, boat.tileY, boat.level), 32)) {
              PluginManager.emitWorldEntityInteraction({
                player: this.player,
                entityIndex: packet.index,
                clickType: packet.clickType,
                handled: false,
              });
            }
          }
          continue;
        case "object_option":
          if (this.player) OBJECT_ACTIONS.executeAction(
            this.player, packet.id, packet.x, packet.y, packet.clickType, packet.action, packet.subOpId
          );
          continue;
        case "player_option":
          if (this.player) PlayerOptionPacketListener.executeClientOption(this.player, packet.index, packet.option);
          continue;
        case "item_on_player":
          if (this.player) UseItemPacketListener.itemOnPlayer(
            this.player, packet.widgetId, packet.targetIndex, packet.itemId, packet.slot
          );
          continue;
        case "item_on_npc":
          if (this.player) UseItemPacketListener.itemOnNpc(
            this.player, packet.widgetId, packet.targetIndex, packet.itemId, packet.slot
          );
          continue;
        case "item_on_object":
          if (this.player) UseItemPacketListener.itemOnObject(
            this.player, packet.widgetId, packet.objectId, packet.itemId, packet.slot, packet.x, packet.y
          );
          continue;
        case "spell_on_player":
          if (this.player) {
            const spellName = CacheDefinitions.getSpellName(packet.spellWidget, packet.spellItemId);
            const target = World.getPlayers().get(packet.targetIndex);
            if (target) {
              const event = {
                player: this.player, target, spellName, spellWidget: packet.spellWidget,
                spellChild: packet.spellChild, spellItemId: packet.spellItemId, handled: false,
              };
              PluginManager.emitCustomEvent("magic:spell-on-player", event);
              if (event.handled) continue;
            }
            if (target && LunarSpells.handlePlayerTarget(this.player, target, spellName)) {
              continue;
            }
            MagicOnPlayerPacketListener.cast(
              this.player,
              packet.targetIndex,
              this.resolveClientCombatSpellId(packet.spellWidget, packet.spellChild, packet.spellItemId)
            );
          }
          continue;
        case "spell_on_npc":
          if (this.player) {
            const spellName = CacheDefinitions.getSpellName(packet.spellWidget, packet.spellItemId);
            const target = World.getNpcs().get(packet.targetIndex);
            if (target && LunarSpells.handleNpcTarget(this.player, target, spellName)) {
              continue;
            }
            const selection = spellName ? CacheDefinitions.getSpellByName(spellName) : undefined;
            NPCOptionPacketListener.castSpell(
              this.player,
              packet.targetIndex,
              this.resolveClientCombatSpellId(packet.spellWidget, packet.spellChild, packet.spellItemId),
              spellName && selection ? { name: spellName, widgetId: selection.widgetId } : undefined
            );
          }
          continue;
        case "spell_on_object":
          if (this.player) UseItemPacketListener.spellOnObject(
            this.player,
            packet.objectId,
            packet.x,
            packet.y,
            packet.spellWidget,
            packet.spellChild,
            packet.spellItemId,
            this.resolveClientCombatSpellId(packet.spellWidget, packet.spellChild, packet.spellItemId)
          );
          continue;
        case "inventory_action":
          if (this.player) this.inventoryAction(packet);
          continue;
        case "inventory_use_on":
          if (this.player) {
            const target = packet.target;
            if (target.kind === "inventory") {
              UseItemPacketListener.itemOnItem(this.player, packet.slot, target.slot, packet.itemId, target.itemId);
            } else if (target.kind === "npc") {
              UseItemPacketListener.itemOnNpc(this.player, 3214, target.id, packet.itemId, packet.slot);
            } else if (target.kind === "player") {
              UseItemPacketListener.itemOnPlayer(this.player, 3214, target.id, packet.itemId, packet.slot);
            } else if (target.kind === "ground" && target.x != null && target.y != null) {
              UseItemPacketListener.itemOnGroundItem(
                this.player, packet.itemId, target.id, target.x, target.y, packet.slot
              );
            } else if (target.kind === "loc" && target.x != null && target.y != null) {
              UseItemPacketListener.itemOnObject(
                this.player, 3214, target.id, packet.itemId, packet.slot, target.x, target.y
              );
            }
          }
          continue;
        case "inventory_move":
          if (this.player) {
            // "player:inventory-move" { player, packet, handled }: a plugin can refuse the move.
            const inventoryMove = { player: this.player, packet, handled: false };
            PluginManager.emitCustomEvent("player:inventory-move", inventoryMove);
            if (inventoryMove.handled) continue;
          }
          if (this.player) SwitchItemSlotPacketListener.move(
            this.player, packet.widgetId ?? 3214, packet.from, packet.to
          );
          continue;
        case "bank_deposit_inventory":
          if (this.player) Bank.depositItems(this.player, this.player.getInventory(), false);
          continue;
        case "bank_deposit_equipment":
          if (this.player) Bank.depositItems(this.player, this.player.getEquipment(), false);
          continue;
        case "bank_move":
          if (this.player && Bank.isOpen(this.player)) {
            const from = Bank.resolveDisplaySlot(this.player, packet.from);
            const to = Bank.resolveDropSlot(this.player, packet.to);
            if (from && to && from.tab === to.tab) {
              this.player.setInsertMode(packet.mode === "insert");
              Bank.rearrange(this.player, this.player.getBank(from.tab), from.slot, to.slot);
            }
          }
          continue;
        case "ground_item_action":
          if (this.player) this.groundItemAction(packet);
          continue;
        case "item_on_ground":
          if (this.player) UseItemPacketListener.itemOnGroundItem(
            this.player, packet.itemId, packet.groundItemId, packet.x, packet.y, packet.slot
          );
          continue;
        case "spell_on_ground":
          if (this.player) {
            const spellId = this.resolveClientCombatSpellId(packet.spellWidget, packet.spellChild, packet.spellItemId);
            MAGIC_ITEMS.castGroundItem(this.player, packet.groundItemId, packet.x, packet.y, spellId);
          }
          continue;
        case "chat":
          if (this.player) {
            if (packet.messageType === "public") {
              ChatPacketListener.handleText(this.player, packet.text, packet.autoChat === true, packet.style);
            } else if (packet.messageType === "friends_chat") {
              PluginManager.emitSocialPacket({
                player: this.player, packet: packet as typeof packet & { messageType: "friends_chat" }, handled: false,
              });
            }
          }
          continue;
        case "clan_chat":
        case "clan_channel_action":
        case "friends_chat_action":
        case "private_message":
        case "chat_filter":
        case "report_abuse":
          if (this.player) PluginManager.emitSocialPacket({ player: this.player, packet, handled: false });
          continue;
        case "dialogue_continue": {
          // Skillmulti item clicks (smelting, creation menus, ...) route through this packet
          // rather than widget_action - childIndex carries the literal chosen quantity
          // (confirmed against the client's skillmulti_itembutton_triggered script, which
          // sends get_varc_int 200 as the resume_pausebutton argument), not an op index.
          const creationMenu = this.player?.getCreationMenu?.();
          const creationGroupId = packet.widgetId >>> 16;
          const creationChildId = packet.widgetId & 0xffff;
          if (
            this.player &&
            creationMenu &&
            creationGroupId === CREATION_MENU_GROUP_ID &&
            creationChildId >= CREATION_MENU_FIRST_ITEM_COMPONENT
          ) {
            const itemId = creationMenu.getItems()[creationChildId - CREATION_MENU_FIRST_ITEM_COMPONENT];
            if (Number.isInteger(itemId)) {
              const limit = creationMenu.getOptions?.()?.maxAmount;
              const amount = Number.isInteger(packet.childIndex) && packet.childIndex > 0
                ? Math.min(packet.childIndex, Number.isInteger(limit) ? limit : CREATION_MENU_MAX_QUANTITY)
                : 1;
              // Remembered for the space key next time (CREATION_MENU_LAST_ITEM_VARP), except in
              // the menus whose space key ignores it (enum 3623: Vale Totems carving).
              if (creationMenuRemembersLastItem(creationMenu.getOptions?.()?.mode)) {
                this.player.setAttribute(CREATION_MENU_LAST_ITEM_ATTRIBUTE, creationChildId - CREATION_MENU_FIRST_ITEM_COMPONENT);
              }
              this.player.getPacketSender().closeCreationMenu();
              creationMenu.execute(itemId, amount);
              continue;
            }
          }
          if (this.player && PluginManager.emitInterfaceActionClick({
            player: this.player,
            buttonId: packet.widgetId,
            action: packet.childIndex,
            groupId: packet.widgetId >>> 16,
            childId: packet.widgetId & 0xffff,
            clickedMount: this.queuedMounts.get(packet),
            handled: false,
          })) {
            continue;
          }
          if (this.optionReplyIsCurrent(packet, packet.widgetId >>> 16)) {
            this.player?.getDialogueManager().handleResume(packet.widgetId, packet.childIndex);
          }
          continue;
        }
        case "dialogue_amount": {
          const action = this.player?.getEnteredAmountAction();
          // 0 is dropped unless the prompt takes it (a setting where 0 means off).
          if (action && (packet.amount > 0 || (packet.amount === 0 && action.acceptsZero === true) || (packet.amount < 0 && action.acceptsNegative === true))) {
            action.execute(packet.amount);
          }
          // The answer may open another amount prompt, such as a Bank PIN keypad.
          if (this.player?.getEnteredAmountAction() === action) {
            this.player?.setEnteredAmountAction(null);
          }
          this.closeAnsweredPrompt();
          continue;
        }
        case "dialogue_input": {
          const action = this.player?.getEnteredSyntaxAction();
          if (action) action.execute(packet.value);
          // A handler may keep the input open (e.g. the ::items spawn search, which stays
          // armed for repeat picks); only clear the action when it did not re-arm itself.
          if (this.player?.getEnteredSyntaxAction() === action) {
            this.player?.setEnteredSyntaxAction(null);
          }
          this.closeAnsweredPrompt();
          continue;
        }
        case "widget_action":
          if (this.player) {
            const widgetAction = { player: this.player, packet, handled: false };
            PluginManager.emitCustomEvent("player:widget-action", widgetAction);
            if (widgetAction.handled) continue;
            const actionPacket = { ...packet, buttonNum: packet.buttonNum ?? 0 };
            // The dialogue this click can answer: one opened by the click itself (an inventory
            // option's statement) must not take the same click as its option.
            const openDialogue = this.player.getDialogueManager().getCurrent();
            const equipmentSlot = actionPacket.groupId === Bank.MAIN_INTERFACE_ID &&
              (actionPacket.buttonNum !== 1 || !Bank.isOpen(this.player))
              ? -1
              : EquipPacketListener.resolveEquipmentSlot(actionPacket.groupId, actionPacket.childId);
            if (this.closesChatBeforeAction(actionPacket, equipmentSlot)) {
              this.player.getPacketSender().closeChatForPlayerAction();
            }
            // A spell cast closes the chat too, but only once a spell handler casts it: picking a
            // target spell (Confuse) leaves it open (rsprox 227/1000414 tick 10639).
            let castSpell = false;
            if (isWorldMapOrbWidget(actionPacket.widgetId) && actionPacket.buttonNum === 2) {
              this.player.getPacketSender().toggleWorldMap();
            } else if (actionPacket.widgetId === WORLD_MAP_CLOSE_WIDGET_ID ||
              actionPacket.widgetId === WORLD_MAP_KEYBOARD_CLOSE_WIDGET_ID) {
              this.player.getPacketSender().closeWorldMap();
            } else if (equipmentSlot >= 0) {
              const item = this.player.getEquipment().getItems()[equipmentSlot];
              // A teleport ignores worn options (Remove, Revert, Check...) until it lands, as it does the
              // inventory's (ItemActionPacketListener.handleAction); Examine (op10) still answers.
              const stalled = this.player.isTeleportingReturn() && actionPacket.buttonNum !== 10;
              const itemActionHandled = stalled || !!item?.getId &&
                PluginManager.emitItemAction({
                  player: this.player,
                  interfaceId: 1688,
                  item,
                  itemId: item.getId(),
                  slot: equipmentSlot,
                  clickType: actionPacket.buttonNum ?? 1,
                  option: actionPacket.option,
                  subOpId: actionPacket.subOpId,
                  handled: false,
                });
              // Only op1 is Remove; ops 2+ are the item's worn options (Check, Activate...),
              // which never take the item off, even when nothing handles them.
              if (!itemActionHandled && actionPacket.buttonNum === 1) {
                // As equipping refuses: no gear comes off mid-teleport (the left-click and Wield routes' rule).
                // Nor while trading: live shows the trade side panel in the sidemodal over the side tabs
                // (rsprox_transcripts/227/00548.txt), and gear taken off could fill the slots an offer freed,
                // so a decline then dropped the offered items.
                if (!this.player.isTeleportingReturn() && this.player.getStatus() !== PlayerStatus.TRADING) {
                  // Taking gear off never ends the attack, unlike a Wield from the inventory: live keeps
                  // punching through a Remove, and through one refused for lack of space
                  // (docs/weapon-switching.md), so unequip stays out of combat entirely.
                  EquipPacketListener.unequip(this.player, equipmentSlot);
                }
              } else if (!itemActionHandled && item?.getId?.() > 0 && actionPacket.buttonNum === 10) {
                examineItem(this.player, item.getId(), item.getAmount());
              } else if (!itemActionHandled && item?.getId?.() > 0) {
                this.player.sendMessage("Nothing interesting happens.");
              }
            } else if (Bank.handleWidgetAction(this.player, actionPacket)) {
              // Bank owns its cache-native widgets while the bank modal is open.
            } else if (ShopManager.handleWidgetAction(this.player, actionPacket)) {
              // Shop owns its stock and sell-inventory widgets while open.
            } else if (this.player.getQuickPrayers().handleWidgetAction(
              actionPacket.groupId,
              actionPacket.childId,
              actionPacket.buttonNum ?? actionPacket.opId ?? 1,
              actionPacket.slot,
            )) {
              // Cache-native quick-prayer orb and setup controls.
            } else if (actionPacket.groupId === 541 && PrayerHandler.togglePrayer(this.player, actionPacket.childId)) {
              // Prayer widgets map directly onto the existing prayer engine.
            } else if (actionPacket.groupId === COMBAT_INTERFACE && actionPacket.childId === COMBAT_AUTO_RETALIATE_CHILD) {
              // The combat widget's auto-retaliate control does not emit a varp
              // change in every cache/client path, so the button is authoritative.
              this.player.setAutoRetaliate(!this.player.autoRetaliateReturn());
              if (!this.player.autoRetaliateReturn()) {
                this.player.getCombat().stopAutoRetaliation();
              }
              this.player.getPacketSender().sendConfig(
                172,
                this.player.autoRetaliateReturn() ? 0 : 1,
              );
            } else if (actionPacket.groupId === COMBAT_INTERFACE && COMBAT_SPECIAL_ATTACK_CHILDREN.has(actionPacket.childId)) {
              CombatSpecial.activate(this.player);
            } else if (actionPacket.groupId === COMBAT_INTERFACE && actionPacket.childId === COMBAT_OFFHAND_SPECIAL_ATTACK_CHILD && actionPacket.buttonNum === 1) {
              CombatSpecial.activate(this.player, Equipment.SHIELD_SLOT);
            } else if ((actionPacket.buttonNum === 1 || actionPacket.buttonNum === 2) && isSpecialAttackOrb(actionPacket.widgetId)) {
              CombatSpecial.activate(this.player, actionPacket.buttonNum === 2 ? Equipment.SHIELD_SLOT : undefined);
            } else if (WeaponInterfaceManager.handleStyleButton(this.player, actionPacket.groupId, actionPacket.childId)) {
              BonusManager.update(this.player);
            } else if (Autocasting.handleWidgetAction(
              this.player, actionPacket.groupId, actionPacket.childId, actionPacket.slot
            )) {
              // Cache-native combat autocast controls reuse the existing spell state.
            } else if (LunarSpells.handleWidgetAction(this.player, actionPacket.groupId, actionPacket.childId)) {
              // Monster Examine's stats (522) close back to the spellbook.
            } else if (this.emitSpellCast(actionPacket)) {
              // Plugins own the self-cast spells they register for, by cache spell name.
              castSpell = true;
            } else if (SpellTeleports.handleSelf(
              this.player,
              this.resolveSpellName(actionPacket.widgetId, actionPacket.groupId, actionPacket.childId, actionPacket.itemId),
            )) {
              // Standard and Ancient teleport spells use the shared cache-name route.
              castSpell = true;
            } else if (LunarSpells.handleSelf(
              this.player,
              this.resolveSpellName(actionPacket.widgetId, actionPacket.groupId, actionPacket.childId, actionPacket.itemId),
              actionPacket.buttonNum || actionPacket.opId || 1,
            )) {
              // Lunar self-casts and teleports are identified by their cache spell name.
              castSpell = true;
            } else if (CombatSpells.handleSelf(
              this.player,
              this.resolveSpellName(actionPacket.widgetId, actionPacket.groupId, actionPacket.childId, actionPacket.itemId),
            )) {
              // Charge is a self-cast combat spell.
              castSpell = true;
            } else if (EffectSpells.handleSpell(
              this.player,
              EffectSpells.forSpellName(this.resolveSpellName(
                actionPacket.widgetId, actionPacket.groupId, actionPacket.childId, actionPacket.itemId,
              ))?.spellId() ?? -1,
            )) {
              // Utility and self-cast spells are represented by their cache item id.
              castSpell = true;
            } else if (ArceuusSpells.handleSpell(
              this.player,
              this.resolveSpellName(actionPacket.widgetId, actionPacket.groupId, actionPacket.childId, actionPacket.itemId),
            )) {
              // Arceuus self-cast spells are identified by their cache spell name.
              castSpell = true;
            } else if (actionPacket.groupId === MAIN_INVENTORY_GROUP_ID && actionPacket.itemId != null && actionPacket.slot != null &&
                this.player.getInventory().getItems()[actionPacket.slot]?.getId() === actionPacket.itemId) {
              const inventoryAction = ItemActionPacketListener.resolveInventoryWidgetAction(actionPacket.itemId, actionPacket.buttonNum);
              if (!inventoryAction) {
                if (actionPacket.widgetId === MAIN_INVENTORY_WIDGET_UID && !this.warnedUnresolvedInventoryAction) {
                  this.warnedUnresolvedInventoryAction = true;
                  console.warn("[network] unresolved inventory widget action", {
                    itemId: actionPacket.itemId, slot: actionPacket.slot, op: actionPacket.buttonNum,
                  });
                  this.player.sendMessage("That backpack action is unavailable. If your client was open during an update, reload and try again.");
                }
                continue;
              }
              // Mid-teleport a submenu entry (Rub > Edgeville, a basket's Empty) falls through to handleAction's
              // silent refusal, as the item's other options do.
              if (actionPacket.subOpId && !this.player.isTeleportingReturn() && PluginManager.emitItemAction({
                player: this.player,
                interfaceId: actionPacket.widgetId,
                item: this.player.getInventory().getItems()[actionPacket.slot],
                itemId: actionPacket.itemId,
                slot: actionPacket.slot,
                clickType: inventoryAction.optionIndex,
                option: inventoryAction.option,
                subOpId: actionPacket.subOpId,
                handled: false,
              })) {
                continue;
              }
              this.inventoryAction({
                type: "inventory_action", widgetId: actionPacket.widgetId, slot: actionPacket.slot,
                itemId: actionPacket.itemId, ...inventoryAction,
              });
            } else {
              const handled = InterfaceActionClickOpcode.handle(this.player, actionPacket.widgetId, actionPacket.buttonNum, {
                groupId: actionPacket.groupId,
                childId: actionPacket.childId,
                // IF_BUTTON1 to 10 carry the option clicked as buttonNum alone.
                opId: actionPacket.opId ?? actionPacket.buttonNum,
                itemId: actionPacket.itemId,
                slot: actionPacket.slot,
                option: actionPacket.option,
                subOpId: actionPacket.subOpId,
                clickedMount: this.queuedMounts.get(packet),
              });
              // A prompt callback may start a new dialogue; do not send this same click to it.
              if (handled) continue;
              if (actionPacket.simple) {
                PluginManager.emitButtonClick({
                  player: this.player,
                  buttonId: actionPacket.childId,
                  handled: false,
                });
              }
            }
            // The chat the cast found is closed; one the spell opened itself (a menu) stays.
            if (castSpell && openDialogue != null && this.player.getDialogueManager().getCurrent() === openDialogue) {
              this.player.getPacketSender().closeChatForPlayerAction();
            }
            if (this.player.getDialogueManager().isActive() && openDialogue != null &&
                // Only a click on the open chatbox box answers it. A side tab stone (161:62
                // Inventory) is op1 too, and live leaves the chat open through it; taken as
                // option 1 here it closed a cutscene's line and left the scene waiting on a
                // Continue that could no longer come. Player actions that do close the chat
                // close it above (closesChatBeforeAction, server/docs/dialogue-click-close.md).
                // Welcome Play (378) is outside the chatbox too, so it still enters the world unanswered.
                this.player.getPacketSender().isChatboxInterface(actionPacket.groupId) &&
                this.player.getDialogueManager().getCurrent() === openDialogue &&
                this.optionReplyIsCurrent(packet, actionPacket.groupId) &&
                actionPacket.buttonNum > 0 && actionPacket.buttonNum <= 5) {
              this.player.getDialogueManager().handleOption(actionPacket.buttonNum - 1 as DialogueOption);
            }
          }
          continue;
        case "varp_transmit":
          if (this.player) {
            const transmission = { player: this.player, varpId: packet.varpId, value: packet.value, handled: false };
            PluginManager.emitCustomEvent("player:varp-transmit", transmission);
            if (transmission.handled) continue;
            if (packet.varpId === 43) {
              WeaponInterfaceManager.changeCombatStyle(this.player, packet.value);
              BonusManager.update(this.player);
            } else if (packet.varpId === 172) {
              this.player.setAutoRetaliate(packet.value === 0);
              if (!this.player.autoRetaliateReturn()) {
                this.player.getCombat().stopAutoRetaliation();
              }
              this.player.getPacketSender().sendConfig(172, this.player.autoRetaliateReturn() ? 0 : 1);
            } else if (packet.varpId === 173) {
              // The run toggle closes an open chat, as live's run orb does (rsprox 240/1001337 tick 6663).
              this.player.getPacketSender().closeChatForPlayerAction();
              this.player.setRunning(packet.value !== 0 && this.player.getRunEnergy() > 0);
              this.player.getPacketSender().sendRunStatus();
              // "player:run-toggled" { player, running }: the run mode the player switched to.
              PluginManager.emitCustomEvent("player:run-toggled", { player: this.player, running: this.player.isRunningReturn() });
            }
            this.player.applyAudioSettingFromClient(packet.varpId, packet.value);
          }
          continue;
        case "widget":
          if (this.player && packet.action === "close") this.player.getPacketSender().closeInterface(packet.groupId);
          continue;
        case "widget_target": {
          // The spell-on-item routes below act on the inventory's slot, whatever the target names, so they only run
          // for a target in the inventory: another group (a bank or dialogue widget) can't alch past an open dialogue.
          if (this.player && !(inventoryTarget && (LunarSpells.handleItemTarget(
            this.player,
            packet.targetItemId,
            packet.targetSlot,
            CacheDefinitions.getSpellName(packet.sourceWidgetId, packet.sourceItemId),
          ) || PluginManager.emitSpellOnItem({
            player: this.player,
            spellName: CacheDefinitions.getSpellName(packet.sourceWidgetId, packet.sourceItemId),
            spellWidget: packet.sourceWidgetId,
            spellItemId: packet.sourceItemId,
            itemId: packet.targetItemId,
            slot: packet.targetSlot,
            handled: false,
          }) || MAGIC_ITEMS.castOnItem(
            this.player,
            this.resolveClientCombatSpellId(
              packet.sourceWidgetId,
              packet.sourceWidgetId & 0xffff,
              packet.sourceItemId
            ),
            packet.targetItemId,
            packet.targetSlot
          )))) {
            InterfaceActionClickOpcode.handle(this.player, packet.targetWidgetId, packet.sourceSlot, {
              targetWidgetId: packet.targetWidgetId,
              targetSlot: packet.targetSlot,
              targetItemId: packet.targetItemId,
              sourceWidgetId: packet.sourceWidgetId,
              sourceSlot: packet.sourceSlot,
              sourceItemId: packet.sourceItemId,
            });
          }
          continue;
        }
        case "widget_drag":
          if (this.player) {
            const widgetDrag = { player: this.player, packet, handled: false };
            PluginManager.emitCustomEvent("player:widget-action", widgetDrag);
            if (widgetDrag.handled) continue;
          }
          if (this.player && !Bank.handleDrag(this.player, packet)) SwitchItemSlotPacketListener.move(
            this.player, packet.sourceWidgetId, packet.sourceSlot, packet.targetSlot
          );
          continue;
        case "interface_close":
          if (this.player) {
            const close = { player: this.player, handled: false };
            PluginManager.emitCustomEvent("interface:close", close);
            // Capture: close_modal aborts the chatbox prompt whatever closes (rsprox_transcripts/223/00014.txt
            // cycle 19, 224/01440.txt cycle 26293), so a plugin or overlay taking the close still drops it.
            if (close.handled) {
              this.player.getPacketSender().abortInputPrompt();
              continue;
            }
            const closeOverlayId = this.player.getAttribute?.(CLOSE_ON_INTERFACE_CLOSE_ATTRIBUTE);
            if (typeof closeOverlayId === "number" && Number.isInteger(closeOverlayId)) {
              this.player.setAttribute(CLOSE_ON_INTERFACE_CLOSE_ATTRIBUTE, null);
              this.player.getPacketSender().abortInputPrompt().closeInterface(closeOverlayId);
              continue;
            }
            const hadSomethingOpen =
              this.player.getStatus() !== PlayerStatus.NONE ||
              this.player.getInterfaceId() >= 0 ||
              this.player.getDialogueManager().isActive() ||
              this.player.getPacketSender().hasInterruptibleInterface() ||
              this.player.getPacketSender().hasInputPrompt();
            if (hadSomethingOpen) {
              // IF_CLOSE is explicit: clear even interfaces that world interactions preserve.
              this.player.getPacketSender().closeInterruptibleInterfaces();
            } else {
              // Nothing was open - real OSRS opens the logout tab here.
              // TODO: needs the exact tab-switch mechanism confirmed against
              // a live click of the logout icon before wiring this branch.
            }
          }
          continue;
        case "local_trigger":
          if (this.player && packet.opcodeParam >= 1 && packet.opcodeParam <= 10) {
            InterfaceActionClickOpcode.handle(this.player, packet.widgetId, packet.opcodeParam, {
              groupId: packet.widgetId >>> 16,
              childId: packet.childIndex,
              itemId: packet.itemId >= 0 ? packet.itemId : undefined,
              slot: packet.childIndex >= 0 ? packet.childIndex : undefined,
              argsData: packet.argsData,
            });
          } else if (this.player) {
            // A script trigger (if_triggeroplocal from a cache script, like the boat
            // customisation's Build): the component, the child it was for, and the script's
            // arguments (ints as zigzag varints, strings null-terminated).
            InterfaceActionClickOpcode.handle(this.player, packet.widgetId, 0, {
              groupId: packet.widgetId >>> 16,
              childId: packet.widgetId & 0xffff,
              slot: packet.childIndex >= 0 ? packet.childIndex : undefined,
              itemId: packet.itemId >= 0 ? packet.itemId : undefined,
              argsData: packet.argsData,
              scriptTrigger: true,
            });
          }
          continue;
        case "item_spawner_search":
          continue;
        case "examine_npc":
          this.examineNpc(packet.id);
          continue;
        case "examine_object":
          if (this.player) {
            const examineEvent = {
              player: this.player,
              objectId: packet.id,
              handled: false,
            };
            PluginManager.emitCustomEvent("world:object-examine", examineEvent);
            if (examineEvent.handled) continue;
            // A multi-loc's text can be recorded under the variant this player sees.
            const definition = ObjectDefinition.forId(packet.id);
            const seen = ObjectDefinition.examineText(packet.id) === null ? ObjectDefinition.forPlayer(packet.id, this.player) : null;
            // rsprox 237/01098.txt:334474, 237/01104.txt:13832: `type=loc_examine`.
            this.player.getPacketSender().sendTypedMessage(ChatType.LOC_EXAMINE,
              (seen && ObjectDefinition.examineText(seen.id) ? seen : definition)?.getExamine() ?? "It's nothing special.");
          }
          continue;
        case "examine_world_entity":
          this.player?.getPacketSender().sendTypedMessage(ChatType.WORLDENTITY_EXAMINE, shipExamineText(packet.id));
          continue;
        case "appearance":
          if (this.player) ChangeAppearancePacketListener.apply(
            this.player, packet.gender, packet.kits, packet.colors
          );
          continue;
        case "world_map_click":
        case "teleport":
          if (this.player && PlayerRights.hasAdminRights(this.player) &&
              Number.isInteger(packet.x) && packet.x >= 0 && packet.x <= 0x3fff &&
              Number.isInteger(packet.y) && packet.y >= 0 && packet.y <= 0x3fff) {
            if (packet.type === "world_map_click") this.player.getPacketSender().closeWorldMap();
            TeleportHandler.onTeleporting(this.player, false);
            this.player.setFollowing(null);
            this.player.setPositionToFace(null);
            this.player.moveTo(new Location(packet.x, packet.y, Math.max(0, Math.min(3, packet.level | 0))));
          }
          continue;
        case "pathfind":
          this.walk(packet.toX, packet.toY, 0);
          continue;
        case "emote":
          if (this.player) {
            // The same click as the emote tab's own, so whatever holds that one (a quest scene) holds this.
            const emote = { player: this.player, packet: emoteTabClick(packet.index), handled: false };
            PluginManager.emitCustomEvent("player:widget-action", emote);
            if (emote.handled) continue;
            this.player.getPacketSender().closeChatForPlayerAction();
            Emotes.doEmote(this.player, packet.index);
          }
          continue;
        case "interaction_stop":
          if (this.player) {
            this.player.getMovementQueue().reset();
            this.player.getMovementQueue().walkToReset();
            this.player.getCombat().reset();
            this.player.setFollowing(null);
            this.player.setMobileInteraction(null);
            this.player.setPositionToFace(null);
            // After the reset, so scripted movement can resume before this turn's movement runs.
            PluginManager.emitCustomEvent("player:interaction-stop", { player: this.player });
          }
          continue;
        case "face":
          if (this.player) {
            const location = this.player.getLocation();
            if (packet.x != null && packet.y != null) {
              this.player.setPositionToFace(new Location(packet.x, packet.y, location.getZ()));
            } else if (packet.rotation != null) {
              const radians = (packet.rotation & 0x7ff) * Math.PI / 1024;
              this.player.setPositionToFace(new Location(
                location.getX() + Math.round(Math.sin(radians)),
                location.getY() + Math.round(Math.cos(radians)),
                location.getZ()
              ));
            }
          }
          continue;
        case "trade_action":
          if (this.player) this.tradeAction(packet);
          continue;
        case "raw":
          continue;
        case "ping":
          this.sendsKeepalive = true;
          continue;
        case "hello":
          continue;
        case "login":
          await this.login(packet.username, packet.password, packet.revision, packet.flags);
          continue;
        case "login_forget":
          await forgetLoginToken(packet.username, packet.token);
          continue;
        case "handshake":
          this.enterWorld(packet.clientType, packet.capabilities);
          continue;
        case "logout":
          this.releasePlayerControl();
          // Answered on the next tick (World.answerLogoutRequest), which closes the socket.
          if (this.player) World.queueLogoutRequest(this.player);
          continue;
      }
    }
  }

  /** Native examines still work; contextual transport additionally identifies a live NPC. */
  private examineNpc(id: number, index?: number): void {
    const player = this.player;
    if (!player || !Number.isInteger(id) || id < 0 || id >= CacheDefinitions.getCounts().npcs) return;
    let npc;
    if (index !== undefined) {
      if (!player.isRegistered() || !Number.isInteger(index) || index < 0) return;
      npc = World.getNpcs().get(index);
      if (!npc || !player.getLocalNpcs().includes(npc) || !npc.isRegistered() || !npc.isVisible()
        || BoatManager.syncArea(npc) !== BoatManager.syncArea(player) || npc.getContentId(player) !== id
        || !(BoatManager.getBoatAboard(npc)
          || CrossFloor.visible(BoatManager.rootLocation(player), npc.getLocation(), player.getNpcViewDistance()))
        || !BoatManager.canSeeAboard(player, npc) || (npc.isOwnerOnly() && npc.getOwner() !== player)) return;
    }
    const event = { player, npcId: id, npc, handled: false };
    PluginManager.emitCustomEvent("world:npc-examine", event);
    if (!event.handled) player.getPacketSender().sendTypedMessage(ChatType.NPC_EXAMINE,
      (npc?.getCurrentDefinition(player) ?? NpcDefinition.forId(id)).getExamine());
  }

  private rejectLoginExtension(error: unknown): void {
    if (error instanceof LoginRejection) this.failLogin(error.code, error.message);
    else {
      console.error("[login] extension failed", error);
      this.failLogin(8, "The login server is busy.");
    }
  }

  private async login(rawUsername: string, password: string, revision: number, flags = 0): Promise<void> {
    const tokenLogin = (flags & LOGIN_FLAG_TOKEN) !== 0;
    const sessionLogin = (flags & LOGIN_FLAG_SESSION) !== 0;
    // A league world logs the account's league character in: a separate save under the same name.
    const profile = GameConstants.WORLD_PROFILE;
    this.releasePendingName();
    const typedName = typedLoginName(rawUsername);
    const protocolName = Misc.formatNameForProtocol(typedName);
    const key = protocolName.toLowerCase();

    if (revision !== CachePipeline.getActive().revision) {
      this.failLogin(6, "Please close the client and reload to update.");
      return;
    }
    if (this.refusedByShutdown()) return;
    if (
      protocolName.length < 1 ||
      protocolName.length > 12 ||
      !Misc.isValidName(protocolName) ||
      password.length < 1 ||
      password.length > 64 ||
      !PasswordUtil.hasAllowedCharacters(password)
    ) {
      this.failLogin(3, "Invalid username or password.");
      return;
    }
    if (PlayerPunishment.banned(typedName)) {
      this.failLogin(4, "Your account has been disabled.");
      return;
    }
    const address = this.channel.remoteAddress;
    if (PlayerPunishment.IPBanned(address)) {
      this.failLogin(27, "Your IP address has been banned.");
      return;
    }
    // The limit on wrong passwords counts a connection by where its packets come from: a relayed
    // WebRTC player's own address is unknown (""), so its relay's. But an address that many
    // players share (a relay, a trusted proxy that names none, the browser host, headless clients,
    // or none at all) names none of them, so there the limit counts that address per account, below,
    // once the account is known: one player's guesses don't lock out the others, and forcing a
    // relay still gets no unlimited guesses.
    const limitAddress = this.channel.sourceAddress || address;
    const sharedAddress = !limitAddress || this.channel.sharedAddress === true;
    // The typed name is the account's, or one of its characters'; either logs in to the account.
    let account: string;
    let primaryName: string;
    let accountNames: string[];
    let deletedName = false;
    try {
      const owner = Accounts.accountOf(typedName);
      // A deleted character's name is never a new login (only its own account re-creates it):
      // its display names, clan rank and punishments are still keyed by it.
      deletedName = owner === undefined && Accounts.isDeleted(typedName);
      account = owner ?? "";
      primaryName = (account ? Accounts.primaryOf(account) : undefined) ?? typedName;
      accountNames = [...Accounts.charactersOf(account).map((character) => character.name), typedName];
    } catch (error) {
      console.error(`[login] failed to read the account of ${typedName}`, error);
      this.failLogin(8, "The login server is busy.");
      return;
    }
    if (deletedName) {
      this.failLogin(3, "That name belonged to a deleted character and can't be used again.");
      return;
    }
    // A banned primary bans the whole account, whichever of its characters' names was typed.
    if (isBanned(primaryName)) {
      this.failLogin(4, "Your account has been disabled.");
      return;
    }
    // One account online at a time, whichever of its characters.
    const accountKeys = accountNames.map(pendingKey);
    const accountKey = pendingKey(account || typedName);
    const limitKey = sharedAddress ? sharedAddressKey(limitAddress, accountKey) : LoginLimiter.limitKey(limitAddress, accountKey);
    // Too many wrong passwords from this address lately (LoginLimiter): it's shut out of every
    // account, a new one included, but not of one whose owner has used it. Tokens can't be guessed,
    // so they still log in.
    if (!tokenLogin && LoginLimiter.addressLocked(limitKey, Date.now())) {
      this.failLogin(TOO_MANY_ATTEMPTS, TOO_MANY_ATTEMPTS_MESSAGE);
      return;
    }
    if (
      World.getPlayers().isFull() ||
      accountNames.some((name) => World.getPlayerByName(name)) ||
      World.getAddPlayerQueue().some((player) => accountKeys.includes(Misc.formatNameForProtocol(player.getUsername()))) ||
      ClientConnection.pendingNames.has(accountKey) ||
      accountKeys.some((name) => ClientConnection.pendingNames.has(name))
    ) {
      this.failLogin(World.getPlayers().isFull() ? 2 : 5, World.getPlayers().isFull()
        ? "This world is full."
        : "Your account is already logged in.");
      return;
    }
    this.reservePendingName(accountKey);

    // `save` is the primary character's save for this world: it holds the remembered logins.
    let save: any | null = null;
    // The account's credential is its main character's save; another character's own hash (a
    // league or hardcore one) only stands in while no main character exists (an account first
    // made on such a world), on every world. So a name can't be claimed on any world with a
    // password of one's own, and a password change (PlayerPersistence.changePassword) reaches
    // every character.
    let credentials: any | null = null;
    try {
      const persistence = GameConstants.PLAYER_PERSISTENCE;
      // Before any save is read: enterWorld reads it again if an offline write lands while the login is pending.
      this.offlineWriteMark = persistence.offlineWriteMark?.() ?? 0;
      save = persistence.load(primaryName, profile);
      const main = profile === MAIN_PROFILE ? save : persistence.load(primaryName, MAIN_PROFILE);
      credentials = main ?? save;
      for (const other of otherProfiles(profile)) {
        if (credentials) break;
        if (other !== MAIN_PROFILE) credentials = persistence.load(primaryName, other);
      }
    } catch (error) {
      console.error(`[login] failed to load ${typedName}`, error);
      this.releasePendingName();
      this.failLogin(8, "The login server is busy.");
      return;
    }

    // A new account can't take a name another account shows or still holds (DisplayNames).
    if (!credentials) {
      let owner: string | undefined;
      try {
        owner = DisplayNames.ownerOf(typedName);
      } catch (error) {
        console.error(`[login] failed to read display names for ${typedName}`, error);
        this.releasePendingName();
        this.failLogin(8, "The login server is busy.");
        return;
      }
      // A name a live player (a bot) shows for another account is taken too, though never saved.
      if ((owner !== undefined && owner !== DisplayNames.key(typedName)) || DisplayNames.shownByAnother(typedName, typedName)) {
        this.releasePendingName();
        this.failLogin(3, "That name is not available. Please choose another.");
        return;
      }
    }
    // One that was never stored has only its recovery file to check the password against.
    const heldPassword = credentials ? null : this.heldPassword(accountNames, profile);

    // A remembered login only signs in to an account whose primary exists (its tokens live in that
    // save); a session token needs the account's password hash, from whichever save holds it.
    if (tokenLogin && !(sessionLogin ? credentials : save)) {
      this.releasePendingName();
      this.failLogin(3, "Invalid username or password.");
      return;
    }

    let passwordHash = "";
    let loginToken = "";
    let loginTokens: LoginTokenEntry[] | null = null;
    try {
      if (tokenLogin && sessionLogin) {
        passwordHash = String(credentials.getPasswordHashWithSalt?.() ?? "");
        const entry = SessionTokens.resume(accountKey, password, passwordHash, Date.now());
        if (!entry) {
          this.releasePendingName();
          this.failLogin(3, "Invalid username or password.");
          return;
        }
        this.session = { account: accountKey, entry };
      } else if (tokenLogin) {
        const now = Date.now();
        const entries = readLoginTokens(save.attributes?.[LOGIN_TOKENS_ATTRIBUTE], now);
        const check = checkLoginToken(entries, password);
        if (check.kind !== "valid") {
          if (check.kind === "reused") {
            console.warn(`[login] ${typedName}: a replaced login token was used again; revoking it`);
            await this.saveLoginTokens(primaryName, profile, save, revokeLoginToken(entries, check.index));
          }
          this.releasePendingName();
          this.failLogin(3, "Invalid username or password.");
          return;
        }
        // Before the token is replaced: a refused login wouldn't get the new one.
        if (this.refusedByRecovery(typedName, accountNames, flags, profile)) return;
        ({ token: loginToken, entries: loginTokens } = issueLoginToken(entries, now, check.index));
        await this.saveLoginTokens(primaryName, profile, save, loginTokens);
        passwordHash = String(save.getPasswordHashWithSalt?.() ?? "");
      } else if (credentials || heldPassword !== null) {
        const stored = heldPassword ?? String(credentials.getPasswordHashWithSalt?.() ?? "");
        const setNow = !stored && heldPassword === null;
        // Refused before the password is checked, so a refusal says nothing about it.
        const attempt = await LoginLimiter.admit(limitKey, accountKey, () => this.closed);
        if (!attempt) {
          this.releasePendingName();
          this.failLogin(TOO_MANY_ATTEMPTS, TOO_MANY_ATTEMPTS_MESSAGE);
          return;
        }
        // Only a save from before hashing holds the plain password. A hash must never match
        // the typed text, even though the 64-character limit happens to rule out real ones.
        let valid = !!stored && !stored.includes(":") && stored === password;
        if (!valid && stored.includes(":")) {
          try {
            valid = await GameConstants.PLAYER_PERSISTENCE.checkPassword(password, credentials ?? { getPasswordHashWithSalt: () => stored });
          } catch {
            valid = false;
          }
        }
        // Counted even if the connection dropped during the check.
        attempt.finish(valid || setNow, Date.now());
        if (!valid && !setNow) {
          this.releasePendingName();
          this.failLogin(3, "Invalid username or password.");
          return;
        }
        passwordHash = valid && stored.includes(":")
          ? stored
          : await GameConstants.PLAYER_PERSISTENCE.encryptPassword(password);
      } else {
        passwordHash = await GameConstants.PLAYER_PERSISTENCE.encryptPassword(password);
      }
      if (this.refusedByRecovery(typedName, accountNames, flags, profile)) return;
      // Any other accepted login takes the account over from an older dropped session.
      if (!(tokenLogin && sessionLogin)) SessionTokens.end(accountKey);
      if (!tokenLogin && (flags & LOGIN_FLAG_REMEMBER) !== 0) {
        const now = Date.now();
        const entries = readLoginTokens(save?.attributes?.[LOGIN_TOKENS_ATTRIBUTE], now);
        ({ token: loginToken, entries: loginTokens } = issueLoginToken(entries, now));
        if (save) await this.saveLoginTokens(primaryName, profile, save, loginTokens);
      } else if (!tokenLogin && sessionLogin) {
        const issued = SessionTokens.issue(accountKey, passwordHash, Date.now());
        loginToken = issued.token;
        this.session = { account: accountKey, entry: issued.entry };
      }
      // An unmade save (PlayerSave.unmake) enters as a new character, without the save's
      // attributes: its remembered logins go across here, or the first save would drop them.
      if (!loginTokens && save?.isUnmade?.() === true) {
        loginTokens = readLoginTokens(save.attributes?.[LOGIN_TOKENS_ATTRIBUTE], Date.now());
      }
    } catch (error) {
      console.error(`[login] failed to authenticate ${typedName}`, error);
      this.releasePendingName();
      this.failLogin(8, "The login server is busy.");
      return;
    }

    // encryptPassword/checkPassword are async; the socket can close while they run.
    // Do not leave a pending login behind for a connection cleanup already released.
    if (this.closed) {
      this.endSession(false);
      this.releasePendingName();
      return;
    }
    if (this.refusedByShutdown()) {
      this.endSession(false);
      return;
    }
    let username = primaryName;
    if (!this.loginExtension && account && Accounts.key(typedName) !== Accounts.key(primaryName)) username = typedName;
    // An unmade save (PlayerSave.unmake) vouched for the login above; its character is a new one.
    let characterSave = save?.isUnmade?.() === true ? null : save;
    if (username !== primaryName) {
      try {
        characterSave = GameConstants.PLAYER_PERSISTENCE.load(username, profile) ?? null;
        if (characterSave?.isUnmade?.() === true) characterSave = null;
      }
      catch (error) { this.releasePendingName(); this.failLogin(8, "The login server is busy."); return; }
      // The alt enters with the capitals its save was made with, not the typed ones (PlayerSave
      // writes the entered name back as the display name).
      const altSaved = String(characterSave?.getDisplayName?.() ?? "");
      if (altSaved && Accounts.key(altSaved) === Accounts.key(username)) username = altSaved;
    }
    const pending: PendingLogin = {
      username, credentialName: primaryName, isNewLoginAccount: credentials == null,
      profile, passwordHash, save: characterSave, loginTokens,
      reconnect: (flags & LOGIN_FLAG_RECONNECT) !== 0,
    };
    const savedName = String((save ?? credentials)?.getDisplayName?.() ?? "");
    let responseName = savedName && Accounts.key(savedName) === Accounts.key(primaryName) ? savedName : primaryName;
    if (Accounts.key(pending.username) === Accounts.key(primaryName)) pending.username = responseName;
    try {
      responseName = this.loginExtension?.authenticated?.(pending, { typedName, flags, credentials }) ?? responseName;
    } catch (error) {
      this.releasePendingName();
      this.rejectLoginExtension(error);
      return;
    }
    if (this.closed) { this.releasePendingName(); return; }
    username = pending.username;
    this.reservePendingName(pendingKey(username));
    this.pending = pending;
    this.startPendingLoginTimeout();
    this.send(encodeLoginResponse(true, -1, "", responseName, loginToken));
    // However it got in, its address is now one the account's owner used (LoginLimiter). A shared
    // one never is: anyone can reach it, so the per-account limit keeps counting there.
    if (!sharedAddress) LoginLimiter.loggedIn(limitAddress, accountKey);
    try { this.loginExtension?.accepted?.(pending); }
    catch (error) { this.cleanup("login_extension_error"); this.channel.close(1011, "Login extension failed"); }
    console.info(`[login] accepted ${username} from ${this.channel.remoteAddress}`);
  }

  private enterWorld(clientType: number = 0, capabilities: number = 0): void {
    if (!this.pending || this.player) return;
    this.clearPendingLoginTimeout();
    if (this.closed) {
      this.releasePendingName();
      return;
    }
    if (this.refusedByShutdown()) return;
    const pending = this.pending;
    if (PlayerPunishment.banned(pending.username)) {
      this.releasePendingName();
      this.failLogin(4, "Your account has been disabled.");
      return;
    }
    // A banned primary bans the account, also when the ban lands after login.
    let primaryBanned: boolean;
    try {
      primaryBanned = isBanned(pending.credentialName);
    } catch (error) {
      console.error(`[login] failed to read the account of ${pending.credentialName}`, error);
      this.releasePendingName();
      this.failLogin(8, "The login server is busy.");
      return;
    }
    if (primaryBanned) {
      this.releasePendingName();
      this.failLogin(4, "Your account has been disabled.");
      return;
    }
    if (GameConstants.PLAYER_PERSISTENCE.heldFromLogin?.(pending.username, pending.profile, { log: true })) {
      this.releasePendingName();
      this.failLogin(BEING_RESTORED, BEING_RESTORED_MESSAGE);
      return;
    }
    if (GameConstants.PLAYER_PERSISTENCE.passwordChangedSince?.(pending.credentialName, this.offlineWriteMark) === true) {
      // This login was made with the password from before, and entering would write that one back.
      this.releasePendingName();
      this.failLogin(3, "Invalid username or password.");
      return;
    }
    if (pending.save && GameConstants.PLAYER_PERSISTENCE.writtenOfflineSince?.(pending.username, this.offlineWriteMark) === true) {
      // Written offline (updateOffline) after the login read it: that write is kept, not overwritten by the next save.
      try {
        const fresh = GameConstants.PLAYER_PERSISTENCE.load(pending.username, pending.profile);
        if (fresh?.isUnmade?.() === true) {
          pending.save = null;
          // As at the password check: an unmade save's remembered logins go across.
          pending.loginTokens ??= readLoginTokens(fresh.attributes?.[LOGIN_TOKENS_ATTRIBUTE], Date.now());
        } else if (fresh) {
          pending.save = fresh;
        }
      } catch (error) {
        console.error(`[login] failed to reload ${pending.username}`, error);
        this.releasePendingName();
        this.failLogin(8, "The login server is busy.");
        return;
      }
    }
    const session = new PlayerSession(this.channel);
    session.setTurnPacketProcessor(
      () => this.processTurnPackets(), () => this.hasTurnInput(), () => this.lastQueuedWorldClick(), () => this.holdsWorldClick(),
    );
    const player = new Player(session, GameConstants.DEFAULT_LOCATION.clone());
    session.setPlayer(player);
    player.setUsername(pending.username);
    try {
      player.setDisplayName(DisplayNames.nameOf(pending.username));
    } catch (error) {
      console.error(`[login] failed to read the display name of ${pending.username}`, error);
    }
    player.setProfile(pending.profile);
    // Friends and ignore lists hold a name without its extra spaces, which a stored name can have.
    player.setLongUsername(Misc.stringToLongBigInt(Misc.formatDisplayName(pending.username)));
    player.setHostAddress(this.channel.remoteAddress);
    // Transient (not persisted) so a mobile login never overwrites the layout
    // saved from a desktop session; resolveGameframeRoot reads it at boot.
    if (clientType === 1) player.setAttribute(MOBILE_CLIENT_ATTRIBUTE, true);
    if (capabilities & HANDSHAKE_CAPABILITY_NATIVE_CLIENT) player.setAttribute(NATIVE_CLIENT_ATTRIBUTE, true);
    if (capabilities & HANDSHAKE_CAPABILITY_SEARCH_HIDE_PARAM) player.setAttribute(SEARCH_HIDE_PARAM_ATTRIBUTE, true);
    if (pending.save) pending.save.applyToPlayer(player);
    else PlayerSave.applyAttributeDefaults(player);
    if (isConfiguredDeveloperUsername(player.getUsername())) player.setRights(PlayerRights.DEVELOPER);
    player.setPasswordHashWithSalt(pending.passwordHash);
    // Remembered logins live on the primary; a non-primary's were saved there at login.
    if (pending.loginTokens && (Accounts.key(pending.credentialName) === Accounts.key(pending.username))) {
      player.setAttribute(LOGIN_TOKENS_ATTRIBUTE, pending.loginTokens);
    }
    player.setLastKnownRegion(player.getLocation().clone());
    player.getUpdateFlag().flag(Flag.APPEARANCE);

    if (!World.getPlayers().add(player)) {
      this.releasePendingName();
      this.failLogin(2, "This world is full.");
      this.channel.close(1013, "world full");
      return;
    }
    this.player = player;
    this.startIdleCheck();
    CONNECTIONS.set(player, this);
    this.releasePendingName();
    try { this.loginExtension?.entered?.(pending); }
    catch (error) { console.warn(`[login] post-entry extension failed for ${pending.username}`, error); }
    // Back aboard a boat they logged out on at sea.
    Sailing.onLogin(player);
    World.refreshActiveRegions();
    PluginManager.emitPlayerLogin({
      player,
      username: player.getUsername(),
      isNewAccount: pending.save == null,
      accountName: pending.credentialName,
      isNewLoginAccount: pending.isNewLoginAccount,
      profile: pending.profile,
      reconnect: pending.reconnect === true,
    });
    this.sendPlayerBootstrap();
  }

  /** What a client is told it looks like; the builder is shared with the recorder. */
  readonly getPlayerAppearance = playerAppearance;

  private sendPlayerBootstrap(): void {
    const player = this.player!;
    for (const packet of loginFrames(player)) this.send(packet);
    player.getPacketSender().forgetClosedSubInterfaces();
    player.getPacketSender()
      // Publish the saved spellbook before the remaining login state.
      .sendTabInterface(6, player.getSpellbook().getInterfaceId())
      // Cache script 828 sets varc 103 (account is a member), which the GE, collection box
      // and membership panels read; everyone on a members world is a member.
      .sendInterfaceScript(828, [isMembersWorld() ? 1 : 0])
      .sendItemContainer(player.getInventory(), 3214)
      // Worn equipment: the browser reads it from appearance; the official client (native
      // attribute) gets inventory 94 itself, quantities included.
      .sendItemContainer(player.getEquipment(), Equipment.INVENTORY_INTERFACE_ID)
      .sendSkillsSnapshot()
      .sendRunEnergy();
    player.getQuickPrayers().sync();
    // Finalize plugin state after the gameframe mounts, even with the welcome screen open.
    PluginManager.emitCustomEvent("player:bootstrap-complete", { player, username: player.getUsername() });
  }

  private walk(x: number, y: number, modifierFlags: number, forceRun = false): void {
    const player = this.player;
    if (!player) return;
    // At a boat's helm a click sets the heading (the client normally sends SET_HEADING).
    if (BoatManager.steerToward(player, x, y)) return;
    player.getCombat().reset();
    const runOverride = forceRun ? true : clickRunOverride(player, modifierFlags);
    // MovementQueue owns the destination flag and de-duplicates it; sending it
    // here as well double-posts the marker on every walk click.
    player.getMovementQueue().requestWalk(
      new Location(x, y, player.getLocation().getZ()),
      runOverride
    );
  }

  /**
   * Whether this click is a player action that closes an open chat before it runs (live:
   * trigger_ondialogabort on the action's tick). Inventory and worn options other than Examine
   * (op10), prayers, the quick-prayer toggles and emotes. Spell casts close once cast (see
   * widget_action); the run toggle arrives as varp 173. Tab stones, orbs that only change the
   * client's view and side-panel settings leave the chat open, as live does.
   */
  private closesChatBeforeAction(packet: { groupId: number; childId: number; buttonNum: number; slot?: number; itemId?: number },
    equipmentSlot: number): boolean {
    const player = this.player!;
    if ((player.getPacketSender?.()?.getChatboxGroupId?.() ?? -1) < 0) return false;
    if (player.isTeleportingReturn()) return false;
    if (packet.groupId === MAIN_INVENTORY_GROUP_ID) {
      return packet.buttonNum !== 10 && packet.slot != null && packet.itemId != null &&
        player.getInventory().getItems()[packet.slot]?.getId() === packet.itemId;
    }
    if ((packet.groupId === WORN_ITEMS_GROUP_ID || packet.groupId === EQUIPMENT_STATS_GROUP_ID) && equipmentSlot >= 0) {
      return packet.buttonNum !== 10 && player.getStatus() !== PlayerStatus.TRADING &&
        (player.getEquipment().getItems()[equipmentSlot]?.getId?.() ?? -1) > 0;
    }
    if (packet.groupId === PRAYER_BOOK_GROUP_ID && PrayerHandler.prayerIdForChild(packet.childId, player) !== null) return true;
    if (QuickPrayers.isToggleClick(packet.groupId, packet.childId, packet.buttonNum)) return true;
    return packet.groupId === EMOTES_GROUP_ID && packet.childId === EMOTE_CONTENTS_CHILD;
  }

  private inventoryAction(packet: Extract<ReturnType<typeof decodeClientPackets>[number], { type: "inventory_action" }>): void {
    const player = this.player!;
    const item = player.getInventory().getItems()[packet.slot];
    if (!item || item.getId() !== packet.itemId) return;
    const option = packet.option?.toLowerCase() ?? "";
    const optionIndex = option && option !== "examine"
      ? (CacheDefinitions.getItem(packet.itemId)?.inventoryActions ?? [])
          .findIndex((action) => action?.toLowerCase() === option) + 1
      : packet.optionIndex;
    // Quest greegrees have equipment slots but no cache Wield action.
    if (/^(wield|wear|equip|hold)$/.test(option)
      && ItemDefinition.forId(packet.itemId).getEquipmentType().getSlot() >= 0) {
      // As the left-click route refuses (ItemActionPacketListener): no gear swap mid-teleport or while dead.
      if (player.isTeleportingReturn() || player.getHitpoints() <= 0) return;
      // Inventory item actions clear the current interaction before equip checks, the
      // attack included: a gear change mid-fight drops the target, and only the arrow a
      // ranged weapon already fired still lands (docs/weapon-switching.md).
      player.clearPendingAction();
      EquipPacketListener.equip(player, packet.itemId, packet.slot, 3214);
      return;
    }
    if (optionIndex === 0) return;
    if (ItemActionPacketListener.isDropOption(option, optionIndex)) {
      if (!ItemActionPacketListener.handleAction(player, packet.widgetId, packet.itemId, packet.slot, optionIndex ?? 5, packet.option)) {
        DropItemPacketListener.drop(player, packet.itemId, 3214, packet.slot);
      }
    } else if (option === "examine") {
      examineItem(player, packet.itemId, item.getAmount());
    } else {
      ItemActionPacketListener.handleAction(player, packet.widgetId, packet.itemId, packet.slot, optionIndex ?? 1, packet.option);
    }
  }

  private resolveClientCombatSpellId(spellWidget: number, spellChild: number, spellItemId: number): number {
    for (const id of [spellChild, spellWidget & 0xffff, spellItemId]) {
      const spell = CombatSpells.getCombatSpell(id);
      if (spell) return spell.spellId();
    }
    try {
      const widgetId = ((spellWidget >>> 16) << 16) | (spellChild & 0xffff);
      const name = CacheDefinitions.getSpellName(spellWidget, spellItemId) ??
        CacheDefinitions.getSpellName(widgetId, spellItemId);
      const spell = name ? CombatSpells.getCombatSpellByName(name) : null;
      if (spell) return spell.spellId();
      return MAGIC_ITEMS.resolveSpellId(name);
    } catch {
      // Invalid cache-backed selections are rejected by the combat listener.
    }
    return -1;
  }

  private emitSpellCast(packet: { widgetId: number; groupId: number; childId: number; itemId?: number; buttonNum?: number; opId?: number }): boolean {
    const spellName = this.resolveSpellName(packet.widgetId, packet.groupId, packet.childId, packet.itemId);
    return spellName !== undefined && PluginManager.emitSpellCast({
      player: this.player, spellName, spellWidget: packet.widgetId, spellItemId: packet.itemId ?? -1,
      opId: packet.buttonNum ?? packet.opId ?? 1, handled: false,
    });
  }

  private resolveSpellName(widgetId: number, groupId: number, childId: number, itemId?: number): string | undefined {
    if (!CacheDefinitions.isSpellWidgetGroup(groupId)) return undefined;
    const packed = (groupId << 16) | (childId & 0xffff);
    return CacheDefinitions.getSpellName(widgetId, itemId ?? -1) ??
      CacheDefinitions.getSpellName(packed, itemId ?? -1) ??
      CacheDefinitions.getSpellName(childId, itemId ?? -1);
  }

  /** The size of the ground stack being examined: the one the click names, else one the player sees on that tile. */
  private examinedGroundStackAmount(packet: { itemId: number; x: number; y: number; stackId?: number }): number {
    const player = this.player!;
    const z = player.getLocation().getZ();
    const stack = packet.stackId != null
      ? ItemOnGroundManager.getGroundItemById(packet.stackId, player)
      : World.getItems().find((ground) => ground.getItem().getId() === packet.itemId
        && ground.getPosition().getX() === packet.x && ground.getPosition().getY() === packet.y
        && ground.getPosition().getZ() === z && ItemOnGroundManager.canSee(player, ground));
    return stack && stack.getItem().getId() === packet.itemId ? stack.getItem().getAmount() : 1;
  }

  private groundItemAction(packet: Extract<ReturnType<typeof decodeClientPackets>[number], { type: "ground_item_action" }>): void {
    const player = this.player!;
    const option = packet.option?.toLowerCase() ?? "";
    const actions = CacheDefinitions.getItem(packet.itemId)?.groundActions ?? [];
    if (option === "examine") {
      examineItem(player, packet.itemId, this.examinedGroundStackAmount(packet));
      return;
    }
    if (option === "take") {
      PickupItemPacketListener.pickup(player, packet.itemId, packet.x, packet.y, packet.stackId);
      return;
    }

    if (option) {
      const namedIndex = actions.findIndex((action) => action?.toLowerCase() === option);
      if (namedIndex < 0) return;
      // The name must match the cache, and a supplied op number must agree with it.
      const index = packet.optionIndex ?? namedIndex + 1;
      if (index !== namedIndex + 1) return;
      SecondGroundItemOptionPacketListener.interact(
        player, packet.itemId, packet.x, packet.y, index, packet.stackId
      );
    } else {
      const index = packet.optionIndex ?? 3;
      const action = actions[index - 1];
      if (action?.toLowerCase() === "take" || (index === 3 && !action)) {
        PickupItemPacketListener.pickup(player, packet.itemId, packet.x, packet.y, packet.stackId);
        return;
      }
      if (!action) return;
      SecondGroundItemOptionPacketListener.interact(
        player, packet.itemId, packet.x, packet.y, index, packet.stackId
      );
    }
  }

  private tradeAction(packet: Extract<ReturnType<typeof decodeClientPackets>[number], { type: "trade_action" }>): void {
    const player = this.player!;
    const trading = player.getTrading();
    if (packet.action === "accept" || packet.action === "confirm_accept") {
      trading.acceptTrade();
    } else if (packet.action === "decline" || packet.action === "confirm_decline") {
      trading.closeTrade();
    } else if (packet.itemId != null && packet.quantity > 0) {
      const offer = packet.action === "offer";
      trading.handleItem(
        packet.itemId, packet.quantity, packet.slot,
        offer ? player.getInventory() : trading.getContainer(),
        offer ? trading.getContainer() : player.getInventory()
      );
    }
  }

  /**
   * Writes the account's remembered logins before answering, so a swapped token is on disk
   * even if the player never finishes logging in. The live player's copy follows in enterWorld.
   */
  private async saveLoginTokens(username: string, profile: PlayerProfile, save: any, entries: LoginTokenEntry[]): Promise<void> {
    if (!save) return;
    save.attributes = { ...(save.attributes ?? {}), [LOGIN_TOKENS_ATTRIBUTE]: entries };
    try {
      await GameConstants.PLAYER_PERSISTENCE.updateOffline(username, (stored) => {
        stored.attributes = { ...(stored.attributes ?? {}), [LOGIN_TOKENS_ATTRIBUTE]: entries };
      }, "login-token", profile);
    } catch (error) {
      console.warn(`[login] could not save login tokens for ${username}`, error);
    }
  }

  /** Nobody enters a world that is shutting down: the login is answered and its name freed. */
  private refusedByShutdown(): boolean {
    if (!Server.isShuttingDown()) return false;
    this.pending = undefined;
    this.releasePendingName();
    this.failLogin(SERVER_UPDATING, SERVER_UPDATING_MESSAGE);
    return true;
  }

  /** The password hash in a recovery file of one of these names, on any profile: "" when there is a file but no hash to read, null without a file. */
  private heldPassword(names: string[], profile: PlayerProfile): string | null {
    const found = [profile, ...otherProfiles(profile)]
      .flatMap((each) => names.map((name) => GameConstants.PLAYER_PERSISTENCE.heldPassword?.(name, each) ?? null))
      .filter((hash) => hash !== null);
    return found.find((hash) => hash !== "") ?? found[0] ?? null;
  }

  /**
   * After the password: refuses a login that could only enter a character with an unused recovery file
   * (PlayerPersistence.heldFromLogin), or a banned one. With the picker any character of the account may be chosen; without it, the typed one.
   */
  private refusedByRecovery(typedName: string, accountNames: string[], flags: number, profile: PlayerProfile): boolean {
    const persistence = GameConstants.PLAYER_PERSISTENCE;
    const names = this.loginExtension && (flags & LOGIN_FLAG_CHARACTER_SELECT) !== 0 ? accountNames : [typedName];
    const held = names.filter((name) => persistence.heldFromLogin?.(name, profile));
    if (held.length === 0 || !names.every((name) => held.includes(name) || isBanned(name))) return false;
    persistence.heldFromLogin(held.includes(typedName) ? typedName : held[0], profile, { log: true });
    this.endSession(false);
    this.releasePendingName();
    this.failLogin(BEING_RESTORED, BEING_RESTORED_MESSAGE);
    return true;
  }

  private failLogin(code: number, message: string): void {
    this.loginFailure = message;
    this.send(encodeLoginResponse(false, code, message));
  }

  private send(packet: Buffer): void {
    if (this.player) {
      this.player.getSession().sendClientPacket(packet);
    } else if (this.channel.isOpen()) {
      this.channel.send(packet);
    }
  }

  private releasePendingName(): void {
    for (const name of this.reservedNames) ClientConnection.pendingNames.delete(name);
    this.reservedNames = [];
    this.pending = undefined;
  }

  private reservePendingName(key: string): void {
    if (this.reservedNames.includes(key)) return;
    ClientConnection.pendingNames.add(key);
    this.reservedNames.push(key);
  }

  /** Closes a connection whose login hasn't reached the handshake in PENDING_LOGIN_TIMEOUT_MS. */
  private startPendingLoginTimeout(): void {
    this.clearPendingLoginTimeout();
    if (this.closed) return;
    this.pendingLoginTimeout = setTimeout(() => {
      this.pendingLoginTimeout = undefined;
      if (this.player || !this.pending) return;
      this.cleanup("pending_login_timeout");
      try {
        this.channel.close(1001, "login timeout");
      } catch {}
    }, ClientConnection.PENDING_LOGIN_TIMEOUT_MS);
    this.pendingLoginTimeout.unref?.();
  }

  private clearPendingLoginTimeout(): void {
    if (this.pendingLoginTimeout) clearTimeout(this.pendingLoginTimeout);
    this.pendingLoginTimeout = undefined;
  }

  /**
   * Drops the logged-in connection once a client that pings goes quiet (IDLE_TIMEOUT_MS). A check that comes late
   * itself means the server stood still: what the client sent meanwhile isn't read yet, so its wait starts again.
   */
  private startIdleCheck(): void {
    if (this.closed) return;
    let checkedAt = Date.now();
    this.idleCheck = setInterval(() => {
      const now = Date.now();
      const late = now - checkedAt >= 2 * ClientConnection.IDLE_CHECK_MS;
      checkedAt = now;
      if (late) this.lastFrameAt = now;
      if (!this.sendsKeepalive || now - this.lastFrameAt < ClientConnection.IDLE_TIMEOUT_MS) return;
      this.cleanup("idle_timeout");
      try {
        this.channel.close(1001, "idle timeout");
      } catch {}
    }, ClientConnection.IDLE_CHECK_MS);
    this.idleCheck.unref?.();
  }

  private endSession(loggedOut: boolean): void {
    if (this.session) SessionTokens.disconnected(this.session.account, this.session.entry, loggedOut, Date.now());
    this.session = undefined;
  }

  private cleanup(source: string): void {
    if (this.closed) return;
    this.releasePlayerControl();
    this.closed = true;
    this.stalledInput = null;
    if (this.idleCheck) clearInterval(this.idleCheck);
    this.clearPendingLoginTimeout();
    this.releasePendingName();
    this.endSession(this.player?.getDisconnectSource() === "logout");
    // A player who has already left was saved as they left.
    if (!this.player || this.player.hasLeftWorld?.()) return;
    // The disconnect hooks fire when the player leaves the world, which a player in
    // combat does only when it ends (World's removal queue).
    this.player.setDisconnectSource(source);
    if (!World.getRemovePlayerQueue().includes(this.player)) {
      World.getRemovePlayerQueue().push(this.player);
    }
    try {
      this.player.getTrading().closeTrade();
    } catch (error) {
      console.error("[network] disconnect trade cleanup failed", error);
    }
    try {
      GameConstants.PLAYER_PERSISTENCE.requestSave(this.player, "disconnect");
    } catch (error) {
      console.error("[network] disconnect save request failed", error);
    }
  }
}
import { DialogueOption } from "../game/model/dialogues/DialogueOption";
