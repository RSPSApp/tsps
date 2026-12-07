// Columns 0–1023 describe cache textures and 1024–1087 describe ground materials.
export const HD_AUTHORED_LOOKUP_OFFSET = 1088;
export const HD_AUTHORED_FORCE = 16;
export const HD_AUTHORED_NONE = 32;
export const HD_AUTHORED_BASE_COLOR = 64;
export const HD_AUTHORED_STOCK_UV = 128;
export const HD_AUTHORED_CACHE_LAYER_SHIFT = 8;
export const HD_AUTHORED_CACHE_LAYER_MASK = 1023;
export const HD_AUTHORED_METADATA_ONLY = 1 << 18;
export const HD_MATERIAL_ALPHA_CUTOUT = 1 << 19;
