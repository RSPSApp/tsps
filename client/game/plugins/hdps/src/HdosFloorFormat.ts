import { ByteBuffer } from "../../../../rs/io/ByteBuffer";
import type { OverlayFloorType } from "../../../../rs/config/floortype/OverlayFloorType";
import type { UnderlayFloorType } from "../../../../rs/config/floortype/UnderlayFloorType";

/** Native floor records use the existing RS2 floor opcodes. */
export function decodeHdosFloorDefinition(type: UnderlayFloorType | OverlayFloorType, data: Int8Array): void {
    const buffer = new ByteBuffer(data);
    for (;;) {
        const opcode = buffer.readUnsignedByte();
        if (opcode === 0) break;
        type.decodeOpcode(opcode, buffer);
    }
    if (buffer.remaining !== 0) throw new Error("Trailing native floor bytes");
    if (type.textureSize <= 0 || type.textureSize > 8192) throw new Error("Invalid native floor texture scale");
}
