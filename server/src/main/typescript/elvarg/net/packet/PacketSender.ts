import { encodeGameframeTabSetup, encodePlayerOption, resolveGameframeRoot,
  SONG_FADE_DEFAULTS, SONG_NO_FADES,
  type SongFades,
} from "../protocol/ClientProtocol";
import { BIT_MASKS } from "../../game/cache/codec/rs/MathConstants";
import { MAX_GAME_MESSAGE_BYTES } from "../BinaryChannel";
import { PacketBuilder } from "./PacketBuilder";
import { ValueType } from "./ValueType";
import { ByteOrder } from "./ByteOrder";
import { PacketType } from "./PacketType";
import { PlayerStatus } from "../../game/model/PlayerStatus";
import { Flag } from "../../game/model/Flag";
import { Skill } from "../../game/model/Skill";
import { Location } from "../../game/model/Location";
import { BoatManager } from "../../game/content/sailing/BoatManager";
import { Graphic } from "../../game/model/Graphic";
import type { Animation } from "../../game/model/Animation";
import type { NPC } from "../../game/entity/impl/npc/NPC";
import { World } from "../../game/World";
import { MultiChatboxPrompt } from "../../game/model/menu/MultiChatboxPrompt";
import { DonatorRights } from "../../game/model/rights/DonatorRights";
import { InterfaceLayoutRegistry } from "../../game/definition/InterfaceLayoutDefinition";
import { Misc } from "../../util/Misc";
import {
  encodeBankSnapshot,
  encodeNpcAnimationSpecific,
  encodeNpcSpotAnimationSpecific,
  encodeNpcHeadIconSpecific,
  encodeChatMessage,
  privateMessageFrom,
  type ChatStyle,
  encodeCollectionLogSnapshot,
  encodeContentData,
  encodeDestination,
  encodeHintArrow,
  encodeGroundItems,
  encodeGroundItemsDelta,
  GROUND_ITEM_BYTES,
  encodeLocAddChange,
  encodeLocAnim,
  encodeLocMerge,
  encodeTileSpotAnim,
  encodeLocDel,
  encodeInventorySlot,
  encodeInventoryStopTransmit,
  encodeInventorySnapshot,
  encodePlayJingle,
  encodePlaySong,
  encodeProjectiles,
  encodeRunClientScript,
  type ScriptArg,
  encodeCameraShake,
  encodeCameraMoveTo,
  encodeCameraLookAt,
  encodeCameraUnlock,
  encodeCameraRotateBy,
  encodeCameraMoveArc,
  encodeCameraRotateToCoordinate,
  encodeCameraTranslate,
  encodeCameraSkybox,
  CameraMovementOptions,
  CameraEasing,
  encodeWidgetSetColour, encodeAttackTimer,
  encodeCameraReset,
  encodeCameraTarget,
  encodeSetInteractionMode,
  encodeResetInteractionMode,
  encodeHideNpcOps,
  encodeHideObjOps,
  encodePluginMessage,
  encodeChatFilterSettings,
  encodeRunEnergy,
  encodeSkillsDelta,
  encodeSkillsSnapshot,
  encodeSound,
  encodeSystemUpdate,
  encodeUrlOpen,
  encodeVarbit,
  encodeVarp,
  encodeVarpLong,
  encodeWidgetClose,
  encodeTriggerOnDialogAbort,
  encodeWidgetCloseSub,
  encodeWidgetOpen,
  encodeWidgetOpenSub,
  encodeWidgetRunScript,
  NATIVE_CLIENT_ATTRIBUTE,
  encodeWidgetSetAnimation,
  encodeWidgetSetFlags,
  encodeWidgetSetFlagsRange,
  encodeWidgetSetFlagsRangeV2,
  encodeWidgetSetHidden,
  encodeWidgetSetItem,
  encodeWidgetSetModel,
  encodeWidgetSetPosition,
  encodeWidgetSetAngle,
  encodeWidgetSetRotateSpeed,
  encodeWidgetSetNpcHead,
  encodeWidgetSetPlayerHead,
  encodeWidgetSetRoot,
  encodeWidgetSetText,
  encodeWidgetSetActions,
  type ScriptInventorySnapshot,
  MAIN_INVENTORY_GROUP_ID,
  MAIN_INVENTORY_SLOT_FLAGS,
  MAIN_INVENTORY_WIDGET_UID,
  SkillView,
  GroundItemView,
  BankSlotView,
} from "../protocol/ClientProtocol";
import {
  packWorldMapCoord,
  WORLD_MAP_GROUP_ID,
  WORLD_MAP_TARGET_UID,
} from "../protocol/WorldMapProtocol";
import { CacheDefinitions } from "../../game/cache/CacheDefinitions";
import { applyRunEnergyStatusModifiers } from "../../game/content/combat/EquipmentEffects";
import { lazyRequire } from "../../util/LazyRequire";
const CHATBOX_MODAL_TARGET_UID = (162 << 16) | 568;
const CHATMODAL_UNCLAMP_VARBIT = 10670;
const MAIN_MODAL_TARGET_UID = (161 << 16) | 16;
/**
 * toplevel_mainmodal_background and toplevel_mainmodal_open: backdrop colour, then its transparency
 * or the window's size (-2 full height, -3 the whole view). The client keeps both until the next one.
 */
const MAIN_MODAL_SIZE_SCRIPTS: ReadonlySet<number> = new Set([917, 2524]);
/** The gameframe's side button click: selects the tab and runs its setup. */
const TAB_SWITCH_SCRIPT = 915; // toplevel_sidebutton_switch
/** PluginManager, loaded on first use (it imports this module, so not at load time). */
let pluginManager: typeof import("../../plugins/PluginManager").PluginManager | null = null;
const VARBIT_MULTICOMBAT_AREA = 4605;
// Revision 242's unused varp 6244 carries the world setting to the spell-only
// CS2 requirement check. Keep it in sync with the browser and gateway patches.
export const VARP_BYPASS_SPELL_QUEST_REQUIREMENTS = 6244;

// Preserve the existing non-quest spell unlocks while the quest scripts
// publish their own stages through the normal login and progression hooks.
const NON_QUEST_SPELL_UNLOCKS: ReadonlyArray<readonly [number, number]> = [
  [4533, 1],    // Fremennik hard diary
  [1505, 1],    // Bones to Peaches
  [4896, 1000], // legacy Arceuus favour
];
// The native OSRS "skillmulti" production list (clientscript 2046, group 270) mounted into
// the chatbox modal slot - same interface smelting/smithing use. Exported so NetworkBuilder
// can recognize clicks against it without duplicating these numbers.
export const CREATION_MENU_GROUP_ID = 270;
export const CREATION_MENU_FIRST_ITEM_COMPONENT = 15;
export const CREATION_MENU_MAX_QUANTITY = 28;
// The menu's script gives the space key to the item at this varp's position: the one chosen
// last (clientscript 2046 reads it for every menu whose enum 3623 entry is 1, the default).
export const CREATION_MENU_LAST_ITEM_VARP = 2673;
export const CREATION_MENU_LAST_ITEM_ATTRIBUTE = "creation-menu:last-item";
// Clientscript 2046 looks up its first argument (the menu's mode) in this enum (default 1) and
// gives the space key to the remembered item only when it is 1. The cache's one entry is 34 -> 0,
// the Vale Totems carving menu: live keeps the other menus' last choice through a carve (issue 6841).
const CREATION_MENU_REMEMBERS_LAST_ENUM = 3623;

/** Whether a pick in a menu of this mode is the one the next menus' space key goes to. */
export function creationMenuRemembersLastItem(mode: unknown): boolean {
  const key = Number.isInteger(mode) ? mode as number : 0;
  return CacheDefinitions.getEnumValues(CREATION_MENU_REMEMBERS_LAST_ENUM).get(key) !== 0;
}
// Widget transmit flags: bit (opIndex+1) must be set for that op to reach the server (see
// WidgetActionRouter.shouldTransmitAction on the client) - ops 1-5 are Make 1/5/10/X/All.
const CREATION_MENU_OP_FLAGS = (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5);

// One packet has to fit one game message: a browser-host world drops the connection over a larger
// one, and a crater full of bot loot (Bounty Hunter) passes it. The rest of the stacks go as deltas.
const GROUND_ITEMS_PER_PACKET = Math.floor((MAX_GAME_MESSAGE_BYTES - 16) / GROUND_ITEM_BYTES);

/** Immutable identity of one mount; remounting the same group creates a new identity. */
export interface SubInterfaceMount {
  readonly targetUid: number;
  readonly groupId: number;
  readonly type: number;
}

/** OSRS's worn-equipment inventory. */
const WORN_INVENTORY_ID = 94;

type CameraTarget = Parameters<typeof encodeCameraTarget>[0];
export type CameraState = { mode: "follow" } | { mode: "target"; target: CameraTarget } | { mode: "controlled" };

// Loaded lazily (load-time cycles through the containers); resolved once.
const getBank = lazyRequire(() =>
  (require("../../game/model/container/impl/Bank") as typeof import("../../game/model/container/impl/Bank")).Bank);
const getShopManager = lazyRequire(() =>
  (require("../../game/model/container/shop/ShopManager") as typeof import("../../game/model/container/shop/ShopManager")).ShopManager);

/** How many skills fit in one skills snapshot (255 bytes: 10 for each and 4 more). */
const SKILLS_IN_SNAPSHOT = 25;

export class PacketSender {
  // Last server-requested mode, not the client's unreported yaw/pitch or an
  // in-flight cinematic position. Controlled scenes cannot be suspended safely.
  private cameraState: CameraState = { mode: "follow" };
  /** Every base camera write replaces the state, even between two controlled scenes. */
  watchCamera(): () => boolean {
    const current = this.cameraState;
    return () => this.cameraState === current;
  }

  getCameraState(): CameraState {
    return this.cameraState.mode === "target"
      ? { mode: "target", target: { ...this.cameraState.target } } : { ...this.cameraState };
  }
  restoreCameraState(state: CameraState): this {
    if (state.mode === "controlled") throw new Error("Cannot resume an in-flight camera scene");
    this.sendCameraReset();
    if (state.mode === "target") this.sendCameraTarget(state.target);
    return this;
  }
  /** Viewer-only slot customization, delivered after this viewer's NPC info. */
  sendNpcHeadIconSpecific(npc: NPC, slot: number, archive: number, frame: number): this {
    this.player.getSession()?.queueNpcSpecificEffect(npc,
      encodeNpcHeadIconSpecific(npc.getIndex(), slot, archive, frame));
    return this;
  }
  /** A sequence for this viewer alone; it never changes the shared NPC update flags. */
  sendNpcAnimationSpecific(npc: NPC, animation: Animation): this {
    this.player.getSession()?.queueNpcSpecificEffect(npc,
      encodeNpcAnimationSpecific(npc.getIndex(), animation.getId(), animation.getDelay()));
    return this;
  }

  /** A spotanim in this viewer's actor slot; id -1 clears that slot. */
  sendNpcSpotAnimationSpecific(npc: NPC, graphic: Graphic, slot = 0): this {
    this.player.getSession()?.queueNpcSpecificEffect(npc,
      encodeNpcSpotAnimationSpecific(npc.getIndex(), graphic.getId(), slot, graphic.getHeight(), graphic.getDelay()));
    return this;
  }
  private groundItemSerial = 0;
  private hintArrowGeneration = 0;
  private readonly varps = new Map<number, number>();
  /** The spell unlock states go out with the session's first spellbook mount only. */
  private spellUnlocksSent = false;
  private subInterfaceTargets = new Map<number, SubInterfaceMount>();
  private readonly closedSubInterfaceTargets = new Set<number>();
  private interruptibleInterfaceOpens = 0;
  /** Whether the client's main window size is the ordinary one (-1, -1), as a new gameframe sets it. */
  private mainModalSizeIsOrdinary = true;
  /** A size script was sent since the last main window opened, so it is the next one's own. */
  private mainModalSizeSent = false;
  /** Last interface owning each transmitted client container; never authoritative contents. */
  private inventoryOwners = new Map<number, number>();
  private chatboxGroupId = -1;
  private afterInterfaceRemovalCallbacks: Array<() => void> = [];
  /** A main modal that live marks busy (varbit 12393) is open; cleared with the interface. */
  private busyModal = false;
  private busyWrites = 0;
  private minimapStateWrites = 0;

  /** Repeated hides can transfer ownership without changing minimap_state. */
  getMinimapStateWrites(): number {
    return this.minimapStateWrites;
  }

  /** A second action can take busy by writing 1 while it is already 1. */
  getBusyWrites(): number {
    return this.busyWrites;
  }
  private busyModalHeld = false;
  private chatboxUnclamped = false;
  private chatboxOwner: object | undefined;
  /** Components of the open chatbox whose pause button (IF_SETEVENTS bit 0) was turned off: a held box. */
  private readonly chatboxPauseOff = new Set<number>();
  private presentingChatboxOwner: object | undefined;
  private player: any;
  constructor(player: any) {
    this.player = player;
  }

  sendLogout(): this {
    const out = new PacketBuilder(109);
    this.player.getSession().write(out);
    return this;
  }

  sendSystemUpdate(remainingCentis: number): this {
    this.player.getSession().sendClientPacket(encodeSystemUpdate(remainingCentis));
    return this;
    return this;
  }

  /** Opens [url] in the player's web browser (OSRS url_open). */
  sendUrlOpen(url: string): this {
    this.player.getSession().sendClientPacket(encodeUrlOpen(url));
    return this;
  }

  sendSpecialAttackState(active: boolean): this {
    return this.sendConfig(301, active ? 1 : 0);
  }

  sendSoundEffect(
    soundId: number,
    loopType: number,
    delay: number,
    volume: number
  ): this {
    this.player.getSession().sendClientPacket(encodeSound(soundId, {
      loops: Math.max(1, loopType),
      delay,
    }));
    return this;
  }

  sendSound(soundId: number, volume: number, delay: number): this {
    // The web client decodes SFX on opcode 174 only.
    // Sending opcode 175 makes the client treat it as an unknown packet and drop.
    return this.sendSoundEffect(soundId, 1, delay, volume);
  }

  /** A song or silence (147). Without `fades`, the session picks them from the song before it. */
  sendSong(id: number, fades?: SongFades): this {
    const session = this.player.getSession();
    const sent = fades ?? session.songFades?.(id) ?? SONG_FADE_DEFAULTS;
    if (session.sendClientPacket(encodePlaySong(id, sent))) {
      session.noteSongSent?.(id, sent);
      const { PluginManager } = require("../../plugins/PluginManager") as typeof import("../../plugins/PluginManager");
      PluginManager.emitCustomEvent("audio:play-song", { player: this.player, trackId: id });
    }
    return this;
  }

  /**
   * A jingle. Live sends silence (147) with zero fades on the same tick first, and the song again later
   * (rsprox 235/04294 ticks 17595 and 17602). By default ours differs: the session's current track with
   * zero fades goes first, and the client resumes it when the jingle ends.
   * `silenceFirst` is live's order for a player on area music: silence, the jingle, and the area's track
   * again with this tick's flush. In the other music modes nothing would restart the track, so the
   * default is kept.
   * `delay` is the old 24-bit length field in ms, which the client no longer reads; the session uses it for a jingle
   * with no recorded length (`Music.jingleTicks`).
   */
  sendJingle(id: number, delay = 0, { silenceFirst = false }: { silenceFirst?: boolean } = {}): this {
    const session = this.player.getSession();
    if (!silenceFirst || !session.silenceForJingle?.()) {
      const track = session.getCurrentMusicTrack?.() ?? -1;
      if (track >= 0 && session.sendClientPacket(encodePlaySong(track, SONG_NO_FADES))) {
        session.noteJingleTrack?.(track, id, delay);
      }
    }
    session.sendClientPacket(encodePlayJingle(id, delay));
    return this;
  }

  sendAreaSound(
    soundId: number,
    x: number,
    y: number,
    level: number,
    loops = 1,
    delay = 0,
    radius = 0,
    attenuation = 0
  ): this {
    this.player.getSession().sendClientPacket(encodeSound(soundId, {
      x, y, level, loops, delay, radius, attenuation,
    }));
    return this;
  }

  sendEnableNoclip(): this {
    const out = new PacketBuilder(250);
    this.player.getSession().write(out);
    return this;
  }

  sendSpecialMessage(name: string, type: number, message: string): this {
    this.player.getSession().sendClientPacket(encodeChatMessage(
      type === 16 ? "clan" : "channel", message, name
    ));
    return this;
  }

  /** Re-sends the login's setup for one side tab after it is mounted again (encodeGameframeTabSetup). */
  sendGameframeTabSetup(group: number): this {
    for (const packet of encodeGameframeTabSetup(group, resolveGameframeRoot(this.player))) {
      this.player.getSession().sendClientPacket(packet);
    }
    return this;
  }

  /** Every varp the client has been sent, by id (what a reconnecting client is replayed): the packets' own state. */
  public sentVarps(): ReadonlyMap<number, number> {
    return this.varps;
  }

  public replayVarps(): void {
    for (const [id, value] of this.varps) this.player.getSession().sendClientPacket(encodeVarp(id, value));
  }

  getVarp(id: number): number {
    return this.varps.get(id) ?? 0;
  }

  getVarbit(id: number): number {
    const { baseVar, startBit, endBit } = CacheDefinitions.getVarbit(id);
    return (this.getVarp(baseVar) >> startBit) & BIT_MASKS[endBit - startBit];
  }

  /** A 64-bit varp; the client's scripts read it with push_var_long. */
  sendVarpLong(id: number, value: bigint | number): this {
    this.player.getSession().sendClientPacket(encodeVarpLong(id, BigInt(value)));
    return this;
  }

  sendConfig(id: number, state: number): this {
    // A full write also replaces busy, even when its bit doesn't change.
    try {
      if (CacheDefinitions.getVarbit(12393)?.baseVar === id) this.busyWrites++;
    } catch {
      // A partial cache may lack busy. Still send the requested varp.
    }
    try {
      if (CacheDefinitions.getVarbit(6719)?.baseVar === id) this.minimapStateWrites++;
    } catch {
      // A partial cache may lack minimap_state.
    }
    this.varps.set(id, state | 0);
    this.player.getSession().sendClientPacket(encodeVarp(id, state));
    return this;
  }

  /** The client set this varp itself: remembered like a sent one, but nothing goes back to the client. */
  noteClientVarp(id: number, value: number): void {
    this.varps.set(id, value | 0);
  }

  sendToggle(id: number, state: number): this {
    return this.sendConfig(id, state);
  }

  sendChatOptions(
    publicChat: number,
    privateChat: number,
    tradeChat: number
  ): this {
    this.player.getSession().sendClientPacket(encodeChatFilterSettings(publicChat, privateChat, tradeChat));
    return this;
  }

  public sendRunEnergy(): this {
    this.sendRunEnergyPacket();
    return this;
  }

  /** The run orb packet: exact units, the carried weight and any stamina effect left. */
  private sendRunEnergyPacket(): boolean {
    const status = applyRunEnergyStatusModifiers(this.player, { staminaTicks: 0, staminaMultiplier: 0 });
    return this.player.getSession().sendClientPacket(encodeRunEnergy(
      this.player.getRunEnergyUnits(),
      this.player.isRunningReturn(),
      this.player.getWeightKg(),
      status.staminaTicks
    ));
  }

  sendQuickPrayersState(activated: boolean): this {
    return this.sendVarbit(4103, activated ? 1 : 0);
  }

  updateSpecialAttackOrb(): this {
    return this.sendConfig(300, this.player.getSpecialPercentage() * 10);
  }

  sendShowClanChatOptions(show: boolean): this {
    const out = new PacketBuilder(115);
    out.put(show ? 1 : 0); // 0 = no right click options
    this.player.getSession().write(out);
    return this;
  }

  sendRunStatus(): this {
    this.sendRunEnergyPacket();
    return this;
  }

  sendInterface(id: number): this {
    this.player.setInterfaceId(id);
    if ((this.player.isUnwatchedBot?.() ?? this.player.isPlayerBot?.())) {
      return this;
    }

    return this.sendSubInterface(MAIN_MODAL_TARGET_UID, id, 0);
  }

  public sendConfiguredInterface(reference: string | number): this {
    InterfaceLayoutRegistry.open(this, reference);
    return this;
  }

  sendWalkableInterface(interfaceId: number): this {
    this.player.getSession().sendClientPacket(encodeWidgetOpen(interfaceId, false));
    return this;
  }

  sendInterfaceDisplayState(interfaceId: number, hide: boolean): this {
    this.player.getSession().sendClientPacket(encodeWidgetSetHidden(interfaceId, hide));
    return this;
  }

  public sendPlayerHeadOnInterface(id: number): PacketSender {
    this.player.getSession().sendClientPacket(encodeWidgetSetPlayerHead(id));
    return this;
  }

  public sendNpcHeadOnInterface(id: number, interfaceId: number): PacketSender {
    this.player.getSession().sendClientPacket(encodeWidgetSetNpcHead(interfaceId, id));
    return this;
  }

  // Real OSRS clientscript IDs (mesLayerMode7/mesLayerMode9), confirmed against
  // OpenRune-Server's ProtectedAccess.countDialog()/stringDialog() - runClientScript(108, title)
  // opens the numeric "enter amount" prompt (resolved via resume_countdialog), runClientScript(110,
  // title, mode) opens the free-text prompt (resolved via resume_namedialog/resume_stringdialog).
  public sendEnterAmountPrompt(title: string): PacketSender {
    this.interruptibleInterfaceOpens++;
    return this.sendClientScript(108, title);
  }

  public sendEnterInputPrompt(title: string): PacketSender {
    this.interruptibleInterfaceOpens++;
    return this.sendClientScript(110, title, 0);
  }

  /** An amount or text action is armed: a chatbox prompt or item search, or a popup waiting on its answer. */
  public hasInputPrompt(): boolean {
    return !!(this.player.getEnteredAmountAction?.() || this.player.getEnteredSyntaxAction?.());
  }

  /**
   * Drops an unanswered chatbox prompt and the action waiting on its answer. Capture (RSProx 960,
   * rev 235): closing the GE over its item search sends trigger_ondialogabort first. It runs
   * meslayer_ondialogabort (138), which closes the prompt without answering; meslayer_close (101)
   * would resume a count prompt with 0.
   */
  public abortInputPrompt(): this {
    const amountAction = this.player.getEnteredAmountAction?.();
    if (this.hasInputPrompt()) {
      this.player.getSession().sendClientPacket(encodeTriggerOnDialogAbort());
    }
    this.player.setEnteredAmountAction?.(null);
    this.player.setEnteredSyntaxAction?.(null);
    amountAction?.cancel?.();
    return this;
  }

  public sendExit(): PacketSender {
    const out = new PacketBuilder(62);
    this.player.getSession().write(out);
    return this;
  }

  public sendInterfaceComponentMoval(
    x: number,
    y: number,
    id: number
  ): PacketSender {
    const out = new PacketBuilder(70);
    out.putShort(x);
    out.putShort(y);
    out.putShorts(id, ByteOrder.LITTLE);
    this.player.getSession().write(out);
    return this;
  }

  public sendInterfaceAnimation(interfaceId: number, animationId: number) {
    this.player.getSession().sendClientPacket(encodeWidgetSetAnimation(interfaceId, animationId));
    return this;
  }

  public sendInterfaceRawModel(interfaceId: number, modelId: number): this {
    this.player.getSession().sendClientPacket(encodeWidgetSetModel(interfaceId, modelId));
    return this;
  }

  public sendInterfacePosition(uid: number, x: number, y: number): this {
    this.player.getSession().sendClientPacket(encodeWidgetSetPosition(uid, x, y));
    return this;
  }

  /** IF_SETANGLE: a model component's x and y angles and zoom. */
  public sendInterfaceAngle(uid: number, angleX: number, angleY: number, zoom: number): this {
    this.player.getSession().sendClientPacket(encodeWidgetSetAngle(uid, angleX, angleY, zoom));
    return this;
  }

  /**
   * IF_SETROTATESPEED: a model component's x and y rotation speeds per graphics cycle.
   * y is the turntable (yaw) speed; the museum quiz's models use (0, 5) in recording 1723.
   */
  public sendInterfaceRotateSpeed(uid: number, speedX: number, speedY: number): this {
    this.player.getSession().sendClientPacket(encodeWidgetSetRotateSpeed(uid, speedX, speedY));
    return this;
  }

  public sendInterfaceModel(interfaceId: number, itemId: number, zoom: number) {
    this.player.getSession().sendClientPacket(encodeWidgetSetItem(interfaceId, itemId, 1));
    return this;
  }

  public sendTabInterface(tabId: number, interfaceId: number) {
    if (tabId === 0) {
      const targetUid = (161 << 16) | 76;
      return this
        .closeSubInterface(targetUid)
        .sendSubInterface(targetUid, 593)
        .sendInterfaceDisplayState((593 << 16) | 23, false)
        .sendInterfaceDisplayState((593 << 16) | 28, false);
    }
    // Mounting a tab again drops the flags the login gave it (the client clears them when the
    // old mount closes), so the prayer and magic tabs get theirs back (sendGameframeTabSetup).
    if (tabId === 5) {
      const group = interfaceId === 17200 ? 77 : 541;
      this.rememberSubInterface((161 << 16) | 81, group, 1);
      this.player.getSession().sendClientPacket(encodeWidgetOpenSub((161 << 16) | 81, group));
      return this.sendGameframeTabSetup(group);
    }
    if (tabId === 6) {
      const spellbook = interfaceId === 12855 ? 1 : interfaceId === 29999 ? 2 : interfaceId === 39999 ? 3 : 0;
      if (!this.spellUnlocksSent) {
        this.spellUnlocksSent = true;
        for (const [id, value] of NON_QUEST_SPELL_UNLOCKS) this.sendVarbit(id, value);
      }
      pluginManager ??= (require("../../plugins/PluginManager") as typeof import("../../plugins/PluginManager")).PluginManager;
      const bypass = pluginManager.getPluginConfig<boolean>("quests:equipment-requirements", true) === false;
      this.sendConfig(VARP_BYPASS_SPELL_QUEST_REQUIREMENTS, Number(bypass));
      this.sendVarbit(4070, spellbook);
      this.rememberSubInterface((161 << 16) | 82, 218, 1);
      this.player.getSession().sendClientPacket(encodeWidgetOpenSub((161 << 16) | 82, 218));
      return this.sendGameframeTabSetup(218);
    }
    this.rememberSubInterface((161 << 16) | tabId, interfaceId, 1);
    this.player.getSession().sendClientPacket(encodeWidgetOpenSub((161 << 16) | tabId, interfaceId));
    return this;
  }

  /**
   * Mounts `interfaceId` in the magic tab's slot (161:82) in place of the spellbook, as live does
   * for Monster Examine's stats (522); `sendTabInterface(6, ...)` puts the spellbook back.
   */
  public sendMagicTabInterface(interfaceId: number): this {
    this.rememberSubInterface((161 << 16) | 82, interfaceId, 1);
    this.player.getSession().sendClientPacket(encodeWidgetOpenSub((161 << 16) | 82, interfaceId));
    return this;
  }

  public sendSidebarInterface(interfaceId: number): PacketSender {
    this.player.getSession().sendClientPacket(encodeWidgetOpen(interfaceId, false));
    return this;
  }

  /**
   * Switches the sidebar to `id`, the way the gameframe's side button does. The switch is a
   * client script, not a packet: there is no tab-switch opcode, and 106 is WIDGET_SET_HIDDEN
   * (uid + hidden, five bytes), so the old one-byte packet was rejected by the encoder.
   */
  public sendTab(id: number): PacketSender {
    return this.sendClientScript(TAB_SWITCH_SCRIPT, id);
  }

  public sendChatboxInterface(id: number, unclamp = false): PacketSender {
    // 161:96 is the whole chatbox panel (519x165) and is permanently occupied
    // by group 162 itself via the gameframe bootstrap - targeting it directly
    // replaces the entire chat frame (tabs, scrollback, report button), not
    // just the content area. Modal chatbox content (dialogues, this
    // smelting/crafting interface, etc.) actually mounts one level deeper,
    // into group 162's own child 568 (479x96, the "CHATMODAL" container that
    // chat_onsubchange/script 113 resizes to fit dialogs) - confirmed by
    // decoding group 162 directly from the cache. Child 9 of 161 is an
    // unrelated 0x0 icon-cluster anchor nested under the sidebar tree.
    const previous = this.chatboxGroupId;
    this.chatboxOwner = this.presentingChatboxOwner;
    this.chatboxGroupId = id;
    this.chatboxPauseOff.clear();
    if (previous >= 0 && previous !== id) this.emitInterfaceClosed(previous);
    // A (re)mounted group starts with its cache text, so resend everything written to it. The
    // client also rewrites some itself (a dialogue's "Click here to continue" becomes "Please
    // wait..." when clicked), which this per-player cache never sees.
    this.player.getFrameUpdater().clearGroup(id);
    this.setChatboxUnclamped(unclamp);
    this.player.getSession().sendClientPacket(encodeWidgetSetHidden(CHATBOX_MODAL_TARGET_UID, false));
    this.rememberSubInterface(CHATBOX_MODAL_TARGET_UID, id, 0);
    this.player.getSession().sendClientPacket(encodeWidgetOpenSub(CHATBOX_MODAL_TARGET_UID, id, 0));
    return this;
  }

  public sendInterfaceSet(interfaceId: number, sidebarInterfaceId: number) {
    this.sendInterface(interfaceId);
    this.sendSidebarInterface(sidebarInterfaceId);
    return this;
  }

  public sendItemOnInterfaces(
    interfaceId: number,
    item: number,
    amount: number
  ) {
    this.player.getSession().sendClientPacket(encodeWidgetSetItem(interfaceId, item, amount));
    return this;
  }

  public sendItemOnInterface(
    frame: number,
    item: number,
    slot: number,
    amount: number
  ) {
    this.player.getSession().sendClientPacket(encodeWidgetSetItem(frame, item, amount));
    return this;
  }

  public clearItemOnInterface(frame: number): PacketSender {
    this.player.getSession().sendClientPacket(encodeWidgetSetItem(frame, -1, 0));
    return this;
  }

  public sendPlayerOption(slot: number, option: string, priority = false): this {
    if (Number.isInteger(slot) && slot >= 1 && slot <= 8) {
      this.player.getSession().sendClientPacket(encodePlayerOption(slot, option, priority));
    }
    return this;
  }

  public sendInteractionOption(
    option: string,
    slot: number,
    top: boolean
  ): PacketSender {
    const out = new PacketBuilder(104, PacketType.VARIABLE);
    out.puts(slot, ValueType.C);
    out.puts(top ? 1 : 0, ValueType.A);
    out.putString(option);
    this.player.getSession().write(out);
    return this;
  }

  /** Explicit ownership prevents browser cache scripts rewriting the widget; false releases it. */
  public sendString(string: string, id: number, serverOwned?: boolean): PacketSender {
    const safeText = String(string ?? "");
    if (!this.player.getFrameUpdater().shouldUpdate(safeText, id, serverOwned)) {
      return this;
    }
    this.player.getSession().sendClientPacket(encodeWidgetSetText(id, safeText, serverOwned));
    return this;
  }

  public sendInterfaceActions(
    id: number,
    actions: Array<string | null | undefined>
  ): PacketSender {
    this.player.getSession().sendClientPacket(encodeWidgetSetActions(id, actions));
    return this;
  }

  public clearInterfaceText(start: number, end: number): PacketSender {
    for (let i = start; i <= end; i++) {
      this.player.getFrameUpdater().interfaceTextMap.delete(i);
    }
    const out = new PacketBuilder(105);
    out.putInt(start);
    out.putInt(end);
    this.player.getSession().write(out);
    return this;
  }

  /** A delayed reset can tell whether another hint has taken its place. */
  public getHintArrowGeneration(): number {
    return this.hintArrowGeneration;
  }

  private sendHintArrow(packet: Buffer): this {
    this.hintArrowGeneration++;
    this.player.getSession().sendClientPacket(packet);
    return this;
  }

  /**
   * Points the native hint arrow at a tile. The arrow follows the player's
   * plane; `height` lifts it above the tile (in tiles) for targets on tall
   * scenery, like the tutorial tree. `tilePosition` is kept for signature
   * compatibility.
   */
  /**
   * A tile hint, as OSRS sends it: `tilePosition` puts the arrow on the tile's centre (2) or its
   * west (3), east (4), south (5) or north (6) edge, and `height` is OSRS's height byte (the arrow
   * sits height * 2 world units up, 128 to a tile: 128 above a door, 160 above a tree). `plane`
   * scopes it to the target's floor so a client on another level does not draw it.
   */
  public sendPositionalHint(position: any, tilePosition = 2, height = 0, plane = 0): this {
    if (
      !position ||
      typeof position.getX !== "function" ||
      typeof position.getY !== "function"
    ) {
      return this;
    }
    return this.sendHintArrow(encodeHintArrow(
      2, position.getX(), position.getY(), height,
      (((tilePosition >= 2 && tilePosition <= 6 ? tilePosition : 2) & 0x07) << 2) | (plane & 0x03),
    ));
  }

  /** Points the native hint arrow at an NPC; the marker follows the actor. */
  public sendEntityHint(mobile: any): this {
    if (!mobile || typeof mobile.getIndex !== "function") {
      return this;
    }
    return this.sendHintArrow(encodeHintArrow(1, mobile.getIndex(), 0, 0));
  }

  /** An overhead arrow over a player (Type 3); the client renders it as a head icon. */
  public sendPlayerHint(player: any): this {
    if (!player || typeof player.getIndex !== "function") {
      return this;
    }
    return this.sendHintArrow(encodeHintArrow(3, player.getIndex(), 0, 0));
  }

  /** An arrow over a world entity (a boat) by its index, `height` as a tile hint's (type 4, ours). */
  public sendWorldEntityHint(entityIndex: number, height = 0): this {
    return this.sendHintArrow(encodeHintArrow(4, entityIndex, 0, height));
  }

  /** Clears any active hint arrow. */
  public clearHintArrow(): this {
    return this.sendHintArrow(encodeHintArrow(0, 0, 0, 0));
  }

  public sendEntityHintRemoval(_playerHintRemoval = false): this {
    return this.clearHintArrow();
  }

  public sendMultiIcon(value: number): PacketSender {
    return this.sendVarbit(VARBIT_MULTICOMBAT_AREA, value === 0 ? 0 : 1);
  }

  public sendFriendStatus(status: number) {
    const out = new PacketBuilder(221);
    out.put(status);
    this.player.getSession().write(out);
    return this;
  }

  public sendFriend(name: number | bigint, world: number) {
    world = world !== 0 ? world + 9 : world;
    const out = new PacketBuilder(50);
    out.putLong(name);
    out.put(world);
    this.player.getSession().write(out);
    return this;
  }

  public sendDeleteFriend(name: number | bigint) {
    const out = new PacketBuilder(51);
    out.putLong(name);
    this.player.getSession().write(out);
    return this;
  }

  public sendAddIgnore(name: number | bigint) {
    const out = new PacketBuilder(214);
    out.putLong(name);
    this.player.getSession().write(out);
    return this;
  }

  public sendDeleteIgnore(name: number | bigint) {
    const out = new PacketBuilder(215);
    out.putLong(name);
    this.player.getSession().write(out);
    return this;
  }

  public sendTotalExp(exp: number) {
    const out = new PacketBuilder(108);
    out.putLong(exp);
    this.player.getSession().write(out);
    return this;
  }

  sendMessage(message: string): this {
    this.player.getSession().sendClientPacket(encodeChatMessage("game", message ?? ""));
    return this;
  }

  /** A game message on one of the chatbox's channels (`ChatType`): spam, or an NPC's line with its name as `from`. */
  sendTypedMessage(chatType: number, message: string, from = ""): this {
    this.player.getSession().sendClientPacket(encodeChatMessage("game", message ?? "", from, "", -1, chatType));
    return this;
  }

  /**
   * A request line from another player (101 tradereq, 103 chalreq_trade ...): the client keeps
   * the sender's name and index, so clicking the line answers that player.
   */
  sendRequestMessage(chatType: number, message: string, from: string, fromIndex: number): this {
    this.player.getSession().sendClientPacket(encodeChatMessage("trade", message ?? "", from, "", fromIndex, chatType));
    return this;
  }

  /** `chatType` overrides the public type 2: ChatType.AUTOTYPER / MODAUTOTYPER for autochat. */
  sendPublicChat(message: string, from: string, playerId: number, chatType?: number, style?: ChatStyle): this {
    this.player.getSession().sendClientPacket(
      encodeChatMessage("public", message, from, "", playerId, chatType, style)
    );
    return this;
  }

  sendPrivateMessage(target: any, message: Uint8Array, size: number): this {
    const text = Misc.ucFirst(Misc.textUnpack(Array.from(message), size).toLowerCase());
    this.player.getSession().sendClientPacket(encodeChatMessage(
      "private_in", text, privateMessageFrom(target), "", target?.getIndex?.() ?? 0
    ));
    return this;
  }

  sendBankSnapshot(): this {
    const Bank = getBank();
    const slots: BankSlotView[] = Bank.layout(this.player).map(({ tab, item }, slot) => ({
      slot, itemId: Bank.displayItemId(item), quantity: item.getAmount(), tab,
    }));
    this.inventoryOwners.set(CacheDefinitions.getInventoryId("bank")!, 12);
    this.player.getSession().sendClientPacket(encodeBankSnapshot(1410, slots));
    return this;
  }

  /** Ticks the collection log's collected entries (the collection_transmit inventory, 620). */
  sendCollectionLogSnapshot(slots: Array<{ slot: number; itemId: number; quantity: number }>): this {
    this.player.getSession().sendClientPacket(encodeCollectionLogSnapshot(slots));
    return this;
  }

  /**
   * Opens or ends a busy main modal: varbit 12393 ("busy"), which live sets while the diary
   * journal, the CA overview or the equipment screen is open, and the server state it stands
   * for: a repeating gathering action waits while it is open and starts over after it closes
   * (rsprox 227/00555 t24898-24920, 227/00562 t153-182; SkillActions.modalPause;
   * docs/busy-modals.md). Every close route ends it (resetInterfaceState).
   * Cutscenes and teleports send 12393 themselves and do not pause anything.
   */
  setBusyModal(open: boolean): this {
    if (this.busyModal === open || (!open && this.busyModalHeld)) return this;
    this.busyModal = open;
    return this.sendVarbit(12393, open ? 1 : 0);
  }

  isBusyModal(): boolean {
    return this.busyModal;
  }

  /**
   * Runs `swap` (closing one busy modal to open the next, as the CA screens do) without ending
   * busy in between: live keeps 12393 at 1 across them (rsprox 237/1001305 t5413-5434).
   */
  holdBusyModal(swap: () => void): this {
    const held = this.busyModalHeld;
    this.busyModalHeld = true;
    try { swap(); } finally { this.busyModalHeld = held; }
    return this;
  }

  private resetInterfaceState(preserveMainInterface = false): number {
    const interfaceId = this.player.getInterfaceId?.() ?? -1;
    if (!preserveMainInterface) {
      this.releaseInterfaceInventories(interfaceId);
      if (interfaceId === 12) this.sendConfig(548, 0).sendVarbit(12393, 0);
    }
    this.setBusyModal(false);
    getShopManager().close(this.player);
    // Keep client/server interface state aligned with Java behavior.
    // A no-op here can leave stale inventory context active client-side, which
    // affects default left-click item actions (e.g. "Drop" appearing as primary).
    this.player.setStatus?.(PlayerStatus.NONE);
    this.abortInputPrompt();
    this.player.getDialogueManager?.()?.reset?.();
    this.player.setAttribute?.("destroy-item:pending", -1);
    if (!preserveMainInterface) this.player.setInterfaceId?.(-1);
    this.player.setCreationMenu?.(null);
    this.player.setSearchingBank?.(false);
    this.player.setTeleportInterfaceOpen?.(false);
    this.player.getAppearance?.()?.setCanChangeAppearance?.(false);
    return interfaceId;
  }

  /** Capture (bank search): once the bank closes, by any route, a search typed in the chatbox ends too. */
  private endBankSearch(closedInterfaceId: number): void {
    if (closedInterfaceId !== 12) return;
    getBank().closeSearch(this.player);
  }

  /**
   * "interface:closed" { player, interfaceId }: the player's main or chatbox interface, or a
   * sub-interface closed by name (closeInterface), closed, by any route
   * (its own close, the client's IF_CLOSE, walking away), so content can undo what it set up.
   */
  private emitInterfaceClosed(interfaceId: number): void {
    if (interfaceId < 0) return;
    const { PluginManager } = require("../../plugins/PluginManager") as typeof import("../../plugins/PluginManager");
    PluginManager.emitCustomEvent("interface:closed", { player: this.player, interfaceId });
  }

  private closeTrackedInterfaces(preservedGroupId?: number): boolean {
    const targets = new Set<number>();
    for (const [groupId, entry] of this.subInterfaceTargets) {
      if (groupId !== preservedGroupId && (entry.type === 0 || entry.type === 3)) targets.add(entry.targetUid);
    }
    const chatbox = this.chatboxGroupId;
    if (chatbox >= 0 && chatbox !== preservedGroupId) targets.add(CHATBOX_MODAL_TARGET_UID);
    if (targets.size === 0) return false;
    const closesChatbox = targets.has(CHATBOX_MODAL_TARGET_UID);
    if (closesChatbox) {
      this.chatboxGroupId = -1;
      this.chatboxOwner = undefined;
    }
    for (const target of targets) this.closeSubInterface(target);
    if (closesChatbox) {
      this.player.getSession().sendClientPacket(encodeWidgetSetHidden(CHATBOX_MODAL_TARGET_UID, true));
      this.emitInterfaceClosed(chatbox);
    }
    return true;
  }

  public getChatboxGroupId(): number {
    return this.chatboxGroupId;
  }

  /** Owner of the currently mounted chatbox, if its presentation was scoped. */
  public getChatboxOwner(): object | undefined {
    return this.chatboxOwner;
  }

  /** Associate only chatboxes mounted synchronously by this presentation. */
  public withChatboxOwner<T>(owner: object | undefined, present: () => T): T {
    const previous = this.presentingChatboxOwner;
    this.presentingChatboxOwner = owner;
    try { return present(); }
    finally { this.presentingChatboxOwner = previous; }
  }

  /** Close this owner's chatbox without removing an unrelated main modal. */
  public closeChatboxFor(owner: object, mount?: SubInterfaceMount): boolean {
    if (this.chatboxGroupId < 0 || this.chatboxOwner !== owner) return false;
    // A make menu can occupy the same target without replacing the logical chatbox.
    if (mount && this.getSubInterfaceAt(CHATBOX_MODAL_TARGET_UID) !== mount) {
      const group = this.chatboxGroupId;
      this.chatboxGroupId = -1;
      this.chatboxOwner = undefined;
      this.emitInterfaceClosed(group);
      return true;
    }
    this.closeCurrentChatbox(this.player.getDialogueManager?.()?.getOwner?.() === owner);
    return true;
  }

  private closeCurrentChatbox(resetDialogue = true): this {
    const group = this.chatboxGroupId;
    if (group < 0) return this;
    this.chatboxGroupId = -1;
    this.chatboxOwner = undefined;
    if (resetDialogue) this.player.getDialogueManager?.()?.reset?.();
    this.closeSubInterface(CHATBOX_MODAL_TARGET_UID);
    this.player.getSession().sendClientPacket(encodeWidgetSetHidden(CHATBOX_MODAL_TARGET_UID, true));
    this.emitInterfaceClosed(group);
    return this;
  }

  /**
   * A player action closes an open chat dialogue, and only the chatbox: live aborts the dialogue on
   * the action's tick (trigger_ondialogabort, if_closesub) for inventory and worn options other than
   * Examine, prayers, the quick-prayer and run toggles, spell casts and emotes, while tab stones and
   * client-view buttons (world map, wiki, XP drops) leave it (server/docs/dialogue-click-close.md). The action
   * runs after the close, so a dialogue it opens itself (a Rub menu) is the one left showing.
   */
  public closeChatForPlayerAction(): this {
    if (this.chatboxGroupId >= 0) this.closeInterface(this.chatboxGroupId);
    return this;
  }

  /**
   * A question still waiting for its answer (an option menu, a make-X menu) ends when the player is
   * moved: live sends trigger_ondialogabort and if_closesub on the tick of the move (rsprox 237/01149
   * tick 10898, 235/03897 tick 78, 234/03276 tick 6520). A line of a talk stays: a scene moves the player under it.
   */
  public closeChatboxQuestion(): this {
    if (this.player.getCreationMenu?.()) {
      // A make menu may cover a line that is still counted as up: the mounted menu goes, and the line under it, which is no
      // longer on screen. A newer line may instead have covered the menu, which then only loses the selection.
      if (this.getSubInterfaceAt(CHATBOX_MODAL_TARGET_UID)?.groupId === CREATION_MENU_GROUP_ID) {
        if (this.chatboxGroupId >= 0) this.player.getSession().sendClientPacket(encodeTriggerOnDialogAbort());
        this.closeCreationMenu();
        return this.closeCurrentChatbox();
      }
      this.player.setCreationMenu?.(null);
    }
    if (this.chatboxGroupId >= 0) {
      if (!MultiChatboxPrompt.getPending(this.player) && !this.player.getDialogueManager?.()?.isAwaitingAnswer?.()) return this;
      this.player.getSession().sendClientPacket(encodeTriggerOnDialogAbort());
      return this.closeCurrentChatbox();
    }
    return this;
  }

  public isChatboxInterface(groupId: number): boolean {
    return groupId === this.chatboxGroupId;
  }

  /** This open chatbox component was sent with its continue turned off (a held box, "" for its text). */
  public isChatboxPauseOff(uid: number): boolean {
    return uid >>> 16 === this.chatboxGroupId && this.chatboxPauseOff.has(uid);
  }

  /** A scene is holding its chatbox open: a component of it was sent with its continue turned off. */
  public isChatboxHeld(): boolean {
    return this.chatboxGroupId >= 0 && this.chatboxPauseOff.size > 0;
  }

  public hasInterruptibleInterface(): boolean {
    return this.hasModalInterface();
  }

  public hasModalInterface(ignoredMainGroupId?: number): boolean {
    return this.chatboxGroupId >= 0 || [...this.subInterfaceTargets]
      .some(([groupId, entry]) => groupId !== ignoredMainGroupId && (entry.type === 0 || entry.type === 3));
  }

  public getInterruptibleInterfaceOpens(): number {
    return this.interruptibleInterfaceOpens;
  }

  closeInterruptibleInterfaces(worldInteraction = false): this {
    return this.sendInterfaceRemoval(worldInteraction);
  }

  closeInterface(groupId: number): this {
    if (!Number.isInteger(groupId) || groupId < 0) return this;
    if (groupId === this.player.getInterfaceId?.()) return this.sendInterfaceRemoval();
    if (groupId === this.chatboxGroupId) {
      return this.closeCurrentChatbox();
    }
    const target = this.subInterfaceTargets.get(groupId);
    if (target) {
      this.closeSubInterface(target.targetUid);
      // A sub-interface closed by name (an overlay such as a floater) closes "by any route" too.
      this.emitInterfaceClosed(groupId);
    }
    return this;
  }

  /**
   * Queues `callback` to run after the current interface removal has fully returned.
   * A chatbox-close event fires while `sendInterfaceRemoval` is still unwinding; content
   * that reacts by opening another modal (a quest completion scroll) waits for the turn's
   * interface changes to settle instead, still on the same tick.
   */
  public afterInterfaceRemoval(callback: () => void): this {
    this.afterInterfaceRemovalCallbacks.push(callback);
    return this;
  }

  /** Runs the callbacks queued by afterInterfaceRemoval; called at turn boundaries. */
  public flushAfterInterfaceRemoval(): void {
    if (this.afterInterfaceRemovalCallbacks.length === 0) return;
    const callbacks = this.afterInterfaceRemovalCallbacks.splice(0);
    for (const callback of callbacks) {
      try {
        callback();
      } catch (error) {
        console.error("[interfaces] after-removal callback failed", error);
      }
    }
  }

  /** World interactions preserve an opted-in main panel while closing transient interfaces. */
  sendInterfaceRemoval(worldInteraction = false): this {
    if (worldInteraction) {
      const { CustomInterfaceRegistry } = require("../../game/interfaces/CustomInterfaceRegistry") as typeof import("../../game/interfaces/CustomInterfaceRegistry");
      const groupId = this.player.getInterfaceId?.() ?? -1;
      if (CustomInterfaceRegistry.get(groupId)?.lifecycle?.persistOnWorldInteraction === true) {
        this.resetInterfaceState(true);
        this.closeTrackedInterfaces(groupId);
        return this;
      }
    }
    const interfaceId = this.resetInterfaceState();
    const closed = this.closeTrackedInterfaces();
    this.endBankSearch(interfaceId);
    this.emitInterfaceClosed(interfaceId);
    if (closed) return this;
    if (interfaceId >= 0) {
      this.player.getSession().sendClientPacket(encodeWidgetClose(interfaceId));
    }
    return this;
  }

  sendItemContainer(containerOrInterfaceId: number | any, interfaceId?: number): this {
    if (typeof containerOrInterfaceId === "number") {
      return this;
    }
    const container = containerOrInterfaceId;
    if (
      !container ||
      typeof container.getItems !== "function" ||
      typeof container.capacity !== "function" ||
      !Number.isInteger(interfaceId)
    ) {
      return this;
    }

    const items = container.getItems();
    const capacity = container.capacity();
    if (container?.constructor?.name === "Inventory") {
      const slots = Array.from({ length: capacity }, (_, slot) => ({
        slot,
        itemId: items?.[slot]?.getId?.() ?? -1,
        quantity: items?.[slot]?.getAmount?.() ?? 0,
      }));
      this.player.getSession().sendClientPacket(encodeInventorySnapshot(slots));
      return this;
    }
    if (container?.constructor?.name === "Equipment") {
      this.player.getUpdateFlag().flag(Flag.APPEARANCE);
      // The browser builds worn equipment from the appearance block; the official client needs
      // the inventory (94) itself, with quantities (darts, knives), which appearance can't carry.
      if (this.player.getAttribute(NATIVE_CLIENT_ATTRIBUTE) === true) {
        const slots = Array.from({ length: capacity }, (_, slot) => ({
          slot,
          itemId: items?.[slot]?.getId?.() ?? -1,
          quantity: items?.[slot]?.getAmount?.() ?? 0,
        })).filter((slot) => slot.itemId >= 0);
        this.player.getSession().sendClientPacket(
          encodeWidgetRunScript(-1, [], undefined, undefined, { [WORN_INVENTORY_ID]: { capacity, slots } })
        );
      }
      return this;
    }
    return this;
  }

  sendInterfaceItems(interfaceId: number, items?: any): this {
    const resolvedItems = Array.isArray(items) ? items : [];
    const out = new PacketBuilder(53, PacketType.VARIABLE_SHORT);
    out.putInt(interfaceId);
    out.putShort(resolvedItems.length);
    for (const item of resolvedItems) {
      const id = item?.getId?.() ?? item?.id ?? -1;
      const amount = item?.getAmount?.() ?? item?.amount ?? 0;
      if (id < 0 || amount <= 0) {
        out.putInt(-1);
        continue;
      }
      out.putInt(amount);
      out.putShort(id + 1);
    }
    this.player.getSession().write(out);
    return this;
  }

  sendEffectTimer(_seconds: number, _effect: any): this {
    return this;
  }

  /** Shakes the camera on one axis; slot 0 left-right, 1 up-down, 2 forwards-backwards. */
  /**
   * Recolours a text or rectangle component (IF_SETCOLOUR). `colour` is 15-bit RGB as the game
   * sends it - five bits each of red, green and blue, as rsprox logs it.
   */
  /** The ticks until the player's next attack, for the client's attack timer. */
  sendAttackTimer(ticks: number): this {
    this.player.getSession().sendClientPacket(encodeAttackTimer(ticks));
    return this;
  }

  sendInterfaceColour(uid: number, colour: number): this {
    this.player.getSession().sendClientPacket(encodeWidgetSetColour(uid, colour));
    return this;
  }

  sendCameraShake(slot: number, randomAmplitude: number, sineAmplitude = 0, sineFrequency = 0): this {
    // Shake is additive; starting or stopping an axis does not change the base camera mode.
    this.player.getSession().sendClientPacket(encodeCameraShake(slot, randomAmplitude, sineAmplitude, sineFrequency));
    return this;
  }

  sendCameraMoveTo(x: number, y: number, height: number, motion: boolean | CameraMovementOptions = true): this {
    this.cameraState = { mode: "controlled" };
    this.player.getSession().sendClientPacket(encodeCameraMoveTo(x, y, height, motion));
    return this;
  }

  sendCameraLookAt(x: number, y: number, height: number, motion: boolean | CameraMovementOptions = true): this {
    this.cameraState = { mode: "controlled" };
    this.player.getSession().sendClientPacket(encodeCameraLookAt(x, y, height, motion));
    return this;
  }

  sendCameraRotateBy(pitch: number, yaw: number, cycles: number, easing: CameraEasing = "linear"): this {
    this.cameraState = { mode: "controlled" };
    this.player.getSession().sendClientPacket(encodeCameraRotateBy(pitch, yaw, cycles, easing));
    return this;
  }

  sendCameraRotateToCoordinate(x: number, y: number, height: number, cycles: number, easing: CameraEasing = "linear"): this {
    this.cameraState = { mode: "controlled" };
    this.player.getSession().sendClientPacket(encodeCameraRotateToCoordinate(x, y, height, cycles, easing));
    return this;
  }

  /** cam_moveto_arc: swings the camera to (x, y) around (centreX, centreY) over client cycles. */
  sendCameraMoveArc(centreX: number, centreY: number, x: number, y: number, height: number, cycles: number,
    easing: CameraEasing = "linear", ignoreTerrain = false): this {
    this.cameraState = { mode: "controlled" };
    this.player.getSession().sendClientPacket(encodeCameraMoveArc(centreX, centreY, x, y, height, cycles, easing, ignoreTerrain));
    return this;
  }

  sendCameraUnlock(unlock: boolean): this {
    // cam_unlock changes only the scripted pitch constraint, not follow/target/scene ownership.
    this.player.getSession().sendClientPacket(encodeCameraUnlock(unlock));
    return this;
  }

  /** Shows a cache model as the sky (cam_skybox); -1 clears it. cam_reset leaves it in place. */
  sendCameraSkybox(model: number): this {
    this.player.getSession().sendClientPacket(encodeCameraSkybox(model));
    return this;
  }

  sendCameraTranslate(dx: number, dy: number): this {
    this.cameraState = { mode: "controlled" };
    this.player.getSession().sendClientPacket(encodeCameraTranslate(dx, dy));
    return this;
  }

  /**
   * Sets what tile and entity clicks do in a world: a world entity index, -1 for the root world
   * or -2 for the default of every world (net/protocol/InteractionMode.ts).
   */
  sendInteractionMode(worldId: number, tileMode: number, entityMode: number): this {
    this.player.getSession().sendClientPacket(encodeSetInteractionMode(worldId, tileMode, entityMode));
    return this;
  }

  /** Drops a world's own interaction mode, so it follows the default again. */
  sendResetInteractionMode(worldId: number): this {
    this.player.getSession().sendClientPacket(encodeResetInteractionMode(worldId));
    return this;
  }

  /**
   * Ours: tells the browser client where a teleport that has started will land, so that it can build
   * the map there while the animation plays. It changes nothing in the game. A plugin message, so
   * the official client's gateway and older browser clients ignore it. The replaced map regions
   * there go out first, instead of on arrival: the map is built from them.
   */
  sendTeleportDestination(destination: Location): this {
    const session = this.player.getSession();
    // Test doubles of the session have only the methods their test looks at.
    if (!session.hasNetworkClient?.()) return this;
    session.announceMapRegions(destination.getX(), destination.getY());
    session.sendClientPacket(encodePluginMessage("teleport:destination", {
      x: destination.getX(), y: destination.getY(), level: destination.getZ(),
    }));
    return this;
  }

  /** Hides every NPC's menu actions (not Examine) across the client until set false again. */
  sendHideNpcOps(hidden: boolean): this {
    this.player.getSession().sendClientPacket(encodeHideNpcOps(hidden));
    return this;
  }

  /** Hides every ground item's menu actions across the client until set false again. */
  sendHideObjOps(hidden: boolean): this {
    this.player.getSession().sendClientPacket(encodeHideObjOps(hidden));
    return this;
  }

  /**
   * cam_target: the camera follows a tile, or a player, an NPC or a world entity (a boat) by its
   * index, until sendCameraReset.
   */
  sendCameraTarget(
    target: { x: number; y: number; level: number; cycles?: number } | { player: number } | { npc: number } | { worldEntity: number },
  ): this {
    // A timed tile target interpolates from client-only camera coordinates.
    // Keep it controlled until an explicit reset or untimed target replaces it.
    this.cameraState = "cycles" in target && target.cycles !== undefined && target.cycles > 0
      ? { mode: "controlled" } : { mode: "target", target: { ...target } };
    this.player.getSession().sendClientPacket(encodeCameraTarget(target));
    return this;
  }

  /** Resets the camera, ending any shake. */
  sendCameraReset(): this {
    this.cameraState = { mode: "follow" };
    this.player.getSession().sendClientPacket(encodeCameraReset());
    return this;
  }

  /** Plays a graphic on a world tile for this player only. */
  sendGraphic(graphic: Graphic, location: Location): this {
    if (!graphic || !location) return this;
    this.player.getSession().sendClientPacket(encodeTileSpotAnim(
      graphic.id, location.getX(), location.getY(), location.getZ(), graphic.height ?? 0, graphic.delay ?? 0
    ));
    return this;
  }

  /** Plays a graphic on a world tile for everyone in this player's instance within `distance` tiles of it. */
  sendGlobalGraphic(graphic: Graphic, location: Location, distance = 15): this {
    if (!graphic || !location) return this;
    const area = this.player.getPrivateArea();
    World.forEachNetworkPlayer((viewer) => {
      if (viewer.getPrivateArea() !== area
        || !(location.isViewableFromWithin(viewer.getLocation(), distance) || World.observes(viewer, location))) return;
      viewer.getPacketSender().sendGraphic(graphic, location);
    });
    return this;
  }

  sendProjectile(
    start: any,
    end: any,
    offset: number,
    speed: number,
    projectileId: number,
    startHeight: number,
    endHeight: number,
    lockon: any,
    delay: number,
    angle: number = 16,
    distanceOffset: number = 64,
    source: any = null
  ): this {
    if (
      !start ||
      typeof start.getX !== "function" ||
      typeof start.getY !== "function" ||
      !end ||
      typeof end.getX !== "function" ||
      typeof end.getY !== "function"
    ) {
      return this;
    }

    const targetIndex = this.resolveProjectileTargetIndex(lockon);
    const sourceIndex = source == null ? 0 : this.resolveProjectileTargetIndex(source);
    // A projectile whose end is at or before its launch is drawn for one client cycle and
    // vanishes on the caster (the reported "javelin appears on the player, then disappears").
    // Never send that: fall back to a normal 5-cycles-a-tile flight when a caller passes one.
    let endCycleOffset = Math.max(delay + 1, speed);
    if (endCycleOffset <= delay + 1) {
      const tiles = typeof start.getDistance === "function" ? start.getDistance(end) : 0;
      endCycleOffset = delay + 5 + Math.max(0, tiles | 0) * 5;
    }
    this.player.getSession().sendClientPacket(encodeProjectiles([{
      projectileId,
      source: { x: start.getX(), y: start.getY(), level: start.getZ?.() ?? 0 },
      target: { x: end.getX(), y: end.getY(), level: end.getZ?.() ?? start.getZ?.() ?? 0 },
      sourceHeight: startHeight * 4,
      endHeight: endHeight * 4,
      slope: angle,
      startPos: distanceOffset,
      startCycleOffset: delay,
      endCycleOffset,
      targetActor: PacketSender.projectileActor(targetIndex),
      sourceActor: PacketSender.projectileActor(sourceIndex),
    }]));
    return this;
  }

  /** A resolved lock-on index (players negative, NPCs positive, 0 none) as the packet's actor. */
  private static projectileActor(index: number): { kind: "player" | "npc"; index: number } | undefined {
    if (index < 0) return { kind: "player", index: -index - 1 };
    if (index > 0) return { kind: "npc", index: index - 1 };
    return undefined;
  }

  private resolveProjectileTargetIndex(lockon: any): number {
    // Allow projectiles to pass a pre-resolved lock-on index so target binding
    // is stable even if the original lock-on entity reference later changes.
    if (Number.isInteger(lockon)) {
      return lockon;
    }
    if (
      lockon != null &&
      typeof lockon.getIndex === "function" &&
      typeof lockon.isPlayer === "function"
    ) {
      const index = lockon.getIndex();
      if (!Number.isInteger(index) || index < 0) {
        return 0;
      }
      return lockon.isPlayer() ? -(index + 1) : index + 1;
    }
    return 0;
  }

  sendObject(object: any, ops?: Record<number, string> | null, opFlags?: number): this {
    if (
      !object ||
      typeof object.getLocation !== "function" ||
      typeof object.getId !== "function" ||
      typeof object.getType !== "function" ||
      typeof object.getFace !== "function"
    ) {
      return this;
    }

    const location = object.getLocation();
    this.player.getSession().sendClientPacket(encodeLocAddChange(
      object.getId(), location.getX(), location.getY(), location.getZ(), object.getType(), object.getFace(),
      opFlags ?? object.getOpFlags?.(), ops ?? object.getOps?.()
    ));
    return this;
  }

  sendObjectRemoval(object: any): this {
    if (
      !object ||
      typeof object.getLocation !== "function" ||
      typeof object.getType !== "function" ||
      typeof object.getFace !== "function"
    ) {
      return this;
    }

    const location = object.getLocation();
    this.player.getSession().sendClientPacket(encodeLocDel(
      location.getX(), location.getY(), location.getZ(), object.getType(), object.getFace()
    ));
    return this;
  }

  /** A recipient-specific native loc_merge; the target index belongs to player sync. */
  sendObjectMerge(merge: import("../protocol/LocMerge").LocMergePayload): this {
    this.player.getSession().sendClientPacket(encodeLocMerge(merge));
    return this;
  }

  sendObjectAnimation(object: any, animation: any): this {
    if (object?.getLocation) {
      const location = object.getLocation();
      this.player.getSession().sendClientPacket(encodeLocAnim(
        object.getId(), location.getX(), location.getY(), location.getZ(),
        object.getType(), object.getFace(), animation?.getId?.() ?? animation?.id ?? -1
      ));
    }
    return this;
  }

  // Mounts the same native "skillmulti" production list (clientscript 2046, group 270) that
  // smelting/smithing already use successfully - the previous implementation wrote a raw
  // legacy opcode via PlayerSession.write(), which is an unported no-op stub, so the menu
  // never reached the client at all.
  // With an `owner` the menu counts as that owner's open chatbox in place of the box it covers, so a click that
  // closes a chat closes it (closeChatForPlayerAction). The client is sent the same packets either way.
  sendCreationMenu(menu: any, owner?: object): this {
    if (this.player.getDialogueManager?.()?.refusesQuestion?.()) {
      this.player.getDialogueManager().reset();
      return this.sendInterfaceRemoval();
    }
    if (
      !menu ||
      typeof menu.getItems !== "function" ||
      typeof menu.getTitle !== "function"
    ) {
      return this;
    }

    const rawItems = menu.getItems();
    const items = (Array.isArray(rawItems) ? rawItems.filter((id: unknown) => Number.isInteger(id)) : [])
      .slice(0, 18);
    if (items.length <= 0) {
      return this;
    }

    this.player.setCreationMenu?.(menu);
    const options = menu.getOptions?.() ?? {};
    const names = items.map((id: number, index: number) => options.labels?.[index]
      ?? (CacheDefinitions.hasItem(id) ? CacheDefinitions.getItem(id).name : "null"));
    const maxAmount = Number.isInteger(options.maxAmount)
      ? Math.max(0, Math.min(options.maxAmount, CREATION_MENU_MAX_QUANTITY))
      : CREATION_MENU_MAX_QUANTITY;
    const lastAmount = Number.isInteger(options.lastAmount) ? Math.max(0, Math.min(options.lastAmount, maxAmount)) : maxAmount;
    const paddedIds = [...items];
    while (paddedIds.length < 18) paddedIds.push(-1);

    if (owner) {
      const previous = this.chatboxGroupId;
      this.chatboxOwner = owner;
      this.chatboxGroupId = CREATION_MENU_GROUP_ID;
      this.chatboxPauseOff.clear();
      if (previous >= 0 && previous !== CREATION_MENU_GROUP_ID) this.emitInterfaceClosed(previous);
    }
    this.sendInterfaceScript(2379)
      .setChatboxUnclamped(true)
      .sendInterfaceDisplayState(CHATBOX_MODAL_TARGET_UID, false)
      .sendSubInterface(CHATBOX_MODAL_TARGET_UID, CREATION_MENU_GROUP_ID, 0);
    for (let i = 0; i < items.length; i++) {
      const buttonId = (CREATION_MENU_GROUP_ID << 16) | (CREATION_MENU_FIRST_ITEM_COMPONENT + i);
      this.sendInterfaceFlagsRange(buttonId, 0, CREATION_MENU_MAX_QUANTITY, CREATION_MENU_OP_FLAGS);
    }
    const lastItem = this.player.getAttribute?.(CREATION_MENU_LAST_ITEM_ATTRIBUTE);
    if (Number.isInteger(lastItem)) this.sendConfig(CREATION_MENU_LAST_ITEM_VARP, lastItem);
    this.sendInterfaceScript(2046, [
      Number.isInteger(options.mode) ? options.mode : 0,
      [String(menu.getTitle() ?? "What would you like to make?"), ...names].join("|"),
      maxAmount,
      ...paddedIds,
      lastAmount,
    ]);
    return this;
  }

  closeCreationMenu(): this {
    this.player.setCreationMenu?.(null);
    return this
      .closeSubInterface(CHATBOX_MODAL_TARGET_UID)
      .sendInterfaceDisplayState(CHATBOX_MODAL_TARGET_UID, true);
  }

  alterGroundItem(item: any): this {
    if (!item || typeof item.getPosition !== "function" || typeof item.getItem !== "function") {
      return this;
    }
    this.player.getSession().sendClientPacket(encodeGroundItemsDelta(
      ++this.groundItemSerial, [this.groundItemView(item)], []
    ));
    return this;
  }

  deleteGroundItem(item: any): this {
    if (!item || typeof item.getPosition !== "function" || typeof item.getItem !== "function") {
      return this;
    }
    this.player.getSession().sendClientPacket(encodeGroundItemsDelta(
      ++this.groundItemSerial, [], [item.getId()]
    ));
    return this;
  }

  createGroundItem(item: any): this {
    if (!item || typeof item.getPosition !== "function" || typeof item.getItem !== "function") {
      return this;
    }
    this.player.getSession().sendClientPacket(encodeGroundItemsDelta(
      ++this.groundItemSerial, [this.groundItemView(item)], []
    ));
    return this;
  }

  sendGroundItems(items: any[]): this {
    const stacks = items.map((item) => this.groundItemView(item));
    const session = this.player.getSession();
    session.sendClientPacket(encodeGroundItems(++this.groundItemSerial, stacks.slice(0, GROUND_ITEMS_PER_PACKET)));
    for (let i = GROUND_ITEMS_PER_PACKET; i < stacks.length; i += GROUND_ITEMS_PER_PACKET) {
      session.sendClientPacket(encodeGroundItemsDelta(++this.groundItemSerial, stacks.slice(i, i + GROUND_ITEMS_PER_PACKET), []));
    }
    return this;
  }

  private groundItemView(item: any): GroundItemView {
    const position = item.getPosition();
    const owner = item.getOwner?.();
    const mine = owner === this.player.getUsername();
    return {
      id: item.getId(),
      itemId: item.getItem().getId(),
      quantity: item.getItem().getAmount(),
      x: position.getX(),
      y: position.getY(),
      level: position.getZ(),
      ...item.getTiming?.(),
      enabledOps: item.getEnabledOps?.(this.player) ?? 0x1f,
      ownerId: mine ? this.player.getIndex() : -1,
      isPrivate: item.getState?.() === 0,
      ownership: owner == null ? 0 : mine ? 1 : 2,
    };
  }

  sendSkill(skill: any): this {
    if (!skill || typeof skill.getIndex !== "function") {
      return this;
    }
    const skillManager = this.player?.getSkillManager?.();
    if (!skillManager) {
      return this;
    }

    this.player.getSession().sendClientPacket(encodeSkillsDelta(
      [this.skillView(skill)], skillManager.getTotalLevel(), skillManager.getCombatLevel()
    ));
    return this;
  }

  sendInventorySlot(slot: number, itemId: number, quantity: number): this {
    this.player.getSession().sendClientPacket(encodeInventorySlot(slot, itemId, quantity));
    return this;
  }

  sendSkillsSnapshot(): this {
    const manager = this.player.getSkillManager();
    // The packet has room for 255 bytes, 10 a skill: plugins' skills that don't fit follow one by one.
    const skills = Skill.values();
    this.player.getSession().sendClientPacket(encodeSkillsSnapshot(
      skills.slice(0, SKILLS_IN_SNAPSHOT).map((skill) => this.skillView(skill)),
      manager.getTotalLevel(),
      manager.getCombatLevel()
    ));
    for (const skill of skills.slice(SKILLS_IN_SNAPSHOT)) this.sendSkill(skill);
    return this;
  }

  private skillView(skill: Skill): SkillView {
    const manager = this.player.getSkillManager();
    const baseLevel = manager.getMaxLevel(skill);
    const currentLevel = manager.getCurrentLevel(skill);
    return {
      id: skill.getClientId(),
      xp: manager.getExperience(skill),
      baseLevel,
      virtualLevel: baseLevel,
      boost: currentLevel - baseLevel,
      currentLevel,
    };
  }

  sendVarbit(id: number, value: number): this {
    if (id === 12393) this.busyWrites++;
    if (id === 6719) this.minimapStateWrites++;
    const { baseVar, startBit, endBit } = CacheDefinitions.getVarbit(id);
    let mask = BIT_MASKS[endBit - startBit];
    // Match the client's varbit range handling and shared backing varp.
    const stored = value < 0 || (mask !== -1 && value > mask) ? 0 : value;
    mask <<= startBit;
    this.varps.set(baseVar, (this.getVarp(baseVar) & ~mask) | ((stored << startBit) & mask));
    this.player.getSession().sendClientPacket(encodeVarbit(id, value));
    return this;
  }

  sendDestination(x: number, y: number): this {
    this.player.getSession().sendClientPacket(encodeDestination(x, y));
    return this;
  }

  sendRootInterface(groupId: number): this {
    this.player.getSession().sendClientPacket(encodeWidgetSetRoot(groupId));
    return this;
  }

  sendSubInterface(
    targetUid: number,
    groupId: number,
    type = 1,
    options: Parameters<typeof encodeWidgetOpenSub>[3] = {}
  ): this {
    this.mountSubInterface(targetUid, groupId, type, options);
    return this;
  }

  /** Mount as usual, returning the exact lifetime owned by this call, even if an opened hook replaces it. */
  mountSubInterface(
    targetUid: number,
    groupId: number,
    type = 1,
    options: Parameters<typeof encodeWidgetOpenSub>[3] = {}
  ): SubInterfaceMount {
    if (targetUid === MAIN_MODAL_TARGET_UID) this.resetMainModalSize(groupId);
    const mount = this.rememberSubInterface(targetUid, groupId, type);
    // A (re)mounted group starts with its cache text, so resend everything written to it.
    this.player.getFrameUpdater().clearGroup(groupId);
    this.player.getSession().sendClientPacket(encodeWidgetOpenSub(targetUid, groupId, type, options));
    if (targetUid === MAIN_MODAL_TARGET_UID) {
      for (const { scriptId, args } of options.postScripts ?? []) this.noteMainModalSize(scriptId, args);
      this.mainModalSizeSent = false;
    }
    if (groupId === MAIN_INVENTORY_GROUP_ID) {
      this.player.getSession().sendClientPacket(
        encodeWidgetSetFlagsRange(MAIN_INVENTORY_WIDGET_UID, 0, 27, MAIN_INVENTORY_SLOT_FLAGS)
      );
    }
    this.emitInterfaceOpened(targetUid, groupId, type);
    return mount;
  }

  private noteMainModalSize(scriptId: number, args: readonly unknown[] = []): void {
    if (!MAIN_MODAL_SIZE_SCRIPTS.has(scriptId)) return;
    this.mainModalSizeIsOrdinary = args[0] === -1 && args[1] === -1;
    this.mainModalSizeSent = true;
  }

  /**
   * Live sends a size script before every main window it opens, and none when one closes. A window
   * here that sends none gets the ordinary size back if the one before it changed it. Script 917
   * because 2524 also closes a phone's side panel.
   */
  private resetMainModalSize(groupId: number): void {
    if (this.mainModalSizeSent || this.mainModalSizeIsOrdinary) return;
    if (this.getSubInterfaceAt(MAIN_MODAL_TARGET_UID)?.groupId === groupId) return; // Redrawn in place.
    this.sendInterfaceScript(917, [-1, -1]);
  }

  /**
   * Track a mount (the tab and chatbox paths too). A group lives at one target, so one still
   * mounted at another is closed there first.
   */
  private rememberSubInterface(targetUid: number, groupId: number, type: number): SubInterfaceMount {
    if (type === 0 || type === 3) this.interruptibleInterfaceOpens++;
    const existing = this.subInterfaceTargets.get(groupId);
    if (existing && existing.targetUid !== targetUid) {
      this.player.getSession().sendClientPacket(encodeWidgetCloseSub(existing.targetUid));
    }
    for (const [mountedGroupId, mounted] of this.subInterfaceTargets) {
      if (mounted.targetUid === targetUid) {
        this.subInterfaceTargets.delete(mountedGroupId);
        if (mountedGroupId !== groupId) this.releaseInterfaceInventories(mountedGroupId);
      }
    }
    const mount: SubInterfaceMount = Object.freeze({ targetUid, groupId, type });
    this.subInterfaceTargets.set(groupId, mount);
    this.closedSubInterfaceTargets.delete(targetUid);
    return mount;
  }

  /**
   * Whether `targetUid` was closed and nothing tracked has been mounted there since. The login gameframe's
   * mounts are not tracked, so for a side tab this, not getSubInterfaceAt, says it is gone.
   */
  isSubInterfaceClosed(targetUid: number): boolean {
    return this.closedSubInterfaceTargets.has(targetUid);
  }

  /** The gameframe was sent again, with every side tab mounted: nothing closed before it still is. */
  forgetClosedSubInterfaces(): void {
    this.closedSubInterfaceTargets.clear();
  }

  getSubInterfaceAt(targetUid: number): SubInterfaceMount | undefined {
    for (const mount of this.subInterfaceTargets.values()) {
      if (mount.targetUid === targetUid) return mount;
    }
    return undefined;
  }

  /** A delayed owner may close only its own still-current mount, never a replacement. */
  closeSubInterfaceMount(mount: SubInterfaceMount): boolean {
    if (this.subInterfaceTargets.get(mount.groupId) !== mount) return false;
    this.closeSubInterface(mount.targetUid);
    return true;
  }

  /**
   * "interface:opened" { player, groupId, targetUid, type }: a group was mounted, by whichever
   * plugin, so content that follows another's interface (a tutorial pointing at a screen as it
   * opens) needs no hook in that plugin. The counterpart of "interface:closed".
   */
  private emitInterfaceOpened(targetUid: number, groupId: number, type: number): void {
    pluginManager ??= (require("../../plugins/PluginManager") as typeof import("../../plugins/PluginManager")).PluginManager;
    pluginManager.emitCustomEvent("interface:opened", { player: this.player, groupId, targetUid, type });
  }

  isWorldMapOpen(): boolean {
    return this.subInterfaceTargets.has(WORLD_MAP_GROUP_ID);
  }

  /** Every group mounted as a sub-interface right now, with where and how (read-only copies). */
  getOpenSubInterfaces(): SubInterfaceMount[] {
    return [...this.subInterfaceTargets.values()];
  }

  /** Whether `groupId` is mounted as a sub-interface (modal or overlay) right now. */
  isSubInterfaceOpen(groupId: number): boolean {
    return this.subInterfaceTargets.has(groupId);
  }

  /** The last position sendWorldMapPosition sent, packed; -1 before any. */
  private worldMapPosition = -1;

  getWorldMapPosition(): number {
    return this.worldMapPosition;
  }

  /** The grave sent with that position, packed; -1 for none. */
  private sentWorldMapGrave = -1;

  getSentWorldMapGrave(): number {
    return this.sentWorldMapGrave;
  }

  /**
   * "world-map:markers" { player, grave }: the Gravestones plugin answers with the tile of the
   * player's standing grave. Packed, or -1 without one.
   */
  worldMapGrave(): number {
    pluginManager ??= (require("../../plugins/PluginManager") as typeof import("../../plugins/PluginManager")).PluginManager;
    const markers: { player: unknown; grave: { x: number; y: number; z: number } | null } = { player: this.player, grave: null };
    pluginManager.emitCustomEvent("world-map:markers", markers);
    return markers.grave ? packWorldMapCoord(markers.grave.x, markers.grave.y, markers.grave.z) : -1;
  }

  /**
   * worldmap_transmitdata (1749): where the world map marks the player, a clue (never seen sent
   * in a live capture) and the player's grave.
   */
  sendWorldMapPosition(location: Location): this {
    this.worldMapPosition = packWorldMapCoord(location.getX(), location.getY(), location.getZ());
    this.sentWorldMapGrave = this.worldMapGrave();
    return this.sendInterfaceScript(1749, [this.worldMapPosition, -1, this.sentWorldMapGrave]);
  }

  /**
   * Where the world map marks the player: their tile, or aboard a boat the boat's own tile (its
   * world entity's coordinate, as an OSRS capture of a player sailing shows; docs/world-map.md).
   */
  worldMapLocation(): Location {
    const boat = BoatManager.getBoatAboard(this.player);
    if (!boat) return this.player.getLocation();
    const tile = boat.worldTile();
    return new Location(tile.x, tile.y, tile.level);
  }

  toggleWorldMap(): this {
    if (this.isWorldMapOpen()) {
      return this.closeSubInterface(WORLD_MAP_TARGET_UID);
    }
    return this
      .sendWorldMapPosition(this.worldMapLocation())
      .sendSubInterface(WORLD_MAP_TARGET_UID, WORLD_MAP_GROUP_ID)
      .sendInterfaceFlagsRange((WORLD_MAP_GROUP_ID << 16) | 21, 0, 4, 1 << 1);
  }

  closeWorldMap(): this {
    return this.closeSubInterface(WORLD_MAP_TARGET_UID);
  }

  sendContentData(source: string, datasets: Array<{ key: string; rows: unknown[] }>): this {
    this.player.getSession().sendClientPacket(encodeContentData(source, datasets));
    return this;
  }

  private setChatboxUnclamped(unclamped: boolean): this {
    if (unclamped || this.chatboxUnclamped) {
      this.sendVarbit(CHATMODAL_UNCLAMP_VARBIT, unclamped ? 1 : 0);
      this.chatboxUnclamped = unclamped;
    }
    return this;
  }

  closeSubInterface(targetUid: number): this {
    if (targetUid === CHATBOX_MODAL_TARGET_UID) this.setChatboxUnclamped(false);
    this.closedSubInterfaceTargets.add(targetUid);
    for (const [groupId, entry] of this.subInterfaceTargets) {
      if (entry.targetUid === targetUid) {
        this.subInterfaceTargets.delete(groupId);
        this.releaseInterfaceInventories(groupId);
      }
    }
    this.player.getSession().sendClientPacket(encodeWidgetCloseSub(targetUid));
    return this;
  }

  sendInterfaceFlags(uid: number, flags: number): this {
    this.player.getSession().sendClientPacket(encodeWidgetSetFlags(uid, flags));
    return this;
  }

  /**
   * IF_SETEVENTS. With `ops` (bit N for op N+1) it is IF_SETEVENTS_V2, the only way to enable
   * ops 11-32 - the bank's op 11 Examine.
   */
  sendInterfaceFlagsRange(uid: number, fromSlot: number, toSlot: number, flags: number, ops?: number): this {
    if (this.chatboxGroupId >= 0 && uid >>> 16 === this.chatboxGroupId && fromSlot === -1) {
      if ((flags & 1) !== 0) this.chatboxPauseOff.delete(uid);
      else this.chatboxPauseOff.add(uid);
    }
    this.player.getSession().sendClientPacket(ops === undefined
      ? encodeWidgetSetFlagsRange(uid, fromSlot, toSlot, flags)
      : encodeWidgetSetFlagsRangeV2(uid, fromSlot, toSlot, flags, ops));
    return this;
  }

  sendInterfaceScript(
    scriptId: number,
    args: (number | string | bigint)[] = [],
    varps?: Record<number, number>,
    varbits?: Record<number, number>,
    inventories?: Record<number, ScriptInventorySnapshot>
  ): this {
    this.noteMainModalSize(scriptId, args);
    this.player
      .getSession()
      .sendClientPacket(
        encodeWidgetRunScript(scriptId, args, varps, varbits, inventories)
      );
    return this;
  }

  /**
   * Sends a whole inventory by its cache id (for example a boat's cargo hold, 963), so the
   * cache scripts reading it redraw. It rides a run-script packet with no script (id -1).
   */
  sendInventory(
    inventoryId: number,
    capacity: number,
    items: ReadonlyArray<{ id: number; amount: number } | null>,
    ownerGroupId?: number
  ): this {
    if (ownerGroupId !== undefined) this.inventoryOwners.set(inventoryId, ownerGroupId);
    const slots = Array.from({ length: capacity }, (_, slot) => ({
      slot,
      itemId: items[slot]?.id ?? -1,
      quantity: items[slot]?.amount ?? 0,
    }));
    return this.sendInterfaceScript(-1, [], undefined, undefined, { [inventoryId]: { capacity, slots } });
  }

  /** Discard only the client mirror. Subsequent snapshots/slots are still accepted normally. */
  sendInventoryStopTransmit(inventoryId: number): this {
    const packet = encodeInventoryStopTransmit(inventoryId);
    this.inventoryOwners.delete(inventoryId);
    this.player.getSession().sendClientPacket(packet);
    return this;
  }

  private releaseInterfaceInventories(groupId: number): void {
    for (const [inventoryId, owner] of this.inventoryOwners) {
      if (owner === groupId) this.sendInventoryStopTransmit(inventoryId);
    }
  }

  /** RUNCLIENTSCRIPT. A number[] or string[] argument is one of the cache's array arguments. */
  sendClientScript(scriptId: number, ...args: ScriptArg[]): this {
    this.noteMainModalSize(scriptId, args);
    this.player.getSession().sendClientPacket(encodeRunClientScript(scriptId, args));
    return this;
  }

  sendExpDrop(skill: any, exp: number): this {
    if (!skill || typeof skill.getIndex !== "function") {
      return this;
    }
    const out = new PacketBuilder(116);
    out.put(skill.getClientId());
    out.putInt(exp);
    this.player.getSession().write(out);
    return this;
  }
}
