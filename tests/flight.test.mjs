import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHmac,createHash} from 'node:crypto'
import {once} from 'node:events'
import {WebSocket} from 'ws'
import {Session,Updates,acceptPose,advancePose,findRoom} from '../network.js'
import {validName,prohibited,Throttle,unpack} from '../community.js'
import {Quality} from '../quality.js'
import {fullDetailRange} from '../formation.js'
import {createRelay,relayInterval} from '../server.mjs'

function pose(x=0,t=0){
 return {x,y:3,z:4,yaw:0,p:0,r:0,g:-35,b:75,t,s:'flying'}
}
test('joining is distinct from creation, and ambiguous codes never match',()=>{
 const rooms=[{room:'ABC'}]
 assert.equal(findRoom(rooms,'abc'),rooms[0])
 assert.equal(findRoom(rooms,'abcd'),undefined)
 assert.equal(findRoom([...rooms,{room:'abc'}],'AbC'),undefined)
 const s=new Session('',null,()=>{})
 s.authed=s.st.listed=true
 s.st.rooms=rooms
 s.join({room:'BAD'})
 assert(!s.pending&&!s.desired)
 s.join({room:'ABC',create:true})
 assert(!s.pending&&!s.desired)
 assert.equal(unpack({desc:'【拟真】集合'}).realism,true)
 assert.equal(unpack({desc:'【标准】集合'}).desc,'集合')
 assert.equal(unpack({realism:false,desc:'【拟真】'}).realism,false)
})
test('stale sockets and late confirmations cannot move solo play into a room',()=>{
 const s=new Session('',null,()=>{})
 s.stop()
 s.handle({type:'room',room:'late'})
 assert.equal(s.st.room,null)
 assert.equal(s.ready,false)
})
test('near, distant, stationary and congested paths have distinct packet budgets',()=>{
 const u=new Updates()
 let sends=0,detail=0
 const room={ready:true,st:{memberList:[1,2],rtt:70,jitter:6},socket:{bufferedAmount:0},
  send(msg){sends++;if('g' in msg.data)detail++;return true}}
 function run(distance,moving=true){
  u.reset();sends=detail=0
  for(let t=0;t<10000;t+=10)u.publish(room,pose(moving?t/100:0,t),t,false,distance)
  return sends
 }
 assert.equal(run(2,false),10)
 assert.equal(run(150),20)
 assert.equal(run(50),40)
 assert(run(2)>=120)
 assert(detail<=10)
 room.st.rtt=600
 assert(run(2)<70)
 room.st.memberList=[1]
 assert.equal(run(0),0)
 room.st.memberList=[1,2]
 room.socket.bufferedAmount=9000
 assert.equal(run(2),0)
 assert(relayInterval(pose(),pose(130),4)>relayInterval(pose(),pose(42),4))
})
test('burst jitter, stale packets, wraparound, prolonged stalls and relocation',()=>{
 const r={}
 assert(acceptPose(r,{...pose(0,0),yaw:3.13},100))
 assert(acceptPose(r,{...pose(.8,100),yaw:-3.13},320))
 assert(!acceptPose(r,pose(-50,50),340))
 assert(!acceptPose(r,pose(Infinity,300),350))
 for(let t=320;t<2000;t+=16)advancePose(r,t,.016)
 assert(r.cur.x>=.8&&r.cur.x<2)
 assert(Math.abs(r.cur.yaw)>3)
 assert(acceptPose(r,pose(120,400),2100))
 assert.equal(r.cur.x,120)
})
test('nearby aircraft stay detailed at 1x and 2x with a margin on exit',()=>{
 for(const [level,expected] of [[0,4.5],[1,7.8],[2,7.8],[3,7.8],[4,7.8]]){
  for(const zoom of [1,2]){
   assert.equal(fullDetailRange(level,zoom),expected*zoom)
   assert(fullDetailRange(level,zoom,true)>expected*zoom)
  }
 }
})
test('frame time adaptation with cooldown and manual override',()=>{
 const q=new Quality({hardwareConcurrency:2,deviceMemory:2},4096)
 assert.equal(q.level,0)
 for(let i=0;i<4400;i++)q.frame(1/70)
 assert.equal(q.level,4)
 for(let i=0;i<110;i++)q.frame(.07)
 assert.equal(q.level,0)
 q.select('3')
 for(let i=0;i<100;i++)q.frame(.09)
 assert.equal(q.level,3)
})
test('identity and chat filter on both sides of the relay',()=>{
 for(const t of ['加 微 信 １２３','www.example.com','短链.xyz','联系我','刷单','1 2 3 4 5 6 7 8','傻\u200b逼'])assert(prohibited(t),t)
 assert(!validName('<a>'))
 assert(!validName('一二三四五六七八九十一二三'))
 assert(validName('村口飞友-02'))
 assert(!prohibited('在竹林人家等我，飞到 20 米'))
 const r=new Throttle()
 assert(r.allow('hello',1))
 assert(!r.allow('hello',1000))
 assert(!r.allow('world',400))
 assert(r.allow('world',3000))
})
test('village uses the original five textures, including the transparent courtyard surface',async()=>{
 const textures={
  atlas:'32ba3cada23c3051fcd9142497535383c36f02b4f455e40d2461cc7f58838653',
  ground:'60abdf167a40667374f23eba8583ad5e5d240748c5e50fad9844d9f3db69e688',
  'home-surf':'45ae6ba568962e31e84f45173a8ae2d21877fa4c28f9b857727eeff346296a9d',
  home:'5712f97c1190f3d954f87f21a5796514c88685133f27d1964c40001528e5f7e5',
  yard:'998d221466cf963565ece8a58050a1622b48cbf1b56e2f41c991857a60b235c5'
 }
 const src=await readFile(new URL('../app.js',import.meta.url),'utf8')
 for(const [name,digest] of Object.entries(textures)){
  const path='assets/tex/'+name+'.avif'
  const file=await readFile(new URL('../'+path,import.meta.url))
  assert.equal(createHash('sha256').update(file).digest('hex'),digest,name)
  assert(src.includes(path))
 }
 assert.match(src,/mat\('yard',yard,\{[^}]*transparent:true[^}]*side:T\.FrontSide/)
})
test('multiplayer uses no additional images or measuring overlay',async()=>{
 const src=(await Promise.all(['app.js','index.html','flight.css','multiplayer.js','formation.js'].map(p=>readFile(new URL('../'+p,import.meta.url),'utf8')))).join('\n')
 const ui=src.replaceAll(/\.\/assets\/tex\/(?:atlas|ground|home-surf|home|yard)\.avif/g,'')
 assert(!/data:image|\.avif|\.png|\.jpg|\.webp|<img\b|mapScale|remoteBeam|\u5927\u7586|\b\x44\x4a\x49\b/i.test(ui))
})
test('relay confirms membership, validates modes, delivers chat and enforces capacity',{timeout:8000},async t=>{
 const origin='http://127.0.0.1',key='local-test'
 const server=createRelay({origins:[origin],key})
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const sockets=[]
 t.after(()=>{for(const s of sockets)s.terminate();server.close()})
 function client(){
  const ws=new WebSocket('ws://127.0.0.1:'+server.address().port,{origin})
  sockets.push(ws)
  const waiting=[],messages=[]
  function send(m){ws.send(JSON.stringify(m))}
  ws.on('message',raw=>{
   const m=JSON.parse(raw.toString())
   if(m.type==='challenge'){
    send({type:'auth',proof:createHmac('sha256',key).update(m.nonce+'|'+origin).digest('hex')})
    return
   }
   const i=waiting.findIndex(w=>w.type===m.type)
   if(i<0)messages.push(m)
   else waiting.splice(i,1)[0].resolve(m)
  })
  function read(type){
   const i=messages.findIndex(m=>m.type===type)
   if(i>=0)return Promise.resolve(messages.splice(i,1)[0])
   return new Promise(resolve=>waiting.push({type,resolve}))
  }
  return {send,read,ws}
 }
 const a=client(),b=client(),c=client()
 for(const p of [a,b,c])assert.equal((await p.read('welcome')).v,2)
 const join={type:'join',room:'TEAM02',name:'蓝天',action:'join'}
 b.send(join)
 assert.equal((await b.read('error')).code,'gone')
 a.send({...join,action:'create',info:{max:2,title:'小院',realism:true}})
 assert((await a.read('room')).realism)
 b.send(join)
 assert.equal((await b.read('room')).you.name,'蓝天·2')
 assert.equal((await a.read('join')).members.length,2)
 c.send(join)
 assert.equal((await c.read('error')).code,'room_full')
 b.send({type:'chat',text:'加微信'})
 assert.equal((await b.read('error')).code,'moderated')
 b.send({type:'chat',text:'收到'})
 assert.equal((await a.read('chat')).text,'收到')
 a.send({type:'state',data:pose()})
 assert.equal((await b.read('state')).data.g,-35)
 b.send({type:'state',data:{x:3,y:2,z:5,yaw:0,p:0,r:0,s:'flying'}})
 assert(Number.isFinite((await a.read('state')).data.t))
 a.ws.close()
 assert.equal((await b.read('leave')).owner,'蓝天·2')
})
