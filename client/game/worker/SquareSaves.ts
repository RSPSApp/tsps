import { mapGeometrySources } from "../../render/MapGeometryUpload";
import { changedVariants, writeSquare, type SquareEntry } from "./MapSquareCache";

/**
 * Stores built squares once the worker has nothing to build. Storing one takes the worker 40-155 ms
 * (Varrock), and the player is waiting for that square and for the next one this worker builds.
 * The square's buffers go to the renderer, so a copy waits here; past `limitBytes` of those a square
 * is stored before it is handed over instead.
 */
export class SquareSaves {
    static readonly IDLE_MS = 500;
    /** Between two stored squares: a build that arrives meanwhile goes first. */
    static readonly NEXT_MS = 20;

    limitBytes = 0;
    private readonly waiting = new Map<string, { entry: SquareEntry; bytes: number }>();
    private waitingBytes = 0;
    private builds = 0;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private readonly writing = new Map<string, Promise<void>>();

    constructor(private readonly write: (key: string, entry: SquareEntry) => Promise<void> = writeSquare) {}

    buildStarted(): void {
        this.builds++;
        clearTimeout(this.timer);
    }

    buildEnded(): void {
        this.builds--;
        this.schedule();
    }

    /** Resolves when the caller may give the entry's buffers away. */
    async save(key: string, entry: SquareEntry): Promise<void> {
        const variants = changedVariants(key);
        // Only a square's last changed build is stored (writeSquare): an earlier one need not wait on.
        if (variants) for (const waiting of [...this.waiting.keys()]) if (waiting.startsWith(variants)) this.forget(waiting);
        const bytes = mapGeometrySources(entry.data, true).reduce((sum, source) => sum + source.data.byteLength, 0);
        if (this.waitingBytes + bytes > this.limitBytes) {
            // A square with runtime changes may never look like this again: not worth a wait.
            if (!variants) await this.write(key, entry);
            return;
        }
        this.forget(key);
        let copy: SquareEntry;
        try {
            copy = structuredClone(entry);
        } catch {
            return; // No memory for a copy: the square is shown, not stored.
        }
        this.waiting.set(key, { entry: copy, bytes });
        this.waitingBytes += bytes;
        this.schedule();
    }

    /** Before reading `key`: a copy still waiting is stored first. */
    async settle(key: string): Promise<void> {
        const saved = this.waiting.get(key);
        if (saved) {
            this.forget(key);
            const write = this.write(key, saved.entry).finally(() => {
                if (this.writing.get(key) === write) this.writing.delete(key);
            });
            this.writing.set(key, write);
        }
        await this.writing.get(key);
    }

    private forget(key: string): void {
        this.waitingBytes -= this.waiting.get(key)?.bytes ?? 0;
        this.waiting.delete(key);
    }

    private schedule(delay = SquareSaves.IDLE_MS): void {
        clearTimeout(this.timer);
        if (this.builds > 0 || this.waiting.size === 0) return;
        this.timer = setTimeout(() => {
            const [key] = this.waiting.keys();
            void this.settle(key).then(() => this.schedule(SquareSaves.NEXT_MS));
        }, delay);
    }
}
