import {rgbHsl} from './mesh.mjs';
/** A directional editor camera and the frame it sees. Coordinates use the preview's native axes. */
export function cameraRigVisual(shot,origin,aspect=16/9){
 const eye=[(shot.x-origin.x)*128,-shot.height,(shot.y-origin.y)*128],target=[(shot.lookX-origin.x)*128,-shot.lookHeight,(shot.lookY-origin.y)*128],delta=target.map((v,i)=>v-eye[i]),length=Math.hypot(...delta)||1,forward=delta.map(v=>v/length),horizontal=Math.hypot(forward[0],forward[2]),right=horizontal>.001?[forward[2]/horizontal,0,-forward[0]/horizontal]:[1,0,0],up=[right[1]*forward[2]-right[2]*forward[1],right[2]*forward[0]-right[0]*forward[2],right[0]*forward[1]-right[1]*forward[0]],vertices=[],faces=[];
 const point=(x,y,z)=>eye.map((v,i)=>v+right[i]*x+up[i]*y+forward[i]*z),quad=(a,b,c,d,colour)=>{faces.push([a,b,c,colour],[a,c,d,colour]);},body=rgbHsl('#4b5154'),rim=rgbHsl('#d5b76b'),glass=rgbHsl('#65b3ce'),dark=rgbHsl('#182126');
 function box(x,y,z,w,h,d,colour){const start=vertices.length;for(const [a,b,c]of [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]])vertices.push(point(x+a*w/2,y+b*h/2,z+c*d/2));for(const [a,b,c,d]of [[0,1,2,3],[4,7,6,5],[0,4,5,1],[3,2,6,7],[1,5,6,2],[0,3,7,4]])quad(start+a,start+b,start+c,start+d,colour);}
 function barrel(z,r,depth,colour){const start=vertices.length;for(const offset of [0,depth])for(let i=0;i<12;i++){const angle=i*Math.PI/6;vertices.push(point(Math.cos(angle)*r,Math.sin(angle)*r,z+offset));}for(let i=0;i<12;i++){const next=(i+1)%12;quad(start+i,start+next,start+12+next,start+12+i,colour);}const centre=vertices.length;vertices.push(point(0,0,z+depth));for(let i=0;i<12;i++)faces.push([centre,start+12+i,start+12+(i+1)%12,glass]);}
 box(0,0,-56,130,88,132,body);box(0,58,-64,45,32,54,rim);box(69,0,-70,12,42,60,dark);barrel(10,43,50,rim);barrel(60,34,23,dark);box(-49,33,-9,12,12,12,rgbHsl('#d8644d'));
 const depth=Math.max(160,Math.min(1400,length)),halfHeight=depth*.4,halfWidth=halfHeight*Math.max(.5,Math.min(3,aspect)),corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>point(x*halfWidth,y*halfHeight,depth));
 return {mesh:{vertices,faces},eye,lens:point(0,0,83),target,corners,forward,right,up};
}

/** Preserve the blocking, shot and floor offsets when moving a scene. */
export function relocateScene(scene, destination) {
 const dx=destination.x-scene.location.x,dy=destination.y-scene.location.y,dz=destination.z-scene.location.z;
 const updates=[];
 function shift(point,x='x',y='y',z='z'){
  if(!point)return;
  const values={};
  for(const [key,delta,max] of [[x,dx,16383],[y,dy,16383],[z,dz,3]]){
   if(point[key]===undefined)continue;
   const value=point[key]+delta;
   if(!Number.isInteger(value)||value<0||value>max)throw new Error('Choose a tile that keeps the cast and camera path within the world.');
   values[key]=value;
  }
  updates.push([point,values]);
 }
 shift(scene.location);
 shift(scene.playerStart);
 for(const actor of scene.actors)shift(actor);
 for(const cue of scene.cues){
  if(!['move','face','teleport','camera'].includes(cue.type))continue;
  shift(cue);
  if(cue.type!=='camera')continue;
  shift(cue,'lookX','lookY','lookZ');
  shift(cue.cameraEnd);
  shift(cue.cameraEnd,'lookX','lookY','lookZ');
  shift(cue.cameraControl);
 }
 for(const [point,values] of updates)Object.assign(point,values);
}
