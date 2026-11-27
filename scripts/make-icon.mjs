import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
mkdirSync('build',{recursive:true});
// Compact, brand-matched, multi-resolution Windows ICO (no external image tooling).
const sizes=[16,24,32,48,64,128,256];
function inside(x,y,points){let hit=false;for(let i=0,j=points.length-1;i<points.length;j=i++){const a=points[i],b=points[j];if(((a[1]>y)!==(b[1]>y))&&(x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]))hit=!hit;}return hit;}
function colorAt(x,y,n){
 const base={r:46,g:84,b:60,a:255};
 const nx=(x+.5)/n,ny=(y+.5)/n;
 const bg=inside(nx,ny,[[.19,.03],[.81,.03],[.97,.19],[.97,.81],[.81,.97],[.19,.97],[.03,.81],[.03,.19]]);
 if(!bg)return {r:0,g:0,b:0,a:0};
 const page=inside(nx,ny,[[.25,.21],[.56,.21],[.75,.4],[.75,.79],[.25,.79]]);
 const folded=inside(nx,ny,[[.56,.21],[.56,.4],[.75,.4]]);
 const ray=(px,py,w=.026)=>Math.abs(ny-py)<w&&nx>px[0]&&nx<px[1];
 if(page&&!folded){let gold=ray([.36,.64],.52)||ray([.36,.64],.62)||ray([.36,.64],.72);return gold?{r:195,g:159,b:95,a:255}:{r:246,g:241,b:222,a:255};}
 if(folded)return {r:205,g:183,b:128,a:255};
 if(inside(nx,ny,[[.66,.10],[.685,.15],[.66,.20],[.635,.15]]))return {r:207,g:177,b:109,a:255};
 return base;
}
const frames=[];
for(const n of sizes){
 const xorRow=n*4,maskRow=Math.ceil(n/32)*4,header=40,xor=Buffer.alloc(xorRow*n),mask=Buffer.alloc(maskRow*n);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){const c=colorAt(x,n-1-y,n),i=y*xorRow+x*4;xor[i]=c.b;xor[i+1]=c.g;xor[i+2]=c.r;xor[i+3]=c.a;}
 const info=Buffer.alloc(header);info.writeUInt32LE(header,0);info.writeInt32LE(n,4);info.writeInt32LE(n*2,8);info.writeUInt16LE(1,12);info.writeUInt16LE(32,14);info.writeUInt32LE(0,16);info.writeUInt32LE(xor.length+mask.length,20);
 const frame=Buffer.concat([info,xor,mask]);frames.push({n,frame});
}
const directory=Buffer.alloc(6+frames.length*16);directory.writeUInt16LE(0,0);directory.writeUInt16LE(1,2);directory.writeUInt16LE(frames.length,4);
let offset=directory.length;
for(let i=0;i<frames.length;i++){const {n,frame}=frames[i],p=6+i*16;directory[p]=n===256?0:n;directory[p+1]=n===256?0:n;directory[p+2]=0;directory[p+3]=0;directory.writeUInt16LE(1,p+4);directory.writeUInt16LE(32,p+6);directory.writeUInt32LE(frame.length,p+8);directory.writeUInt32LE(offset,p+12);offset+=frame.length;}
writeFileSync(join('build','icon.ico'),Buffer.concat([directory,...frames.map(x=>x.frame)]));
