// Shared by the browser and the optional relay. Never create markup from text.
export function clean(value){
 return String(value??'').normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu,'').replace(/\s+/g,' ').trim()
}
const abuse=/傻[逼比屄]|操你|草你|[你尼]妈死|去死|妈的|他妈|贱人|煞笔|脑残|狗日|鸡巴|色情|裸聊|约炮|黄片|赌博|博彩|代开票|毒品|fuck|shit|bitch|nmsl|cnm|tmd/i
const ad=/https?|www|二维码|[微薇威]信|加[微薇威我群qv]|扫码|[扣抠]扣|企鹅群|q群|qq群|vx号|引流|返利|刷单|代练|出号|收号|网赚|兼职|代购|优惠券|低价|赚钱|私聊|联系我|免费领|出售|加好友|[0-9]{6,}/i
export function prohibited(t){
 const s=clean(t).toLowerCase()
 const flat=s.replace(/[^\p{L}\p{N}]/gu,'')
 return ad.test(flat)||abuse.test(flat)||/[@＠]|[\p{L}\d-]\s*[.。]\s*(?:[a-z]{2,10}\b|中国|公司|网络)|(?:qq|v信|vx|tg)\W*\d/iu.test(s)
  ||/(?:qq|微信号|加v|加q|vx|企鹅号|群号|网址|代充|淘宝|优惠码|代刷|代发|私信我|现金红包|引流|扫码|一手货源|付费|博彩|色情|裸照|强奸|卖淫|找小姐|约炮|死全家|狗杂种|傻x|sb(?:$|\d)|mmp)/i.test(flat)
}
export function validName(t,max=12){
 const s=clean(t)
 return !!s&&s.length<=max&&/^[\p{L}\p{N}][\p{L}\p{N}_ ·-]*$/u.test(s)&&!prohibited(s)
}
export const safeName=t=>validName(t,24)?clean(t):'飞友'
export const safeText=t=>prohibited(t)?'内容已屏蔽':clean(t).slice(0,120)
export const validCode=t=>/^[A-Za-z0-9_-]{4,16}$/.test(t)&&!prohibited(t.replace(/[0-9]/g,''))&&!/\d{7}/.test(t)
// The public v1 relay ignores the realism field. Preserve the mode in a
// human-readable prefix for its room list, even before a player joins.
export function unpack(room){
 const match=/^【(拟真|标准)】/.exec(room.desc||'')
 return {...room,desc:match?room.desc.slice(match[0].length):room.desc||'',
  realism:typeof room.realism==='boolean'?room.realism:match?match[1]==='拟真':undefined}
}
export class Throttle {
 constructor(){this.times=[];this.previous='';this.last=0}
 allow(t,now=Date.now()){
  this.times=this.times.filter(at=>now-at<10000)
  if(this.times.length>=6||this.times.length&&now-this.last<650||this.previous===t&&now-this.last<4000)return false
  this.last=now;this.previous=t;this.times.push(now)
  return true
 }
}
