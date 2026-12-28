// Loopback only. Compare fan-out for 16 moving pilots in three groups.
import {createRelay} from './server.mjs'
import {once} from 'node:events'
import {createHmac} from 'node:crypto'
import {WebSocket} from 'ws'
import {strict as assert} from 'node:assert'
import {setTimeout as sleep} from 'node:timers/promises'
const origin='http://127.0.0.1',key='many'
const server=createRelay({key,origins:[origin]})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const crew=[],xs=[0,1,2,3,4,5,6,7,62,63,64,65,170,171,172,173]
async function join(i){
 const ws=new WebSocket('ws://127.0.0.1:'+server.address().port,{origin})
 ws.sendJSON=obj=>ws.send(JSON.stringify(obj))
 crew.push(ws)
 ws.counts=[0,0,0]
 ws.bytes=0
 ws.on('message',raw=>{
  const m=JSON.parse(raw.toString())
  if (m.type==='challenge')ws.sendJSON({type:'auth',proof:createHmac('sha256',key).update(m.nonce+'|'+origin).digest('hex')})
  if (m.type==='welcome')ws.sendJSON({type:'join',room:'TEST',name:'飞友'+i,action:i?'join':'create',info:{max:16}})
  if (m.type==='room')ws.emit('admitted')
  if (m.type==='error')throw Error(m.message)
  if (m.type==='state'){
   const d=Math.abs(m.data.x-xs[i])
   ws.counts[d>100?2:d>40?1:0]++
   ws.bytes+=raw.length
  }
  if (m.type==='chat')ws.chat=Date.now()
 })
 await once(ws,'admitted')
}
try{
 for(let i=0;i<16;i++)await join(i)
 let sent=0
 for(let k=0;k<100;k++){
  for(const [i,s] of crew.entries()){
   s.sendJSON({type:'state',data:{x:xs[i],z:k*.04,y:4,p:.02,r:0,yaw:.02,s:'flying',b:90,g:-10,t:k*80}})
   sent++
  }
  if(k===48)crew[0].sendJSON({type:'chat',text:'一起去竹林'})
  await sleep(80)
 }
 const received=crew.reduce((s,p)=>s+p.counts.reduce((a,b)=>a+b,0),0)
 console.log({sent,unlimited:sent*15,received,saved:(100-received/(sent*15)*100).toFixed(1)+'%',first:crew[0].counts,chat:crew.filter(p=>p.chat).length})
 assert(crew.every(p=>p.chat))
 assert(received<sent*11)
 assert(crew[0].counts[0]/7>crew[0].counts[1]/4)
 assert(crew[0].counts[1]>crew[0].counts[2])
}finally{for(const p of crew)p.terminate();server.close()}
