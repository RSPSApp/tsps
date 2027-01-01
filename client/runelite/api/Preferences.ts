/** The client's own settings (RuneLite's `Preferences`), as far as ported plugins use them. Volumes are 0-127. */
export interface Preferences {
    getSoundEffectVolume(): number;
    setSoundEffectVolume(volume: number): void;
    getAreaSoundEffectVolume(): number;
    setAreaSoundEffectVolume(volume: number): void;
}
