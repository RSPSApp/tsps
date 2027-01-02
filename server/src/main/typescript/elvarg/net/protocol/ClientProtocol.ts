import { BitWriter } from "./BitWriter";
import { SIDE_TAB_STONE_CHILDREN } from "./SideTabStones";
import { CLIENT_PACKET_LENGTHS as CLIENT_PACKET_LENGTHS, ClientPacketId as HighClientPacket } from "./ClientPackets";
import { CLIENT_PACKET_LENGTHS as NATIVE_CLIENT_PACKET_LENGTHS, ClientPacketId as NativeClientPacket } from "./NativeClientPackets";
import { SERVER_PACKET_LENGTHS, ServerPacketId } from "./ServerPackets";
import { EntityInteractionMode, INTERACTION_WORLD_DEFAULT, TileInteractionMode } from "./InteractionMode";
import { deflateSync } from "zlib";
import { type LocMergePayload, validateLocMerge } from "./LocMerge";
import { cp1252, fromCp1252 } from "../../util/ClientText";

export const enum ClientPacket {
  NPC_OPTION_2 = 12,
  MOVE_GAMECLICK = 16,
  OBJECT_OPTION_2 = 28,
  NPC_OPTION_3 = 34,
  OBJECT_OPTION_4 = 38,
  OBJECT_OPTION_3 = 42,
  OBJECT_OPTION_5 = 51,
  NPC_OPTION_5 = 57,
  NPC_OPTION_4 = 70,
  NPC_OPTION_1 = 76,
  OBJECT_OPTION_1 = 96,
  CHAT = 190,
  HELLO = 200,
  PING = 201,
  HANDSHAKE = 202,
  LOGOUT = 203,
  LOGIN = 204,
  LOGIN_FORGET = 207,
  CHARACTER_SELECT = 206,
  CHARACTER_CREATE = 208,
  CHARACTER_DELETE = 209,
  FACE = 211,
  MOVEMENT_INPUT = 215,
  LOC_INTERACT = 231,
}

export const enum ServerPacket {
  WELCOME = 0,
  TICK = 1,
  HANDSHAKE = 2,
  LOGIN_RESPONSE = 3,
  LOGOUT_RESPONSE = 4,
  CHARACTER_LIST = 7,
  CHARACTER_RESULT = 8,
  PLAYER_SYNC = 20,
  NPC_INFO = 21,
  ANIM = 22,
  WIDGET_SET_ROOT = 102,
  WIDGET_OPEN_SUB = 103,
  WIDGET_RUN_SCRIPT = 110,
  SOUND = 131,
  PLAY_JINGLE = 132,
  PLAY_SONG = 133,
  RUN_CLIENT_SCRIPT = 170,
}

/** Rev 241 worn-obj retextures, indexed by wearpos (cape 1, weapon 3). */
export type AppearanceCustomisation = {
  wearpos: number;
  textures: Array<[number, number]>;
};

export type PlayerAppearance = {
  gender: number;
  hidden?: boolean;
  pronouns?: number;
  colors: number[];
  kits: number[];
  equip: number[];
  /** An item in the beard's place (wire slot 11), or -1 for the beard's own kit. */
  jawItem?: number;
  npcTransformationId?: number;
  equipQty?: number[];
  customisations?: AppearanceCustomisation[];
  headIcons?: { skull: number; prayer: number };
};

export type Tile = { x: number; y: number; level: number };

export type HitsplatView = { type: number; damage: number; delay?: number };
/** An actor's headbar: its HP and, when not the default (config 0, 30 wide), which bar. */
export type HealthView = { current: number; max: number; bar?: { id: number; width: number } };
/**
 * A headbar other than the hitpoints one (a charge bar, a shield): `fill` to `endFill` (in the
 * bar definition's width) over `duration` client cycles, starting `delay` cycles from now; or
 * `remove` to take it away.
 */
export type HeadbarView = { id: number; fill?: number; endFill?: number; duration?: number; delay?: number; remove?: boolean };
export type AnimationView = { id: number; delay: number };
/** A spotanim on an actor, in one of its slots (0 unless the actor shows several at once). */
export type GraphicView = { id: number; height: number; delay: number; slot?: number };
export type ForcedMovementView = {
  startDeltaX: number;
  startDeltaY: number;
  endDeltaX: number;
  endDeltaY: number;
  startCycleOffset: number;
  endCycleOffset: number;
  direction: number;
};

export type ActorUpdateView = {
  forcedChat?: string;
  interactionIndex?: number;
  animation?: AnimationView;
  graphics?: GraphicView[];
  hits?: HitsplatView[];
  health?: HealthView;
  /** NPCs only: headbars besides the hitpoints one, sent with the hit block. */
  bars?: HeadbarView[];
};

export type PlayerView = Tile & ActorUpdateView & {
  index: number;
  appearance: Buffer;
  movementType?: 1 | 2;
  /** One-update traversal override; independent of movement geometry and cached speed. */
  temporaryMovementType?: 1 | 2;
  resetPath?: boolean;
  appearanceDirty?: boolean;
  faceDirection?: number;
  forcedMovement?: ForcedMovementView;
  forcedMovementEnd?: Tile;
  /** OSRS tinting: an HSL tint over client cycles; hue/saturation/lightness -1 keep the model's own. */
  tint?: { startCycle: number; endCycle: number; hue: number; saturation: number; lightness: number; weight: number };
  /** The world entity (boat) whose deck the player stands on; the coordinates are deck coordinates. */
  worldView?: number;
  finePosition?: FinePositionView;
};

export type FinePositionView = {
  index: number; seq: number; x: number; y: number; rotation: number; level: number;
  active: boolean; moving: boolean; running: boolean; blocked?: boolean; snap?: boolean;
};

function finePositionPayload(position: FinePositionView): Buffer {
  const out = Buffer.alloc(18);
  out.writeUInt16BE(position.index, 0);
  out.writeInt32BE(position.seq | 0, 2);
  out.writeUInt32BE(Math.round(position.x * 256), 6);
  out.writeUInt32BE(Math.round(position.y * 256), 10);
  out.writeUInt16BE(position.rotation & 2047, 14);
  out[16] = position.level & 3;
  out[17] = Number(position.active) | (Number(position.moving) << 1) | (Number(position.running) << 2)
    | (Number(!!position.blocked) << 3) | (Number(!!position.snap) << 4);
  return out;
}

export function encodeFinePosition(position: FinePositionView): Buffer {
  return encodeServerPacket(ServerPacketId.MOVEMENT_POSITION, finePositionPayload(position));
}

function effectInteger(name: string, value: number, min: number, max: number): number {
  if (!Number.isInteger(value) || value < min || value > max) throw new RangeError(`${name} outside ${min}..${max}`);
  return value;
}

/** A one-shot sequence for one viewer; -1 clears the NPC's current sequence. */
export function encodeNpcAnimationSpecific(index: number, id: number, delay = 0): Buffer {
  const out = Buffer.alloc(5);
  out.writeUInt16BE(effectInteger("NPC index", index, 0, 65534), 0);
  out.writeUInt16BE(effectInteger("sequence", id, -1, 65534) & 65535, 2);
  out[4] = effectInteger("sequence delay", delay, 0, 255);
  return encodeServerPacket(ServerPacketId.NPC_ANIM_SPECIFIC, out);
}

/** Actor spot effects use independent slots; -1 clears only the requested slot. */
export function encodeNpcSpotAnimationSpecific(index: number, id: number, slot = 0, height = 0, delay = 0): Buffer {
  const out = Buffer.alloc(9);
  out.writeUInt16BE(effectInteger("NPC index", index, 0, 65534), 0);
  out.writeUInt16BE(effectInteger("spotanim", id, -1, 65534) & 65535, 2);
  out[4] = effectInteger("spotanim slot", slot, 0, 255);
  out.writeUInt16BE(effectInteger("spotanim height", height, 0, 65535), 5);
  out.writeUInt16BE(effectInteger("spotanim delay", delay, 0, 65535), 7);
  return encodeServerPacket(ServerPacketId.NPC_SPOTANIM_SPECIFIC, out);
}

/** Replace one of this viewer's eight head-icon slots; -1 clears that slot. */
export function encodeNpcHeadIconSpecific(index: number, slot: number, archive: number, frame: number): Buffer {
  const out = Buffer.alloc(7);
  out.writeUInt16BE(effectInteger("NPC index", index, 0, 65534), 0);
  out[2] = effectInteger("head icon slot", slot, 0, 7);
  out.writeUInt16BE(effectInteger("head icon archive", archive, -1, 65535) & 65535, 3);
  // The native client reads the frame as a signed short; 65535 is its clear sentinel.
  out.writeUInt16BE(effectInteger("head icon frame", frame, -1, 32767) & 65535, 5);
  return encodeServerPacket(ServerPacketId.NPC_HEADICON_SPECIFIC, out);
}

export type PlayerSyncState = {
  flags: Uint8Array;
  active: Uint16Array;
  activeCount: number;
  empty: Uint16Array;
  emptyCount: number;
  regions: Int32Array;
  lastTiles: Map<number, Tile>;
  movementTypes: Map<number, 1 | 2>;
  interactionIndices: Map<number, number>;
  /** The world view (boat entity index, or -1) each known player was last sent with. */
  worldViews: Map<number, number>;
  viewPositions: Int16Array;
  movementChanged: Uint8Array;
  movementDx: Int16Array;
  movementDy: Int16Array;
  movementPlaneDelta: Uint8Array;
  nextMovementTypes: Uint8Array;
  updateBlocks: Buffer[];
};

/** NpcView.typeCustomisation: what one NPC shows in place of its type's own values. */
export type NpcTypeCustomisationView = {
  models?: number[];
  recolours?: { from: number; to: number }[];
  name?: string;
  combatLevel?: number;
  /** Shows no options at all (live's enabled ops 0): not Attack, not Talk-to; Examine stays. */
  noOps?: boolean;
  /** How big it is drawn, 1 as its type. */
  size?: number;
  /** The NPC type whose models, colours and lighting it has; animations, options and name stay its own. */
  like?: number;
};

export type NpcView = Tile & ActorUpdateView & {
  index: number;
  typeId: number;
  /** Send the interaction block even when interactionIndex matches the last one sent (Mobile.forceMobileInteraction). */
  forceInteraction?: boolean;
  /** The overhead prayer icon (an index in headicons_prayer: 0 melee, 1 ranged, 2 magic), -1 none. */
  headIcon?: number;
  /** A glide from the tile it left to where it stands (OSRS npc exact_move), relative to its tile. */
  exactMove?: ForcedMovementView;
  /** A tile to turn to once (OSRS npc face coord). */
  faceTile?: { x: number; y: number };
  /** A tile it keeps facing: sent as its face coord whenever a client adds it. */
  heldFaceTile?: { x: number; y: number };
  /** A held facing (OSRS npc face angle): instant snaps to it, else it turns at its turn speed. */
  faceAngle?: { angle: number; instant: boolean };
  /** Body-model slot overrides (OSRS npc model customisation); an empty list resets them. */
  modelCustomisation?: { slot: number; modelId: number }[];
  /** Stand / walk / turn sequence overrides (0 idle, 1 walk, 2 turn left, 3 turn right); an empty list resets them. */
  baseAnimations?: { slot: number; seqId: number }[];
  /**
   * One NPC's type, changed for every viewer (OSRS npc body customisation, name change and level
   * change): its whole model list, its recolours (an empty list clears the type's), a name and a
   * combat level. Each field is optional; an object with none resets them all.
   */
  typeCustomisation?: NpcTypeCustomisationView;
  /**
   * Which of the type's five menu options are enabled (live's npc `enabled_ops`): bit i set means
   * option i+1 is clickable, 0x1f all of them. Absent: the type's own (all on).
   */
  enabledOps?: number;
  /** A fade of its model (OSRS npc transparency): `from` (-1 its current look) to `to`, 0 opaque to 255 invisible. */
  transparency?: { startCycles: number; endCycles: number; from: number; to: number };
  /** OSRS tinting, as for players: an HSL tint over client cycles. */
  tint?: { startCycle: number; endCycle: number; hue: number; saturation: number; lightness: number; weight: number };
  /** Its walk step is sent as a crawl (half walking speed on the client). */
  crawl?: boolean;
  /** false: a move this tick is re-added without the jump flag, so clients walk it (NPC.teleportInView) or glide it (NPC.exactMove). */
  jump?: boolean;
  /** The boat/static ship this NPC stands on (its deck) rather than the main world. */
  worldView?: number;
  rotation: number;
  walkDirection: number;
  runDirection: number;
};

export type NpcSyncState = {
  indices: number[];
  lastTiles: Map<number, Tile>;
  typeIds: Map<number, number>;
  headIcons: Map<number, number>;
  interactionIndices: Map<number, number>;
  worldViews: Map<number, number>;
  enabledOps: Map<number, number>;
};

export type ProjectileView = {
  projectileId: number;
  source: Tile;
  target: Tile;
  sourceHeight: number;
  endHeight: number;
  slope: number;
  startPos: number;
  startCycleOffset: number;
  endCycleOffset: number;
  targetActor?: { kind: "player" | "npc"; index: number };
  /**
   * The actor it is fired by: the client starts it from where that actor is drawn until it
   * launches, so a caster still walking onto its tile doesn't fire from ahead of itself.
   */
  sourceActor?: { kind: "player" | "npc"; index: number };
};

export type SkillView = {
  id: number;
  xp: number;
  baseLevel: number;
  virtualLevel: number;
  boost: number;
  currentLevel: number;
};

export type GroundItemView = {
  enabledOps?: number;
  id: number;
  itemId: number;
  quantity: number;
  x: number;
  y: number;
  level: number;
  createdTick?: number;
  privateUntilTick?: number;
  expiresTick?: number;
  ownerId?: number;
  isPrivate?: boolean;
  ownership?: 0 | 1 | 2 | 3;
};

export type FriendsChatAction =
  | { action: "join"; name: string }
  | { action: "leave" }
  | { action: "kick"; name: string }
  | { action: "add_friend"; name: string }
  | { action: "remove_friend"; name: string }
  | { action: "set_friend_rank"; name: string; rank: number }
  | { action: "add_ignore"; name: string }
  | { action: "remove_ignore"; name: string };

export type FriendsChatSnapshot = {
  channel?: {
    name: string;
    owner: string;
    minKickRank: number;
    localRank: number;
    members: Array<{ name: string; world: number; rank: number }>;
  };
  friends: Array<{
    name: string;
    previousName: string;
    world: number;
    rank: number;
    isOnline: boolean;
  }>;
  ignores: Array<{ name: string; previousName: string }>;
};

export type ClientMessage =
  | { type: "plugin_message"; channel: string; data: Record<string, unknown> }
  | { type: "movement_input"; seq: number; dx: number; dy: number; rotation: number; duration: number; active: boolean; running: boolean }
  /** modifierFlags is the click's key byte (OSRS: 1 Ctrl, 2 Ctrl+Shift); run forces running. */
  | { type: "move"; worldX: number; worldY: number; modifierFlags: number; run?: boolean }
  /** On the interaction clicks below, modifierFlags is the packet's Ctrl byte (1 while Ctrl is held), left out when 0. */
  | { type: "npc_option"; index: number; clickType: number; modifierFlags?: number }
  | { type: "object_option"; id: number; x: number; y: number; clickType?: number; action?: string; subOpId?: number; modifierFlags?: number }
  | { type: "world_entity_option"; index: number; clickType: number }
  | { type: "chat"; text: string; messageType: "public" | "game" | "friends_chat"; autoChat?: boolean; style?: ChatStyle }
  | { type: "clan_chat"; clanType: number; text: string }
  | { type: "clan_channel_action"; action: "kick" | "ban" | "mute"; name: string; value: number }
  | { type: "friends_chat_action"; action: FriendsChatAction }
  | { type: "private_message"; recipient: string; text: string }
  | { type: "chat_filter"; publicMode: number; privateMode: number; tradeMode: number }
  | { type: "report_abuse"; name: string; ruleId: number; mute: boolean }
  | { type: "widget_action"; widgetId: number; groupId: number; childId: number; buttonNum?: number; opId?: number; option?: string; target?: string; slot?: number; itemId?: number; subOpId?: number; simple?: boolean }
  | { type: "widget"; action: "open" | "close"; groupId: number; modal?: boolean }
  | { type: "widget_target"; targetWidgetId: number; targetSlot: number; targetItemId: number; sourceWidgetId: number; sourceSlot: number; sourceItemId: number }
  | { type: "widget_drag"; targetItemId: number; targetWidgetId: number; sourceItemId: number; sourceSlot: number; sourceWidgetId: number; targetSlot: number }
  | { type: "set_heading"; heading: number }
  | { type: "interface_close" }
  | { type: "local_trigger"; widgetId: number; childIndex: number; itemId: number; opcodeParam: number; argsData: Buffer }
  | { type: "player_option"; index: number; option: number; modifierFlags?: number }
  | { type: "item_on_player"; targetIndex: number; itemId: number; slot: number; widgetId: number; modifierFlags?: number }
  | { type: "item_on_npc"; targetIndex: number; itemId: number; slot: number; widgetId: number; modifierFlags?: number }
  | { type: "item_on_object"; objectId: number; x: number; y: number; itemId: number; slot: number; widgetId: number; modifierFlags?: number }
  | { type: "spell_on_player"; targetIndex: number; spellWidget: number; spellChild: number; spellItemId: number; modifierFlags?: number }
  | { type: "spell_on_npc"; targetIndex: number; spellWidget: number; spellChild: number; spellItemId: number; modifierFlags?: number }
  | { type: "spell_on_object"; objectId: number; x: number; y: number; spellWidget: number; spellChild: number; spellItemId: number; modifierFlags?: number }
  | { type: "inventory_action"; slot: number; itemId: number; widgetId: number; option?: string; optionIndex?: number }
  | { type: "inventory_use_on"; slot: number; itemId: number; target: { kind: "npc" | "loc" | "ground" | "player"; id: number; x?: number; y?: number; level?: number } | { kind: "inventory"; slot: number; itemId: number } }
  | { type: "inventory_move"; from: number; to: number; widgetId?: number }
  | { type: "bank_deposit_inventory" | "bank_deposit_equipment" }
  | { type: "bank_move"; from: number; to: number; mode: "swap" | "insert"; tab?: number }
  | { type: "ground_item_action"; itemId: number; x: number; y: number; stackId?: number; option?: string; optionIndex?: number; modifierFlags?: number }
  | { type: "item_on_ground"; itemId: number; slot: number; widgetId: number; groundItemId: number; x: number; y: number; modifierFlags?: number }
  | { type: "spell_on_ground"; spellWidget: number; spellChild: number; spellItemId: number; groundItemId: number; x: number; y: number; modifierFlags?: number }
  | { type: "examine_npc"; id: number }
  | { type: "examine_object"; id: number }
  | { type: "examine_world_entity"; id: number }
  | { type: "appearance"; gender: number; kits: number[]; colors: number[] }
  | { type: "world_map_click"; x: number; y: number; level: number }
  | { type: "emote"; index: number; loop: boolean }
  | { type: "teleport"; x: number; y: number; level: number }
  | { type: "pathfind"; id: number; fromX: number; fromY: number; level: number; toX: number; toY: number; size: number }
  | { type: "interaction_stop" }
  | { type: "trade_action"; action: "offer" | "remove" | "accept" | "decline" | "confirm_accept" | "confirm_decline"; slot: number; quantity: number; itemId?: number }
  | { type: "dialogue_continue"; widgetId: number; childIndex: number }
  | { type: "dialogue_amount"; amount: number }
  | { type: "dialogue_input"; value: string }
  | { type: "item_spawner_search"; query: string }
  | { type: "varp_transmit"; varpId: number; value: number }
  | { type: "raw"; opcode: number; payload: Buffer }
  | { type: "face"; rotation?: number; x?: number; y?: number }
  | { type: "hello" }
  | { type: "ping" }
  | { type: "logout" }
  | { type: "login"; username: string; password: string; revision: number; flags: number }
  | { type: "login_forget"; username: string; token: string }
  | { type: "character_select"; name: string }
  | { type: "character_create"; name: string }
  | { type: "character_delete"; name: string; confirmName: string }
  | { type: "handshake"; name: string; clientType: number; capabilities: number };

/** An interaction click's message, with its Ctrl byte when it is set. */
function withCtrl<T extends ClientMessage>(message: T, modifierFlags: number): T {
  return modifierFlags ? { ...message, modifierFlags } : message;
}

/**
 * An item id the client writes as two unsigned bytes, with 65535 (its -1) for "no item": ids 32768-65534 are real
 * items, so the field must not be read as signed.
 */
function unsignedItemId(raw: number): number {
  return raw === 0xffff ? -1 : raw;
}

class Reader {
  private offset = 0;

  constructor(private readonly data: Buffer) {}

  public byte(): number {
    if (this.offset >= this.data.length) throw new Error("Unexpected end of packet");
    return this.data[this.offset++];
  }

  public short(): number {
    if (this.offset + 2 > this.data.length) throw new Error("Unexpected end of packet");
    const value = this.data.readUInt16BE(this.offset);
    this.offset += 2;
    return value;
  }

  public signedShort(): number {
    const value = this.short();
    return value > 0x7fff ? value - 0x10000 : value;
  }

  public shortAdd(): number {
    const low = (this.byte() - 128) & 0xff;
    return (this.byte() << 8) | low;
  }

  public shortAddLE(): number {
    const high = this.byte();
    return (high << 8) | ((this.byte() - 128) & 0xff);
  }

  public shortLE(): number {
    const low = this.byte();
    return low | (this.byte() << 8);
  }

  public byteAdd(): number {
    return (this.byte() - 128) & 0xff;
  }

  public byteSub(): number {
    return (128 - this.byte()) & 0xff;
  }

  public byteNeg(): number {
    return (-this.byte()) & 0xff;
  }

  public int(): number {
    if (this.offset + 4 > this.data.length) throw new Error("Unexpected end of packet");
    const value = this.data.readInt32BE(this.offset);
    this.offset += 4;
    return value;
  }

  public intLE(): number {
    if (this.offset + 4 > this.data.length) throw new Error("Unexpected end of packet");
    const value = this.data.readInt32LE(this.offset);
    this.offset += 4;
    return value;
  }

  public intME(): number {
    const b0 = this.byte(), b1 = this.byte(), b2 = this.byte(), b3 = this.byte();
    return (b2 << 24) | (b3 << 16) | (b0 << 8) | b1;
  }

  public intIME(): number {
    const b0 = this.byte(), b1 = this.byte(), b2 = this.byte(), b3 = this.byte();
    return (b1 << 24) | (b0 << 16) | (b3 << 8) | b2;
  }

  /** A NUL-terminated CP1252 string. */
  public string(): string {
    const end = this.data.indexOf(0, this.offset);
    if (end === -1) throw new Error("Unterminated packet string");
    const value = fromCp1252(this.data.subarray(this.offset, end));
    this.offset = end + 1;
    return value;
  }

  public bytes(length: number): Buffer {
    if (!Number.isInteger(length) || length < 0 || this.offset + length > this.data.length) {
      throw new Error("Unexpected end of packet");
    }
    const value = this.data.subarray(this.offset, this.offset + length);
    this.offset += length;
    return value;
  }

  public get remaining(): number {
    return this.data.length - this.offset;
  }
}

function clientPacketLength(opcode: number): number | undefined {
  return CLIENT_PACKET_LENGTHS[opcode as keyof typeof CLIENT_PACKET_LENGTHS]
    ?? NATIVE_CLIENT_PACKET_LENGTHS[opcode];
}

/** The CHAT packet's kind byte for public autochat (0 public, 1 game, 2 friends chat). */
const CHAT_KIND_AUTOCHAT = 3;
/** Clan chat (chat_sendclan): the clan type follows the kind byte. */
const CHAT_KIND_CLAN = 4;

export function decodeClientPackets(frame: Buffer): ClientMessage[] {
  const messages: ClientMessage[] = [];
  let offset = 0;
  while (offset < frame.length) {
    const opcode = frame[offset];
    const expected = clientPacketLength(opcode);
    if (expected === undefined) throw new Error(`Unsupported client opcode ${opcode}`);
    const header = expected === -2 ? 3 : expected === -1 ? 2 : 1;
    if (offset + header > frame.length) throw new Error(`Truncated client opcode ${opcode}`);
    const length = expected === -2
      ? frame.readUInt16BE(offset + 1)
      : expected === -1
        ? frame[offset + 1]
        : expected;
    const end = offset + header + length;
    if (end > frame.length) throw new Error(`Truncated client opcode ${opcode}`);
    messages.push(decodeClientPacket(frame.subarray(offset, end)));
    offset = end;
  }
  return messages;
}

export function decodeClientPacket(frame: Buffer): ClientMessage {
  const reader = new Reader(frame);
  const opcode = reader.byte();
  const variable = clientPacketLength(opcode);
  if (variable === undefined) throw new Error(`Unsupported client opcode ${opcode}`);
  const length = variable === -2 ? reader.short() : variable === -1 ? reader.byte() : variable;
  if (reader.remaining !== length) {
    throw new Error(`Invalid client packet length for opcode ${opcode}: expected ${length}, got ${reader.remaining}`);
  }

  switch (opcode) {
    case HighClientPacket.PLUGIN_MESSAGE:
      return { type: "plugin_message", ...decodePluginMessagePayload(reader.bytes(reader.remaining)) };
    case NativeClientPacket.IF_BUTTON: {
      const widgetId = reader.int();
      return { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, simple: true };
    }
    case NativeClientPacket.IF_BUTTON_SUB: {
      const widgetId = reader.int(), slot = reader.short(), itemId = reader.short();
      return { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: reader.byte(), subOpId: reader.byte() + 1, slot, itemId: itemId === 0xffff ? -1 : itemId };
    }
    case NativeClientPacket.IF_BUTTONT:
      return {
        type: "widget_target",
        targetWidgetId: reader.intIME(), targetSlot: reader.shortAddLE(),
        sourceWidgetId: reader.intLE(), sourceSlot: reader.shortLE(),
        sourceItemId: unsignedItemId(reader.short()), targetItemId: reader.shortAddLE(),
      };
    case NativeClientPacket.IF_TRIGGEROPLOCAL: {
      const blockLength = reader.short();
      if (blockLength < 12 || blockLength !== reader.remaining) {
        throw new Error("Invalid IF_TRIGGEROPLOCAL payload length");
      }
      const opcodeParam = reader.intLE();
      const childRaw = reader.shortLE();
      const widgetId = reader.intLE();
      const itemRaw = reader.shortLE();
      return {
        type: "local_trigger", opcodeParam,
        childIndex: childRaw > 0x7fff ? childRaw - 0x10000 : childRaw,
        widgetId, itemId: unsignedItemId(itemRaw),
        argsData: reader.bytes(blockLength - 12),
      };
    }
    case NativeClientPacket.IF_CLOSE:
      return { type: "interface_close" };
    case NativeClientPacket.RESUME_PAUSEBUTTON:
      return { type: "dialogue_continue", childIndex: reader.shortAddLE(), widgetId: reader.int() };
    case NativeClientPacket.EXAMINE_NPC:
      return { type: "examine_npc", id: reader.shortAdd() };
    case NativeClientPacket.EXAMINE_LOC:
      return { type: "examine_object", id: reader.shortAddLE() };
    case NativeClientPacket.APPEARANCE_SET:
      return {
        type: "appearance", gender: reader.byte(),
        kits: Array.from({ length: 7 }, () => reader.signedShort()),
        colors: Array.from({ length: 5 }, () => reader.byte()),
      };
    case NativeClientPacket.WORLD_MAP_CLICK: {
      const packed = reader.intIME() >>> 0;
      return { type: "world_map_click", level: packed >>> 28, x: (packed >>> 14) & 0x3fff, y: packed & 0x3fff };
    }
    case NativeClientPacket.OPPLAYER1: {
      const modifierFlags = reader.byteSub();
      return withCtrl({ type: "player_option", index: reader.short(), option: 1 }, modifierFlags);
    }
    case NativeClientPacket.OPPLAYER2: {
      const modifierFlags = reader.byte();
      return withCtrl({ type: "player_option", index: reader.short(), option: 2 }, modifierFlags);
    }
    case NativeClientPacket.OPPLAYER3: {
      const modifierFlags = reader.byteSub();
      return withCtrl({ type: "player_option", index: reader.short(), option: 3 }, modifierFlags);
    }
    case NativeClientPacket.OPPLAYER4: {
      const index = reader.short();
      return withCtrl({ type: "player_option", index, option: 4 }, reader.byteNeg());
    }
    case NativeClientPacket.OPPLAYER5: {
      const index = reader.shortAddLE();
      return withCtrl({ type: "player_option", index, option: 5 }, reader.byteSub());
    }
    case NativeClientPacket.OPPLAYER6: {
      const index = reader.short();
      return withCtrl({ type: "player_option", index, option: 6 }, reader.byteNeg());
    }
    case NativeClientPacket.OPPLAYER7: {
      const index = reader.shortAdd();
      return withCtrl({ type: "player_option", index, option: 7 }, reader.byteSub());
    }
    case NativeClientPacket.OPPLAYER8: {
      const modifierFlags = reader.byte();
      return withCtrl({ type: "player_option", index: reader.shortAdd(), option: 8 }, modifierFlags);
    }
    case NativeClientPacket.OPPLAYER_U: {
      const targetIndex = reader.shortAddLE();
      const itemId = reader.shortAddLE();
      const slot = reader.shortAdd();
      const widgetId = reader.int();
      const modifierFlags = reader.byteAdd();
      return withCtrl({ type: "item_on_player", targetIndex, itemId, slot, widgetId }, modifierFlags);
    }
    case NativeClientPacket.OPPLAYER_T: {
      const modifierFlags = reader.byteNeg();
      return withCtrl({
        type: "spell_on_player",
        spellItemId: reader.shortLE(),
        spellChild: reader.shortLE(),
        spellWidget: reader.intIME(),
        targetIndex: reader.shortLE(),
      }, modifierFlags);
    }
    case NativeClientPacket.OPNPC_T: {
      const targetIndex = reader.short();
      const spellWidget = reader.intLE();
      const spellChild = reader.short();
      const spellItemId = reader.shortAdd();
      const modifierFlags = reader.byteAdd();
      return withCtrl({ type: "spell_on_npc", targetIndex, spellWidget, spellChild, spellItemId }, modifierFlags);
    }
    case NativeClientPacket.OPNPC_U: {
      const slot = reader.shortAddLE();
      const modifierFlags = reader.byte();
      const widgetId = reader.intME();
      const itemId = reader.shortLE();
      const targetIndex = reader.shortAddLE();
      return withCtrl({ type: "item_on_npc", targetIndex, itemId, slot, widgetId }, modifierFlags);
    }
    case NativeClientPacket.OPLOCU: {
      const slot = reader.shortAddLE();
      const objectId = reader.shortAdd();
      const widgetId = reader.intLE();
      const modifierFlags = reader.byteSub();
      const x = reader.shortLE();
      const y = reader.short();
      const itemId = reader.shortAddLE();
      return withCtrl({ type: "item_on_object", objectId, x, y, itemId, slot, widgetId }, modifierFlags);
    }
    case NativeClientPacket.OPLOC_T: {
      const y = reader.shortAddLE();
      const objectId = reader.shortAdd();
      const spellChild = reader.shortAdd();
      const spellWidget = reader.intLE();
      const x = reader.short();
      const spellItemId = reader.shortLE();
      const modifierFlags = reader.byteNeg();
      return withCtrl({ type: "spell_on_object", objectId, x, y, spellWidget, spellChild, spellItemId }, modifierFlags);
    }
    case NativeClientPacket.OPOBJ1: {
      const modifierFlags = reader.byteSub();
      return withCtrl({ type: "ground_item_action", y: reader.shortLE(), itemId: reader.shortAdd(), x: reader.shortAdd(), optionIndex: 1 }, modifierFlags);
    }
    case NativeClientPacket.OPOBJ2: {
      const x = reader.shortAdd(), y = reader.shortLE(), itemId = reader.short();
      return withCtrl({ type: "ground_item_action", itemId, x, y, optionIndex: 2 }, reader.byte());
    }
    case NativeClientPacket.OPOBJ3: {
      const itemId = reader.shortLE(), x = reader.shortAdd(), y = reader.shortAddLE();
      return withCtrl({ type: "ground_item_action", itemId, x, y, optionIndex: 3 }, reader.byteSub());
    }
    case NativeClientPacket.OPOBJ4: {
      const itemId = reader.shortAddLE(), y = reader.shortAddLE();
      const modifierFlags = reader.byteNeg();
      return withCtrl({ type: "ground_item_action", itemId, x: reader.shortAdd(), y, optionIndex: 4 }, modifierFlags);
    }
    case NativeClientPacket.OPOBJ5: {
      const itemId = reader.shortAdd(), x = reader.shortLE(), y = reader.shortLE();
      return withCtrl({ type: "ground_item_action", itemId, x, y, optionIndex: 5 }, reader.byteSub());
    }
    case NativeClientPacket.EXAMINE_OBJ:
      return { type: "ground_item_action", itemId: reader.short(), y: reader.shortLE(), x: reader.shortLE(), option: "Examine" };
    case NativeClientPacket.OPOBJ_U: {
      const groundItemId = reader.shortAddLE();
      const y = reader.shortAdd();
      const widgetId = reader.intME();
      const x = reader.shortAdd();
      const slot = reader.shortAddLE();
      const modifierFlags = reader.byteSub();
      return withCtrl({ type: "item_on_ground", groundItemId, y, widgetId, x, slot, itemId: reader.shortLE() }, modifierFlags);
    }
    case NativeClientPacket.OPLOC_T_ALT: {
      const spellWidget = reader.intLE(), spellChild = reader.shortAdd(), groundItemId = reader.shortAdd();
      const x = reader.shortAddLE(), y = reader.short();
      const modifierFlags = reader.byte();
      return withCtrl({ type: "spell_on_ground", spellWidget, spellChild, groundItemId, x, y, spellItemId: reader.shortAddLE() }, modifierFlags);
    }
    case NativeClientPacket.IF_BUTTONX: {
      // Ops 11-32 carry their op index (live OSRS: a bank item's Examine is IF_BUTTONX op=11).
      const widgetId = reader.int(), slot = reader.short(), itemId = reader.short();
      return {
        type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff,
        buttonNum: reader.byte(), slot: slot === 0xffff ? undefined : slot,
        itemId: itemId === 0xffff ? undefined : itemId,
      };
    }
    case NativeClientPacket.IF_BUTTON1:
    case NativeClientPacket.IF_BUTTON2:
    case NativeClientPacket.IF_BUTTON3:
    case NativeClientPacket.IF_BUTTON4:
    case NativeClientPacket.IF_BUTTON5:
    case NativeClientPacket.IF_BUTTON6:
    case NativeClientPacket.IF_BUTTON7:
    case NativeClientPacket.IF_BUTTON8:
    case NativeClientPacket.IF_BUTTON9:
    case NativeClientPacket.IF_BUTTON10: {
      const optionIndex = [
        NativeClientPacket.IF_BUTTON1, NativeClientPacket.IF_BUTTON2, NativeClientPacket.IF_BUTTON3,
        NativeClientPacket.IF_BUTTON4, NativeClientPacket.IF_BUTTON5, NativeClientPacket.IF_BUTTON6,
        NativeClientPacket.IF_BUTTON7, NativeClientPacket.IF_BUTTON8, NativeClientPacket.IF_BUTTON9,
        NativeClientPacket.IF_BUTTON10,
      ].indexOf(opcode) + 1;
      const widgetId = reader.int(), slot = reader.short(), itemId = reader.short();
      return {
        type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff,
        buttonNum: optionIndex, slot: slot === 0xffff ? undefined : slot,
        itemId: itemId === 0xffff ? undefined : itemId,
      };
    }
    case NativeClientPacket.SET_HEADING:
      return { type: "set_heading", heading: reader.byte() & 15 };
    case NativeClientPacket.OPWORLDENTITY1: {
      const index = reader.shortLE();
      reader.byteSub();
      return { type: "world_entity_option", index, clickType: 1 };
    }
    case NativeClientPacket.OPWORLDENTITY2: {
      const index = reader.shortAdd();
      reader.byteAdd();
      return { type: "world_entity_option", index, clickType: 2 };
    }
    case NativeClientPacket.OPWORLDENTITY3: {
      const index = reader.short();
      reader.byteNeg();
      return { type: "world_entity_option", index, clickType: 3 };
    }
    case NativeClientPacket.OPWORLDENTITY4: {
      reader.byteSub();
      return { type: "world_entity_option", index: reader.short(), clickType: 4 };
    }
    case NativeClientPacket.OPWORLDENTITY5: {
      reader.byteAdd();
      return { type: "world_entity_option", index: reader.shortLE(), clickType: 5 };
    }
    // Examine: unlike the five options it names the ship's config, not the ship (opworldentity6).
    case NativeClientPacket.OPWORLDENTITY6:
      return { type: "examine_world_entity", id: reader.shortAddLE() };
    case NativeClientPacket.IF_BUTTOND: {
      return {
        type: "widget_drag", targetItemId: reader.shortLE(), targetWidgetId: reader.intLE(),
        sourceItemId: reader.short(), sourceSlot: reader.shortAddLE(),
        sourceWidgetId: reader.intME(), targetSlot: reader.shortLE(),
      };
    }
    case ClientPacket.NPC_OPTION_1: {
      const modifierFlags = reader.byte();
      return withCtrl({ type: "npc_option", index: reader.shortAddLE(), clickType: 1 }, modifierFlags);
    }
    case ClientPacket.NPC_OPTION_2: {
      const index = reader.shortAddLE();
      return withCtrl({ type: "npc_option", index, clickType: 2 }, reader.byte());
    }
    case ClientPacket.NPC_OPTION_3: {
      const index = reader.shortAdd();
      return withCtrl({ type: "npc_option", index, clickType: 3 }, reader.byteNeg());
    }
    case ClientPacket.NPC_OPTION_4: {
      const modifierFlags = reader.byteNeg();
      return withCtrl({ type: "npc_option", index: reader.shortLE(), clickType: 4 }, modifierFlags);
    }
    case ClientPacket.NPC_OPTION_5: {
      const modifierFlags = reader.byteAdd();
      return withCtrl({ type: "npc_option", index: reader.shortLE(), clickType: 5 }, modifierFlags);
    }
    case ClientPacket.OBJECT_OPTION_1: {
      const x = reader.shortAdd();
      const y = reader.shortLE();
      const modifierFlags = reader.byteNeg();
      const id = reader.shortAddLE();
      return withCtrl({ type: "object_option", id, x, y, clickType: 1 }, modifierFlags);
    }
    case ClientPacket.OBJECT_OPTION_2: {
      const x = reader.shortAddLE();
      const y = reader.shortAddLE();
      const modifierFlags = reader.byteSub();
      return withCtrl({ type: "object_option", id: reader.short(), x, y, clickType: 2 }, modifierFlags);
    }
    case ClientPacket.OBJECT_OPTION_3: {
      const y = reader.shortLE();
      const id = reader.shortLE();
      const x = reader.shortAddLE();
      return withCtrl({ type: "object_option", id, x, y, clickType: 3 }, reader.byteSub());
    }
    case ClientPacket.OBJECT_OPTION_4: {
      const x = reader.shortAdd();
      const id = reader.shortLE();
      const y = reader.shortAdd();
      return withCtrl({ type: "object_option", id, x, y, clickType: 4 }, reader.byteNeg());
    }
    case ClientPacket.OBJECT_OPTION_5: {
      const x = reader.short();
      const modifierFlags = reader.byteAdd();
      const y = reader.shortAdd();
      return withCtrl({ type: "object_option", id: reader.shortAdd(), x, y, clickType: 5 }, modifierFlags);
    }
    case ClientPacket.MOVE_GAMECLICK: {
      const worldY = reader.shortAddLE();
      const modifierFlags = reader.byteNeg();
      const worldX = reader.shortAddLE();
      reader.shortAdd(); // target loc id; zero for walk-here
      return { type: "move", worldX, worldY, modifierFlags };
    }
    case HighClientPacket.WALK: {
      const worldX = reader.short(), worldY = reader.short(), flags = reader.byte();
      return { type: "move", worldX, worldY, modifierFlags: flags >> 1, run: (flags & 1) !== 0 };
    }
    case ClientPacket.MOVEMENT_INPUT: {
      const seq = reader.int(), dx = reader.signedShort(), dy = reader.signedShort();
      const rotation = reader.short(), duration = reader.byte(), flags = reader.byte();
      return { type: "movement_input", seq, dx, dy, rotation, duration, active: (flags & 1) !== 0, running: (flags & 2) !== 0 };
    }
    case ClientPacket.FACE: {
      const rotation = reader.byte() ? reader.short() : undefined;
      return reader.byte()
        ? { type: "face", rotation, x: reader.short(), y: reader.short() }
        : { type: "face", rotation };
    }
    case HighClientPacket.TELEPORT:
      return { type: "teleport", x: reader.short(), y: reader.short(), level: reader.byte() };
    case HighClientPacket.PATHFIND:
      return {
        type: "pathfind", id: reader.int(), fromX: reader.short(), fromY: reader.short(),
        level: reader.byte(), toX: reader.short(), toY: reader.short(), size: reader.byte() || 1,
      };
    case ClientPacket.LOC_INTERACT: {
      const id = reader.short();
      const x = reader.short();
      const y = reader.short();
      reader.byte();
      const action = reader.string() || undefined;
      const clickType = reader.byte() || undefined;
      const subOpId = reader.byte() || undefined;
      return { type: "object_option", id, x, y, clickType, action, subOpId };
    }
    case ClientPacket.CHAT: {
      // Kind 3 is public chat the client's autochat timer repeats (chat_sendpublic type 1).
      const kind = reader.byte();
      if (kind === CHAT_KIND_CLAN) {
        const clanType = (reader.byte() << 24) >> 24; // -1 is the listened guest clan
        return { type: "clan_chat", clanType, text: reader.string() };
      }
      const messageType = (["public", "game", "friends_chat"] as const)[kind] ?? "public";
      const text = reader.string();
      const style = readChatStyle(reader);
      return kind === CHAT_KIND_AUTOCHAT
        ? { type: "chat", messageType: "public", autoChat: true, text, ...(style && { style }) }
        : { type: "chat", messageType, text, ...(style && { style }) };
    }
    case HighClientPacket.CLAN_CHANNEL_ACTION: {
      const action = (["kick", "ban", "mute"] as const)[reader.byte()];
      const value = reader.byte();
      const name = reader.string();
      return action ? { type: "clan_channel_action", action, name, value } : { type: "raw", opcode, payload: frame.subarray(frame.length - length) };
    }
    case HighClientPacket.FRIENDS_CHAT_ACTION: {
      const actionCode = reader.byte();
      const name = reader.string();
      const rankByte = reader.byte();
      const rank = rankByte > 0x7f ? rankByte - 0x100 : rankByte;
      const namedActions = [
        "join",
        "leave",
        "kick",
        "add_friend",
        "remove_friend",
        "set_friend_rank",
        "add_ignore",
        "remove_ignore",
      ] as const;
      const action = namedActions[actionCode];
      if (!action) return { type: "raw", opcode, payload: frame.subarray(frame.length) };
      if (action === "leave") return { type: "friends_chat_action", action: { action } };
      if (action === "set_friend_rank") {
        return { type: "friends_chat_action", action: { action, name, rank } };
      }
      return { type: "friends_chat_action", action: { action, name } };
    }
    case HighClientPacket.PRIVATE_MESSAGE:
      return { type: "private_message", recipient: reader.string(), text: reader.string() };
    case HighClientPacket.CHAT_FILTER:
      return {
        type: "chat_filter",
        publicMode: reader.byte(),
        privateMode: reader.byte(),
        tradeMode: reader.byte(),
      };
    case HighClientPacket.REPORT_ABUSE:
      // SEND_SNAPSHOT: the reported name, the internal rule id (RSProx's table) and the mute request.
      return { type: "report_abuse", name: reader.string(), ruleId: reader.byte(), mute: reader.byte() === 1 };
    case HighClientPacket.VARP_TRANSMIT:
      return { type: "varp_transmit", varpId: reader.short(), value: reader.int() };
    case HighClientPacket.INTERACT:
      return { type: "player_option", option: reader.byte() === 0 ? 3 : 2, index: reader.short() };
    case HighClientPacket.INTERACT_STOP:
      return { type: "interaction_stop" };
    case HighClientPacket.INVENTORY_USE:
      return { type: "inventory_action", slot: reader.short(), itemId: reader.short(), widgetId: 3214, option: (reader.int(), reader.string()) };
    case HighClientPacket.INVENTORY_USE_ON: {
      const slot = reader.short(), itemId = reader.short();
      const kind = reader.byte();
      const id = reader.short();
      const hasTile = reader.byte() !== 0;
      const x = hasTile ? reader.short() : undefined;
      const y = hasTile ? reader.short() : undefined;
      const level = reader.byte();
      if (kind === 4) {
        return { type: "inventory_use_on", slot, itemId, target: { kind: "inventory", slot: reader.short(), itemId: reader.short() } };
      }
      return {
        type: "inventory_use_on", slot, itemId,
        target: { kind: (["npc", "loc", "ground", "player"] as const)[kind] ?? "npc", id, x, y, level },
      };
    }
    case HighClientPacket.INVENTORY_MOVE:
      return { type: "inventory_move", from: reader.short(), to: reader.short(), widgetId: 3214 };
    case HighClientPacket.BANK_DEPOSIT_INVENTORY:
      return { type: "bank_deposit_inventory" };
    case HighClientPacket.BANK_DEPOSIT_EQUIPMENT:
      return { type: "bank_deposit_equipment" };
    case HighClientPacket.BANK_MOVE: {
      const from = reader.short(), to = reader.short(), mode = reader.byte() === 1 ? "insert" : "swap";
      return { type: "bank_move", from, to, mode, tab: reader.byte() || undefined };
    }
    case HighClientPacket.GROUND_ITEM_ACTION: {
      const stackId = reader.int();
      const x = reader.short(), y = reader.short();
      reader.byte();
      const itemId = reader.short();
      reader.int();
      const option = reader.string() || undefined;
      return { type: "ground_item_action", itemId, x, y, stackId, option, optionIndex: reader.byte() || undefined };
    }
    case HighClientPacket.WIDGET: {
      const action = reader.byte() === 0 ? "open" : "close";
      return { type: "widget", action, groupId: reader.short(), modal: reader.byte() !== 0 || undefined };
    }
    case HighClientPacket.WIDGET_ACTION: {
      const widgetId = reader.int();
      const groupId = reader.short();
      const childId = reader.short();
      const option = reader.string() || undefined;
      const target = reader.string() || undefined;
      const opId = reader.byte() || undefined;
      const buttonNum = reader.byte() || undefined;
      reader.short();
      reader.short();
      reader.byte();
      const slot = reader.signedShort(), itemId = unsignedItemId(reader.short());
      return { type: "widget_action", widgetId, groupId, childId, opId, buttonNum, option, target, slot: slot >= 0 ? slot : undefined, itemId: itemId >= 0 ? itemId : undefined };
    }
    case HighClientPacket.IF_BUTTOND:
      return {
        type: "widget_drag", targetItemId: reader.shortLE(), targetWidgetId: reader.intLE(),
        sourceItemId: reader.short(), sourceSlot: reader.shortAddLE(), sourceWidgetId: reader.intME(),
        targetSlot: reader.shortLE(),
      };
    case HighClientPacket.EMOTE:
      return { type: "emote", index: reader.short(), loop: reader.byte() !== 0 };
    case HighClientPacket.TRADE_ACTION: {
      const action = (["offer", "remove", "accept", "decline", "confirm_accept", "confirm_decline"] as const)[reader.byte()];
      if (!action) return { type: "raw", opcode, payload: frame.subarray(frame.length) };
      const slot = reader.short(), quantity = reader.int(), itemId = unsignedItemId(reader.short());
      return { type: "trade_action", action, slot, quantity, itemId: itemId >= 0 ? itemId : undefined };
    }
    case HighClientPacket.ITEM_SPAWNER_SEARCH:
      return { type: "item_spawner_search", query: reader.string() };
    case HighClientPacket.RESUME_PAUSEBUTTON:
      return { type: "dialogue_continue", widgetId: reader.int(), childIndex: reader.short() };
    case 192:
      return { type: "dialogue_amount", amount: reader.int() };
    case 193:
    case 194:
      return { type: "dialogue_input", value: reader.string() };
    case ClientPacket.HELLO:
      reader.string();
      reader.string();
      return { type: "hello" };
    case ClientPacket.PING:
      reader.int();
      return { type: "ping" };
    case ClientPacket.LOGOUT:
      return { type: "logout" };
    case ClientPacket.LOGIN:
      return {
        type: "login",
        username: reader.string(),
        password: reader.string(),
        revision: reader.int(),
        // LOGIN_FLAG_* (net/login/LoginTokens); older clients don't send it.
        flags: reader.remaining > 0 ? reader.byte() : 0,
      };
    case ClientPacket.LOGIN_FORGET:
      return { type: "login_forget", username: reader.string(), token: reader.string() };
    case ClientPacket.CHARACTER_SELECT:
      return { type: "character_select", name: reader.string() };
    case ClientPacket.CHARACTER_CREATE:
      return { type: "character_create", name: reader.string() };
    case ClientPacket.CHARACTER_DELETE:
      return { type: "character_delete", name: reader.string(), confirmName: reader.string() };
    case ClientPacket.HANDSHAKE: {
      const name = reader.string();
      const hasAppearance = reader.byte() !== 0;
      if (hasAppearance) {
        reader.byte();
        for (let i = reader.byte(); i > 0; i--) reader.byte();
        for (let i = reader.byte(); i > 0; i--) reader.short();
        for (let i = reader.byte(); i > 0; i--) reader.short();
      }
      // Trailing client mode byte: 1 = mobile, 0 = desktop (absent on old clients).
      const clientType = reader.remaining > 0 ? reader.byte() : 0;
      // Trailing capability bits (HANDSHAKE_CAPABILITY_*), absent on old clients.
      const capabilities = reader.remaining > 0 ? reader.byte() : 0;
      return { type: "handshake", name, clientType, capabilities };
    }
    default:
      return { type: "raw", opcode, payload: frame.subarray(frame.length - length) };
  }
}

// Mirrored by client/common/network/PluginMessage.ts.
const MAX_PLUGIN_MESSAGE_BYTES = 16_384;

export function decodePluginMessagePayload(bytes: Buffer): { channel: string; data: Record<string, unknown> } {
  if (bytes.length > MAX_PLUGIN_MESSAGE_BYTES) throw new Error("Plugin message is too large");
  const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (!value || typeof value.channel !== "string" || !/^[a-z][a-z0-9:-]{0,63}$/.test(value.channel)
    || !value.data || typeof value.data !== "object" || Array.isArray(value.data)) {
    throw new Error("Invalid plugin message");
  }
  return value;
}

export function encodePluginMessage(channel: string, data: Record<string, unknown>): Buffer {
  const bytes = Buffer.from(JSON.stringify({ channel, data }), "utf8");
  decodePluginMessagePayload(bytes);
  return encodeServerPacket(ServerPacketId.PLUGIN_MESSAGE, bytes);
}

export function encodeServerPacket(opcode: ServerPacketId, payload: Buffer): Buffer {
  const expected = SERVER_PACKET_LENGTHS[opcode];
  if (expected === undefined) throw new Error(`Unsupported server opcode ${opcode}`);
  if (expected >= 0) {
    if (payload.length !== expected) {
      throw new Error(`Invalid server packet length for opcode ${opcode}: expected ${expected}, got ${payload.length}`);
    }
    return Buffer.concat([Buffer.from([opcode]), payload]);
  }
  if (expected === -1) {
    if (payload.length > 255) throw new Error(`Server packet ${opcode} exceeds byte length`);
    return Buffer.concat([Buffer.from([opcode, payload.length]), payload]);
  }
  if (payload.length > 65535) throw new Error(`Server packet ${opcode} exceeds short length`);
  return Buffer.concat([Buffer.from([opcode, payload.length >> 8, payload.length & 0xff]), payload]);
}

export function encodeContentData(
  source: string,
  datasets: Array<{ key: string; rows: unknown[] }>
): Buffer {
  const json = Buffer.from(JSON.stringify({ gamemodeId: source, datasets }));
  const compressed = deflateSync(json);
  const payload = Buffer.alloc(5 + compressed.length);
  payload[0] = 1;
  payload.writeUInt32BE(json.length, 1);
  compressed.copy(payload, 5);
  return encodeServerPacket(ServerPacketId.GAMEMODE_DATA, payload);
}

function packet(opcode: ServerPacket, payload: Buffer, lengthBytes: 0 | 1 | 2 = 1): Buffer {
  if (lengthBytes === 0) return Buffer.concat([Buffer.from([opcode]), payload]);
  if (lengthBytes === 1) {
    if (payload.length > 255) throw new Error(`client packet ${opcode} exceeds byte length`);
    return Buffer.concat([Buffer.from([opcode, payload.length]), payload]);
  }
  if (payload.length > 65535) throw new Error(`client packet ${opcode} exceeds short length`);
  return Buffer.concat([
    Buffer.from([opcode, payload.length >> 8, payload.length & 0xff]),
    payload,
  ]);
}

function string(value: string): Buffer {
  return Buffer.concat([cp1252(value), Buffer.from([0])]);
}

/** Chatbox channels a game message can go to (the cache's chat types, as rsprox names them). */
export const ChatType = {
  GAME: 0,
  /** The engine's own answers, such as "Nothing interesting happens." (rsprox `type=engine`; RuneLite ENGINE). */
  ENGINE: 4,
  /** Autochat: a phrase the sender's client repeats; the chatbox colours it as "Auto chat". */
  AUTOTYPER: 90,
  /** Autochat from a player with a mod crown. */
  MODAUTOTYPER: 91,
  /** A server broadcast ("Lethal fog will soon fill the island! ..." in Last Man Standing). */
  BROADCAST: 14,
  /** friendschatnotification: shown on the chat-channel tab as well (the Chambers of Xeric's raid messages). */
  FRIENDS_CHAT_NOTIFICATION: 11,
  /** Filtered out with "Filter: on" (the Game tab's filter). */
  SPAM: 105,
  /** A trade/duel status line ("Sending trade offer...", "Accepted trade."; rsprox `type=trade`, RuneLite TRADE). */
  TRADE: 102,
  /** An NPC's overhead line, shown as "Name: text"; the NPC's name goes in `from`. */
  NPC_SAY: 116,
  /** Spoken dialogue history, with "Name|text" in the message (rsprox `type=dialogue`). */
  DIALOGUE: 114,
  /** A message box's text, logged in the chatbox as live does when one opens (rsprox `type=mesbox`). */
  MESBOX: 115,
  /** The login greeting, "Welcome to Old School RuneScape." (rsprox `type=108`). */
  WELCOME: 108,
  /** An NPC's examine (rsprox `type=npc_examine`; RuneLite NPC_EXAMINE). */
  NPC_EXAMINE: 28,
  /** An object's examine (rsprox `type=loc_examine`; RuneLite OBJECT_EXAMINE). */
  LOC_EXAMINE: 29,
  /** A ship's examine (rsprox `type=worldentity_examine`). */
  WORLDENTITY_EXAMINE: 47,
} as const;

/**
 * Live's highlight tags (`@mes_hl_gre@...</col>`): the official client colours them by the
 * chatbox's transparency (varbit chatbox_transparency 4608), this client does not, so content
 * resolves them before sending. gre and red are from captures (GotR); ora (Hardcore Worlds' death
 * broadcasts) is UNVERIFIED: the classic orange, for both backgrounds. pur is Death Charge's
 * (rsprox_transcripts/237/04102.txt: a53fff with chatbox_transparency 1, 6800bf after it went to 0).
 */
export const CHAT_HIGHLIGHTS: Record<string, { opaque: string; transparent: string }> = {
  gre: { opaque: "06600c", transparent: "229628" },
  red: { opaque: "ef1020", transparent: "ef1020" },
  ora: { opaque: "ff9040", transparent: "ff9040" },
  pur: { opaque: "6800bf", transparent: "a53fff" },
  // Thralls' lines: ef0083 opaque (227/1000586.txt), ff289d with chatbox_transparency 1 (232/03153.txt, 227/01756.txt).
  pnk: { opaque: "ef0083", transparent: "ff289d" },
  // Live's thrall lines since revision 243 arrive as @mes_hl_mag@ (24 samples across two recordings), the official
  // client colouring the tag itself. UNVERIFIED: its own hex values are not in any capture, so the old thrall pink
  // carries over for both backgrounds.
  mag: { opaque: "ef0083", transparent: "ff289d" },
  // The quest links of the start and completion messages ("You've started a new quest: <col=..>Name</col>"): 0ab0ff on a
  // transparent chatbox, 081190 on an opaque one. The transcripts print the packet: rsprox_transcripts/227/01718.txt:192
  // `[varbit] id=chatbox_transparency (4608), old=0, new=1` at login, and that recording's Cook's Assistant links are 0ab0ff
  // (:148452, :148980); likewise 227/01723.txt:224 with :227782 (Demon Slayer start), 227/01843.txt:954 with :184949
  // (completion). 226/01694.txt, 226/01698.txt and 226/01703.txt never set 4608 and carry 081190. Over the 84 transcripts
  // holding a quest link: 133 links 081190 with 4608 unset, 85 links 0ab0ff with 4608 = 1, and 4 links 0ab0ff in a file
  // with no 4608 packet (235/03333.txt, no login varbit, so its state is unknown).
  blu: { opaque: "081190", transparent: "0ab0ff" },
};

/** `text` with each known `@mes_hl_<colour>@` tag as a `<col=...>` for that chatbox background. */
export function resolveChatHighlights(text: string, transparent = false): string {
  return String(text ?? "").replace(/@mes_hl_([a-z]+)@/g, (tag, colour: string) => {
    const highlight = CHAT_HIGHLIGHTS[colour];
    return highlight ? `<col=${transparent ? highlight.transparent : highlight.opaque}>` : tag;
  });
}

/**
 * Public chat's colour and effect, as typed with prefixes like "red:wave:" (OSRS chat colours 0-20,
 * effects 0-5). Colours 13-20 are patterns: colour - 12 colour indices follow.
 */
export interface ChatStyle {
  colour: number;
  effect: number;
  pattern?: number[];
}

const CHAT_STYLE_MAX_COLOUR = 20;
const CHAT_STYLE_MAX_EFFECT = 5;
const CHAT_STYLE_FIRST_PATTERN = 13;

/** An optional style after a chat packet's text; builds that predate it send none. */
function readChatStyle(reader: Reader): ChatStyle | undefined {
  if (reader.remaining < 2) return undefined;
  const colour = reader.byte();
  const effect = reader.byte();
  const patternLength = colour >= CHAT_STYLE_FIRST_PATTERN ? colour - CHAT_STYLE_FIRST_PATTERN + 1 : 0;
  if (colour > CHAT_STYLE_MAX_COLOUR || effect > CHAT_STYLE_MAX_EFFECT || reader.remaining < patternLength) return undefined;
  const pattern = patternLength > 0 ? Array.from(reader.bytes(patternLength)) : undefined;
  return colour === 0 && effect === 0 ? undefined : { colour, effect, pattern };
}

function chatStyleBytes(style: ChatStyle | undefined): Buffer {
  if (!style) return Buffer.alloc(0);
  return Buffer.from([style.colour & 0xff, style.effect & 0xff, ...(style.pattern ?? []).map((value) => value & 0xff)]);
}

const LEGACY_CHAT_COLOURS: Record<string, string> = {
  red: "ff0000", gre: "00ff00", blu: "0000ff", yel: "ffff00", cya: "00ffff", mag: "ff00ff",
  whi: "ffffff", bla: "000000", lre: "ff9040", dre: "800000", dbl: "000080",
  or1: "ffb000", or2: "ff7000", or3: "ff3000", gr1: "c0ff00", gr2: "80ff00", gr3: "40ff00",
};

/**
 * The name a private message shows for `player`, with the same `<img=N>` chat icons
 * public chat puts in front of the name. Live MESSAGE_PRIVATE carries that crown as
 * `chatCrownType`; MESSAGE_PRIVATE_ECHO has no crown, so the outgoing line stays the
 * recipient's name alone.
 */
export function privateMessageFrom(player: { getDisplayName?: () => string; getChatIcons?: () => readonly number[] } | null | undefined): string {
  const icons = (player?.getChatIcons?.() ?? [])
    .map((icon) => `<img=${icon}>`)
    .join("");
  return `${icons}${player?.getDisplayName?.() ?? ""}`;
}

export function encodeChatMessage(
  messageType: "game" | "public" | "private_in" | "private_out" | "channel" | "clan" | "trade" | "server",
  text: string,
  from = "",
  prefix = "",
  playerId = -1,
  chatType?: number,
  /** Public chat only: appended after the player index, for clients that colour overhead text. */
  style?: ChatStyle
): Buffer {
  const defaultTypes: Record<typeof messageType, number> = {
    game: 0,
    public: 2,
    private_in: 3,
    private_out: 6,
    channel: 9,
    clan: 7,
    trade: 4,
    server: 0,
  };
  const type = chatType ?? defaultTypes[messageType];
  // Existing server content uses legacy colours; both clients render native font markup.
  if (messageType === "game" || messageType === "server") {
    text = text.replace(/@([a-z0-9]{3})@/g, (tag, colour) =>
      LEGACY_CHAT_COLOURS[colour] ? `<col=${LEGACY_CHAT_COLOURS[colour]}>` : tag);
  }
  const id = Buffer.alloc(2);
  id.writeUInt16BE(playerId & 0xffff);
  return encodeServerPacket(ServerPacketId.CHAT_MESSAGE, Buffer.concat([
    string(text), Buffer.from([type & 0xff]), string(from), string(prefix), id, chatStyleBytes(style),
  ]));
}

export function encodeFriendsChatSnapshot(snapshot: FriendsChatSnapshot): Buffer {
  const parts: Buffer[] = [Buffer.from([snapshot.channel ? 1 : 0])];
  if (snapshot.channel) {
    const channel = snapshot.channel;
    const count = Buffer.alloc(2);
    count.writeUInt16BE(channel.members.length);
    parts.push(
      string(channel.name),
      string(channel.owner),
      Buffer.from([channel.minKickRank & 0xff, channel.localRank & 0xff]),
      count,
    );
    for (const member of channel.members) {
      const world = Buffer.alloc(2);
      world.writeUInt16BE(member.world & 0xffff);
      parts.push(string(member.name), world, Buffer.from([member.rank & 0xff]));
    }
  }

  const friendCount = Buffer.alloc(2);
  friendCount.writeUInt16BE(snapshot.friends.length);
  parts.push(friendCount);
  for (const friend of snapshot.friends) {
    const world = Buffer.alloc(2);
    world.writeUInt16BE(friend.world & 0xffff);
    parts.push(
      string(friend.name),
      string(friend.previousName),
      world,
      Buffer.from([friend.rank & 0xff, friend.isOnline ? 1 : 0]),
    );
  }

  const ignoreCount = Buffer.alloc(2);
  ignoreCount.writeUInt16BE(snapshot.ignores.length);
  parts.push(ignoreCount);
  for (const ignored of snapshot.ignores) {
    parts.push(string(ignored.name), string(ignored.previousName));
  }
  return encodeServerPacket(ServerPacketId.FRIENDS_CHAT_UPDATE, Buffer.concat(parts));
}

/** One clan's persistent state, as `ClanSettingsFull` carries it. */
export interface ClanSettingsSnapshot {
  updateNum: number;
  creationTime: number;
  name: string;
  allowGuests: boolean;
  talkRank: number;
  kickRank: number;
  ownerSlot: number;
  replacementOwnerSlot: number;
  members: { name: string; rank: number; extraInfo: number; joinRuneDay: number; muted: boolean }[];
  banned: string[];
  settings: { id: number; value: number }[];
}

/** A clan's live channel, as `ClanChannelFull` carries it. */
export interface ClanChannelSnapshot {
  key: number;
  updateNum: number;
  name: string;
  talkRank: number;
  kickRank: number;
  users: ClanChannelUser[];
}

export interface ClanChannelUser {
  name: string;
  rank: number;
  world: number;
}

export type ClanChannelDeltaEvent =
  | { type: "add"; user: ClanChannelUser }
  | { type: "delete"; index: number };

function u16(value: number): Buffer {
  const bytes = Buffer.alloc(2);
  bytes.writeUInt16BE(value & 0xffff);
  return bytes;
}

function i32(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeInt32BE(value | 0);
  return bytes;
}

function clanChannelUserBytes(user: ClanChannelUser): Buffer {
  return Buffer.concat([string(user.name), Buffer.from([user.rank & 0xff]), u16(user.world)]);
}

/** The clan type comes first; a null clan means the player has none of that type. */
export function encodeClanSettingsFull(clanType: number, clan: ClanSettingsSnapshot | null): Buffer {
  const parts: Buffer[] = [Buffer.from([clanType & 0xff, clan ? 1 : 0])];
  if (clan) {
    parts.push(
      i32(clan.updateNum),
      i32(clan.creationTime),
      string(clan.name),
      Buffer.from([clan.allowGuests ? 1 : 0, clan.talkRank & 0xff, clan.kickRank & 0xff]),
      u16(clan.ownerSlot),
      u16(clan.replacementOwnerSlot),
      u16(clan.members.length),
    );
    for (const member of clan.members) {
      parts.push(
        string(member.name),
        Buffer.from([member.rank & 0xff, member.muted ? 1 : 0]),
        i32(member.extraInfo),
        u16(member.joinRuneDay),
      );
    }
    parts.push(u16(clan.banned.length), ...clan.banned.map(string), u16(clan.settings.length));
    for (const setting of clan.settings) parts.push(u16(setting.id), i32(setting.value));
  }
  return encodeServerPacket(ServerPacketId.CLAN_SETTINGS_FULL, Buffer.concat(parts));
}

/** A null channel is `ClanChannelFull(Leave)`. */
export function encodeClanChannelFull(clanType: number, channel: ClanChannelSnapshot | null): Buffer {
  const parts: Buffer[] = [Buffer.from([clanType & 0xff, channel ? 1 : 0])];
  if (channel) {
    parts.push(
      i32(channel.key),
      i32(channel.updateNum),
      string(channel.name),
      Buffer.from([channel.talkRank & 0xff, channel.kickRank & 0xff]),
      u16(channel.users.length),
      ...channel.users.map(clanChannelUserBytes),
    );
  }
  return encodeServerPacket(ServerPacketId.CLAN_CHANNEL_FULL, Buffer.concat(parts));
}

export function encodeClanChannelDelta(
  clanType: number,
  key: number,
  updateNum: number,
  events: ClanChannelDeltaEvent[],
): Buffer {
  const parts: Buffer[] = [Buffer.from([clanType & 0xff]), i32(key), i32(updateNum), u16(events.length)];
  for (const event of events) {
    parts.push(
      event.type === "add"
        ? Buffer.concat([Buffer.from([1]), clanChannelUserBytes(event.user)])
        : Buffer.concat([Buffer.from([2]), u16(event.index)]),
    );
  }
  return encodeServerPacket(ServerPacketId.CLAN_CHANNEL_DELTA, Buffer.concat(parts));
}

export function encodeClanVar(id: number, value: number): Buffer {
  return encodeServerPacket(ServerPacketId.CLAN_VAR, Buffer.concat([u16(id), i32(value)]));
}

export type ClanSettingsDeltaUpdate =
  | { type: "add_member"; name: string; joinRuneDay: number }
  | { type: "delete_member"; index: number }
  | { type: "member_rank"; index: number; rank: number }
  | { type: "member_muted"; index: number; muted: boolean }
  | { type: "member_extra_info"; index: number; value: number; startBit: number; endBit: number }
  | { type: "int_setting"; setting: number; value: number };

export function encodeClanSettingsDelta(clanType: number, updateNum: number, updates: ClanSettingsDeltaUpdate[]): Buffer {
  const parts: Buffer[] = [Buffer.from([clanType & 0xff]), i32(updateNum), u16(updates.length)];
  for (const update of updates) {
    if (update.type === "add_member") parts.push(Buffer.from([1]), string(update.name), u16(update.joinRuneDay));
    else if (update.type === "delete_member") parts.push(Buffer.from([2]), u16(update.index));
    else if (update.type === "member_rank") parts.push(Buffer.from([3]), u16(update.index), Buffer.from([update.rank & 0xff]));
    else if (update.type === "member_muted") parts.push(Buffer.from([4]), u16(update.index), Buffer.from([update.muted ? 1 : 0]));
    else if (update.type === "member_extra_info") {
      parts.push(Buffer.from([5]), u16(update.index), i32(update.value), Buffer.from([update.startBit, update.endBit]));
    } else parts.push(Buffer.from([6]), u16(update.setting), i32(update.value));
  }
  return encodeServerPacket(ServerPacketId.CLAN_SETTINGS_DELTA, Buffer.concat(parts));
}

export function encodeVarp(id: number, value: number): Buffer {
  const payload = Buffer.alloc(value >= 0 && value <= 255 ? 3 : 6);
  payload.writeUInt16BE(id & 0xffff);
  if (payload.length === 3) payload[2] = value;
  else payload.writeInt32BE(value | 0, 2);
  return encodeServerPacket(payload.length === 3 ? ServerPacketId.VARP_SMALL : ServerPacketId.VARP_LARGE, payload);
}

/** A 64-bit varp (rev 241 reads the GE offer price from one). */
export function encodeVarpLong(id: number, value: bigint): Buffer {
  const payload = Buffer.alloc(10);
  payload.writeUInt16BE(id & 0xffff);
  payload.writeBigInt64BE(BigInt.asIntN(64, value), 2);
  return encodeServerPacket(ServerPacketId.VARP_LONG, payload);
}

export function encodeVarbit(id: number, value: number): Buffer {
  const payload = Buffer.alloc(6);
  payload.writeUInt16BE(id & 0xffff);
  payload.writeInt32BE(value | 0, 2);
  return encodeServerPacket(ServerPacketId.VARBIT, payload);
}

function encodeItemSlot(slot: number, itemId: number, quantity: number): Buffer {
  const large = quantity >= 255;
  const payload = Buffer.alloc(large ? 9 : 5);
  payload.writeUInt16BE(slot & 0xffff);
  payload.writeUInt16BE((itemId + 1) & 0xffff, 2);
  payload[4] = large ? 255 : Math.max(0, quantity);
  if (large) payload.writeInt32BE(quantity | 0, 5);
  return payload;
}

export function encodeInventorySnapshot(slots: Array<{ slot: number; itemId: number; quantity: number }>): Buffer {
  const count = Buffer.alloc(2);
  count.writeUInt16BE(slots.length);
  return encodeServerPacket(ServerPacketId.INVENTORY_SNAPSHOT, Buffer.concat([
    count,
    ...slots.map(({ slot, itemId, quantity }) => encodeItemSlot(slot, itemId, quantity)),
  ]));
}

/** UPDATE_INV_STOPTRANSMIT clears client data only, never authoritative item storage. */
export function encodeInventoryStopTransmit(inventoryId: number): Buffer {
  if (!Number.isInteger(inventoryId) || inventoryId < 0 || inventoryId > 0xffff) {
    throw new RangeError("inventoryId must be an unsigned short");
  }
  const body = Buffer.alloc(2);
  body.writeUInt16BE(inventoryId);
  return encodeServerPacket(ServerPacketId.INVENTORY_STOP_TRANSMIT, body);
}

export function encodeInventorySlot(slot: number, itemId: number, quantity: number): Buffer {
  return encodeServerPacket(ServerPacketId.INVENTORY_SLOT, encodeItemSlot(slot, itemId, quantity));
}

/**
 * The collection log is client-side CS2 backed by the `collection_transmit` inventory (620);
 * a snapshot of what the player owns drives its "collected" ticks.
 */
export function encodeCollectionLogSnapshot(slots: Array<{ slot: number; itemId: number; quantity: number }>): Buffer {
  const body = Buffer.alloc(2 + slots.length * 8);
  body.writeUInt16BE(slots.length, 0);
  let offset = 2;
  for (const { slot, itemId, quantity } of slots) {
    body.writeUInt16BE(slot & 0xffff, offset);
    body.writeUInt16BE(itemId & 0xffff, offset + 2);
    body.writeInt32BE(quantity | 0, offset + 4);
    offset += 8;
  }
  return encodeServerPacket(ServerPacketId.COLLECTION_LOG_SNAPSHOT, body);
}

export type BankSlotView = { slot: number; itemId: number; quantity: number; placeholder?: boolean; tab?: number };

function encodeBankSlotPayload(slot: BankSlotView): Buffer {
  return Buffer.concat([
    encodeItemSlot(slot.slot, slot.itemId, slot.quantity),
    Buffer.from([(slot.placeholder ? 1 : 0) | ((slot.tab ?? 0) << 1)]),
  ]);
}

export function encodeBankSnapshot(capacity: number, slots: BankSlotView[]): Buffer {
  const header = Buffer.alloc(4);
  header.writeUInt16BE(capacity & 0xffff);
  header.writeUInt16BE(slots.length, 2);
  return encodeServerPacket(ServerPacketId.BANK_SNAPSHOT, Buffer.concat([header, ...slots.map(encodeBankSlotPayload)]));
}

export function encodeBankSlot(slot: BankSlotView): Buffer {
  return encodeServerPacket(ServerPacketId.BANK_SLOT, encodeBankSlotPayload(slot));
}

export const GROUND_ITEM_BYTES = 34;

function encodeGroundItem(stack: GroundItemView): Buffer {
  const payload = Buffer.alloc(GROUND_ITEM_BYTES);
  payload.writeInt32BE(stack.id | 0);
  payload.writeUInt16BE(stack.itemId & 0xffff, 4);
  payload.writeInt32BE(stack.quantity | 0, 6);
  payload.writeUInt16BE(stack.x & 0xffff, 10);
  payload.writeUInt16BE(stack.y & 0xffff, 12);
  payload[14] = stack.level;
  payload.writeInt32BE(stack.createdTick ?? -1, 15);
  payload.writeInt32BE(stack.privateUntilTick ?? 0, 19);
  payload.writeInt32BE(stack.expiresTick ?? 0, 23);
  payload.writeInt32BE(stack.ownerId ?? -1, 27);
  payload[31] = stack.isPrivate ? 1 : 0;
  payload[32] = stack.ownership ?? 0;
  payload[33] = (stack.enabledOps ?? 0x1f) & 0x1f;
  return payload;
}

export function encodeGroundItems(serial: number, stacks: GroundItemView[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeInt32BE(serial | 0);
  header.writeUInt16BE(stacks.length, 4);
  return encodeServerPacket(ServerPacketId.GROUND_ITEMS, Buffer.concat([header, ...stacks.map(encodeGroundItem)]));
}

export function encodeGroundItemsDelta(serial: number, upserts: GroundItemView[], removes: number[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeInt32BE(serial | 0);
  header.writeUInt16BE(upserts.length, 4);
  const removed = Buffer.alloc(2 + removes.length * 4);
  removed.writeUInt16BE(removes.length);
  removes.forEach((id, index) => removed.writeInt32BE(id | 0, 2 + index * 4));
  return encodeServerPacket(ServerPacketId.GROUND_ITEMS_DELTA, Buffer.concat([
    header, ...upserts.map(encodeGroundItem), removed,
  ]));
}

/**
 * A loc added or changed. `opFlags` (live's loc_add_change_v2) shows only the ops whose bit is set
 * (bit 0 is op1); without it the client shows every op. `ops` overrides named ops by 0-based index
 * (live loc_add_change_v3: the portal nexus sends `{ 0: "Grand Exchange" }`); unspecified ops keep
 * their cache names.
 */
export function encodeLocAddChange(
  id: number, x: number, y: number, level: number, shape: number, rotation: number,
  opFlags?: number, ops?: Record<number, string> | null,
): Buffer {
  const overrides = ops ? Object.entries(ops).filter(([, text]) => text) : [];
  const flags = overrides.length ? (opFlags ?? 0x1f) : opFlags;
  const header = Buffer.alloc(flags === undefined ? 8 : 9);
  header.writeUInt16BE(id & 0xffff);
  header.writeUInt16BE(x & 0xffff, 2);
  header.writeUInt16BE(y & 0xffff, 4);
  header[6] = level;
  header[7] = (shape << 2) | (rotation & 3);
  if (flags === undefined) return encodeServerPacket(ServerPacketId.LOC_ADD_CHANGE, header);
  header[8] = flags & 0xff;
  if (!overrides.length) return encodeServerPacket(ServerPacketId.LOC_ADD_CHANGE, header);
  const names = overrides.map(([index, text]) => [Number(index) & 0xff, cp1252(String(text))] as const);
  const payload = Buffer.alloc(9 + 1 + names.reduce((size, [, text]) => size + 1 + text.length + 1, 0));
  header.copy(payload);
  let at = 9;
  payload[at++] = names.length & 0xff;
  for (const [index, text] of names) {
    payload[at++] = index;
    at += text.copy(payload, at);
    payload[at++] = 0;
  }
  return encodeServerPacket(ServerPacketId.LOC_ADD_CHANGE, payload);
}

export function encodeLocDel(x: number, y: number, level: number, shape: number, rotation: number): Buffer {
  const payload = Buffer.alloc(6);
  payload.writeUInt16BE(x & 0xffff);
  payload.writeUInt16BE(y & 0xffff, 2);
  payload[4] = level;
  payload[5] = (shape << 2) | (rotation & 3);
  return encodeServerPacket(ServerPacketId.LOC_DEL, payload);
}

export function encodeLocMerge(merge: LocMergePayload): Buffer {
  validateLocMerge(merge);
  const payload = Buffer.alloc(18);
  payload.writeUInt16BE(merge.locId, 0);
  payload.writeUInt16BE(merge.tile.x, 2);
  payload.writeUInt16BE(merge.tile.y, 4);
  payload[6] = merge.level;
  payload[7] = (merge.shape << 2) | merge.rotation;
  payload.writeUInt16BE(merge.playerIndex, 8);
  payload.writeUInt16BE(merge.start, 10);
  payload.writeUInt16BE(merge.end, 12);
  payload.writeInt8(merge.minX, 14);
  payload.writeInt8(merge.minZ, 15);
  payload.writeInt8(merge.maxX, 16);
  payload.writeInt8(merge.maxZ, 17);
  return encodeServerPacket(ServerPacketId.LOC_MERGE, payload);
}

export function encodeLocAnim(id: number, x: number, y: number, level: number, shape: number, rotation: number, animationId: number): Buffer {
  const payload = Buffer.alloc(10);
  payload.writeUInt16BE(id & 0xffff);
  payload.writeUInt16BE(x & 0xffff, 2);
  payload.writeUInt16BE(y & 0xffff, 4);
  payload[6] = level;
  payload[7] = (shape << 2) | (rotation & 3);
  payload.writeUInt16BE(animationId & 0xffff, 8);
  return encodeServerPacket(ServerPacketId.LOC_ANIM, payload);
}

/**
 * Encodes a spot animation on a world tile rather than an actor: SPOT_ANIM target type 2,
 * which the client hands to its world spot-animation renderer.
 */
export function encodeTileSpotAnim(spotId: number, x: number, y: number, level: number, height: number, delay: number): Buffer {
  const payload = Buffer.alloc(11);
  payload.writeUInt16BE(spotId & 0xffff);
  payload[2] = 2;
  payload.writeUInt16BE(x & 0xffff, 3);
  payload.writeUInt16BE(y & 0xffff, 5);
  payload[7] = level & 0xff;
  payload[8] = height & 0xff;
  payload.writeUInt16BE(delay & 0xffff, 9);
  return encodeServerPacket(ServerPacketId.SPOT_ANIM, payload);
}

/**
 * Shakes the camera on one axis (slot: 0 left-right, 1 up-down, 2 forwards-backwards, ...),
 * as OSRS's cam_shake does: a random wobble plus a sine of the given amplitude and frequency.
 */
export function encodeCameraShake(slot: number, randomAmplitude: number, sineAmplitude: number, sineFrequency: number): Buffer {
  const payload = Buffer.alloc(8);
  payload[0] = 3;
  payload[1] = slot & 0xff;
  payload.writeUInt16BE(randomAmplitude & 0xffff, 2);
  payload.writeUInt16BE(sineAmplitude & 0xffff, 4);
  payload.writeUInt16BE(sineFrequency & 0xffff, 6);
  return encodeServerPacket(ServerPacketId.CAMERA_CONTROL, payload);
}

/** Camera easings by wire id; the client decodes the same order. */
export const CAMERA_EASINGS = ["linear", "ease_in_out_sine", "ease_out_cubic", "ease_out_sine", "ease_in_sine"] as const;
export type CameraEasing = typeof CAMERA_EASINGS[number];

export type CameraMovementOptions = {
  rate: number;
  rate2: number;
  heightRelative?: boolean;
} | {
  cycles: number;
  easing: CameraEasing;
  ignoreTerrain?: boolean;
  trackTarget?: boolean;
  heightRelative?: boolean;
};

function encodeCameraPosition(mode: number, x: number, y: number, height: number, motion: boolean | CameraMovementOptions, timedMode = mode + 7): Buffer {
  const captured = typeof motion !== "boolean";
  const timed = captured && "cycles" in motion;
  if (captured) {
    const fields = [["x", x, 0, 65535], ["y", y, 0, 65535], ["height", height, -32768, 32767]] as const;
    for (const [name, value, min, max] of [...fields, ...(timed
      ? [["cycles", motion.cycles, 1, 65535]] as const
      : [["rate", motion.rate, 0, 255], ["rate2", motion.rate2, 0, 255]] as const)]) {
      if (!Number.isInteger(value) || value < min || value > max) throw new RangeError(`Invalid camera ${name}: ${value}`);
    }
    for (const flag of [motion.heightRelative, ...(timed ? [motion.ignoreTerrain, motion.trackTarget] : [])]) {
      if (flag !== undefined && typeof flag !== "boolean") throw new TypeError("Invalid camera flag");
    }
    if (timed && !CAMERA_EASINGS.includes(motion.easing)) throw new RangeError("Invalid camera easing");
  }
  const payload = Buffer.alloc(timed ? 11 : captured ? 10 : 8);
  payload[0] = timed ? timedMode : captured ? mode + 3 : mode;
  payload.writeUInt16BE(x & 0xffff, 1);
  payload.writeUInt16BE(y & 0xffff, 3);
  payload.writeUInt16BE(height & 0xffff, 5);
  if (timed) {
    payload.writeUInt16BE(motion.cycles, 7);
    payload[9] = CAMERA_EASINGS.indexOf(motion.easing);
    payload[10] = (motion.heightRelative ? 1 : 0) | (motion.ignoreTerrain ? 2 : 0) | (motion.trackTarget ? 4 : 0);
  } else if (captured) {
    payload[7] = motion.rate;
    payload[8] = motion.rate2;
    payload[9] = motion.heightRelative ? 1 : 0;
  } else {
    payload[7] = motion ? 1 : 0;
  }
  return encodeServerPacket(ServerPacketId.CAMERA_CONTROL, payload);
}

export function encodeCameraMoveTo(x: number, y: number, height: number, motion: boolean | CameraMovementOptions): Buffer {
  return encodeCameraPosition(1, x, y, height, motion);
}

export function encodeCameraLookAt(x: number, y: number, height: number, motion: boolean | CameraMovementOptions): Buffer {
  return encodeCameraPosition(2, x, y, height, motion);
}

/** cam_rotateto_coordinate: ease to angles resolved from the coordinate at receipt. */
export function encodeCameraRotateToCoordinate(x: number, y: number, height: number, cycles: number, easing: CameraEasing = "linear"): Buffer {
  // Share the existing coordinate/cycle validation, but retain a distinct wire contract:
  // CAM_LOOKAT_CYCLES interpolates coordinates, rather than fixed angular endpoints.
  return encodeCameraPosition(2, x, y, height, { cycles, easing }, 13);
}

/** cam_rotateby: turns the view by a pitch/yaw delta (2048 units a turn) over client cycles. */
export function encodeCameraRotateBy(pitch: number, yaw: number, cycles: number, easing: CameraEasing): Buffer {
  for (const [name, value, min, max] of [["pitch", pitch, -32768, 32767], ["yaw", yaw, -32768, 32767], ["cycles", cycles, 1, 65535]] as const) {
    if (!Number.isInteger(value) || value < min || value > max) throw new RangeError(`Invalid camera ${name}: ${value}`);
  }
  if (!CAMERA_EASINGS.includes(easing)) throw new RangeError("Invalid camera easing");
  const payload = Buffer.alloc(8);
  payload[0] = 10;
  payload.writeInt16BE(pitch, 1);
  payload.writeInt16BE(yaw, 3);
  payload.writeUInt16BE(cycles, 5);
  payload[7] = CAMERA_EASINGS.indexOf(easing);
  return encodeServerPacket(ServerPacketId.CAMERA_CONTROL, payload);
}

/**
 * cam_moveto_arc: moves the camera to (x, y) along the circle about (centreX, centreY), at
 * `height`, over client cycles.
 */
export function encodeCameraMoveArc(centreX: number, centreY: number, x: number, y: number, height: number,
  cycles: number, easing: CameraEasing, ignoreTerrain = false): Buffer {
  for (const [name, value, min, max] of [["centre x", centreX, 0, 65535], ["centre y", centreY, 0, 65535], ["x", x, 0, 65535],
    ["y", y, 0, 65535], ["height", height, -32768, 32767], ["cycles", cycles, 1, 65535]] as const) {
    if (!Number.isInteger(value) || value < min || value > max) throw new RangeError(`Invalid camera ${name}: ${value}`);
  }
  if (!CAMERA_EASINGS.includes(easing)) throw new RangeError("Invalid camera easing");
  const payload = Buffer.alloc(15);
  payload[0] = 11;
  payload.writeUInt16BE(centreX, 1);
  payload.writeUInt16BE(centreY, 3);
  payload.writeUInt16BE(x, 5);
  payload.writeUInt16BE(y, 7);
  payload.writeInt16BE(height, 9);
  payload.writeUInt16BE(cycles, 11);
  payload[13] = CAMERA_EASINGS.indexOf(easing);
  payload[14] = ignoreTerrain ? 2 : 0;
  return encodeServerPacket(ServerPacketId.CAMERA_CONTROL, payload);
}

export function encodeCameraUnlock(unlock: boolean): Buffer {
  return encodeServerPacket(ServerPacketId.CAMERA_CONTROL, Buffer.from([6, unlock ? 1 : 0]));
}

/**
 * Draws a cache model as the sky around the camera (OSRS's cam_skybox), or clears it with -1.
 * The skybox stays until an explicit -1: cam_reset does not clear it.
 */
export function encodeCameraSkybox(model: number): Buffer {
  if (!Number.isSafeInteger(model) || model < -1 || model > 0x7fffffff) throw new RangeError("Invalid skybox model");
  const payload = Buffer.alloc(5);
  payload[0] = 14;
  payload.writeInt32BE(model, 1);
  return encodeServerPacket(ServerPacketId.CAMERA_CONTROL, payload);
}

/** Rebase an active shot when a private scene returns to its source map. */
export function encodeCameraTranslate(dx: number, dy: number): Buffer {
  if (!Number.isSafeInteger(dx) || !Number.isSafeInteger(dy) || Math.abs(dx) > 0x7fffffff || Math.abs(dy) > 0x7fffffff) throw new RangeError("Invalid camera translation");
  const payload = Buffer.alloc(9);
  payload[0] = 7;
  payload.writeInt32BE(dx, 1);
  payload.writeInt32BE(dy, 5);
  return encodeServerPacket(ServerPacketId.CAMERA_CONTROL, payload);
}

/**
 * Sets what tile and entity clicks do in a world (set_interaction_mode): `worldId` is a world
 * entity index, -1 for the root world or -2 for the default of every world (InteractionMode.ts).
 */
export function encodeSetInteractionMode(worldId: number, tileMode: number, entityMode: number): Buffer {
  const payload = Buffer.alloc(4);
  payload.writeInt16BE(worldId, 0);
  payload[2] = tileMode & 0xff;
  payload[3] = entityMode & 0xff;
  return encodeServerPacket(ServerPacketId.SET_INTERACTION_MODE, payload);
}

/** Every world back to walking with all entity options, as live sends before each logout. */
export function encodeWalkInteractionMode(): Buffer {
  return encodeSetInteractionMode(INTERACTION_WORLD_DEFAULT, TileInteractionMode.Walk, EntityInteractionMode.All);
}

/** Drops a world's own interaction mode, so it follows the default again (reset_interaction_mode). */
export function encodeResetInteractionMode(worldId: number): Buffer {
  const payload = Buffer.alloc(2);
  payload.writeInt16BE(worldId, 0);
  return encodeServerPacket(ServerPacketId.RESET_INTERACTION_MODE, payload);
}

/**
 * set_hide_npc_actions (hidenpcops): one boolean for the whole client. While hidden, NPC
 * menus keep Examine but drop Use, Cast, every action and Attack.
 */
export function encodeHideNpcOps(hidden: boolean): Buffer {
  return encodeServerPacket(ServerPacketId.HIDE_NPC_OPS, Buffer.from([hidden ? 1 : 0]));
}

/**
 * set_item_ops_disabled (hideobjops): one boolean for the whole client. While hidden, ground-item
 * menus drop Use, Cast and every ground action (including the Take fallback); Examine stays only
 * when no spell is selected.
 */
export function encodeHideObjOps(hidden: boolean): Buffer {
  return encodeServerPacket(ServerPacketId.HIDE_OBJ_OPS, Buffer.from([hidden ? 1 : 0]));
}

/** Puts the camera back on the player and stops any shake (cam_reset). */
/**
 * cam_target: the camera (and what the client centres its view and sound on) follows a tile or an
 * actor instead of the local player, until cam_reset: a player (sub 1, a spectator's view), an NPC
 * (sub 2) or a world entity (sub 3, a boat), each by its index. A tile with `cycles` is glided to
 * over that many client cycles from where the camera is (sub 4; a cutscene's tour, as live moves
 * its roaming camera NPC).
 */
export function encodeCameraTarget(
  target: { x: number; y: number; level: number; cycles?: number } | { player: number } | { npc: number } | { worldEntity: number },
): Buffer {
  const actor = "player" in target ? [1, target.player] : "npc" in target ? [2, target.npc]
    : "worldEntity" in target ? [3, target.worldEntity] : undefined;
  if (actor) {
    const payload = Buffer.alloc(4);
    payload[0] = 12;
    payload[1] = actor[0];
    payload.writeUInt16BE(actor[1] & 0xffff, 2);
    return encodeServerPacket(ServerPacketId.CAMERA_CONTROL, payload);
  }
  if (!("x" in target)) throw new Error("camera target");
  const glide = target.cycles !== undefined;
  const payload = Buffer.alloc(glide ? 9 : 7);
  payload[0] = 12;
  payload[1] = glide ? 4 : 0;
  payload.writeUInt16BE(target.x & 0xffff, 2);
  payload.writeUInt16BE(target.y & 0xffff, 4);
  payload[6] = target.level & 0x3;
  if (glide) payload.writeUInt16BE(Math.max(0, target.cycles!) & 0xffff, 7);
  return encodeServerPacket(ServerPacketId.CAMERA_CONTROL, payload);
}

export function encodeCameraReset(): Buffer {
  return encodeServerPacket(ServerPacketId.CAMERA_CONTROL, Buffer.from([0]));
}

export function encodeRebuildNormal(regionX: number, regionY: number, forceReload: boolean, xteaKeys: number[][]): Buffer {
  const payload = Buffer.alloc(7 + xteaKeys.length * 16);
  payload.writeUInt16BE(regionX & 0xffff);
  payload.writeUInt16BE(regionY & 0xffff, 2);
  payload[4] = forceReload ? 0 : 1;
  payload.writeUInt16BE(xteaKeys.length, 5);
  xteaKeys.forEach((key, i) => key.slice(0, 4).forEach((value, j) => payload.writeInt32BE(value | 0, 7 + i * 16 + j * 4)));
  return encodeServerPacket(ServerPacketId.REBUILD_NORMAL, payload);
}

/** Encodes the 4 x 13 x 13 dynamic scene palette consumed by REBUILD_REGION. */
export function encodeRebuildRegion(
  regionX: number,
  regionY: number,
  forceReload: boolean,
  templateChunks: number[][][],
  xteaKeys: number[][],
): Buffer {
  const chunkCount = 4 * 13 * 13;
  const bitBytes = Math.ceil((chunkCount + templateChunks.flat(2).filter((chunk) => chunk !== -1).length * 26) / 8);
  const payload = Buffer.alloc(7 + bitBytes + xteaKeys.length * 16);
  payload.writeUInt16BE(regionY & 0xffff, 0);
  payload[2] = forceReload ? 1 : 0;
  payload.writeUInt16BE(regionX & 0xffff, 3);
  payload.writeUInt16BE(xteaKeys.length, 5);

  let bitOffset = 56;
  const writeBits = (value: number, count: number): void => {
    for (let bit = count - 1; bit >= 0; bit--) {
      if (((value >>> bit) & 1) !== 0) payload[bitOffset >> 3] |= 1 << (7 - (bitOffset & 7));
      bitOffset++;
    }
  };
  for (let plane = 0; plane < 4; plane++) {
    for (let x = 0; x < 13; x++) {
      for (let y = 0; y < 13; y++) {
        const chunk = templateChunks[plane]?.[x]?.[y] ?? -1;
        writeBits(chunk === -1 ? 0 : 1, 1);
        if (chunk !== -1) writeBits(chunk, 26);
      }
    }
  }
  let offset = 7 + bitBytes;
  for (const key of xteaKeys) {
    for (let index = 0; index < 4; index++) payload.writeInt32BE(key[index] | 0, offset + index * 4);
    offset += 16;
  }
  return encodeServerPacket(ServerPacketId.REBUILD_REGION, payload);
}

/** A world entity's position: fine units (1/128 tile) on x and z, and an angle out of 2048. */
export interface WorldEntityPosition {
  x: number;
  y: number;
  z: number;
  orientation: number;
}

/** 0 = despawn, 1 = unchanged, 2 = move smoothly by `delta`, 3 = snap by `delta`. */
export interface WorldEntityUpdate {
  updateType: 0 | 1 | 2 | 3;
  delta?: WorldEntityPosition;
}

export interface WorldEntitySpawn {
  entityIndex: number;
  sizeX: number;
  sizeZ: number;
  configId: number;
  drawMode: number;
  position: WorldEntityPosition;
}

/** A growable big-endian byte writer for the variable world-entity payloads. */
class ByteWriter {
  private readonly bytes: number[] = [];

  u8(value: number): this {
    this.bytes.push(value & 0xff);
    return this;
  }

  u16(value: number): this {
    return this.u8(value >> 8).u8(value);
  }

  i32(value: number): this {
    return this.u16(value >>> 16).u16(value);
  }

  raw(buffer: Buffer): this {
    for (const byte of buffer) this.bytes.push(byte);
    return this;
  }

  toBuffer(): Buffer {
    return Buffer.from(this.bytes);
  }
}

/**
 * Four values, each stored in the fewest bytes it fits (0 = zero and not sent, 1 = byte,
 * 2 = short, 3 = int), led by a byte of 2-bit widths in x, y, z, orientation order.
 */
function writeWorldEntityPosition(out: ByteWriter, position: WorldEntityPosition): void {
  const values = [position.x | 0, position.y | 0, position.z | 0, position.orientation | 0];
  const width = (value: number) =>
    value === 0 ? 0 : value >= -128 && value <= 127 ? 1 : value >= -32768 && value <= 32767 ? 2 : 3;
  let flags = 0;
  values.forEach((value, index) => { flags |= width(value) << (index * 2); });
  out.u8(flags);
  for (const value of values) {
    const size = width(value);
    if (size === 1) out.u8(value);
    else if (size === 2) out.u16(value);
    else if (size === 3) out.i32(value);
  }
}

/**
 * Builds a world entity's own scene (a boat deck) on the client from cache template chunks,
 * like REBUILD_REGION does for the main map.
 */
export function encodeRebuildWorldEntity(
  entityIndex: number,
  configId: number,
  sizeX: number,
  sizeZ: number,
  regionX: number,
  regionY: number,
  templateChunks: number[][][],
  xteaKeys: number[][],
): Buffer {
  const out = new ByteWriter()
    .u16(entityIndex)
    .u16(configId)
    .u8(sizeX)
    .u8(sizeZ)
    .u16(regionX) // zone x
    .u16(regionY) // zone z
    .u16(regionY)
    .u8(0) // force reload
    .u16(regionX)
    .u16(xteaKeys.length)
    .u8(0); // build areas
  const bits = new BitWriter();
  for (let plane = 0; plane < 4; plane++) {
    for (let x = 0; x < 13; x++) {
      for (let y = 0; y < 13; y++) {
        const chunk = templateChunks[plane]?.[x]?.[y] ?? -1;
        bits.writeBits(1, chunk === -1 ? 0 : 1);
        if (chunk !== -1) bits.writeBits(26, chunk);
      }
    }
  }
  bits.alignToByte();
  out.raw(bits.toBuffer());
  for (const key of xteaKeys) {
    for (let index = 0; index < 4; index++) out.i32(key[index] | 0);
  }
  return encodeServerPacket(ServerPacketId.REBUILD_WORLDENTITY, out.toBuffer());
}

/**
 * Per-tick world entity list for one viewer: an update for each entity the client already
 * has (in the client's order), then the new ones.
 */
export function encodeWorldEntityInfo(updates: WorldEntityUpdate[], spawns: WorldEntitySpawn[]): Buffer {
  const out = new ByteWriter().u8(updates.length);
  for (const update of updates) {
    out.u8(update.updateType);
    if (update.updateType >= 2) writeWorldEntityPosition(out, update.delta ?? { x: 0, y: 0, z: 0, orientation: 0 });
    if (update.updateType !== 0) out.u8(0); // no animation or action mask
  }
  for (const spawn of spawns) {
    out.u16(spawn.entityIndex).u8(spawn.sizeX).u8(spawn.sizeZ).u16(spawn.configId);
    writeWorldEntityPosition(out, spawn.position);
    out.u8(spawn.drawMode).u8(0);
  }
  return encodeServerPacket(ServerPacketId.WORLDENTITY_INFO, out.toBuffer());
}

/**
 * A REGION_REPLACEMENT travels in a short packet inside a 64 KiB frame, so its payload
 * (region header + terrain + objects) stops at 0xfffd. Dense regions are over that from the
 * cache's own bytes alone (Falador 12084 is 82,249), so anything that does not fit is
 * deflated instead of refused. The client inflates it back to the same raw terrain/objects.
 */
export const MAX_REGION_REPLACEMENT_PAYLOAD = 0xfffd;

/** regionId(2) + flags(1) + rawTerrainLength(4) + rawObjectLength(4) */
const COMPRESSED_REGION_REPLACEMENT_HEADER = 11;

/** A prepared replacement payload; byte 2 is the allowReload flag, so it can be flipped. */
export type RegionReplacementPacket = { opcode: ServerPacketId; payload: Buffer };

/**
 * Builds the payload once. A dense region costs a deflate (~3 ms), so callers that send
 * the same replacement to many players (or on every scene-window change) keep this and
 * re-wrap it instead of re-encoding the terrain each time.
 */
export function regionReplacementPacket(
  regionId: number,
  allowReload: boolean,
  terrainData: Uint8Array,
  objectData: Uint8Array | null
): RegionReplacementPacket {
  const objects = objectData ?? new Uint8Array(0);
  // Matches the decoder's bounded output buffer; check before copying or compressing.
  if (terrainData.length === 0 || terrainData.length + objects.length > 16 * 1024 * 1024) {
    throw new RangeError(`Region replacement ${regionId} has invalid section lengths`);
  }
  const payloadLength = 7 + terrainData.length + objects.length;
  if (payloadLength <= MAX_REGION_REPLACEMENT_PAYLOAD) {
    const payload = Buffer.allocUnsafe(payloadLength);
    payload.writeUInt16BE(regionId & 0xffff, 0);
    payload[2] = allowReload ? 1 : 0;
    payload.writeUInt16BE(terrainData.length, 3);
    payload.writeUInt16BE(objects.length, 5);
    Buffer.from(terrainData).copy(payload, 7);
    Buffer.from(objects).copy(payload, 7 + terrainData.length);
    return { opcode: ServerPacketId.REGION_REPLACEMENT, payload };
  }
  const deflated = deflateSync(
    Buffer.concat([Buffer.from(terrainData), Buffer.from(objects)]),
    { level: 9 }
  );
  const compressedLength = COMPRESSED_REGION_REPLACEMENT_HEADER + deflated.length;
  if (compressedLength > MAX_REGION_REPLACEMENT_PAYLOAD) {
    throw new Error(
      `Region replacement ${regionId} is too large to stream: ${payloadLength} bytes, ` +
      `${compressedLength} compressed, max ${MAX_REGION_REPLACEMENT_PAYLOAD}`
    );
  }
  const payload = Buffer.allocUnsafe(compressedLength);
  payload.writeUInt16BE(regionId & 0xffff, 0);
  payload[2] = allowReload ? 1 : 0;
  payload.writeUInt32BE(terrainData.length, 3);
  payload.writeUInt32BE(objects.length, 7);
  deflated.copy(payload, COMPRESSED_REGION_REPLACEMENT_HEADER);
  return { opcode: ServerPacketId.REGION_REPLACEMENT_COMPRESSED, payload };
}

/** Wraps a prepared payload into a frame, reusing it when the reload flag already matches. */
export function encodeCachedRegionReplacement(
  packet: RegionReplacementPacket,
  allowReload: boolean
): Buffer {
  const flag = allowReload ? 1 : 0;
  if (packet.payload[2] === flag) return encodeServerPacket(packet.opcode, packet.payload);
  const payload = Buffer.from(packet.payload);
  payload[2] = flag;
  return encodeServerPacket(packet.opcode, payload);
}

export function encodeRegionReplacement(
  regionId: number,
  allowReload: boolean,
  terrainData: Uint8Array,
  objectData: Uint8Array | null
): Buffer {
  return encodeCachedRegionReplacement(
    regionReplacementPacket(regionId, allowReload, terrainData, objectData),
    allowReload
  );
}

export type ShopSlotView = { slot: number; itemId: number; quantity: number; defaultQuantity?: number; priceEach?: number; sellPrice?: number };

function encodeShopSlotPayload(slot: ShopSlotView): Buffer {
  const payload = Buffer.alloc(20);
  payload.writeUInt16BE(slot.slot & 0xffff);
  payload.writeUInt16BE(slot.itemId & 0xffff, 2);
  payload.writeInt32BE(slot.quantity | 0, 4);
  payload.writeInt32BE((slot.defaultQuantity ?? slot.quantity) | 0, 8);
  payload.writeInt32BE((slot.priceEach ?? 0) | 0, 12);
  payload.writeInt32BE((slot.sellPrice ?? 0) | 0, 16);
  return payload;
}

/** `inventoryId` trails the stock (2 bytes): the inventory the cache's shop scripts read the stock from (516 by default). */
export function encodeShopOpen(id: string, name: string, currencyItemId: number, general: boolean, buyMode: number, sellMode: number, stock: ShopSlotView[], inventoryId = 516): Buffer {
  const header = Buffer.alloc(7);
  header.writeUInt16BE(currencyItemId & 0xffff);
  header[2] = general ? 1 : 0;
  header[3] = buyMode;
  header[4] = sellMode;
  header.writeUInt16BE(stock.length, 5);
  const inventory = Buffer.alloc(2);
  inventory.writeUInt16BE(inventoryId & 0xffff);
  return encodeServerPacket(ServerPacketId.SHOP_OPEN, Buffer.concat([string(id), string(name), header, ...stock.map(encodeShopSlotPayload), inventory]));
}

export function encodeShopClose(): Buffer {
  return encodeServerPacket(ServerPacketId.SHOP_CLOSE, Buffer.alloc(0));
}

export type TradePartyView = { playerId?: number; name?: string; offers: Array<{ slot: number; itemId: number; quantity: number }>; accepted?: boolean; confirmAccepted?: boolean };

function encodeTradeParty(party: TradePartyView): Buffer {
  const header = Buffer.alloc(5);
  header.writeInt16BE(party.playerId ?? -1);
  header[2] = party.accepted ? 1 : 0;
  header[3] = party.confirmAccepted ? 1 : 0;
  header[4] = party.offers.length;
  const offers = party.offers.map((offer) => {
    const payload = Buffer.alloc(8);
    payload.writeUInt16BE(offer.slot & 0xffff);
    payload.writeUInt16BE(offer.itemId & 0xffff, 2);
    payload.writeInt32BE(offer.quantity | 0, 4);
    return payload;
  });
  return Buffer.concat([header.subarray(0, 2), string(party.name ?? ""), header.subarray(2), ...offers]);
}

export function encodeTradeRequest(playerId: number, name: string): Buffer {
  const id = Buffer.alloc(2);
  id.writeUInt16BE(playerId & 0xffff);
  return encodeServerPacket(ServerPacketId.TRADE_REQUEST, Buffer.concat([id, string(name)]));
}

function encodeTrade(opcode: ServerPacketId.TRADE_OPEN | ServerPacketId.TRADE_UPDATE, sessionId: string, stage: "offer" | "confirm", self: TradePartyView, other: TradePartyView, info = ""): Buffer {
  return encodeServerPacket(opcode, Buffer.concat([
    string(sessionId), Buffer.from([stage === "offer" ? 0 : 1]), string(info), encodeTradeParty(self), encodeTradeParty(other),
  ]));
}

export function encodeTradeOpen(sessionId: string, stage: "offer" | "confirm", self: TradePartyView, other: TradePartyView, info = ""): Buffer {
  return encodeTrade(ServerPacketId.TRADE_OPEN, sessionId, stage, self, other, info);
}

export function encodeTradeUpdate(sessionId: string, stage: "offer" | "confirm", self: TradePartyView, other: TradePartyView, info = ""): Buffer {
  return encodeTrade(ServerPacketId.TRADE_UPDATE, sessionId, stage, self, other, info);
}

export function encodeTradeClose(reason = ""): Buffer {
  return encodeServerPacket(ServerPacketId.TRADE_CLOSE, string(reason));
}

function encodeSkills(opcode: ServerPacketId.SKILLS_SNAPSHOT | ServerPacketId.SKILLS_DELTA, skills: SkillView[], totalLevel: number, combatLevel: number): Buffer {
  const payload = Buffer.alloc(1 + skills.length * 10 + 3);
  payload[0] = skills.length;
  let offset = 1;
  for (const skill of skills) {
    payload[offset++] = skill.id;
    payload.writeInt32BE(skill.xp | 0, offset);
    offset += 4;
    payload[offset++] = skill.baseLevel;
    payload[offset++] = skill.virtualLevel;
    payload[offset++] = skill.boost + 128;
    payload[offset++] = skill.currentLevel;
  }
  payload.writeUInt16BE(totalLevel & 0xffff, offset);
  payload[offset + 2] = combatLevel;
  return encodeServerPacket(opcode, payload);
}

export function encodeSkillsSnapshot(skills: SkillView[], totalLevel: number, combatLevel: number): Buffer {
  return encodeSkills(ServerPacketId.SKILLS_SNAPSHOT, skills, totalLevel, combatLevel);
}

export function encodeSkillsDelta(skills: SkillView[], totalLevel: number, combatLevel: number): Buffer {
  return encodeSkills(ServerPacketId.SKILLS_DELTA, skills, totalLevel, combatLevel);
}

export function encodeChatFilterSettings(publicMode: number, privateMode: number, tradeMode: number): Buffer {
  return encodeServerPacket(ServerPacketId.CHAT_FILTER_SETTINGS, Buffer.from([publicMode & 0xff, privateMode & 0xff, tradeMode & 0xff]));
}

/** OSRS run energy is 0-10,000 units; 100 units is 1%. */
const RUN_ENERGY_MAX_UNITS = 10_000;

/**
 * percent(1) + running(1) + units(2) + weight kg signed(2) + stamina ticks(2) + stamina
 * active(2). The percent stays for older readers; units are the exact value the orb and the
 * Run Energy plugin use.
 */
export function encodeRunEnergy(units: number, running: boolean, weightKg: number, staminaTicks = 0): Buffer {
  const clampedUnits = Math.max(0, Math.min(RUN_ENERGY_MAX_UNITS, Math.floor(units)));
  const clampedWeight = Math.max(-32768, Math.min(32767, Math.round(weightKg)));
  const clampedStamina = Math.max(0, Math.min(65535, Math.floor(staminaTicks)));
  const payload = Buffer.alloc(10);
  payload[0] = Math.floor(clampedUnits / 100) & 0xff;
  payload[1] = running ? 1 : 0;
  payload.writeUInt16BE(clampedUnits, 2);
  payload.writeInt16BE(clampedWeight, 4);
  payload.writeUInt16BE(clampedStamina, 6);
  payload.writeUInt16BE(clampedStamina > 0 ? 1 : 0, 8);
  return encodeServerPacket(ServerPacketId.RUN_ENERGY, payload);
}

/** Remaining shutdown countdown in centiseconds (0 clears the client's countdown HUD). */
export function encodeSystemUpdate(remainingCentis: number): Buffer {
  const payload = Buffer.alloc(4);
  payload.writeUInt32BE(Math.max(0, Math.floor(remainingCentis)) >>> 0);
  return encodeServerPacket(ServerPacketId.SYSTEM_UPDATE, payload);
}

/** OSRS url_open: the client opens [url] in the player's web browser. */
export function encodeUrlOpen(url: string): Buffer {
  return encodeServerPacket(ServerPacketId.URL_OPEN, string(url));
}

export function encodeDestination(x: number, y: number): Buffer {
  const payload = Buffer.alloc(4);
  payload.writeUInt16BE(x & 0xffff);
  payload.writeUInt16BE(y & 0xffff, 2);
  return encodeServerPacket(ServerPacketId.DESTINATION, payload);
}

/**
 * Hint arrow (type: 0 clear, 1 npc/a=npcIndex, 2 tile, 3 player/a=playerIndex), so the client
 * can render the native `headicons_hint` sprite above the target. A tile hint is OSRS's: a=x,
 * b=y, c=height (OSRS's byte: the arrow sits c * 2 world units above the ground, 128 to a tile),
 * and d packs OSRS's position type (2 centre, 3 west, 4 east, 5 south, 6 north edge of the tile)
 * in bits 2-4 with the target's floor in bits 0-1, so a client on another floor does not draw it.
 */
export function encodeHintArrow(type: number, a: number, b: number, c: number, d = 0): Buffer {
  const payload = Buffer.alloc(7);
  payload[0] = type & 0xff;
  payload.writeUInt16BE(a & 0xffff, 1);
  payload.writeUInt16BE(b & 0xffff, 3);
  payload[5] = c & 0xff;
  payload[6] = d & 0xff;
  return encodeServerPacket(ServerPacketId.HINT_ARROW, payload);
}

export function encodeWidgetOpen(groupId: number, modal = true): Buffer {
  const payload = Buffer.alloc(3);
  payload.writeUInt16BE(groupId & 0xffff);
  payload[2] = modal ? 1 : 0;
  return encodeServerPacket(ServerPacketId.WIDGET_OPEN, payload);
}

export function encodeWidgetClose(groupId: number): Buffer {
  const payload = Buffer.alloc(2);
  payload.writeUInt16BE(groupId & 0xffff);
  return encodeServerPacket(ServerPacketId.WIDGET_CLOSE, payload);
}

export function encodeWidgetSetRoot(groupId: number): Buffer {
  const payload = Buffer.alloc(2);
  payload.writeUInt16BE(groupId & 0xffff);
  return encodeServerPacket(ServerPacketId.WIDGET_SET_ROOT, payload);
}

function intPairs(values?: Record<number, number>, shortKeys = false): Buffer {
  const entries = values ? Object.entries(values) : [];
  const payload = Buffer.alloc(1 + entries.length * (shortKeys ? 6 : 8));
  payload[0] = entries.length;
  let offset = 1;
  for (const [key, value] of entries) {
    if (shortKeys) {
      payload.writeUInt16BE(Number(key) & 0xffff, offset);
      offset += 2;
    } else {
      payload.writeInt32BE(Number(key) | 0, offset);
      offset += 4;
    }
    payload.writeInt32BE(value | 0, offset);
    offset += 4;
  }
  return payload;
}

function scriptList(scripts: Array<{ scriptId: number; args?: (number | string)[] }> = []): Buffer {
  const parts: Buffer[] = [Buffer.from([scripts.length])];
  for (const script of scripts) {
    const id = Buffer.alloc(4);
    id.writeInt32BE(script.scriptId | 0);
    parts.push(id, scriptArgs(script.args ?? []));
  }
  return Buffer.concat(parts);
}

export function encodeWidgetOpenSub(targetUid: number, groupId: number, type = 1, options: {
  varps?: Record<number, number>;
  varbits?: Record<number, number>;
  hiddenUids?: number[];
  preScripts?: Array<{ scriptId: number; args?: (number | string)[] }>;
  postScripts?: Array<{ scriptId: number; args?: (number | string)[] }>;
} = {}): Buffer {
  const header = Buffer.alloc(7);
  header.writeInt32BE(targetUid | 0);
  header.writeUInt16BE(groupId & 0xffff, 4);
  header[6] = type;
  const hidden = Buffer.alloc(1 + (options.hiddenUids?.length ?? 0) * 4);
  hidden[0] = options.hiddenUids?.length ?? 0;
  options.hiddenUids?.forEach((uid, index) => hidden.writeInt32BE(uid | 0, 1 + index * 4));
  return encodeServerPacket(ServerPacketId.WIDGET_OPEN_SUB, Buffer.concat([
    header,
    intPairs(options.varps, true),
    intPairs(options.varbits, true),
    hidden,
    scriptList(options.preScripts),
    scriptList(options.postScripts),
  ]));
}

function widgetIntPacket(opcode: ServerPacketId, uid: number, value?: number): Buffer {
  const payload = Buffer.alloc(value === undefined ? 4 : 8);
  payload.writeInt32BE(uid | 0);
  if (value !== undefined) payload.writeInt32BE(value | 0, 4);
  return encodeServerPacket(opcode, payload);
}

export function encodeWidgetCloseSub(uid: number): Buffer {
  return widgetIntPacket(ServerPacketId.WIDGET_CLOSE_SUB, uid);
}

export function encodeTriggerOnDialogAbort(): Buffer {
  return encodeServerPacket(ServerPacketId.TRIGGER_ONDIALOGABORT, Buffer.alloc(0));
}

export function encodeWidgetSetText(uid: number, text: string, serverOwned?: boolean): Buffer {
  const id = Buffer.alloc(4);
  id.writeInt32BE(uid | 0);
  return encodeServerPacket(ServerPacketId.WIDGET_SET_TEXT, Buffer.concat([
    id, string(text), serverOwned === undefined ? Buffer.alloc(0) : Buffer.from([serverOwned ? 1 : 0]),
  ]));
}

/** Replace all native operation labels. Empty entries retain their operation index. */
export function encodeWidgetSetActions(uid: number, actions: ReadonlyArray<string | null | undefined>): Buffer {
  const labels = (actions ?? []).slice(0, 32).map(action => String(action ?? "").replace(/\0/g, "").slice(0, 1024));
  const header = Buffer.alloc(5);
  header.writeInt32BE(uid | 0);
  header[4] = labels.length;
  return encodeServerPacket(ServerPacketId.WIDGET_SET_ACTIONS, Buffer.concat([header, ...labels.map(string)]));
}

export function encodeWidgetSetHidden(uid: number, hidden: boolean): Buffer {
  const payload = Buffer.alloc(5);
  payload.writeInt32BE(uid | 0);
  payload[4] = hidden ? 1 : 0;
  return encodeServerPacket(ServerPacketId.WIDGET_SET_HIDDEN, payload);
}

/** Set a raw cache model, preserving the interface's camera and zoom. */
export function encodeWidgetSetModel(uid: number, modelId: number): Buffer {
  const payload = Buffer.alloc(8);
  payload.writeInt32BE(uid | 0, 0);
  payload.writeInt32BE(modelId | 0, 4);
  return encodeServerPacket(ServerPacketId.WIDGET_SET_MODEL, payload);
}

/**
 * IF_SETCOLOUR: a text or rectangle component's colour, as the game sends it: 15-bit RGB, five
 * bits each of red, green and blue (the client widens it).
 */
export function encodeWidgetSetColour(uid: number, colour: number): Buffer {
  const payload = Buffer.alloc(6);
  payload.writeInt32BE(uid | 0, 0);
  payload.writeUInt16BE(colour & 0x7fff, 4);
  return encodeServerPacket(ServerPacketId.WIDGET_SET_COLOUR, payload);
}

/** The ticks until the player's next attack, for the client's attack timer (not an OSRS packet). */
export function encodeAttackTimer(ticks: number): Buffer {
  return encodeServerPacket(ServerPacketId.ATTACK_TIMER, Buffer.from([Math.max(0, Math.min(255, ticks | 0))]));
}

/** IF_SETPOSITION: move a component within its parent, keeping its position modes. */
export function encodeWidgetSetPosition(uid: number, x: number, y: number): Buffer {
  const payload = Buffer.alloc(8);
  payload.writeInt32BE(uid | 0, 0);
  payload.writeInt16BE(x | 0, 4);
  payload.writeInt16BE(y | 0, 6);
  return encodeServerPacket(ServerPacketId.WIDGET_SET_POSITION, payload);
}

/** IF_SETANGLE: a model component's camera, its x and y angles and zoom, as the game sends it. */
export function encodeWidgetSetAngle(uid: number, angleX: number, angleY: number, zoom: number): Buffer {
  const payload = Buffer.alloc(10);
  payload.writeInt32BE(uid | 0, 0);
  payload.writeUInt16BE(angleX & 0xffff, 4);
  payload.writeUInt16BE(angleY & 0xffff, 6);
  payload.writeUInt16BE(zoom & 0xffff, 8);
  return encodeServerPacket(ServerPacketId.WIDGET_SET_ANGLE, payload);
}

/**
 * IF_SETROTATESPEED: the model's rotation speeds in graphics-cycle units. Recording 1723
 * (rev 227) sends the component uid, then one packed int with the y (yaw) speed in the high
 * short and the x speed in the low short, both signed.
 */
export function encodeWidgetSetRotateSpeed(uid: number, speedX: number, speedY: number): Buffer {
  const payload = Buffer.alloc(8);
  payload.writeInt32BE(uid | 0, 0);
  payload.writeInt32BE((((speedY | 0) & 0xffff) << 16) | ((speedX | 0) & 0xffff), 4);
  return encodeServerPacket(ServerPacketId.WIDGET_SET_ROTATE_SPEED, payload);
}

export function encodeWidgetSetItem(uid: number, itemId: number, quantity = 1): Buffer {
  const payload = Buffer.alloc(10);
  payload.writeInt32BE(uid | 0);
  // Item ids are an unsigned 16-bit field on the wire; ids above 32767 (newer
  // content) must wrap instead of throwing RangeError.
  payload.writeUInt16BE(itemId & 0xffff, 4);
  payload.writeInt32BE(quantity | 0, 6);
  return encodeServerPacket(ServerPacketId.WIDGET_SET_ITEM, payload);
}

export function encodeWidgetSetNpcHead(uid: number, npcId: number): Buffer {
  const payload = Buffer.alloc(6);
  payload.writeInt32BE(uid | 0);
  payload.writeUInt16BE(npcId & 0xffff, 4);
  return encodeServerPacket(ServerPacketId.WIDGET_SET_NPC_HEAD, payload);
}

export function encodeWidgetSetPlayerHead(uid: number): Buffer {
  return widgetIntPacket(ServerPacketId.WIDGET_SET_PLAYER_HEAD, uid);
}

export function encodeWidgetSetFlags(uid: number, flags: number): Buffer {
  return widgetIntPacket(ServerPacketId.WIDGET_SET_FLAGS, uid, flags);
}

export function encodeWidgetSetFlagsRange(uid: number, fromSlot: number, toSlot: number, flags: number): Buffer {
  const payload = Buffer.alloc(12);
  payload.writeInt32BE(uid | 0);
  payload.writeUInt16BE(fromSlot & 0xffff, 4);
  payload.writeUInt16BE(toSlot & 0xffff, 6);
  payload.writeInt32BE(flags | 0, 8);
  return encodeServerPacket(ServerPacketId.WIDGET_SET_FLAGS_RANGE, payload);
}

/** IF_SETEVENTS_V2: the flags plus a transmit mask for ops 1-32 (bit N for op N+1). */
export function encodeWidgetSetFlagsRangeV2(uid: number, fromSlot: number, toSlot: number, flags: number, ops: number): Buffer {
  const payload = Buffer.alloc(16);
  payload.writeInt32BE(uid | 0);
  payload.writeUInt16BE(fromSlot & 0xffff, 4);
  payload.writeUInt16BE(toSlot & 0xffff, 6);
  payload.writeInt32BE(flags | 0, 8);
  payload.writeInt32BE(ops | 0, 12);
  return encodeServerPacket(ServerPacketId.WIDGET_SET_FLAGS_RANGE_V2, payload);
}

export function encodeWidgetSetAnimation(uid: number, animationId: number): Buffer {
  const payload = Buffer.alloc(6);
  payload.writeInt32BE(uid | 0);
  payload.writeUInt16BE(animationId & 0xffff, 4);
  return encodeServerPacket(ServerPacketId.WIDGET_SET_ANIMATION, payload);
}

export type ScriptInventorySnapshot = {
  capacity: number;
  slots: Array<{ slot: number; itemId: number; quantity: number }>;
};

function scriptInventories(inventories?: Record<number, ScriptInventorySnapshot>): Buffer {
  if (!inventories) return Buffer.alloc(0);
  const entries = Object.entries(inventories);
  const parts: Buffer[] = [Buffer.from([entries.length])];
  for (const [inventoryId, inventory] of entries) {
    const header = Buffer.alloc(6);
    header.writeUInt16BE(Number(inventoryId) & 0xffff);
    header.writeUInt16BE(inventory.capacity & 0xffff, 2);
    header.writeUInt16BE(inventory.slots.length & 0xffff, 4);
    parts.push(
      header,
      ...inventory.slots.map(({ slot, itemId, quantity }) =>
        encodeItemSlot(slot, itemId, quantity)
      )
    );
  }
  return Buffer.concat(parts);
}

export function encodeWidgetRunScript(
  scriptId: number,
  args: (number | string | bigint)[] = [],
  varps?: Record<number, number>,
  varbits?: Record<number, number>,
  inventories?: Record<number, ScriptInventorySnapshot>
): Buffer {
  const id = Buffer.alloc(4);
  id.writeInt32BE(scriptId | 0);
  const vars = (values?: Record<number, number>) => {
    const pairs = intPairs(values);
    const count = Buffer.alloc(2);
    count.writeUInt16BE(pairs[0]);
    return Buffer.concat([count, pairs.subarray(1)]);
  };
  return encodeServerPacket(
    ServerPacketId.WIDGET_RUN_SCRIPT,
    Buffer.concat([
      id,
      scriptArgs(args),
      vars(varps),
      vars(varbits),
      scriptInventories(inventories),
    ])
  );
}

export function encodeRunClientScript(scriptId: number, args: ScriptArg[] = []): Buffer {
  const id = Buffer.alloc(2);
  id.writeUInt16BE(scriptId & 0xffff);
  return encodeServerPacket(ServerPacketId.RUN_CLIENT_SCRIPT, Buffer.concat([id, scriptArgs(args)]));
}

/**
 * A clientscript argument. An array is one of the cache's array arguments (stringarray,
 * intarray): it goes as type 3 (ints) or 4 (strings), a u16 length and the values. An empty
 * array goes as an int array.
 */
export type ScriptArg = number | string | bigint | number[] | string[];

function scriptArgs(args: ScriptArg[]): Buffer {
  const parts: Buffer[] = [Buffer.from([args.length])];
  for (const arg of args) {
    if (Array.isArray(arg)) {
      const strings = arg.length > 0 && typeof arg[0] === "string";
      const head = Buffer.alloc(3);
      head[0] = strings ? 4 : 3;
      head.writeUInt16BE(arg.length, 1);
      parts.push(head);
      for (const value of arg as (number | string)[]) {
        if (strings) parts.push(string(String(value)));
        else {
          const int = Buffer.alloc(4);
          int.writeInt32BE(Number(value) | 0);
          parts.push(int);
        }
      }
    } else if (typeof arg === "bigint") {
      const value = Buffer.alloc(9);
      value[0] = 2;
      value.writeBigInt64BE(arg, 1);
      parts.push(value);
    } else if (typeof arg === "number") {
      const value = Buffer.alloc(5);
      value[0] = 1;
      value.writeInt32BE(arg | 0, 1);
      parts.push(value);
    } else {
      parts.push(Buffer.from([0]), string(arg));
    }
  }
  return Buffer.concat(parts);
}

function encodeOpenSub(root: number, child: number, group: number, postScript?: number): Buffer {
  const fixed = Buffer.alloc(12);
  fixed.writeInt32BE((root << 16) | child, 0);
  fixed.writeUInt16BE(group, 4);
  fixed[6] = 1;
  if (postScript === undefined) return packet(ServerPacket.WIDGET_OPEN_SUB, fixed, 2);
  fixed[11] = 1;
  const script = Buffer.alloc(5);
  script.writeInt32BE(postScript, 0);
  return packet(ServerPacket.WIDGET_OPEN_SUB, Buffer.concat([fixed, script]), 2);
}

export const MAIN_INVENTORY_GROUP_ID = 149;
export const MAIN_INVENTORY_WIDGET_UID = MAIN_INVENTORY_GROUP_ID << 16;
export const MAIN_INVENTORY_SLOT_FLAGS = 0x1207fe;

// "Game client layout" dropdown on the settings side panel (116:40). Its option
// rows are CC_CREATE'd at runtime, so the client needs op1 transmit flags for
// that child range to send the selection back (mirrors OpenRune's ifSetEvents
// on the settings dropdown buttons).
export const DISPLAY_SETTINGS_DROPDOWN_BUTTONS_UID = (116 << 16) | 40;
const DISPLAY_SETTINGS_DROPDOWN_OPTION_SLOTS = 5;
const FIRST_OPTION_FLAG = 1 << 1;
// "Player/NPC 'Attack' options" dropdowns beside it (116:38, 116:39). Live sends op1 on the
// option rows 1..5 (five player options) and 1..4 (four NPC options).
export const ATTACK_PRIORITY_PLAYER_BUTTONS_UID = (116 << 16) | 38;
export const ATTACK_PRIORITY_NPC_BUTTONS_UID = (116 << 16) | 39;
const ATTACK_PRIORITY_PLAYER_OPTIONS = 5;
const ATTACK_PRIORITY_NPC_OPTIONS = 4;

/**
 * The stones with options the server answers: [tab, the tab's interface, how many options are enabled], as live sends
 * them on every gameframe (rsprox 241/911413). The logout stone's World Switcher is the client's own.
 */
const SIDE_TAB_STONE_OPTIONS: ReadonlyArray<readonly [tab: number, group: number, options: number]> = [
  [2, 629, 4], // Character Summary, Quest List, Achievement Diaries
  [5, 541, 2], // prayer filtering
  [6, 218, 2], // spell filtering
  [7, 707, 6], // Ironman Group, Chat-channel, Your Clan, View another clan, Grouping
  [8, 109, 4], // Account, Community, Useful links
  [9, 429, 2], // Ignore List / Friends List
  [11, 116, 4], // Controls, Audio, Display
];

function sideTabStoneEntries(root: number): Array<[group: number, packet: Buffer]> {
  const [frame, stones] = SIDE_TAB_STONE_CHILDREN[root] ? [root, SIDE_TAB_STONE_CHILDREN[root]] : [161, SIDE_TAB_STONE_CHILDREN[161]];
  return SIDE_TAB_STONE_OPTIONS.map(([tab, group, options]) =>
    [group, encodeWidgetSetFlags((frame << 16) | stones[tab], (2 << options) - 2)]);
}

// Side journal (quest tab) content mount, mirrored from client/common/ui/sideJournal.ts.
// The [78, 629] mount below only opens the side_journal *shell* into the root
// interface; nothing then mounts default content into the shell's own inner
// container (629:43), and the tab icon (root:61) never gets the transmit
// flags its right-click submenu (Character Summary/Quest List/Achievement
// Diaries) needs, so those clicks are silently dropped by the client. Both
// live here (rather than only in a plugin hook) because this function runs
// on every gameframe bootstrap - both the raw post-login call below and the
// second call WelcomeScreen.plugin.js makes after the "Play" button is
// clicked - and either path must leave the quest tab in a working state.
const SIDE_JOURNAL_GROUP_ID = 629;
const SIDE_JOURNAL_TAB_CONTAINER_CHILD_ID = 43;
const INTERFACE_CHARACTER_SUMMARY_ID = 712;
// The social tab is a tab bar (side_channels): the server swaps its content on each tab click,
// starting on the chat-channel (rsprox 4186, 2528). plugins/interface/SideChannels.plugin.js.
const SIDE_CHANNELS_GROUP_ID = 707;
const SIDE_CHANNELS_CONTENT_CHILD_ID = 7;
const CHAT_CHANNEL_GROUP_ID = 7;

// Account summary (712) dynamic row list, mirrored from client/common/ui/accountSummary.ts.
// Rows are CC_CREATE'd under 712:3 at runtime, so a plain widget dump only shows
// the static shell (children 0-3) - these indices come from live click logs.
const ACCOUNT_SUMMARY_ENTRY_LIST_UID = (INTERFACE_CHARACTER_SUMMARY_ID << 16) | 3;
const ACCOUNT_SUMMARY_QUESTS_ROW = 3; // op1 "Quest List"
const ACCOUNT_SUMMARY_ACHIEVEMENTS_ROW = 4; // op1 "Achievement Diaries"
const ACCOUNT_SUMMARY_COMBAT_TASKS_ROW = 5; // op1 "Combat Achievements" (the last screen used; plugins/achievements/combatachievements/)
const ACCOUNT_SUMMARY_COLLECTION_LOG_ROW = 6; // op1 "Collection Log", op2 "Collection Overview"
const ACCOUNT_SUMMARY_PLAYTIME_ROW = 7; // op1 "Reveal"

// The worn equipment tab's quiver slot (387:28): script 5026 gives it Quiver-Remove (op1),
// Fill/Swap (op2) and Examine (op10) with if_setop, and the client only sends ops the server has
// enabled. Static component, so slots -1..-1.
const EQUIPMENT_QUIVER_SLOT_UID = (387 << 16) | 28;
const EQUIPMENT_QUIVER_SLOT_FLAGS = (1 << 1) | (1 << 2) | (1 << 10);

// The prayer and spellbook filter menus (prayerbook:filtermenu, magic_spellbook:filtermenu):
// rows the cache scripts create at runtime, one per filter. Live enables op1 on each row
// right after mounting the tab (5 prayer rows, 7 spellbook rows); plugins/interface/TabFilters.
const PRAYERBOOK_FILTER_MENU_UID = (541 << 16) | 42;
const PRAYERBOOK_FILTER_LAST_ROW = 4;
const MAGIC_SPELLBOOK_FILTER_MENU_UID = (218 << 16) | 206;
const MAGIC_SPELLBOOK_FILTER_LAST_ROW = 6;

/** The login's widget flags inside the tabs, each with the component it is on (its interface is uid >>> 16). */
function gameframeFlagEntries(): Array<[number, Buffer]> {
  return [
    [EQUIPMENT_QUIVER_SLOT_UID, encodeWidgetSetFlagsRange(EQUIPMENT_QUIVER_SLOT_UID, -1, -1, EQUIPMENT_QUIVER_SLOT_FLAGS)],
    [MAIN_INVENTORY_WIDGET_UID, encodeWidgetSetFlagsRange(MAIN_INVENTORY_WIDGET_UID, 0, 27, MAIN_INVENTORY_SLOT_FLAGS)],
    [PRAYERBOOK_FILTER_MENU_UID, encodeWidgetSetFlagsRange(PRAYERBOOK_FILTER_MENU_UID, 0, PRAYERBOOK_FILTER_LAST_ROW, FIRST_OPTION_FLAG)],
    [MAGIC_SPELLBOOK_FILTER_MENU_UID, encodeWidgetSetFlagsRange(MAGIC_SPELLBOOK_FILTER_MENU_UID, 0, MAGIC_SPELLBOOK_FILTER_LAST_ROW, FIRST_OPTION_FLAG)],
    [ACCOUNT_SUMMARY_ENTRY_LIST_UID, encodeWidgetSetFlagsRange(ACCOUNT_SUMMARY_ENTRY_LIST_UID, ACCOUNT_SUMMARY_QUESTS_ROW, ACCOUNT_SUMMARY_ACHIEVEMENTS_ROW, 1 << 1)],
    [ACCOUNT_SUMMARY_ENTRY_LIST_UID, encodeWidgetSetFlagsRange(ACCOUNT_SUMMARY_ENTRY_LIST_UID, ACCOUNT_SUMMARY_COMBAT_TASKS_ROW, ACCOUNT_SUMMARY_COMBAT_TASKS_ROW, (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4))],
    [ACCOUNT_SUMMARY_ENTRY_LIST_UID, encodeWidgetSetFlagsRange(ACCOUNT_SUMMARY_ENTRY_LIST_UID, ACCOUNT_SUMMARY_COLLECTION_LOG_ROW, ACCOUNT_SUMMARY_COLLECTION_LOG_ROW, (1 << 1) | (1 << 2))],
    [ACCOUNT_SUMMARY_ENTRY_LIST_UID, encodeWidgetSetFlagsRange(ACCOUNT_SUMMARY_ENTRY_LIST_UID, ACCOUNT_SUMMARY_PLAYTIME_ROW, ACCOUNT_SUMMARY_PLAYTIME_ROW, 1 << 1)],
    [DISPLAY_SETTINGS_DROPDOWN_BUTTONS_UID, encodeWidgetSetFlagsRange(DISPLAY_SETTINGS_DROPDOWN_BUTTONS_UID, 0, DISPLAY_SETTINGS_DROPDOWN_OPTION_SLOTS, FIRST_OPTION_FLAG)],
    [ATTACK_PRIORITY_PLAYER_BUTTONS_UID, encodeWidgetSetFlagsRange(ATTACK_PRIORITY_PLAYER_BUTTONS_UID, 1, ATTACK_PRIORITY_PLAYER_OPTIONS, FIRST_OPTION_FLAG)],
    [ATTACK_PRIORITY_NPC_BUTTONS_UID, encodeWidgetSetFlagsRange(ATTACK_PRIORITY_NPC_BUTTONS_UID, 1, ATTACK_PRIORITY_NPC_OPTIONS, FIRST_OPTION_FLAG)],
  ];
}

export function encodeGameframeFlags(root: number = 161): Buffer[] {
  return [...gameframeFlagEntries(), ...sideTabStoneEntries(root)].map(([, packet]) => packet);
}

/**
 * What the login sends for one side tab, for mounting it again: the client drops an
 * interface's flags when it closes, so a tab the tutorial kept closed needs its flags (and the
 * quest tab its journal, with the character summary's) once more when it opens. Its stone's
 * options are enabled again too, as live does: a closed tab can have had them taken off.
 */
export function encodeGameframeTabSetup(group: number, root: number = 161): Buffer[] {
  const packets: Buffer[] = [];
  const groups = [group];
  if (group === SIDE_JOURNAL_GROUP_ID) {
    packets.push(encodeOpenSub(SIDE_JOURNAL_GROUP_ID, SIDE_JOURNAL_TAB_CONTAINER_CHILD_ID, INTERFACE_CHARACTER_SUMMARY_ID));
    groups.push(INTERFACE_CHARACTER_SUMMARY_ID);
  }
  if (group === SIDE_CHANNELS_GROUP_ID) {
    packets.push(encodeOpenSub(SIDE_CHANNELS_GROUP_ID, SIDE_CHANNELS_CONTENT_CHILD_ID, CHAT_CHANNEL_GROUP_ID));
  }
  for (const [uid, packet] of gameframeFlagEntries()) {
    if (groups.includes(uid >>> 16)) packets.push(packet);
  }
  for (const [tabGroup, packet] of sideTabStoneEntries(root)) {
    if (tabGroup === group) packets.push(packet);
  }
  return packets;
}

// Transient player attribute set from the handshake's clientType byte.
export const MOBILE_CLIENT_ATTRIBUTE = "mobile-client";
// The session is an official OSRS client behind the gateway (runelite-gateway/): it gets the fields the
// browser wire leaves out. Transient, set from HANDSHAKE_CAPABILITY_NATIVE_CLIENT.
export const NATIVE_CLIENT_ATTRIBUTE = "native-client";
export const HANDSHAKE_CAPABILITY_NATIVE_CLIENT = 0x1;
// The client takes a fifth argument on the chatbox search (script 750), an item param to hide. Others would hand it
// to the script, which fails on it. Transient, set from HANDSHAKE_CAPABILITY_SEARCH_HIDE_PARAM.
export const SEARCH_HIDE_PARAM_ATTRIBUTE = "client-search-hide-param";
export const HANDSHAKE_CAPABILITY_SEARCH_HIDE_PARAM = 0x2;
export const XPDROPS_ENABLED_ATTRIBUTE = "xp-drops:enabled";
// Mobile clients boot the Stock mobile toplevel (toplevel_osm); the client maps
// the standard 161 mounts onto it via cache enum 1745.
export const MOBILE_GAMEFRAME_ROOT = 601;
// Standard "Game client layout" roots: 548 fixed, 164 classic, 161 modern.
const STANDARD_GAMEFRAME_ROOTS = new Set([548, 164, 161]);

// Handheld screens are locked to the stock mobile frame: the fixed and 317
// layouts (and gilomaru-style custom frames) are not usable there, so mobile
// clients resolve to 601 even when world.json or the saved layout says
// otherwise. Every gameframe boot path resolves the root through this.
export function resolveGameframeRoot(
  player: { getAttribute(key: string): unknown },
  fallback: number = 161
): number {
  if (player.getAttribute(MOBILE_CLIENT_ATTRIBUTE) === true) return MOBILE_GAMEFRAME_ROOT;
  const saved = Number(player.getAttribute("client-layout-root"));
  return STANDARD_GAMEFRAME_ROOTS.has(saved) ? saved : fallback;
}

// The popout interface group (728): buttons for the desktop frame and for the mobile toplevel.
export const POPOUT_GROUP_ID = 728;
// osm_hotkeys (892) sits on toplevel_osm:hotkeys (601:40). Enum 1745 maps no standard 161 child
// onto that pane (161:40 is absent; 601:40 maps to itself), so the mobile boot addresses 601:40
// directly. The client leaves a mount whose group is not 161 unmapped.
export const OSM_HOTKEYS_GROUP_ID = 892;
export const MOBILE_HOTKEYS_PANE_CHILD = 40;
// popout:buttons (728:6), the desktop buttons: live enables op1 on its three right after the mount
// (every rsprox capture, 227/02137.txt:3010). popout:osm_buttons (728:37) holds the mobile toplevel's,
// each the even child before its icon (toplevel_osm_setup_popout_buttons), so op1 on 0-4.
// plugins/interface/PopoutPanel.plugin.js answers the clicks.
const POPOUT_BUTTONS_UID = (POPOUT_GROUP_ID << 16) | 6;
const POPOUT_BUTTONS_LAST_SLOT = 2;
const POPOUT_OSM_BUTTONS_UID = (POPOUT_GROUP_ID << 16) | 37;
const POPOUT_OSM_BUTTONS_LAST_SLOT = 4;

function encodePopoutButtonEvents(): Buffer[] {
  return [
    encodeWidgetSetFlagsRange(POPOUT_BUTTONS_UID, 0, POPOUT_BUTTONS_LAST_SLOT, FIRST_OPTION_FLAG),
    encodeWidgetSetFlagsRange(POPOUT_OSM_BUTTONS_UID, 0, POPOUT_OSM_BUTTONS_LAST_SLOT, FIRST_OPTION_FLAG),
  ];
}
// Minimap orbs: desktop `orbs`, and the mobile toplevel's own `orbs_osm`, laid out for the
// mobile orb art (live's Android client mounts it at toplevel_osm:orbs).
export const ORBS_GROUP_ID = 160;
export const MOBILE_ORBS_GROUP_ID = 897;

export function orbsGroupFor(root: number): number {
  return root === MOBILE_GAMEFRAME_ROOT ? MOBILE_ORBS_GROUP_ID : ORBS_GROUP_ID;
}

/** `orbs_disabled`: All Settings' "Show data orbs" (row 8) off, or a tutorial hiding them. */
export const ORBS_DISABLED_VARBIT = 4084;

/** Whether the orbs pane stays empty: live leaves the orbs closed while `orbs_disabled` is 1. */
export function dataOrbsHidden(player: { getPacketSender(): { getVarbit(id: number): number } }): boolean {
  return player.getPacketSender().getVarbit(ORBS_DISABLED_VARBIT) === 1;
}

/**
 * The gameframe a login (or the welcome screen's Play) opens. Script 876 ends it: its name and
 * world-type strings go to script 5450, which keeps them in varc strings 564 and 944 (live sends
 * "REGULAR", or "HARDCORE WORLD" on a Hardcore world). With `orbsShown` false the orbs are not
 * opened, as live logs in while `orbs_disabled` is set. Its first argument is the tick (map_clock)
 * the gameframe opens on, as live sends it: script 4687 stores it in the buff bar's varcs, and the
 * cooldowns read from a varbit (the dragonfire shield's and ward's among them) draw only once it is set.
 */
export function encodeGameframeBootstrap(playerName: string, root: number = 161, xpDropsEnabled = false, worldTypeLabel = "REGULAR", orbsShown = true, mapClock = 0): Buffer[] {
  const mounts = [
    // pm_chat -> toplevel_osrs_stretch:pm_container (93), xp_drops -> :xp_drops (9).
    // 161:7 (hud_container_back) has no fixed-layout pane, so XP drops mounted there vanished.
    // The modified stats overlay (stat_boosts_hud -> :stat_boosts_hud, 5) opens next to the buff bar.
    [96, 162], [93, 163], ...(orbsShown ? [[33, orbsGroupFor(root)]] : []), ...(xpDropsEnabled ? [[9, 122]] : []), [6, 651, 5929], [5, 708],
    [76, 593], [77, 320], [78, 629], [79, MAIN_INVENTORY_GROUP_ID], [80, 387], [81, 541],
    [82, 218], [83, SIDE_CHANNELS_GROUP_ID], [84, 109], [85, 429], [86, 182], [87, 116],
    [88, 216], [89, 239],
    // The boss HP bar HUD (hpbar_hud), as OSRS opens it at login (164:2 resizable).
    [2, 303],
    // The popout panel (popout -> toplevel_osrs_stretch:popout, 35): live opens it on every
    // login (all rsprox captures). The mobile toplevel is the one that shows it, as 601:131
    // (enum 1745); desktop uses the web sidebar, so the cache's popout reservation stays off.
    ...(root === MOBILE_GAMEFRAME_ROOT ? [[35, POPOUT_GROUP_ID]] : []),
  ];
  const cameraScript = Buffer.concat([Buffer.alloc(2), scriptArgs([])]);
  cameraScript.writeUInt16BE(626, 0);
  const rootPayload = Buffer.alloc(2);
  rootPayload.writeUInt16BE(root);
  const loginScript = Buffer.concat([Buffer.alloc(4), scriptArgs([mapClock, 0, playerName, worldTypeLabel]), Buffer.alloc(4)]);
  loginScript.writeInt32BE(876, 0);
  return [
    packet(ServerPacket.RUN_CLIENT_SCRIPT, cameraScript, 2),
    packet(ServerPacket.WIDGET_SET_ROOT, rootPayload, 0),
    // Mounts are addressed by the OSRS-stretch (161) child for every layout;
    // the client maps them onto the active root's components (pane redirects).
    ...mounts.flatMap(([child, group, postScript]) => group === POPOUT_GROUP_ID
      ? [encodeOpenSub(161, child, group, postScript), ...encodePopoutButtonEvents()]
      : [encodeOpenSub(161, child, group, postScript)]),
    // Mobile hotkey bar: cache onLoad 7408. Desktop roots never open 892.
    ...(root === MOBILE_GAMEFRAME_ROOT
      ? [encodeOpenSub(MOBILE_GAMEFRAME_ROOT, MOBILE_HOTKEYS_PANE_CHILD, OSM_HOTKEYS_GROUP_ID)]
      : []),
    encodeOpenSub(SIDE_JOURNAL_GROUP_ID, SIDE_JOURNAL_TAB_CONTAINER_CHILD_ID, INTERFACE_CHARACTER_SUMMARY_ID),
    encodeOpenSub(SIDE_CHANNELS_GROUP_ID, SIDE_CHANNELS_CONTENT_CHILD_ID, CHAT_CHANNEL_GROUP_ID),
    ...encodeGameframeFlags(root),
    packet(ServerPacket.WIDGET_RUN_SCRIPT, loginScript, 2),
  ];
}

export function encodeWelcome(tickMs: number, serverTime: number): Buffer {
  const payload = Buffer.alloc(8);
  payload.writeInt32BE(tickMs | 0, 0);
  payload.writeInt32BE(serverTime | 0, 4);
  return packet(ServerPacket.WELCOME, payload, 0);
}

export function encodeTick(tick: number, serverTime: number): Buffer {
  const payload = Buffer.alloc(8);
  payload.writeInt32BE(tick | 0, 0);
  payload.writeInt32BE(serverTime | 0, 4);
  return packet(ServerPacket.TICK, payload, 0);
}

export function encodeSound(
  soundId: number,
  options: {
    x?: number;
    y?: number;
    level?: number;
    loops?: number;
    delay?: number;
    radius?: number;
    attenuation?: number;
  } = {}
): Buffer {
  const positioned = options.x !== undefined;
  const payload = Buffer.alloc(positioned ? 13 : 8);
  let offset = 0;
  payload.writeUInt16BE(soundId & 0xffff, offset);
  offset += 2;
  payload[offset++] = positioned ? 1 : 0;
  if (positioned) {
    payload.writeUInt16BE(options.x! & 0xffff, offset);
    payload.writeUInt16BE((options.y ?? 0) & 0xffff, offset + 2);
    payload[offset + 4] = (options.level ?? 0) & 0xff;
    offset += 5;
  }
  payload[offset++] = Math.max(1, options.loops ?? 1) & 0xff;
  payload.writeUInt16BE(Math.max(0, options.delay ?? 0) & 0xffff, offset);
  offset += 2;
  payload[offset++] = Math.max(0, Math.min(31, options.radius ?? 0));
  payload[offset] = Math.max(0, Math.min(31, options.attenuation ?? 0));
  return packet(ServerPacket.SOUND, payload);
}

export function encodePlayJingle(jingleId: number, delay = 0): Buffer {
  const payload = Buffer.alloc(5);
  const value = Math.max(0, Math.min(0xffffff, delay));
  payload.writeUInt16BE(jingleId & 0xffff, 0);
  payload[2] = value >> 16;
  payload[3] = value;
  payload[4] = value >> 8;
  return packet(ServerPacket.PLAY_JINGLE, payload, 0);
}

/** MidiSongV2 fades, in client cycles (20 ms). */
export type SongFades = { fadeOutDelay: number; fadeOutSpeed: number; fadeInDelay: number; fadeInSpeed: number };
/** What live sends from one song to another (RSProx's MidiSongV2 defaults). */
export const SONG_FADE_DEFAULTS: SongFades = { fadeOutDelay: 0, fadeOutSpeed: 60, fadeInDelay: 60, fadeInSpeed: 0 };
/** What live sends with a song after silence, and with the silence right before a jingle. */
export const SONG_NO_FADES: SongFades = { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 };

export function encodePlaySong(trackId: number, fades: SongFades = SONG_FADE_DEFAULTS): Buffer {
  const payload = Buffer.alloc(10);
  payload.writeUInt16BE(trackId & 0xffff, 0);
  payload.writeUInt16BE(fades.fadeOutDelay & 0xffff, 2);
  payload.writeUInt16BE(fades.fadeOutSpeed & 0xffff, 4);
  payload.writeUInt16BE(fades.fadeInDelay & 0xffff, 6);
  payload.writeUInt16BE(fades.fadeInSpeed & 0xffff, 8);
  return packet(ServerPacket.PLAY_SONG, payload, 0);
}

export function encodeLoginResponse(
  success: boolean,
  errorCode = -1,
  error = "",
  displayName = "",
  /** A new remembered-login token, empty when none was issued. */
  loginToken = ""
): Buffer {
  const fixed = Buffer.alloc(5);
  fixed[0] = success ? 1 : 0;
  fixed.writeInt32BE(errorCode, 1);
  return packet(
    ServerPacket.LOGIN_RESPONSE,
    Buffer.concat([fixed, string(error), string(displayName), string(loginToken)])
  );
}

export interface CharacterListEntry {
  name: string;
  combatLevel: number;
  totalLevel: number;
  lastPlayedAt: number;
  primary: boolean;
  hasSave: boolean;
}

export function encodeCharacterList(
  maxCharacters: number,
  defaultIndex: number,
  entries: CharacterListEntry[]
): Buffer {
  const parts: Buffer[] = [Buffer.from([maxCharacters, defaultIndex, entries.length])];
  for (const entry of entries) {
    const fixed = Buffer.alloc(12);
    fixed[0] = entry.combatLevel;
    fixed.writeUInt16BE(entry.totalLevel, 1);
    fixed.writeBigInt64BE(BigInt(entry.lastPlayedAt), 3);
    fixed[11] = (entry.primary ? 1 : 0) | (entry.hasSave ? 2 : 0);
    parts.push(string(entry.name), fixed);
  }
  return packet(ServerPacket.CHARACTER_LIST, Buffer.concat(parts), 2);
}

export function encodeCharacterResult(ok: boolean, code: number, message: string): Buffer {
  return packet(
    ServerPacket.CHARACTER_RESULT,
    Buffer.concat([Buffer.from([ok ? 1 : 0, code]), string(message)])
  );
}

export function encodeHandshake(
  id: number,
  name: string,
  isAdmin: boolean,
  appearance?: PlayerAppearance,
  chatIcons: readonly number[] = [],
  membersWorld: boolean = true
): Buffer {
  const idBuffer = Buffer.alloc(4);
  idBuffer.writeInt32BE(id, 0);
  const appearanceParts: Buffer[] = [Buffer.from([appearance ? 1 : 0])];
  if (appearance) {
    appearanceParts.push(Buffer.from([appearance.gender & 0xff]));
    for (const values of [appearance.colors, appearance.kits, appearance.equip]) {
      appearanceParts.push(Buffer.from([values.length & 0xff]));
      if (values === appearance.colors) {
        appearanceParts.push(Buffer.from(values.map((value) => value & 0xff)));
      } else {
        const shorts = Buffer.alloc(values.length * 2);
        values.forEach((value, index) => shorts.writeUInt16BE(value & 0xffff, index * 2));
        appearanceParts.push(shorts);
      }
    }
  }
  const icons = chatIcons
    .filter((icon) => Number.isInteger(icon) && icon >= 0 && icon <= 255)
    .slice(0, 255);
  return packet(
    ServerPacket.HANDSHAKE,
    Buffer.concat([
      idBuffer,
      string(name),
      ...appearanceParts,
      Buffer.from([icons.length, ...icons]),
      string(""),
      Buffer.from([isAdmin ? 1 : 0]),
      Buffer.from([membersWorld ? 1 : 0]),
    ])
  );
}

export function encodeInitialPlayerSync(
  localIndex: number,
  tileX: number,
  tileY: number,
  level: number,
  loopCycle: number
): Buffer {
  const writer = new BitWriter();
  writer.writeBits(1, 1); // local player has movement
  writer.writeBits(1, 0); // no update block; appearance arrived in handshake
  writer.writeBits(2, 3); // teleport
  writer.writeBits(1, 1); // absolute displacement from initial 0,0
  writer.writeBits(
    30,
    (((level & 3) << 28) | ((tileX & 0x3fff) << 14) | (tileY & 0x3fff)) >>> 0
  );
  writer.alignToByte();
  // Passes two and three contain no matching indices. Pass four skips every
  // empty player slot after the first one.
  writer.alignToByte();
  writer.alignToByte();
  writer.writeBits(1, 0);
  writer.writeBits(2, 3);
  writer.writeBits(11, 2045);
  const sync = writer.toBuffer();

  const baseX = Math.max(0, (tileX - 48) & ~7);
  const baseY = Math.max(0, (tileY - 48) & ~7);
  const header = Buffer.alloc(12);
  header.writeUInt16BE(baseX, 0);
  header.writeUInt16BE(baseY, 2);
  header.writeUInt16BE(localIndex, 4);
  header.writeInt32BE(loopCycle | 0, 6);
  header.writeUInt16BE(sync.length, 10);
  return packet(ServerPacket.PLAYER_SYNC, Buffer.concat([header, sync]), 2);
}

const RUN_DIRECTIONS = [
  "-2,-2", "-1,-2", "0,-2", "1,-2", "2,-2", "-2,-1", "2,-1", "-2,0",
  "2,0", "-2,1", "2,1", "-2,2", "-1,2", "0,2", "1,2", "2,2",
];

export function createPlayerSyncState(
  localIndex: number,
  tile: Tile
): PlayerSyncState {
  const flags = new Uint8Array(2048);
  const active = new Uint16Array(2048);
  const empty = new Uint16Array(2048);
  active[0] = localIndex;
  let emptyCount = 0;
  for (let index = 1; index < 2048; index++) {
    if (index === localIndex) continue;
    flags[index] = 1; // mirrors the empty-slot skip in the initial sync packet
    empty[emptyCount++] = index;
  }
  return {
    flags,
    active,
    activeCount: 1,
    empty,
    emptyCount,
    regions: new Int32Array(2048),
    lastTiles: new Map([[localIndex, { ...tile }]]),
    movementTypes: new Map([[localIndex, 1]]),
    interactionIndices: new Map(),
    worldViews: new Map(),
    viewPositions: new Int16Array(2048).fill(-1),
    movementChanged: new Uint8Array(2048),
    movementDx: new Int16Array(2048),
    movementDy: new Int16Array(2048),
    movementPlaneDelta: new Uint8Array(2048),
    nextMovementTypes: new Uint8Array(2048),
    updateBlocks: [],
  };
}

export function createNpcSyncState(): NpcSyncState {
  return {
    indices: [], lastTiles: new Map(), typeIds: new Map(), headIcons: new Map(),
    interactionIndices: new Map(), worldViews: new Map(), enabledOps: new Map(),
  };
}

/** rsprot PlayerAppearanceEncoder: flags short, then each marked wearpos's customisation. */
function writeAppearanceCustomisations(
  appearance: PlayerAppearance,
  short: (value: number) => void,
  byte: (value: number) => void
): void {
  const slots = (appearance.npcTransformationId ?? -1) >= 0 ? [] : appearance.customisations ?? [];
  let flags = 0;
  const pending: AppearanceCustomisation[] = [];
  for (const slot of slots) {
    if (!slot || slot.wearpos < 0 || slot.wearpos > 11 || !slot.textures?.length) continue;
    flags |= 1 << (12 - slot.wearpos);
    pending.push(slot);
  }
  short(flags);
  pending.sort((a, b) => a.wearpos - b.wearpos);
  for (const slot of pending) {
    byte(0x2); // retextures only; colour stays on the item variant
    byte(slot.textures.length);
    for (const [index, value] of slot.textures) {
      byte(index);
      short(value);
    }
  }
}

export function encodePlayerAppearance(
  appearance: PlayerAppearance,
  name: string,
  combatLevel: number,
  skillLevel: number,
  animations: number[]
): Buffer {
  const bytes: number[] = [];
  const byte = (value: number) => bytes.push(value & 0xff);
  const short = (value: number) => {
    bytes.push((value >>> 8) & 0xff, value & 0xff);
  };
  const int = (value: number) => {
    bytes.push((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
  };
  const text = (value: string) => {
    bytes.push(...cp1252(value), 0);
  };
  const itemSlots: Record<number, number> = {
    0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 7: 7, 9: 9, 10: 10,
  };
  const kitSlots: Record<number, number> = {
    4: 2, 6: 3, 7: 5, 8: 0, 9: 4, 10: 6, 11: 1,
  };
  const equipmentSlot = (wireSlot: number): number => {
    const itemSlot = itemSlots[wireSlot];
    const itemId = wireSlot === 11 ? appearance.jawItem ?? -1
      : itemSlot === undefined ? -1 : appearance.equip[itemSlot] ?? -1;
    if (itemId >= 0) return itemId + 2048;
    const kitSlot = kitSlots[wireSlot];
    const kitId = kitSlot === undefined ? -1 : appearance.kits[kitSlot] ?? -1;
    return kitId >= 0 ? kitId + 256 : 0;
  };

  byte(appearance.gender);
  byte(appearance.headIcons?.skull ?? -1);
  byte(appearance.headIcons?.prayer ?? -1);
  if ((appearance.npcTransformationId ?? -1) >= 0) {
    short(0xffff);
    short(appearance.npcTransformationId!);
  } else {
    for (let copy = 0; copy < 2; copy++) {
      for (let slot = 0; slot < 12; slot++) {
        const value = equipmentSlot(slot);
        if (value === 0) byte(0);
        else short(value);
      }
    }
  }
  for (let index = 0; index < 5; index++) byte(appearance.colors[index] ?? 0);
  for (let index = 0; index < 7; index++) short(animations[index] ?? 0xffff);
  text(name);
  byte(combatLevel);
  short(skillLevel);
  byte(appearance.hidden ? 1 : 0);
  writeAppearanceCustomisations(appearance, short, byte);
  text("");
  text("");
  text("");
  byte(appearance.pronouns ?? appearance.gender);
  int(appearance.equipQty?.[13] ?? 0);
  int(appearance.equip[13] ?? -1);
  int(appearance.equip[12] ?? -1);
  int(appearance.equipQty?.[3] ?? 0);
  return Buffer.from(bytes);
}

function writeSkipCount(writer: BitWriter, count: number): void {
  if (count === 0) writer.writeBits(2, 0);
  else if (count < 32) {
    writer.writeBits(2, 1);
    writer.writeBits(5, count);
  } else if (count < 256) {
    writer.writeBits(2, 2);
    writer.writeBits(8, count);
  } else {
    writer.writeBits(2, 3);
    writer.writeBits(11, count);
  }
}

const PLAYER_MASK = {
  FORCED_CHAT: 0x01,
  FACE_DIR: 0x02,
  APPEARANCE: 0x04,
  ANIMATION: 0x08,
  HIT: 0x20,
  FACE_ENTITY: 0x40,
  FORCE_MOVEMENT: 0x400,
  MOVEMENT_TYPE: 0x1000,
  TINT: 0x200,
  MOVEMENT_FLAG: 0x2000,
  SPOT_ANIM: 0x10000,
} as const;

const NPC_MASK = {
  FACE_ENTITY: 0x08,
  ANIMATION: 0x10,
  HIT: 0x20,
  FORCED_CHAT: 0x40,
  HEAD_ICONS: 0x200,
  EXACT_MOVE: 0x400,
  FACE_TILE: 0x800,
  MODEL_CUSTOMISATION: 0x1000,
  BASE_ANIMATIONS: 0x2000,
  TRANSPARENCY: 0x8000,
  ENABLED_OPS: 0x2,
  SPOT_ANIM: 0x20000,
  TINT: 0x100,
  TYPE_CUSTOMISATION: 0x40000,
  FACE_ANGLE: 0x80000,
} as const;

/** TYPE_CUSTOMISATION's leading flags: which fields follow. None resets the customisation. */
const NPC_TYPE_CUSTOMISATION = { MODELS: 0x1, RECOLOURS: 0x2, NAME: 0x4, COMBAT_LEVEL: 0x8, NO_OPS: 0x10, SIZE: 0x20, LIKE: 0x40 } as const;

/** Overhead prayer icons (sprite group headicons_prayer); an NPC's head icon is an index in it. */
const HEADICONS_PRAYER_ARCHIVE = 440;

function writeMask(bytes: number[], rawMask: number): void {
  const third = (rawMask & 0xffff0000) !== 0;
  const second = third || (rawMask & 0xff00) !== 0;
  const mask = third ? rawMask | 0x4000 : rawMask;
  bytes.push((mask & 0xff) | (second ? 0x80 : 0));
  if (second) bytes.push((mask >>> 8) & 0xff);
  if (third) bytes.push((mask >>> 16) & 0xff);
}

function byteA(bytes: number[], value: number): void {
  bytes.push((value + 128) & 0xff);
}

function byteC(bytes: number[], value: number): void {
  bytes.push((-value) & 0xff);
}

function byteS(bytes: number[], value: number): void {
  bytes.push((128 - value) & 0xff);
}

function shortBE(bytes: number[], value: number): void {
  bytes.push((value >>> 8) & 0xff, value & 0xff);
}

function shortLE(bytes: number[], value: number): void {
  bytes.push(value & 0xff, (value >>> 8) & 0xff);
}

function shortBEA(bytes: number[], value: number): void {
  bytes.push((value >>> 8) & 0xff, (value + 128) & 0xff);
}

function shortLEA(bytes: number[], value: number): void {
  bytes.push((value + 128) & 0xff, (value >>> 8) & 0xff);
}

function intME(bytes: number[], value: number): void {
  bytes.push((value >>> 8) & 0xff, value & 0xff, (value >>> 24) & 0xff, (value >>> 16) & 0xff);
}

function smart(bytes: number[], value: number): void {
  const safe = Math.max(0, Math.min(32767, value | 0));
  if (safe < 128) bytes.push(safe);
  else shortBE(bytes, safe + 32768);
}

function writeText(bytes: number[], value: string): void {
  bytes.push(...cp1252(value), 0);
}

function scaledHealth(health: HealthView): number {
  const width = health.bar?.width ?? 30;
  if (health.current <= 0 || health.max <= 0) return 0;
  return Math.max(1, Math.min(width, Math.floor((health.current * width) / health.max)));
}

function writeHits(bytes: number[], view: ActorUpdateView, npc: boolean): void {
  const hits = view.hits?.slice(0, 255) ?? [];
  if (npc) byteS(bytes, hits.length);
  else byteC(bytes, hits.length);
  for (const hit of hits) {
    smart(bytes, hit.type);
    smart(bytes, hit.damage);
    smart(bytes, hit.delay ?? 0);
  }
  const health = view.health;
  const bars = npc ? view.bars ?? [] : [];
  const count = Math.min(255, (health ? 1 : 0) + bars.length);
  if (npc) byteA(bytes, count);
  else byteC(bytes, count);
  if (health) {
    smart(bytes, health.bar?.id ?? 0);
    smart(bytes, 0);
    smart(bytes, 0);
    const value = scaledHealth(health);
    if (npc) byteC(bytes, value);
    else bytes.push(value);
  }
  for (const bar of bars.slice(0, count - (health ? 1 : 0))) writeHeadbar(bytes, bar);
}

/** One NPC headbar: id, duration (32767 removes it), delay, fill and, when it moves, its end. */
function writeHeadbar(bytes: number[], bar: HeadbarView): void {
  smart(bytes, bar.id);
  if (bar.remove) {
    smart(bytes, 32767);
    return;
  }
  const duration = Math.max(0, Math.min(32766, bar.duration ?? 0));
  smart(bytes, duration);
  smart(bytes, Math.max(0, bar.delay ?? 0));
  byteC(bytes, (bar.fill ?? 0) & 0xff);
  if (duration > 0) byteS(bytes, (bar.endFill ?? bar.fill ?? 0) & 0xff);
}

function playerUpdateMask(
  view: PlayerView,
  writeMovementType: boolean,
  writeAppearance: boolean,
  writeInteraction: boolean
): number {
  return (view.forcedChat !== undefined ? PLAYER_MASK.FORCED_CHAT : 0) |
    (view.faceDirection !== undefined ? PLAYER_MASK.FACE_DIR : 0) |
    (writeAppearance ? PLAYER_MASK.APPEARANCE : 0) |
    (view.animation ? PLAYER_MASK.ANIMATION : 0) |
    (view.hits || view.health ? PLAYER_MASK.HIT : 0) |
    (writeInteraction ? PLAYER_MASK.FACE_ENTITY : 0) |
    (view.forcedMovement ? PLAYER_MASK.FORCE_MOVEMENT : 0) |
    (writeMovementType ? PLAYER_MASK.MOVEMENT_TYPE : 0) |
    (view.resetPath || view.temporaryMovementType !== undefined ? PLAYER_MASK.MOVEMENT_FLAG : 0) |
    (view.tint ? PLAYER_MASK.TINT : 0) |
    (view.graphics?.length ? PLAYER_MASK.SPOT_ANIM : 0);
}

function npcUpdateMask(view: NpcView, writeInteraction: boolean, writeHeadIcon = false, writeEnabledOps = false): number {
  return (writeInteraction ? NPC_MASK.FACE_ENTITY : 0) |
    (writeEnabledOps ? NPC_MASK.ENABLED_OPS : 0) |
    (writeHeadIcon ? NPC_MASK.HEAD_ICONS : 0) |
    (view.animation ? NPC_MASK.ANIMATION : 0) |
    (view.hits || view.health || view.bars?.length ? NPC_MASK.HIT : 0) |
    (view.forcedChat !== undefined ? NPC_MASK.FORCED_CHAT : 0) |
    (view.tint ? NPC_MASK.TINT : 0) |
    (view.exactMove ? NPC_MASK.EXACT_MOVE : 0) |
    (view.faceTile ? NPC_MASK.FACE_TILE : 0) |
    (view.modelCustomisation ? NPC_MASK.MODEL_CUSTOMISATION : 0) |
    (view.baseAnimations ? NPC_MASK.BASE_ANIMATIONS : 0) |
    (view.transparency ? NPC_MASK.TRANSPARENCY : 0) |
    (view.graphics?.length ? NPC_MASK.SPOT_ANIM : 0) |
    (view.typeCustomisation ? NPC_MASK.TYPE_CUSTOMISATION : 0) |
    (view.faceAngle ? NPC_MASK.FACE_ANGLE : 0);
}

/** A flags byte, then the flagged fields: model ids, recolour pairs, a name, a combat level, a size in thousandths, a type to look like. */
function writeTypeCustomisation(bytes: number[], view: NpcTypeCustomisationView): void {
  const { MODELS, RECOLOURS, NAME, COMBAT_LEVEL, NO_OPS, SIZE, LIKE } = NPC_TYPE_CUSTOMISATION;
  const flags = (view.models ? MODELS : 0) | (view.recolours ? RECOLOURS : 0) |
    (view.name !== undefined ? NAME : 0) | (view.combatLevel !== undefined ? COMBAT_LEVEL : 0) | (view.noOps ? NO_OPS : 0) |
    (view.size !== undefined ? SIZE : 0) | (view.like !== undefined ? LIKE : 0);
  bytes.push(flags);
  if (view.models) {
    bytes.push(view.models.length & 0xff);
    for (const model of view.models) shortBE(bytes, model & 0xffff);
  }
  if (view.recolours) {
    bytes.push(view.recolours.length & 0xff);
    for (const { from, to } of view.recolours) {
      shortBE(bytes, from & 0xffff);
      shortBE(bytes, to & 0xffff);
    }
  }
  if (view.name !== undefined) writeText(bytes, view.name);
  if (view.combatLevel !== undefined) shortBE(bytes, view.combatLevel & 0xffff);
  if (view.size !== undefined) shortBE(bytes, Math.round(view.size * 1000) & 0xffff);
  if (view.like !== undefined) shortBE(bytes, view.like & 0xffff);
}

/** The forced-movement fields, as players' forced movement writes them. */
function writeForcedMovement(bytes: number[], movement: ForcedMovementView): void {
  byteS(bytes, movement.startDeltaX);
  bytes.push(movement.startDeltaY & 0xff, movement.endDeltaX & 0xff);
  byteA(bytes, movement.endDeltaY);
  shortBEA(bytes, movement.startCycleOffset);
  shortBE(bytes, movement.endCycleOffset);
  shortLEA(bytes, movement.direction & 2047);
}

function writePlayerUpdateBlock(
  view: PlayerView,
  writeMovementType: boolean,
  movementType: 1 | 2 | undefined,
  writeAppearance: boolean,
  writeInteraction: boolean
): Buffer {
  const bytes: number[] = [];
  const mask = playerUpdateMask(view, writeMovementType, writeAppearance, writeInteraction);
  writeMask(bytes, mask);
  if (view.forcedChat !== undefined) writeText(bytes, view.forcedChat);
  if (view.faceDirection !== undefined) shortLE(bytes, view.faceDirection & 2047);
  if (writeInteraction) {
    const target = (view.interactionIndex ?? -1) < 0 ? 0xffffff : view.interactionIndex! & 0xffffff;
    shortBE(bytes, target & 0xffff);
    bytes.push((target >>> 16) & 0xff);
  }
  if (view.animation) {
    shortLEA(bytes, view.animation.id < 0 ? 0xffff : view.animation.id);
    bytes.push(view.animation.delay & 0xff);
  }
  if (view.hits || view.health) writeHits(bytes, view, false);
  if (writeMovementType) byteC(bytes, movementType ?? 0);
  if (writeAppearance) {
    const length = Math.min(255, view.appearance.length);
    byteC(bytes, length);
    bytes.push(...view.appearance.subarray(0, length));
  }
  if (view.forcedMovement) writeForcedMovement(bytes, view.forcedMovement);
  if (view.resetPath || view.temporaryMovementType !== undefined)
    byteS(bytes, view.resetPath ? 127 : view.temporaryMovementType!);
  if (view.graphics?.length) {
    byteA(bytes, view.graphics.length);
    for (const graphic of view.graphics) {
      bytes.push((graphic.slot ?? 0) & 0xff);
      shortBE(bytes, graphic.id < 0 ? 0xffff : graphic.id);
      intME(bytes, ((graphic.height & 0xffff) << 16) | (graphic.delay & 0xffff));
    }
  }
  if (view.tint) {
    shortLE(bytes, view.tint.startCycle & 0xffff);
    shortLE(bytes, view.tint.endCycle & 0xffff);
    byteS(bytes, view.tint.hue);
    bytes.push(view.tint.saturation & 0xff);
    byteA(bytes, view.tint.lightness);
    byteC(bytes, view.tint.weight);
  }
  return Buffer.from(bytes);
}

function writeNpcUpdateBlock(view: NpcView, writeInteraction: boolean, writeHeadIcon = false, writeEnabledOps = false): Buffer {
  const bytes: number[] = [];
  const mask = npcUpdateMask(view, writeInteraction, writeHeadIcon, writeEnabledOps);
  writeMask(bytes, mask);
  // Our own mask bit (0x2), the byte straight after the mask, plus 128. The gateway re-encodes it
  // into the real protocol's OPS block (mask 0x8000, the same byte); the web client only decodes it.
  if (writeEnabledOps) byteA(bytes, view.enabledOps! & 0x1f);
  if (writeInteraction) {
    const target = (view.interactionIndex ?? -1) < 0 ? 0xffffff : view.interactionIndex! & 0xffffff;
    shortLEA(bytes, target);
    byteA(bytes, target >>> 16);
  }
  if (view.hits || view.health || view.bars?.length) writeHits(bytes, view, true);
  if (view.forcedChat !== undefined) writeText(bytes, view.forcedChat);
  if (view.tint) {
    // After the say text, as the client reads an NPC's blocks (not the player block's order).
    shortBEA(bytes, view.tint.startCycle & 0xffff);
    shortBEA(bytes, view.tint.endCycle & 0xffff);
    byteC(bytes, view.tint.hue);
    byteS(bytes, view.tint.saturation);
    byteC(bytes, view.tint.lightness);
    byteS(bytes, view.tint.weight);
  }
  if (view.graphics?.length) {
    bytes.push(view.graphics.length);
    for (const graphic of view.graphics) {
      byteA(bytes, (graphic.slot ?? 0) & 0xff);
      shortLE(bytes, graphic.id < 0 ? 0xffff : graphic.id);
      intME(bytes, ((graphic.height & 0xffff) << 16) | (graphic.delay & 0xffff));
    }
  }
  if (view.animation) {
    shortBE(bytes, view.animation.id < 0 ? 0xffff : view.animation.id);
    bytes.push(view.animation.delay & 0xff);
  }
  if (writeHeadIcon) {
    // A count of icons, each a sprite group and an index in it (none clears them).
    const icon = view.headIcon ?? -1;
    bytes.push(icon >= 0 ? 1 : 0);
    if (icon >= 0) {
      shortBE(bytes, HEADICONS_PRAYER_ARCHIVE);
      bytes.push(icon & 0xff);
    }
  }
  if (view.exactMove) writeForcedMovement(bytes, view.exactMove);
  if (view.faceTile) {
    shortBE(bytes, view.faceTile.x & 0xffff);
    shortBE(bytes, view.faceTile.y & 0xffff);
  }
  if (view.modelCustomisation) {
    bytes.push(view.modelCustomisation.length & 0xff);
    for (const entry of view.modelCustomisation) {
      bytes.push(entry.slot & 0xff);
      shortLE(bytes, entry.modelId & 0xffff);
    }
  }
  if (view.baseAnimations) {
    bytes.push(view.baseAnimations.length & 0xff);
    for (const entry of view.baseAnimations) {
      bytes.push(entry.slot & 0xff);
      shortBE(bytes, entry.seqId < 0 ? 0xffff : entry.seqId);
    }
  }
  if (view.transparency) {
    // Start and end cycles into the tick, the transparency it fades from (0xffff: its current
    // look) and to: 0 opaque, 255 invisible.
    shortBE(bytes, view.transparency.startCycles & 0xffff);
    shortBE(bytes, view.transparency.endCycles & 0xffff);
    shortBE(bytes, view.transparency.from < 0 ? 0xffff : view.transparency.from & 0xff);
    bytes.push(view.transparency.to & 0xff);
  }
  if (view.typeCustomisation) writeTypeCustomisation(bytes, view.typeCustomisation);
  if (view.faceAngle) {
    shortBE(bytes, view.faceAngle.angle & 2047);
    bytes.push(view.faceAngle.instant ? 1 : 0);
  }
  return Buffer.from(bytes);
}

export function encodePlayerSync(
  localIndex: number,
  baseX: number,
  baseY: number,
  loopCycle: number,
  views: PlayerView[],
  state: PlayerSyncState
): Buffer {
  const writer = new BitWriter();
  const viewPositions = state.viewPositions;
  viewPositions.fill(-1);
  for (let position = 0; position < views.length; position++) {
    const index = views[position].index;
    if (index > 0 && index < 2048 && viewPositions[index] < 0) {
      // Movement can't carry a world view: a known player boarding or leaving a boat is
      // removed this frame and added back with their new world view the next.
      if (index !== localIndex && state.lastTiles.has(index) &&
        (state.worldViews.get(index) ?? -1) !== (views[position].worldView ?? -1)) {
        continue;
      }
      viewPositions[index] = position;
    }
  }
  const viewAt = (index: number): PlayerView | undefined => views[viewPositions[index]];
  const localView = viewAt(localIndex);
  if (!localView) throw new Error("player sync is missing its local player");

  for (let position = 0; position < views.length; position++) {
    const view = views[position];
    const index = view.index;
    if (index <= 0 || index >= 2048 || viewPositions[index] !== position) continue;
    const from = state.lastTiles.get(index);
    if (!from) {
      state.movementChanged[index] = 1;
      state.movementDx[index] = 0;
      state.movementDy[index] = 0;
      state.movementPlaneDelta[index] = 0;
      state.nextMovementTypes[index] = 0;
      continue;
    }
    const tile = view.forcedMovementEnd && !view.forcedMovement ? view.forcedMovementEnd : view;
    const dx = tile.x - from.x;
    const dy = tile.y - from.y;
    const planeDelta = (tile.level - from.level) & 3;
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    state.movementChanged[index] = dx !== 0 || dy !== 0 || planeDelta !== 0 ? 1 : 0;
    state.movementDx[index] = dx;
    state.movementDy[index] = dy;
    state.movementPlaneDelta[index] = planeDelta;
    state.nextMovementTypes[index] = planeDelta === 0 && distance > 0 && distance <= 2
      ? view.movementType ?? (distance === 2 ? 2 : 1)
      : 0;
  }

  const updateBlocks = state.updateBlocks;
  updateBlocks.length = 0;
  const wantsInteractionWrite = (index: number, view: PlayerView): boolean =>
    state.interactionIndices.get(index) !== (view.interactionIndex ?? -1);

  const needsBlock = (index: number): boolean => {
    const view = viewAt(index);
    if (!view) return false;
    const nextType = state.nextMovementTypes[index] as 0 | 1 | 2;
    const writeMovementType = nextType !== 0 && state.movementTypes.get(index) !== nextType;
    return playerUpdateMask(
      view,
      writeMovementType,
      view.appearanceDirty === true,
      wantsInteractionWrite(index, view)
    ) !== 0;
  };
  const shouldUpdatePlayer = (index: number): boolean =>
    viewPositions[index] < 0 || state.movementChanged[index] !== 0 || needsBlock(index);

  const appendUpdateBlock = (index: number, forceAppearance = false): void => {
    const view = viewAt(index);
    if (!view) return;
    const nextType = state.nextMovementTypes[index] as 0 | 1 | 2;
    const writeMovementType = nextType !== 0 && state.movementTypes.get(index) !== nextType;
    const writeAppearance = forceAppearance || view.appearanceDirty === true;
    const writeInteraction = wantsInteractionWrite(index, view);
    updateBlocks.push(
      writePlayerUpdateBlock(
        view,
        writeMovementType,
        nextType === 0 ? undefined : nextType,
        writeAppearance,
        writeInteraction
      )
    );
  };

  const writePlayerUpdate = (index: number): void => {
    const view = viewAt(index);
    const block = !!view && needsBlock(index);
    writer.writeBits(1, block ? 1 : 0);
    if (!view) {
      writer.writeBits(2, 0);
      writer.writeBits(1, 0);
      const last = state.lastTiles.get(index);
      if (last) state.regions[index] = ((last.level & 3) << 28) |
        (((last.x >>> 13) & 0xff) << 14) | ((last.y >>> 13) & 0xff);
      return;
    }
    const dx = state.movementDx[index];
    const dy = state.movementDy[index];
    const planeDelta = state.movementPlaneDelta[index];
    if (state.movementChanged[index] === 0) writer.writeBits(2, 0);
    else if (planeDelta === 0 && Math.max(Math.abs(dx), Math.abs(dy)) === 1 &&
      state.nextMovementTypes[index] !== 2) {
      const direction = [0, 1, 2, 3, -1, 4, 5, 6, 7][(dy + 1) * 3 + dx + 1];
      writer.writeBits(2, 1);
      writer.writeBits(3, direction);
    } else {
      const runDirection = planeDelta === 0 && state.nextMovementTypes[index] === 2
        ? RUN_DIRECTIONS.indexOf(`${dx},${dy}`)
        : -1;
      if (runDirection >= 0) {
        writer.writeBits(2, 2);
        writer.writeBits(4, runDirection);
      } else {
        writer.writeBits(2, 3);
        if (dx >= -16 && dx <= 15 && dy >= -16 && dy <= 15) {
          writer.writeBits(1, 0);
          writer.writeBits(12, (planeDelta << 10) | ((dx & 0x1f) << 5) | (dy & 0x1f));
        } else {
          writer.writeBits(1, 1);
          writer.writeBits(30, ((planeDelta << 28) |
            ((dx & 0x3fff) << 14) | (dy & 0x3fff)) >>> 0);
        }
      }
    }
    if (block) appendUpdateBlock(index);
  };

  const writeExternalUpdate = (index: number): void => {
    const view = viewAt(index)!;
    const packedRegion = ((view.level & 3) << 28) |
      (((view.x >>> 13) & 0xff) << 14) | ((view.y >>> 13) & 0xff);
    writer.writeBits(2, 0);
    writer.writeBits(1, state.regions[index] === packedRegion ? 0 : 1);
    if (state.regions[index] !== packedRegion) {
      const current = state.regions[index];
      const planeDelta = ((packedRegion >>> 28) - (current >>> 28)) & 3;
      const dx = (((packedRegion >>> 14) & 0xff) - ((current >>> 14) & 0xff)) & 0xff;
      const dy = ((packedRegion & 0xff) - (current & 0xff)) & 0xff;
      writer.writeBits(2, 3);
      writer.writeBits(18, (planeDelta << 16) | (dx << 8) | dy);
      state.regions[index] = packedRegion;
    }
    writer.writeBits(13, view.x & 0x1fff);
    writer.writeBits(13, view.y & 0x1fff);
    writer.writeBits(1, view.worldView != null ? 1 : 0);
    if (view.worldView != null) writer.writeBits(16, view.worldView);
    writer.writeBits(1, 1); // appearance follows
    appendUpdateBlock(index, true);
  };

  const writePass = (
    indices: Uint16Array,
    count: number,
    wantBit: 0 | 1,
    shouldUpdate: (index: number) => boolean,
    writeUpdate: (index: number) => void,
    markUpdated: boolean
  ): void => {
    let skip = 0;
    for (let offset = 0; offset < count; offset++) {
      const index = indices[offset];
      if ((state.flags[index] & 1) !== wantBit) continue;
      if (skip > 0) {
        skip--;
        state.flags[index] |= 2;
        continue;
      }
      if (shouldUpdate(index)) {
        writer.writeBits(1, 1);
        writeUpdate(index);
        if (markUpdated) state.flags[index] |= 2;
        continue;
      }
      let run = 0;
      for (let next = offset + 1; next < count && run < 2047; next++) {
        const nextIndex = indices[next];
        if ((state.flags[nextIndex] & 1) !== wantBit) continue;
        if (shouldUpdate(nextIndex)) break;
        run++;
      }
      writer.writeBits(1, 0);
      writeSkipCount(writer, run);
      state.flags[index] |= 2;
      skip = run;
    }
  };

  writePass(state.active, state.activeCount, 0, shouldUpdatePlayer, writePlayerUpdate, false);
  writer.alignToByte();
  writePass(state.active, state.activeCount, 1, shouldUpdatePlayer, writePlayerUpdate, false);
  writer.alignToByte();
  writePass(state.empty, state.emptyCount, 1, (index) => viewPositions[index] >= 0, writeExternalUpdate, true);
  writer.alignToByte();
  writePass(state.empty, state.emptyCount, 0, (index) => viewPositions[index] >= 0, writeExternalUpdate, true);

  for (let offset = 0; offset < state.activeCount; offset++) {
    const index = state.active[offset];
    if (viewPositions[index] >= 0) continue;
    state.lastTiles.delete(index);
    state.movementTypes.delete(index);
    state.interactionIndices.delete(index);
    state.worldViews.delete(index);
  }

  state.activeCount = 0;
  state.emptyCount = 0;
  for (let index = 1; index < 2048; index++) {
    state.flags[index] >>>= 1;
    if (viewPositions[index] >= 0) state.active[state.activeCount++] = index;
    else state.empty[state.emptyCount++] = index;
  }

  for (let offset = 0; offset < state.activeCount; offset++) {
    const index = state.active[offset];
    const view = viewAt(index)!;
    const nextType = state.nextMovementTypes[index] as 0 | 1 | 2;
    const tile = view.forcedMovementEnd ?? view;
    const previousTile = state.lastTiles.get(index);
    if (previousTile) {
      previousTile.x = tile.x;
      previousTile.y = tile.y;
      previousTile.level = tile.level;
    } else {
      state.lastTiles.set(index, { x: tile.x, y: tile.y, level: tile.level });
    }
    if (nextType !== 0) state.movementTypes.set(index, nextType);
    state.interactionIndices.set(index, view.interactionIndex ?? -1);
    state.worldViews.set(index, view.worldView ?? -1);
  }

  updateBlocks.unshift(writer.toBuffer());
  const sync = Buffer.concat(updateBlocks);
  const header = Buffer.alloc(12);
  header.writeUInt16BE(baseX, 0);
  header.writeUInt16BE(baseY, 2);
  header.writeUInt16BE(localIndex, 4);
  header.writeInt32BE(loopCycle | 0, 6);
  header.writeUInt16BE(sync.length, 10);
  const fine = views.flatMap(view => view.finePosition ? [finePositionPayload(view.finePosition)] : []);
  const count = Buffer.alloc(2);
  count.writeUInt16BE(fine.length);
  return packet(ServerPacket.PLAYER_SYNC, Buffer.concat([header, sync, count, ...fine]), 2);
}

export function encodeNpcSync(
  loopCycle: number,
  local: Tile,
  views: NpcView[],
  state: NpcSyncState,
  deckLocal?: Tile,
  deckBase?: (worldView: number) => Tile | undefined,
  crossFloor = false,
): Buffer {
  const writer = new BitWriter();
  const desired = new Map<number, NpcView>();
  for (const view of views) {
    if (view.index >= 0 && view.index < 0xffff && !desired.has(view.index)) desired.set(view.index, view);
  }
  const nextIndices: number[] = [];
  const readd = new Set<number>();
  const updateBlocks: Buffer[] = [];
  writer.writeBits(8, Math.min(255, state.indices.length));

  for (const index of state.indices.slice(0, 255)) {
    const view = desired.get(index);
    const last = state.lastTiles.get(index);
    if (!view || !last || (crossFloor ? view.level !== last.level : view.level !== local.level) || state.typeIds.get(index) !== view.typeId
      || (state.worldViews.get(index) ?? -1) !== (view.worldView ?? -1)) {
      writer.writeBits(1, 1);
      writer.writeBits(2, 3);
      if (view) readd.add(index);
      continue;
    }
    const writeInteraction = view.forceInteraction === true
      || state.interactionIndices.get(index) !== (view.interactionIndex ?? -1);
    const writeHeadIcon = (state.headIcons.get(index) ?? -1) !== (view.headIcon ?? -1);
    const writeEnabledOps = view.enabledOps !== undefined && (state.enabledOps.get(index) ?? -1) !== view.enabledOps;
    const block = npcUpdateMask(view, writeInteraction, writeHeadIcon, writeEnabledOps) !== 0;
    if (view.runDirection >= 0 && view.walkDirection >= 0) {
      writer.writeBits(1, 1);
      writer.writeBits(2, 2);
      writer.writeBits(1, 1);
      writer.writeBits(3, view.walkDirection);
      writer.writeBits(3, view.runDirection);
      writer.writeBits(1, block ? 1 : 0);
      nextIndices.push(index);
    } else if (view.walkDirection >= 0 && view.crawl) {
      // A crawl: the run form of the step with its run flag clear (half walking speed).
      writer.writeBits(1, 1);
      writer.writeBits(2, 2);
      writer.writeBits(1, 0);
      writer.writeBits(3, view.walkDirection);
      writer.writeBits(1, block ? 1 : 0);
      nextIndices.push(index);
    } else if (view.walkDirection >= 0) {
      writer.writeBits(1, 1);
      writer.writeBits(2, 1);
      writer.writeBits(3, view.walkDirection);
      writer.writeBits(1, block ? 1 : 0);
      nextIndices.push(index);
    } else if (view.x === last.x && view.y === last.y) {
      if (block) {
        writer.writeBits(1, 1);
        writer.writeBits(2, 0);
      } else {
        writer.writeBits(1, 0);
      }
      nextIndices.push(index);
    } else {
      writer.writeBits(1, 1);
      writer.writeBits(2, 3);
      readd.add(index);
    }
    if (block && nextIndices[nextIndices.length - 1] === index) {
      updateBlocks.push(writeNpcUpdateBlock(view, writeInteraction, writeHeadIcon, writeEnabledOps));
    }
  }

  const nextSet = new Set(nextIndices);
  const additions = Array.from(desired.values()).filter((view) => !nextSet.has(view.index));
  // Main-world NPCs are relative to the root tile; deck NPCs to the player's deck tile, with
  // the boat's entity index as their world view.
  const baseFor = (view: NpcView): Tile => view.worldView != null
    ? (deckBase?.(view.worldView) ?? deckLocal ?? local)
    : local;
  const large = additions.some((view) => {
    const base = baseFor(view);
    const dx = view.x - base.x;
    const dy = view.y - base.y;
    return dx < -16 || dx > 15 || dy < -16 || dy > 15;
  });
  const signed = (value: number, bits: number) => (value < 0 ? value + (1 << bits) : value) & ((1 << bits) - 1);
  for (const added of additions) {
    // A held face tile goes with the NPC into each client's view (live: the sleeping Abyssal
    // Sire comes into view with rsprox `facing coord=` every time).
    const view = added.heldFaceTile && !added.faceTile ? { ...added, faceTile: added.heldFaceTile } : added;
    const base = baseFor(view);
    if (nextIndices.length >= 255) break;
    if (!crossFloor && view.level !== local.level) continue;
    writer.writeBits(16, view.index);
    // A re-add (a type change or an in-view teleport) also clears a target the client still has:
    // live sends the reset with it (the Abyssal Sire turning puppet and walking, rsprox `facing
    // type=reset`), where the client would otherwise keep facing the old target.
    const interaction = view.interactionIndex ?? -1;
    const writeInteraction = interaction >= 0 || view.forceInteraction === true
      || (readd.has(view.index) && (state.interactionIndices.get(view.index) ?? -1) >= 0);
    const writeHeadIcon = (view.headIcon ?? -1) >= 0;
    const writeEnabledOps = view.enabledOps !== undefined;
    const block = npcUpdateMask(view, writeInteraction, writeHeadIcon, writeEnabledOps) !== 0;
    writer.writeBits(1, block ? 1 : 0);
    const worldView = view.worldView;
    writer.writeBits(1, worldView != null ? 1 : 0);
    if (worldView != null) writer.writeBits(32, worldView & 0xffff);
    writer.writeBits(1, readd.has(view.index) && view.jump !== false ? 1 : 0);
    writer.writeBits(large ? 8 : 5, signed(view.y - base.y, large ? 8 : 5));
    writer.writeBits(large ? 8 : 5, signed(view.x - base.x, large ? 8 : 5));
    writer.writeBits(3, view.rotation & 7);
    writer.writeBits(16, view.typeId & 0xffff);
    if (crossFloor) writer.writeBits(2, view.level & 3);
    nextIndices.push(view.index);
    nextSet.add(view.index);
    if (block) updateBlocks.push(writeNpcUpdateBlock(view, writeInteraction, writeHeadIcon, writeEnabledOps));
  }
  writer.writeBits(16, 0xffff);

  state.indices = nextIndices;
  state.lastTiles.clear();
  state.typeIds.clear();
  state.headIcons.clear();
  state.interactionIndices.clear();
  state.worldViews.clear();
  state.enabledOps.clear();
  for (const index of nextIndices) {
    const view = desired.get(index);
    if (view) {
      state.lastTiles.set(index, { x: view.x, y: view.y, level: view.level });
      state.typeIds.set(index, view.typeId);
      state.headIcons.set(index, view.headIcon ?? -1);
      state.interactionIndices.set(index, view.interactionIndex ?? -1);
      state.worldViews.set(index, view.worldView ?? -1);
      if (view.enabledOps !== undefined) state.enabledOps.set(index, view.enabledOps);
    }
  }
  const sync = Buffer.concat([writer.toBuffer(), ...updateBlocks]);
  // The client places new main-world NPCs relative to this tile (the tile under a player on
  // a boat deck, otherwise their own).
  const header = Buffer.alloc(11);
  header.writeInt32BE(loopCycle | 0, 0);
  header[4] = (large ? 1 : 0) | (crossFloor ? 2 : 0);
  header.writeUInt16BE(local.x & 0xffff, 5);
  header.writeUInt16BE(local.y & 0xffff, 7);
  header.writeUInt16BE(sync.length, 9);
  return packet(ServerPacket.NPC_INFO, Buffer.concat([header, sync]), 2);
}

export function encodeProjectiles(projectiles: ProjectileView[]): Buffer {
  const payload = Buffer.alloc(2 + projectiles.length * 29);
  payload.writeUInt16BE(projectiles.length, 0);
  let offset = 2;
  for (const projectile of projectiles) {
    payload.writeUInt16BE(projectile.projectileId & 0xffff, offset);
    payload.writeUInt16BE(projectile.source.x & 0xffff, offset + 2);
    payload.writeUInt16BE(projectile.source.y & 0xffff, offset + 4);
    payload[offset + 6] = projectile.source.level & 0xff;
    payload.writeUInt16BE(projectile.sourceHeight & 0xffff, offset + 7);
    payload.writeUInt16BE(projectile.target.x & 0xffff, offset + 9);
    payload.writeUInt16BE(projectile.target.y & 0xffff, offset + 11);
    payload[offset + 13] = projectile.target.level & 0xff;
    payload.writeUInt16BE(projectile.endHeight & 0xffff, offset + 14);
    payload[offset + 16] = projectile.slope & 0xff;
    payload.writeUInt16BE(projectile.startPos & 0xffff, offset + 17);
    payload.writeUInt16BE(projectile.startCycleOffset & 0xffff, offset + 19);
    payload.writeUInt16BE(projectile.endCycleOffset & 0xffff, offset + 21);
    payload[offset + 23] = projectile.sourceActor?.kind === "player" ? 1
      : projectile.sourceActor?.kind === "npc" ? 2 : 0;
    payload.writeUInt16BE(projectile.sourceActor?.index ?? 0, offset + 24);
    payload[offset + 26] = projectile.targetActor?.kind === "player" ? 1
      : projectile.targetActor?.kind === "npc" ? 2 : 0;
    payload.writeUInt16BE(projectile.targetActor?.index ?? 0, offset + 27);
    offset += 29;
  }
  return encodeServerPacket(ServerPacketId.PROJECTILES, payload);
}

export function encodeDefaultAnimations(): Buffer {
  const ids = [808, 819, 820, 821, 822, 824, 824, 824, 824, 823, 823];
  const payload = Buffer.alloc(ids.length * 2);
  ids.forEach((id, index) => payload.writeInt16BE(id, index * 2));
  return packet(ServerPacket.ANIM, payload, 0);
}

export function encodeLogoutResponse(reason = "", success = true): Buffer {
  return packet(ServerPacket.LOGOUT_RESPONSE, Buffer.concat([Buffer.from([success ? 1 : 0]), string(reason)]));
}

export function encodePlayerOption(slot: number, option: string, priority: boolean): Buffer {
  return encodeServerPacket(ServerPacketId.PLAYER_OPTION, Buffer.concat([Buffer.from([slot, priority ? 1 : 0]), Buffer.from(option + "\0", "utf8")]));
}
