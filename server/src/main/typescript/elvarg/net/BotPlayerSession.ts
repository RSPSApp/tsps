import { PlayerSession } from "./PlayerSession";
import { PacketBuilder } from "./packet/PacketBuilder";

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

  public flush(tick = 0): void {
    // A bot with a frame tap (the SDK's mirror) is sent the per-tick update a client is: the scene, locs, ground items,
    // player and NPC sync and world entities. Its frames go to the tap (sendClientPacket), never to a connection.
    if (this.hasFrameTap()) super.flush(tick);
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
