import { isHandheldDevice } from "../../common/utils/DeviceUtil";

/** Temporary mobile crash-mitigation test budget; 48 MB trims the observed post-login growth. */
export const MOBILE_SPARSE_CACHE_BUDGET_MB = 48;
export const MOBILE_SPARSE_CACHE_BUDGET_BYTES = MOBILE_SPARSE_CACHE_BUDGET_MB * 1_048_576;

/**
 * Handheld-only sparse-cache memory cap. This is an always-on test mitigation for the iOS
 * WebKit kill: phones and tablets cap in-memory dat2 chunks, while desktop keeps the existing
 * unlimited sparse cache. It is not a URL/config item.
 */
export function resolveMobileCacheBudgetBytes(
    handheld: boolean = isHandheldDevice,
): number | undefined {
    return handheld ? MOBILE_SPARSE_CACHE_BUDGET_BYTES : undefined;
}
