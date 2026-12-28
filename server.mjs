// Optional second-generation relay. GitHub Pages hosts the static client.
// Set PORT, ALLOWED_ORIGINS and APP_KEY on the service. With no PORT, both the
// game and socket are served on loopback for local play and integration tests.
import http from 'node:http'
import {readFile} from 'node:fs/promises'
import {randomBytes,createHmac,timingSafeEqual} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {WebSocketServer,WebSocket} from 'ws'
import {HUB_KEY} from './protocol.js'
import {clean,validCode,validName,Throttle,prohibited} from './community.js'

const staticFiles=new Set(['index.html','flight.css','app.js','network.js','community.js','protocol.js',
 'formation.js','quality.js','multiplayer.js','sounds.js','three.module.js',
 'assets/tex/atlas.avif','assets/tex/ground.avif','assets/tex/home.avif',
 'assets/tex/home-surf.avif','assets/tex/yard.avif'])
const states=new Set(['ground','select','spool','takingoff','flying','returning','landing','crashed'])
const send=(p,msg)=>{if(p.readyState===WebSocket.OPEN)p.send(typeof msg==='string'?msg:JSON.stringify(msg))}
const fail=(p,code,message)=>send(p,{type:'error',code,message})
const summary=r=>({...r.info,count:r.crew.size})
const roster=r=>({memberList:[...r.crew].map(p=>({id:p.id,name:p.name})),members:[...r.crew].map(p=>p.name)})
function broadcast(r,m,except){
 const wire=JSON.stringify(m)
 for(const p of r.crew)if(p!==except)send(p,wire)
}
function unique(r,name){
 let t=name,n=1
 const names=new Set([...r.crew].map(p=>p.name))
 while(names.has(t))t=name.slice(0,10)+'·'+(++n)
 return t
}
export function relayInterval(a,b,count){
 if(!a||!b)return 0
 const sq=(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2
 return sq>10000?490:sq>1600?235:count>10?95:55
}
function pose(d){
 if(!d||!states.has(d.s)||![d.x,d.y,d.z,d.yaw,d.p,d.r,d.t].every(Number.isFinite))return
 if(Math.abs(d.x)>600||Math.abs(d.z)>600||Math.abs(d.y)>200||Math.abs(d.p)>2||Math.abs(d.r)>2)return
 const state={x:d.x,y:d.y,z:d.z,yaw:d.yaw,p:d.p,r:d.r,s:d.s,t:d.t}
 if(Number.isFinite(d.b))state.b=Math.max(0,Math.min(100,Math.round(d.b)))
 if(Number.isFinite(d.g))state.g=Math.max(-90,Math.min(70,d.g))
 if(Array.isArray(d.h)&&d.h.length===4&&d.h.every(n=>Number.isFinite(n)&&Math.abs(n)<5000))state.h=d.h
 return state
}
export function createRelay({origins,key=HUB_KEY,local=false}){
 const rooms=new Map(),attempts=new Map()
 const sockets=new WebSocketServer({noServer:true,perMessageDeflate:false,maxPayload:4096})
 let users=0,nextId=1,refresh
 const snapshot=()=>({type:'rooms',rooms:[...rooms.values()].map(summary),players:users})
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  const file=(req.url||'/').split('?')[0].slice(1)||'index.html'
  if(file==='health'||file==='api/rooms'){
   res.setHeader('Content-Type','application/json')
   const origin=req.headers.origin
   if(file==='api/rooms'){
    if(!origins.includes(origin))return res.writeHead(403).end()
    res.setHeader('Access-Control-Allow-Origin',origin)
    res.setHeader('Vary','Origin')
    return res.end(JSON.stringify(snapshot()))
   }
   return res.end(JSON.stringify({ok:true,v:2,players:users,rooms:rooms.size,clients:sockets.clients.size}))
  }
  if(local&&staticFiles.has(file)){
   try{
    const data=await readFile(new URL(file,import.meta.url))
    res.setHeader('Content-Type',file.endsWith('.avif')?'image/avif':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html; charset=utf-8')
    return res.end(data)
   }catch{return res.writeHead(404).end()}
  }
  if(file==='index.html')return res.end('Hometown flight relay v2')
  res.writeHead(404).end()
 })
 server.on('upgrade',(req,socket,head)=>{
  const origin=req.headers.origin
  // Use Railway's client address for throttling, without treating every
  // player behind the same edge proxy as one client.
  const ip=(process.env.RAILWAY_SERVICE_ID&&req.headers['x-real-ip'])||req.socket.remoteAddress
  if(!origins.includes(origin))return socket.destroy()
  const now=Date.now(),entry=attempts.get(ip)
  if(!entry||now-entry.start>60000)attempts.set(ip,{start:now,n:1})
  else if(++entry.n>80)return socket.destroy()
  sockets.handleUpgrade(req,socket,head,p=>sockets.emit('connection',p,origin))
 })
 // Collapse bursts of joins into one lobby snapshot. No list polling in rooms.
 function changed(){
  if(refresh)return
  refresh=setTimeout(()=>{
   refresh=null
   let data
   for(const p of sockets.clients)if(p.auth&&!p.room)send(p,data??=JSON.stringify(snapshot()))
  },110)
 }
 function leave(p){
  const r=p.room
  if(!r)return
  p.room=null
  p.state=null
  r.crew.delete(p)
  if(!r.crew.size)rooms.delete(r.info.room)
  else{
   if(r.info.owner===p.name)r.info.owner=[...r.crew][0].name
   for(const other of r.crew)other.delivered.delete(p.id)
   broadcast(r,{type:'leave',id:p.id,name:p.name,owner:r.info.owner,...roster(r)})
  }
  p.delivered.clear()
  changed()
 }
 function admit(p,m){
  const code=clean(m.room).toUpperCase(),name=clean(m.name),i=m.info||{}
  if(p.room||!validCode(code)||!validName(name))return fail(p,'invalid','请检查房间号或昵称')
  let r=rooms.get(code)
  if(!r&&m.action==='join')return fail(p,'gone','此房间已关闭')
  if(r&&m.action==='create')return fail(p,'duplicate','房间号已被使用')
  if(!r){
   if(rooms.size>=200)return fail(p,'busy','房间数量已达上限')
   const title=clean(i.title)||name+'的房间',desc=clean(i.desc)
   if(!validName(title,20)||desc.length>60||prohibited(desc))return fail(p,'invalid','请修改房间名或简介')
   const max=[2,4,8,12,16].includes(i.max)?i.max:8
   r={info:{room:code,title,desc,max,realism:i.realism===true,owner:name,createdAt:Date.now()},crew:new Set()}
   rooms.set(code,r)
  }
  if(r.crew.size>=r.info.max)return fail(p,'room_full','房间已满')
  p.name=unique(r,name);p.room=r;r.crew.add(p)
  send(p,{type:'room',...r.info,...roster(r),you:{id:p.id,name:p.name}})
  broadcast(r,{type:'join',name:p.name,id:p.id,...roster(r)},p)
  changed()
 }
 function move(p,m,now){
  // A tab cached before the update has no sender clock. Stamp it on arrival
  // so those pilots remain visible to a new client through the rollout.
  const d=pose(m.data&&m.data.t===undefined?{...m.data,t:now}:m.data)
  if(!d||p.state&&p.state.t>=d.t)return
  const changed=p.state?.s!==d.s
  p.state={...p.state,...d}
  const crew=p.room.crew
  let wire,detail,farWire
  for(const to of crew){
   if(to===p||to.bufferedAmount>8192)continue
   const last=to.delivered.get(p.id)
   const interval=relayInterval(d,to.state,crew.size)
   if(!changed&&last&&now-last.at<interval)continue
   const far=interval>=235,entry=last||{}
   // Far receivers only need navigation. Refresh auxiliary data on re-entry
   // into the near field, even after a dropped or skipped detail packet.
   if(far){
    const {x,y,z,yaw,s,t}=d
    farWire??=JSON.stringify({type:'state',id:p.id,name:p.name,data:{x,y,z,yaw,p:0,r:0,s,t}})
    send(to,farWire)
   }else if(!last||last.far||changed||last.g!==p.state.g||last.b!==p.state.b||now-last.aux>=1000){
    detail??=JSON.stringify({type:'state',id:p.id,name:p.name,data:p.state})
    send(to,detail)
    entry.g=p.state.g;entry.b=p.state.b;entry.aux=now
   }else{
    wire??=JSON.stringify({type:'state',id:p.id,name:p.name,data:d})
    send(to,wire)
   }
   entry.at=now;entry.far=far
   if(!last)to.delivered.set(p.id,entry)
  }
 }
 sockets.on('connection',(p,origin)=>{
  const nonce=randomBytes(16).toString('hex')
  p.id=nextId++;p.auth=false;p.alive=true;p.delivered=new Map()
  const rate=new Throttle()
  let since=Date.now(),tokens=32
  const deadline=setTimeout(()=>p.close(4003,'timeout'),15000)
  send(p,{type:'challenge',nonce,v:2})
  p.on('pong',()=>p.alive=true)
  p.on('error',()=>p.terminate())
  p.on('message',raw=>{
   const now=Date.now()
   tokens=Math.min(32,tokens+(now-since)*.027)
   since=now
   if(tokens<1)return
   tokens--
   let m
   try{m=JSON.parse(raw.toString())}catch{return}
   if(!m||typeof m!=='object')return
   if(!p.auth){
    const proof=Buffer.from(String(m.proof||''))
    const expected=Buffer.from(createHmac('sha256',key).update(nonce+'|'+origin).digest('hex'))
    if(m.type!=='auth'||proof.length!==expected.length||!timingSafeEqual(proof,expected))return p.close(4003,'auth')
    clearTimeout(deadline);p.auth=true;users++
    send(p,{type:'welcome',id:p.id,players:users,v:2});send(p,snapshot());changed()
    return
   }
   if(m.type==='ping'&&Number.isFinite(m.t))send(p,{type:'pong',t:m.t})
   else if(m.type==='list'&&!p.room&&(!p.listAt||now-p.listAt>750)){p.listAt=now;send(p,snapshot())}
   else if(m.type==='join')admit(p,m)
   else if(m.type==='leave'){leave(p);send(p,{type:'left'})}
   else if(p.room&&m.type==='state')move(p,m,now)
   else if(p.room&&m.type==='chat'){
    const t=clean(m.text)
    if(!t||t.length>100||prohibited(t)||!rate.allow(t,now))return fail(p,'moderated','内容不当或发送过快')
    broadcast(p.room,{type:'chat',name:p.name,id:p.id,text:t,t:now})
   }
  })
  p.on('close',()=>{
   clearTimeout(deadline)
   if(p.auth){users--;leave(p);changed()}
  })
 })
 const health=setInterval(()=>{
  for(const p of sockets.clients){
   if(!p.alive)p.terminate()
   else if(p.readyState===WebSocket.OPEN){p.alive=false;p.ping()}
  }
  for(const [ip,t] of attempts)if(Date.now()-t.start>60000)attempts.delete(ip)
 },25000)
 health.unref()
 server.on('close',()=>{clearTimeout(refresh);clearInterval(health);sockets.close()})
 return server
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const local=!process.env.PORT
 const port=Number(process.env.PORT)||3000
 const origins=(process.env.ALLOWED_ORIGINS||(local?'http://127.0.0.1:3000,http://localhost:3000':'https://wuyu2006.github.io')).split(',').map(s=>s.trim()).filter(Boolean)
 createRelay({local,origins,key:process.env.APP_KEY||HUB_KEY}).listen(port,local?'127.0.0.1':'0.0.0.0',
  ()=>console.log(local?'打开 http://127.0.0.1:3000/':'Hometown relay v2 listening on '+port))
}
