export async function readPack(url: string, pack: { progress: number }, signal: AbortSignal, maxBytes: number) {
    const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]), credentials: "omit" });
    if (!response.ok || !response.body) throw new Error("Asset pack unavailable");
    const reader = response.body.getReader();
    const total = Number(response.headers.get("content-length"));
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes || total > maxBytes) {
            await reader.cancel();
            throw new Error("Oversized asset pack");
        }
        chunks.push(value);
        if (total > 0) pack.progress = Math.min(0.99, size / total);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length; }
    return bytes.buffer;
}
