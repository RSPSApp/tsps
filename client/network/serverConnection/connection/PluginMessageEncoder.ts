import { compressPluginMessage, preparePluginMessage } from "../../../common/network/ChunkedPluginMessages";

type Frame = Record<string, unknown>;
type Reply = { frames: Frame[] } | { error: string };

/** One pending message per stream. The caller cancels pending work before closing the session. */
export class PluginMessageEncoder {
    private worker?: Worker;
    private unavailable = false;
    private pending = false;

    constructor(private readonly send: (frame: Frame) => void, private readonly fail: (message: string) => void) {}

    close(): void {
        this.worker?.terminate();
        this.worker = undefined;
        this.pending = false;
    }

    encode(data: Frame): void {
        if (this.pending) throw new Error("A plugin message is already pending");
        const job = preparePluginMessage(data);
        if (!job) return this.send(data);
        if (this.unavailable || typeof Worker === "undefined") {
            for (const frame of compressPluginMessage(job)) this.send(frame);
            return;
        }

        // Keep the serialized bytes for synchronous recovery if the worker chunk fails to load.
        const fallback = () => {
            this.close();
            this.unavailable = true;
            try {
                for (const frame of compressPluginMessage(job)) this.send(frame);
            } catch (error) {
                this.fail(String(error));
            }
        };
        try {
            const worker = this.worker ??= new Worker(new URL("./PluginMessageEncodeWorker.ts", import.meta.url));
            this.pending = true;
            worker.onmessage = ({ data }: MessageEvent<Reply>) => {
                if (this.worker !== worker || !this.pending) return;
                this.pending = false;
                worker.onmessage = worker.onerror = worker.onmessageerror = null;
                if ("error" in data) return this.fail(data.error);
                try {
                    for (const frame of data.frames) this.send(frame);
                } catch (error) {
                    this.fail(String(error));
                }
            };
            worker.onerror = worker.onmessageerror = () => {
                if (this.worker === worker && this.pending) fallback();
            };
            worker.postMessage(job);
        } catch {
            fallback();
        }
    }
}
