import { SeqType } from '../../rs/config/seqtype/SeqType';
import type { CacheInfo } from '../../rs/cache/CacheInfo';
import { SeqBase } from '../../rs/model/seq/SeqBase';
import { SeqFrame } from '../../rs/model/seq/SeqFrame';

import {RigAnimationRow, validateRigAnimation} from './RigAnimationData';
export type {RigAnimationRow} from './RigAnimationData';
export {validateRigAnimation} from './RigAnimationData';
const entries = new Map<number, {row: RigAnimationRow; base: SeqBase; frames: SeqFrame[]; types: Map<string, SeqType>}>();
export const RIG_FRAME_BASE = 0x70000000;
export const RigAnimationRegistry = {
    accept(input: RigAnimationRow) {
        validateRigAnimation(input);
        const row = structuredClone(input), count = row.channels.length;
        const base = new SeqBase(RIG_FRAME_BASE + row.id, count, row.channels.map(c => c.type), Array(count).fill(true), new Uint16Array(count).fill(65535), row.channels.map(c => c.labels));
        const groups = row.channels.map((_, i) => i);
        const frames = row.frames.map((values, i) => new SeqFrame(row.frameLengths[i], base, count, groups, values.map(v => v[0]), values.map(v => v[1]), values.map(v => v[2]), Array(count).fill(-1), row.channels.some(c => c.type === 5), row.channels.some(c => c.type === 7)));
        entries.set(row.id, {row, base, frames, types: new Map()});
    },
    get(id: number) { return entries.get(id)?.row; },
    remove(id: number) { entries.delete(id); },
    all(): RigAnimationRow[] { return [...entries.values()].map(e => e.row); },
    clear() { entries.clear(); },
    frame(id: number): SeqFrame | undefined {
        const offset = id - RIG_FRAME_BASE;
        return offset >= 0 ? entries.get(Math.floor(offset / 256))?.frames[offset % 256] : undefined;
    },
    sequence(id: number, info: CacheInfo): SeqType | undefined {
        const entry = entries.get(id);
        if (!entry) return undefined;
        const key = `${info.game}:${info.revision}`;
        if (!entry.types.has(key)) {
            const row = entry.row, seq = new SeqType(id, info);
            seq.frameIds = row.frames.map((_, i) => RIG_FRAME_BASE + id * 256 + i);
            seq.frameLengths = [...row.frameLengths]; seq.frameStep = row.loop ? row.frames.length-(row.loopStart??0) : -1;
            seq.maxLoops = row.loop ? 99 : 1; seq.looping = row.loop; seq.forcedPriority = row.priority;
            seq.priority = 0; seq.precedenceAnimating = 0;
            entry.types.set(key, seq);
        }
        return entry.types.get(key);
    },
};
