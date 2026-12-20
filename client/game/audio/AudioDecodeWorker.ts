/* eslint-disable no-restricted-globals */
// The audio decoder's thread: music samples and sound effects, one reply per request.
import { runAudioDecodeJob, type AudioDecodeReply, type AudioDecodeRequest } from "./AudioDecodeJob";

const scope = self as unknown as {
    postMessage(message: AudioDecodeReply, transfer?: Transferable[]): void;
    onmessage: ((event: MessageEvent<AudioDecodeRequest>) => void) | null;
};

scope.onmessage = ({ data: { id, job } }) => {
    runAudioDecodeJob(job).then(
        (raw) => scope.postMessage({ id, raw }, [raw.samples.buffer]),
        (error) => scope.postMessage({ id, error: String(error?.message ?? error) }),
    );
};
