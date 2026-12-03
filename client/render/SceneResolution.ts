/** Keep a device or plugin's reduced-resolution limit when HD also requests a scale. */
export function resolveHdResolutionScale(percent: number, maximumScale: number = 1): number {
    const requestedScale = Math.max(1, Math.min(200, percent)) / 100;
    return maximumScale < 1 ? Math.min(maximumScale, requestedScale) : requestedScale;
}

export function resolveSceneRenderSize(
    width: number,
    height: number,
    scale: number,
    maximumDimension: number = Infinity,
    maximumPixels: number = Infinity,
): { width: number; height: number } {
    const safeWidth = Math.max(1, width);
    const safeHeight = Math.max(1, height);
    const sizeScale = Math.min(scale, maximumDimension / safeWidth, maximumDimension / safeHeight,
        Math.sqrt(maximumPixels / (safeWidth * safeHeight)));
    return {
        width: Math.max(1, Math.round(safeWidth * sizeScale)),
        height: Math.max(1, Math.round(safeHeight * sizeScale)),
    };
}
