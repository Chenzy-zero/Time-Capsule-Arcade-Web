/* Small independent startup watchdog; no storage or networking. */
(function (w,d) {
 'use strict';
 var stage='entry',done=false,missingCatalog=false;
 var status=d.getElementById('saveStatus'),retry=d.getElementById('retryBoot');
 if(!status||!retry||typeof w.addEventListener!=='function')return;
 function show(code,message){
   if(done)return;
   status.textContent=message+'（'+code+'）';
   retry.hidden=false;
 }
 var timer=setTimeout(function(){
   if(stage==='storage')show('TCA-04','收藏读取未完成，可重试进入。这里不会清空存档。');
   else show('TCA-01','游戏还没启动，可重试进入。');
 },5800);
 w.__tcaBoot=function(next){
   stage=next;
   if(next==='ready'){done=true;clearTimeout(timer);retry.hidden=true;}
 };
 function diagnostic(e){
   var error=e&&(e.error||e.reason);
   var name=error&&error.name;
   var letter=name==='SyntaxError'?'P':name==='ReferenceError'?'R':name==='TypeError'?'T':'X';
   var line=e&&e.lineno;
   return 'TCA-03'+letter+' / '+stage+(typeof line==='number'&&line>0?' L'+line:'');
 }
 w.addEventListener('error',function(e){
   if(done)return;
   var target=e.target;
   if(target&&target.tagName==='SCRIPT'){
    var src=(target.getAttribute('src')||'').split('/').pop();
    if(src==='people.js'||src==='app.js'){
     if(src==='people.js')missingCatalog=true;
     clearTimeout(timer);
     show(src==='people.js'?'TCA-02':'TCA-03A','游戏资源未加载，可重试进入。');
    }
   }else if(!missingCatalog&&(target===w||e.message)){
    clearTimeout(timer);show(diagnostic(e),'游戏启动出错，可重试进入。');
   }
 },true);
 w.addEventListener('unhandledrejection',function(e){
   if(!done&&!missingCatalog){clearTimeout(timer);show(diagnostic(e),'游戏启动出错，可重试进入。');}
 });
 retry.addEventListener('click',function(){if(w.location&&typeof w.location.reload==='function')w.location.reload();});
})(window,document);
