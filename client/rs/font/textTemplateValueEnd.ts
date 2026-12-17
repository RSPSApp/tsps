/** The closing `>` of a template definition, skipping markup inside its value. */
export function textTemplateValueEnd(text: string, from: number): number {
    let depth = 0;
    for (let i = from; i < text.length; i++) {
        if (text[i] === "<") depth++;
        else if (text[i] === ">") {
            if (depth === 0) return i;
            depth--;
        }
    }
    return -1;
}
