// The village already provides field polygons, roads, lots and UV rectangles.
// Draw once from those coordinates, using a private seed so placement of objects
// and collision geometry is independent of the way surfaces are painted.
export function villageSurfaces(data, facades, home) {
 let seed=917
 const next=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const choose=arr=>arr[Math.floor(next()*arr.length)]
 function surface(w,h,paint){
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  paint(c.getContext('2d'),w,h)
  return c
 }
 function rect(g,color,x,y,w,h){
  g.fillStyle=color;g.fillRect(x,y,w,h)
 }
 function grain(g,w,h,count){
  for(let i=0;i<count;i++)rect(g,next()<.5?'#140b0520':'#ffffef22',next()*w,next()*h,1+next()*2,1)
 }
 function land(g,w,h){
  const unit=w/720
  const path=pts=>{
   g.beginPath()
   for(const [x,z] of pts)g.lineTo((360+x)*unit,(360+z)*unit)
  }
  rect(g,'#858654',0,0,w,h)
  g.save()
  g.translate(w/2,h/2);g.rotate(-.16)
  for(let y=-h;y<h;){
   const depth=24+next()*78
   for(let x=-w;x<w;){
    const width=24+next()*115
    rect(g,choose(['#808751','#7e8849','#9b965f','#929150','#a79d64','#838e58']),x,y,width-1,depth-2)
    x+=width
   }
   y+=depth
  }
  g.restore()
  for(const pts of data.f){
   path(pts);g.closePath()
   g.fillStyle=choose(['#697c42','#798647','#908944','#687942']);g.fill()
   g.strokeStyle='#9d935d';g.lineWidth=2;g.stroke()
  }
  for(const [x,z,width,depth,angle] of Object.values(data.h)){
   g.save();g.translate((x+360)*unit,(z+360)*unit);g.rotate(angle*Math.PI/180)
   const a=(width+2.4)*unit,b=(depth+6)*unit
   rect(g,choose(['#b6a880','#ad9d78','#a69a80','#b3a381']),-a/2,-b/2,a,b)
   g.restore()
  }
  g.lineCap=g.lineJoin='round'
  for(const [size,pts] of data.r){
   path(pts)
   g.strokeStyle='#b4a17a';g.lineWidth=(size+1.7)*unit;g.stroke()
   g.strokeStyle='#c9b995';g.lineWidth=size*unit;g.stroke()
  }
  for(const pts of data.m){
   path(pts);g.closePath();g.lineWidth=6;g.strokeStyle='#918563';g.stroke()
   g.fillStyle='#56644e';g.fill()
  }
  for(const [,x,z,size] of data.t){
   const r=size*unit*.26
   g.beginPath();g.arc((x+360)*unit,(z+360)*unit,r,0,Math.PI*2)
   g.fillStyle='#34401a39';g.fill()
  }
  grain(g,w,h,26000)
 }
 function paving(g,w,h){
  rect(g,'#888479',0,0,w,h)
  for(let y=0;y<h;y+=64)for(let x=0;x<w;x+=96){
   rect(g,choose(['#b1aa9f','#b5afa4','#b6b0a2','#b0aaa1']),x+1,y+1,95,63)
   rect(g,'#f1eee753',x+2,y+1,94,1)
  }
  grain(g,w,h,9000)
 }
 function panel(g,key,w,h){
  if(key==='stoneHome'||key==='xOld'||key==='xWall'||key==='xBroken'){
   rect(g,'#756655',0,0,w,h)
   const step=key==='stoneHome'?16:10
   for(let i=0;i*step<h;i++)for(let j=-1;j*step*2.6<w;j++){
    const x=(j+i%2*.5)*step*2.6
    rect(g,choose(key==='stoneHome'?['#968f83','#827c74','#b1a793']:['#984f34','#ac6444','#ad7654','#a15d46']),x,i*step+1,step*2.6-1,step-1)
   }
  }else if(key==='xTile'||key==='xRoof'){
   const gap=w/26
   for(let x=0;x<w;x+=gap){
    const tile=g.createLinearGradient(x,0,x+gap,0)
    const ramp=key==='xTile'?['#552b23','#ca7153','#9f4734','#602e26']:['#2c3541','#647a8d','#485361','#232e3b']
    ramp.forEach((c,i)=>tile.addColorStop(i/3,c))
    rect(g,tile,x,0,gap+1,h)
   }
   for(let y=0;y<h;y+=16){rect(g,'#341e2266',0,y,w,2);rect(g,'#ffeec944',0,y+2,w,1)}
  }else if(key.endsWith('Quilt')||key.startsWith('xCurtain')){
   const blue=key==='blueQuilt'
   rect(g,blue?'#94afc4':'#9e3932',0,0,w,h)
   for(let i=0;i<w;i+=12){
    rect(g,'#30151942',i,0,5,h);rect(g,'#fff4d956',i+6,0,2,h)
   }
   for(let i=0;i<h;i+=26)rect(g,blue?'#faf2db82':'#ffc97d77',0,i,w,3)
  }else if(/^x[LR]\d/.test(key)){
   rect(g,'#bf2422',0,0,w,h)
   g.font='bold '+Math.floor(w*.73)+'px KaiTi,serif';g.fillStyle='#ffe397';g.textAlign='center'
   const words=key[1]==='L'?'春到人间家家乐':'福临门第户户欢'
   for(let i=0;i<7;i++)g.fillText(words[i],w/2,(i+.85)*h/7)
  }else{
   rect(g,key==='xYard'?'#452e24':'#253235',0,0,w,h)
   const spacing=key.startsWith('xBalcony')?14:Math.max(10,w/4)
   for(let x=0;x<w;x+=spacing){
    rect(g,'#405357',x+1,2,spacing-2,h*.46)
    rect(g,'#b5a597',x,0,2,h)
   }
   for(const y of [0,h*.46,h-3])rect(g,'#ae9980',0,y,w,3)
  }
 }
 function sheet(table,w,h){
  return surface(w,h,g=>{
   rect(g,'#89827a',0,0,w,h)
   for(const [key,[u,v,a,b]] of Object.entries(table)){
    g.save();g.translate(Math.floor(u*w)-1,Math.floor((1-v-b)*h)-1)
    g.beginPath();g.rect(0,0,a*w+3,b*h+3);g.clip()
    panel(g,key,a*w+3,b*h+3);g.restore()
   }
   grain(g,w,h,12000)
  })
 }
 const pavement=surface(512,512,paving)
 return {ground:surface(1440,1440,land),atlas:sheet(facades,1024,896),
         home:sheet(home,512,384),yard:pavement,homeSurf:pavement}
}
