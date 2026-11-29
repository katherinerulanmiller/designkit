const board = new URL(chrome.runtime.getManifest().homepage_url);
const pickerError = 'Open a regular webpage and click the clipper again.';
chrome.action.onClicked.addListener(async tab => {
  try {
    if (!/^https?:\/\//.test(tab.url || '')) throw Error(pickerError);
    await chrome.scripting.executeScript({target:{tabId:tab.id},files:['picker.js']});
    await chrome.action.setBadgeText({tabId:tab.id,text:''});
  } catch {
    await chrome.action.setBadgeText({tabId:tab.id,text:'!'});
    await chrome.action.setTitle({tabId:tab.id,title:pickerError});
  }
});
async function capture(message, tab) {
  const checkActive=async()=>{
    const [active]=await chrome.tabs.query({active:true,windowId:tab.windowId});
    if(active?.id!==tab.id || (active.url && active.url!==tab.url)) throw Error('The active page changed. Select the detail again.');
  };
  await checkActive();
  const shot=await chrome.tabs.captureVisibleTab(tab.windowId,{format:'png'});
  await checkActive();
  const bitmap=await createImageBitmap(await (await fetch(shot)).blob());
  try {
    const {rect,view}=message;
    const sx=bitmap.width/view.w, sy=bitmap.height/view.h;
    const left=Math.max(0,rect.x*sx), top=Math.max(0,rect.y*sy);
    const w=Math.min(bitmap.width-left,(rect.x+rect.w)*sx-left);
    const h=Math.min(bitmap.height-top,(rect.y+rect.h)*sy-top);
    if(!Number.isFinite(w+h) || w<=0 || h<=0) throw Error('No visible area.');
    const scale=Math.min(1,900/w,540/h);
    const canvas=new OffscreenCanvas(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));
    canvas.getContext('2d').drawImage(bitmap,left,top,w,h,0,0,canvas.width,canvas.height);
    const blob=await canvas.convertToBlob({type:'image/png'});
    const reader=new FileReader();
    const image=await new Promise((resolve,reject)=>{reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});
    const url=new URL(tab.url);
    return {format:'designkit-clip/1',source:url.origin+url.pathname,title:message.title,kind:message.kind,detail:message.detail,
      width:Math.round(rect.w),height:Math.round(rect.h),image};
  } finally {bitmap.close();}
}
const slot=id=>'board-tab-'+id;
async function handle(message,sender) {
  if(!sender.tab || sender.frameId!==0 || sender.id!==chrome.runtime.id) return;
  const tab=sender.tab;
  if(message.type==='capture') return {clip:await capture(message,tab)};
  if(message.type==='open-board') {
    const dest=await chrome.tabs.create({url:'about:blank'});
    try {
      await chrome.storage.session.set({[slot(dest.id)]:message.clip});
      await chrome.tabs.update(dest.id,{url:board.href+'#receive-clip'});
    } catch(e) {await chrome.tabs.remove(dest.id).catch(()=>{});throw e;}
    return {opened:true};
  }
  const origin=new URL(sender.url || 'about:blank');
  if(origin.origin!==board.origin || origin.pathname!==board.pathname) return;
  const key=slot(tab.id);
  if(message.type==='read') return {clip:(await chrome.storage.session.get(key))[key]};
  if(message.type==='done') await chrome.storage.session.remove(key);
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  handle(message,sender).then(value=>reply(value || {}),error=>reply({error:error.message || 'Open the clipper and try again.'}));
  return true;
});
chrome.tabs.onRemoved.addListener(id=>chrome.storage.session.remove(slot(id)));
