import type { SeqTypeLoader } from "../rs/config/seqtype/SeqTypeLoader";
import { clientPlugins } from "./Hooks";

// Somebody who sits on something: the pose gives them their legs, and what they do or hold gives them their arms.

/** The number of an action for somebody who sits: that of the action itself, from here on. */
const SEATED = 1 << 24;
/** A bow shot: it leaves the legs to the pose under it. */
const SHOT = 426;
/** One cycle of the client. */
const CYCLE_MS = 20;

const client = () => (globalThis as any).__osrsClient;
/** Whether this pose is one of somebody who sits. */
export const sits = (pose: number): boolean => pose >= 0 && !!clientPlugins()?.isSeated(pose);

/** Use the same loader lifetime as the underlying cache, without modifying its methods. */
export function withSeatedActions(loader: SeqTypeLoader): SeqTypeLoader {
    const copies = new WeakMap<object, ReturnType<SeqTypeLoader["load"]>>();
    return {
        clearCache: () => loader.clearCache(),
        getCount: () => loader.getCount(),
        load(sequence) {
            if (sequence < SEATED) return loader.load(sequence);
            const type = loader.load(sequence - SEATED);
            const known = copies.get(type);
            if (known) return known;
            const copy = Object.assign(Object.create(Object.getPrototypeOf(type)), type, { masks: loader.load(SHOT).masks });
            copies.set(type, copy);
            return copy;
        },
    };
}

const byFrames = (type: any) => type?.frameIds?.length > 0 && !type.isSkeletalSeq?.();

/** Old spells move the whole body and would lift somebody out of their seat; the same action with the legs left out doesn't. */
function seated(sequence: number): number {
    if (sequence < 0 || sequence >= SEATED || !client()?.seqTypeLoader || clientPlugins()?.isWholeBodyAction(sequence)) return sequence;
    const type = client().seqTypeLoader.load(sequence);
    return !byFrames(type) || type.masks?.length ? sequence : SEATED + sequence;
}

/** How somebody holds their weapon while they do nothing: `stand` is how they stand with it on the ground. -1: as the pose has it. */
const holding = (stand: number, pose: number) => (stand >= 0 && stand !== pose && client()?.seqTypeLoader && byFrames(client().seqTypeLoader.load(stand)) ? seated(stand) : -1);

/** The frame of that now. Everybody with the same weapon breathes together, as nobody has a clock for it. */
export function holdingFrame(sequence: number): number {
    const lengths: number[] = client().seqTypeLoader.load(sequence).frameLengths;
    let left = Math.floor(performance.now() / CYCLE_MS) % Math.max(1, lengths.reduce((sum, length) => sum + length, 0));
    return Math.max(0, lengths.findIndex((length) => (left -= length) < 0));
}

/**
 * The action of a player with this pose. An action (a shot, a spell) of somebody who walks keeps the legs of the walk, and of somebody who
 * sits those of the seat. Without an action, holding a weapon is one: the server sends how they stand with it in the place of a side step.
 */
export function seatedAction(action: number, pose: number, stand: number): number {
    if (!sits(pose)) return action;
    return action >= 0 ? seated(action) : holding(stand, pose);
}
