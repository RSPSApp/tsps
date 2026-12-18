export function isPendingCacheGroup(error: unknown): boolean {
    // The sparse cache loader's error class is outside the plugin SDK.
    return error instanceof Error && error.name === "GroupMissingError";
}
