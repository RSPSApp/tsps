// The native rasterizer clamps a texture's U to its first and last column and repeats only V, so
// a face that runs past the edge keeps the edge column (the leaf texture's transparent fringe)
// instead of starting the texture again. Scrolling textures move their pixels after that clamp:
// v_texCoord already carries the scroll, so take it off, clamp, and put it back.
vec2 nativeTextureUv(uint textureId, vec2 texCoord) {
    if (textureId == 0u) {
        return texCoord;
    }
    int animU = texelFetch(u_textureMaterials, ivec2(textureId, 0), 0).r;
    float scrollU = animU != 0 ? textureScroll(vec2(float(animU), 0.0)).x : 0.0;
    float halfTexel = 0.5 / float(textureSize(u_textures, 0).x);
    return vec2(clamp(texCoord.x - scrollU, halfTexel, 1.0 - halfTexel) + scrollU, texCoord.y);
}
