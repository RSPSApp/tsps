// Lossless, opt-in transport for the large arrays in animation previews.
const base64 = array => {
    const bytes=new Uint8Array(array.buffer,array.byteOffset,array.byteLength);
    if(typeof Buffer!=='undefined')return Buffer.from(bytes).toString('base64');
    let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(text);
};
const array = (text,Type) => {
    let bytes;if(typeof Buffer!=='undefined')bytes=Buffer.from(text,'base64');
    else{const raw=atob(text);bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);}
    if(bytes.byteLength%Type.BYTES_PER_ELEMENT)throw new Error('Invalid preview array.');
    return new Type(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
};
export function packPreview(clip){
    if(!clip?.frames)return clip;
    return {...clip,frameEncoding:'native-arrays/1',frames:clip.frames.map(frame=>{
        const {vertices,alpha,colours,...rest}=frame,flat=vertices.flat(),vertexType=flat.every(n=>Math.fround(n)===n)?'f32':'f64';
        return {...rest,vertexType,vertices:base64(new (vertexType==='f32'?Float32Array:Float64Array)(flat)),...(alpha?{alpha:base64(new Uint8Array(alpha))}:{}),...(colours?{colours:base64(new Uint16Array(colours))}:{})};
    })};
}
export function unpackPreview(clip){
    if(clip?.frameEncoding!=='native-arrays/1')return clip;
    const {frameEncoding,...result}=clip;
    const vertexCount=clip.mesh.vertices.length;
    result.frames=clip.frames.map(frame=>{
        const {vertexType,vertices,alpha,colours,...rest}=frame,Type=vertexType==='f32'?Float32Array:Float64Array;
        if(!['f32','f64'].includes(vertexType)||vertices.length!==Math.ceil(vertexCount*3*Type.BYTES_PER_ELEMENT/3)*4)throw new Error('Preview vertex count changed.');
        // Decode frames as playback reaches them, rather than blocking the first
        // frame on hundreds of arrays the user may never play.
        const lazy=(key,read)=>Object.defineProperty(rest,key,{enumerable:true,configurable:true,get(){const value=read();Object.defineProperty(rest,key,{value,enumerable:true,writable:true,configurable:true});return value;}});
        lazy('vertices',()=>{const values=array(vertices,Type);if(values.length!==vertexCount*3)throw new Error('Preview vertex count changed.');return Array.from({length:vertexCount},(_,i)=>[values[i*3],values[i*3+1],values[i*3+2]]);});
        if(alpha!==undefined)lazy('alpha',()=>Array.from(array(alpha,Uint8Array)));
        if(colours!==undefined)lazy('colours',()=>Array.from(array(colours,Uint16Array)));
        return rest;
    });
    return result;
}
