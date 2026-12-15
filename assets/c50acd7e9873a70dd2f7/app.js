
'use strict';
// Browser-only host for the shared snapshot format. This is not a user account.
// The application key is independent of versioned asset paths and deployment SHA.
function webProgressHost(){
 const prefix='time-capsule-arcade:web:';
 const store=window.localStorage;
 let previous;
 return {
  getStorage({key}){
   previous=store.getItem(prefix+key);
   // A missing key is new; a malformed value must never silently reset progress.
   if(previous==='')throw Error('empty save');
   return {data:previous};
  },
  setStorage({key,data}){
   const name=prefix+key;
   if(store.getItem(name)!==previous)throw Error('web conflict');
   store.setItem(name,data);
   if(store.getItem(name)!==data)throw Error('web conflict');
   previous=data;
   return {errMsg:'setStorage:ok'};
  }
 };
}

const SAVE_KEY='time_capsule_progress_v2';
let welcomePending=false, coinFxTimer=null, lastRewardPrompt='';
const xhsWelcome=!!document.querySelector('body.xhs-host');
let storageReady=false, storageAdapter=null, writeQueue=Promise.resolve(), queuedVersion=0;
function dayKey(now){
 return new Date((now===undefined?Date.now():now)+8*60*60*1000).toISOString().slice(0,10);
}

// Time comes from the device. Count checkpoints, not timer callbacks; background
// and closed time count too. A clock rollback never reopens a previous day.
const minute=60000;
function refreshDay(){state.daily=state.lastDaily===dayKey();}
function legacyCheckpoints(elapsed){return elapsed<1?0:elapsed<6?1:elapsed<31?2:3+Math.floor((elapsed-31)/60);}
function checkpoints(elapsed){return elapsed<3?0:elapsed<10?1:elapsed<20?2:3+Math.floor(elapsed/60);}
function checkpointTime(start,due){return start+(due<3?[3,10,20][due]:60*(due-2))*minute;}
function usedDaily(){return state.dailyPaid+state.starterAdvance;}
function nextDaily(due){return checkpointTime(state.signedAt,Math.max(due,Math.floor(usedDaily()/10)));}
function dailyOffer(now=Date.now()){
 const today=dayKey(now);
 if(state.lastDaily>today)return {amount:0,label:'请校时'};
 if(state.lastDaily!==today)return {amount:20,label:'签到',sign:true};
 const elapsed=(now-state.signedAt)/minute;
 const due=checkpoints(elapsed);
 if(elapsed<0||due<state.claimed)return {amount:0,label:'请校时'};
 const amount=Math.max(0,due*10-usedDaily());
 if(amount)return {amount,due,label:'领币'};
 const next=nextDaily(due);
 if(next===null||dayKey(next)!==today)return {amount:0,label:'明日签到'};
 const seconds=Math.ceil((next-now)/1000);
 return {amount:0,label:Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')};
}
function dailyDisplay(){
 refreshDay();
 const offer=dailyOffer(),btn=byId('daily');
 const label=storageReady?offer.label:'读取中';
 if(btn.textContent!==label)btn.textContent=label;
 btn.disabled=!storageReady||!offer.amount||state.spinning||state.revealPending;
}
function sign(now){
 state.lastDaily=dayKey(now);state.signedAt=now;state.claimed=0;
 state.dailyPaid=state.starterAdvance=state.starterFace=0;
}
function claimDaily(){
 if(!storageReady||fastActive||state.spinning||state.revealPending)return;
 const now=Date.now(),offer=dailyOffer(now);
 if(!offer.amount){dailyDisplay();return;}
 if(offer.sign){sign(now);welcomePending=false;}
 else{state.claimed=offer.due;state.dailyPaid+=offer.amount;}
 state.g+=offer.amount;
 if(xhsWelcome&&byId('welcomeCoins').open)byId('welcomeCoins').close();
 byId('status').textContent=(offer.sign?'今日签到':'计时奖励')+' · 通用币 +'+offer.amount;
 render();saveProgress();
 showCoinDrop('通用币 +'+offer.amount,rewardTimeText(now,nextDaily(state.claimed)));
}
function rewardTimeText(now,next){
 if(next===null||dayKey(next)!==dayKey(now))return '下次：明日 00:00 签到';
 const time=new Date(next+8*60*minute).toISOString().slice(11,19);
 return '下次：'+time+'（北京时间）';
}
function promptCoinReward(manual=false){
 if(!xhsWelcome||!storageReady||fastActive||document.hidden||state.spinning||state.revealPending||
    byId('detail').open||byId('themePicker').open)return false;
 const now=Date.now(),offer=dailyOffer(now),dialog=byId('welcomeCoins');
 if(!offer.amount||typeof dialog.showModal!=='function')return false;
 const key=offer.sign?'sign:'+dayKey(now):state.lastDaily+':'+offer.due;
 if(!manual&&lastRewardPrompt===key)return true;
 const first=offer.sign&&welcomePending;
 byId('welcomeHeading').textContent=first?'初次见面，送你 20 枚币':offer.sign?'今日签到':'扭蛋币可以领了';
 byId('welcomeExplain').textContent=first?'领了币，去扭蛋机带走你的第一位古人。':
   offer.sign?'签到领取 20 枚通用币。':'等待结束，'+offer.amount+' 枚通用币等你领取。';
 byId('welcomeNext').textContent=offer.sign?
   (dayKey(now+3*minute)!==dayKey(now)?'下次：明日 00:00 签到':'签到后 3 分钟可再领币。'):
   rewardTimeText(now,checkpointTime(state.signedAt,offer.due));
 byId('welcomeClaim').textContent=(offer.sign?'签到领取 ':'领取 ')+offer.amount+' 枚';
 try{
  if(!dialog.open)dialog.showModal();
  lastRewardPrompt=key;
  return true;
 }catch(_){return false;} // The visible daily button can fall back to direct claim.
}
function rewardTick(){dailyDisplay();promptCoinReward();}
function showCoinDrop(label,next){
 if(!xhsWelcome)return;
 const effect=byId('coinDrop'),box=byId('total').getBoundingClientRect();
 clearTimeout(coinFxTimer);
 effect.hidden=true;
 const x=box.left+box.width/2, y=box.top+box.height/2;
 effect.style.setProperty('--coin-x',x+'px');
 effect.style.setProperty('--coin-y',y+'px');
 byId('coinDropLabel').textContent=label+' · 已入袋';
 byId('coinDropNext').textContent=next||'';
 // Restart presentation on the next reward without delaying its ledger write.
 void effect.offsetWidth;
 effect.hidden=false;
 coinFxTimer=setTimeout(()=>{effect.hidden=true;},next?3300:1350);
}

function bootSignal(stage){if(typeof window.__tcaBoot==='function')window.__tcaBoot(stage);}
function each(q,fn){Array.prototype.forEach.call(document.querySelectorAll(q),fn);}
function motionReduced(){return typeof matchMedia==='function' && !!matchMedia('(prefers-reduced-motion: reduce)').matches;}
function saveHint(message){byId('saveStatus').textContent=message;}
function bridgeCall(method){
 let timer;
 const task=Promise.resolve().then(method);
 return Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('bridge timeout')),2500);})])
  .then(v=>{clearTimeout(timer);return v;},e=>{clearTimeout(timer);throw e;});
}
function codeFor(options){
 const raw=options&&options.miniToolEnv&&options.miniToolEnv.buildVersion;
 if((typeof raw!=='string'&&typeof raw!=='number')||!/^[1-9]\d{6,}$/.test(String(raw)))return null;
 const numeric=Number(raw);
 return Number.isSafeInteger(numeric)?Math.floor(numeric/1000):null;
}

// A theme is an entitlement derived from the validated achievement ledger.
// Do not store a second ownership list: a restored medal is already a grant.
// New award themes declare their stable unlock ID here; no save migration needed.
const THEMES=Object.freeze([
 {id:'classic',name:'经典'},
 {id:'tech',name:'科技风'},
 {id:'cute',name:'可爱风'},
 {id:'war',name:'战场风'},
 {id:'shu',name:'蜀国',achievement:'peach',rewardName:'桃园结义'},
 {id:'study',name:'墨阁书房',achievement:'eight',rewardName:'唐宋八大家',blurb:'竹影书卷 · 朱印藏书',tint:'#274638',light:'#f4e7bf',mark:'砚'},
 {id:'lantern',name:'长安春宴',achievement:'tang',rewardName:'初唐四杰',blurb:'宫灯高悬 · 花火映城',tint:'#811d39',light:'#ffcf6f',mark:'灯'},
 {id:'landscape',name:'江山入画',achievement:'meet-yart',rewardName:'元画四家',blurb:'青绿叠嶂 · 扁舟渡江',tint:'#125857',light:'#b5e4cd',mark:'山'},
 {id:'moon',name:'月下诗酒',achievement:'meet-lidu',rewardName:'诗仙诗圣',blurb:'玉轮映水 · 举杯邀月',tint:'#212554',light:'#d9daff',mark:'月'},
 {id:'redcliff',name:'赤壁夜航',achievement:'meet-trio',rewardName:'三分天下',blurb:'雾江楼船 · 夜泊红灯',tint:'#103146',light:'#ff8a56',mark:'舟'},
 {id:'palace',name:'未央宫阙',achievement:'meet-wj',rewardName:'文景之治',blurb:'漆金重檐 · 铜鼓长鸣',tint:'#60181e',light:'#ffd37a',mark:'阙'},
 {id:'silk',name:'丝路驼铃',achievement:'meet-hong',rewardName:'通西域',blurb:'流沙驼队 · 琉璃穹门',tint:'#135a61',light:'#ffc674',mark:'铃'},
 {id:'star',name:'星台授时',achievement:'meet-cal',rewardName:'授时历',blurb:'青铜浑仪 · 星河刻度',tint:'#15264a',light:'#e8b46a',mark:'星'},
 {id:'herb',name:'杏林药坊',achievement:'meet-needle',rewardName:'悬壶济世',blurb:'青玉药柜 · 杏林飘香',tint:'#544126',light:'#e0efab',mark:'药'},
 {id:'archive',name:'兰台史馆',achievement:'meet-tong',rewardName:'通史长卷',blurb:'漆木卷阁 · 青铜藏印',tint:'#302234',light:'#e5c89d',mark:'史'}
].map(t=>Object.freeze(t)));
const themeIndex=new Map(THEMES.map(t=>[t.id,t]));
const appearance={id:'classic',seen:new Set()};
function themeOwned(id){
 const t=themeIndex.get(id);
 return !!t&&(!t.achievement||state.earned.has(t.achievement));
}
function themeUnread(id){
 return themeOwned(id)&&!!themeIndex.get(id).achievement&&!appearance.seen.has(id);
}
function hasUnreadThemes(){return THEMES.some(t=>themeUnread(t.id));}
function currentTheme(){return themeOwned(appearance.id)?appearance.id:'classic';}
function themeDrops(items){
 if(!Array.isArray(items))return [];
 const ids=new Set(items.filter(Boolean).map(a=>a.id));
 return THEMES.filter(t=>t.achievement&&ids.has(t.achievement));
}
function restoreTheme(saved){
 // Ignore unknown or malformed cosmetic fields, never lose a valid collection.
 const prefs=saved&&typeof saved==='object'&&!Array.isArray(saved)?saved:{};
 const seen=Array.isArray(prefs.seen)?prefs.seen:[];
 appearance.id=themeOwned(prefs.id)?prefs.id:'classic';
 appearance.seen=new Set(THEMES.filter(t=>t.achievement&&themeOwned(t.id)&&
  (t.id===appearance.id||seen.includes(t.id))).map(t=>t.id));
}
function themeSnapshot(){return {id:currentTheme(),seen:Array.from(appearance.seen)};}
function syncTheme(){
 const id=currentTheme();
 byId('phone').setAttribute('data-theme',id);
 if(document.body)document.body.setAttribute('data-theme',id);
 if(typeof renderThemePicker==='function')renderThemePicker();
}
function setTheme(id){
 if(!storageReady||state.spinning||state.revealPending||!themeOwned(id))return false;
 if(id===appearance.id&&!themeUnread(id))return true;
 appearance.id=id;
 if(themeIndex.get(id).achievement)appearance.seen.add(id);
 syncTheme();saveProgress();
 return true;
}
function markThemesSeen(){
 if(!storageReady||!hasUnreadThemes())return false;
 for(const t of THEMES)if(themeUnread(t.id))appearance.seen.add(t.id);
 syncTheme();saveProgress();
 return true;
}

// Independent paid-draw droughts. Pre-upgrade collections do not encode draw order.
let pity={sr:0,ssr:0};
function recordPity(card){
 pity.sr=card.tier==='SR'?0:Math.min(9,pity.sr+1);
 pity.ssr=card.tier==='SSR'?0:Math.min(24,pity.ssr+1);
}
function snapshot(){
 const data={schema:2,owned:Array.from(state.owned.keys()),scoreGifts:Array.from(state.scoreGifts),g:state.g,l:state.l,w:state.w,r:state.r,specialKit:1,
  lastDaily:state.lastDaily,signedAt:state.signedAt,claimed:state.claimed,dailyRule:3,
  dailyPaid:state.dailyPaid,starterAdvance:state.starterAdvance,starterFace:state.starterFace,
  reward:state.reward,earned:Array.from(state.earned),pity:{sr:pity.sr,ssr:pity.ssr},appearance:themeSnapshot()};
 if(state.lastInkAt>0)data.lastInkAt=state.lastInkAt;
 if(xhsWelcome&&welcomePending)data.welcomePending=true;
 return data;
}
function validateProgress(raw){
 if(!raw||![1,2].includes(raw.schema)||!Array.isArray(raw.owned)||
  !raw.owned.every(id=>personById.has(id))||
  new Set(raw.owned).size!==raw.owned.length||!Number.isSafeInteger(raw.g)||raw.g<0||raw.g>Number.MAX_SAFE_INTEGER-10000||
  !Number.isSafeInteger(raw.l)||raw.l<0||raw.l>Number.MAX_SAFE_INTEGER-10000||typeof raw.reward!=='boolean'||
  (raw.lastDaily!==null&&(typeof raw.lastDaily!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(raw.lastDaily)||
    new Date(raw.lastDaily).toISOString().slice(0,10)!==raw.lastDaily)))
   throw Error('invalid progress');
 if(raw.specialKit!==undefined||raw.w!==undefined||raw.r!==undefined){
  if(raw.specialKit!==1||![raw.w,raw.r].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER-10000))
   throw Error('invalid specialist wallet');
 }
 if(raw.schema===2&&[raw.dailyPaid,raw.starterAdvance,raw.starterFace].some(v=>v!==undefined)){
  if(![raw.dailyPaid,raw.starterAdvance,raw.starterFace].every(v=>Number.isInteger(v)&&v>=0)||
     raw.dailyPaid>260||raw.starterAdvance>raw.starterFace||raw.starterFace>85||
     raw.dailyPaid+raw.starterAdvance>260||
     (raw.lastDaily===null&&(raw.dailyPaid||raw.starterAdvance||raw.starterFace)))throw Error('invalid daily supply');
 }
 if(raw.schema===2){
  const owned=new Set(raw.owned);
  if(!Array.isArray(raw.earned)||new Set(raw.earned).size!==raw.earned.length||
    !raw.earned.every(id=>earnedByCollection(id,owned,raw.reward))||!Number.isInteger(raw.claimed)||raw.claimed<0||
    (raw.lastDaily===null?(raw.signedAt!==null||raw.claimed!==0):
     !Number.isSafeInteger(raw.signedAt)||dayKey(raw.signedAt)!==raw.lastDaily||
     raw.claimed>(raw.dailyRule===3?checkpoints:legacyCheckpoints)((Date.parse(raw.lastDaily+'T16:00:00Z')-1-raw.signedAt)/minute)))
   throw Error('invalid ledger');
 }
 return raw;
}
function applyProgress(raw){
 const p=validateProgress(raw);
 welcomePending=xhsWelcome&&p.welcomePending===true&&p.lastDaily===null;
 const streak=p.pity||{};
 pity={sr:Number.isInteger(streak.sr)&&streak.sr>=0&&streak.sr<10?streak.sr:0,
       ssr:Number.isInteger(streak.ssr)&&streak.ssr>=0&&streak.ssr<25?streak.ssr:0};
 const gifts=readScoreGifts(p);state.scoreGifts=gifts.receipts;
 state.owned=new Map(p.owned.map(id=>[id,personById.get(id)]));
 state.g=p.g;state.l=p.l+(p.specialKit?0:3);state.w=p.specialKit?p.w:3;state.r=p.specialKit?p.r:3;
 state.n=state.owned.size-gifts.free.size;state.lastDaily=p.lastDaily;state.reward=p.reward;
 // Optional presentation state is never a reason to discard a valid collection.
 state.lastInkAt=Number.isInteger(p.lastInkAt)&&p.lastInkAt>0&&p.lastInkAt<=state.n?p.lastInkAt:0;
 state.earned=new Set(p.schema===2?p.earned:[]);
 state.claimed=p.schema===2&&p.dailyRule===3?p.claimed:0;
 state.dailyPaid=p.dailyPaid===undefined?Math.min(260,(p.claimed||0)*10):p.dailyPaid;
 state.starterAdvance=p.starterAdvance||0;state.starterFace=p.starterFace||0;
 state.signedAt=p.schema===2?p.signedAt:(!p.lastDaily?null:p.lastDaily===dayKey()?Date.now():Date.parse(p.lastDaily+'T00:00:00+08:00'));
 // The previous release had 100 people. Preserve the original complete-album medal.
 if(p.schema===1&&state.n===100)state.earned.add('full');
 refreshDay();
 // Backfill earned IDs and the wallet in one snapshot. Historical awards do
 // not enter the draw popup queue, even when an entire series unlocks at once.
 const added=settleAwards(!p.specialKit);
 restoreTheme(p.schema===2?p.appearance:null);
 const paid=added.filter(a=>walletText(a.credit));
 if(paid.length)byId('status').textContent='收藏补发 · '+(paid.length===1?paid[0].name+' · ':'')+walletText(sumWallet(paid));
 return p.schema===1||added.length>0||!p.specialKit;
}

async function startProgress(){
 bootSignal('storage');
 saveHint('正在读取本机收藏…');
 if(xhsWelcome){state.g=0;welcomePending=true;}else sign(Date.now());
 let pending=true;
 try{
  const api=webProgressHost();
  const result=await bridgeCall(()=>api.getStorage({key:SAVE_KEY}));
  if(!result||!Object.prototype.hasOwnProperty.call(result,'data'))throw Error('unconfirmed read');
  if(result.data!==null&&result.data!==''){
   if(typeof result.data!=='string')throw Error('invalid bridge payload');
   pending=applyProgress(JSON.parse(result.data));
  }
  storageAdapter=api;
  saveHint('');
  if(pending)saveProgress();
 }catch(err){saveHint(err&&err.message==='bridge timeout'?'读取收藏超时，已进入临时试玩，不会覆盖原存档。':'读取本机收藏失败。可以临时试玩，本次不会覆盖原存档。');}
 finally{storageReady=true;render();bootSignal('ready');promptCoinReward();}
}
function saveProgress(){
 if(!storageAdapter)return Promise.resolve(false);
 const data=JSON.stringify(snapshot()), api=storageAdapter, version=++queuedVersion;
 saveHint('正在保存本机收藏…');
 writeQueue=writeQueue.catch(()=>false).then(async ()=>{
  try{
   if(!storageAdapter)return false;
   const res=await bridgeCall(()=>api.setStorage({key:SAVE_KEY,data}));
   if(!res||res.errMsg!=='setStorage:ok')throw Error('unconfirmed write');
   if(version===queuedVersion)saveHint('');
   return true;
  }catch(err){
   // A timed-out bridge call may still complete. Never race it with a later write.
   if(err&&err.message==='web conflict'){
    storageAdapter=null;saveHint('存档已在别处变化，暂停写入。请刷新后再继续。');
   }else if(err&&err.message==='bridge timeout'){
    storageAdapter=null;saveHint('本次进度未确认保存，已暂停写入。请稍后重开核对。');
   }else if(version===queuedVersion)saveHint('本次进度未确认保存，请保持页面打开或稍后再试。');
   return false;
  }
 });
 return writeQueue;
}

const tiers={N:'普通',R:'稀有',SR:'珍贵',SSR:'传说'};
const machines=[['all','通用机'],['lit','文人机'],['war','武将机'],['royal','帝王机']];
const awards={filter:'all',kind:'stories',query:'',page:0,limit:6};
const awardFilters=[['all','awardAll','全部'],['done','awardDone','已解锁'],['pending','awardPending','进行中']];
const screens={hall:'扭蛋机',book:'人物图鉴',achieve:'成就'};
const offsets={hall:0,book:0,achieve:0};
const book={pool:'all',tier:'all',page:0,limit:8};
const edition=p=>p.tier+' · '+tiers[p.tier];
const personById=new Map(people.map(p=>[p.id,p]));
const folios=new Map(people.map((p,i)=>[p.id,String(i+1).padStart(3,'0')]));
const machinePools=new Map(machines.map(([m])=>[m,m==='all'?people:people.filter(p=>p.pools.includes(m))]));
// Group once for viewing, keeping the stable catalog order within each tier.
// Do not reorder the machine pools used by weighted draws.
const bookTierOrder=['SSR','SR','R','N'];
const bookCatalog=[].concat(...bookTierOrder.map(tier=>people.filter(p=>p.tier===tier)));
// Only script files in this package are used. Each response is bound to the
// requesting script element, so a late load cannot fulfil a newer request.
const cardPages=new Map();
let pendingPage=null;
function coordinates(id){
 const i=Number(folios.get(id))-1;
 return [Math.floor(i/detailSize),i%detailSize];
}
function cardDetail(id){
 const [page,index]=coordinates(id),rows=cardPages.get(page);
 if(!rows)return null;
 cardPages.delete(page);cardPages.set(page,rows);
 return rows[index];
}
function validPage(page,rows){
 const first=page*detailSize;
 const pairs=list=>Array.isArray(list)&&list.length&&list.every(p=>Array.isArray(p)&&p.length===2&&p.every(s=>typeof s==='string'));
 return Array.isArray(rows)&&rows.length===Math.min(detailSize,people.length-first)&&
  rows.every((r,i)=>r&&r.id===people[first+i].id&&['summary','whyTier','bio'].every(k=>typeof r[k]==='string'&&r[k].length)&&
   pairs(r.high)&&pairs(r.notes)&&Array.isArray(r.sources)&&r.sources.length&&r.sources.every(s=>s&&typeof s.title==='string'));
}
function cancelPage(){
 if(!pendingPage)return;
 const job=pendingPage;
 pendingPage=null;
 clearTimeout(job.timer);
 job.script.receiveCards=()=>{};
 job.script.onload=job.script.onerror=null;
 job.script.remove();
}
function requestPage(person){
 const page=coordinates(person.id)[0];
 if(pendingPage&&pendingPage.person===person)return;
 cancelPage();
 // Reserve room before evaluating the next payload, not after it.
 if(cardPages.size>=3)cardPages.delete(cardPages.keys().next().value);
 const script=document.createElement('script'),job={script,person};
 pendingPage=job;
 const finish=(rows)=>{
  if(job!==pendingPage)return;
  cancelPage();
  if(state.active!==person||!byId('detail').open)return;
  if(!rows){placeholder(person,true);return;}
  cardPages.set(page,rows);
  side();
 };
 script.receiveCards=(n,rows)=>finish(n===page&&validPage(page,rows)?rows:null);
 script.onerror=script.onload=()=>finish(null);
 job.timer=setTimeout(()=>finish(null),4500);
 try{
  script.src='./assets/c50acd7e9873a70dd2f7/details/'+String(page).padStart(4,'0')+'.js';
  document.head.appendChild(script);
 }catch(_){finish(null);}
}
function placeholder(x,failed){
 const prompt=failed?'资料暂未载入。轻点这张卡重试，不消耗代币。':'正在翻阅人物小传…';
 byId('side').innerHTML='<article class="card-inner" data-tier="'+x.tier+'"><div class="front-layout">'+portrait(x)+
  '<div class="front-info"><span class="rarity">'+edition(x)+'</span><h2>'+personName(x)+'</h2><p class="years">'+
  esc(x.era)+' · '+esc(x.years)+'</p></div></div><p role="status" class="tier-reason">'+prompt+'</p></article>';
 byId('flipHint').textContent=failed?'轻点卡面重试 · 不扣币':'正在读取本地资料';
 cardActionState();
}

const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const state={scoreGifts:new Map(),lastInkAt:0,tab:'hall',machine:'all',owned:new Map(),n:0,g:20,l:0,w:0,r:0,daily:false,earned:new Set(),lastDaily:null,signedAt:null,claimed:0,dailyPaid:0,starterAdvance:0,starterFace:0,reward:false,latest:null,active:null,back:false,spinning:false,openedFrom:null,revealPending:false};
const byId=x=>document.getElementById(x), q=x=>document.querySelector(x), numLit=()=>pool('lit').filter(p=>state.owned.has(p.id)).length;
function pool(m=state.machine){return machinePools.get(m)}
function left(m=state.machine){return pool(m).filter(p=>!state.owned.has(p.id))}
const machineCoin={lit:'l',war:'w',royal:'r'};
const coinLabels={g:'通用币',l:'文人币',w:'武将币',r:'帝王币'};
const denominations=Object.keys(coinLabels);
function currency(machine=state.machine){
 const key=machineCoin[machine];
 return key&&state[key]>0?key:'g';
}
function cn(c){return coinLabels[c]}
function walletText(v){return denominations.filter(k=>v[k]>0).map(k=>cn(k)+' +'+v[k]).join(' · ')}
function sumWallet(items){
 const out={g:0,l:0,w:0,r:0};
 for(const a of items){
  const v=a.credit||awardWallet(a);
  for(const k of denominations)out[k]+=v[k];
 }
 return out;
}
function awardReason(a){return (a.desc||'').replace(/，(?:获 |额外获得 ).*。$/,'。')}
// Only new unlocks receive specialist bonuses. Preserve old base credits and
// never retroactively apply a new pay table when rebuilding the saved ledger.
function awardWallet(a,legacy=false){
 const v={g:a.coins||0,l:a.id==='literature'?1:0,w:0,r:0};
 if(legacy){if(a.id==='peach')v.g=10;return v;}
 const id=a.id;
 if(id==='first'||id==='literature')v.l=3;
 else if(id==='peach')v.w=5;
 else if(id==='tang'||id==='eight')v.l=id==='tang'?6:10;
 else if(id==='four')v.w=4;
 else if(id==='walk-all-8')v.r=5;
 else if(id.indexOf('walk-all-')===0)v.l=v.w=v.r=a.goal<25?2:4;
 else if(/^walk-(lit|war|royal)-/.test(id))v[machineCoin[id.split('-')[1]]]=a.goal<10?3:a.goal<40?5:8;
 else if(/^walk-tag-/.test(id)){
  if(/武将|将领|太尉|统帅|节度使|县尉/.test(id))v.w=3;
  else if(/帝王|公主|皇后|皇太后|外戚|宰相|丞相|太子太傅/.test(id))v.r=3;
  else if(/文人|文士|文学家|古文家|词人|诗人|辞赋家|散文家|杂剧家|书法|史家|画家|经学|经师|翰林/.test(id))v.l=3;
 }else if(a.members){
  // A themed set pays its shared specialist pool; mixed sets use general coins.
  const shared=['lit','war','royal'].find(m=>a.members.every(k=>personById.get(k).pools.includes(m)));
  if(shared)v[machineCoin[shared]]=Math.max(3,a.members.length);
  else v.g+=2;
 }
 return v;
}

function combo(id,name,members,coins,pts){
 const names=members.map(key=>personById.get(key).name);
 return {id,name,members,goal:members.length,coins,pts,
  n:()=>members.filter(key=>state.owned.has(key)).length,
  desc:'集齐'+names.join('、')+'，获 '+coins+' 枚通用币。'};
}
const achievements=[
 combo('peach','桃园结义',['liu-bei','guan-yu','zhang-fei'],0,30),
 combo('tang','初唐四杰',['wang-bo','yang-jiong','lu-zhao-lin','luo-bin-wang'],15,40),
 combo('eight','唐宋八大家',['han-yu','liu-zong-yuan','ou-yang-xiu','su-xun','su-shi','su-zhe','wang-an-shi','zeng-gong'],20,80),
 {id:'first',name:'第一颗扭蛋',goal:1,pts:10,n:()=>Math.min(state.n,1),desc:'完成第一次抽卡。'},
 {id:'literature',name:'诗卷初开',goal:2,pts:20,n:()=>Math.min(numLit(),2),desc:'收集 2 位文人机人物，额外获得 3 枚文人币。'},
 {id:'fast-hundred',name:'百抽熟客',goal:100,pts:25,n:()=>Math.min(state.n,100),desc:'累计完成 100 次抽卡，解锁快速抽卡。'},
 {id:'four',name:'初见四贤',goal:4,pts:40,n:()=>Math.min(state.owned.size,4),desc:'收集任意 4 位人物。'},
 {id:'full',name:'满馆生辉',goal:people.length,pts:100,n:()=>state.owned.size,desc:'集齐一版图鉴。人物扩充后，这枚印记也会保留。'}
];
// Historical encounters are editorial sets, not assertions that everyone met.
// Stable mnemonic keys survive reordering and localised title changes.
(function addEncounters(){
 const keys=new Map(people.map(p=>[p.name,p.id]));
 function encounter(code,name,labels,coins=1){
  const members=labels.split(' ').map(label=>keys.get(label));
  if(members.some(key=>!key))throw Error('成就人物缺失：'+labels);
  const item=combo('meet-'+code,name,members,coins,members.length*5);
  item.mark=name[0];
  if(!coins)item.desc='集齐'+labels.split(' ').join('、')+'。';
  achievements.push(item);
 }
 encounter('lidu','诗仙诗圣','李白 杜甫',0);
 encounter('su','一门三苏','苏洵 苏轼 苏辙',0);
 encounter('hanliu','韩柳文章','韩愈 柳宗元',0);
 encounter('wangmeng','山水有约','王维 孟浩然');
 encounter('yuanbai','元白唱和','元稹 白居易');
 encounter('little','小李杜','李商隐 杜牧');
 encounter('suxin','豪放双峰','苏轼 辛弃疾');
 encounter('liuyi','柳岸晓风','柳永 李清照');
 encounter('suli','词中双李','李煜 李清照');
 encounter('wei','建安父子','曹操 曹丕');
 encounter('poet','诗中三李','李白 李贺 李商隐',2);
 encounter('friends','金龟换酒','贺知章 李白');
 encounter('lutang','盛唐诗友','李白 杜甫 高适',2);
 encounter('bailiu','白刘唱和','白居易 刘禹锡');
 encounter('ja','郊寒岛瘦','孟郊 贾岛');
 encounter('fly','辞赋江声','屈原 宋玉');
 encounter('tian','田园山水','陶渊明 谢灵运');
 encounter('wen','文心两宋','欧阳修 曾巩',0);
 encounter('songci','词笔千秋','晏殊 柳永 苏轼 李清照',2);
 encounter('fu','剑气词心','辛弃疾 陆游');
 encounter('zhou','周初辅弼','周公旦 召公奭');
 encounter('jiang','渭水风云','周武王 吕尚');
 encounter('cheng','成康之治','周成王 周康王');
 encounter('guan','管鲍之交','管仲 鲍叔牙');
 encounter('qi','霸业初兴','齐桓公 管仲');
 encounter('jin','流亡归晋','晋文公 狐偃');
 encounter('chu','楚国君臣','楚庄王 孙叔敖');
 encounter('ba','春秋争雄','齐桓公 晋文公 楚庄王',2);
 encounter('yan','杏坛师徒','孔子 颜回');
 encounter('km','孔孟之道','孔子 孟子');
 encounter('lz','老庄逍遥','老子 庄子');
 encounter('xun','稷下余响','荀子 韩非 李斯',2);
 encounter('mo','诸子争鸣','孔子 墨子 老子 韩非',2);
 encounter('sun','孙吴兵法','孙武 吴起');
 encounter('tianji','赛马奇谋','田忌 孙膑');
 encounter('jiangxiang','将相和','廉颇 蔺相如');
 encounter('yanqi','燕齐攻守','乐毅 田单');
 encounter('zhang','合纵连横','苏秦 张仪');
 encounter('bai','战国四将','白起 王翦 廉颇 李牧',2);
 encounter('four','战国四公子','田文 赵胜 魏无忌 黄歇',2);
 encounter('water','渠通沃野','李冰 郑国');
 encounter('qin','秦廷风云','秦始皇 吕不韦 李斯',2);
 encounter('wang','将门父子','王翦 王贲');
 encounter('chen','大泽乡起义','陈胜 吴广');
 encounter('sha','秦末风波','胡亥 赵高');
 encounter('chuhan','楚汉争锋','项羽 刘邦');
 encounter('three','汉初三杰','张良 萧何 韩信',2);
 encounter('xiao','萧规曹随','萧何 曹参');
 encounter('fan','鸿门风云','项羽 刘邦 樊哙 张良',2);
 encounter('wj','文景之治','刘恒 刘启');
 encounter('xz','凿空西域','刘彻 张骞');
 encounter('wh','大漠双星','卫青 霍去病');
 encounter('han','汉家铁骑','刘彻 卫青 霍去病',2);
 encounter('field','细柳家风','周勃 周亚夫');
 encounter('hong','通西域','张骞 班超');
 encounter('ban','班门兄妹','班超 班昭');
 encounter('history','史汉相望','司马迁 班昭');
 encounter('hanmed','汉末名医','华佗 张仲景');
 encounter('paper','纸墨千年','蔡伦 毕昇');
 encounter('caifu','蔡氏家声','蔡邕 蔡文姬');
 encounter('star','仰观星辰','张衡 祖冲之 郭守敬',2);
 encounter('ma','经学相传','马融 郑玄');
 encounter('guang','光武中兴','刘秀 刘庄');
 encounter('trio','三分天下','曹操 刘备 孙权',2);
 encounter('chang','长坂故人','刘备 赵云');
 encounter('shu','蜀汉虎将','关羽 张飞 赵云',2);
 encounter('yiling','夷陵风云','刘备 陆逊');
 encounter('wu','江东君臣','孙权 陆逊');
 encounter('hanend','汉魏更替','刘协 曹丕');
 encounter('jinshu','三国志与注','陈寿 裴松之');
 encounter('xie','淝水谢家','谢安 谢玄');
 encounter('wangxi','二王翰墨','王羲之 王献之');
 encounter('jingu','魏晋风华','王羲之 顾恺之 陶渊明',2);
 encounter('tangshu','初唐四家','欧阳询 虞世南 褚遂良 薛稷',2);
 encounter('yanliu','颜筋柳骨','颜真卿 柳公权');
 encounter('cao','颠张醉素','张旭 怀素');
 encounter('paint','丹青人间','吴道子 阎立本');
 encounter('lady','仕女入画','张萱 周昉');
 encounter('monk','西行求法','法显 玄奘 义净',2);
 encounter('sea','风帆两向','玄奘 鉴真');
 encounter('sui','开皇旧事','杨坚 独孤伽罗');
 encounter('suitang','隋唐之交','杨广 李渊 李世民',2);
 encounter('jie','房谋杜断','房玄龄 杜如晦');
 encounter('mirror','以人为镜','李世民 魏徵');
 encounter('zheng','贞观之治','李世民 房玄龄 杜如晦 魏徵',2);
 encounter('wuqueen','日月当空','武则天 上官婉儿 狄仁杰',2);
 encounter('kai','开元贤相','姚崇 宋璟');
 encounter('song','长恨歌中','李隆基 杨贵妃 白居易',2);
 encounter('gli','中兴双将','郭子仪 李光弼');
 encounter('tclock','水运天仪','一行 梁令瓒');
 encounter('sclock','两宋科学','沈括 苏颂');
 encounter('changjiang','黄天荡','韩世忠 梁红玉');
 encounter('zhongxing','中兴名将','岳飞 韩世忠 刘锜',2);
 encounter('ya','宋末丹心','陆秀夫 文天祥');
 encounter('wangsi','新旧之辩','王安石 司马光');
 encounter('chengyi','二程问学','程颢 程颐');
 encounter('zhu','鹅湖之会','朱熹 陆九渊 吕祖谦',2);
 encounter('five','北宋五子','周敦颐 邵雍 张载 程颢 程颐',3);
 encounter('yuan','元曲四家','关汉卿 马致远 白朴 郑光祖',2);
 encounter('yart','元画四家','黄公望 吴镇 倪瓒 王蒙',2);
 encounter('math','宋元算学','秦九韶 杨辉 李冶 朱世杰',2);
 encounter('cal','授时历','郭守敬 王恂');
 encounter('daming','洪武开国','朱元璋 刘基 宋濂',2);
 encounter('yong','宝船扬帆','朱棣 郑和');
 encounter('ren','仁宣之治','朱高炽 朱瞻基');
 encounter('yang','三杨辅政','杨士奇 杨荣 杨溥（明代阁臣）',2);
 encounter('jing','京师保卫','于谦 朱祁钰');
 encounter('wan','万历新政','朱翊钧 张居正');
 encounter('cult','几何原本','徐光启 利玛窦');
 encounter('nong','农工开物','徐光启 宋应星');
 encounter('mei','山河本草','徐霞客 李时珍');
 encounter('hai','海疆风云','戚继光 郑成功');
 encounter('heart','心学相望','陆九渊 王守仁');
 encounter('wuart','吴门才子','唐寅 文徵明 祝允明 徐祯卿',2);
 encounter('huaji','墨里乾坤','石涛 朱耷');
 encounter('kang','康雍乾','康熙帝 雍正帝 乾隆帝',2);
 encounter('novel','清代三书','蒲松龄 吴敬梓 曹雪芹',2);
 encounter('red','词家清韵','纳兰性德 顾太清');
 encounter('humen','虎门风雷','林则徐 邓廷桢');
 encounter('yangwu','洋务风云','曾国藩 李鸿章 左宗棠 张之洞',2);
 encounter('reform','戊戌风云','康有为 梁启超 谭嗣同',2);
 encounter('redarm','巾帼英姿','秦良玉 冼夫人 梁红玉',2);
 encounter('ink','巾帼诗心','蔡文姬 薛涛 李清照 秋瑾',2);
 encounter('needle','悬壶济世','张仲景 孙思邈 李时珍',2);
 encounter('tong','通史长卷','司马迁 司马光');
 encounter('geom','算学千年','刘徽 祖冲之 李善兰',2);
 encounter('tea','茶与田园','陆羽 陶渊明');
 // A single scan per category at startup; no per-render search in biographies.
 // One track shares the ID list and progress across all of its milestones.
 function track(key,condition,label,steps,mark){
  const eligible=people.filter(condition).map(p=>p.id);
  let saved=null,size=-1,count=0;
  function current(){
   if(saved!==state.owned||size!==state.owned.size){
    saved=state.owned;size=saved.size;count=0;
    for(const id of eligible)if(saved.has(id))count++;
   }
   return count;
  }
  for(const [goal,name] of steps){
   if(eligible.length<goal+2)continue;
   achievements.push({id:'walk-'+key+'-'+goal,name,mark,goal,eligible,
    n:()=>Math.min(goal,current()),pts:goal>=20?20:goal>=5?10:5,
    desc:'收集 '+goal+' 位'+label+'。'});
  }
 }
 track('all',()=>true,'人物',[[8,'八方来客'],[15,'满座高朋'],[25,'开卷有益'],[40,'四海知音'],[60,'甲子留芳'],[80,'群星入册'],[100,'百人百面'],[150,'琳琅满目'],[200,'双百风流'],[300,'三百故人'],[500,'五百春秋'],[800,'云集一堂'],[1000,'千载相逢']],'卷');
 track('women',p=>p.female,'女性人物',[[2,'双姝入画'],[5,'芳华初绽'],[10,'十里春风'],[20,'红妆满卷'],[50,'千秋芳名']],'芳');
 track('many',p=>p.pools.length>1,'属于多个专机的人物',[[1,'身兼数职'],[3,'各有所长'],[6,'多面名士']],'才');
 track('lit',p=>p.pools.includes('lit'),'文人机人物',[[5,'笔墨初香'],[10,'书斋夜读'],[20,'锦绣文章'],[40,'纸上烟云'],[70,'一室书香'],[100,'百家文心'],[150,'笔走千秋']],'文');
 track('war',p=>p.pools.includes('war'),'武将专机人物',[[2,'点将台'],[5,'金戈初响'],[10,'兵书在手'],[20,'沙场秋点兵'],[40,'旌旗如云'],[70,'铁马山河'],[100,'百将列传']],'武');
 track('royal',p=>p.pools.includes('royal'),'帝王专机人物',[[2,'双阙迎宾'],[5,'玉玺流转'],[10,'丹陛春晓'],[20,'金銮问政'],[40,'江山易主'],[70,'九重宫阙'],[100,'百代兴替']],'玺');
 track('N',p=>p.tier==='N','普通人物',[[3,'素笺初展'],[12,'白纸留名'],[36,'微光成炬'],[80,'星火长明'],[150,'素卷千秋']],'素');
 track('R',p=>p.tier==='R','稀有人物',[[3,'青出于蓝'],[12,'一抹晴空'],[36,'青云直上'],[80,'碧海连天'],[150,'沧海拾珠']],'青');
 track('SR',p=>p.tier==='SR','珍贵人物',[[2,'紫气东来'],[6,'紫陌相逢'],[15,'烟霞成锦'],[40,'紫云满堂'],[80,'紫微星聚']],'紫');
 track('SSR',p=>p.tier==='SSR','传说人物',[[1,'金光乍现'],[3,'三金同辉'],[8,'金章玉册'],[15,'金声玉振'],[30,'满堂流金']],'金');
 // Only compare the era printed on each card. E.g. 后唐 is not 唐.
 const times=[
 ['西周','镐京钟声','礼乐初兴'],['春秋','列国初会','诸侯并起'],['战国','风起战国','百家竞鸣','纵横天下'],
 ['秦朝','咸阳初会'],['西汉','长安初雪','未央宫灯','汉关明月','大汉长风'],['东汉','洛阳初晴','兰台访古','东京华章','云台群英'],
 ['曹魏','魏都来客','魏阙风云'],['蜀汉','蜀道相逢','锦官旧梦'],['东吴','江东来信','建业潮生'],
 ['西晋','洛水衣冠','竹林清音','西晋遗韵'],['东晋','江左清谈','建康春色','东晋风流'],['南朝宋','刘宋烟雨','宋台访旧'],
 ['南齐','南齐初见','齐宫留影'],['南朝梁','梁朝新雨','南梁文心'],['北魏','平城旧事','北魏长歌','魏碑留痕'],
 ['北齐','邺城晚照','北齐遗风'],['北周','关陇来客','周廷旧影'],['隋','大兴城下','运河帆影','隋宫夜色'],
 ['唐','长安花开','曲江雅集','大唐风华','千门万户'],['五代','五代萍踪','乱世星火'],['后唐','后唐旧梦','洛城往事'],
 ['北宋','汴京灯火','虹桥春晓','东京梦华','汴水长流'],['南宋','临安初雨','钱塘潮起','南宋遗韵','湖山如画'],
 ['两宋','两宋初识','宋韵悠然','风雅两宋'],['辽朝','辽原牧歌','塞外长风','契丹旧章'],['金朝','金源初识','金代风华','金朝遗墨'],
 ['元','元人旧影','元代群英','大都风物'],['明','洪武门前','明月照京华','大明衣冠','长城内外'],
 ['明末清初','鼎革之际','易代群像','故国新声'],['清','清风徐来','京华烟云','清代群像','百年风云']
 ];
 for(const [era,...names] of times){
  const accept=era==='元'?p=>p.era==='元'||p.era==='元朝':p=>p.era===era;
  track('era-'+era,accept,'时代标为「'+(era==='元'?'元」或「元朝':era)+'」的人物',names.map((name,i)=>[[2,5,12,25][i],name]),era[0]);
 }
 const themes=[
 ['地方官','一方父母',5],['诗人','诗酒相逢',5],['帝王','九五之尊',3],['经学家','经义相传'],['武将','披甲上阵',3],['史官','秉笔直书'],['学者','问学之旅'],['使臣','持节远行'],['宰相','庙堂之上'],['书法家','翰墨飘香'],['隐士','空山访隐'],['经师','经师满座'],['将领','将星入列'],['县令','一县春风'],['文士','文士雅集'],['教师','桃李春风'],['御史','御史风骨'],['水利','治水有方'],['文臣','紫宸班列'],['史学家','青史有名'],['文学家','文章有道'],['经学','经传灯火'],['画家','丹青妙手'],['思想家','思想交锋'],['教育家','杏坛春暖'],['医家','杏林春满'],['文人','文人雅趣'],['司法官','明镜高悬'],['翰林学士','翰林点墨'],['谏官','直言无隐'],['教育','传道授业'],['丞相','辅弼之才'],['辞赋家','铺陈辞采'],['刺史','一州风物'],['皇太后','慈宫旧事'],['礼部尚书','礼仪之邦'],['转运使','转输四方'],['词人','倚声填词'],['数学家','算筹纵横'],['幕僚','帷幄之中'],['谏臣','犯颜进言'],['皇后','中宫风华'],['散文家','散文拾萃'],['外戚','椒房亲眷'],['史家','春秋笔法'],['太尉','三公之列'],['节度使','旌节在手'],['公主','金枝玉叶'],['古文家','古文余响'],['监察御史','风闻奏事'],['工部尚书','百工之首'],['易学家','易理探微'],['使者','驿路相逢'],['赈济','雪中送炭'],['京兆尹','京畿要务'],['统帅','运筹千里'],['司法','法度在心'],['山水画家','咫尺山河'],['礼学','礼乐之学'],['尚书令','尚书台前'],['吏部尚书','选贤任能'],['僧人','古寺钟声'],['地方治理','为政一方'],['天文','夜观星象'],['考官','金榜题名时'],['监察官','台阁清风'],['经学教师','经堂授课'],['礼官','礼乐相和'],['大司农','仓廪充实'],['礼部侍郎','礼闱春色'],['国子祭酒','国学之长'],['户部尚书','掌管钱粮'],['塾师','书声琅琅'],['司空','司空列座'],['太常','太常雅乐'],['侍中','入侍左右'],['知县','亲民之职'],['外交官','远方来客'],['漕运官','千帆运粮'],['礼学家','礼典传家'],['书法','笔底龙蛇'],['太子太傅','东宫师傅'],['司徒','司徒之席'],['县尉','县尉巡行'],['财政官','理财有道'],['状元','独占鳌头'],['杂剧家','粉墨登场']
 ];
 for(const [tag,name,goal] of themes)track('tag-'+tag,p=>p.tags.includes(tag),'带有「'+tag+'」标签的人物',[[goal||2,name]],tag[0]);
})();

// BEGIN SOURCE-CHECKED ACHIEVEMENT STORIES
// Each row: stable ID, achievement name, exact cast, narrative, offline source title.
(function addStoryChapters(){
 const rows=[
  ["@peach","桃园结义",["liu-bei","guan-yu","zhang-fei"],"《三国演义》写刘关张在桃园结义。这是小说里的名场面，不是正史实录。","《三国演义》第一回"],
  ["@tang","初唐四杰",["wang-bo","yang-jiong","lu-zhao-lin","luo-bin-wang"],"王勃、杨炯、卢照邻、骆宾王以文章齐名，时人合称“王杨卢骆”。","《旧唐书》卷190上·杨炯传"],
  ["@meet-friends","金龟换酒",[],"李白回忆，贺知章初见他时称他“谪仙人”，解下金龟换酒。","李白《对酒忆贺监》序"],
  ["@meet-wen","文心两宋",[],"欧阳修读到曾巩的文章，对他的才学十分赏识，还写文章送别他。","欧阳修《送曾巩秀才序》"],
  ["late-suli","少年苏李",["su-weidao","li-jiao-zanhuang"],"苏味道、李峤早年便以文章齐名，当时人叫他们“苏李”。","《旧唐书》卷94"],
  ["late-guazhou","瓜州再起",["xiao-song-tang","zhang-shougui"],"瓜州城毁，萧嵩举荐张守珪。他修城安民，召回流散的百姓。","《旧唐书》卷99"],
  ["late-jieshu","一纸捷报",["feng-changqing","gao-xianzhi"],"无人吩咐，封常清先写好了捷报，令高仙芝刮目相看。","《旧唐书》卷104"],
  ["late-sizhu","司竹来客",["pingyang-zhao","ma-sanbao"],"平阳公主派马三宝到司竹园，说服何潘仁带人前来会合。","《旧唐书》卷58"],
  ["late-yangliu","考生与考官",["liu-yun-daming","yang-yi-pucheng"],"杨亿赏识的考生刘筠后来与他齐名，人称“杨刘”。","《宋史》卷305"],
  ["late-shicao","字里救人",["lu-nan-xunxian","xie-zhen"],"卢柟在狱中写赋，谢榛在京城为他奔走，最终获释。","《明史》卷287"],
  ["late-jingkou","京口同行",["du-hu-guiqing-song","wen-tian-xiang"],"杜浒曾劝阻文天祥出使，后来跟随他北行，又一同从京口脱身。","《宋史》卷454"],
  ["late-shaoyao","一枝三萼",["luo-qilan","wang-wen-zhi"],"骆绮兰画下一枝三萼的芍药，王文治在画上题字讲明来历。","故宫博物院·骆绮兰"],
  ["late-shiping","两生行",["wei-yuan-moshen","gong-zizhen"],"魏源、龚自珍一同落榜，考官刘逢禄写《两生行》为他们惋惜。","《清史稿》卷486"],
  ["late-kuaizai","快哉风",["su-shi","su-zhe"],"江边新亭落成，苏轼起名“快哉”，苏辙为它作记。","苏辙《黄州快哉亭记》"],
  ["late-bozhou","愿替君行",["liu-zong-yuan","liu-yuxi"],"刘禹锡将远赴播州，柳宗元担心刘母年迈，想拿自己的任所和他对换。","韩愈《柳子厚墓志铭》"],
  ["late-qingmiao","青苗之问",["su-zhe","wang-an-shi"],"王安石征询青苗法的意见，苏辙担心官府向百姓放贷后的催缴问题。","《宋史》卷339"],
  ["late-yiji","为师编集",["luo-pin-liangfeng","jin-nong"],"金农去世后，弟子罗聘四处搜集老师的杂文，为他编成文集。","《清史稿》卷504"],
  ["late-fengxiang","凤翔易主",["li-conghou","li-congke"],"史载，李从厚出巡陵寝期间，李从珂在凤翔举兵。","《新五代史》卷7"],
  ["laugh-brew","酒器无罪",["liu-bei","jian-yong-shu"],"有人家里搜出了酿酒器具，简雍打了个比方，刘备一笑便免了罪。","《三国志》卷38·简雍传"],
  ["marshal-fei","一席劝将",["guan-yu","fei-shi-gongju"],"关羽不愿和黄忠同列，费诗搬出汉初功臣的故事，劝他接受任命。","《三国志》卷41·费诗传"],
  ["one-bow","一拜一起",["sun-quan","yi-ji-jibo"],"孙权想用一句话难住蜀使，伊籍借行礼的动作巧妙作答。","《三国志》卷38·伊籍传"],
  ["scroll-shu","蜀科同撰",["yi-ji-jibo","liu-ba-zichu"],"伊籍和刘巴都是参与制定《蜀科》的五人之一。","《三国志》卷38·伊籍传"],
  ["tomes-shu","乱后拾书",["xu-ci-rendu","lai-min-jingda"],"战乱后刘备搜集典籍，许慈和来敏等人一起掌管旧文。","《三国志》卷42·许慈传"],
  ["scholar-no","书生辞将",["sun-quan","yan-jun-pengcheng"],"旁人都替严畯高兴，他却向孙权坦言不懂军务，执意推辞。","《三国志》卷53·严畯传"],
  ["zhuo-class","涿郡师生",["liu-bei","lu-zhi-zhuo"],"十五岁的刘备外出求学，拜在同郡学者卢植门下。","《三国志》卷32·先主传"],
  ["xu-advice","徐州之谏",["liu-bei","chen-qun-wei"],"徐州来迎刘备，陈群却提醒他，接下徐州未必守得住后方。","《三国志》卷22·陈群传"],
  ["nine-ranks","九品初议",["cao-pi","chen-qun-wei"],"曹丕继位为魏王，陈群出任尚书，提出九品选官之法。","《三国志》卷22·陈群传"],
  ["couch-wu","榻上策",["lu-su","sun-quan"],"客人散去后，孙权单独留下鲁肃，两人并榻对饮，谈起江东的将来。","《三国志》卷54·鲁肃传"],
  ["knife-meet","单刀会",["guan-yu","lu-su"],"《三国志》里是鲁肃邀请关羽相见，双方把人马留在百步之外。","《三国志》卷54·鲁肃传"],
  ["leave-gifts","封赏留书",["guan-yu","cao"],"关羽封存曹操所赠，留书辞行，曹操叫人不要追赶。","《三国志》卷36·关羽传"],
  ["friends-honest","直言不避友",["yang-hong-jixiu","zhang-yi-junsi"],"杨洪直言张裔不宜独当一面，出门就把自己的话原原本本告诉这位老友。","《三国志》卷41·杨洪传"],
  ["wuchang-oath","武昌登坛",["chen-zhen-xiaoqi","sun-quan"],"陈震奉蜀汉之命到武昌道贺，与孙权登坛结盟。","《三国志》卷39·陈震传"],
  ["jade-snow","咏絮才",["xie-an","xie-daoyun"],"谢安问纷飞的大雪像什么，侄女谢道韫说像随风而起的柳絮。","《晋书》卷96·王凝之妻谢氏传"],
  ["silk-debate","青绫解围",["xie-daoyun","wang-xianzhi"],"王献之与宾客辩论落了下风，谢道韫隔着青绫帷幕替他解围。","《晋书》卷96·王凝之妻谢氏传"],
  ["stone-classics","石经辨字",["liu-zhuo-shiyuan","liu-xuan-guangbo"],"洛阳石经运到京城，已有许多文字磨损，刘焯和刘炫奉命一同考论。","《北史》卷82·刘焯传"],
  ["family-medicine","半路学医",["yao-seng-yuan","yao-zui"],"名医姚僧垣的儿子姚最本爱著书，后来才跟父亲学医，一学就是十多年。","《北史》卷90·姚僧垣传附姚最"],
  ["hold-law","执法一心",["yang-jian","zhao-chuo-hedong"],"隋文帝要处死一名官员，赵绰据法力争，第二天皇帝向他道了歉。","《隋书》卷62·赵绰传"],
  ["lacquer-friends","胶漆之交",["chen-zhong-yichun","lei-yi"],"陈重和雷义互让举荐的机会，乡人说连胶和漆也不如他们情谊牢靠。","《后汉书》卷81·陈重、雷义传"],
  ["brow-tray","举案齐眉",["liang-hong","meng-guang"],"梁鸿给人舂米为生，每次回家，孟光都把盛饭用的托盘举到眉间。","《后汉书》卷83·梁鸿传"],
  ["guest-star","客星犯座",["liu-xiu","yan-guang"],"严光与刘秀同榻，睡着把脚搭在皇帝肚子上，次日竟传来客星犯御座的奏报。","《后汉书》卷83·严光传"],
  ["drum-yuyang","渔阳一曲",["cao","mi-heng"],"曹操让祢衡做鼓手，祢衡却用一曲《渔阳》打动了满座宾客。","《后汉书》卷80下·祢衡传"],
  ["three-caves","焚券市义",["feng-xuan-qi","tian-wen-qi"],"《战国策》说，冯谖替孟尝君田文收债，却烧掉了借据，带回来的是人心。","《战国策》卷11·齐策四"],
  ["late-suiyang","睢阳取书",["qian-xi-tai-ya","zhao-lin-ji-song"],"赵邻几去世后，钱熙奉命到睢阳，取回他补写的《唐实录》。","《宋史》卷440"],
  ["late-anren","为师赴任",["zhao-fan-chang-fu","liu-qing-zhi-song"],"赵蕃想跟老师求学，便到老师任职的地方找差事。刘清之离任后，他也回去了。","《宋史》卷445"],
  ["late-wenwang","又做温王",["li-chongmao","li-dan-ruizong"],"李重茂从温王变成天子，叔父李旦即位后，他又做回了温王。","《旧唐书》卷7"],
  ["late-jinguang","金光门外",["yin-kaishan","liu-hongji"],"殷开山和刘弘基同驻长安故城，迎战从金光门出来的隋军。","《旧唐书》卷58"],
  ["late-shidian","同校雅乐",["ming-music-136-41","zhantong-wuyuan"],"乐韶凤和詹同一起校订祭孔乐章，也参与编修《大明日历》。","《明史》卷136"],
  ["late-mingtong","不随伯乐",["zhang-wang-zhi-song","ou-yang-xiu"],"欧阳修曾举荐章望之；谈到哪朝算正统，章望之却写了三篇文章反驳他。","《宋史》卷443"],
  ["late-tongzhou","老将出山",["sunyan-fengyang","zhu-di"],"孙岩已经退休，燕王朱棣又请他出山，协守通州。","《明史》卷146"],
  ["late-wenbi","檄中识才",["luo-bin-wang","wu-zetian"],"武则天读了声讨自己的檄文，反问宰相怎么错过了骆宾王这样的人才。","《新唐书》卷201"],
  ["solo-moleng","模棱两可",["su-weidao"],"苏味道遇事不肯说死，想给两边都留条退路，时人叫他“苏模棱”。","《旧唐书》卷94"],
  ["solo-bamboo","画绢做袜",["wen-tong-yu-ke"],"求画竹的人送来太多绢，文同烦得把绢往地上一扔，说要做袜子。","《宋史》卷443"],
  ["solo-lezhang","劝君少饮",["ming-music-136-41"],"为皇帝回宫写乐歌，乐韶凤等人还把劝皇帝节制的《酣酒》编了进去。","《明史》卷136"],
  ["solo-yulei","一砖千年",["lian-shu-ju-xi"],"有人要拆古垒取砖，连庶反问：先人留下的东西，非要今天能用才值得留吗？","《宋史》卷458"],
  ["solo-nanzhai","五十问学",["zhao-fan-chang-fu"],"赵蕃五十岁还向朱熹请教，晚年怕走不好最后一程，给住处取名“难斋”。","《宋史》卷445"],
  ["solo-sun","免税之后",["sun-guisheng"],"朝廷免去欠税，孙桂生却追问：县里早已替百姓垫上的钱，该怎么办？","《清史稿》卷305"],
  ["solo-hanfu","汉赋重来",["liu-yan-wei-ming"],"刘弇献上《南郊大礼赋》，宋哲宗读后仿佛又见到了司马相如和扬雄。","《宋史》卷444"],
  ["solo-zhizhi","三十里外",["liu-qing-zhi-song"],"听说官仓要降价卖米，刘清之先问：三十里外的老弱病人，怎么赶得来？","《宋史》卷437"],
  ["solo-wanshu","未竟之书",["zhao-lin-ji-song"],"赵邻几为补写唐代实录，四处寻访旧事。病重时，他只遗憾书还没写完。","《宋史》卷439"],
  ["solo-zhouyi","狱中双赋",["lu-nan-xunxian"],"卢柟身陷囹圄，却把带来的书读得更勤，写下《幽鞫》《放招》两篇赋。","《明史》卷287"],
  ["solo-sandeng","状元再考",["qian-weicheng"],"钱维城考中状元，进翰林院再考却只列三等，皇帝又让他重考汉文。","《清史稿》卷305"],
  ["solo-xiangshan","家山未游",["qi-zhaonan"],"皇帝问起家乡名山，齐召南却没去过。他惦记老母，不愿登高涉险。","《清史稿》卷305"],
  ["promise-capital","解枷赴约",["wang-jia-zhang-wu"],"王伽替七十多名囚徒解开枷锁，约定京城相见，竟无一人失约。","《隋书》卷73·王伽传"],
  ["empty-jail","狱中生草",["liu-kuang-ping-xiang"],"《隋书》记载，刘旷在平乡常劝人和解，牢里空得长出了草。","《隋书》卷73·刘旷传"],
  ["mother-governor","慈母刺史",["xin-gong-yi"],"辛公义把无人照料的病人接进官署，用俸禄请医买药，百姓称他为慈母。","《隋书》卷73·辛公义传"],
  ["stranger-letter","一纸托孤",["lu-mao-wu"],"素不相识的徐原临终来信托孤，陆瑁竟真的接来他的孩子抚养。","《三国志》卷57·陆瑁传"],
  ["copy-study","抄书求学",["kan-ze"],"阚泽替人抄书换取纸笔，抄完一本，也把这本书读了一遍。","《三国志》卷53·阚泽传"],
  ["only-son","不负一郡",["wang-guan-weitai"],"王观如实上报边郡的繁重差事，为百姓减役，却不得不把独子送去邺城。","《三国志》卷24·王观传"],
  ["porridge-names","一粥识人",["lu-xu-wu"],"陆续在荒年施粥，事后竟能一一说出六百多位领粥人的姓名。","《后汉书》卷81·陆续传"],
  ["cloth-thief","赠布劝善",["wang-lie"],"王烈送布给有愧意的偷牛人，后来那人守着路边的失物，等到了失主。","《后汉书》卷81·王烈传"],
  ["two-year-date","千里赴约",["fan-shi-jinxiang"],"范式与友人约定两年后登门，千里之遥，他果然如期而至。","《后汉书》卷81·范式传"],
  ["seven-silks","追赠七匹绢",["daifeng-pingzhong"],"戴封被劫后追上去送出剩下的七匹绢，对方反倒把财物全还给了他。","《后汉书》卷81·戴封传"]
 ];
 for(const [key,name,members,story,source] of rows){
  const old=key[0]==='@'?achievements.find(a=>a.id===key.slice(1)):null;
  if(key[0]==='@'){
   if(!old)throw Error('Unknown original achievement: '+key);
   Object.assign(old,{story,source});
  }else{
   if(!members.length||members.some(id=>!personById.has(id)))throw Error('Unknown story cast: '+key);
   const solo=members.length===1;
   achievements.push(Object.assign(combo('story-'+key,name,members,solo?0:2,solo?5:15),
     {story,source,solo}));
  }
 }
})();
// END SOURCE-CHECKED ACHIEVEMENT STORIES

// The ledger persists IDs only; verify each against the saved collection, never
// against this session's (not yet restored) state or cached presentation counts.
const achievementById=new Map(achievements.map(a=>[a.id,a]));
function earnedByCollection(id,owned,reward){
 const a=achievementById.get(id);
 if(!a)return false;
 if(a.members)return a.members.every(key=>owned.has(key));
 if(a.eligible){
  let count=0;
  for(const key of a.eligible)if(owned.has(key)&&++count>=a.goal)return true;
  return false;
 }
 // A full-album medal from the first published 100-card edition is permanent.
 if(id==='full')return owned.size>=100;
 if(id==='literature')return reward;
 return owned.size>=a.goal;
}
const complete=a=>state.earned.has(a.id)||a.n()>=a.goal;
const points=()=>achievements.reduce((s,a)=>s+(complete(a)?a.pts:0),0);
function settleAwards(legacy=false){
 const result=[];
 for(const a of achievements){
  if(state.earned.has(a.id)||a.n()<a.goal)continue;
  state.earned.add(a.id);
  const credit=awardWallet(a,legacy);
  if(a.id==='literature'){
   if(state.reward)credit.l=0;
   state.reward=true;
  }
  for(const k of denominations)state[k]+=credit[k];
  result.push(Object.assign({credit},a));
 }
 return result;
}
// This selector runs exactly once per settlement, before saving. It never
// grants rewards or queues notifications for later. Backfills do not call it.
function selectInkAwards(unlocked){
 if(!unlocked.length)return [];
 const themed=new Set(themeDrops(unlocked).map(t=>t.achievement));
 const stories=unlocked.filter(a=>a.id==='fast-hundred'||themed.has(a.id)||(a.members&&(!a.solo||state.n>20)));
 if(!stories.length)return [];
 // A costume is a one-off reveal, not just another counter. All simultaneous
 // stories share that one reveal; collection milestones stay in the ledger.
 const priority=a=>a.id==='peach'?0:a.id==='fast-hundred'?1:themed.has(a.id)?2:a.story?3:4;
 stories.sort((a,b)=>priority(a)-priority(b));
 // In the first twenty draws, at most one ordinary encounter can speak.
 // Thereafter leave three quiet draws (one after 80) between ordinary stories.
 const gap=state.n<=80?4:2;
 if(!themed.size&&!stories.some(a=>a.id==='fast-hundred')&&(state.n<5||(state.lastInkAt&&(state.n<=20||state.n-state.lastInkAt<gap))))return [];
 state.lastInkAt=state.n;
 return stories;
}

// The four hand-tuned originals keep their palettes. New illustrations vary by
// portrait type, ID and attire; the same person looks the same in every pool.
const skies=[
 ['#647997','#a2b2bf','#506a86','#273b52','#cc6551'],
 ['#76a599','#a4af89','#557568','#2e4845','#ee9a4d'],
 ['#bb7864','#c08f60','#8b5653','#513743','#ad342e'],
 ['#9783a5','#b79caa','#75648c','#383850','#f08992'],
 ['#c59662','#ac998b','#74747c','#373a46','#ec6d36']
];
const costumes=[
 ['#345668','#1a3244','#d99f5d'],['#9d4536','#582527','#ffd074'],
 ['#316857','#183e39','#dab98b'],['#73517a','#442949','#ffc472'],
 ['#f1d89f','#b88559','#7f3847'],['#889dba','#435572','#f0d396'],
 ['#d88669','#994335','#553741'],['#282534','#141723','#f8cb65']
];
const signatureColors={
 '关羽':['#20604a','#163b39','#d9a03c'],'张飞':['#39363c','#1c1821','#b85534'],
 '赵云':['#e7eff9','#95a8bd','#3c66a3'],'岳飞':['#596474','#323746','#bc3d32'],
 '秦良玉':['#e1e4d8','#939fa2','#91332d'],'梁红玉':['#b43e31','#67222d','#f4bd64'],
 '李清照':['#9ab3bc','#576682','#f0dfba'],'薛涛':['#c86a61','#843f47','#f4d3b7'],
 '文成公主':['#b84a45','#7f2d31','#f1bb6c'],'武则天':['#932f24','#50212e','#f9c75e'],
 '诸葛亮':['#e6e0c9','#9caba6','#48657b'],'苏轼':['#566978','#324451','#dac9aa']
};

// Stylised editorial choices, not claims about a person's physical appearance.
// Every portrait is reconstructed from the same ID, without loading an image.
const costumeNotes={
 '李清照':['double','scroll','moon','#acd6d8','#457c8a','#fff1cd'],
 '蔡文姬':['high','lute','river','#e3c8db','#78527d','#f7dda3'],
 '薛涛':['side','paper','bamboo','#d55f57','#89364c','#ffe0b2'],
 '上官婉儿':['high','scroll','court','#7da99a','#396966','#ffe39e'],
 '文成公主':['phoenix','silk','snow','#c95140','#782a2e','#fbd677'],
 '黄道婆':['wrap','fabric','study','#7eabbc','#3f526e','#e1e3c2'],
 '班昭':['side','scroll','study','#d7b07b','#805052','#d2ecd3'],
 '秦良玉':['plume','armour','pass','#dddeda','#596e78','#a22336'],
 '梁红玉':['plume','armour','fleet','#d34530','#7b252a','#ffcc6f'],
 '冼夫人':['plume','armour','bamboo','#418780','#244052','#ffce74'],
 '武则天':['phoenix','court','court','#aa281f','#501b2e','#ffcf56']
};
const fixedScenes={
 '李白':'moon','杜甫':'study','曹操':'fleet','秦始皇':'court','王维':'bamboo','苏轼':'river',
 '关羽':'pass','张飞':'camp','赵云':'snow','岳飞':'pass','霍去病':'camp','郑和':'fleet',
 '张骞':'pass','徐霞客':'river','玄奘':'pass','鉴真':'fleet','王勃':'river','陶渊明':'bamboo'
};
const sceneGroups={
 armour:['camp','pass','fleet','snow','camp','pass'],
 crown:['court','court','pass','moon','camp','river'],
 moon:['bamboo','moon','river','study','snow'],
 scroll:['study','bamboo','study','river','moon','snow']
};
function portrait(p){
 const kind=p.art||p.prop;
 const seed=Array.from(p.id).reduce((n,s)=>(n*31+s.charCodeAt(0))>>>0,7);
 const martial=kind==='armour',king=kind==='crown',poet=kind==='moon',senior=!martial&&!king&&!poet;
 const [sky,far,hills,land,orn]={
 li:['#77759b','#b2a3b3','#656988','#363d57','#df6a67'],
 du:['#9ba697','#afaca0','#6a8173','#465946','#c68438'],
 cao:['#ac6657','#ad8068','#7b5251','#382e37','#b52824'],
 qin:['#84a3a7','#9caca4','#596f75','#2f4651','#cb4c2f']
 }[p.id]||skies[seed%skies.length];
 const ink='#271f25',skin=p.name==='关羽'?'#c96950':'#f7c591',shade='#c98359',light='#ffdfa6',gold='#dda149';
 const path=(d,c)=>'<path fill="'+c+'" d="'+d+'"/>',rect=(x,y,w,h,c)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+c+'"/>';

 const female=p.female===true;
 const dress=female&&(costumeNotes[p.name]||['high','scroll','study','#85aeb3','#4e6679','#f5da9e']);
 const hair=female?dress[0]:kind;
 const accessory=female?dress[1]:kind;
 const group=sceneGroups[kind]||sceneGroups.scroll;
 const scene=(dress&&dress[2])||fixedScenes[p.name]||group[(seed>>>3)%group.length];
 const face=female?'clean':p.name==='关羽'?'long':p.name==='张飞'?'full':
  ['王勃','霍去病','赵云','郑和','玄奘','司马迁','和珅','项羽','韩信','纳兰性德','鉴真'].includes(p.name)?'clean':
  ['杜甫','苏轼','曹操','秦始皇'].includes(p.name)?'short':
  ['clean','clean','short','clean','short','clean','long'][(seed>>>1)%7];
 const muted='#342832',wood='#6e3e30',paper='#ffe1a6';
 let body='<g data-scene="'+scene+'">';
 if(scene==='study'){
  // Paper screens and stacks of bound volumes.
  body+=rect(0,0,60,72,'#543d36')+rect(4,4,52,40,'#f1bd76')+rect(5,5,50,22,'#ffe4a6');
  for(let x=5;x<60;x+=8)body+=rect(x,4,1,34,'#a65839');
  for(let y=6;y<=32;y+=8)body+=rect(4,y,52,1,'#a65839');
  body+=path('M0 0h60v4H0zm0 2h5v61H0zm55 0h5v61h-5zM0 35h60v4H0zm0 15h60v4H0z',wood);
  for(const [x,y,c] of [[2,40,'#538383'],[3,44,'#96503e'],[1,48,'#aa7344'],[43,30,'#326067'],[46,26,'#9c4747'],[45,45,'#697686'],[44,49,'#e2a356']]){
   body+=rect(x,y,13,4,c)+rect(x+1,y+1,10,2,'#f6e1ba');
  }
  body+=path('M49 8h2v6h-2zm-4 6h10v9h-10zm2 9h6v2h-6z','#c14226')+rect(48,15,3,7,'#ffbd5d');
 }else if(scene==='court'){
  body+=rect(0,0,60,72,'#ecb460')+rect(0,7,60,16,'#f8d99b');
  body+=path('M0 20h6v-2h6v-2h7v-2h6v-3h4V8h2v3h5v3h6v2h6v2h7v2h5v30H0z','#9e3826');
  for(let x=3;x<60;x+=9)body+=rect(x,21,5,20,'#5c2525')+rect(x+1,22,3,13,'#d99349');
  body+=path('M0 17h6v-2h6v-2h6v-2h6V9h4V6h4v3h4v2h6v2h6v2h6v2h6v5H0z','#304548');
  body+=path('M0 21h60v2H0zm0 20h60v3H0zm0 7h60v2H0zm0 6h60v3H0z','#ffd994');
  for(const x of [1,52])body+=rect(x,0,7,63,'#852d23')+rect(x+1,0,2,60,'#cb5430')+rect(x,11,7,3,paper)+rect(x,52,7,3,paper);
 }else{
  const night=scene==='moon',ice=scene==='snow',grove=scene==='bamboo',camp=scene==='camp';
  const top=night?'#202849':ice?'#a2bfd1':grove?'#9ccbc1':camp?'#b75a3f':scene==='pass'?'#767d91':sky;
  const horizon=night?'#666c99':ice?'#f3f2dc':grove?'#e6deb1':camp?'#ffae60':'#f9d8a0';
  body+=rect(0,0,60,72,top);
  for(let i=0;i<5;i++)body+='<rect x="0" y="'+(i*6+5)+'" width="60" height="7" fill="'+horizon+'" opacity="'+(.16+i*.2)+'"/>';
  if(night){
   body+=path('M45 4h7v2h2v2h1v6h-2v2h-8v-2h-2v-2h-1V7h3z','#fff4cc')+path('M46 4h6v2h1v6h-2v2h-5v-2h-2V6h2z','#363c65');
   body+=path('M5 5h1v1H5zm9 3h1v1h-1zm-6 6h1v1H8zm29-9h1v1h-1zm19 15h1v1h-1zM4 20h1v1H4z',paper);
  }else if(camp){
   body+='<g class="sun">'+path('M44 7h8v2h2v2h2v7h-2v2h-2v2h-8v-2h-2v-2h-2v-7h2V9h2z','#ffde79')+'</g>';
  }else if(!grove)body+=path('M2 14h4v-3h5V9h4v3h4v3H2zM40 8h5V6h6v2h8v2H40z',ice?'#e3f1f5':'#f4debb');
  body+=path('M0 32h4v-5h4v-4h3v-4h3v4h3v5h5v4h12v-3h7v-5h3v-4h4v-4h3v4h3v5h3v3h3v38H0z',night?'#393c62':ice?'#7494ae':grove?'#71a589':far);
  if(ice)body+=path('M3 29h2v-3h3v-4h3v-4h4v5h3v4h-4v-2h-3v3H8v1H3zm37-2h2v-4h3v-4h3v-4h4v4h3v5h-4v-2h-4v3h-4v2z','#f3fcfd');
  body+=path('M0 31h4v4h6v-2h5v-3h3v-4h3v7h11v5h10v-2h3v-4h4v-4h3v-5h3v-2h2v4h3v35H0z',night?'#232843':ice?'#47687c':grove?'#37685b':hills);
  body+=rect(0,43,60,25,ice?'#ddedf2':grove?'#325646':night?'#303958':land);
  if(scene==='fleet'||scene==='river'||night){
   body+=rect(0,43,60,24,night?'#3f527c':'#47878f');
   body+=path('M0 47h12v1H0zm3 4h18v1H3zm40 1h9v1h-9zm4-6h12v1H47zm-2 10h6v1h-6zm1 5h11v1H46z',night?'#aea5cd':'#efd6aa');
   if(scene==='fleet')for(const x of [1,44]){
    body+=rect(x+7,18,1,28,muted)+path('M'+x+' 43h15v2h-2v2h-10v-2h-2z',wood);
    body+=rect(x+1,25,6,16,paper)+rect(x+8,21,5,18,'#dd9e65')+rect(x+1,30,12,1,wood)+rect(x+1,35,12,1,wood);
   }
   if(scene==='river')body+=path('M0 46h15v2h-2v2H3v-2H0zm4-2h2v-3h5v3h2v2H4z',muted);
  }
  if(scene==='pass'||camp){
   if(!camp)body+=path('M0 23h4v4h3v-4h4v4h4v-4h4v11h19v-6h4v-4h4v4h4v-4h4v4h3v-4h3v35H0z','#5c5d5a')+path('M0 31h17v2H0zm43 1h17v2H43zM4 37h5v8H4zm44 0h5v8h-5z',muted);
   for(const x of [3,45,53])body+=rect(x,x===3?8:22,1,39,muted)+rect(x+1,x===3?9:23,x===3?11:6,11,camp?'#7e1d1b':'#ac3926')+rect(x+2,x===3?11:25,2,7,'#efbf66');
  }
  if(grove){
   for(const x of [1,8,48,56]){
    body+=rect(x,0,3,60,'#234e42')+rect(x+1,0,1,58,'#478369');
    for(let y=x%9;y<54;y+=12)body+=rect(x-1,y,5,2,'#2a5846');
   }
   body+=path('M0 3h4v2h5v2h6v3h4v2h-6v-2H8V8H4V6H0zM1 19h5v-4h6v-3h4v4h-4v2H8v3H1zM59 7h-6v2h-4v3h-5v2h-5v2h8v-2h5v-3h4V9h3zM60 27h-8v-3h-6v-2h-4v4h5v3h7v2h6z','#174739');
  }
  if(ice)for(const [x,y] of [[5,3],[12,15],[4,28],[8,37],[15,5],[38,8],[51,5],[55,31],[45,32],[49,41],[57,13],[47,13],[6,56]])body+=rect(x,y,2,2,'#fff');
 }
 body+='</g>';
 body+=path('M0 66h5v-2h7v-1h9v-2h11v1h9v2h7v3h12v5H0z','#2b282e')+path('M0 66h12v-2h8v2h-6v2H0zm36-3h5v2h7v2h9v1H46v-2H36z',hills);
 const [cloth,shadow,trim]=dress?dress.slice(3):({li:['#fff7de','#b8bfd0','#43649a'],du:['#726659','#493e3a','#c6a275'],cao:['#464956','#252735','#c87837'],qin:['#392c32','#211c29','#ce8534']})[p.id]||signatureColors[p.name]||costumes[(seed>>>5)%costumes.length];
 if(female){
  body+='<g data-hair="'+hair+'" data-accessory="'+accessory+'">';
  if(martial)body+=path('M19 15h-7v2H8v5H5v13H2v8h5v-4h3v-7h3v-9h6z',ink)+rect(10,17,6,3,trim);
  else body+=path('M18 16h17v2h4v11h-2v12h-5v-8H21v9h-8v-7h2V20h3z',ink);
  if(!martial)body+=path('M19 44h17v6h3v6h3v4h4v4H9v-3h3v-5h4v-6h3z',ink)+path('M20 46h15v5h3v6h3v4h2v1H12v-1h3v-5h3v-5h2z',shadow)+rect(14,60,27,2,trim);
 }
 body+=path('M18 59h8v4h-2v2H14v-3h4zm11 0h8v2h4v4H29z',ink);
 body+=path('M19 33h15v2h4v3h3v4h2v10h-4v7h2v3H15v-3h2v-7h-6v-3H9v-8h3v-4h4v-2h3z',ink);
 body+=path('M19 35h14v2h4v3h2v9h-3v6h2v5H18v-3h2V46h-1v4h-6v-2h-2v-6h3v-4h3v-1h2z',cloth);
 body+=path('M19 39h2v8h-2v3h-6v-2h4v-3h2zm12 7h4v7h-2v4h2v3h-6v-8h2zm-8 5h2v6h-2v3h-4v-2h2v-4h2z',shadow);
 body+=path('M21 35h4v3h3v3h2v-2h3v-3h3v4h-2v2h-3v3h-4v-3h-2v-2h-2v-2h-2zM19 46h18v3H19z',trim);
 body+=rect(29,46,4,3,gold)+rect(30,46,2,2,light);
 if(martial||king){
  body+=path('M15 36h7v4h-2v3h-8v-3h3zm19 0h4v2h3v3h2v3h-7v-3h-2z',trim);
  body+=path('M15 37h6v1h-6v2h-2v-1h2zm20 0h3v2h2v1h-3v-2h-2zM21 51h2v7h-2zm12 0h2v7h-2z',gold);
  for(const x of [20,24,28,32])for(const y of [43,51,55])body+=rect(x,y,2,1,light);
  body+=rect(13,44,5,2,trim)+rect(13,46,4,3,skin)+rect(37,45,3,3,skin);
 }
 if(poet&&!female){
  body+='<g class="goblet">';
  body+=path('M33 37h5v-3h3v-3h2v-3h7v5h-3v3h-2v8h-2v4h-4v-3h-3v-3h-3z',ink);
  body+=path('M33 39h6v-3h3v-2h1v9h-2v2h-2v-3h-3z',cloth)+path('M41 34h3v3h-3zm-3 2h3v3h-3z',trim);
  body+=path('M44 29h4v3h-3v2h-2v-3h1z',skin)+path('M41 24h10v3h-2v2h-6v-2h-2z',ink)+rect(43,25,6,2,light)+rect(45,27,2,1,gold);
  body+=rect(13,47,5,2,shade)+'</g>';
 }
 if(female&&!martial){
  body+=path('M18 37h3v9h-3v7h-8v-3H8v-8h3v-3h7zM34 37h4v3h5v3h2v9h-7v-3h-4z',shadow);
  body+=path('M15 38h5v5h-3v7h-6v-7h2v-3h2zm20 1h3v3h4v7h-4v-3h-3z',cloth);
  body+=rect(11,49,7,2,trim)+rect(38,48,6,2,trim)+rect(27,46,2,14,trim);
  if(accessory==='lute'){
   body+=path('M38 23h4v8h-2v6h-2v6h-2v4h2v6h-3v2H24v-2h-2v-6h2v-3h4v-2h4v-5h2v-6h2v-6h2z',wood)+rect(26,46,8,6,'#f5bb69')+rect(29,47,2,4,ink)+rect(32,39,4,5,gold)+rect(37,25,7,2,gold);
  }else if(accessory==='fabric'||accessory==='silk'||accessory==='paper'){
   body+=rect(16,41,23,14,ink)+rect(17,42,21,12,accessory==='paper'?'#ef918a':accessory==='fabric'?'#275481':'#d98b40');
   for(let y=43;y<54;y+=4)body+=rect(18,y,19,1,light);
   for(let x=19;x<37;x+=5)body+=rect(x,45,2,2,paper)+rect(x+2,49,2,2,paper);
  }
  body+=rect(16,46,4,4,skin)+rect(36,45,4,4,skin);
 }
 if(senior||accessory==='scroll'){
  body+=path('M24 40h6v-2h5v-2h8v14h-6v1h-7v2h-6z',ink)+path('M26 41h5v-2h6v-1h4v10h-5v2h-5v1h-5z','#ebc784');
  body+=rect(28,43,1,5,'#91623d')+rect(33,41,1,6,'#91623d')+rect(38,40,1,5,'#91623d')+rect(23,47,4,4,skin)+rect(40,43,4,4,skin);
 }
 body+=path('M19 14h14v2h3v3h2v5h1v6h-2v3h-4v3H22v-2h-4v-3h-3V19h2v-3h2z',ink);
 body+=path('M24 20h9v2h3v3h1v5h-2v2h-4v2h-7v-3h-2v-2h-3v-5h3v-2h2z',skin);
 body+=path('M19 26h2v2h-2zm5 3h1v1h-1z',shade);
 const beard=p.id==='du'||(p.id!=='li'&&p.id!=='cao'&&p.id!=='qin'&&seed%6===0)?'#9c9283':ink;
 body+=path('M23 23h5v1h-5zm9 0h4v1h-4zM25 25h2v3h-2zm8 0h2v3h-2z',ink);

 if(female){
  body+=rect(24,25,1,1,ink)+rect(35,25,1,1,ink)+rect(29,30,3,1,'#ae443d')+rect(22,28,3,1,'#ec9576')+rect(34,28,2,1,'#ec9576');
  body+=path('M17 20h8v2h-3v3h-2v6h-3zm13-1h7v2h2v6h-2v-3h-3v-2h-4z',ink);
 }else if(face==='clean')body+=rect(29,30,4,1,'#a75840');
 else{
  body+='<g class="whiskers">'+path('M28 29h6v1h2v1h-4v-1h-3v1h-3v-1h2z',beard);
  if(face==='short')body+=rect(28,33,5,2,beard)+rect(29,35,3,1,beard);
  if(face==='long'&&p.name!=='关羽')body+=path('M24 30h2v2h3v1h5v-2h2v6h-2v3h-2v3h-3v-2h-3v-4h-2z',beard);
  body+='</g>';
 }
 if(female){
  body+='<g class="hairpin">';
  if(hair==='plume'){
   body+=path('M15 21v-7h3v-3h5V9h8v3h4v3h3v5H20v3h-5z',ink)+path('M17 18v-3h3v-2h4v-2h6v2h4v3h2v2z',cloth);
   body+=path('M24 11V7h-6V5h-5V3h12v2h4v6z','#bc3123')+rect(16,18,22,2,gold)+rect(25,14,5,5,trim)+rect(26,15,3,3,light);
   body+=path('M15 22h3v10h-3v4h-4v-3h2v-8h2z',cloth)+rect(17,27,2,5,gold);
  }else if(hair==='phoenix'){
   body+=path('M13 12h4V8h3v3h3V7h3V4h3v3h3v4h4V8h3v4h4v4h-5v4H17v-4h-4z',gold)+rect(18,15,20,3,'#b5382c')+rect(25,11,6,6,paper)+rect(26,12,4,4,'#b13325');
   for(const x of [13,16,39,42])body+=rect(x,15,1,10,gold)+rect(x-1,25,3,3,paper);
  }else if(hair==='wrap'){
   body+=path('M14 20v-5h3v-3h5v-2h10v3h4v3h3v4h-7v-2H20v3zM15 18h-5v5H7v7h6v-5h3z','#305172')+rect(18,15,15,2,paper)+rect(13,18,5,2,trim);
  }else{
   const bun=(x,y)=>rect(x+2,y,7,11,ink)+rect(x,y+2,11,7,ink)+rect(x+2,y+2,6,2,'#5e4351');
   if(hair==='double')body+=bun(10,9)+bun(29,8);
   else if(hair==='high')body+=bun(20,4)+rect(18,12,14,3,ink);
   else body+=bun(12,7)+bun(18,9);
   body+=rect(13,16,22,1,gold)+rect(10,14,7,5,'#b42f3e')+rect(12,12,3,9,'#e95554')+rect(12,15,3,3,paper)+rect(11,19,1,8,gold)+rect(10,26,3,2,light);
  }
  if(!martial)body+=rect(20,28,1,5,gold)+rect(19,32,3,2,light)+rect(37,28,1,5,gold)+rect(36,32,3,2,light);
  body+='</g></g>';
 }else if(poet){
  body+=path('M17 12h3V9h6v2h2v5h-5v2h-6zm-1 7h4v6h-2v6h-3v3h-4v-3h2v-4h2v-6h-5v-2h3v-2h3z',ink)+rect(18,14,8,2,gold)+rect(19,11,4,1,'#745564');
 }else if(senior){
  body+=path('M16 13h4v-2h12v2h3v2h3v5H15v-5h1z','#312c31')+rect(16,17,21,2,'#675858')+rect(14,20,4,9,'#4c4141');
 }else if(martial){
  body+=path('M15 20v-5h3v-3h5V9h3V7h4v2h4v3h3v4h2v6h-3v-2H20v4h-5v7h-3V20z',ink)+path('M17 19v-3h3v-2h4v-3h8v3h4v5z','#595a65')+path('M16 19h22v2H16zm9-8h5v4h2v2h-8v-3h1z',gold)+rect(27,13,2,4,'#9b2a27')+path('M26 9V7h2V5h6v1h3v2h-6v2z','#ae3628');
 }else{
  body+=path('M16 15h22v6H16zm-4-5h30v5H12z',ink)+rect(13,10,28,1,gold)+rect(18,18,18,1,gold)+rect(26,15,3,3,'#c03528');
  for(let x=14;x<42;x+=4){body+=rect(x,14,1,x<20||x>=38?15:5,gold)+rect(x,x<20||x>=38?28:19,1,2,light)}
 }
 if(!['li','du','cao','qin'].includes(p.id)){
  const mark=martial?trim:king?gold:cloth;
  // A few drifting petals, only where they belong.
  if(scene==='bamboo'||scene==='river'||scene==='moon')for(let i=0;i<4;i++){
   const px=44+i*4,py=56-((seed>>>(i*4))&7);
   body+=rect(px,py,3,1,orn)+rect(px+1,py-1,1,3,light);
  }
  if(martial&&!female)body+=rect(17,16,18,2,mark)+rect(24,12,6,6,gold)+rect(26,13,2,4,orn);
  if(king&&!female)body+=rect(14,12,26,2,trim)+rect(25,15,5,4,gold)+rect(26,16,3,2,orn);
  if(senior&&!p.female)body+=rect(17,17,19,2,trim)+rect(25,16,4,3,mark);
  if(p.name==='关羽'){
   body+=path('M23 31h13v6h-2v6h-2v5h-3v-4h-3v-4h-2v-5h-1z',ink)+rect(28,36,1,6,'#513936');
   body+=path('M15 20v-5h3v-3h5V9h10v3h4v4h2v5H15z',cloth)+rect(17,18,21,2,trim);
  }
  if(p.name==='张飞')body+=path('M19 28h4v4h3v2h7v-2h3v-2h4v5h-2v2h-3v2h-3v2h-3v-2h-4v-1h-3v-3h-3z M22 22h6v2h-4v-1h-2z M32 22h6v1h-2v1h-4z',ink);
  if(p.name==='赵云')body+=path('M15 19h23v2H17v5h-3v-6h1z M19 16v-3h4v-2h2v4h-2v1z M31 11h2v2h3v3h-4v-1h-1z',cloth);

  if(seed%2===0)body='<g transform="translate(60 0) scale(-1 1)">'+body+'</g>';
 }
 return '<svg class="symbol-art" data-face="'+face+'" viewBox="0 0 60 72" role="img" aria-label="'+esc(p.name)+'像素示意" shape-rendering="crispEdges" preserveAspectRatio="xMidYMid slice">'+body+'</svg>';


}
function stats(){
 syncTheme();
 refreshDay();
 byId('total').textContent=state.g+state.l+state.w+state.r;byId('draws').textContent=state.n;byId('points').textContent=points();
 dailyDisplay();
 byId('bookLabel').textContent='图鉴 '+state.owned.size;
 paintFastControls();
}
// Use the catalog flag only; locked slots and transient reel previews stay unlabelled.
function personName(p){
 const mark=typeof p.female!=='boolean'?'':'<svg class="gender-mark" role="img" aria-label="'+(p.female?'女性':'男性')+'" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+
  (p.female?'<circle cx="10" cy="7" r="5"/><path d="M10 12v6M6.5 15h7"/>':
   '<circle cx="7.5" cy="12.5" r="5.5"/><path d="M11.5 8.5 18 2M12 2h6v6"/>')+'</svg>';
 return '<span class="named-person'+(p.name.length>=4?' long-name':'')+'">'+esc(p.name)+mark+'</span>';
}
function miniCard(p,place){
 return '<span class="m-person m-'+place+'" data-tier="'+p.tier+'">'+portrait(p)+'<span class="m-name'+(p.name.length>4?' long':'')+'">'+esc(p.name)+'</span><em class="m-grade">'+p.tier+'</em></span>';
}
let reelClock;
function reelPool(){
 const selected=pool();
 if(!state.spinning){
  const x=state.latest;
  if(x&&state.latestMachine===state.machine&&!selected.includes(x))return [x].concat(selected);
  return selected;
 }
 const unowned=left();
 return unowned.length?unowned:pool();
}
function paintReel(index,items){
 const n=items.length;
 const reel=q('.m-strip');
 if(!reel||!n)return;
 reel.innerHTML=miniCard(items[(index+n-1)%n],'left')+miniCard(items[index%n],'front')+miniCard(items[(index+1)%n],'right');
}
function displayMachine(animate){
 clearInterval(reelClock);
 const items=reelPool(),x=state.latest;
 let index=Math.max(0,items.indexOf(x));
 byId('machineDisplay').innerHTML='<div aria-hidden="true" class="m-window '+(state.spinning?'m-running':animate?'m-release':'')+'"><div class="m-strip"></div></div>';
 paintReel(index,items);
 if(state.spinning&&!motionReduced())
 reelClock=setInterval(()=>paintReel(++index,items),140);
 const c=currency(), n=left().length, busy=state.spinning||state.revealPending;
 const balance=byId('activeCoinBalance');
 const label=!storageReady?'读取余额…':!n?'本机已集齐 · 不扣币':'本机余额 · '+cn(c)+' '+state[c]+' 枚';
 if(balance.textContent!==label)balance.textContent=label;
 byId('draw').classList.toggle('m-busy',state.spinning);
 byId('draw').disabled=!storageReady||busy||!n||!state[c];
 byId('cost').textContent=state.spinning?'翻阅人物…':state.revealPending?'正在出卡…':!n?'已集齐':!state[c]?'余额不足':'投 1 枚'+cn(c);
 byId('handleHint').textContent=busy?'请稍候':!n?'本机不再扣币':!state[c]?'请先领取代币':drawLabel('点击投币或下拉摇杆','本抽');
}
function reveal(animate){
 const x=state.latest;
 byId('reveal').innerHTML='<div class="m-slot">'+(state.spinning?'<span>正在抽取</span>':!x?'<span>出卡口</span>':'<button id="openCard" data-tier="'+x.tier+'" class="m-receipt '+(animate?'m-new':'')+'">'+portrait(x)+'<span>'+esc(x.name)+' · '+edition(x)+'<small>查看人物卡</small></span></button>')+'</div>';
 if(byId('openCard')){
  byId('openCard').disabled=state.revealPending;
  byId('openCard').addEventListener('click',()=>open(x,byId('openCard')));
 }
}
function render(animate=false){
 stats();
 each('[data-tab]',b=>b.setAttribute('aria-pressed',String(b.dataset.tab===state.tab)));
 for(const k of ['hall','book','achieve'])byId(k).hidden=k!==state.tab;
 byId('machines').innerHTML=machines.map(([key,label])=>{
  const available=pool(key).some(p=>!state.owned.has(p.id));
  const c=currency(key);
  const caption=!storageReady?'读取中':!available?'已集齐':cn(c)+' <b>'+state[c]+'</b>';
  return '<button '+(state.spinning||state.revealPending?'disabled ':'')+'class="machine" data-machine="'+key+'" aria-pressed="'+(state.machine===key)+'"><strong>'+label+'</strong><span class="count">'+caption+'</span></button>';
 }).join('');
 displayMachine(animate);
 byId('milestone').textContent=peachMessage()||(state.reward?'文人收藏奖励已达成：文人币 +3':'文人收藏 '+numLit()+'/2，达成后奖励 3 枚文人币');
 reveal(animate);
 if(state.tab==='book')renderBook();
 if(state.tab==='achieve')renderAwards();
}
// Each record is [threshold, awardedPersonId|null]. It lives in the same
// snapshot as the collection, wallet and badges; bonus cards aren't draws.
const scoreSteps=[
 {at:50,g:8},{at:150,special:5},{at:400,ssr:true},{at:800,g:25},
 {at:1200,special:10},{at:1800,ssr:true},{at:2600,g:40},{at:3400,ssr:true}
];
function readScoreGifts(p){
 const receipts=new Map(),free=new Set();
 if(p.schema!==2||p.scoreGifts===undefined)return {receipts,free};
 const log=p.scoreGifts;
 if(!Array.isArray(log)||log.length>scoreSteps.length)throw Error('invalid score gifts');
 const score=p.earned.reduce((sum,id)=>sum+achievementById.get(id).pts,0);
 for(const row of log){
  if(!Array.isArray(row)||row.length!==2)throw Error('invalid score gift');
  const [at,id]=row,step=scoreSteps.find(s=>s.at===at);
  if(!step||at>score||receipts.has(at))throw Error('invalid score tier');
  if(id!==null){
   if(!step.ssr||!p.owned.includes(id)||personById.get(id).tier!=='SSR'||free.has(id))throw Error('invalid free card');
   free.add(id);
  }
  receipts.set(at,id);
 }
 return {receipts,free};
}
function scoreTitle(step){
 if(step.ssr)return people.some(x=>x.tier==='SSR'&&!state.owned.has(x.id))?'随机未收录 SSR ×1':'SSR 已集齐 · 通用币 +30';
 return step.special?'文人币、武将币、帝王币各 +'+step.special:'通用币 +'+step.g;
}
function renderScoreGift(){
 const step=scoreSteps.find(s=>!state.scoreGifts.has(s.at)),score=points();
 const title=byId('scoreTitle'),action=byId('scoreAction');
 title.textContent=step?step.at+' 点 · '+scoreTitle(step):'成就点奖励已全部领取';
 byId('scoreTiers').innerHTML=scoreSteps.map(t=>'<li><strong>'+t.at+' 点</strong><span>'+esc(scoreTitle(t))+'</span><small>'+(state.scoreGifts.has(t.at)?'已领取':score>=t.at?'已达成':'未达成')+'</small></li>').join('');
 action.innerHTML=!step?'':score<step.at?'<span>还差 '+(step.at-score)+' 点</span>':
  '<button type="button" data-score-tier="'+step.at+'" aria-label="领取 '+step.at+' 点奖励">领取</button>';
}
function claimScoreGift(at){
 const step=scoreSteps.find(s=>s.at===at);
 if(!step||state.scoreGifts.has(at)||!storageReady||state.tab!=='achieve'||state.spinning||
    state.revealPending||byId('detail').open||byId('themePicker').open||points()<at)return false;
 const label=scoreTitle(step);
 const candidates=step.ssr?people.filter(x=>x.tier==='SSR'&&!state.owned.has(x.id)):[];
 const card=candidates.length?candidates[Math.floor(Math.random()*candidates.length)]:null;
 state.scoreGifts.set(at,card?card.id:null);
 if(card)state.owned.set(card.id,card);
 else if(step.special){
  for(const k of ['l','w','r'])state[k]=(state[k]||0)+step.special;
 }else state.g+=step.g||30;
 const unlocked=card?selectInkAwards(settleAwards()):[];
 saveProgress();render();
 byId('scoreNote').textContent='已领取 · '+(card?'SSR '+card.name:label);
 const origin=byId('scoreGift');
 if(card)open(card,origin,unlocked,true);
 else{origin.focus({preventScroll:true});showCoinDrop(label);}
 return true;
}
byId('scoreAction').addEventListener('click',e=>{
 const b=e.target.closest('[data-score-tier]');
 if(b)claimScoreGift(Number(b.dataset.scoreTier));
});

function renderAwards(){
 renderScoreGift();
 const rows=achievements.filter(a=>a.id!=='full'||complete(a)).map(a=>({a,done:complete(a)}));
 const completed=rows.filter(r=>r.done).length;
 const searching=!!awards.query;
 const visible=rows.filter(({a})=>searching||(awards.kind==='stories')===!!a.members);
 const visibleDone=visible.filter(r=>r.done).length;
 const list=visible.filter(r=>awards.filter==='all'||r.done===(awards.filter==='done'))
  .filter(({a})=>!searching||[a.name,a.desc,a.story,a.source].filter(Boolean).join(' ').toLowerCase().includes(awards.query))
  .map(row=>Object.assign(row,{near:row.a.members&&!row.done&&row.a.n()===row.a.goal-1?1:0}))
  .sort((x,y)=>y.near-x.near||Number(y.done)-Number(x.done));
 byId('awardStories').setAttribute('aria-pressed',String(awards.kind==='stories'));
 byId('awardMilestones').setAttribute('aria-pressed',String(awards.kind==='milestones'));
 const pages=Math.max(1,Math.ceil(list.length/awards.limit));
 awards.page=Math.max(0,Math.min(pages-1,awards.page));
 byId('achTotal').textContent='已解锁 '+completed+' 项 · '+points()+' 点';
 awardFilters.forEach(([key,id,text])=>{
  const button=byId(id);
  button.setAttribute('aria-pressed',String(key===awards.filter));
  button.textContent=text+(key==='done'?' '+visibleDone:'');
 });
 byId('awardPage').textContent=(awards.page+1)+' / '+pages;
 byId('prevAward').disabled=awards.page===0;
 byId('nextAward').disabled=awards.page===pages-1;
 byId('badges').innerHTML=list.slice(awards.page*awards.limit,(awards.page+1)*awards.limit).map(({a,done})=>{
 const goal=a.goal,amount=Math.min(goal,a.n());
 const missing=!done&&a.members&&amount>0?'<p class="missing">还差：'+a.members.filter(k=>!state.owned.has(k)).map(k=>esc(personById.get(k).name)).join('、')+'</p>':'';
 const themeReward=themeDrops([a]).map(t=>t.name).join('、');
 const story=a.story?'<p class="award-story">'+esc(a.story)+'</p><p class="award-source">出处：'+esc(a.source)+'</p>':'';

 const progress=a.id==='full'?'<div class="award-progress"><span>已达成</span></div>':
 '<div class="award-progress"><progress max="'+goal+'" value="'+(done?goal:amount)+'" aria-label="'+esc(a.name)+'"></progress><span>'+(done?goal:amount)+' / '+goal+'</span><span>'+(done?'已解锁':'进行中')+'</span></div>';
 return '<article class="achievement '+(done?'done':'')+'"><span class="award-mark" aria-hidden="true">'+esc(a.mark||a.name[0])+'</span><div><h3>'+esc(a.name)+' <small>'+a.pts+' 点</small></h3><p>'+esc(awardReason(a))+(walletText(awardWallet(a))?' '+esc(walletText(awardWallet(a))):'')+'</p>'+story+(themeReward?'<p class="theme-award-note">主题奖励：'+esc(themeReward)+'</p>':'')+missing+progress+'</div></article>';
 }).join('')||'<p class="hint no-results">'+(awards.query?'没有找到匹配的成就。':awards.filter==='done'?'尚未解锁成就，先去抽一张卡吧。':'全部成就已解锁。')+'</p>';
}
function changeAwards(n,filter){
 awards.filter=filter||awards.filter;
 awards.page=n;
 renderAwards();
 byId('screen').scrollTop=0;
}
byId('awardStories').addEventListener('click',()=>{awards.kind='stories';changeAwards(0);});
byId('awardMilestones').addEventListener('click',()=>{awards.kind='milestones';changeAwards(0);});
awardFilters.forEach(([key,id])=>byId(id).addEventListener('click',()=>changeAwards(0,key)));
byId('awardSearch').addEventListener('input',e=>{awards.query=e.target.value.trim().toLowerCase();awards.page=0;renderAwards();});
byId('prevAward').addEventListener('click',()=>changeAwards(awards.page-1));
byId('nextAward').addEventListener('click',()=>changeAwards(awards.page+1));
function renderBook(){
 const list=bookCatalog.filter(p=>state.owned.has(p.id)&&
  (book.pool==='all'||p.pools.includes(book.pool))&&(book.tier==='all'||book.tier===p.tier));
 const pages=Math.max(1,Math.ceil(list.length/book.limit));
 book.page=Math.min(pages-1,Math.max(0,book.page));
 byId('bookcount').textContent='已收集 '+list.length+' 位';
 byId('bookPage').textContent=list.length?'第 '+(book.page+1)+' 页':'';
 byId('prevPage').disabled=book.page===0;
 byId('nextPage').disabled=book.page===pages-1;
 byId('cards').innerHTML=list.slice(book.page*book.limit,(book.page+1)*book.limit).map(x=>{
  return '<button class="entry" data-tier="'+x.tier+'" data-person="'+esc(x.id)+'"><span class="folio-portrait">'+portrait(x)+'<span class="grid-tier">'+edition(x)+'</span></span><b>'+personName(x)+' <span class="era-seal">'+esc(x.era)+'</span></b><small>'+esc(x.tags[0])+' · '+esc(x.years.split(' 年')[0])+'</small></button>';
 }).join('')||'<p class="hint no-results">'+(state.owned.size?'这个分类还没有收藏，换个条件看看。':'抽到的人物会收在这里，先去扭一枚吧。')+'</p>';
}
function changePage(n){
 book.page=n;renderBook();
 byId('screen').scrollTop=0;
}
byId('poolFilter').addEventListener('change',e=>{book.pool=e.target.value;changePage(0);});
byId('tierFilter').addEventListener('change',e=>{book.tier=e.target.value;changePage(0);});
byId('prevPage').addEventListener('click',()=>changePage(book.page-1));
byId('nextPage').addEventListener('click',()=>changePage(book.page+1));
function ensurePickup(){
 if(state.tab!=='hall')return;
 const reveal=byId('reveal'), stage=reveal.getBoundingClientRect();
 const screen=byId('screen'),bounds=screen.getBoundingClientRect();
 if(stage.bottom>bounds.bottom-8)screen.scrollTop+=stage.bottom-bounds.bottom+8;
 else if(stage.top<bounds.top)screen.scrollTop+=stage.top-bounds.top;
}
// A tier shares one weight across all its uncollected cards in this machine.
// Exhausted tiers have no entries, so the remaining tiers renormalize naturally.
function drawWeights(candidates){
 const counts=Object.create(null);
 candidates.forEach(p=>{counts[p.tier]=(counts[p.tier]||0)+1;});
 return candidates.map(p=>p.weight/counts[p.tier]);
}
// A guest replaces one draw, never the payment/settlement path. The ordinary
// machine must still have a card, and the same currency is shown before paying.
function nextPeach(){
 const team=achievementById.get('peach').members;
 const missing=team.filter(id=>!state.owned.has(id));
 return missing.length?{due:[8,14,20][team.length-missing.length]-state.n,card:personById.get(missing[0])}:null;
}
function peachGuest(){
 const p=nextPeach();
 return p&&p.due<=1?p.card:null;
}
// Earliest deadline first. All deadlines reset at least six turns apart,
// so only the next job from each stream can fit in a three-turn bottleneck.
// Reserve one slot per job conservatively; Peach hits also clear their own tier.
function drawPlan(local){
 const peach=nextPeach();
 if(peach&&peach.due<=1)return {label:'桃园客串',card:peach.card};
 const jobs=[];
 for(const [tier,due] of [['SR',10-pity.sr],['SSR',25-pity.ssr]]){
  if(due<=3&&people.some(x=>x.tier===tier&&!state.owned.has(x.id)))jobs.push({tier,due});
 }
 if(peach)jobs.push(peach);
 jobs.sort((a,b)=>a.due-b.due||(a.card?1:b.card?-1:0));
 if(!jobs.some((job,i)=>job.due<=i+1))return null;
 // An upcoming Peach may use the next slot, but do not advance its public date.
 const tier=jobs.find(job=>job.tier).tier;
 const candidates=local.filter(x=>x.tier===tier);
 return candidates.length?{label:tier+'保底',candidates}:
  {label:tier+'客串',candidates:left('all').filter(x=>x.tier===tier)};
}
function drawLabel(fallback,prefix=''){
 const plan=drawPlan(left());
 return plan?prefix+plan.label:fallback;
}
function peachMessage(){
 if(state.earned.has('peach'))return '';
 return state.n>=18&&!state.earned.has('peach')&&
  achievementById.get('peach').members.filter(id=>!state.owned.has(id)).length>20-state.n?
  '桃园补领 · 每抽补一位，专机也可遇见。':'新手礼 · 前 20 抽集齐刘关张，专机也有桃园客串。';
}
function draw(){
 if(!storageReady||state.spinning||state.revealPending)return;
 const local=left(), c=currency();if(!local.length||state[c]<1)return;
 if(!fastActive)fastMessage='';
 const plan=drawPlan(local), guest=plan&&plan.card;
 const candidates=plan&&plan.candidates||local;
 const reduced=motionReduced(), spinMs=reduced?50:1400;
 state.spinning=true;byId('status').textContent='';soundDraw(spinMs);render();
 ensurePickup();
 window.setTimeout(()=>{
  let x=guest;
  if(!x){
   const weights=drawWeights(candidates);
   let r=Math.random()*weights.reduce((s,w)=>s+w,0);
   x=candidates.find((p,i)=>(r-=weights[i])<0)||candidates[candidates.length-1];
  }
  state.owned.set(x.id,x);state[c]--;state.n++;recordPity(x);state.latest=x;state.latestMachine=state.machine;state.spinning=false;state.revealPending=true;
  const awardsNow=settleAwards();
  const unlocked=selectInkAwards(awardsNow);
  const welcomeBonus=walletText(sumWallet(awardsNow.filter(a=>['first','four','literature','walk-all-8'].includes(a.id))));
  byId('status').textContent='获得 '+x.name+'，已收进图鉴。'+(welcomeBonus?' 新手奖励：'+welcomeBonus+'。':'');
  render(true);soundReveal(x.tier);saveProgress();
  if(state.tab==='hall')ensurePickup();
  window.setTimeout(()=>{
   state.revealPending=false;
   const viewer=byId('detail'), origin=byId('openCard');
   displayMachine(false);stats();each('[data-machine]',b=>{b.disabled=false;});
   if(origin)origin.disabled=false;
   if(!viewer.open){open(x,origin,unlocked);afterFastDraw(x);}
  },reduced?40:850);
 },spinMs);
}
// Outside #side: a late biography, a retry, or a repaint cannot replay the award.
let inkTimer=null;
function clearInkAward(){
 clearTimeout(inkTimer);inkTimer=null;
 byId('inkAward').hidden=true;
 byId('skinDrop').hidden=true;
 byId('skinDropName').textContent='';
 byId('inkLive').textContent='';
}
function inkReason(a){
 if(a.story)return a.story;
 if(a.members)return '集齐 '+a.members.map(id=>personById.get(id).name).join('、');
 if(a.id==='literature')return '收集 2 位文人机人物';
 return awardReason(a).replace(/[。.]$/,'');
}
function showInkAward(items){
 clearInkAward();
 if(!Array.isArray(items)||!items.length)return;
 const names=items.map(a=>a.name),prize=[];
 const creditLine=walletText(sumWallet(items));
 if(creditLine)prize.push(creditLine);
 prize.push('成就点 +'+items.reduce((n,a)=>n+a.pts,0));
 const title=byId('inkName');
 title.textContent=names[0];
 byId('inkReason').textContent=inkReason(items[0]);
 title.setAttribute('data-size',names[0].length>8?'small':names[0].length>5?'medium':'large');
 byId('inkAlso').textContent=names.length===1?'':names.length===2?'同时达成「'+names[1]+'」':
  '另有「'+names[1]+'」等 '+(names.length-1)+' 项达成';
 byId('inkPrize').textContent=prize.join('  ·  ');
 // Only freshly settled awards can produce a drop. Stored themes, flips and
 // card-detail retries never enter this path. Reuse the non-modal ink layer.
 const drops=themeDrops(items);
 if(drops.length){
  byId('skinDropName').textContent=drops.length===1?drops[0].name:drops[0].name+'等 '+drops.length+' 款';
  byId('skinDropSeal').textContent=Array.from(drops[0].name)[0];
  byId('skinDrop').hidden=false;
 }
 const gift=drops.length?'。获得新主题：'+drops.map(s=>s.name).join('、')+'。可在主题中换装。':'';
 byId('inkLive').textContent=names.join('、')+'达成。'+inkReason(items[0])+'。'+prize.join('，')+gift;
 byId('inkAward').hidden=false;
 inkTimer=setTimeout(clearInkAward,drops.length?4800:items.length>1?4200:3600);
}
function open(x,origin,notice,fromBook=false){
 if(byId('detail').open)return;
 state.fromBook=fromBook;cardGesture=null;
 cancelPage();
 state.active=x;state.back=false;state.openedFrom=origin;
 byId('detail').showModal();side();byId('side').scrollTop=0;byId('dialogtitle').focus({preventScroll:true});
 showInkAward(notice);
}
// One mirrored, non-interactive cloud fret per corner. The rails stay fixed
// outside the scrolling card pane, even when a long biography is open.
const goldKnot='<svg class="gold-knot" viewBox="0 0 48 48" focusable="false">'+
 '<path fill="#67320d" stroke="#4d2208" d="M0 0H48L43 5H32L27 10H19V15H15V19H10V27L5 32V43L0 48Z"/>'+
 '<path fill="#f7bb3c" d="M1 1H47L44 4H31L26 9H16V16H9V26L4 31V44L1 47Z"/>'+
 '<path fill="#fff1a1" d="M2 2H44L42 3H29L25 7H14V14H7V25L3 29V42L2 44Z"/>'+
 '<path fill="none" stroke="#98500d" stroke-width="1.6" d="M5 16V26L3 28M16 5H26L28 3M9 19H13V22H10M19 9V13H22V10"/>'+
 '<path fill="none" stroke="#ffdf70" stroke-width="1.5" d="M7 15V24H15V18H11V21M15 7H24V15H18V11H21"/>'+
 '<path fill="#a45c12" stroke="#fff8bf" d="M10 2L18 10L10 18L2 10Z"/>'+
 '<path fill="#b12b17" stroke="#ffd65e" stroke-width="1.5" d="M10 5L15 10L10 15L5 10Z"/>'+
 '<path fill="#fff3c9" d="M10 7L11 9L8 10Z"/></svg>';
function side(){
 const x=state.active;
 byId('detail').setAttribute('data-tier',x.tier);
 byId('frameLace').innerHTML=x.tier==='SSR'?goldKnot.repeat(4):'';
 byId('dialogtitle').textContent=x.name+' · '+(state.back?'故事':'人物大卡');
 const detail=cardDetail(x.id);
 if(!detail){
  placeholder(x,false);
  requestPage(x);
  return;
 }
 const marks=x.tags.map(t=>'<span class="badge">'+esc(t)+'</span>').join('');
 const poem=Array.isArray(detail.lines)&&detail.lines.length?'<div class="poem refined"><span>'+detail.lines.map(esc).join('<br>')+'</span><small>本局<br>题诗</small></div>':'';
 const hook=detail.hook?'<p class="legend storyhook">'+esc(detail.hook)+'</p>':'';
 const reason='<p class="tier-reason"><b>'+edition(x)+'</b> '+esc(detail.whyTier)+'</p>';
 const f='<div class="folio-head"><span>历史扭蛋局 · 人物志</span><span>收藏卡</span></div>'+
  '<div class="front-layout">'+portrait(x)+'<div class="front-info"><div class="edition"><span class="rarity">'+edition(x)+'</span></div>'+
  '<h2>'+personName(x)+' <span class="era-seal">'+esc(x.era)+'</span></h2><p class="years">'+esc(x.years)+'</p><div class="badges">'+marks+'</div>'+
  '<p class="shortlife">'+esc(detail.summary)+'</p></div></div><div class="cardfacts"><dl class="factlist">'+
  detail.high.map(([l,v])=>'<div><dt>'+esc(l)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl></div>'+poem+hook+reason;
 const b='<div class="card-back"><h2>'+personName(x)+' · 生平小传</h2><p class="bio">'+esc(detail.bio)+'</p>'+
  detail.notes.map(([l,v])=>'<h3>'+esc(l)+'</h3><p>'+esc(v)+'</p>').join('')+
  '<p class="sources">参阅：'+detail.sources.map(s=>esc(s.title)).join(' · ')+'</p></div>';
 byId('side').innerHTML='<article class="card-inner flip" data-tier="'+x.tier+'">'+(state.back?b:f)+'</article>';
 byId('flipHint').textContent=state.back?'轻点翻回正面，上下滑动读小传':'轻点卡面翻转，查看人物详情';
 cardActionState();
}
byId('machines').addEventListener('click',e=>{const b=e.target.closest('[data-machine]');if(!b||state.spinning||state.revealPending)return;state.machine=b.dataset.machine;state.latest=null;byId('status').textContent='';render();q('[data-machine="'+state.machine+'"]').focus()});
byId('draw').addEventListener('click',draw);
let mGrip=null;
const mPull=byId('mPull');
mPull.addEventListener('pointerdown',e=>{
 if(fastActive||byId('draw').disabled||mGrip||e.button!==0||!e.isPrimary)return;
 mGrip={id:e.pointerId,y:e.clientY};if(mPull.setPointerCapture)mPull.setPointerCapture(e.pointerId);
});
mPull.addEventListener('pointermove',e=>{
 if(!mGrip||mGrip.id!==e.pointerId)return;
 mPull.style.setProperty('--pull',Math.max(0,Math.min(40,e.clientY-mGrip.y))+'px');
});
function releaseLever(e){
 if(!mGrip||e.pointerId!==mGrip.id)return;
 mGrip=null;mPull.style.removeProperty('--pull');
}
mPull.addEventListener('pointerup',e=>{
 if(!mGrip||e.pointerId!==mGrip.id)return;
 const pulled=e.clientY-mGrip.y>=14;
 releaseLever(e);
 if(pulled)draw();
});
mPull.addEventListener('pointercancel',releaseLever);mPull.addEventListener('lostpointercapture',releaseLever);

// Theme picker: display unlocks from the achievement ledger. Never credit an award here.
bootSignal('controls');
const themeDialog=byId('themePicker');
const themeTrigger=byId('themeButton');
const themeArt={
 classic:'<circle cx="32" cy="22" r="16" fill="#ffd78d"/><path d="M1 39 11 24 22 34 39 19 54 34 62 25 68 50H0Z" fill="#5b3729"/><path d="M9 26Q19 28 32 13 44 28 55 26L49 31H15Z" fill="#205550" stroke="#ffdb90"/><path d="M19 31H45V45H19Z" fill="#8e2b24"/><path d="M24 45V32m7 13V32m8 13V32" stroke="#f7c66c" stroke-width="2"/>',
 tech:'<path d="M-2 12H14L22 20M66 12H50L42 20M-2 36H14L22 28M66 36H50L42 28" stroke="#699efe" fill="none"/><path d="M32 4 50 14V34L32 44 14 34V14Z" stroke="#51dfff" stroke-width="2" fill="#102c54"/><path d="M23 13H41M23 35H41M25 13Q25 20 32 24 39 28 39 35H25Q25 28 32 24 39 20 39 13Z" stroke="#fce5a7" stroke-width="1.8" fill="none"/><path d="m27 33 5-4 5 4Z" fill="#fce5a7"/>',
 cute:'<circle cx="11" cy="10" r="4" fill="#fff2cf"/><circle cx="57" cy="36" r="6" fill="#ffa89a"/><path d="M11 29 14 7 26 15Q32 13 38 15L50 7 53 29Q51 43 32 43T11 29" fill="#ffefd8" stroke="#a15535" stroke-width="1.5"/><path d="m17 13 6 4-7 3Zm30 0-6 4 7 3Z" fill="#f39888"/><path d="M20 26q3-5 6 0m12 0q3-5 6 0M28 31q2 4 4 0 2 4 4 0" stroke="#82452e" stroke-width="1.7" fill="none" stroke-linecap="round"/><path d="M29 28H35L32 32Z" fill="#d4756b"/>',
 war:'<circle cx="43" cy="18" r="14" fill="#ed6048"/><path d="M0 33 16 24 28 31 46 20 65 30V49H0Z" fill="#692729"/><path d="M0 40 15 35V26H19V30H24V26H28V34H39V26H43V30H48V26H52V36L65 40V49H0Z" fill="#201c29"/><path d="M18 34 15 8" stroke="#ffd9a2" stroke-width="1.4"/><path d="M15 8Q23 4 31 11L39 11 34 14 39 18Q29 21 16 17Z" fill="#c63628"/>',
 shu:'<path d="M0 32 14 20 25 29 48 9 64 28V48H0Z" fill="#70ae91"/><path d="M0 41 18 29 33 40 55 24 67 31V48H0Z" fill="#144636"/><path d="M17 44 13 4" stroke="#ffe0a0" stroke-width="2"/><path d="M14 9C26 2 37 13 53 7L49 16 55 28Q43 35 16 30Z" fill="#15583e" stroke="#ffcf78" stroke-width="1.4"/><text x="33" y="26" fill="#ffe5ac" text-anchor="middle" font-family="serif" font-size="17" font-weight="bold">蜀</text><path d="M5 21Q9 15 13 20 8 26 5 21M51 36Q59 31 59 37 55 41 51 36" fill="#ffc0c0"/>'
};
function themePreview(t){
 if(themeArt[t.id])return themeArt[t.id];
 return '<rect width="64" height="48" fill="'+esc(t.tint)+'"/><path d="M3 41 13 16 32 5 51 16 61 41Z" fill="none" stroke="'+esc(t.light)+'" stroke-width="1" opacity=".78"/><path d="M5 39h54" stroke="'+esc(t.light)+'" opacity=".54"/><circle cx="32" cy="24" r="14" fill="none" stroke="'+esc(t.light)+'" opacity=".5"/><text x="32" y="32" text-anchor="middle" font-family="serif" font-size="20" fill="'+esc(t.light)+'">'+esc(t.mark)+'</text>';
}
const themeBlurb={classic:'朱漆金瓦',tech:'星轨与时光沙漏',cute:'猫咪的粉色乐园',war:'血月下的荒城',shu:'桃花飞落，蜀旗飘扬'};
let pickerNew=new Set(),pickerScope='owned';
function renderThemePicker(){
 const active=currentTheme(),equipped=THEMES.find(t=>t.id===active);
 const fresh=hasUnreadThemes();
 themeTrigger.disabled=!storageReady||state.spinning||state.revealPending;
 byId('themeNew').hidden=!fresh;
 themeTrigger.setAttribute('aria-label','主题，当前'+(equipped?equipped.name:'经典')+(fresh?'，有新主题':''));
 if(!themeDialog.open)return;
 const sorted=THEMES.slice().sort((a,b)=>Number(pickerNew.has(b.id))-Number(pickerNew.has(a.id)));
 byId('themesOwned').setAttribute('aria-pressed',String(pickerScope==='owned'));
 byId('themesEarned').setAttribute('aria-pressed',String(pickerScope==='earn'));
 const rows=sorted.filter(t=>pickerScope==='owned'?themeOwned(t.id):!!t.achievement).map(t=>{
  const owned=themeOwned(t.id),chosen=t.id===active;
  const caption=owned?(t.blurb||themeBlurb[t.id]||t.name):'达成「'+t.rewardName+'」解锁';
  const label=chosen?'使用中':owned?'换上':'未解锁';
  return '<button type="button" data-outfit="'+esc(t.id)+'" aria-pressed="'+chosen+'"'+(owned?'':' disabled')+'>'+
   '<span class="theme-art" aria-hidden="true"><svg viewBox="0 0 64 48" width="64" height="48">'+themePreview(t)+'</svg></span>'+
   '<span class="theme-name"><strong>'+esc(t.name)+'</strong>'+(pickerNew.has(t.id)?'<em>新</em>':'')+'<small>'+esc(caption)+'</small></span>'+
   '<span class="theme-action">'+label+'</span></button>';
 }).join('');
 const choices=byId('themeChoices');
 if(choices.innerHTML!==rows)choices.innerHTML=rows;
}
function showThemePicker(){
 if(!storageReady||state.spinning||state.revealPending||themeDialog.open||byId('detail').open)return;
 pickerNew=new Set(THEMES.filter(t=>themeUnread(t.id)).map(t=>t.id));
 pickerScope=pickerNew.size?'earn':'owned';
 themeDialog.showModal();
 themeTrigger.setAttribute('aria-expanded','true');
 renderThemePicker();
 byId('themeChoices').scrollTop=0;
 byId('themeHeading').focus({preventScroll:true});
 if(pickerNew.size)markThemesSeen();
}
themeTrigger.addEventListener('click',showThemePicker);
function filterThemePicker(scope){
 pickerScope=scope;renderThemePicker();byId('themeChoices').scrollTop=0;
}
byId('themesOwned').addEventListener('click',()=>filterThemePicker('owned'));
byId('themesEarned').addEventListener('click',()=>filterThemePicker('earn'));
byId('themeDismiss').addEventListener('click',()=>themeDialog.close());
byId('themeChoices').addEventListener('click',event=>{
 const item=event.target.closest('[data-outfit]');
 if(!item||!themeDialog.open||!storageReady||state.spinning||state.revealPending)return;
 const id=item.dataset.outfit;
 if(themeOwned(id)&&(id===currentTheme()||setTheme(id)))themeDialog.close();
});
themeDialog.addEventListener('close',()=>{
 if(themeDialog.open)return;
 pickerNew.clear();
 themeTrigger.setAttribute('aria-expanded','false');
 if(!byId('detail').open)themeTrigger.focus({preventScroll:true});
});

// The footer disclosures share one open slot and never change the save.
const guideSections=[['rulesButton','rulesPanel'],['disclaimerButton','disclaimerPanel']];
guideSections.forEach(([key,target])=>byId(key).addEventListener('click',()=>{
 const expanded=byId(target).hidden;
 for(const [button,panel] of guideSections){
  const visible=expanded&&panel===target;
  byId(panel).hidden=!visible;
  byId(button).setAttribute('aria-expanded',String(visible));
 }
 if(expanded){
  const screen=byId('screen');
  const start=byId(target).getBoundingClientRect().top;
  const visibleEnd=screen.getBoundingClientRect().bottom;
  // Reveal the first lines without jumping the entire panel past its controls.
  if(visibleEnd-start<65)screen.scrollTop+=65-(visibleEnd-start);
 }
}));
// Original offline pentatonic loop and two short draw cues. No audio context
// or background timer is created until an explicit tap on the sound control.
const audioButton=byId('soundButton');
let audioWanted=false,audioCtx=null,audioMaster=null,audioTimer=null,audioTicket=0,audioReady=false;
let audioEvent=0,audioOrigin=0,audioNoiseBuffer=null;
const audioVoices=new Set();
const beatLength=.57;
// Four different four-bar phrases: a sparse call, a bell answer, a low
// walking bridge, then room to breathe before returning to the opening.
const bgBars=[
 [46,[[0,70],[.75,72],[1.5,75],[2.75,72],[3.5,70]]],
 [51,[[0,67],[1.5,70],[2,72],[3.25,75]]],
 [48,[[.25,77],[1,75],[2.5,72],[3.25,67]]],
 [53,[[0,65],[1.25,67],[2,70]]],
 [51,[[0,75],[.5,77],[1.25,79],[2.75,82],[3.5,79]]],
 [48,[[.25,77],[1,75],[1.75,72],[3,75]]],
 [53,[[0,77],[1.5,82],[2.25,84],[3.25,79]]],
 [46,[[.25,77],[1.25,75],[2.5,70]]],
 [43,[[0,63],[.75,67],[1.5,70],[2.25,72],[3.5,67]]],
 [46,[[0,65],[1,67],[2.25,70],[3,75]]],
 [48,[[.25,72],[1,75],[1.75,77],[2.75,75],[3.5,70]]],
 [51,[[0,67],[1.5,70],[2.5,75]]],
 [51,[[0,79],[1.5,77],[2.25,75],[3.5,72]]],
 [46,[[0,70],[.75,72],[2,77],[3.25,75]]],
 [48,[[.25,72],[1.25,70],[2.75,67]]],
 [46,[[0,65],[1.25,63],[2.75,70]]]
];
const bgLoop=4*bgBars.length*beatLength;
const bgScore=[];
bgBars.forEach(([bass,notes],bar)=>{
 const at=bar*4, part=Math.floor(bar/4);
 bgScore.push([at,bass,.84,part===2?.066:.048,'sine']);
 if(part===1||part===2)bgScore.push([at+2,bass+7,.53,.034,'sine']);
 notes.forEach(([step,note],i)=>{
  const accent=i===0||step%2===0;
  bgScore.push([at+step,note,accent?.64:.37,accent?.078:.052,part===1&&i%3===1?'sine':'triangle']);
  if((part===1&&i%2===0)||(part===3&&i===0))bgScore.push([at+step+.04,note+12,.58,.020,'sine']);
  if((part===2&&i===1)||(part===0&&i===notes.length-1&&step<3.5))bgScore.push([at+step+.37,note+7,.39,.019,'sine']);
 });
});
bgScore.sort((a,b)=>a[0]-b[0]);
function paintSound(){
 audioButton.setAttribute('aria-pressed',String(audioWanted));
 byId('soundCaption').textContent=audioWanted?'声音开':'静音';
}
function soundReady(){
 return audioWanted&&audioReady&&audioCtx&&audioCtx.state==='running'&&!document.hidden;
}
function audioNote(note,when,seconds,volume,shape){
 let osc=null,envelope=null;
 try{
  osc=audioCtx.createOscillator();envelope=audioCtx.createGain();
  osc.type=shape||'triangle';
  osc.frequency.setValueAtTime(440*Math.pow(2,(note-69)/12),when);
  envelope.gain.setValueAtTime(.0001,when);
  envelope.gain.exponentialRampToValueAtTime(volume,when+.012);
  envelope.gain.exponentialRampToValueAtTime(.0001,when+seconds);
  osc.connect(envelope);envelope.connect(audioMaster);
  audioVoices.add(osc);
  osc.onended=()=>{audioVoices.delete(osc);osc.disconnect();envelope.disconnect();};
  osc.start(when);osc.stop(when+seconds+.02);
 }catch(_){
  // An unsupported host should never prevent a draw.
  if(osc){audioVoices.delete(osc);try{osc.disconnect();}catch(_){}}
  if(envelope)try{envelope.disconnect();}catch(_){}
 }
}
function musicWhen(){
 return audioOrigin+bgScore[audioEvent][0]*beatLength;
}
function nextMusicEvent(){
 if(++audioEvent===bgScore.length){audioEvent=0;audioOrigin+=bgLoop;}
}
function scheduleMusic(){
 if(!soundReady()){audioTimer=null;return;}
 const now=audioCtx.currentTime;
 // Skip missed events rather than replaying them when a throttled tab wakes.
 if(now-audioOrigin>=bgLoop){audioOrigin+=Math.floor((now-audioOrigin)/bgLoop)*bgLoop;audioEvent=0;}
 while(musicWhen()<now-.01)nextMusicEvent();
 while(musicWhen()<now+.34){
  const [,note,length,volume,shape]=bgScore[audioEvent];
  audioNote(note,Math.max(musicWhen(),now+.006),length,volume,shape);
  nextMusicEvent();
 }
 audioTimer=setTimeout(scheduleMusic,150);
}
function stopSound(){
 audioTicket++;audioReady=false;clearTimeout(audioTimer);audioTimer=null;
 if(!audioCtx||!audioMaster)return;
 const t=audioCtx.currentTime;
 const gain=audioMaster.gain;
 gain.cancelScheduledValues(t);gain.setValueAtTime(0,t);
 for(const voice of audioVoices){
  try{voice.stop(t);}catch(_){}
 }
 audioVoices.clear();
 if(audioCtx.state!=='closed')try{Promise.resolve(audioCtx.suspend()).catch(()=>{});}catch(_){}
}
function startSound(){
 if(!audioWanted||document.hidden)return;
 const AudioEngine=window.AudioContext||window.webkitAudioContext;
 if(!AudioEngine){audioWanted=false;paintSound();return;}
 const ticket=++audioTicket;
 const failed=()=>{
  if(ticket!==audioTicket)return;
  audioWanted=false;stopSound();paintSound();
 };
 try{
  if(!audioCtx||audioCtx.state==='closed'){
   const ctx=new AudioEngine(), master=ctx.createGain();
   master.gain.value=0;
   master.connect(ctx.destination);
   audioCtx=ctx;audioMaster=master;audioNoiseBuffer=null;
  }
  // resume() is called synchronously within the tap handler on first enable
  // so Safari's gesture gate is satisfied. Handle hidden/toggle races by ID.
  Promise.resolve(audioCtx.resume()).then(()=>{
   if(ticket!==audioTicket||!audioWanted||document.hidden)return;
   if(audioCtx.state!=='running'){failed();return;}
   audioReady=true;
   const t=audioCtx.currentTime;
   audioMaster.gain.cancelScheduledValues(t);
   audioMaster.gain.setValueAtTime(0,t);
   audioMaster.gain.linearRampToValueAtTime(.56,t+.075);
   clearTimeout(audioTimer);audioOrigin=t+.055;audioEvent=0;scheduleMusic();
  },failed);
 }catch(_){failed();}
}
// One short reusable textures buffer. Its local seed is separate from the
// game's random draws, so enabling sound cannot affect which cards come out.
function audioNoise(when,seconds,volume,fromHz,toHz,rate){
 let src=null, tone=null, envelope=null;
 try{
  if(!audioNoiseBuffer){
   const sampleRate=audioCtx.sampleRate;
   audioNoiseBuffer=audioCtx.createBuffer(1,Math.ceil(sampleRate*.42),sampleRate);
   const samples=audioNoiseBuffer.getChannelData(0);
   let seed=207548;
   for(let i=0;i<samples.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    samples[i]=(seed/4294967296)*2-1;
   }
  }
  src=audioCtx.createBufferSource();src.buffer=audioNoiseBuffer;
  src.playbackRate.value=rate||1;
  tone=audioCtx.createBiquadFilter();tone.type='bandpass';tone.Q.value=1.1;
  tone.frequency.setValueAtTime(fromHz,when);
  tone.frequency.exponentialRampToValueAtTime(toHz,when+seconds);
  envelope=audioCtx.createGain();
  envelope.gain.setValueAtTime(.0001,when);
  envelope.gain.linearRampToValueAtTime(volume,when+.009);
  envelope.gain.exponentialRampToValueAtTime(.0001,when+seconds);
  src.connect(tone);tone.connect(envelope);envelope.connect(audioMaster);
  audioVoices.add(src);
  src.onended=()=>{audioVoices.delete(src);src.disconnect();tone.disconnect();envelope.disconnect();};
  src.start(when);src.stop(when+seconds+.02);
 }catch(_){
  if(src){audioVoices.delete(src);try{src.disconnect();}catch(_){}}
  if(tone)try{tone.disconnect();}catch(_){}
  if(envelope)try{envelope.disconnect();}catch(_){}
 }
}
function soundDraw(ms){
 if(!soundReady())return;
 const t=audioCtx.currentTime+.014;
 audioNote(83,t,.10,.086,'sine');
 audioNote(91,t+.020,.061,.036,'sine');
 const rhythm=ms<120?[.36]:[.09,.15,.21,.28,.36,.44,.53,.63,.74,.86,.95];
 rhythm.forEach((step,i)=>{
  const at=t+(ms/1000)*step, bright=ms<120?true:i%3!==2;
  audioNoise(at,.031,bright?.14:.12,bright?1720:990,bright?1050:720,1+(i%3)*.07);
  audioNote(bright?69-(i%3):54,at,.034,bright?.035:.052,'sine');
 });
}
function soundReveal(tier){
 if(!soundReady())return;
 const t=audioCtx.currentTime+.016;
 audioNoise(t,.074,.19,1060,490,.88);
 audioNote(51,t,.14,.10,'sine');
 audioNote(70,t+.035,.21,.108);audioNote(77,t+.095,.27,.085,'sine');
 if(tier==='SR'||tier==='SSR')audioNote(tier==='SSR'?89:82,t+.16,.39,.075,'sine');
 if(tier==='SSR')audioNote(94,t+.218,.40,.050,'sine');
}
function soundFlip(){
 if(!soundReady())return;
 const t=audioCtx.currentTime+.016;
 audioNoise(t,.116,.19,2400,675,1.14);
 audioNoise(t+.055,.082,.105,1850,970,.88);
 audioNote(57,t+.083,.080,.033,'sine');
}
audioButton.addEventListener('click',()=>{
 audioWanted=!audioWanted;paintSound();
 if(audioWanted)startSound();else stopSound();
});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)stopSound();else if(audioWanted)startSound();
});
if(typeof window.addEventListener==='function'){
 window.addEventListener('pagehide',stopSound);
 window.addEventListener('pageshow',e=>{if(e.persisted&&audioWanted&&!audioReady)startSound();});
}
paintSound();

byId('daily').addEventListener('click',()=>{if(!promptCoinReward(true))claimDaily();});
if(xhsWelcome){
 byId('welcomeClaim').addEventListener('click',claimDaily);
 byId('welcomeLater').addEventListener('click',()=>byId('welcomeCoins').close());
}

function switchTab(next){
 if(state.spinning||state.revealPending)return;
 if(fastActive&&next!==state.tab)stopFast();
 const screen=byId('screen');
 offsets[state.tab]=next===state.tab?0:screen.scrollTop;
 state.tab=next;
 screen.setAttribute('aria-label',screens[next]);
 render();
 screen.scrollTop=offsets[next];
}
each('[data-tab]',b=>b.addEventListener('click',()=>switchTab(b.dataset.tab)));
// WebViews without dynamic viewport units must track browser chrome on resize.
if(window.addEventListener&&!(window.CSS&&typeof window.CSS.supports==='function'&&window.CSS.supports('height','100dvh'))){
 const fit=()=>byId('phone').style.setProperty('--phone-height',window.innerHeight+'px');
 fit();
 window.addEventListener('resize',fit);
}

const viewer=byId('detail'),cardPane=byId('side'),cardAction=byId('cardAction');
let cardGesture=null;
let fastActive=false,fastTicket=0,fastTimer=null,fastSecond=0,fastMessage='';
let swallowFastClick=false,swallowTimer=null;
const fastFromCard=byId('fastFromCard'),fastFromHall=byId('fastFromHall'),fastNotice=byId('fastNotice');
function mayDrawAgain(){
 return storageReady&&state.tab==='hall'&&!state.spinning&&!state.revealPending&&
   state[currency()]>0&&left().length>0;
}
function paintFastControls(){
 const unlocked=state.n>=100,showCard=unlocked&&!state.fromBook;
 viewer.classList.toggle('fast-ready',showCard&&!fastActive);
 fastFromHall.hidden=!unlocked;
 fastFromHall.disabled=!unlocked||fastActive||!mayDrawAgain();
 fastFromCard.hidden=!showCard||fastActive;
 fastFromCard.disabled=!showCard||!mayDrawAgain();
 const message=fastSecond?fastSecond+' 秒后继续 · 点屏停止':fastMessage;
 fastNotice.hidden=!showCard||!message;
 fastNotice.textContent=fastNotice.hidden?'':message;
}
function stopFast(message=''){
 fastTicket++;
 clearTimeout(fastTimer);fastTimer=null;fastActive=false;fastSecond=0;fastMessage=message;
 paintFastControls();
}
function startFast(fromCard){
 if(fastActive||state.n<100||document.hidden||!mayDrawAgain()||
    (fromCard?(!viewer.open||state.fromBook||!state.active):viewer.open))return;
 fastTicket++;fastActive=true;fastSecond=0;fastMessage='';
 if(fromCard){if(!continueFromCard())stopFast();}else{draw();if(!state.spinning)stopFast();}
}
function afterFastDraw(card){
 if(!fastActive)return;
 if(card.tier==='SSR'){stopFast('抽到 SSR，快抽已停止');return;}
 if(document.hidden||!mayDrawAgain()){
  stopFast(document.hidden?'已暂停快抽':'余额不足或卡池已集齐，快抽已停止');
  return;
 }
 const ticket=fastTicket;
 const step=leftSeconds=>{
  if(ticket!==fastTicket||!fastActive)return;
  if(document.hidden||!viewer.open||state.active!==card||!mayDrawAgain()){stopFast();return;}
  if(leftSeconds===0){fastSecond=0;if(!continueFromCard())stopFast();return;}
  fastSecond=leftSeconds;paintFastControls();
  fastTimer=window.setTimeout(()=>step(leftSeconds-1),1000);
 };
 step(2);
}
fastFromCard.addEventListener('click',()=>startFast(true));
fastFromHall.addEventListener('click',()=>startFast(false));
// Capture before the card, lever, or continue button can handle the tap.
document.addEventListener('pointerdown',e=>{
 if(!fastActive)return;
 stopFast('已暂停快抽');
 swallowFastClick=true;clearTimeout(swallowTimer);
 swallowTimer=setTimeout(()=>{swallowFastClick=false;},650);
 e.stopImmediatePropagation();
},true);
document.addEventListener('click',e=>{
 if(!fastActive&&!swallowFastClick)return;
 if(fastActive)stopFast('已暂停快抽');
 swallowFastClick=false;clearTimeout(swallowTimer);
 e.preventDefault();e.stopImmediatePropagation();
},true);
document.addEventListener('keydown',e=>{
 if(fastActive&&e.key==='Escape'){stopFast('已暂停快抽');e.preventDefault();e.stopImmediatePropagation();}
},true);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&fastActive)stopFast('已暂停快抽');});
if(typeof window.addEventListener==='function')window.addEventListener('pagehide',()=>{if(fastActive)stopFast();});


function cardActionState(){
 const browsing=state.fromBook, coin=currency();
 const reason=browsing?'':!left().length?'已集齐':state[coin]<1?'余额不足':
  !storageReady||state.spinning||state.revealPending?'请稍候':'';
 cardAction.disabled=!!reason;
 cardAction.textContent=browsing?(state.tab==='achieve'?'返回成就':'返回图鉴'):reason||'继续抽卡';
 byId('nextCost').textContent=browsing?'':reason?'':((drawLabel('下一抽'))+' · 1 枚'+cn(coin));
 paintFastControls();
}
function flipCard(){
 if(!viewer.open||!state.active)return;
 if(!cardDetail(state.active.id)){
  if(!pendingPage)side();
  return;
 }
 clearInkAward();state.back=!state.back;soundFlip();side();
 cardPane.scrollTop=0;cardPane.focus({preventScroll:true});
}
// Leave vertical pans, pinch gestures, text selection and native momentum scrolling
// to the host. Some touch WebViews still dispatch a click after a cancelled drag.
function trackCard(e){
 const g=cardGesture;
 if(!g)return;
 if(g.id!==e.pointerId||Math.abs(e.clientX-g.x)>8||Math.abs(e.clientY-g.y)>8||
    Math.abs(cardPane.scrollTop-g.scroll)>3||e.timeStamp-g.at>500)g.block=true;
}
cardPane.addEventListener('pointerdown',e=>{
 if(e.isPrimary===false||e.button!==0){cardGesture={block:true};return;}
 cardGesture={id:e.pointerId,x:e.clientX,y:e.clientY,at:e.timeStamp,scroll:cardPane.scrollTop,block:false};
});
cardPane.addEventListener('pointermove',trackCard);
cardPane.addEventListener('pointerup',trackCard);
cardPane.addEventListener('pointercancel',()=>{cardGesture={block:true};});
cardPane.addEventListener('contextmenu',()=>{cardGesture={block:true};});
cardPane.addEventListener('click',e=>{
 const g=cardGesture;
 cardGesture=null;
 if(!e.target.closest('.card-inner')||(g&&(g.block||Math.abs(cardPane.scrollTop-g.scroll)>3)))return;
 const selection=window.getSelection&&window.getSelection();
 if(selection&&!selection.isCollapsed)return;
 flipCard();
});
cardPane.addEventListener('keydown',e=>{
 if(e.key!=='Enter'&&e.key!==' ')return;
 if(e.repeat||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
 e.preventDefault();flipCard();
});
byId('cards').addEventListener('click',e=>{
 const b=e.target.closest('[data-person]');
 if(b)open(state.owned.get(b.dataset.person),b,'',true);
});
byId('close').addEventListener('click',()=>viewer.close());
function continueFromCard(){
 if(!viewer.open||!state.active||state.fromBook||!mayDrawAgain())return false;
 // The close event arrives asynchronously; clear the previous card first.
 clearInkAward();cancelPage();state.openedFrom=null;state.active=null;
 viewer.close();draw();
 return true;
}
cardAction.addEventListener('click',()=>{
 if(!viewer.open||!state.active)return;
 if(state.fromBook){viewer.close();return;}
 continueFromCard();
});
viewer.addEventListener('close',()=>{
 // The native close event is queued and may arrive after the next reveal.
 if(viewer.open||!state.active)return;
 stopFast();
 clearInkAward();cancelPage();const origin=state.openedFrom;
 state.active=null;state.openedFrom=null;cardGesture=null;
 if(origin&&origin.isConnected)origin.focus({preventScroll:true});
 else byId('draw').focus({preventScroll:true});
});
bootSignal('screen');
render();
startProgress();
setInterval(()=>{if(!document.hidden)rewardTick();},1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshDay();stats();promptCoinReward();}});
