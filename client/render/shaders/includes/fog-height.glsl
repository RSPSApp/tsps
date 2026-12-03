// World Y points down. Fade the top 40% of a finite fog layer above the player ground.
float sceneFogHeight(float worldY) {
    if (u_fogHeight <= 0.0) return 1.0;
    float aboveGround = u_fogBaseHeight - worldY;
    return 1.0 - smoothstep(u_fogHeight * 0.6, u_fogHeight, aboveGround);
}
