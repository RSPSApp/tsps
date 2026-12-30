import type { GameSocket } from "../../network/serverConnection/connection/GameSocket";

/** A game connection fed from a recording. What the client sends goes nowhere. */
export class ReplaySocket extends EventTarget implements GameSocket {
    binaryType: BinaryType = "arraybuffer";
    readonly bufferedAmount = 0;
    readyState: number = 1;

    /** `onRefused`: the client closed it because it can't read the recording (another protocol or packet table). */
    constructor(private readonly onRefused: () => void) { super(); }

    send(): void {}

    /** No close event: to the client this connection was never lost. */
    close(code?: number): void {
        if (this.readyState !== 1) return;
        this.readyState = 3;
        if (code !== undefined && code >= 4000) this.onRefused();
    }

    open(): void {
        this.dispatchEvent(new Event("open"));
    }

    deliver(data: ArrayBuffer): void {
        if (this.readyState === 1) this.dispatchEvent(new MessageEvent("message", { data }));
    }
}
