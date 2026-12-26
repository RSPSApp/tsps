import { isCacheable, squareKey, varReadsMatch } from "../game/worker/MapSquareCache";
import type { VarManager } from "../rs/config/vartype/VarManager";
import type { SdMapData } from "./loader/SdMapData";
import type { SdMapLoaderInput } from "./loader/SdMapLoaderInput";

type EarlySquare = { input: SdMapLoaderInput; data: Promise<SdMapData | undefined>; build: AbortController };

/**
 * The squares around a teleport's destination, built while the teleport animation still plays. They
 * wait here until the player lands and the map streaming asks for them. One is only handed out if
 * building it now would give the same square: the same settings, runtime changes and vars.
 */
export class EarlySceneLoads {
    /** Longer than any cast between the server's hint and the landing; then the memory is freed. */
    static readonly KEEP_MS = 10_000;

    private readonly squares = new Map<string, EarlySquare>();
    private expiry: ReturnType<typeof setTimeout> | undefined;

    get size(): number {
        return this.squares.size;
    }

    /** Replaces the squares of an earlier teleport. */
    start(inputs: SdMapLoaderInput[], load: (input: SdMapLoaderInput, signal: AbortSignal) => PromiseLike<SdMapData | undefined>): void {
        this.clear();
        for (const input of inputs) {
            const build = new AbortController();
            // A failed or cancelled early build is no error: the square is built again on landing.
            const data = Promise.resolve(load(input, build.signal)).catch(() => undefined);
            this.squares.set(`${input.mapX},${input.mapY}`, { input, data, build });
        }
        if (inputs.length > 0) this.expiry = setTimeout(() => this.clear(), EarlySceneLoads.KEEP_MS);
    }

    /**
     * The early build of the square `input` asks for, if there is one; resolves to undefined if it can't be used.
     * It is the caller's from then on: `signal` cancels it, `clear` no longer does.
     */
    take(input: SdMapLoaderInput, vars: VarManager, signal?: AbortSignal): Promise<SdMapData | undefined> | undefined {
        const id = `${input.mapX},${input.mapY}`;
        const early = this.squares.get(id);
        if (!early) return undefined;
        this.squares.delete(id);
        // An input that can't be stored has changes its key doesn't show.
        if (!isCacheable(input) || squareKey(early.input) !== squareKey(input)) {
            early.build.abort();
            return undefined;
        }
        if (signal?.aborted) early.build.abort();
        else signal?.addEventListener("abort", () => early.build.abort(), { once: true });
        return early.data.then((data) => data?.varReads && varReadsMatch(vars, data.varReads) ? data : undefined);
    }

    clear(): void {
        clearTimeout(this.expiry);
        for (const { build } of this.squares.values()) build.abort();
        this.squares.clear();
    }
}
