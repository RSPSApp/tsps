import type { Schedule } from "./Schedule";

type Task = { owner: object; method: string; every: number; last: number };

/** RuneLite's Scheduler: runs the methods that running plugins list in `static schedule`, between client ticks. */
export class Scheduler {
    private tasks: readonly Task[] = [];

    /** The first run is a whole period away. */
    register(owner: object): void {
        const schedule = (owner.constructor as { schedule?: Record<string, Schedule> }).schedule ?? {};
        const last = performance.now();
        this.tasks = [...this.tasks, ...Object.entries(schedule).map(([method, { period, unit }]) => ({ owner, method, every: period * unit, last }))];
    }

    unregister(owner: object): void {
        this.tasks = this.tasks.filter((task) => task.owner !== owner);
    }

    tick(): void {
        if (this.tasks.length === 0) return;
        const now = performance.now();
        for (const task of this.tasks) {
            if (now - task.last <= task.every) continue;
            task.last = now;
            const failed = (error: unknown) => console.warn(`[Scheduler] ${task.owner.constructor.name}.${task.method} failed`, error);
            try {
                // One that waits for something fails later.
                Promise.resolve((task.owner as Record<string, () => unknown>)[task.method]()).catch(failed);
            } catch (error) {
                failed(error);
            }
        }
    }
}
