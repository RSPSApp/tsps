import { SampledAnimationRegistry } from "../../../custom/animations/SampledAnimationRegistry";
import { applyInterpolatedFrames, interpolationFrame, type ActorInterpolation } from "../../model/seq/FrameInterpolation";
import { Model } from "../../model/Model";
import { ModelData } from "../../model/ModelData";
import { ModelLoader } from "../../model/ModelLoader";
import { SeqFrameLoader } from "../../model/seq/SeqFrameLoader";
import { SkeletalSeqLoader } from "../../model/skeletal/SkeletalSeqLoader";
import { TextureLoader } from "../../texture/TextureLoader";
import { SeqType } from "../seqtype/SeqType";
import { SeqTypeLoader } from "../seqtype/SeqTypeLoader";
import { VarManager } from "../vartype/VarManager";
import { NpcType, npcTypeHasModel } from "./NpcType";
import { NpcTypeLoader } from "./NpcTypeLoader";

export class NpcModelLoader {
    modelCache: Map<number, Model>;
    private sampledRevision = SampledAnimationRegistry.revision;

    constructor(
        readonly npcTypeLoader: NpcTypeLoader,
        readonly modelLoader: ModelLoader,
        readonly textureLoader: TextureLoader,
        readonly seqTypeLoader: SeqTypeLoader,
        readonly seqFrameLoader: SeqFrameLoader,
        readonly skeletalSeqLoader: SkeletalSeqLoader | undefined,
        readonly varManager: VarManager,
        readonly maxCacheEntries = 0,
    ) {
        this.modelCache = new Map();
    }

    getModel(
        npcType: NpcType,
        seqId: number,
        frame: number,
        movementSeqId: number = -1,
        movementFrame: number = -1,
        interpolation?: ActorInterpolation,
        removeVertexSnapping = false,
    ): Model | undefined {
        if (npcType.transforms) {
            const transformed = npcType.transform(this.varManager, this.npcTypeLoader);
            if (!transformed) {
                return undefined;
            }
            return this.getModel(
                transformed,
                seqId,
                frame,
                movementSeqId | 0,
                movementFrame | 0,
                interpolation,
                removeVertexSnapping,
            );
        }

        // NPC has no model IDs defined (opcode 1 was never decoded), or one of them is -1
        if (!npcTypeHasModel(npcType)) {
            return undefined;
        }

        if (this.sampledRevision !== SampledAnimationRegistry.revision) {
            this.clearCache();
        }
        let model = this.modelCache.get(npcType.id);
        if (model && this.maxCacheEntries > 0) {
            this.modelCache.delete(npcType.id);
            this.modelCache.set(npcType.id, model);
        }
        if (!model) {
            const missesBefore = this.modelLoader.missCount ?? 0;
            const models = new Array<ModelData>(npcType.modelIds.length);
            for (let i = 0; i < models.length; i++) {
                let modelData = this.modelLoader.getModel(npcType.modelIds[i]);
                if (modelData) {
                    const offset = npcType.modelOffsets?.[i];
                    if (offset && offset.some(value => value !== 0)) {
                        // Per-component offsets precede merging and animation. Do not
                        // move a cached source mesh that another NPC may also use.
                        modelData = ModelData.copyFrom(modelData, true, false, true, true);
                        modelData.translate(offset[0], offset[1], offset[2]);
                    }
                    models[i] = modelData;
                }
            }
            if ((this.modelLoader.missCount ?? 0) !== missesBefore) {
                // A part is still streaming in; don't cache a partial merge.
                return undefined;
            }

            // A sampled model owns its exact vertex order, including coincident vertices.
            const sampledMesh = models.length === 1 && SampledAnimationRegistry.hasModel(npcType.modelIds[0]);
            const merged = sampledMesh && models[0]
                ? models[0]
                : ModelData.merge(models, models.length);

            if (npcType.recolorFrom) {
                const retexture =
                    npcType.cacheInfo.game === "runescape" && npcType.cacheInfo.revision <= 464;
                for (let i = 0; i < npcType.recolorFrom.length; i++) {
                    merged.recolor(npcType.recolorFrom[i], npcType.recolorTo[i]);
                    if (retexture) {
                        merged.retexture(npcType.recolorFrom[i], npcType.recolorTo[i]);
                    }
                }
            }

            if (npcType.retextureFrom) {
                for (let i = 0; i < npcType.retextureFrom.length; i++) {
                    merged.retexture(npcType.retextureFrom[i], npcType.retextureTo[i]);
                }
            }

            model = merged.light(
                this.textureLoader,
                npcType.ambient + 64,
                npcType.contrast * 5 + 850,
                -30,
                -50,
                -30,
                // Sampled animations move vertices directly without supplying a normal transform.
                this.modelLoader.nativeActorLighting && !sampledMesh ? "actor" : false,
            );

            this.modelCache.set(npcType.id, model);
            while (this.maxCacheEntries > 0 && this.modelCache.size > this.maxCacheEntries) {
                this.modelCache.delete(this.modelCache.keys().next().value!);
            }
        }

        const hasScale = npcType.widthScale !== 128 || npcType.heightScale !== 128;
        const actionSeqType =
            seqId >= 0 && frame >= 0 ? this.seqTypeLoader.load(seqId | 0) : undefined;
        const movementSeqType =
            movementSeqId >= 0 && movementFrame >= 0
                ? this.seqTypeLoader.load(movementSeqId | 0)
                : undefined;

        if (actionSeqType || movementSeqType) {
            model = Model.copyAnimated(model, false, true, removeVertexSnapping);
            const sampledAction = SampledAnimationRegistry.isSampledSequence(actionSeqType);
            const sampledMovement = SampledAnimationRegistry.isSampledSequence(movementSeqType);
            const sampled = sampledAction || !actionSeqType && sampledMovement;
            if (sampled) {
                if (npcType.modelIds.length === 1) {
                    const id = sampledAction ? seqId : movementSeqId;
                    const sampleFrame = sampledAction ? frame : movementFrame;
                    const blend = sampledAction ? interpolation?.base : interpolation?.overlay;
                    SampledAnimationRegistry.apply(
                        model, npcType.modelIds[0], id, sampleFrame, blend?.next ?? sampleFrame, blend?.alpha ?? 0,
                    );
                }
            } else {
                this.applyNpcSequenceTransformations(
                    model,
                    actionSeqType,
                    seqId | 0,
                    frame | 0,
                    sampledMovement ? undefined : movementSeqType,
                    movementSeqId | 0,
                    movementFrame | 0,
                    interpolation,
                    removeVertexSnapping,
                );
            }
        } else if (hasScale) {
            model = Model.copyAnimated(model, true, true);
        }

        if (hasScale) {
            model.scale(npcType.widthScale, npcType.heightScale, npcType.widthScale);
        }

        return model;
    }

    applyNpcSequenceTransformations(
        model: Model,
        baseType: SeqType | undefined,
        baseSeqId: number,
        baseFrame: number,
        overlayType: SeqType | undefined,
        overlaySeqId: number,
        overlayFrame: number,
        interpolation?: ActorInterpolation,
        removeVertexSnapping = false,
    ): void {
        if (removeVertexSnapping && (baseType || overlayType)) model.enableFractionalAnimation();
        if (!baseType) {
            if (overlayType) {
                this.applySingleSequenceToModel(
                    model,
                    overlayType,
                    overlaySeqId | 0,
                    overlayFrame | 0,
                    interpolation,
                );
            }
            return;
        }
        if (!overlayType) {
            this.applySingleSequenceToModel(
                model,
                baseType,
                baseSeqId | 0,
                baseFrame | 0,
                interpolation,
            );
            return;
        }

        if (interpolation && !baseType.isSkeletalSeq() && !overlayType.isSkeletalSeq()) {
            applyInterpolatedFrames(model, this.seqFrameLoader, baseType, baseFrame, interpolation, overlayType, overlayFrame);
            return;
        }

        const baseCached = !!baseType.isSkeletalSeq?.();
        const overlayCached = !!overlayType.isSkeletalSeq?.();

        if (baseCached) {
            const baseSkeletal = this.skeletalSeqLoader?.load(baseType.skeletalId);
            if (!baseSkeletal) return;

            const baseDuration = Math.max(1, baseType.getSkeletalDuration() | 0);
            const baseLocal = Math.max(0, baseFrame | 0) % baseDuration;

            if (overlayCached) {
                if (!Array.isArray(baseType?.skeletalMasks)) {
                    model.animateSkeletal(baseSkeletal, baseLocal | 0);
                    return;
                }

                const overlaySkeletal = this.skeletalSeqLoader?.load(overlayType.skeletalId);
                if (!overlaySkeletal) {
                    model.animateSkeletal(baseSkeletal, baseLocal | 0);
                    return;
                }

                const overlayDuration = Math.max(1, overlayType.getSkeletalDuration() | 0);
                const overlayLocal = Math.max(0, overlayFrame | 0) % overlayDuration;

                model.animateSkeletalComposite(baseSkeletal, baseLocal | 0, {
                    masks: baseType.skeletalMasks,
                    overlay: { seq: overlaySkeletal, frame: overlayLocal | 0 },
                });
                return;
            }

            if (Array.isArray(baseType?.skeletalMasks)) {
                model.animateSkeletal(baseSkeletal, baseLocal | 0, {
                    masks: baseType.skeletalMasks,
                    maskMatch: false,
                });
            } else {
                model.animateSkeletal(baseSkeletal, baseLocal | 0);
            }

            this.applyFrameOverlayToModel(model, baseType, overlayType, overlayFrame | 0, interpolation);
            return;
        }

        if (!baseType.frameIds || baseType.frameIds.length <= 0) {
            return;
        }
        const baseIds = baseType.frameIds as number[];
        const baseIdx = Math.max(0, baseFrame | 0) % (baseIds.length | 0);
        const baseSeqFrame = this.seqFrameLoader.load(baseIds[baseIdx] | 0);
        if (!baseSeqFrame) {
            return;
        }

        const interleave = Array.isArray(baseType?.masks)
            ? (baseType.masks as number[])
            : undefined;

        if (overlayCached) {
            if (!interleave || interleave.length === 0) {
                model.animateInterleavedFrame(baseSeqFrame, !!baseType.op14, undefined, false,
                    interpolationFrame(baseType, interpolation?.base, this.seqFrameLoader), interpolation?.base?.alpha);
                return;
            }

            const overlaySkeletal = this.skeletalSeqLoader?.load(overlayType.skeletalId);
            if (!overlaySkeletal) {
                model.animateInterleavedFrame(baseSeqFrame, !!baseType.op14, undefined, false,
                    interpolationFrame(baseType, interpolation?.base, this.seqFrameLoader), interpolation?.base?.alpha);
                return;
            }

            const overlayDuration = Math.max(1, overlayType.getSkeletalDuration() | 0);
            const overlayLocal = Math.max(0, overlayFrame | 0) % overlayDuration;

            model.animateSkeletal(overlaySkeletal, overlayLocal | 0, {
                masks: Array.isArray(baseType?.skeletalMasks) ? baseType.skeletalMasks : undefined,
                maskMatch: true,
                applyAlpha: false,
            });
            model.animateInterleavedFrame(baseSeqFrame, !!baseType.op14, interleave, false,
                interpolationFrame(baseType, interpolation?.base, this.seqFrameLoader), interpolation?.base?.alpha);
            return;
        }

        if (
            !overlayType.frameIds ||
            overlayType.frameIds.length <= 0 ||
            !interleave ||
            interleave.length === 0
        ) {
            model.animateInterleavedFrame(baseSeqFrame, !!baseType.op14, undefined, false,
                    interpolationFrame(baseType, interpolation?.base, this.seqFrameLoader), interpolation?.base?.alpha);
            return;
        }

        const overlayIds = overlayType.frameIds as number[];
        const overlayIdx = Math.max(0, overlayFrame | 0) % (overlayIds.length | 0);
        const overlaySeqFrame = this.seqFrameLoader.load(overlayIds[overlayIdx] | 0);
        if (!overlaySeqFrame) {
            model.animateInterleavedFrame(baseSeqFrame, !!baseType.op14, undefined, false,
                    interpolationFrame(baseType, interpolation?.base, this.seqFrameLoader), interpolation?.base?.alpha);
            return;
        }

        model.animateInterleavedFrames(
            baseSeqFrame,
            !!baseType.op14,
            overlaySeqFrame,
            !!overlayType.op14,
            interleave,
        );
    }

    private applySingleSequenceToModel(
        model: Model,
        seqType: SeqType,
        seqId: number,
        frame: number,
        interpolation?: ActorInterpolation,
    ): void {
        if (seqType.isSkeletalSeq()) {
            const skeletalSeq = this.skeletalSeqLoader?.load(seqType.skeletalId);
            if (!skeletalSeq) {
                return;
            }
            const duration = Math.max(1, seqType.getSkeletalDuration() | 0);
            const localFrame = Math.max(0, frame | 0) % duration;
            model.animateSkeletal(skeletalSeq, localFrame | 0);
            return;
        }

        if (!seqType.frameIds || seqType.frameIds.length === 0) {
            return;
        }

        const frameIds = seqType.frameIds as number[];
        const idx = Math.max(0, frame | 0) % (frameIds.length | 0);
        const seqFrame = this.seqFrameLoader.load(frameIds[idx] | 0);
        if (!seqFrame) return;
        if (interpolation) {
            applyInterpolatedFrames(model, this.seqFrameLoader, seqType, idx, interpolation);
        } else {
            model.animate(seqFrame, undefined, !!seqType.op14);
        }
    }

    private applyFrameOverlayToModel(
        model: Model,
        baseType: SeqType,
        overlayType: SeqType,
        overlayFrame: number,
        interpolation?: ActorInterpolation,
    ): void {
        if (!overlayType.frameIds || overlayType.frameIds.length <= 0) {
            return;
        }

        const overlayIds = overlayType.frameIds as number[];
        const overlayIdx = Math.max(0, overlayFrame | 0) % (overlayIds.length | 0);
        const overlaySeqFrame = this.seqFrameLoader.load(overlayIds[overlayIdx] | 0);
        if (!overlaySeqFrame) {
            return;
        }

        const interleave = Array.isArray(baseType?.masks)
            ? (baseType.masks as number[])
            : undefined;
        model.animateInterleavedFrame(overlaySeqFrame, !!overlayType.op14, interleave, true,
            interpolationFrame(overlayType, interpolation?.overlay, this.seqFrameLoader), interpolation?.overlay?.alpha);
    }

    transformNpcModel(model: Model, seqType: SeqType, frame: number): Model {
        if (seqType.isSkeletalSeq()) {
            const skeletalSeq = this.skeletalSeqLoader?.load(seqType.skeletalId);
            if (!skeletalSeq) {
                return Model.copyAnimated(model, true, true);
            }
            model = Model.copyAnimated(model, !skeletalSeq.hasAlphaTransform, true);

            const duration = Math.max(1, seqType.getSkeletalDuration() | 0);
            const localFrame = Math.max(0, frame | 0) % duration;
            // cached sequences use the local frame index (no start offset at render time).
            model.animateSkeletal(skeletalSeq, localFrame | 0);
        } else {
            if (!seqType.frameIds || seqType.frameIds.length === 0) {
                return Model.copyAnimated(model, true, true);
            }

            const seqFrame = this.seqFrameLoader.load(seqType.frameIds[frame]);

            if (seqFrame) {
                model = Model.copyAnimated(
                    model,
                    !seqFrame.hasAlphaTransform,
                    !seqFrame.hasColorTransform,
                );

                model.animate(seqFrame, undefined, seqType.op14);
            }
        }

        return model;
    }

    clearCache(): void {
        this.modelCache.clear();
        this.sampledRevision = SampledAnimationRegistry.revision;
    }
}
