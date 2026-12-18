import { ByteBuffer } from "../../../../../rs/io/ByteBuffer";
import { ModelData } from "../../../../../rs/model/ModelData";
import { computeTextureCoords } from "../../../../../rs/model/TextureMapper";

export interface HdosSkyMesh { model: ModelData; faceUvs: Float32Array }

/** lm.H's static native sky format, including its per-vertex explicit UV extension. */
export function decodeHdosSkyMesh(bytes: Int8Array): HdosSkyMesh {
    const read = (offset: number) => { const buffer = new ByteBuffer(bytes); buffer.offset = offset; return buffer; };
    if (bytes.length < 29 || bytes[0] !== 1) throw new Error("Unsupported native sky mesh header");
    const version = bytes[2] & 255;
    const footer = read(bytes.length - 26);
    const vertices = footer.readUnsignedShort(), faces = footer.readUnsignedShort(), textures = footer.readUnsignedShort();
    const flags = footer.readUnsignedByte(), priority = footer.readUnsignedByte();
    const alpha = footer.readUnsignedByte(), faceSkins = footer.readUnsignedByte();
    const hasTextures = footer.readUnsignedByte(), vertexSkins = footer.readUnsignedByte();
    const xLength = footer.readUnsignedShort(), yLength = footer.readUnsignedShort(), zLength = footer.readUnsignedShort();
    const indexLength = footer.readUnsignedShort(), coordLength = footer.readUnsignedShort();
    const vertexSkinLength = footer.readUnsignedShort(), faceSkinLength = footer.readUnsignedShort();
    if (version < 13 || flags & 0x76 || faceSkins || vertexSkins || vertexSkinLength || faceSkinLength ||
        alpha > 1 || hasTextures > 1 || textures > 255) throw new Error("Unsupported native sky mesh attributes");
    const renderTypes = read(3);
    for (let i = 0; i < textures; i++) if (renderTypes.readByte() !== 0) throw new Error("Unsupported native sky texture projection");
    let offset = 3 + textures;
    const vertexFlags = read(offset); offset += vertices;
    const faceTypes = read(offset); if (flags & 1) offset += faces;
    const faceModes = read(offset); offset += faces;
    const priorities = read(offset); if (priority === 255) offset += faces;
    const alphas = read(offset); if (alpha) offset += faces;
    const indices = read(offset); offset += indexLength;
    const materials = read(offset); if (hasTextures) offset += faces * 2;
    const coords = read(offset); offset += coordLength;
    const colors = read(offset); offset += faces * 2;
    const xs = read(offset); offset += xLength;
    const ys = read(offset); offset += yLength;
    const zs = read(offset); offset += zLength;
    const triangles = read(offset); offset += textures * 6;
    if (offset > bytes.length - 26) throw new Error("Truncated native sky mesh sections");

    const model = new ModelData();
    model.version = version; model.verticesCount = vertices; model.usedVertexCount = vertices; model.faceCount = faces;
    model.verticesX = new Int32Array(vertices); model.verticesY = new Int32Array(vertices); model.verticesZ = new Int32Array(vertices);
    model.indices1 = new Int32Array(faces); model.indices2 = new Int32Array(faces); model.indices3 = new Int32Array(faces);
    model.faceColors = new Uint16Array(faces); model.priority = priority;
    if (flags & 1) model.faceRenderTypes = new Int8Array(faces);
    if (priority === 255) model.faceRenderPriorities = new Int8Array(faces);
    if (alpha) model.faceAlphas = new Int8Array(faces);
    if (hasTextures) { model.faceTextures = new Int16Array(faces); model.textureCoords = new Int8Array(faces).fill(-1); }
    model.textureFaceCount = textures; model.textureRenderTypes = new Int8Array(textures);
    model.textureMappingP = new Int16Array(textures); model.textureMappingM = new Int16Array(textures); model.textureMappingN = new Int16Array(textures);
    let x = 0, y = 0, z = 0;
    for (let i = 0; i < vertices; i++) {
        const mask = vertexFlags.readUnsignedByte();
        x += mask & 1 ? xs.readSmart2() : 0; y += mask & 2 ? ys.readSmart2() : 0; z += mask & 4 ? zs.readSmart2() : 0;
        model.verticesX[i] = x >> 2; model.verticesY[i] = y >> 2; model.verticesZ[i] = z >> 2;
    }
    let uvCount = 0, uvIndices = read(0), uvCounts = read(0), us = read(0), vs = read(0);
    const uvStarts = new Int32Array(vertices);
    const explicitFaces = new Uint8Array(faces);
    if (flags & 128) {
        const extension = read(bytes.length - 26);
        extension.offset -= bytes[extension.offset - 1] & 255;
        uvCount = extension.readUnsignedShort();
        const uvFaceLength = extension.readUnsignedShort(), uvPaddingLength = extension.readUnsignedShort();
        uvIndices = read(offset); uvCounts = read(offset + uvFaceLength + uvPaddingLength);
        us = read(uvCounts.offset + vertices); vs = read(us.offset + uvCount * 2);
        let start = 0;
        for (let i = 0; i < vertices; i++) { uvStarts[i] = start; start += uvCounts.readUnsignedByte(); }
        if (start !== uvCount || vs.offset + uvCount * 2 > extension.offset - 6) throw new Error("Invalid native sky UV extension");
    }
    for (let i = 0; i < faces; i++) {
        model.faceColors[i] = colors.readUnsignedShort();
        if (model.faceRenderTypes) model.faceRenderTypes[i] = faceTypes.readByte();
        if (priority === 255) model.faceRenderPriorities[i] = priorities.readByte();
        if (alpha) model.faceAlphas[i] = alphas.readByte();
        if (model.faceTextures) {
            model.faceTextures[i] = materials.readUnsignedShort() - 1;
            if ((textures || uvCount) && model.faceTextures[i] !== -1) {
                const coord = (version >= 16 ? coords.readUnsignedSmart() : coords.readUnsignedByte()) - 1;
                // 32766 is native lm.H's explicit-UV sentinel, rather than a projection triangle.
                if (uvCount && coord === 32766) { model.textureCoords![i] = -1; explicitFaces[i] = 1; }
                else {
                    if (coord >= textures && coord !== -1 || coord >= 255) throw new Error("Invalid native sky texture coordinate");
                    model.textureCoords![i] = coord;
                }
            }
        }
    }
    const explicit = new Int32Array(faces * 3).fill(-1);
    let a = 0, b = 0, c = 0, last = 0;
    for (let i = 0; i < faces; i++) {
        const mode = faceModes.readUnsignedByte(), type = mode & 7;
        if (type === 1) { a = indices.readSmart2() + last; b = indices.readSmart2() + a; c = indices.readSmart2() + b; }
        else if (type === 2) { b = c; c = indices.readSmart2() + last; }
        else if (type === 3) { a = c; c = indices.readSmart2() + last; }
        else if (type === 4) { const oldA = a; a = b; b = oldA; c = indices.readSmart2() + last; }
        else throw new Error(`Unsupported native sky face mode ${type}`);
        last = c;
        if ([a, b, c].some(vertex => vertex < 0 || vertex >= vertices)) throw new Error("Invalid native sky face index");
        model.indices1[i] = a; model.indices2[i] = b; model.indices3[i] = c;
        if (uvCount) {
            for (const [corner, vertex] of [a, b, c].entries()) {
                explicit[i * 3 + corner] = uvStarts[vertex] + (mode & 8 ? uvIndices.readUnsignedByte() : 0);
            }
        }
    }
    for (let i = 0; i < textures; i++) {
        model.textureMappingP[i] = triangles.readUnsignedShort(); model.textureMappingM[i] = triangles.readUnsignedShort(); model.textureMappingN[i] = triangles.readUnsignedShort();
    }
    const faceUvs = computeTextureCoords({ isSd: () => true }, model) ?? new Float32Array(faces * 6);
    if (uvCount) {
        const u = Array.from({ length: uvCount }, () => us.readShort() / 4096);
        const v = Array.from({ length: uvCount }, () => vs.readShort() / 4096);
        for (let i = 0; i < explicit.length; i++) if (explicitFaces[Math.floor(i / 3)]) {
            if (explicit[i] >= uvCount) throw new Error("Invalid native sky UV index");
            faceUvs[i * 2] = u[explicit[i]]; faceUvs[i * 2 + 1] = v[explicit[i]];
        }
    }
    if (!Array.from(faceUvs).every(Number.isFinite)) throw new Error("Invalid native sky UV values");
    return { model, faceUvs };
}
