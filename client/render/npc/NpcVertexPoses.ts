import { SampledAnimationRegistry } from "../../custom/animations/SampledAnimationRegistry";
import type { OsrsClient } from "../../game/OsrsClient";
import { Model } from "../../rs/model/Model";
import { SeqTransformType } from "../../rs/model/seq/SeqTransformType";
import { getModelFacesFiltered } from "../buffer/SceneBuffer";
import { LabelPose, LabelRig } from "../player/LabelPose";
import { buildLabelledActorRestMesh, type PosedActorGeometry } from "../webgpu/actors/actorPlayers";
import { NpcPoseGeometry } from "../webgpu/actors/actorNpcs";
import type { DynamicNpcAnimLoader, DynamicNpcFrameGeometry, NpcFrameRequest } from "./DynamicNpcAnimLoader";

export interface NpcVertexPose {
    geometry: DynamicNpcFrameGeometry;
    rest: PosedActorGeometry;
    matrices: Float32Array;
    /** Exact canonical CPU coordinates. Present for integer keyframes only. */
    positions?: Float32Array;
    opaqueVertexIds?: Uint32Array;
    alphaVertexIds?: Uint32Array;
}

/**
 * Integer keyframes round after every operation, so an affine matrix cannot replace them.
 * Retain that coordinate calculation, but omit per-corner lighting and mesh packing. Native
 * normals use the same label transforms on the GPU; the immutable rest mesh is shared.
 */
class IntegerNpcCoordinates extends Model {
    constructor(base: Model, readonly pose: LabelPose) {
        super();
        this.verticesCount = base.verticesCount;
        this.usedVertexCount = base.usedVertexCount;
        this.vertexLabels = base.vertexLabels;
        this.faceLabels = base.faceLabels;
        this.verticesX = Int32Array.from(base.verticesX);
        this.verticesY = Int32Array.from(base.verticesY);
        this.verticesZ = Int32Array.from(base.verticesZ);
        this.nativeLighting = undefined;
    }

    override transform0(type: SeqTransformType, labels: number[], x: number, y: number, z: number, op14: boolean): void {
        super.transform0(type, labels, x, y, z, op14);
        // The canonical coordinate calculation has already found the exact rounded origin.
        // Normals only need the linear part; translations do not affect their direction.
        if (type !== SeqTransformType.ORIGIN) this.pose.transform0(type, labels, x, y, z);
    }
}

const MAX_POSE_BYTES = 16 * 1024 * 1024;
const MAX_POSES = 2048;
const MAX_REST_BYTES = 16 * 1024 * 1024;

/** Backend-independent NPC pose data. Unsupported face animation retains the ordinary mesh path. */
export class NpcVertexPoses {
    private context?: string;
    private readonly matrices: NpcPoseGeometry;
    private readonly rigs = new WeakMap<Model, LabelRig | null>();
    private readonly rests = new Map<string, { mesh: PosedActorGeometry; opaqueIds: Uint32Array; alphaIds: Uint32Array; bytes: number }>();
    private readonly poses = new Map<string, NpcVertexPose>();
    private poseBytes = 0;
    private restBytes = 0;

    constructor(private readonly client: OsrsClient, private readonly loader: DynamicNpcAnimLoader,
        private readonly textures: Map<number, number>, private readonly maxVertices: number) {
        this.matrices = new NpcPoseGeometry(client, loader, textures);
    }

    resolve(request: NpcFrameRequest): NpcVertexPose | undefined {
        const context = this.loader.getContextKey();
        if (context !== this.context) { this.clear(); this.context = context; }
        const native = this.loader.peekBaseModel(request[0]);
        const nativeNormals = !!native?.nativeLighting &&
            (!!native.nativeLighting.trackActorPose || !!native.faceDepthPriorities?.some(p => p >= 0));
        if (request[5]?.base) {
            const posed = this.matrices.resolve(request, this.client.clientPlugins.hdEnabled() && !nativeNormals);
            if (!posed?.matrices) return undefined;
            const key = posed.poseKey!;
            return { geometry: this.geometry(request, key, posed), rest: posed, matrices: posed.matrices };
        }
        if (request[5]) return undefined;
        // Jointed OSRS smooth normals must be rebuilt from the posed faces. Native lighting,
        // including stock faces explicitly tracked by the renderer, has corner transforms.
        if (!nativeNormals) return undefined;
        const supported = (seqId: number, frameId: number) => {
            const seq = this.client.seqTypeLoader.load(seqId);
            if (SampledAnimationRegistry.isSampledSequence(seq) || seq.isSkeletalSeq() || !seq.frameIds?.length) return false;
            const frame = this.client.seqFrameLoader.load(seq.frameIds[Math.max(0, frameId) % seq.frameIds.length]);
            return !!frame && !frame.hasAlphaTransform && !frame.hasColorTransform;
        };
        if (!supported(request[1], request[2]) || (request[3] !== undefined && request[3] >= 0 && !supported(request[3], request[4] ?? 0))) return undefined;
        const source = this.loader.getGpuPoseSource(...request);
        if (!source || source.baseModel.verticesCount > this.maxVertices) return undefined;
        const key = `npc-integer:${source.key}`;
        const cached = this.poses.get(key);
        if (cached) return this.touch(key, cached);
        let rig = this.rigs.get(source.baseModel);
        if (rig === undefined) { rig = LabelRig.of(source.baseModel) ?? null; this.rigs.set(source.baseModel, rig); }
        if (!rig) return undefined;
        const labelPose = new LabelPose(rig);
        const coordinates = new IntegerNpcCoordinates(source.baseModel, labelPose);
        this.loader.getModelLoader()!.applyNpcSequenceTransformations(coordinates,
            this.client.seqTypeLoader.load(request[1]), request[1], source.frameId,
            (request[3] ?? -1) >= 0 ? this.client.seqTypeLoader.load(request[3]!) : undefined,
            request[3] ?? -1, source.overlayFrameId);
        if (labelPose.needsCpu) return undefined;
        const type = source.npcType;
        coordinates.scale(type.widthScale, type.heightScale, type.widthScale);
        const positions = new Float32Array(coordinates.verticesCount * 4);
        for (let i = 0; i < coordinates.verticesCount; i++) {
            positions[i * 4] = coordinates.verticesX[i];
            positions[i * 4 + 1] = coordinates.verticesY[i];
            positions[i * 4 + 2] = coordinates.verticesZ[i];
        }
        const matrices = labelPose.finish(0, 0);
        const scales = [type.widthScale / 128, type.heightScale / 128, type.widthScale / 128];
        if (scales.some(s => s <= 0)) return undefined;
        for (let label = 0; label < rig.labelCount; label++) for (let row = 0; row < 3; row++) {
            const offset = label * 12 + row * 4;
            for (let col = 0; col < 3; col++) matrices[offset + col] *= scales[row] / scales[col];
            matrices[offset + 3] *= scales[row];
        }
        const restKey = `npc-integer-rest:${source.baseKey}`;
        let rest = this.rests.get(restKey);
        if (!rest) {
            const model = Model.copyAnimated(source.baseModel, true, true);
            model.scale(type.widthScale, type.heightScale, type.widthScale);
            const mesh = buildLabelledActorRestMesh(restKey, model, rig, this.client.textureLoader,
                this.loader.getTextureIdIndexMap() ?? this.textures,
                -1, false, model, undefined, this.loader.actorVertexStride(model));
            const opaqueIds = this.vertexIds(model, mesh.opaqueLabels!.length, false);
            const alphaIds = this.vertexIds(model, mesh.alphaLabels!.length, true);
            const bytes = mesh.opaqueVertices.byteLength + mesh.alphaVertices.byteLength + mesh.opaqueIndices.byteLength + mesh.alphaIndices.byteLength +
                opaqueIds.byteLength + alphaIds.byteLength + mesh.opaqueLabels!.byteLength + mesh.alphaLabels!.byteLength;
            rest = { mesh, opaqueIds, alphaIds, bytes };
            this.rests.set(restKey, rest); this.restBytes += bytes;
            while (this.restBytes > MAX_REST_BYTES && this.rests.size > 1) {
                const oldest = this.rests.keys().next().value!;
                const evicted = this.rests.get(oldest)!;
                for (const [poseKey, pose] of this.poses) if (pose.rest === evicted.mesh) {
                    this.poseBytes -= pose.matrices.byteLength + (pose.positions?.byteLength ?? 0);
                    this.poses.delete(poseKey);
                }
                this.restBytes -= evicted.bytes; this.rests.delete(oldest);
            }
        }
        return this.remember(key, { geometry: this.geometry(request, key, rest.mesh), rest: rest.mesh, matrices,
            positions, opaqueVertexIds: rest.opaqueIds, alphaVertexIds: rest.alphaIds });
    }

    clear(): void {
        this.matrices.clear(); this.poses.clear(); this.rests.clear(); this.poseBytes = this.restBytes = 0;
    }

    private vertexIds(model: Model, count: number, alpha: boolean): Uint32Array {
        // Rest meshes expand each filtered face to three corners, in the same order.
        const ids = new Uint32Array(count), faces = getModelFacesFiltered(model, this.client.textureLoader, alpha);
        for (let i = 0; i < faces.length; i++) {
            const f = faces[i].index;
            ids.set([model.indices1[f], model.indices2[f], model.indices3[f]], i * 3);
        }
        return ids;
    }

    private geometry(request: NpcFrameRequest, key: string, rest: PosedActorGeometry): DynamicNpcFrameGeometry {
        return { ...rest, key, npcTypeId: request[0], seqId: request[1], frameId: request[2],
            overlaySeqId: request[3], overlayFrameId: request[4], approxBytes: 0 };
    }

    private touch(key: string, pose: NpcVertexPose): NpcVertexPose {
        this.poses.delete(key); this.poses.set(key, pose); return pose;
    }

    private remember(key: string, pose: NpcVertexPose): NpcVertexPose {
        this.poses.set(key, pose); this.poseBytes += pose.matrices.byteLength + (pose.positions?.byteLength ?? 0);
        while ((this.poseBytes > MAX_POSE_BYTES || this.poses.size > MAX_POSES) && this.poses.size > 1) {
            const oldest = this.poses.keys().next().value!, entry = this.poses.get(oldest)!;
            this.poseBytes -= entry.matrices.byteLength + (entry.positions?.byteLength ?? 0); this.poses.delete(oldest);
        }
        return pose;
    }
}
