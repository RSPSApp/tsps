import type { DrawCall, Texture } from "picogl";

// Map-owned metadata must be rebound after the scene plugin installs its fallback textures.
const waterColumns = new WeakMap<DrawCall, Texture>();

export function setWaterColumnTexture(drawCall: DrawCall, texture: Texture): void {
    waterColumns.set(drawCall, texture);
}

export function getWaterColumnTexture(drawCall: DrawCall): Texture | undefined {
    return waterColumns.get(drawCall);
}

export function clearWaterColumnTexture(drawCall: DrawCall): void {
    waterColumns.delete(drawCall);
}
