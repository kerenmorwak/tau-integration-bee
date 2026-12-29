import db,{MOCK} from './db.js?v=20261227-reading1';
import {MAIN,RESERVES,isMenu,isReserve,secondsFor,validateDeck,DeckRun,SlideClock,continuationTarget} from './event-core.js?v=20261229-ready1';
import './wake.js?v=20261216-reset3';
const $=id=>document.getElementById(id),clock=new SlideClock(),storageKey='tau.integration.final.2026.run.v2'+(MOCK?'.mock':'');
let deck,run,store,gameMode=false,resumeTimer=false,framesReady=false,bridge=null,toolsTimeout,confirmAction,admin=false;
let imageCache=[], importParts=[], importTotal=0;
const report=e=>{$('setupError').textContent=e.message||String(e);};
function storedRun(){try{return JSON.parse(localStorage.getItem(storageKey))||{};}catch{return {};}}
function saveRun(){try{localStorage.setItem(storageKey,JSON.stringify(run.snapshot()));}catch{}}
function place(el,r,pad=0){const[l,b,right,t]=r;Object.assign(el.style,{left:(l-pad)/9+'%',top:(507.12-t-pad)/5.0712+'%',width:(right-l+2*pad)/9+'%',height:(t-b+2*pad)/5.0712+'%'});$('actions').append(el);}
function mask(r){const el=document.createElement('div');el.className='cover';place(el,r,3);}
function activeSeconds(){return run&&!run.ready?secondsFor(run.page):0;}
function advance(e){if(e?.detail>1)return;run.next();show();}
function show(){
  const key=run.page,p=deck.slides[key];saveRun();$('slide').hidden=run.ready;if(run.ready)$('slide').removeAttribute('src');else $('slide').src=p.src;$('slide').alt=run.ready?'':p.title;$('stage').dataset.slide=key;$('stage').dataset.step=run.ready?'ready':'slide';$('actions').replaceChildren();
  clock.start(activeSeconds());$('clock').hidden=!activeSeconds();paintClock();
  $('prev').disabled=key==='cover';$('next').disabled=key==='awards';$('jump').value=key;
  $('next').textContent=run.ready?'הצגת האינטגרל':'הבא';
  if(run.ready){
    const screen=document.createElement('section'),kicker=document.createElement('p'),title=document.createElement('h1'),duration=document.createElement('p');
    const group=key.match(/^(?:tie_)?([abc])_/),stage=group?'מקצה '+({a:'א׳',b:'ב׳',c:'ג׳'})[group[1]]:key.includes('semi')?'שלב השלישייה':'הדו־קרב';
    screen.className='ready-screen';kicker.className='ready-stage';kicker.textContent=stage+' · '+(isReserve(key)?'שובר שוויון · ':'')+p.title;
    title.textContent='מוכנים?';duration.className='ready-duration';duration.textContent=secondsFor(key)/60+' דקות לפתרון';screen.append(kicker,title,duration);$('actions').append(screen);revealTools();return;
  }
  if(key==='semi_intro'){
    const panel=document.createElement('section'),heading=document.createElement('h2'),text=document.createElement('p');panel.className='semi-structure';heading.textContent='מבנה';
    text.textContent='3 משתתפים, אינטגרל אחד ועד 5 דקות לפתרון. שני הפותרים הנכונים הראשונים עולים לדו קרב הסופי.';panel.append(heading,text);place(panel,[459,207,851,364]);
  }
  if(key==='thanks'){
    mask([48,230,852,317]);
    const row=document.createElement('div');row.className='thanks-organizers';
    for(const [name,role] of [['פרופסור רון ליפשיץ','מארגן התחרות'],['פרופסור לב בוחובסקי','אחראי אקדמי'],['פרופסור שירי ארטשטיין','סגנית הדקאן להוראה']]){
      const card=document.createElement('section'),heading=document.createElement('h2'),description=document.createElement('p');
      heading.textContent=name;description.textContent=role;card.append(heading,description);row.append(card);
    }
    $('actions').append(row);
  }
  if(key==='audience'){
    mask([45,465,855,493]);
    const kicker=document.createElement('div');kicker.className='audience-kicker';kicker.textContent='משחק הקהל';place(kicker,[45,466,850,491]);
  }
  if(deck.rosters[key]){
    mask([45,65,855,105]);
    const names=document.createElement('div');names.className='roster';
    for(const name of deck.rosters[key]){const span=document.createElement('span');span.textContent=name;names.append(span);}$('actions').append(names);
  }
  if(isMenu(key)){
    mask([40,114,860,401]);const grid=document.createElement('div');grid.className='picks';$('actions').append(grid);
    for(const l of p.links.filter(l=>isReserve(l.target||''))){const n=Number(l.label.split(' ').pop());if(run.used.has(n))continue;const b=document.createElement('button');b.className='pick';b.textContent=l.label;b.onclick=e=>{if(e.detail>1)return;if(run.pick(l))show();};grid.append(b);}
    if(!grid.children.length){const n=document.createElement('p');n.className='none';n.textContent='כל שוברי השוויון כבר הוצגו';grid.append(n);}
  }
  for(const l of p.links){
    if(isMenu(key)&&isReserve(l.target||''))continue;
    if(run.used.size===RESERVES.length&&isMenu(l.target||'')){mask(l.rect);continue;}
    const b=document.createElement('button');b.className='link';b.setAttribute('aria-label',l.label);
    if(l.url){if(key!=='audience')continue;b.classList.add('audience-launch');b.textContent='למשחק הקהל';b.onclick=()=>switchGame(true);}
    else {
      const target=continuationTarget(key,l.target);
      if(key==='audience'&&target==='semi_intro'){mask(l.rect);b.classList.add('audience-next');b.textContent='לשלב השלישייה';b.setAttribute('aria-label',b.textContent);}
      b.onclick=e=>{if(e.detail>1)return;run.go(target);show();};
    }
    place(b,l.rect);
  }
  revealTools();
}
function paintClock(){const s=clock.read();$('time').textContent=String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');$('clock').classList.toggle('urgent',s<=30);$('clock').classList.toggle('finished',s===0);$('clockState').textContent=s===0?'הזמן הסתיים':clock.running?'זמן לפתרון':'השעון עצור';$('pause').textContent=clock.running?'עצירה':'המשך';$('pause').disabled=s===0;}
setInterval(()=>{if(run&&!gameMode)paintClock();},100);
function revealTools(){document.body.classList.add('tools-visible');clearTimeout(toolsTimeout);toolsTimeout=setTimeout(()=>document.body.classList.remove('tools-visible'),2600);}
function initFrames(){
  if(framesReady)return;framesReady=true;
  const suffix='?embed=event&v=20261227-event1'+(MOCK?'&mock':'');
  $('projector').src='host.html'+suffix;$('controller').src='control.html'+suffix;
}
function notifyVisibility(){if(framesReady)$('projector').contentWindow.postMessage({type:'tau-event-visibility',visible:gameMode},location.origin);}
function switchGame(on){
  if(!run||gameMode===on)return;
  if(on){resumeTimer=clock.pause();initFrames();}else if(resumeTimer)clock.resume();
  gameMode=on;$('presentation').hidden=on;$('tools').hidden=on;$('gameView').hidden=!on;notifyVisibility();
  (on?$('backDeck'):$('next')).focus();paintClock();revealTools();
}
async function fullscreen(){try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{const message='לחצו שוב במסך הפעיל, או הגדילו דרך תפריט הדפדפן.';if(gameMode)$('gameError').textContent=message;else{$('savedStatus').textContent=message;$('helpDialog').showModal();}}}
addEventListener('fullscreenchange',()=>{for(const id of ['full','gameFull'])$(id).textContent=document.fullscreenElement?'יציאה ממסך מלא · F':'מסך מלא · F';});
function confirm(text,fn){confirmAction=fn;$('confirmText').textContent=text;$('confirmDialog').showModal();}
$('confirmYes').onclick=()=>{$('confirmDialog').close();confirmAction?.();confirmAction=null;};$('confirmNo').onclick=()=>{$('confirmDialog').close();confirmAction=null;};
function sendCommand(command){
  if(!bridge?.ready)return;const b=bridge.buttons[command];if(!b||b.hidden||b.disabled)return;
  const send=()=>{$('controller').contentWindow.postMessage({type:'tau-event-command',command,version:bridge.version},location.origin);$('gameMain').disabled=true;};
  if(command==='newBtn'||(command==='mainBtn'&&b.label.startsWith('משחק חדש')))confirm('לפתוח משחק קהל חדש? המשחק הקודם יסתיים והמשתתפים יצטרכו להצטרף מחדש.',send);else send();
}
const mapping={gameMain:'mainBtn',gameReserve:'reserveBtn',gameEnd:'endBtn',gameNew:'newBtn',demoBots:'bots'};
for(const[id,command]of Object.entries(mapping))$(id).onclick=()=>sendCommand(command);
function keyboard(e){
  if(e.altKey||e.ctrlKey||e.metaKey||!run)return;
  if(e.repeat){e.preventDefault();return;}
  if(document.querySelector('dialog[open]')||e.target?.closest?.('input,textarea,select,summary'))return;
  if((e.key==='Enter'||e.key===' ')&&e.target?.closest?.('button,a'))return;
  if(e.code==='KeyF'){e.preventDefault();fullscreen();return;}
  if(e.code==='KeyG'){e.preventDefault();switchGame(!gameMode);return;}
  if(gameMode){if(e.key==='Escape'){e.preventDefault();switchGame(false);}else if([' ','Enter','ArrowRight','PageDown'].includes(e.key)){e.preventDefault();sendCommand('mainBtn');}return;}
  if(['ArrowRight','ArrowDown','PageDown',' ','Enter'].includes(e.key)){e.preventDefault();advance(e);}
  else if(['ArrowLeft','ArrowUp','PageUp','Backspace'].includes(e.key)){e.preventDefault();run.previous();show();}
  else if(e.code==='KeyP'){e.preventDefault();if(!run.ready)clock.toggle();paintClock();}
  else if(e.code==='KeyR'){e.preventDefault();clock.start(activeSeconds());paintClock();}
  else if(e.key==='Home'){e.preventDefault();run.go('cover');show();}
  else if(e.key==='?')$('help').click();
}
addEventListener('keydown',keyboard);
addEventListener('message',e=>{
  if(e.origin!==location.origin)return;
  if(e.source===$('controller').contentWindow&&e.data?.type==='tau-event-control'){
    bridge=e.data;
    for(const[id,command]of Object.entries(mapping)){const b=bridge.buttons[command];$(id).textContent=id==='demoBots'?'הוספת 100 משתתפי דמה':b.label;$(id).disabled=!bridge.ready||b.disabled;$(id).hidden=(id!=='gameMain'&&b.hidden)||(id==='demoBots'&&!MOCK);}
    $('gameStatus').textContent=[bridge.phase,bridge.joined+' משתתפים',bridge.status].filter(Boolean).join(' · ');$('gameError').textContent=bridge.error;
  }
  if(e.source===$('projector').contentWindow){
    if(e.data?.type==='tau-event-host-ready')notifyVisibility();
    else if(e.data?.type==='tau-event-key')keyboard({...e.data,event:null,preventDefault(){}});
    else if(e.data?.type==='tau-event-fullscreen')fullscreen();
  }
});
$('next').onclick=advance;$('prev').onclick=e=>{if(e.detail>1)return;run.previous();show();};$('pause').onclick=()=>{clock.toggle();paintClock();};$('restart').onclick=()=>{clock.start(activeSeconds());paintClock();};
$('full').onclick=$('gameFull').onclick=fullscreen;$('toGame').onclick=()=>switchGame(true);$('backDeck').onclick=()=>switchGame(false);
$('stage').onpointermove=revealTools;$('actions').onclick=e=>{if(e.target.closest('button,a'))return;if(run.ready||(e.target===$('actions')&&MAIN.includes(run.page)))advance(e);};
$('help').onclick=()=>{$('savedStatus').textContent='שוברי שוויון שכבר הוצגו: '+([...run.used].join(', ')||'אין')+'.';$('helpDialog').showModal();};$('closeHelp').onclick=()=>$('helpDialog').close();
$('jump').onchange=()=>{run.go($('jump').value);$('helpDialog').close();show();};$('home').onclick=()=>{run.go('cover');$('helpDialog').close();show();};
$('reset').onclick=()=>{$('helpDialog').close();confirm('להתחיל את מצגת התחרות מחדש ולהחזיר את שוברי השוויון? משחק הקהל לא יאופס.',()=>{run=new DeckRun(deck.slides);show();});};
$('replaceDeck').onclick=()=>{$('helpDialog').close();clock.pause();$('setup').hidden=false;$('importArea').hidden=false;$('presentation').hidden=true;$('tools').hidden=true;$('setupStatus').textContent='בחירת גרסה מעודכנת של המצגת';};
async function install(d){
  validateDeck(d);$('setupStatus').textContent='מכינים את כל השקופיות להקרנה…';
  const images=Object.values(d.slides).map(s=>{const img=new Image();img.src=s.src;return img;});
  await Promise.all(images.map(img=>img.decode()));imageCache=images;deck=d;run=new DeckRun(deck.slides,storedRun());
  $('jump').replaceChildren();for(const k of MAIN){const o=document.createElement('option');o.value=k;o.textContent=deck.slides[k].title+' · '+(MAIN.indexOf(k)+1);$('jump').append(o);}
  $('setup').hidden=true;$('presentation').hidden=false;$('tools').hidden=false;show();initFrames();
}
async function importDeck(text){
  if(!admin)throw new Error('צריך להתחבר כמארגנת.');
  let parsed=JSON.parse(text);
  // Paste can be split into numbered parts on browsers with small clipboard limits.
  if(parsed.format==='tau-event-part-v1'){
    if(!Number.isInteger(parsed.index)||!Number.isInteger(parsed.total)||parsed.total<1||parsed.total>100||parsed.index<0||parsed.index>=parsed.total||typeof parsed.text!=='string'||parsed.text.length>350000)throw new Error('חלק מצגת לא תקין.');
    if(parsed.index===0){importParts=[];importTotal=parsed.total;}
    if(parsed.total!==importTotal)throw new Error('התחילו שוב מהחלק הראשון.');
    importParts[parsed.index]=parsed.text;$('deckText').value='';
    const count=importParts.filter(v=>typeof v==='string').length;
    $('setupStatus').textContent='נטענו '+count+' מתוך '+importTotal+' חלקי המצגת.';
    if(count!==importTotal)return;
    parsed=JSON.parse(importParts.join(''));importParts=[];importTotal=0;
  }
  const d=validateDeck(parsed);$('setupError').textContent='';$('setupStatus').textContent='שומרים את המצגת הפרטית…';
  if(MOCK){await cache('put',d);}else{store||=await import('./event-store.js?v=20261227-event1');await store.saveDeck(d);}
  $('deckText').value='';await install(d);
}
$('deckFile').onchange=async e=>{const f=e.target.files[0];if(f)try{await importDeck(await f.text());}catch(err){report(err);}};
$('importText').onclick=async()=>{try{await importDeck($('deckText').value);}catch(e){report(e);}};
function cache(mode,value){return new Promise((resolve,reject)=>{const r=indexedDB.open('tau-event-rehearsal',1);r.onupgradeneeded=()=>r.result.createObjectStore('deck');r.onerror=()=>reject(r.error);r.onsuccess=()=>{const d=r.result,t=d.transaction('deck',mode==='put'?'readwrite':'readonly'),q=mode==='put'?t.objectStore('deck').put(value,'current'):t.objectStore('deck').get('current');q.onsuccess=()=>{resolve(q.result);d.close();};q.onerror=()=>{reject(q.error);d.close();};};});}
async function load(){
  $('setupError').textContent='';$('setupStatus').textContent='טוענים את המצגת הפרטית…';
  try{let d;if(MOCK)d=await cache('get');else{store||=await import('./event-store.js?v=20261227-event1');d=await store.loadDeck();}if(d)await install(d);else{$('setupStatus').textContent='נדרשת טעינה ראשונה של קובץ המצגת.';$('importArea').hidden=false;}}
  catch(e){report(e);$('reloadDeck').hidden=false;$('importArea').hidden=false;}
}
$('reloadDeck').onclick=load;$('signIn').onclick=()=>db.adminSignIn().catch(report);
db.onAdmin((u,error)=>{admin=!!u;$('signIn').hidden=admin;if(!admin){$('setup').hidden=false;$('presentation').hidden=true;$('tools').hidden=true;$('gameView').hidden=true;clock.pause();$('setupStatus').textContent=error?'נדרשת הרשאת מארגנת.':'התחברו עם חשבון המארגנת.';return;}if(!deck)load();});
addEventListener('offline',()=>{if(gameMode)$('gameError').textContent='אין חיבור לרשת. המצגת ממשיכה לעבוד; משחק הקהל זקוק לאינטרנט.';});
addEventListener('beforeunload',e=>{if(gameMode){e.preventDefault();e.returnValue='';}});
