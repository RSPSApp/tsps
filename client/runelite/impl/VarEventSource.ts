import { VarbitChanged, VarClientIntChanged, VarClientStrChanged } from "@runelite/api/events";
import type { VarManager } from "../../rs/config/vartype/VarManager";
import type { EventBus } from "../client/eventbus/EventBus";

type Varbit = { id: number; mask: number; shift: number };

/**
 * Posts VarbitChanged, VarClientIntChanged and VarClientStrChanged from the client's variables.
 * The client makes a new VarManager when it loads a cache, and then calls `bind` again.
 */
export class VarEventSource {
    private vars?: VarManager;
    private unbind?: () => void;
    /** What subscribers last heard of. A login clears the variables silently; `sync` compares. */
    private previous = new Int32Array(0);
    /** The 64-bit varps that are set: a login clears those as silently. */
    private readonly longs = new Set<number>();
    private varbits?: Map<number, Varbit[]>;
    private varbitRevision = -1;

    constructor(private readonly bus: Pick<EventBus, "hasSubscribers" | "post">) {}

    bind(vars: VarManager | undefined): void {
        if (!vars || vars === this.vars) return;
        this.unbind?.();
        this.vars = vars;
        this.previous = vars.values.slice();
        this.varbits = undefined;
        this.longs.clear();
        for (const id of vars.varpLongs.keys()) this.longs.add(id);
        const varp = (id: number) => this.varpChanged(id);
        const long = (id: number, value: bigint) => {
            this.longs.add(id);
            if (this.bus.hasSubscribers(VarbitChanged)) this.bus.post(new VarbitChanged(id, -1, value));
        };
        const varc = (id: number, value: unknown) => {
            if (typeof value === "string") {
                if (this.bus.hasSubscribers(VarClientStrChanged)) this.bus.post(new VarClientStrChanged(id));
            } else if (typeof value === "number") {
                if (this.bus.hasSubscribers(VarClientIntChanged)) this.bus.post(new VarClientIntChanged(id));
            }
        };
        vars.varpChangeListeners.add(varp);
        vars.varpLongChangeListeners.add(long);
        vars.varcWriteListeners.add(varc);
        this.unbind = () => {
            vars.varpChangeListeners.delete(varp);
            vars.varpLongChangeListeners.delete(long);
            vars.varcWriteListeners.delete(varc);
        };
    }

    /**
     * Posts every variable that differs from what was last posted: at login, those the last
     * session had set and this account hasn't. RuneLite also posts each varp's zero then, changed
     * or not.
     */
    sync(): void {
        if (!this.vars) return;
        const { values, varpLongs } = this.vars;
        for (let id = 0; id < values.length; id++) if (values[id] !== this.previous[id]) this.varpChanged(id);
        for (const id of [...this.longs]) {
            if (varpLongs.has(id)) continue;
            this.longs.delete(id);
            if (this.bus.hasSubscribers(VarbitChanged)) this.bus.post(new VarbitChanged(id, -1, 0n));
        }
    }

    private varpChanged(id: number): void {
        const value = this.vars!.values[id], changed = this.previous[id] ^ value;
        // Recorded first: a subscriber that writes the same varp posts that change itself.
        this.previous[id] = value;
        if (changed === 0 || !this.bus.hasSubscribers(VarbitChanged)) return;
        let unclaimed = changed;
        for (const varbit of this.varbitsOf(id)) {
            if ((changed & varbit.mask) === 0) continue;
            unclaimed &= ~varbit.mask;
            this.bus.post(new VarbitChanged(id, varbit.id, (value & varbit.mask) >>> varbit.shift));
        }
        if (unclaimed !== 0) this.bus.post(new VarbitChanged(id, -1, value));
    }

    /** The varbits in a varp, in id order. The index is built when something first subscribes. */
    private varbitsOf(varpId: number): readonly Varbit[] {
        const vars = this.vars!;
        if (!this.varbits || this.varbitRevision !== vars.varbitDefinitionRevision) {
            this.varbits = vars.varbitsByVarp();
            this.varbitRevision = vars.varbitDefinitionRevision;
        }
        return this.varbits.get(varpId) ?? [];
    }
}
