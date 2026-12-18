import type { DrawCall, Texture } from "picogl";

const masks = new WeakMap<DrawCall, Texture>();

export function setTerrainShadowTexture(drawCall: DrawCall, texture: Texture | undefined): void {
    if (texture) masks.set(drawCall, texture);
    else masks.delete(drawCall);
}

export function getTerrainShadowTexture(drawCall: DrawCall): Texture | undefined {
    return masks.get(drawCall);
}
