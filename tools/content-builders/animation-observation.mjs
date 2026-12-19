import {deflateSync} from 'node:zlib';
import {hslRgb,textureUV} from './shared/mesh.mjs';
import {jointPosition} from './shared/animation-rig.mjs';
import {sampleVertexFrame} from './shared/motion.mjs';
const extrema=(vertices,axis,kind)=>vertices.reduce((n,v)=>kind==='min'?Math.min(n,v[axis]):Math.max(n,v[axis]),kind==='min'?Infinity:-Infinity);
const crcTable=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
const crc=bytes=>{let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
function chunk(type,data){const name=Buffer.from(type),size=Buffer.alloc(4),sum=Buffer.alloc(4);size.writeUInt32BE(data.length);sum.writeUInt32BE(crc(Buffer.concat([name,data])));return Buffer.concat([size,name,data,sum]);}
export function encodeAnimatedPng(width,height,frames,loop){
    if(!frames.length||frames.length>240||width*height*frames.length>64000000)throw new Error('Animated preview exceeds its bounded pixel budget.');
    const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
    const control=Buffer.alloc(8);control.writeUInt32BE(frames.length);control.writeUInt32BE(loop?0:1,4);
    const chunks=[Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('acTL',control)];let sequence=0;
    frames.forEach((frame,i)=>{
        const fc=Buffer.alloc(26);fc.writeUInt32BE(sequence++);fc.writeUInt32BE(width,4);fc.writeUInt32BE(height,8);fc.writeUInt16BE(frame.duration,20);fc.writeUInt16BE(1000,22);chunks.push(chunk('fcTL',fc));
        const scan=Buffer.alloc((width*4+1)*height);for(let y=0;y<height;y++)frame.rgba.copy(scan,y*(width*4+1)+1,y*width*4,(y+1)*width*4);
        const compressed=deflateSync(scan);if(i){const prefix=Buffer.alloc(4);prefix.writeUInt32BE(sequence++);chunks.push(chunk('fdAT',Buffer.concat([prefix,compressed])));}else chunks.push(chunk('IDAT',compressed));
    });chunks.push(chunk('IEND',Buffer.alloc(0)));return Buffer.concat(chunks);
}
export function encodePng(width,height,rgba){const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;const scan=Buffer.alloc((width*4+1)*height);for(let y=0;y<height;y++)rgba.copy(scan,y*(width*4+1)+1,y*width*4,(y+1)*width*4);return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);}
const glyphs={'T':['111','010','010','010','010'],'B':['110','101','110','101','110'],'0':['111','101','101','101','111'],'1':['010','110','010','010','111'],'2':['111','001','111','100','111'],'3':['111','001','111','001','111'],'4':['101','101','111','001','001'],'5':['111','100','111','001','111'],'6':['111','100','111','101','111'],'7':['111','001','010','010','010'],'8':['111','101','111','101','111'],'9':['111','101','111','001','111'],'F':['111','100','110','100','100'],'S':['111','100','111','001','111'],'P':['110','101','110','100','100']};
/** Native vertex/alpha/colour evaluation, with a bounded diagnostic rasterizer for MCP vision. */
export function animationContactSheet({mesh,frames,times,views,size,rig,focus=[],texture,faceMaterials={},flat=false,framing,raw=false,floorY}){
    const tileHeight=size+24,width=size*frames.length,height=tileHeight*views.length,rgba=Buffer.alloc(width*height*4),panels=[],pixels=new Map();
    for(let i=0;i<rgba.length;i+=4){rgba[i]=24;rgba[i+1]=38;rgba[i+2]=45;rgba[i+3]=255;}
    const put=(x,y,rgb,alpha=1)=>{x=Math.round(x);y=Math.round(y);if(x<0||x>=width||y<0||y>=height)return;const at=(y*width+x)*4;for(let a=0;a<3;a++)rgba[at+a]=Math.round(rgba[at+a]*(1-alpha)+rgb[a]*alpha);};
    const text=(value,x,y)=>{for(const char of String(value)){const g=glyphs[char];if(g)for(let row=0;row<g.length;row++)for(let c=0;c<3;c++)if(g[row][c]==='1')for(let a=0;a<2;a++)for(let b=0;b<2;b++)put(x+c*2+a,y+row*2+b,[225,217,183]);x+=9;}};
    const all=(framing??frames).flatMap(f=>f.vertices),min=[0,1,2].map(a=>extrema(all,a,'min')),max=[0,1,2].map(a=>extrema(all,a,'max')),centre=min.map((n,a)=>(n+max[a])/2),extent=Math.max(20,...max.map((n,a)=>n-min[a])),distance=extent*3;
    for(const [row,view]of views.entries())for(const [column,frame]of frames.entries()){
        const ox=column*size,oy=row*tileHeight,yaw=view==='front'||view==='top'?0:view==='side'?Math.PI/2:view==='back'?Math.PI:.6,pitch=view==='top'?-Math.PI/2:view==='perspective'?.25:0,scale=size*.70/extent;
        const project=v=>{const [x,y,z]=v.map((n,a)=>n-centre[a]),xx=x*Math.cos(yaw)-z*Math.sin(yaw),zz=x*Math.sin(yaw)+z*Math.cos(yaw),yy=y*Math.cos(pitch)+zz*Math.sin(pitch),depth=zz*Math.cos(pitch)-y*Math.sin(pitch),perspective=distance/(distance+depth);return [ox+size/2+xx*scale*perspective,oy+24+size/2+yy*scale*perspective,depth];};
        if(floorY!==undefined)for(const ends of [[[-extent/2,floorY,0],[extent/2,floorY,0]],[[0,floorY,-extent/2],[0,floorY,extent/2]]]){const [a,b]=ends.map(project),steps=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1]));for(let i=0;i<=steps;i++)put(a[0]+(b[0]-a[0])*i/steps,a[1]+(b[1]-a[1])*i/steps,[68,89,86]);}
        text(times[column],ox+8,oy+7);text(view[0].toUpperCase(),ox+size-20,oy+7);
        const points=frame.vertices.map(project),posed={...mesh,vertices:frame.vertices},faces=mesh.faces.map((f,i)=>({f,i,depth:f.slice(0,3).reduce((n,id)=>n+points[id][2],0)/3})).sort((a,b)=>b.depth-a.depth);
        for(const {f,i}of faces){const ids=f.slice(0,3),[a,b,c]=ids.map(id=>points[id]),area=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);if(area>=0||!area)continue;
            const alpha=1-(frame.alpha?.[i]??mesh.alpha?.[i]??0)/255;if(alpha<=0)continue;
            const v=ids.map(id=>frame.vertices[id]),u=v[1].map((n,k)=>n-v[0][k]),w=v[2].map((n,k)=>n-v[0][k]),normal=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]],len=Math.hypot(...normal)||1,light=flat?1:Math.max(.35,Math.min(1.2,.75+(-normal[0]*.3-normal[1]*.7-normal[2]*.5)/len*.45)),colour=hslRgb(frame.colours?.[i]??f[3]),textureId=mesh.textures?.[i]??-1;let tex=null,uv=null;
            if(textureId>=0){if(!pixels.has(textureId)){try{pixels.set(textureId,texture(textureId));}catch{pixels.set(textureId,null);}}tex=pixels.get(textureId);if(tex)uv=textureUV(mesh,i);}
            const material=faceMaterials[i]??tex?.material,seconds=times[column]/1000,rgbaPixels=tex?.sample?tex.sample(seconds):(tex?.rgbaFrames?.[Math.floor(seconds*Math.max(1,material.animSpeed??0))%tex.rgbaFrames.length]??tex?.rgba);
            const left=Math.max(ox,Math.floor(Math.min(a[0],b[0],c[0]))),right=Math.min(ox+size-1,Math.ceil(Math.max(a[0],b[0],c[0]))),top=Math.max(oy+24,Math.floor(Math.min(a[1],b[1],c[1]))),bottom=Math.min(oy+tileHeight-1,Math.ceil(Math.max(a[1],b[1],c[1])));
            for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){const q=((b[0]-x)*(c[1]-y)-(b[1]-y)*(c[0]-x))/area,r=((c[0]-x)*(a[1]-y)-(c[1]-y)*(a[0]-x))/area,s=1-q-r;if(q<0||r<0||s<0)continue;let rgb=colour,opacity=alpha;
                if(tex&&uv){const fu=q*uv[0][0]+r*uv[1][0]+s*uv[2][0]+material.animU*seconds/64,fv=q*uv[0][1]+r*uv[1][1]+s*uv[2][1]+material.animV*seconds/64,tx=((Math.floor(fu*tex.size)%tex.size)+tex.size)%tex.size,ty=((Math.floor(fv*tex.size)%tex.size)+tex.size)%tex.size,at=(ty*tex.size+tx)*4;rgb=[rgbaPixels[at],rgbaPixels[at+1],rgbaPixels[at+2]];opacity*=rgbaPixels[at+3]/255;}
                put(x,y,rgb.map(n=>Math.max(0,Math.min(255,n*light))),opacity);
            }
        }
        const endpoints=[];for(const j of focus){const world=jointPosition(j,posed,true),screen=project(world);for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++)if(dx*dx+dy*dy<=9)put(screen[0]+dx,screen[1]+dy,[245,206,95]);endpoints.push({joint:j.id,name:j.name,world:world.map(n=>Math.round(n*100)/100),pixel:screen.slice(0,2).map(Math.round)});}
        panels.push({view,timeMs:times[column],bounds:{x:ox,y:oy,width:size,height:tileHeight},endpoints});
        for(let x=ox;x<ox+size;x++)put(x,oy,[80,92,87]);for(let y=oy;y<oy+tileHeight;y++)put(ox,y,[80,92,87]);
    }
    return {png:raw?null:encodePng(width,height,rgba),width,height,panels,...raw?{rgba}:{}};
}
export function animationPlayback({mesh,clip,loop,view='perspective',size=280,texture,floorY=0,focusVertices}){
    const maxFrames=Math.min(240,Math.floor(64000000/(size*(size+24)))),step=Math.max(20,Math.ceil(clip.duration/maxFrames/20)*20),frames=[],times=[];
    for(let time=0;time<clip.duration;time+=step){times.push(time);frames.push({...sampleVertexFrame(clip,time,loop),duration:Math.min(step,clip.duration-time)});}
    const rendered=frames.map((frame,i)=>{const sheet=animationContactSheet({mesh,frames:[frame],times:[times[i]],views:[view],size,rig:{joints:[]},texture,framing:focusVertices?frames.map(f=>({vertices:focusVertices.map(i=>f.vertices[i])})):frames,raw:true,floorY});return {rgba:sheet.rgba,duration:frame.duration};});
    return {png:encodeAnimatedPng(size,size+24,rendered,loop),width:size,height:size+24,frames:frames.length,times,duration:clip.duration};
}
export function motionDiagnostics(mesh,frames,times,rig){
    const floor=Math.max(...mesh.vertices.map(v=>v[1])),first=frames[0],last=frames.at(-1);let sum=0,maxSeam=0,maxSpeed=0;for(let v=0;v<mesh.vertices.length;v++){const d=Math.hypot(...first.vertices[v].map((n,a)=>n-last.vertices[v][a]));sum+=d*d;maxSeam=Math.max(maxSeam,d);for(let f=1;f<frames.length;f++)maxSpeed=Math.max(maxSpeed,Math.hypot(...frames[f].vertices[v].map((n,a)=>n-frames[f-1].vertices[v][a]))/Math.max(20,times[f]-times[f-1])*1000);}
    const floorSamples=frames.map((f,i)=>({timeMs:times[i],penetration:Math.max(0,...f.vertices.map(v=>v[1]-floor))})).filter(v=>v.penetration>2),bounds=frames.map((f,i)=>({timeMs:times[i],min:[0,1,2].map(a=>Math.min(...f.vertices.map(v=>v[a]))),max:[0,1,2].map(a=>Math.max(...f.vertices.map(v=>v[a])))}));
    return {sampled:true,heuristic:true,sampleTimesMs:times,loopSeam:{rmsUnits:Math.sqrt(sum/mesh.vertices.length),maxUnits:maxSeam},maxSampledVertexSpeedUnitsPerSecond:Math.round(maxSpeed),floorPenetration:floorSamples,bounds,notes:['Compare loop endpoints only when the clip is intended to loop.','Floor and speed checks are sampled heuristics. Inspect grips, silhouettes, anticipation, contact and recovery visually.']};
}
