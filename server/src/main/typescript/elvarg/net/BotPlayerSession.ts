import { PlayerSession } from "./PlayerSession";
import { PacketBuilder } from "./packet/PacketBuilder";
import { WorldEntitySync } from "../game/content/sailing/WorldEntitySync";

const BOT_CHANNEL = {
  readyState: 1,
  connected: true,
  send: (_payload?: unknown) => {},
  removeAllListeners: (_event?: string) => {},
  on: (_event?: string, _handler?: (...args: unknown[]) => void) => {},
  disconnect: () => {},
};

export class BotPlayerSession extends PlayerSession {
  /** A bot has no login handshake: its Player binds the session when it is made (Player's constructor). */
  public override readonly bindsPlayerOnCreate: boolean = true;

  private static idleFlushStrideCache: number | null = null;
  private static getIdleFlushStride(): number {
    if (BotPlayerSession.idleFlushStrideCache !== null) return BotPlayerSession.idleFlushStrideCache;
    const raw = process.env.BOT_IDLE_FLUSH_STRIDE;
    const parsed = raw !== undefined ? Math.floor(Number(raw)) : 3;
    BotPlayerSession.idleFlushStrideCache = Number.isFinite(parsed) && parsed >= 1 ? parsed : 3;
    return BotPlayerSession.idleFlushStrideCache;
  }

  constructor() {
    super(BOT_CHANNEL as any);
  }

  public processPackets(): void {
    // Bots receive no network packets; a bot driven by the player SDK has an input queue
    // (attachBotInput) whose clicks run here, at the start of its turn, like a client's.
    super.processPackets();
  }

  public write(_builder: PacketBuilder): void {
    // Bots do not emit outbound packets.
  }

  /**
   * Who was in view at the last sync, and for each NPC what its sync sends only when it differs from the last (NpcSyncState:
   * its options and head icon, set without an update flag): a swap of one actor for another, or such a change, is sent at once.
   */
  private lastFlushedView: Map<object, string> | null = null;

  private static npcSignature(npc: any): string {
    return `${npc.getEnabledOps?.() ?? -1}:${npc.getHeadIcon?.() ?? -1}:${npc.getInteractingMobile?.()?.getIndex?.() ?? -1}`;
  }

  private viewOf(player: any): Map<object, string> {
    const view = new Map<object, string>();
    for (const other of player.getLocalPlayers()) view.set(other, "");
    for (const npc of player.getLocalNpcs()) view.set(npc, BotPlayerSession.npcSignature(npc));
    return view;
  }

  private shouldFlushThisTick(tick: number): boolean {
    const stride = BotPlayerSession.getIdleFlushStride();
    if (stride <= 1 || tick <= 0 || !this.hasReplayedScene) return true;
    if (this.hasNetworkClient() || this.isRecorded()) return true;
    // A stream of its own (a second watcher, or a mirror that restarted) is state-driven like the main one, so it can skip as
    // well; but a fresh one has not been started yet (its first sync is the login-style start the taps wait for).
    if (this.tapStream != null && this.tapStream.playerSync == null) return true;
    const player = this.player;
    if (!player || !player.isRegistered?.()) return true;
    if (((tick + player.getIndex()) % stride) === 0) return true;
    if (player.getPrivateArea?.() != null) return true;
    if (player.isNeedsPlacement?.()) return true;
    if (player.getCombat?.()?.hasPendingWork?.()) return true;
    if (player.getMovementQueue?.()?.hasPendingWork?.()) return true;
    if (player.getInteractingMobile?.() != null) return true;
    if (player.getUpdateFlag?.()?.isUpdateRequired?.()) return true;
    // Boats are synced by state like NPCs (WorldEntitySync): with one in view, every tick.
    if (WorldEntitySync.anyInView(player)) return true;
    const localPlayers = player.getLocalPlayers();
    const localNpcs = player.getLocalNpcs();
    const last = this.lastFlushedView;
    if (!last || last.size !== localPlayers.length + localNpcs.length) return true;
    for (const other of localPlayers) {
      if (!last.has(other)) return true;
      if (other.getUpdateFlag?.()?.isUpdateRequired?.() || other.getMovementQueue?.()?.hasPendingWork?.()) return true;
    }
    for (const npc of localNpcs) {
      if (last.get(npc) !== BotPlayerSession.npcSignature(npc)) return true;
      if (npc.getUpdateFlag?.()?.isUpdateRequired?.() || npc.getMovementQueue?.()?.hasPendingWork?.()) return true;
      // Shown for one tick, with no update flag of its own.
      if (npc.getHeadbars?.().length) return true;
    }
    return false;
  }

  public flush(tick = 0): void {
    // A bot with a frame tap (the SDK's mirror) is sent the per-tick update a client is: the scene, locs, ground items,
    // player and NPC sync and world entities. Its frames go to the tap (sendClientPacket), never to a connection.
    // When nothing in the bot's own state or local view changed, stagger redundant no-op sync encode/decode across
    // BOT_IDLE_FLUSH_STRIDE ticks; any actor coming or going, movement, combat, update flag, an NPC's options, head icon or second meter,
    // or a boat in view flushes on the tick it happens.
    if (this.hasFrameTap() && this.shouldFlushThisTick(tick)) {
      super.flush(tick);
      if (this.player) this.lastFlushedView = this.viewOf(this.player);
    }
  }

  /** A bot has no connection: its frames go to the taps only, never queued. */
  public sendClientPacket(frame: Buffer): boolean {
    if (!this.hasFrameTap()) return false;
    this.tapMainFrame(frame);
    return true;
  }

  public getChannel(): any {
    return BOT_CHANNEL;
  }
}
