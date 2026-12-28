// One socket owns one admission attempt. Never send telemetry on a lobby
// socket or a reconnected socket before the server confirms the room.
import {unpack} from './community.js'
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
export const cleanCode=value=>String(value??'').trim().replace(/\s+/g,' ').slice(0,32)
export function findRoom(rooms,code){
 const exact=rooms.find(r=>r.room===code)
 if(exact)return exact
 const matches=rooms.filter(r=>r.room.toLowerCase()===code.toLowerCase())
 return matches.length===1?matches[0]:undefined
}
export class Session {
 constructor(url,sign,emit){
  this.url=url
  this.sign=sign
  this.emit=emit
  this.st={status:'idle',players:0,rooms:[],listed:false,info:null,room:null,
   memberList:[],myName:'',myId:null,rtt:null,jitter:0,legacy:false,error:'',chat:[]}
  this.socket=null
  this.authed=this.ready=this.pending=false
  this.retries=0
  this.desired=null
  this.remotes=new Map()
 }
 send(msg){
  if(this.socket?.readyState!==1)return false
  try{this.socket.send(JSON.stringify(msg));return true}catch{return false}
 }
 status(name,error=''){
  this.st.status=name
  this.st.error=error
  this.emit('status')
 }
 closeSocket(){
  clearTimeout(this.retryTimer)
  clearTimeout(this.watch)
  clearInterval(this.timer)
  this.ready=this.authed=false
  const old=this.socket
  this.socket=null
  try{old?.close()}catch{}
 }
 open(){
  if(this.socket)return
  this.closeSocket()
  Object.assign(this.st,{listed:false,legacy:false,rtt:null,jitter:0})
  this.challenge=false
  this.status('connecting')
  let ws
  try{ws=new WebSocket(this.url)}catch{this.disconnected();return}
  this.socket=ws
  this.watch=setTimeout(()=>this.disconnected(),15000)
  ws.onmessage=event=>{
   if(this.socket!==ws)return
   let m
   try{m=JSON.parse(event.data)}catch{return}
   if(m&&typeof m==='object')this.handle(m,ws)
  }
  ws.onclose=event=>{
   if(this.socket===ws)this.disconnected(event.code===4003?'服务器拒绝连接，请从游戏正式地址进入':'')
  }
 }
 disconnected(reason=''){
  this.closeSocket()
  this.emit('clear')
  this.st.rtt=null
  if(reason){
   this.abort(reason)
   this.status('authfail',reason)
   return
  }
  this.status('offline')
  const delay=Math.min(9000,700*2**Math.min(4,this.retries++))+Math.random()*260
  this.retryTimer=setTimeout(()=>this.open(),delay)
 }
 retry(){
  this.retries=0
  this.closeSocket()
  this.open()
 }
 abort(reason){
  if(this.pending){
   this.pending=false
   this.desired=null
   clearTimeout(this.admission)
  }
  this.emit('error',reason)
 }
 cancel(){
  this.stop()
  this.open()
 }
 stop(){
  clearTimeout(this.admission)
  if(this.ready&&!this.st.legacy)this.send({type:'leave'})
  this.closeSocket()
  this.emit('clear')
  this.retries=0
  this.desired=null
  this.pending=false
  Object.assign(this.st,{room:null,info:null,memberList:[],rooms:[],listed:false,chat:[],rtt:null,myId:null})
  this.status('idle')
 }
 ping(){
  this.lastPing=Date.now()
  this.send({type:'ping',t:this.lastPing})
 }
 wake(){
  if(this.st.status==='idle')return
  if(this.authed&&Date.now()-this.lastPong<14000)this.ping()
  else if(this.st.status!=='connecting')this.retry()
 }
 requestList(){
  if(this.authed&&!this.st.room&&!this.st.legacy)return this.send({type:'list'})
  return false
 }
 join(opts){
  if(this.pending||this.st.room)return
  this.pending=true
  this.desired={...opts,room:cleanCode(opts.room)}
  this.emit('pending')
  this.admission=setTimeout(()=>{
   this.cancel()
   this.emit('error','进房超时，已取消。请检查网络后重试')
  },18000)
  if(!this.authed){
   if(!this.socket)this.retry()
  }else if(this.st.listed||this.st.legacy)this.admit()
  else this.requestList()
 }
 admit(){
  const d=this.desired,s=this.st
  if(!d||!this.authed||this.admitting)return
  if(!s.legacy&&!s.room){
   const r=findRoom(s.rooms,d.room)
   if(!d.create&&!r)return this.abort('未找到这个房间，请核对房间号')
   if(d.create&&r)return this.abort('这个房间号已有人使用，请换一个')
   if(r&&r.count>=r.max)return this.abort('房间已满，请选择其他房间')
   if(r)Object.assign(d,{room:r.room,title:r.title,desc:r.desc,max:r.max,realism:r.realism})
  }
  this.admitting=true
  if(this.v2)d.room=d.room.toUpperCase()
  clearTimeout(this.watch)
  this.watch=setTimeout(()=>this.disconnected(),9000)
  const mode=this.v2?'':d.realism?'【拟真】':'【标准】'
  if(!this.send({type:'join',room:d.room,name:d.name,action:s.room?'resume':d.create?'create':'join',info:{
   title:d.title||d.room,desc:mode+(d.desc||''),max:d.max||8,realism:!!d.realism
  }}))this.disconnected()
 }
 members(m){
  const s=this.st
  if(Array.isArray(m.memberList))s.memberList=m.memberList.filter(p=>p&&typeof p.name==='string').slice(0,24)
  else if(Array.isArray(m.members))s.memberList=m.members.map(name=>({name,id:name===s.myName?s.myId:name}))
  else if(m.type==='leave')s.memberList=s.memberList.filter(p=>p.id!==m.id&&p.name!==m.name)
  if(!s.memberList.some(p=>p.id===s.myId))s.memberList.push({id:s.myId,name:s.myName})
 }
 get mode(){
  const mode=this.st.info?.realism
  return typeof mode==='boolean'?mode:null
 }
 handle(m,ws){
  const s=this.st
  if(m.type==='challenge'&&!this.challenge&&!this.authed){
   this.challenge=true
   this.sign(m.nonce).then(proof=>{
    if(this.socket===ws)this.send({type:'auth',proof})
   }).catch(()=>{if(this.socket===ws)this.disconnected('握手失败，请通过 HTTPS 或本机地址打开游戏')})
   return
  }
  if(m.type==='welcome'&&!this.authed){
   clearTimeout(this.watch)
   this.authed=true
   this.admitting=false
   this.retries=0
   s.legacy=!this.challenge
   this.v2=m.v>=2
   s.myId=m.id??m.name
   s.players=Number(m.players)||0
   this.lastPong=Date.now()
   this.status(s.room?'recovering':'online')
   this.ping()
   this.timer=setInterval(()=>{
    if(Date.now()-this.lastPong>14000){this.disconnected();return}
    this.ping()
   },3500)
   // New servers push an initial snapshot and every membership change.
   if(s.room||s.legacy)this.admit()
   else this.watch=setTimeout(()=>{if(!s.listed)this.requestList()},1400)
   return
  }
  if(!this.authed)return
  if(m.type==='pong'){
   const now=Date.now(),ms=now-Number(m.t)
   if(!Number.isFinite(ms)||ms<0||ms>30000)return
   this.lastPong=now
   s.jitter=s.rtt===null?0:.7*s.jitter+.3*Math.abs(ms-s.rtt)
   s.rtt=s.rtt===null?ms:Math.round(.6*s.rtt+.4*ms)
   this.emit('rtt')
   return
  }
  if(m.type==='rooms'&&!s.room&&Array.isArray(m.rooms)){
   s.rooms=m.rooms.filter(r=>typeof r?.room==='string').map(unpack)
   s.players=Number(m.players)||0
   s.listed=true
   this.emit('rooms')
   if(this.pending)this.admit()
   return
  }
  if(m.type==='error'){
   if(this.admitting){
    clearTimeout(this.watch)
    this.admitting=false
    if(s.room){
     this.closeSocket()
     this.status('blocked',m.message||'无法重新进入房间')
    }
   }
   this.abort(m.message||'操作未完成，请重试')
   return
  }
  if(m.type==='room'&&this.admitting&&this.desired&&m.room===this.desired.room){
   const d=this.desired,previous=s.room
   m=unpack(m)
   clearTimeout(this.admission)
   clearTimeout(this.watch)
   this.pending=this.admitting=false
   s.myId=m.you?.id??s.myId
   s.myName=m.you?.name||d.name
   s.room=m.room
   s.info={room:m.room,title:m.title||d.title||m.room,desc:m.desc||d.desc||'',
    max:Number(m.max)||d.max||8,owner:m.owner||'',createdAt:Number(m.createdAt)||0,
    realism:typeof m.realism==='boolean'?m.realism:d.realism}
   this.members(m)
   this.desired={...d,...s.info,name:s.myName}
   this.ready=true
   this.status('online')
   this.emit('room',{reentered:!!previous})
   return
  }
  if(!this.ready)return
  const id=String(m.id??m.name??'')
  const mine=m.id!=null?m.id===s.myId:m.name===s.myName
  if(m.type==='state'&&!mine&&id&&m.data){
   if(this.mode===null&&(m.data.m===1||m.data.m===0)){
    // Some deployed relays omit room settings but relay state unchanged.
    // Accept the owner's mode, or the oldest remaining pilot's after a handoff.
    const source=s.memberList.find(p=>p.name===s.info.owner)||s.memberList[0]
    if(String(source?.id)===id||source?.name===m.name){
     this.desired.realism=s.info.realism=!!m.data.m
     this.emit('mode')
    }
   }
   this.emit('state',{id,name:m.name,data:m.data})
  }else if(m.type==='join'||m.type==='leave'){
   if(typeof m.owner==='string')s.info.owner=m.owner
   this.members(m)
   this.emit('members',{id,joined:m.type==='join',name:m.name})
  }else if(m.type==='chat'&&typeof m.text==='string'){
   this.emit('chat',{mine,name:m.name||'队友',text:m.text.slice(0,500),id})
  }
 }
}

// The movement clock is local to each sender. Only differences are compared.
// Allow a small amount of prediction between samples, then hold until fresh
// data arrives. Jump directly to a new launch site rather than flying through it.
const axes=['x','y','z','yaw','p','r']
const angle=x=>Math.atan2(Math.sin(x),Math.cos(x))
export function acceptPose(r,d,now){
 if(!d||![d.x,d.y,d.z].every(v=>Number.isFinite(v)&&Math.abs(v)<5000))return false
 const t=Number.isFinite(d.t)?d.t:now
 const prev=r.goal,elapsed=t-r.t
 if(prev&&elapsed<=0&&Number.isFinite(d.t))return false
 const goal={x:d.x,y:d.y,z:d.z,yaw:+d.yaw||0,p:+d.p||0,r:+d.r||0}
 if(!axes.every(k=>Number.isFinite(goal[k])))return false
 const state=typeof d.s==='string'?d.s:'ground'
 const jump=!prev||elapsed>1550||now-r.seen>1800||
  Math.hypot(goal.x-prev.x,goal.y-prev.y,goal.z-prev.z)>Math.max(.75,elapsed*.031)||
  (state==='ground'&&r.state==='select')
 if(jump){
  r.cur={...goal}
  r.velocity={x:0,y:0,z:0,yaw:0}
  r.lag=0
 }else{
  const interval=clamp(elapsed,25,500)
  // A burst after a stall consumes only existing prediction, never adds a queue.
  r.lag=clamp((r.lag||0)+now-r.seen-elapsed,0,125)
  for(const k of ['x','y','z','yaw']){
   const diff=k==='yaw'?angle(goal[k]-prev[k]):goal[k]-prev[k]
   const limit=k==='yaw'?.007:.024
   r.velocity[k]=elapsed>440||elapsed<15||state==='crashed'||state==='select'?0:clamp(diff/interval,-limit,limit)
  }
 }
 r.state=state
 r.t=t
 r.seen=now
 r.goal=goal
 return true
}
export function advancePose(r,now,dt){
 const age=clamp(now-r.seen+(r.lag||0),0,135)
 const blend=1-Math.exp(-dt*22)
 for(const k of axes){
  const delta=r.goal[k]+(r.velocity[k]||0)*age-r.cur[k]
  r.cur[k]+=(k==='yaw'?angle(delta):delta)*blend
 }
}
export function sendInterval(count,rtt,jitter){
 if(count>=12||rtt>360||jitter>115)return 150
 if(count>=7||rtt>190||jitter>55)return 110
 return 75
}
export class Updates {
 reset(){this.last=null;this.sent=-Infinity}
 publish(room,pose,now,force=false,nearest=0){
  if(!room.ready||room.socket.bufferedAmount>2048)return false
  const s=room.st,elapsed=now-this.sent
  if(!force&&s.memberList.length<2)return false
  if(!force&&this.last&&this.last.s===pose.s&&this.last.m===pose.m){
   const period=nearest>100?500:nearest>40?250:sendInterval(s.memberList.length,s.rtt,s.jitter)
   if(elapsed<period)return false
   if(elapsed<1000&&axes.every(k=>this.last[k]===pose[k])&&pose.b===this.last.b&&pose.g===this.last.g)return false
  }
  pose.t=Math.max(Math.round(now),1+(this.last?.t||0))
  const packet={...pose}
  if(force||!this.last||this.last.s!==pose.s||now-this.detailAt>=1000||pose.g!==this.last.g||pose.b!==this.last.b){
   this.detailAt=now
  }else{delete packet.b;delete packet.g;delete packet.h;delete packet.m}
  if(!room.send({type:'state',data:packet}))return false
  this.last=pose
  this.sent=now
  return true
 }
}
