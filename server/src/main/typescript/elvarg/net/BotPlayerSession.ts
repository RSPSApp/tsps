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

  public flush(): void {
    // Keep bot session open. A bot with a frame tap (the SDK's mirror) is sent the region's ground items as a client is.
    if (this.hasFrameTap()) this.refreshGroundItemRegion();
  }

  /** A bot has no connection: its frames go to the taps only, never queued. */
  public sendClientPacket(frame: Buffer): boolean {
    if (!this.hasFrameTap()) return false;
    this.tapFrame(frame);
    return true;
  }

  public getChannel(): any {
    return BOT_CHANNEL;
  }
}
