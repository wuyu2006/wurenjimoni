import * as T from './three.module.js'
import {acceptPose,advancePose} from './network.js'

const colors=['#7addff','#ffbf71','#c6a2ff','#ff8593','#68efc3','#f7e680','#ff91de','#a3ee85']
export function pilotColor(id){
 let n=0
 for(const c of String(id))n=(Math.imul(n,31)+c.codePointAt(0))>>>0
 return colors[n%colors.length]
}
const short=(s,n)=>Array.from(s).slice(0,n).join('')
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const $=id=>document.getElementById(id)
function text(el,t){if(el.textContent!==t)el.textContent=t}

// A distant Neo subtends only a few pixels. Pack a body, lens and four
// guarded rotors in one vertex-coloured mesh, shared by the whole room.
function silhouette(){
 const p=[],c=[]
 function part(geo,x,y,z,col){
  const v=geo.attributes.position,index=geo.index.array,color=new T.Color(col)
  for(const i of index){
   p.push(x+v.getX(i),y+v.getY(i),z+v.getZ(i))
   c.push(color.r,color.g,color.b)
  }
  geo.dispose()
 }
 part(new T.BoxGeometry(.055,.034,.135),0,0,0,0xa9b2be)
 part(new T.BoxGeometry(.032,.026,.025),0,-.004,-.068,0x141d23)
 for(const x of [-1,1])for(const z of [-1,1]){
  part(new T.CylinderGeometry(.046,.044,.013,10),.051*x,0,.042*z,0x808792)
  part(new T.CylinderGeometry(.038,.039,.014,10),.051*x,0,.042*z,0x424852)
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
 geo.setAttribute('color',new T.Float32BufferAttribute(c,3))
 geo.computeVertexNormals()
 const batch=new T.InstancedMesh(geo,new T.MeshLambertMaterial({vertexColors:true}),24)
 batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
 batch.name='Distant pilots'
 batch.frustumCulled=false
 batch.count=0
 batch.visible=false
 return batch
}

// Keep the same apparent size threshold at 2x. The extra 10% on the way
// out prevents flickering as two pilots hover near the changeover distance.
export function fullDetailRange(level,zoom,retained=false){
 return (level===0?4.5:7.8)*zoom*(retained?1.1:1)
}
export function formation({scene,drone,camera,f,session,batteryLights,graphics,flash,lens}){
 const peers=session.remotes,guide=$('teamGuide')
 const v=new T.Vector3(),pose=new T.Object3D(),bodies=[],ordered=[],occupied=[]
 let batch=null,pin='',lastLabel=0,guideId='',bounds=[],measured=0
 function model(index){
  if(!bodies[index]){
   const rig=drone.cloneRig()
   rig.root.name='Nearby pilot'
   scene.add(rig.root)
   bodies[index]=rig
  }
  return bodies[index]
 }
 function receive({id,name,data}){
  let r=peers.get(id)
  if(!r&&peers.size>=24)return
  const fresh=!r
  if(fresh)r={id,name:String(name||'队友'),color:pilotColor(id)}
  if(!acceptPose(r,data,performance.now()))return
  if(fresh){
   const tag=document.createElement('div')
   tag.className='remoteTag'
   tag.hidden=true
   tag.style.setProperty('--c',r.color)
   const user=document.createElement('b')
   user.textContent=short(r.name,7)
   r.distance=document.createElement('small')
   r.speech=document.createElement('span')
   r.speech.className='speech'
   r.speech.hidden=true
   tag.append(user,r.distance,r.speech)
   $('hud').append(tag)
   r.tag=tag
   peers.set(id,r)
  }
  if(Number.isFinite(data.b))r.battery=Math.max(0,Math.min(100,data.b))
  if(Number.isFinite(data.g))r.tilt=Math.max(-90,Math.min(70,data.g))
  if(Array.isArray(data.h)&&data.h.length===4&&data.h.every(v=>Number.isFinite(v)&&Math.abs(v)<5000)){
   const [x,y,z,yaw]=data.h
   r.site={x,y,z,yaw}
  }
  return fresh
 }
 function remove(id){
  const r=peers.get(id)
  if(!r)return
  if(pin===id)pin=''
  r.tag.remove()
  peers.delete(id)
  guide.hidden=true
 }
 function clear(){
  for(const id of peers.keys())remove(id)
  for(const item of bodies)item.root.visible=false
  if(batch)batch.visible=false
  ordered.length=0
  guide.hidden=true
 }
 function update(now,dt,draw){
  ordered.length=0
  const zoom=lens()
  let candidates=0
  for(const r of peers.values()){
   if(now-r.seen>5500){remove(r.id);continue}
   if(!r.stepAt||now>=r.stepAt){
    advancePose(r,now,Math.min(.35,r.lastStep?(now-r.lastStep)/1000:dt))
    r.dist=dist(f,r.cur)
    r.lastStep=now
    r.stepAt=now+(!draw||r.dist>65?225:r.dist>30?75:0)
   }
   if(!r.speech.hidden&&r.until<now)r.speech.hidden=true
   r.stale=now-r.seen>2400
   if(!draw||r.stale||r.state==='select'||r.dist<.19||r.dist>65&&pin!==r.id){r.tag.hidden=true;r.detailed=false;continue}
   r.candidate=r.dist<=fullDetailRange(graphics.level,zoom,r.detailed)
   if(r.candidate)candidates++
   ordered.push(r)
  }
  // If the pool fills up, give visible aircraft priority over ones behind
  // the pilot. Only project candidates when there is actual contention.
  if(candidates>graphics.profile.detail){
   for(const r of ordered){
    r.inFrame=false
    if(!r.candidate)continue
    const a=r.cur
    v.set(a.x,a.y+.0254,a.z).project(camera)
    r.inFrame=v.z>=-1&&v.z<=1&&Math.abs(v.x)<=1.05&&Math.abs(v.y)<=1.05
   }
   ordered.sort((a,b)=>Number(b.inFrame)-Number(a.inFrame)||a.dist-b.dist)
  }else ordered.sort((a,b)=>a.dist-b.dist)
  let near=0,far=0
  for(const r of ordered){
   const a=r.cur
   pose.position.set(a.x,a.y+.0254,a.z)
   pose.rotation.set(a.p,-a.yaw,a.r,'YXZ')
   r.detailed=r.candidate&&near<graphics.profile.detail
   if(r.detailed){
    r.gimbal=(r.gimbal??r.tilt??0)+((r.tilt??0)-(r.gimbal??r.tilt??0))*(1-Math.exp(-dt*10))
    const rig=model(near++),root=rig.root
    root.position.copy(pose.position)
    root.quaternion.copy(pose.quaternion)
    root.visible=true
    rig.setBattery(batteryLights(r.battery??100,now))
    rig.update(dt,r.state==='crashed'||r.state==='ground'?0:.88,r.gimbal||0,a.p,a.r)
   }else if(r.dist<65){
    r.gimbal=r.tilt
    if(!batch){batch=silhouette();scene.add(batch)}
    pose.updateMatrix()
    batch.setMatrixAt(far++,pose.matrix)
   }
  }
  if(batch){
   batch.count=far;batch.visible=far>0
   if(far)batch.instanceMatrix.needsUpdate=true
  }
  for(let i=near;i<bodies.length;i++)bodies[i].root.visible=false
  if(!draw)guide.hidden=true
 }
 function labels(now,fw,fh,show){
  if(!show||!ordered.length){
   guide.hidden=true
   for(const r of ordered)r.tag.hidden=true
   return
  }
  const refresh=now-lastLabel>180
  if(refresh)lastLabel=now
  const w=innerWidth,h=innerHeight
  if(now-measured>250||!bounds.length||bounds.w!==w||bounds.h!==h){
   bounds=['bar','crewDock','camOps','leftOps','lens','tilter','bottom','stickL','stickR','flightNotices','teamToast','navGuide']
    .map(id=>$(id).getBoundingClientRect()).filter(b=>b.width&&b.height)
   // Keep a generous margin around the upper-centre framing area, including
   // any nameplate, its chat bubble, and the off-screen direction indicator.
   bounds.push({left:w*.34,right:w*.66,top:0,bottom:h*.26})
   bounds.w=w;bounds.h=h
   measured=now
  }
  const blocked=(x,y,half,top=35)=>bounds.some(b=>x+half>b.left&&x-half<b.right&&y>b.top-4&&y-top<b.bottom)
  const focus=peers.get(pin),auto=!pin&&ordered.length===1&&ordered[0].dist<25?ordered[0]:null
  if(focus&&ordered.includes(focus))ordered.sort((a,b)=>Number(b===focus)-Number(a===focus))
  occupied.length=0
  let guided=false
  for(const r of ordered){
   const a=r.cur,selected=focus===r
   if(!selected&&r.dist>42){r.tag.hidden=true;continue}
   const half=Math.min(88,46+short(r.name,7).length*6)
   v.set(a.x,a.y+.075,a.z).applyMatrix4(camera.matrixWorldInverse)
   const dx=v.x,dy=-v.y,behind=v.z>=-.01
   v.applyMatrix4(camera.projectionMatrix)
   const x=w*.5+v.x*fw*.5,y=h*.5-v.y*fh*.5
   if(behind||Math.abs(v.x)>1||Math.abs(v.y)>1||x<half||x>w-half||y<85||y>h-60||r.dist>65){
    r.tag.hidden=true
    if(selected||auto===r){
     const angle=behind?Math.atan2(0,dx>=0?1:-1):Math.atan2(dy,dx)
     const u=Math.cos(angle),z=Math.sin(angle)
     const px=w/2+u*Math.min(w*.34,fw*.42,w/2-71),py=h/2+z*Math.min(h*.23,fh*.35)
     if(blocked(px,py+15,70))continue
     guided=true;guide.hidden=false
     guide.style.transform='translate3d('+Math.round(px)+'px,'+Math.round(py)+'px,0) translate(-50%,-50%)'
     guide.firstElementChild.style.transform='rotate('+angle+'rad)'
     guide.style.setProperty('--c',r.color)
     if(refresh||guideId!==r.id){
      guideId=r.id
      text(guide.lastElementChild,short(r.name,4)+'  '+Math.round(r.dist)+' m')
     }
    }
    continue
   }
   if(!r.speech.hidden&&(x<100||x>w-100||blocked(x,y,Math.max(half,105),96))){
    r.speech.hidden=true
   }
   if(blocked(x,y,half,48)||occupied.length>=4||occupied.some(b=>Math.abs(b.y-y)<35&&Math.abs(b.x-x)<half+b.half)){
    r.tag.hidden=true;continue
   }
   occupied.push({x,y,half})
   if(refresh||r.tag.hidden){
    const height=Math.round(a.y-f.y)
    text(r.distance,(r.dist<10?r.dist.toFixed(1):Math.round(r.dist))+' m'+(selected&&height?'  '+(height>0?'↑':'↓')+Math.abs(height):''))
   }
   r.tag.hidden=false
   r.tag.classList.toggle('pin',selected)
   r.tag.style.transform='translate3d('+Math.round(x)+'px,'+Math.round(y-10)+'px,0) translate(-50%,-100%)'
  }
  guide.hidden=!guided
  for(const r of ordered){
   if(!r.preview)continue
   if(r.tag.hidden||r.speech.hidden)flash(r.preview)
   r.preview=''
  }
 }
 function map(ctx,small,xx,zz,layout){
  if(!peers.size)return
  const now=performance.now()
  ctx.save()
  ctx.textAlign='center';ctx.textBaseline='middle'
  ctx.font='600 12px "Segoe UI","Microsoft YaHei",sans-serif'
  for(const r of peers.values()){
   if(now-r.seen>2400)continue
   const a=r.cur,x=xx(a.x),y=zz(a.z)
   const active=pin===r.id
   ctx.save();ctx.translate(x,y);ctx.rotate(a.yaw)
   ctx.fillStyle=r.color;ctx.strokeStyle='#0b2331';ctx.lineWidth=small?1.4:1.8
   const n=small?4:8
   ctx.beginPath()
   if(r.state==='select')ctx.arc(0,0,n,0,Math.PI*2)
   else{ctx.moveTo(0,-n*1.35);ctx.lineTo(n,n);ctx.lineTo(0,n*.55);ctx.lineTo(-n,n);ctx.closePath()}
   ctx.fill();ctx.stroke()
   if(active){ctx.strokeStyle='#fff';ctx.beginPath();ctx.arc(0,0,n+4,0,Math.PI*2);ctx.stroke()}
   ctx.restore()
   if(small)continue
   const {reserve,free,marks}=layout
   const name=short(r.name,6)+(r.state==='select'?' · 选点':'')
   const half=ctx.measureText(name).width/2+8
   reserve(x,y,10,10)
   for(const [u,v] of [[x,y-32],[x,y+32],[x+half+22,y],[x-half-22,y],[x,y-59],[x,y+59]]){
    if(!free(u,v,half,11))continue
    ctx.strokeStyle=r.color;ctx.lineWidth=1
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke()
    ctx.fillStyle='#0b1d28f2'
    ctx.beginPath();ctx.roundRect(u-half,v-11,half*2,22,6);ctx.fill()
    ctx.fillStyle=r.color;ctx.fillText(name,u,v)
    reserve(u,v,half,11)
    marks.push({x:u,y:v,w:half,h:13,peer:r.id})
    break
   }
   marks.push({x,y,w:10,h:10,peer:r.id})
  }
  ctx.restore()
 }
 return {receive,remove,clear,update,labels,map,get pin(){return pin},set pin(id){pin=id}}
}
