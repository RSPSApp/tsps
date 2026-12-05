import type { SeqFrameLoader } from '../../rs/model/seq/SeqFrameLoader';
import { RigAnimationRegistry } from './RigAnimationRegistry';
export class CustomSeqFrameLoader implements SeqFrameLoader {
    constructor(readonly base: SeqFrameLoader) {}
    load(id: number) { return RigAnimationRegistry.frame(id) ?? this.base.load(id); }
    clearCache() { this.base.clearCache(); }
}
