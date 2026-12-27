// A same-origin parent gets only public-facing button state, never the private editor.
const embedded=new URLSearchParams(location.search).get('embed')==='event'&&parent!==window;
if(embedded){
  const ids=['mainBtn','reserveBtn','endBtn','newBtn','bots'];
  const get=id=>document.getElementById(id);
  let version=0,last='',ready=false;
  const visible=el=>!!el&&!el.hidden&&!!el.getClientRects().length;
  function publish(){
    const data={ready:!!get('admin')&&!get('admin').hidden,buttons:{},status:get('questionStatus')?.textContent||'',error:get('actErr')?.textContent||get('signinErr')?.textContent||'',phase:get('sPhase')?.textContent||'',joined:get('sJoined')?.textContent||'0'};
    for(const id of ids){const el=get(id);data.buttons[id]={label:el?.textContent||'',disabled:!el||el.disabled,hidden:!visible(el)};}
    const encoded=JSON.stringify(data);
    if(encoded!==last){last=encoded;version++;}
    ready=data.ready;
    parent.postMessage({type:'tau-event-control',version,...data},location.origin);
  }
  new MutationObserver(publish).observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','disabled']});
  addEventListener('message',e=>{
    if(e.source!==parent||e.origin!==location.origin||e.data?.type!=='tau-event-command')return;
    if(e.data.command==='status'){publish();return;}
    if(!ready||e.data.version!==version){publish();return;}
    const id=e.data.command;
    if(!ids.includes(id))return;
    const b=get(id);if(!visible(b)||b.disabled)return;
    // The parent has its own visible confirmation; reuse the original reset flow.
    b.click();
    if(id==='newBtn'&&get('resetDialog')?.open)get('confirmReset').click();
    publish();
  });
  publish();
}
