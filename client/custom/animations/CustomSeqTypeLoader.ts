import { CustomAnimationRegistry } from "./CustomAnimationRegistry";
import { RigAnimationRegistry } from "./RigAnimationRegistry";
import { SampledAnimationRegistry } from "./SampledAnimationRegistry";
import type { CacheInfo } from "../../rs/cache/CacheInfo";
import type { SeqTypeLoader } from "../../rs/config/seqtype/SeqTypeLoader";

export class CustomSeqTypeLoader implements SeqTypeLoader {
    constructor(
        readonly base: SeqTypeLoader,
        readonly info: CacheInfo,
        private readonly hasBaseSequence: (id: number) => boolean = (id) => id < base.getCount(),
    ) {}

    load(id: number) {
        if (this.hasBaseSequence(id)) return this.base.load(id);
        const reference = CustomAnimationRegistry.nativeReference(id);
        if (reference) {
            const base = this.base.load(reference.baseSequenceId);
            return Object.assign(Object.create(Object.getPrototypeOf(base)), base, {
                id,
                forcedPriority: reference.priority,
            });
        }
        return RigAnimationRegistry.sequence(id, this.info)
            ?? SampledAnimationRegistry.sequence(id, this.info)
            ?? this.base.load(id);
    }

    getCount(): number {
        let count = this.base.getCount();
        for (const id of [...SampledAnimationRegistry.ids(), ...CustomAnimationRegistry.authoredIds()]) {
            if (id >= count && !this.hasBaseSequence(id)) count = id + 1;
        }
        return count;
    }

    clearCache(): void { this.base.clearCache(); }
}
