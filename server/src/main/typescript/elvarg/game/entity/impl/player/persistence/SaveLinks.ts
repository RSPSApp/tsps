import type { Player } from "../Player";

/** A player's state since their last stored save, noted on what left them (a dropped stack, a shop's stock). `player` is null once a save of it is stored. */
export class UnsavedState {
    constructor(public player: Player | null) {}
}

/**
 * Who got something from whom since they were last saved: a backend saves linked players together
 * (docs/player-saves.md, "Players linked by an item"). Nothing here outlives those saves.
 */
export class SaveLinks {
    /** A group this large is saved at once instead of growing; also the most givers noted on one stack. */
    public static readonly LIMIT = 16;
    private states = new WeakMap<Player, UnsavedState>();
    /** Player -> everyone linked with them, themselves included; members share the set. */
    private readonly groups = new Map<Player, Set<Player>>();

    public stateOf(player: Player): UnsavedState {
        let state = this.states.get(player);
        if (!state) this.states.set(player, state = new UnsavedState(player));
        return state;
    }

    public groupOf(player: Player): ReadonlySet<Player> | undefined {
        return this.groups.get(player);
    }

    public link(players: Player[]): ReadonlySet<Player> {
        const sets = [...new Set(players.map((player) => this.groups.get(player) ?? new Set([player])))];
        const group = sets.reduce((largest, set) => set.size > largest.size ? set : largest, new Set<Player>());
        for (const set of sets) if (set !== group) for (const player of set) group.add(player);
        for (const player of players) group.add(player);
        for (const set of sets) for (const player of set) this.groups.set(player, group);
        return group;
    }

    /** A player whose save was refused: the others don't wait for them. */
    public drop(player: Player): void {
        const group = this.groups.get(player);
        this.groups.delete(player);
        group?.delete(player);
        if (group?.size === 1) this.groups.delete([...group][0]);
    }

    /** Saves of these players, with everyone linked, are on their way: their states so far, to settle once stored. */
    public sent(players: Player[]): Map<Player, UnsavedState> {
        const states = new Map<Player, UnsavedState>();
        const all = new Set(players.flatMap((player) => [player, ...(this.groups.get(player) ?? [])]));
        for (const player of all) {
            const state = this.states.get(player);
            this.states.delete(player);
            this.groups.delete(player);
            if (!state) continue;
            if (players.includes(player)) states.set(player, state);
            else state.player = null; // Never saved (a bot): what went through them is settled with the others.
        }
        return states;
    }
}
