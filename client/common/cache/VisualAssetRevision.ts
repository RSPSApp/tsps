let revision = 0;

/** Same gameplay IDs can acquire different optional models and icon pixels. */
export const getVisualAssetRevision = (): number => revision;
export const invalidateVisualAssetRevision = (): void => { revision++; };
