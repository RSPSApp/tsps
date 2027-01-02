import { Model } from "../../rs/model/Model";
import { ModelData } from "../../rs/model/ModelData";
import type { TextureLoader } from "../../rs/texture/TextureLoader";
import { getModelFacesFiltered, type ModelFace, SceneBuffer } from "../buffer/SceneBuffer";
import type { WebGLOsrsRenderer } from "../WebGLOsrsRenderer";
import { prepareTriangleCorners } from "../buffer/MapTriangleCorners";
import { ACTOR_VERTEX_STRIDE } from "../buffer/ActorNormals";
import type { ClientModelSpot } from "./clientGraphics";

/** One graphic frame's mesh. `facePriorities` holds each triangle's cache face priority (0-11). */
export type GfxFrameGeometry = { key: string; vertices: Uint8Array; indices: Int32Array; facePriorities: Uint8Array };

const FRAME_GEOMETRY_VERSION = 4;
const FISHING_CAPE_SPOT_ANIMATION = 819;

/**
 * Cycles into `frameIdx` (1..its length) for a graphic `ageMs` old (20 ms per cycle), as the game
 * counts them; `offsets` are the frames' cumulative lengths. 0 when unknown.
 */
export function graphicFrameCycle(
    offsets: number[] | null,
    ageMs: number,
    frameIdx: number,
): number {
    if (!offsets || offsets.length === 0 || frameIdx >= offsets.length) return 0;
    const total = offsets[offsets.length - 1];
    if (!(total > 0)) return 0;
    const t = Math.max(0, Math.floor((ageMs | 0) / 20)) % total;
    const start = frameIdx > 0 ? offsets[frameIdx - 1] : 0;
    return Math.max(0, t - start + 1);
}

/**
 * Without the faces lying in the model's ground plane (y 0) that face down. OSRS culls a spot
 * animation's back faces, so these never show from above; graphics are drawn two-sided here, which
 * painted them as black squares (spot animation 456, the Mogre's water splash). Checked on the
 * posed model: frames flatten faces onto the ground that start above it.
 */
function withoutGroundBackFaces(model: Model, faces: ModelFace[]): ModelFace[] {
    const x = model.verticesX, y = model.verticesY, z = model.verticesZ;
    return faces.filter(({ index }) => {
        const a = model.indices1[index], b = model.indices2[index], c = model.indices3[index];
        if (y[a] !== 0 || y[b] !== 0 || y[c] !== 0) return true;
        // y points down, so a positive y in (b - a) x (c - a) points into the ground.
        return (z[b] - z[a]) * (x[c] - x[a]) - (x[b] - x[a]) * (z[c] - z[a]) <= 0;
    });
}

/** Cached graphic frame geometries (CPU side); the GPU cache holds its own, smaller set. */
const MAX_FRAME_GEOMETRIES = 1024;

export class GfxCache {
    private baseBySpot = new Map<number, Model>();
    private frameGeom = new Map<string, GfxFrameGeometry>();
    /** Meshes to click, by graphic and frame (AttachedGfxPick.ts). */
    readonly pickPoints = new Map<string, Float32Array>();
    constructor(private renderer: WebGLOsrsRenderer) {}

    private get removeVertexSnapping(): boolean {
        return this.renderer.osrsClient.clientPlugins?.hdSettings?.()?.removeVertexSnapping === true;
    }

    /** Drops every graphic's model and frame geometry (custom graphics changed). */
    clear(): void {
        this.baseBySpot.clear();
        this.frameGeom.clear();
        this.pickPoints.clear();
    }

    forget(spotId: number): void {
        this.baseBySpot.delete(spotId);
        for (const key of [...this.frameGeom.keys()]) if (key.split("|")[1] === `${spotId}`) this.frameGeom.delete(key);
    }

    private getSpotType(spotId: number): any | undefined {
        try {
            return this.renderer.osrsClient.spotAnimTypeLoader?.load?.(spotId | 0);
        } catch {
            return undefined;
        }
    }

    ensureBase(spotId: number): Model | undefined {
        const cached = this.baseBySpot.get(spotId | 0);
        if (cached) return cached;
        const spot = this.getSpotType(spotId);
        if (!spot) return undefined;
        if (spot.model) return spot.model;
        const mv: any = this.renderer.osrsClient as any;
        const md0 = mv.modelLoader?.getModel?.(spot.modelId);
        if (!md0) return undefined;
        const md = ModelData.copyFrom(md0, false, false, false, false);
        if (spot.recolorFrom) {
            for (let i = 0; i < spot.recolorFrom.length; i++)
                md.recolor(spot.recolorFrom[i], spot.recolorTo[i]);
        }
        if (spot.retextureFrom) {
            for (let i = 0; i < spot.retextureFrom.length; i++)
                md.retexture(spot.retextureFrom[i], spot.retextureTo[i]);
        }
        const model: Model = md.light(
            mv.textureLoader,
            ((spot.ambient | 0) + 64) | 0,
            ((spot.contrast | 0) + 850) | 0,
            -30,
            -50,
            -30,
        ) as Model;
        if (spotId === FISHING_CAPE_SPOT_ANIMATION) {
            // The water plane shares the terrain's depth. Bias those faces without moving the model.
            const layers = new Uint8Array(model.faceCount);
            if (model.faceRenderPriorities) layers.set(model.faceRenderPriorities);
            const y = model.verticesY;
            for (let face = 0; face < model.faceCount; face++) {
                if (y[model.indices1[face]] === 0 && y[model.indices2[face]] === 0 && y[model.indices3[face]] === 0) {
                    layers[face] = 1;
                }
            }
            model.faceRenderLayers = layers;
        }
        // Scale and orientation come after the animation (placeAsSpot), as OSRS's spot animation
        // model does: its frames move and scale the model's own axes.
        this.baseBySpot.set(spotId | 0, model);
        return model;
    }

    getFrameCount(spotId: number): number {
        const spot = this.getSpotType(spotId);
        if (!spot) return 1;
        const seqId: number = typeof spot.sequenceId === "number" ? spot.sequenceId | 0 : -1;
        if (seqId < 0) return 1;
        try {
            const seq = this.renderer.osrsClient.seqTypeLoader?.load?.(seqId);
            if (!seq) return 1;
            if (seq.isSkeletalSeq?.()) return Math.max(1, seq.getSkeletalDuration?.() | 0);
            return Math.max(1, (seq.frameIds?.length ?? 1) | 0);
        } catch {
            return 1;
        }
    }

    /** Return total duration in ticks for the spot's sequence. */
    getDurationTicks(spotId: number): number | undefined {
        try {
            const spot = this.renderer.osrsClient.spotAnimTypeLoader?.load?.(spotId | 0);
            if (!spot) return undefined;
            const seqId: number = typeof spot.sequenceId === "number" ? spot.sequenceId | 0 : -1;
            if (seqId < 0) return undefined;
            const mv: any = this.renderer.osrsClient as any;
            const seq = mv.seqTypeLoader?.load?.(seqId | 0);
            if (!seq) return undefined;
            if (seq.isSkeletalSeq?.()) return Math.max(1, seq.getSkeletalDuration?.() | 0);
            const fc = Math.max(1, (seq.frameIds?.length ?? 1) | 0);
            let total = 0;
            for (let i = 0; i < fc; i++) total += seq.getFrameLength(mv.seqFrameLoader, i) | 0;
            return Math.max(1, total | 0);
        } catch {
            return undefined;
        }
    }

    /** Return per-frame lengths for non-skeletal sequences, or undefined for skeletal. */
    getFrameLengths(spotId: number): number[] | undefined {
        try {
            const spot = this.renderer.osrsClient.spotAnimTypeLoader?.load?.(spotId | 0);
            if (!spot) return undefined;
            const seqId: number = typeof spot.sequenceId === "number" ? spot.sequenceId | 0 : -1;
            if (seqId < 0) return undefined;
            const mv: any = this.renderer.osrsClient as any;
            const seq = mv.seqTypeLoader?.load?.(seqId | 0);
            if (!seq || seq.isSkeletalSeq?.()) return undefined;
            const fc = Math.max(1, (seq.frameIds?.length ?? 1) | 0);
            const arr: number[] = new Array(fc);
            for (let i = 0; i < fc; i++) arr[i] = seq.getFrameLength(mv.seqFrameLoader, i) | 0;
            return arr;
        } catch {
            return undefined;
        }
    }

    /** Build and cache geometry arrays for (spot, frame, pass). */
    getModel(spotId:number,frame:number,cycle=0):Model|undefined { const base=this.ensureBase(spotId);const model=base ? this.applyFrame(base,spotId,frame,cycle):undefined;return model ? this.placeAsSpot(model,spotId):undefined; }

    /**
     * The spot definition's scale and orientation, on an animated frame. OSRS scales and turns
     * a spot animation's model after animating it; turned first (a "_90" graphic), its frames
     * would move and scale the pieces along the wrong axes (Ocellus' cracks and slam debris
     * knocked off their tiles).
     */
    private placeAsSpot(model: Model, spotId: number): Model {
        const spot = this.getSpotType(spotId);
        if (!spot) return model;
        if (spot.model) {
            model.translate(...(spot as ClientModelSpot).offset);
            return model;
        }
        try {
            if ((spot.widthScale | 0) !== 128 || (spot.heightScale | 0) !== 128) {
                model.scale(spot.widthScale | 0, spot.heightScale | 0, spot.widthScale | 0);
            }
        } catch {}
        try {
            const ori = (((spot.orientation | 0) % 360) + 360) % 360;
            if (ori === 90) model.rotate90();
            else if (ori === 180) model.rotate180();
            else if (ori === 270) model.rotate270();
        } catch {}
        return model;
    }
    getFrameGeometryKey(
        spotId: number,
        frameIdx: number,
        transparent: boolean,
        frameCycle: number,
        kind: "gfx" | "projectile",
        faceProfile?: number,
    ): string {
        const pass = transparent ? 1 : 0;
        const cycleKey = frameCycle > 0 ? `~${frameCycle | 0}` : "";
        const precisionKey = this.removeVertexSnapping ? ":precise" : "";
        const profileKey = faceProfile === undefined ? "" : `|face:${faceProfile}`;
        return `${kind}|${spotId | 0}|${frameIdx | 0}${cycleKey}|${pass}|${FRAME_GEOMETRY_VERSION}${precisionKey}${profileKey}`;
    }

    ensureFrameGeometry(
        spotId: number,
        frameIdx: number,
        transparent: boolean,
        frameCycle: number = 0,
        kind: "gfx" | "projectile" = "gfx",
        faceProfile?: number,
    ): GfxFrameGeometry | undefined {
        const key = this.getFrameGeometryKey(spotId, frameIdx, transparent, frameCycle, kind, faceProfile);
        const existing = this.frameGeom.get(key);
        if (existing) return existing;

        const base = this.ensureBase(spotId);
        if (!base) return undefined;
        const animated = this.applyFrame(base, spotId, frameIdx, frameCycle);
        if (!animated) return undefined;
        const model = this.placeAsSpot(animated, spotId);

        // Convert to interleaved + index arrays using SceneBuffer
        const textureLoader = (this.renderer.osrsClient as any).textureLoader as TextureLoader;
        const textureIdIndexMap =
            (this.renderer as any).textureIdIndexMap ?? new Map<number, number>();

        const sceneBuf = new SceneBuffer(
            textureLoader,
            textureIdIndexMap,
            ((model as any).verticesCount | 0) + 16,
            true,
        );
        const passFaces = getModelFacesFiltered(model, textureLoader, transparent);
        const faces = kind === "projectile" ? passFaces : withoutGroundBackFaces(model, passFaces);
        if (faces.length > 0) {
            sceneBuf.addModel(model, faces, undefined, true, new Uint16Array(model.verticesCount), false, spotId, kind, undefined, faceProfile);
        }
        // The packed face can select a different stock layer from its cache texture.
        const toUpload = new Map<number, Int32Array>();
        for (const id of sceneBuf.usedTextureIds) {
            if (this.renderer.loadedTextureIds?.has(id)) continue;
            try { toUpload.set(id, textureLoader.getPixelsArgb(id, 128, true, 1.0)); }
            catch {}
        }
        if (toUpload.size > 0) {
            try { this.renderer.updateTextureArray?.(toUpload); }
            catch {}
        }
        const out = {
            key,
            vertices: sceneBuf.vertexBuf.byteArray(),
            indices: sceneBuf.indices.slice(),
            // One triangle per face, in order: the cache priorities the vertex packing bands.
            facePriorities: Uint8Array.from(faces, (face) => face.renderLayer ?? face.priority),
        };
        prepareTriangleCorners(out, ACTOR_VERTEX_STRIDE);
        this.frameGeom.set(key, out);
        // Smoothed frames add an entry per cycle: keep the oldest from piling up.
        while (this.frameGeom.size > MAX_FRAME_GEOMETRIES) {
            const oldest = this.frameGeom.keys().next().value;
            if (oldest === undefined) break;
            this.frameGeom.delete(oldest);
        }
        return out;
    }

    /**
     * Cycles into `frameIdx` (1..length) when animation smoothing blends this graphic's frame
     * toward the next one, else 0. The last frame keeps one precise held pose.
     */
    smoothingCycle(spotId: number, frameIdx: number, frameCycle: number): number {
        if (!(frameCycle > 0)) return 0;
        const mv: any = this.renderer.osrsClient as any;
        if (!mv.clientPlugins.smoothsGraphics()) return 0;
        const spot = this.getSpotType(spotId);
        const seqId: number = typeof spot?.sequenceId === "number" ? spot.sequenceId | 0 : -1;
        if (seqId < 0) return 0;
        const seq = mv.seqTypeLoader?.load?.(seqId | 0);
        const frames = seq?.frameIds?.length | 0;
        if (!seq || seq.isSkeletalSeq?.() || frameIdx < 0 || frameIdx >= frames) return 0;
        return frameIdx + 1 === frames ? 1 : frameCycle | 0;
    }

    private applyFrame(
        base: Model,
        spotId: number,
        frameIdx: number,
        frameCycle: number = 0,
    ): Model | undefined {
        try {
            const spot = this.getSpotType(spotId);
            if (!spot) return undefined;
            const mv: any = this.renderer.osrsClient as any;
            const seqId: number = typeof spot.sequenceId === "number" ? spot.sequenceId | 0 : -1;
            if (seqId < 0) return Model.copyAnimated(base, true, true);
            const seq = mv.seqTypeLoader?.load?.(seqId | 0);
            if (seq?.isSkeletalSeq?.()) {
                const duration = Math.max(1, seq.getSkeletalDuration?.() | 0);
                const clamped = (((frameIdx | 0) % duration) + duration) % duration;
                const skeletal = mv.skeletalSeqLoader?.load?.(seq.skeletalId | 0);
                if (!skeletal) return undefined;
                const out = Model.copyAnimated(base, !skeletal.hasAlphaTransform, true, this.removeVertexSnapping);
                out.animateSkeletal(skeletal, clamped | 0);
                return out;
            }
            if (seq?.frameIds && seq.frameIds.length > 0) {
                const ids = seq.frameIds;
                const idx =
                    Math.max(0, (((frameIdx | 0) % ids.length) + ids.length) % ids.length) | 0;
                const frameKey = ids[idx] | 0;
                const seqFrame = mv.seqFrameLoader?.load?.(frameKey);
                if (seqFrame) {
                    const out = Model.copyAnimated(
                        base,
                        !seqFrame.hasAlphaTransform,
                        !seqFrame.hasColorTransform,
                        this.removeVertexSnapping || frameCycle > 0,
                    );
                    // Animation smoothing: blend `frameCycle` cycles toward the next frame.
                    const next =
                        frameCycle > 0 && idx + 1 < ids.length
                            ? mv.seqFrameLoader?.load?.(ids[idx + 1] | 0)
                            : undefined;
                    const length = next ? seq.getFrameLength(mv.seqFrameLoader, idx) | 0 : 0;
                    if (frameCycle > 0) {
                        const alpha = length > 0 ? Math.min(1, frameCycle / length) : 0;
                        out.animateInterpolated(seqFrame, next, alpha, !!seq.op14);
                    } else {
                        out.animate(seqFrame, undefined, !!seq.op14);
                    }
                    return out;
                }
                return undefined;
            }
            return seq ? undefined : Model.copyAnimated(base, true, true);
        } catch {
            return undefined;
        }
    }
}
