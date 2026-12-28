// Initial limits are intentionally conservative. Real frame times, not a GPU
// name or a user agent string, decide whether there is room for more detail.
export const levels=[
 {name:'省电',pixels:480000,dpr:1,shadow:0,water:0,reflection:0,detail:1},
 {name:'流畅',pixels:960000,dpr:1.25,shadow:1024,water:384,reflection:5,detail:1},
 {name:'均衡',pixels:2073600,dpr:1.55,shadow:2048,water:640,reflection:10,detail:2},
 {name:'高清',pixels:3686400,dpr:2,shadow:3072,water:960,reflection:18,detail:2},
 {name:'超清',pixels:8294400,dpr:2.25,shadow:4096,water:1536,reflection:30,detail:3}
]
export class Quality {
 constructor(hardware,limit){
  const cpu=hardware.hardwareConcurrency||4,ram=hardware.deviceMemory||4
  this.max=limit>=4096?4:limit>=2048?2:1
  this.level=Math.min(this.max,cpu<=2||ram<=2?0:cpu<=4||ram<4?1:2)
  this.reset()
  this.cooldown=0
  this.mode='auto'
 }
 get profile(){return levels[this.level]}
 reset(){this.count=0;this.sum=0;this.slow=0;this.fast=0;this.stalls=0}
 select(mode){
  this.mode=mode
  if(mode!=='auto')this.level=Math.max(0,Math.min(this.max,Number(mode)||0))
  this.cooldown=0
  this.reset()
 }
 frame(elapsed){
  if(this.mode!=='auto'||elapsed<=0||elapsed>1)return false
  const dt=Math.min(.1,elapsed)
  this.sum+=dt
  this.cooldown=Math.max(0,this.cooldown-dt)
  this.count++
  if(dt>.04)this.stalls++
  if(this.sum<1)return false
  const mean=this.sum/this.count
  this.slow=mean>1/34||this.stalls/this.count>.22?this.slow+1:0
  this.fast=mean<1/53&&this.stalls<2?this.fast+1:0
  this.stalls=this.count=this.sum=0
  if(this.level>0&&(this.slow>=2||mean>.058)){
   this.level--;this.cooldown=24
  }else if(this.level<this.max&&this.fast>=7&&!this.cooldown){
   this.level++;this.cooldown=12
  }else return false
  this.reset()
  return true
 }
}
