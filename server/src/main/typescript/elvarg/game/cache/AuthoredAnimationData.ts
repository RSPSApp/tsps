// The browser validates the same wire format in client/custom/animations/RigAnimationData.ts.
/** Classic rig operations apply to native player kits, worn equipment and NPC models. */
export type RigAnimationRow = {
    kind: 'rig'; id: number; frameLengths: number[]; loop: boolean; priority: number;
    channels: { type: number; labels: number[] }[];
    frames: number[][][];
    loopStart?:number;
};
export type NativeAnimationRow = {kind:'native'; id:number; baseSequenceId:number; frameLengths:number[]; loop:boolean; priority:number};
export function validateNativeAnimation(row:NativeAnimationRow):void {
    if(!row||row.kind!=='native'||!Number.isInteger(row.id)||row.id<50000||row.id>65534||!Number.isInteger(row.baseSequenceId)||row.baseSequenceId<0||row.baseSequenceId>=50000||typeof row.loop!=='boolean'||!Number.isInteger(row.priority)||row.priority<0||row.priority>10||!Array.isArray(row.frameLengths)||!row.frameLengths.length||row.frameLengths.length>240||row.frameLengths.some(n=>!Number.isInteger(n)||n<1)||row.frameLengths.reduce((a,b)=>a+b,0)>1500)throw new Error('Invalid native animation reference.');
}
export function validateRigAnimation(row: RigAnimationRow): void {
    const integer = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;
    if (!row || row.kind !== 'rig' || !integer(row.id, 50000, 65534) || typeof row.loop !== 'boolean' || !integer(row.priority, 0, 10) ||
        !Array.isArray(row.channels) || !row.channels.length || row.channels.length > 256 ||
        row.channels.some(c => !c || ![0, 1, 2, 3, 5, 7].includes(c.type) || !Array.isArray(c.labels) || c.labels.length > 256 || c.labels.some(n => !integer(n, 0, 255))) ||
        !Array.isArray(row.frameLengths) || !row.frameLengths.length || row.frameLengths.length > 240 || row.frameLengths.some(n => !integer(n, 1, 1500)) || row.frameLengths.reduce((a, b) => a + b, 0) > 1500 ||
        !Array.isArray(row.frames) || row.frames.length !== row.frameLengths.length || (row.loopStart!==undefined&&!integer(row.loopStart,0,row.frames.length-1)) || row.frames.some(f => !Array.isArray(f) || f.length !== row.channels.length || f.some(v => !Array.isArray(v) || v.length !== 3 || v.some(n => !integer(n, -32768, 32767)))))
        throw new Error('Invalid rig animation. Use at most 256 channels, 240 frames and 30 seconds.');
}
