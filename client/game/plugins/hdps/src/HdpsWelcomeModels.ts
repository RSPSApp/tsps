import type { VisualTexture } from "../../../../common/cache/VisualAssetBundle";
import type { VisualFileReader } from "../../../../common/cache/VisualFile";
import type { OsrsClient } from "../../../OsrsClient";
import type { CacheInfo } from "../../../../rs/cache/CacheInfo";
import { VisualTextureLoader } from "../../../../rs/cache/loader/VisualAssetLoaders";
import { ByteBuffer } from "../../../../rs/io/ByteBuffer";
import { ModelData } from "../../../../rs/model/ModelData";
import { Dat2SeqBase } from "../../../../rs/model/seq/SeqBase";
import { Dat2SeqFrame } from "../../../../rs/model/seq/SeqFrame";
import { Model2DRenderer } from "../../../../ui/model/Model2DRenderer";

// Native Message of the Week interface with the blue and red PvP party models.
const PVP_MESSAGE_GROUP = 622;
const MODEL_COMPONENTS = [1, 2, 3, 4, 5, 6];
const NATIVE_CACHE: CacheInfo = {
    name: "hdps", game: "runescape", revision: 530, environment: "live", timestamp: "", size: 0,
};

function firstFrame(read: VisualFileReader, id: number) {
    const seq = new ByteBuffer(read({ cache: "hdps", index: 20, archive: id >>> 7, file: id & 127 }));
    while (seq.remaining > 0) {
        const opcode = seq.readUnsignedByte();
        if (opcode === 1) {
            const count = seq.readUnsignedShort();
            if (count === 0 || seq.remaining < count * 6) throw new Error("Truncated native welcome sequence");
            seq.offset += count * 2; // frame durations
            const file = seq.readUnsignedShort();
            seq.offset += (count - 1) * 2;
            const archive = seq.readUnsignedShort();
            const bytes = read({ cache: "hdps", index: 0, archive, file });
            return Dat2SeqFrame.load(NATIVE_CACHE, {
                load: base => Dat2SeqBase.load(NATIVE_CACHE, base, read({ cache: "hdps", index: 1, archive: base, file: 0 })),
                clearCache() {},
            }, bytes);
        }
        // The authored poses may put the stretch, hand models and tween flags before the frames.
        if (opcode === 6 || opcode === 7) seq.readUnsignedShort();
        else if (opcode !== 4 && opcode !== 15) throw new Error("Unsupported native welcome sequence header");
    }
    throw new Error("Native welcome sequence has no frames");
}

export function drawHdpsWelcomeModels(ctx: CanvasRenderingContext2D, read: VisualFileReader, textures: readonly VisualTexture[],
    { objTypeLoader, textureLoader }: Pick<OsrsClient, "objTypeLoader" | "textureLoader">): void {
    const nativeAliases = new Map<number, number>();
    const supplemental = new Map<number, VisualTexture>();
    const existing = new Set(textureLoader.getTextureIds());
    for (const texture of textures) {
        const pixels = texture.pixels;
        if (typeof pixels === "string" || pixels.cache !== "hdps" || pixels.index !== 30 || pixels.file !== 7) continue;
        nativeAliases.set(pixels.archive - 1, texture.id);
        if (!existing.has(texture.id)) supplemental.set(texture.id, texture);
    }
    const nativeTextures = new VisualTextureLoader(textureLoader, supplemental, read);
    const renderer = new Model2DRenderer(objTypeLoader, { getModel: () => undefined }, nativeTextures);
    // The native 3D pass clips to the enclosing panel. Narrow model widgets use
    // their own projection centre and can draw outside their nominal rectangle.
    const bottom = { x: 42, y: 315, width: 680, height: 145 };
    const scratch = document.createElement("canvas");
    for (const file of MODEL_COMPONENTS) {
        const bytes = read({ cache: "hdps", index: 3, archive: PVP_MESSAGE_GROUP, file });
        const widget = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (widget.byteLength < 40 || widget.getUint8(0) !== 255 || widget.getUint8(1) !== 6) {
            throw new Error("Unsupported native welcome model widget");
        }
        const mesh = ModelData.decode(read({ cache: "hdps", index: 7, archive: widget.getUint16(19), file: 0 }));
        if (mesh.faceTextures) {
            for (let face = 0; face < mesh.faceTextures.length; face++) {
                mesh.faceTextures[face] = nativeAliases.get(mesh.faceTextures[face]) ?? -1;
            }
        }
        const model = mesh.light(nativeTextures, 64, 768, -50, -10, -50);
        const sequence = widget.getUint16(33);
        if (sequence !== 65535) model.animate(firstFrame(read, sequence), undefined, false);

        const width = widget.getUint16(8), height = widget.getUint16(10);
        const result = renderer.renderModelInstanceToCanvasWidget(model, {
            centerX: widget.getInt16(4) - bottom.x + Math.floor(width / 2) + widget.getInt16(21),
            centerY: widget.getInt16(6) - bottom.y + Math.floor(height / 2) + widget.getInt16(23),
            xan2d: widget.getUint16(25), yan2d: widget.getUint16(27), zan2d: widget.getUint16(29),
            zoom2d: widget.getUint16(31), orthographic: widget.getUint8(35) === 1, depthTest: true,
        }, bottom.width, bottom.height, scratch);
        if (result) ctx.drawImage(result.canvas, bottom.x, bottom.y);
    }
}
