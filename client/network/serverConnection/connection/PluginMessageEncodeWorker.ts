import { compressPluginMessage, type PendingPluginMessage } from "../../../common/network/ChunkedPluginMessages";

globalThis.onmessage = ({ data }: MessageEvent<PendingPluginMessage>) => {
    try {
        globalThis.postMessage({ frames: compressPluginMessage(data) });
    } catch (error) {
        globalThis.postMessage({ error: String(error) });
    }
};
