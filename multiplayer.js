import {Session,Updates,cleanCode} from './network.js'
import {formation,pilotColor} from './formation.js?v=yard3'
import {clean,validName,validCode,safeText,safeName,prohibited,Throttle} from './community.js'
const $=id=>document.getElementById(id)
const el=(tag,t,cls)=>{
 const node=document.createElement(tag)
 if(t!=null)node.textContent=t
 if(cls)node.className=cls
 return node
}
function icon(name){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use')
 use.setAttribute('href','#i-'+name)
 svg.setAttribute('aria-hidden','true')
 svg.append(use)
 return svg
}
const states={ground:'待起飞',select:'选点中',spool:'起桨中',takingoff:'起飞中',flying:'飞行中',returning:'返航中',landing:'降落中',crashed:'已碰撞'}
const modeName=mode=>mode==null?'模式待同步':mode?'拟真模式':'标准模式'
const rounded=x=>Math.round(x*100)/100
const fine=x=>Math.round(x*1000)/1000
const range=(u,v)=>Math.hypot(u.x-v.x,u.y-v.y,u.z-v.z)
export function installMultiplayer(game){
 const {f,prefs}=game
 const session=new Session(game.url,game.sign,onEvent),s=session.st
 const fleet=formation({...game,session,flash}),updates=new Updates()
 const dialog=$('room'),log=$('chatLog'),labels=$('teamLabels'),previews=$('teamMessages')
 const input=$('chatInput'),code=$('joinCode'),nick=$('playerName')
 const rows=new Map(),sendLimit=new Throttle(),incoming=new Map()
 let unread=0,toastTimer,feedbackTimer,tipTimer,confirmLeave=0
 let autoSite=false,previousRoster='',lastList='',refreshAt=0,lastPeers=0,lastPublish=0,lastAux=0,gimbal=0,battery=100
 let oldState='',lastMode=null
 function feedback(t){
  clearTimeout(feedbackTimer)
  const box=$('roomFeedback')
  box.textContent=t;box.hidden=false
  feedbackTimer=setTimeout(()=>box.hidden=true,2500)
 }
 function hint(t='',type='error'){
  clearTimeout(tipTimer)
  const tip=$('homeTip')
  tip.hidden=!t
  tip.dataset.type=type
  tip.firstElementChild.textContent=t
  $('cancelJoin').hidden=!session.pending
  if(t)tip.scrollIntoView({block:'nearest'})
  if(type==='ok'&&!session.pending)tipTimer=setTimeout(()=>tip.hidden=true,3600)
 }
 function flash(t){
  if(game.inLobby||dialog.open)return
  const box=$('teamToast')
  box.hidden=false;box.textContent=t
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.hidden=true,3600)
 }
 function randomRoom(){
  let next
  do{next=game.randomCode()}while(!validCode(next))
  return next
 }
 function changeForm(create){
  $('createForm').hidden=!create
  $('lobbyActions').hidden=create
  $('lobbyTitle').textContent=create?'创建房间':'联机大厅'
  hint()
  if(create){
   $('crRoom').value=randomRoom()
   $('crReal').checked=game.realism
   if(matchMedia('(hover:hover)').matches)$('crTitle').focus()
  }
 }
 function enter(room,create=false){
  if(session.pending)return
  const name=clean(nick.value)
  if(!validName(name)){nick.focus();hint('昵称限 1–12 字，可用中英文、数字、短横线和下划线，请勿加入广告或不当内容');return}
  let id=room.trim()
  try{if(/^https?:/i.test(id))id=new URL(id).searchParams.get('room')||''}catch{id=''}
  id=cleanCode(id)
  if(!id||create&&!validCode(id)){hint('请输入房间号，创建时请用 4–16 位字母、数字、短横线或下划线');return}
  const opts={room:id,name,create}
  if(create){
   const title=clean($('crTitle').value)||name+'的房间',desc=clean($('crDesc').value)
   if(!validName(title,20)){hint('房间名限 20 字，请使用普通文字和数字，不得含有推广或不当内容');return}
   if(prohibited(desc)||desc.length>60||/^【(标准|拟真)】/.test(desc)){hint('请修改简介，限 60 字，请勿填写联系方式、广告或不当内容');return}
   Object.assign(opts,{title,desc,max:Number($('crMax').value),realism:$('crReal').checked})
  }
  prefs.write('name',name)
  session.join(opts)
 }
 function busy(){
  for(const n of document.querySelectorAll('.pilotField input,#lobbyActions input,#lobbyActions button:not(#roomRefresh):not(.roomItem),#createForm input,#createForm button,#createForm select')){
   n.disabled=session.pending
  }
  $('roomList').inert=session.pending
  if(session.pending)hint('正在连接房间…','ok')
  else hint()
 }
 function list(){
  if(!game.inLobby)return
  const box=$('roomList'),meta=$('roomsMeta')
  const signature=JSON.stringify([s.status,s.listed,s.rooms,s.players,s.legacy])
  if(signature===lastList)return
  lastList=signature
  const scroll=box.scrollTop
  box.replaceChildren()
  meta.textContent=''
  function empty(title,message,retry=false){
   const a=el('div',null,'roomEmpty')
   a.append(icon(retry?'noWifi':'radar'),el('b',title),el('span',message))
   if(retry){
    const btn=el('button','重新连接')
    btn.onclick=()=>session.retry()
    a.append(btn)
   }
   box.append(a)
  }
  if(s.status==='authfail')return empty('暂时无法接入',s.error,true)
  if(s.status==='offline')return empty('连接已断开','正在自动重试，也可以先单机飞行',true)
  if(s.legacy)return empty('服务器暂不提供列表','请使用房间号加入')
  if(!s.listed)return empty('正在获取房间','连接期间可以先填好昵称或创建房间')
  meta.textContent=s.rooms.length+' 间 · '+s.players+' 人在线'
  if(!s.rooms.length)return empty('还没有房间','创建房间，邀请好友一起飞')
  for(const room of s.rooms){
   const item=el('button',null,'roomItem'),body=el('div'),footer=el('footer')
   const full=room.count>=room.max
   item.disabled=full
   const title=el('strong',safeText(room.title||room.room))
   const mode=el('span',modeName(room.realism),room.realism?'realTag':'')
   footer.append(mode,el('span','#'+(validCode(room.room)?room.room:safeText(room.room))))
   body.append(title)
   if(room.desc)body.append(el('small',safeText(room.desc)))
   body.append(footer)
   const count=el('aside',full?'已满':Number(room.count)+' / '+Number(room.max))
   if(!full)count.append(icon('enter'))
   item.append(body,count)
   item.onclick=()=>enter(room.room)
   box.append(item)
  }
  box.scrollTop=scroll
 }
 function status(){
  const ms=s.rtt==null?'':s.rtt+' ms',slow=s.rtt>190||s.jitter>55
  $('srvPill').dataset.state=s.status
  $('srvText').textContent=({online:'已连接',offline:'重连中',authfail:'连接失败'})[s.status]||'连接中'
  $('srvRtt').textContent=ms
  const dock=$('crewDock'),map=$('mapCrew'),n=s.memberList.length
  dock.hidden=game.inLobby
  map.hidden=!s.room
  $('messageChip').hidden=!s.room
  $('roomChipText').textContent=s.room?n+' 人':'返回大厅'
  $('roomChip').title=s.room?'队伍 · P':'返回大厅'
  $('roomChip').firstElementChild.firstElementChild.setAttribute('href',s.room?'#i-crew':'#i-back')
  $('drawerRoomText').textContent=s.room?'联机队伍':'返回大厅'
  const blocked=['blocked','authfail'].includes(s.status)
  const net=session.ready?ms:blocked?'未连接':'重连中'
  $('chipNet').textContent=s.room?net:''
  dock.classList.toggle('slow',!!s.room&&(!session.ready||slow))
  if(!s.room)return
  $('mapCrew').querySelector('span').textContent=(session.ready?'队伍 '+n:net)+(unread?' · '+unread+' 条':'')
  $('roomName').textContent=safeText(s.info.title)
  $('roomDesc').textContent=safeText(s.info.desc)
  $('roomDesc').hidden=!s.info.desc
  $('roomCode').textContent=validCode(s.room)?s.room:safeText(s.room)
  $('roomCount').textContent=n+' / '+s.info.max+' 人'
  $('roomReal').textContent=modeName(session.mode)
  $('roomNet').textContent=net
  $('roomNet').classList.toggle('slow',slow||!session.ready)
  $('roomNotice').hidden=session.ready
  $('roomNotice').firstElementChild.textContent=blocked?s.error:'连接中断，正在重连。仍可继续操控'
  $('unread').hidden=!unread
  $('unread').textContent=unread>99?'99+':unread
  $('showChat').querySelector('span').textContent=unread||''
  for(const b of document.querySelectorAll('#chatPane button'))b.disabled=!session.ready
 }
 function renderMembers(){
  if(!s.room||!dialog.open)return
  const roster=JSON.stringify([s.memberList,s.myId])
  if(previousRoster!==roster){
   previousRoster=roster;rows.clear()
   const ul=$('roomMembers')
   ul.replaceChildren()
   for(const p of s.memberList){
    const key=String(p.id),self=p.id===s.myId,owner=s.info.owner===p.name
    const li=el('li'),name=safeName(p.name),avatar=el('i',Array.from(name)[0]),body=el('div')
    avatar.style.setProperty('--c',pilotColor(key))
    const sub=el('small')
    body.append(el('b',name+(self?' · 我':'')+(owner?' · 房主':'')),sub)
    const button=el('button')
    button.onclick=()=>target(key)
    button.hidden=self
    li.append(avatar,body,button)
    ul.append(li);rows.set(key,{sub,self,button})
   }
  }
  for(const [key,row] of rows){
   const peer=session.remotes.get(key)
   const active=peer&&performance.now()-peer.seen<2600
   const state=row.self?(game.site?'select':game.state):active?peer.state:null
   const meters=active?range(game.site||f,peer.cur):0
   const text=(Object.hasOwn(states,state)?states[state]:session.ready?'同步中':'离线')+(row.self?' · 电量 '+game.battery+'%':active?' · '+(meters<10?meters.toFixed(1):Math.round(meters))+' m'+(peer.battery==null?'':' · '+peer.battery+'%'):'')
   if(row.sub.textContent!==text)row.sub.textContent=text
   if(row.self)continue
   row.button.disabled=!session.ready||!active
   row.button.classList.toggle('selected',fleet.pin===key)
   row.button.textContent=game.ground?'附近起飞':fleet.pin===key?'取消引导':'方向引导'
  }
  $('teamHint').textContent=s.memberList.length<2?'复制链接发给好友，进房后可以在附近选点。':game.ground?'「附近起飞」会在地图上预选一块空地，确认后再起飞。':'方向引导只显示方位，不会接管飞行。'
  $('returnFlight').textContent=game.onMap?'返回地图':'返回飞行'
 }
 function openRoom(chat=false){
  if(!s.room){home();return}
  game.clearInput()
  if(!dialog.open)dialog.showModal()
  status();renderMembers()
  tab(chat)
 }
 function tab(chat){
  $('showChat').setAttribute('aria-pressed',String(chat))
  $('showMembers').setAttribute('aria-pressed',String(!chat))
  $('memberPane').hidden=chat;$('chatPane').hidden=!chat
  if(chat){
   unread=0;status()
   log.scrollTop=log.scrollHeight
   if(matchMedia('(hover:hover)').matches)input.focus()
  }else renderMembers()
 }
 function message({name,text,sys,mine,id}){
  const atEnd=log.scrollHeight-log.scrollTop-log.clientHeight<36
  const show=dialog.open&&!$('chatPane').hidden
  const item=el('div')
  if(sys){item.className='sys';item.textContent=sys}
  else{
   const t=clean(text)
   if(!t||prohibited(t))return
   if(!mine){
    if(!incoming.has(id))incoming.set(id,new Throttle())
    if(!incoming.get(id).allow(t))return
   }
   const display=safeName(name),body=safeText(t)
   item.className='msg'+(mine?' mine':'')
   item.append(el('b',mine?'我':display),el('span',body))
   if(!mine&&!show){
    unread++;status()
    const peer=session.remotes.get(id)
    if(previews.checked){
     if(game.inView&&peer&&!peer.tag.hidden&&peer.dist<18){
      peer.speech.textContent=body
      peer.speech.hidden=false
      peer.preview=display+'  '+body
      peer.until=performance.now()+3700
     }else if(game.onMap){mapMessage(display+' · '+body)}
     else if(dialog.open)feedback(display+' · '+body)
     else flash((peer?.dist>60?'远处 · ':peer?.tag.hidden?'画外 · ':'')+display+'  '+body)
    }
   }
  }
  log.append(item)
  if(log.childElementCount>80)log.firstElementChild.remove()
  if(show&&(atEnd||mine))log.scrollTop=log.scrollHeight
 }
 let mapTimer
 function mapMessage(text){
  const box=$('mapMessage')
  box.hidden=false;box.textContent=text
  clearTimeout(mapTimer);mapTimer=setTimeout(()=>box.hidden=true,3500)
 }
 function send(raw){
  const t=clean(raw)
  if(!t)return false
  if(prohibited(t)||t.length>100){feedback('消息限 100 字，请移除广告、联系方式或不当用语');return false}
  if(!session.ready){feedback('连接中断，消息未发出');return false}
  if(!sendLimit.allow(t)){feedback('发送过快或内容重复，请稍候');return false}
  if(!session.send({type:'chat',text:t})){feedback('未发送，请稍后重试');return false}
  return true
 }
 function share(link){
  const url=new URL(location.href)
  url.search='';url.hash=''
  url.searchParams.set('room',s.room)
  const text=link?url.href:s.room
  const fallback=()=>{
   const field=el('input')
   field.value=text;field.readOnly=true;dialog.append(field);field.select()
   let copied=false
   try{copied=document.execCommand('copy')}catch{}
   if(copied){field.remove();feedback('已复制')}
   else{feedback('长按下方内容即可复制');field.onblur=()=>field.remove()}
  }
  if(!navigator.clipboard)return fallback()
  navigator.clipboard.writeText(text).then(()=>feedback(link?'已复制邀请链接':'已复制房间号'),fallback)
 }
 function refresh(){
  if(Date.now()-refreshAt<850)return
  refreshAt=Date.now()
  if(!session.authed)session.retry()
  else if(session.requestList())$('roomRefresh').animate?.([{transform:'rotate(0)'},{transform:'rotate(360deg)'}],350)
  else session.ping()
 }

 function occupied(){
  return [...session.remotes.values()].filter(p=>!p.stale).map(p=>p.cur)
 }
 function place(peer,automatic=false){
  const anchor=peer.state==='select'||peer.state==='ground'?peer.cur:peer.site||peer.cur
  const index=Math.max(1,s.memberList.findIndex(p=>p.id===s.myId))
  const spot=game.nearSite(anchor,index,occupied().concat(anchor))
  if(!spot)return false
  spot.name=safeName(peer.name).slice(0,6)+'附近'
  if(!automatic)dialog.close()
  autoSite=false
  game.choose(spot)
  fleet.pin=''
  publish(performance.now(),true)
  return true
 }
 function target(id){
  const peer=session.remotes.get(id)
  if(!peer||peer.stale)return
  if(game.ground){
   if(!place(peer)){
    if(dialog.open)feedback('附近没有合适空地，请在地图选点')
    else game.warn('附近没有合适空地')
   }
  }else{
   fleet.pin=fleet.pin===id?'':id
   if(fleet.pin){labels.checked=true;prefs.write('teamLabels',1)}
   const t=fleet.pin?'引导至 '+safeName(peer.name):'已关闭引导'
   if(dialog.open)dialog.close()
   if(game.onMap){mapMessage(t);game.redraw()}else flash(t)
  }
 }
 function confirmSite(){
  if(!s.room||!game.site)return true
  const ownerIndex=s.memberList.findIndex(p=>p.id===s.myId)
  for(const [id,r] of session.remotes){
   if(r.stale||range(game.site,r.cur)>.65)continue
   if(r.state==='select'&&ownerIndex<s.memberList.findIndex(p=>String(p.id)===id))continue
   if(place(r,true))game.warn('已错开队友，请再次确认')
   else game.warn('位置已占用，请重新选点')
   return false
  }
  return true
 }
 function publish(now,force=false){
  if(!session.ready||document.hidden)return
  const a=game.site||f,state=game.site?'select':game.state
  if(!force&&oldState===state&&now-lastPublish<32)return
  lastPublish=now
  if(!force&&s.memberList.length<2)return
  if(force||now-lastAux>330||oldState!==state){
   lastAux=now;gimbal=Math.round(game.tilt);battery=game.battery
  }
  oldState=state
  let nearest=Infinity
  for(const r of session.remotes.values())nearest=Math.min(nearest,range(a,r.cur))
  const site=game.site||game.home
  const packet={x:rounded(a.x),y:rounded(a.y),z:rounded(a.z),yaw:fine(a.yaw),p:fine(f.pitch),r:fine(f.roll),s:state,
   g:gimbal,b:battery,h:[rounded(site.x),rounded(site.y),rounded(site.z),fine(site.yaw)]}
  if(session.mode!=null)packet.m=+session.mode
  updates.publish(session,packet,now,force,nearest)
 }
 function home(force=false){
  if(!force&&game.busy&&!s.room){game.confirmExit(()=>home(true));return}
  if(dialog.open)dialog.close()
  const leaving=s.room
  session.stop()
  fleet.clear();updates.reset()
  log.replaceChildren();rows.clear();incoming.clear()
  previousRoster=lastList=oldState=''
  autoSite=false;unread=0;input.value=''
  for(const id of ['teamToast','mapMessage','roomFeedback'])$(id).hidden=true
  game.returnLobby()
  changeForm(false)
  if(leaving)hint('已退出房间','ok')
  session.open()
 }
 function onEvent(type,data){
  switch(type){
   case 'clear':fleet.clear();updates.reset();break
   case 'pending':busy();break
   case 'status':status();list();renderMembers();break
   case 'rooms':list();break
   case 'rtt':status();break
   case 'room':{
    busy()
    if(!data.reentered){
     changeForm(false)
     code.value=''
     if(new URL(location.href).searchParams.has('room')){
      const url=new URL(location.href)
      url.searchParams.delete('room')
      history.replaceState(null,'',url)
     }
     game.enter()
     autoSite=s.memberList.length>1
    }
    lastMode=session.mode
    game.roomMode(lastMode)
    if(data.reentered)flash('已重新连接队伍')
    status();renderMembers();publish(performance.now(),true)
    break
   }
   case 'mode':
    if(session.mode!==lastMode){lastMode=session.mode;game.roomMode(lastMode);status()}
    break
   case 'members':{
    const who=safeName(data.name)+(data.joined?' 加入了房间':' 离开了房间')
    if(!data.joined){fleet.remove(data.id);incoming.delete(data.id)}
    else publish(performance.now(),true)
    message({sys:who})
    status();renderMembers()
    if(game.onMap)mapMessage(who)
    else if(previews.checked)flash(who)
    break
   }
   case 'state':{
    const fresh=fleet.receive({...data,name:session.remotes.get(data.id)?.name??safeName(data.name)})
    if(fresh){
     const r=session.remotes.get(data.id)
     if(autoSite&&game.ground&&game.onMap&&String(s.memberList[0]?.id)===data.id)place(r,true)
     renderMembers()
    }
    break
   }
   case 'chat':message(data);break
   case 'error':
    if(game.inLobby){busy();hint(safeText(data))}
    else if(dialog.open)feedback(safeText(data))
    else flash(safeText(data))
    break
  }
 }
 function init(){
  const saved=prefs.read('name','')
  nick.value=validName(saved)?saved:'飞友'+Math.floor(Math.random()*900+100)
  nick.onchange=()=>{if(validName(nick.value))prefs.write('name',clean(nick.value))}
  labels.checked=prefs.read('teamLabels','1')==='1'
  previews.checked=prefs.read('teamMessages','1')==='1'
  for(const cb of [labels,previews])cb.onchange=()=>prefs.write(cb.id,+cb.checked)
  $('singleBtn').onclick=()=>{
   session.stop();changeForm(false)
   game.enter();status()
  }
  $('roomRefresh').onclick=$('srvPill').onclick=refresh
  $('createBtn').onclick=()=>changeForm(true)
  $('crCancel').onclick=()=>changeForm(false)
  $('newCode').onclick=()=>$('crRoom').value=randomRoom()
  $('joinForm').onsubmit=e=>{e.preventDefault();enter(code.value)}
  $('createForm').onsubmit=e=>{e.preventDefault();enter($('crRoom').value,true)}
  $('cancelJoin').onclick=()=>{session.cancel();busy();hint('已取消进房','ok')}
  $('roomChip').onclick=$('drawerRoom').onclick=$('mapCrew').onclick=()=>openRoom(false)
  $('messageChip').onclick=()=>openRoom(true)
  $('closeRoom').onclick=$('returnFlight').onclick=()=>dialog.close()
  $('copyRoom').onclick=()=>share(false)
  $('copyLink').onclick=()=>share(true)
  $('retryRoom').onclick=()=>session.retry()
  $('showChat').onclick=()=>tab(true)
  $('showMembers').onclick=()=>tab(false)
  $('chatForm').onsubmit=e=>{e.preventDefault();if(send(input.value))input.value=''}
  $('quickChat').onclick=e=>{if(e.target.tagName==='BUTTON')send(e.target.textContent)}
  dialog.onclose=()=>{
   game.clearInput()
   $('leaveRoom').textContent='退出房间';confirmLeave=0
  }
  dialog.onclick=e=>{if(e.target===dialog&&e.clientX<dialog.getBoundingClientRect().left)dialog.close()}
  $('leaveRoom').onclick=()=>{
   if(!game.busy||Date.now()<confirmLeave){home(true);return}
   confirmLeave=Date.now()+4000
   $('leaveRoom').textContent='确认退出'
   feedback('退出将结束本次飞行，再点一次确认')
   setTimeout(()=>{if(Date.now()>=confirmLeave)$('leaveRoom').textContent='退出房间'},4050)
  }
  addEventListener('keydown',e=>{
   if(!game.inLobby||e.isComposing||e.key!=='Escape')return
   if(session.pending){session.cancel();busy()}
   else if(!$('createForm').hidden)changeForm(false)
  })
  addEventListener('online',()=>session.wake())
  document.addEventListener('visibilitychange',()=>{
   if(!document.hidden&&session.st.status!=='idle'){session.wake();publish(performance.now(),true)}
  })
  const invite=new URL(location.href).searchParams.get('room')
  if(invite){code.value=cleanCode(invite);hint('已填入邀请房间号，确认昵称后点「加入」','ok')}
  game.drawHangar()
  game.start()
  session.open()
 }
 function update(now,dt){
  if(!game.onMap)autoSite=false
  publish(now)
  fleet.update(now,dt,game.drawPlanes)
  if(dialog.open&&now-lastPeers>460){lastPeers=now;renderMembers()}
 }
 return {session,init,home,update,map:fleet.map,labels:(now,w,h)=>fleet.labels(now,w,h,labels.checked&&game.inView&&!dialog.open),
  openRoom,target,manualSite:()=>autoSite=false,confirmSite,launchSite(){autoSite=false;publish(performance.now(),true)}}
}
