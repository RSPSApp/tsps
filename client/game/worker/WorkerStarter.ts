import { type ModuleThread, spawn } from "threads";
import type { ModuleMethods } from "threads/dist/types/master";

/** How long the first start may take, its script's download included. Each retry gets this much more. */
const START_LIMIT_MS = 60_000;
/** The wait before a retry: the first, and the longest. */
const RETRY_DELAY_MS = 1_000;
const MAX_RETRY_DELAY_MS = 10_000;

/**
 * Starts a pool's workers, trying again until each one runs. The pool must never see a failed start:
 * after one, the `threads` library refuses every later task, on healthy workers too.
 */
export class WorkerStarter<T extends ModuleMethods> {
    private readonly cancels = new Set<() => void>();

    constructor(private readonly create: () => Worker) {}

    /** Pending until a worker runs, and for good if `stop` comes first. */
    start(): Promise<ModuleThread<T>> {
        return new Promise((resolve) => this.attempt(1, resolve));
    }

    /** Ends the workers still starting. True if there were any. */
    stop(): boolean {
        const starting = this.cancels.size > 0;
        for (const cancel of this.cancels) cancel();
        this.cancels.clear();
        return starting;
    }

    private attempt(number: number, started: (thread: ModuleThread<T>) => void): void {
        const worker = this.create();
        let done = false;
        const finish = (): boolean => {
            if (done) return false;
            done = true;
            worker.removeEventListener("error", onError);
            this.cancels.delete(cancel);
            return true;
        };
        const cancel = () => { if (finish()) worker.terminate(); };
        const fail = (error: unknown) => {
            if (!finish()) return;
            worker.terminate();
            const delay = Math.min(MAX_RETRY_DELAY_MS, RETRY_DELAY_MS * 2 ** (number - 1));
            console.warn(`Worker start ${number} failed, trying again in ${delay / 1000} s`, error);
            const timer = setTimeout(() => {
                this.cancels.delete(cancelRetry);
                this.attempt(number + 1, started);
            }, delay);
            const cancelRetry = () => clearTimeout(timer);
            this.cancels.add(cancelRetry);
        };
        // The library doesn't listen for this: a script that fails to load would use up the limit.
        const onError = (event: ErrorEvent) => fail(event.message || "its script did not load");
        worker.addEventListener("error", onError);
        this.cancels.add(cancel);
        spawn<T>(worker, { timeout: START_LIMIT_MS * number })
            .then((thread) => { if (finish()) started(thread as ModuleThread<T>); }, fail);
    }
}
