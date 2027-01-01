/** A definition with params (RuneLite's ParamHolder), by a `ParamID`. */
export interface ParamHolder {
    /** An int param, or the param's own default when this has none: 0, -1 or another number. */
    getIntValue(paramId: number): number;
    /** A string param, or the param's own default. */
    getStringValue(paramId: number): string;
}
