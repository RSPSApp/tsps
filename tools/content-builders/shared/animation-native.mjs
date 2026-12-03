// OSRS dat2 classic formats. The existing client decoders verify these staged bytes.
const u16=(out,n)=>out.push((n>>>8)&255,n&255);
const smart=(out,n)=>{
    if(!Number.isInteger(n)||n < -16384||n>16383)throw new Error('A native classic transform exceeds -16384 to 16383. Reduce the movement before exporting.');
    if(n>=-64&&n<64)out.push(n+64);else u16(out,n+49152);
};
export function encodeClassicAnimation(row,{skeletonId,frameArchiveId}) {
    if(row.channels.length>255||row.channels.some(c=>c.labels.length>255))throw new Error('Native classic assets allow at most 255 channels and 255 labels per channel.');
    const skeleton=[row.channels.length,...row.channels.map(c=>c.type),...row.channels.map(c=>c.labels.length),...row.channels.flatMap(c=>c.labels)];
    const frames=row.frames.map(values=>{
        const header=[];u16(header,skeletonId);header.push(row.channels.length);const flags=[],data=[];
        values.forEach((v,c)=>{const fallback=row.channels[c].type===3?128:0;let flag=0;v.forEach((n,a)=>{if(n!==fallback)flag|=1<<a;});
            // Explicit origins preserve ordered pivot evaluation, including rest poses.
            if(row.channels[c].type===0)flag|=1;flags.push(flag);v.forEach((n,a)=>{if(flag&(1<<a))smart(data,n);});
        });return new Uint8Array([...header,...flags,...data]);
    });
    const sequence=[1];u16(sequence,frames.length);row.frameLengths.forEach(n=>u16(sequence,n));frames.forEach((_,i)=>u16(sequence,i));frames.forEach(()=>u16(sequence,frameArchiveId));
    if(row.loop){sequence.push(2);u16(sequence,frames.length-(row.loopStart??0));sequence.push(8,99);}sequence.push(5,row.priority,9,0,10,0,0);
    return {skeleton:new Uint8Array(skeleton),frames,sequence:new Uint8Array(sequence),skeletonId,frameArchiveId};
}
