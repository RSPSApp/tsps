import {validateMesh,rgbHsl} from './mesh.mjs';

export const SHAPE_PRESETS={
 ellipsoid:{label:'Rounded form',spec:{kind:'ellipsoid',size:[40,70,30],segments:12,rings:8,colour:'#b9a48c'}},
 box:{label:'Box',spec:{kind:'box',size:[40,40,30],colour:'#aab3bd'}},
 torus:{label:'Ring',spec:{kind:'torus',size:[80,6,80],segments:24,rings:6,axis:'y',colour:'#d4ad55'}},
 loft:{label:'Profile along a path',spec:{kind:'loft',segments:10,stations:[{center:[0,-50,0],radius:[16,12]},{center:[0,-30,0],radius:[22,15]},{center:[0,0,0],radius:[12,10]},{center:[0,35,0],radius:[25,17]}],colour:'#acb5c6'}},
 feather_fan:{label:'Feather fan',spec:{kind:'feather_fan',span:140,height:140,sweep:30,feathers:9,width:10,thickness:2,segments:6,colour:'#eee9dc'}}
};
const add=(a,b)=>a.map((n,i)=>n+b[i]),sub=(a,b)=>a.map((n,i)=>n-b[i]),mul=(v,s)=>v.map(n=>n*s),dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=v=>{const n=Math.hypot(...v);if(n<1e-8)throw new Error('Shape path stations must have different centres.');return mul(v,1/n);};
const number=(v,lo,hi,label)=>{if(!Number.isFinite(v)||v<lo||v>hi)throw new Error(`${label} must be ${lo} to ${hi}.`);return v;};
const vector=(v,label)=>{if(!Array.isArray(v)||v.length!==3)throw new Error(`${label} needs three coordinates.`);return v.map(n=>number(n,-16000,16000,label));};
export function validateShape(input){
 if(!input||!Object.hasOwn(SHAPE_PRESETS,input.kind))throw new Error('Choose a supported shape.');
 const s={...structuredClone(SHAPE_PRESETS[input.kind].spec),...structuredClone(input)};
 s.center=vector(s.center??[0,0,0],'Shape centre');s.segments=number(s.segments??12,3,64,'Shape segments');s.rings=number(s.rings??8,3,32,'Shape rings');
 if(!Number.isInteger(s.segments)||!Number.isInteger(s.rings))throw new Error('Shape segments and rings must be whole numbers.');
 if(typeof s.colour==='string'){if(!/^#[a-f0-9]{6}$/i.test(s.colour))throw new Error('Choose a six-digit shape colour.');}else number(s.colour,0,65535,'Shape colour');
 if(s.size)s.size=vector(s.size,'Shape size').map(n=>number(n,.1,8000,'Shape size'));
 if(s.kind==='torus'){if(!['x','y','z'].includes(s.axis??'y'))throw new Error('Choose a ring axis.');s.arcDegrees=number(s.arcDegrees??360,5,360,'Ring arc');s.startAngle=number(s.startAngle??0,-36000,36000,'Ring start angle');}
 if(s.kind==='loft'){
  if(!Array.isArray(s.stations)||s.stations.length<2||s.stations.length>32)throw new Error('A profile needs 2 to 32 stations.');
  s.stations=s.stations.map(row=>{if(!Array.isArray(row.radius)||row.radius.length!==2)throw new Error('A profile station needs width and depth radii.');return {center:vector(row.center,'Station centre'),radius:row.radius.map(n=>number(n,.1,4000,'Station radius')),twist:number(row.twist??0,-3600,3600,'Station twist')};});
 }
 if(s.kind==='feather_fan'){
  for(const [key,lo,hi]of [['span',1,2000],['height',1,2000],['sweep',-1000,1000],['width',.5,200],['thickness',.2,100],['feathers',2,32]])s[key]=number(s[key],lo,hi,key);
  if(!Number.isInteger(s.feathers))throw new Error('Choose a whole feather count.');
  if(s.tips){if(!Array.isArray(s.tips)||s.tips.length<2||s.tips.length>32)throw new Error('A fan needs 2 to 32 feather tips.');s.tips=s.tips.map(p=>vector(p,'Feather tip'));}
 }
 return s;
}
export function shapeMesh(input){
 const s=validateShape(input),colour=typeof s.colour==='string'?rgbHsl(s.colour):s.colour,mesh={vertices:[],faces:[]};
 const vertex=p=>(mesh.vertices.push(add(p,s.center)),mesh.vertices.length-1);
 const face=(a,b,c)=>{const u=sub(mesh.vertices[b],mesh.vertices[a]),v=sub(mesh.vertices[c],mesh.vertices[a]);if(Math.hypot(...cross(u,v))>.00001)mesh.faces.push([a,b,c,colour]);};
 const loft=(stations,count=s.segments)=>{
  const rows=[];
  stations.forEach((row,i)=>{
   const tangent=unit(sub(stations[Math.min(i+1,stations.length-1)].center,stations[Math.max(0,i-1)].center));
   const ref=Math.abs(dot(tangent,[0,0,1]))>.95?[0,1,0]:[0,0,1],x=unit(cross(tangent,ref)),z=unit(cross(x,tangent)),twist=(row.twist??0)*Math.PI/180;
   rows.push(Array.from({length:count},(_,j)=>{const t=j*2*Math.PI/count+twist;return vertex(add(row.center,add(mul(x,Math.cos(t)*row.radius[0]),mul(z,Math.sin(t)*row.radius[1]))));}));
  });
  for(let i=1;i<rows.length;i++)for(let j=0;j<count;j++){const a=rows[i-1][j],b=rows[i][j],c=rows[i][(j+1)%count],d=rows[i-1][(j+1)%count];face(a,b,c);face(a,c,d);}
  for(const [row,station,last]of [[rows[0],stations[0],false],[rows.at(-1),stations.at(-1),true]]){const c=vertex(station.center);for(let j=0;j<count;j++)last?face(c,row[(j+1)%count],row[j]):face(c,row[j],row[(j+1)%count]);}
 };
 if(s.kind==='loft')loft(s.stations);
 if(s.kind==='ellipsoid'){
  const r=s.size.map(n=>n/2),top=vertex([0,-r[1],0]),rows=[];
  for(let i=1;i<s.rings;i++){const t=i*Math.PI/s.rings;rows.push(Array.from({length:s.segments},(_,j)=>{const a=j*2*Math.PI/s.segments;return vertex([r[0]*Math.sin(t)*Math.cos(a),-r[1]*Math.cos(t),r[2]*Math.sin(t)*Math.sin(a)]);}));}
  const bottom=vertex([0,r[1],0]);for(let j=0;j<s.segments;j++){const k=(j+1)%s.segments;face(top,rows[0][j],rows[0][k]);face(bottom,rows.at(-1)[k],rows.at(-1)[j]);for(let i=1;i<rows.length;i++){face(rows[i-1][j],rows[i][j],rows[i][k]);face(rows[i-1][j],rows[i][k],rows[i-1][k]);}}
 }
 if(s.kind==='box'){
  const r=s.size.map(n=>n/2);for(const v of [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]])vertex(v.map((n,i)=>n*r[i]));
  for(const [a,b,c,d]of [[0,1,2,3],[5,4,7,6],[4,0,3,7],[1,5,6,2],[4,5,1,0],[3,2,6,7]]){face(a,c,b);face(a,d,c);}
 }
 if(s.kind==='torus'){
  const axis=s.axis??'y',axes=axis==='x'?[1,2,0]:axis==='z'?[0,1,2]:[0,2,1],r=s.size[axes[2]]/2,major=[s.size[axes[0]]/2-r,s.size[axes[1]]/2-r];
  if(major.some(n=>n<=r))throw new Error('The ring opening must be wider than its tube.');
  const closed=s.arcDegrees===360,rows=closed?s.segments:s.segments+1;
  for(let i=0;i<rows;i++)for(let j=0;j<s.rings;j++){const u=(s.startAngle+i*s.arcDegrees/s.segments)*Math.PI/180,v=j*2*Math.PI/s.rings,p=[0,0,0];p[axes[0]]=(major[0]+r*Math.cos(v))*Math.cos(u);p[axes[1]]=(major[1]+r*Math.cos(v))*Math.sin(u);p[axes[2]]=r*Math.sin(v);vertex(p);}
  for(let i=0;i<s.segments;i++)for(let j=0;j<s.rings;j++){const a=i*s.rings+j,b=((i+1)%rows)*s.rings+j,c=((i+1)%rows)*s.rings+(j+1)%s.rings,d=i*s.rings+(j+1)%s.rings;axis==='y'?(face(a,c,b),face(a,d,c)):(face(a,b,c),face(a,c,d));}
  if(!closed)for(const end of [0,s.segments]){const angle=(s.startAngle+end*s.arcDegrees/s.segments)*Math.PI/180,p=[0,0,0];p[axes[0]]=major[0]*Math.cos(angle);p[axes[1]]=major[1]*Math.sin(angle);const center=vertex(p);for(let j=0;j<s.rings;j++){const a=end*s.rings+j,b=end*s.rings+(j+1)%s.rings;(end===0)===(axis==='y')?face(center,b,a):face(center,a,b);}}
 }
 if(s.kind==='feather_fan'){
  const tips=s.tips??Array.from({length:s.feathers},(_,i)=>{const t=i/(s.feathers-1);return [s.span*(.4+.6*Math.sin(t*Math.PI/2)),-s.height*(1-t)+s.height*.28*t,s.sweep*Math.sin(t*Math.PI)];});
  tips.forEach((tip,i)=>{const t=i/(tips.length-1),start=[t*10,t*10,0],bend=[0,0,s.sweep*.2];loft([0,.2,.55,.85,1].map((f,j)=>({center:add(add(mul(start,1-f),mul(tip,f)),mul(bend,Math.sin(f*Math.PI))),radius:[[2,.5],[s.width,s.thickness],[s.width*.8,s.thickness],[s.width*.4,s.thickness*.7],[.3,.2]][j]})),Math.min(8,s.segments));});
 }
 validateMesh(mesh);return mesh;
}
