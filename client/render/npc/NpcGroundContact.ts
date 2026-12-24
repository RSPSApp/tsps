import type { Model } from "../../rs/model/Model";
import { actorTouchesSnow } from "../ActorVisibility";
import { POSE_FLOATS_PER_LABEL } from "../player/LabelPose";

/** Dimensions of the visible 3D body in the current pose, in model units. */
export interface NpcGroundContact {
    bottom: number;
    height: number;
    width: number;
    length: number;
}

export interface SnowActorSubmissions {
    players: Set<number>;
    npcs: Map<number, NpcGroundContact>;
}

/** Skip horizontal faces so a floor marker or baked shadow cannot ground an airborne body. */
export function measureNpcGroundContact(model: Model, positions?: Float32Array): NpcGroundContact | undefined {
    const body = new Uint8Array(model.usedVertexCount);
    const yAt = (index: number) => positions ? positions[index * 4 + 1] : model.verticesY[index];
    let top = Infinity, bottom = -Infinity;

    for (let face = 0; face < model.faceCount; face++) {
        if (model.faceColors3[face] === -2 || ((model.faceAlphas?.[face] ?? 0) & 255) >= 250) continue;
        const a = model.indices1[face], b = model.indices2[face], c = model.indices3[face];
        const ya = yAt(a), yb = yAt(b), yc = yAt(c);
        const low = Math.min(ya, yb, yc), high = Math.max(ya, yb, yc);
        if (high - low <= 0.5) continue;
        body[a] = body[b] = body[c] = 1;
        top = Math.min(top, low);
        bottom = Math.max(bottom, high);
    }

    if (!Number.isFinite(bottom)) return undefined;
    const height = bottom - top;
    // Measure support near the bottom so wings, weapons and overhead props don't set the track width.
    const contactBand = Math.max(3, Math.min(18, height * 0.1));
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < body.length; i++) {
        if (!body[i] || yAt(i) < bottom - contactBand) continue;
        const x = positions ? positions[i * 4] : model.verticesX[i];
        const z = positions ? positions[i * 4 + 2] : model.verticesZ[i];
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
    }
    return { bottom, height, width: maxX - minX, length: maxZ - minZ };
}

/** Apply the same label transforms and NPC scale as the actor vertex shader. */
export function posedNpcGroundContact(model: Model, labels: Int32Array, matrices: Float32Array,
    widthScale: number, heightScale: number): NpcGroundContact | undefined {
    const positions = new Float32Array(model.usedVertexCount * 4);
    for (let i = 0; i < model.usedVertexCount; i++) {
        const x = model.verticesX[i] * widthScale;
        const y = model.verticesY[i] * heightScale;
        const z = model.verticesZ[i] * widthScale;
        const matrix = labels[i] * POSE_FLOATS_PER_LABEL;
        const vertex = i * 4;
        if (matrix < 0) {
            positions[vertex] = x;
            positions[vertex + 1] = y;
            positions[vertex + 2] = z;
            continue;
        }
        for (let axis = 0; axis < 3; axis++) {
            const row = matrix + axis * 4;
            positions[vertex + axis] = matrices[row] * x + matrices[row + 1] * y + matrices[row + 2] * z + matrices[row + 3];
        }
    }
    return measureNpcGroundContact(model, positions);
}

export function recordNpcSnowContact(
    contacts: Map<number, NpcGroundContact>, id: number, contact: NpcGroundContact | undefined, lift: number,
): void {
    if (contact && actorTouchesSnow(contact.bottom, lift)) contacts.set(id, contact);
}
