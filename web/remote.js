'use strict';
// Screen frames, SDP, and keystrokes stay in memory. Never persist them in browser storage.
let remoteActive=false,remoteSession=null,remoteStarting=false,remoteStartController=null,remoteGeneration=0;
function remoteCard(d){
 const r=d.remote||{},ready=d.online&&r.enabled&&r.supported;
 return '<article class="desktop-card relay-remote-card"><div class="machine-head"><span class="desktop-symbol">▣</span>'+badge(ready?'online':'offline')+'</div><h3>'+escape(d.name)+'</h3><p>Relay desktop · built in</p><div class="desktop-target"><small>CONTROL INSIDE RELAY</small><strong>Your screen, here.</strong></div><p>Live video when available, with a screenshot fallback. Use touch, mouse, and keyboard in this browser.</p><div class="row-actions">'+(ready?action('remote-open','Open desktop →',d.id,'primary'):action('remote-setup','Enable on this PC',d.id,'primary'))+action('remote-help','How it works',d.id)+'</div><small class="desktop-observed">'+escape(!d.online?'Computer offline. Start its agent to connect.':r.supported===false?'Desktop mode needs a Windows PC.':!r.supported?'Start the Windows agent with desktop mode.':!r.enabled?'Desktop mode is disabled on this PC.':r.error||'Agent ready. Screen and video availability are checked when you connect.')+'</small></article>';
}
function remoteHelp(id){
 remoteStop();const d=device(id);
 openModal('Your own Relay desktop','<p>View your PC and control it directly in Relay. Video uses a WebRTC connection; authenticated input travels through your Relay hub. If video cannot connect, Relay uses periodic screen images through the hub.</p><ol class="phone-guide"><li><strong>On the PC:</strong> run <code>.\\Start-Desktop.ps1</code> from the Relay folder. The launcher starts the local hub and desktop agent. Stop any older agent using the same state file first.</li><li><strong>On your phone:</strong> open your HTTPS hub address, sign in, and choose Open desktop for '+escape(d?.name||'your PC')+'. A localhost address only works on the PC itself.</li><li><strong>For different networks:</strong> the hub needs HTTPS hosting. Live video may also need a TURN relay configured on that hub. Screenshots remain the fallback when video cannot connect.</li><li><strong>To stop:</strong> close the viewer, use Stop session, or press Ctrl + Alt + F12 on the PC. The shortcut disables desktop mode until its agent restarts.</li></ol><div class="notice">The primary monitor of the unlocked Windows desktop is supported. Audio, Windows sign-in and administrator prompts are not supported. Connection status shows whether live video or screenshots are actually being received.</div><p class="field-help">Relay does not record screens. Your trusted hub handles screenshot fallback and input in memory. Use a trusted HTTPS hub for internet connections.</p>','RELAY DESKTOP');
}
async function remoteRequest(path,body,signal){
 const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-Relay-Request':'1'},credentials:'same-origin',body:JSON.stringify(body),signal});
 const result=await response.json();if(!response.ok)throw new Error(result.error||'The remote connection ended.');return result;
}
function remoteVideoFresh(s){return s===remoteSession&&!s.closed&&!s.videoFailed&&s.pc?.connectionState==='connected'&&s.videoDecoded&&performance.now()-s.videoDecodedAt<3000&&performance.now()-s.videoReportedAt<3000;}
function remoteImageFresh(s){return s===remoteSession&&!s.closed&&s.imageReady&&performance.now()-s.receivedAt<3000;}
function remoteControls(s){
 const live=remoteVideoFresh(s),image=remoteImageFresh(s),fresh=live||image;
 document.querySelectorAll('#remote-viewer [data-remote-input]').forEach(el=>el.disabled=!fresh);
 const img=document.getElementById('remote-screen'),video=document.getElementById('remote-video'),placeholder=document.getElementById('remote-placeholder');
 if(img){img.setAttribute('aria-disabled',fresh&&!live?'false':'true');img.classList.toggle('hidden',live||!s.imageReady);}
 if(video){video.setAttribute('aria-disabled',live?'false':'true');video.classList.toggle('hidden',!live);}
 if(placeholder)placeholder.classList.toggle('hidden',live||s.imageReady);
 s.display=live?'video':image?'image':null;
 return fresh;
}
function remoteNote(text){const el=document.getElementById('remote-status');if(el&&el.textContent!==text)el.textContent=text;}
function remoteStatus(s){
 if(s!==remoteSession||s.closed)return;
 if(s.hadLive&&!s.videoFailed&&(performance.now()-s.videoDecodedAt>4000||performance.now()-s.videoReportedAt>4000)){remoteFallback(s);return;}
 const fresh=remoteControls(s);
 if(s.display==='video')s.hadLive=true;
 remoteNote(s.display==='video'?'Live video · input enabled':fresh?'Screenshot fallback · input enabled':s.frameAt||s.videoDecoded?'Screen paused · input disabled':'Waiting for the PC screen…');
 const transport=document.getElementById('remote-transport');
 if(transport)transport.textContent=s.display==='video'?'Live video':s.videoFailed||!s.videoSupported?'Screenshot fallback':'Connecting live video';
 const hint=document.getElementById('remote-video-note');
 if(hint)hint.textContent=s.videoFailed?'Video is unavailable for this connection. Screenshots use your Relay hub.':!s.videoSupported?'Live video is unavailable on this PC or browser. Screenshots use your Relay hub.':s.display==='video'?'Video is connected. Input remains authenticated through your Relay hub.':'Trying a live video connection. Screenshots remain available while it connects.';
}
function remoteCloseVideo(s){
 clearTimeout(s.videoTimer);s.videoController?.abort();
 const video=document.getElementById('remote-video');
 if(video){if(s.videoFrameCallback&&video.cancelVideoFrameCallback)video.cancelVideoFrameCallback(s.videoFrameCallback);video.pause();video.srcObject?.getTracks().forEach(t=>t.stop());video.srcObject=null;video.classList.add('hidden');}
 if(s.pc){s.pc.ontrack=null;s.pc.onconnectionstatechange=null;s.pc.close();s.pc=null;}
 s.videoDecoded=false;
}
function remoteFallback(s){if(s!==remoteSession||s.closed)return;s.videoFailed=true;remoteCloseVideo(s);remoteStatus(s);}
function remoteStop(reason='Session stopped.',notify=true){
 remoteGeneration++;remoteStartController?.abort();remoteStartController=null;
 const s=remoteSession;remoteSession=null;remoteActive=false;
 document.getElementById('modal')?.classList.remove('remote-modal');
 if(!s)return;s.closed=true;clearTimeout(s.timer);clearInterval(s.freshTimer);s.controller?.abort();remoteCloseVideo(s);s.cleanup.forEach(fn=>fn());
 if(document.fullscreenElement===document.getElementById('remote-viewer'))document.exitFullscreen?.().catch(()=>{});
 const image=document.getElementById('remote-screen');if(image){image.removeAttribute('src');image.classList.add('hidden');}
 document.querySelectorAll('#remote-viewer [data-remote-input]').forEach(el=>el.disabled=true);remoteNote(reason);
 const note=document.getElementById('remote-video-note');if(note)note.textContent='Screen sharing and remote input have stopped.';
 const text=document.getElementById('remote-text');if(text)text.value='';
 const transport=document.getElementById('remote-transport');if(transport)transport.textContent='Disconnected';
 if(notify)fetch('/api/remote/'+s.id+'/stop',{method:'POST',headers:{'Content-Type':'application/json','X-Relay-Request':'1'},credentials:'same-origin',body:'{}',keepalive:true}).catch(()=>{});
}
async function remoteInput(event){
 const s=remoteSession;if(!s||!remoteControls(s))return;
 if(s.pending>=8){remoteNote('Wait for the previous input to reach your PC.');return;}s.pending++;
 s.inputChain=s.inputChain.then(async()=>{
  if(s!==remoteSession||!remoteControls(s))return;
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),6000);
  try{await remoteRequest('/api/remote/'+s.id+'/input',{event},controller.signal);}finally{clearTimeout(timeout);}
 }).catch(()=>{if(s===remoteSession)remoteStop('Input could not be confirmed. Reconnect before trying again.');}).finally(()=>{s.pending--;});
}
function remotePoint(event,media,clamp=false){
 const rect=media.getBoundingClientRect(),width=media.videoWidth||media.naturalWidth||rect.width,height=media.videoHeight||media.naturalHeight||rect.height;
 if(!rect.width||!rect.height||!width||!height)return null;
 // Exclude letterbox space when a media element uses object-fit:contain.
 const scale=Math.min(rect.width/width,rect.height/height),shownWidth=width*scale,shownHeight=height*scale;
 const x=(event.clientX-rect.left-(rect.width-shownWidth)/2)/shownWidth,y=(event.clientY-rect.top-(rect.height-shownHeight)/2)/shownHeight;
 if(!clamp&&(x<0||x>1||y<0||y>1))return null;
 return {x:Math.max(0,Math.min(1,x)),y:Math.max(0,Math.min(1,y))};
}
function remoteBind(s){
 const listen=(el,name,handler,options)=>{el.addEventListener(name,handler,options);s.cleanup.push(()=>el.removeEventListener(name,handler,options));};
 for(const media of [document.getElementById('remote-screen'),document.getElementById('remote-video')]){
  let gesture=null;
  listen(media,'pointerdown',event=>{
   if(!event.isPrimary||event.button!==0||!remoteControls(s))return;
   const mode=document.getElementById('remote-mode').value;if(mode==='pan')return;
   const point=remotePoint(event,media);if(!point)return;
   event.preventDefault();media.focus({preventScroll:true});media.setPointerCapture(event.pointerId);
   gesture={pointer:event.pointerId,points:[point],startX:event.clientX,startY:event.clientY,mode};
  });
  listen(media,'pointermove',event=>{if(!gesture||gesture.pointer!==event.pointerId)return;const point=remotePoint(event,media,true);if(!point)return;if(gesture.points.length<39)gesture.points.push(point);else gesture.points[38]=point;});
  listen(media,'pointerup',event=>{
   if(!gesture||gesture.pointer!==event.pointerId)return;const current=gesture;gesture=null;const point=remotePoint(event,media,true);if(media.hasPointerCapture(event.pointerId))media.releasePointerCapture(event.pointerId);if(!point||!remoteControls(s))return;
   if(current.mode==='drag')remoteInput({type:'drag',points:[...current.points,point]});
   else if(Math.hypot(event.clientX-current.startX,event.clientY-current.startY)<12){if(current.mode==='double')remoteInput({type:'double_click',...point});else remoteInput({type:'click',...point,button:current.mode==='right'?'right':'left'});}
  });
  listen(media,'pointercancel',()=>{gesture=null;});listen(media,'contextmenu',e=>e.preventDefault());
  listen(media,'keydown',event=>{
   if(event.key==='Escape'){event.preventDefault();remoteStop();closeModal();return;}if(!remoteControls(s)||event.repeat)return;
   const key=event.key===' '?'Space':event.key.length===1?event.key.toLowerCase():event.key;
   if(!/^(Enter|Tab|Escape|Backspace|Delete|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Home|End|PageUp|PageDown|Space|[a-z0-9])$/.test(key))return;
   event.preventDefault();event.stopPropagation();remoteInput({type:'key',key,modifiers:[event.ctrlKey?'ctrl':null,event.altKey?'alt':null,event.shiftKey?'shift':null,event.metaKey?'win':null].filter(Boolean)});
  });
 }
 listen(document,'fullscreenchange',()=>{const button=document.querySelector('[data-action=remote-fullscreen]');if(button)button.textContent=document.fullscreenElement?'Exit fullscreen':'Fullscreen';});
 const image=document.getElementById('remote-screen'),video=document.getElementById('remote-video');
 listen(image,'load',()=>{if(s===remoteSession){s.imageReady=true;remoteStatus(s);}});
 listen(image,'error',()=>{if(s===remoteSession){s.imageReady=false;if(!remoteVideoFresh(s))remoteStop('The screen image could not be displayed. Reconnect to try again.');}});
 listen(video,'resize',()=>{video.width=video.videoWidth;video.height=video.videoHeight;});
 if(!video.requestVideoFrameCallback)listen(video,'timeupdate',()=>{if(video.currentTime!==s.lastVideoTime){s.lastVideoTime=video.currentTime;s.videoDecodedAt=performance.now();s.videoDecoded=true;remoteStatus(s);}});
 listen(video,'error',()=>remoteFallback(s));
 listen(document.getElementById('remote-mode'),'change',event=>document.getElementById('remote-screen-wrap').classList.toggle('remote-pan',event.target.value==='pan'));
 listen(document.getElementById('remote-text-form'),'submit',event=>{event.preventDefault();const field=document.getElementById('remote-text');if(field.value&&remoteControls(s)){remoteInput({type:'text',text:field.value.slice(0,1000)});field.value='';}});
}
function remoteWatchFrames(s,video){
 if(!video.requestVideoFrameCallback)return;
 const callback=()=>{if(s!==remoteSession||s.closed||s.videoFailed)return;s.videoDecoded=true;s.videoDecodedAt=performance.now();remoteStatus(s);if(s===remoteSession&&!s.closed&&!s.videoFailed)s.videoFrameCallback=video.requestVideoFrameCallback(callback);};
 s.videoFrameCallback=video.requestVideoFrameCallback(callback);
}
async function remoteStartVideo(s,config){
 if(!s.videoSupported)return;
 try{
  const pc=new RTCPeerConnection({iceServers:config.ice_servers||[]});s.pc=pc;
  pc.addTransceiver('video',{direction:'recvonly'});
  pc.ontrack=event=>{
   if(s!==remoteSession||s.closed||s.videoFailed){event.track.stop();return;}
   const video=document.getElementById('remote-video');video.srcObject=event.streams[0]||new MediaStream([event.track]);
   remoteWatchFrames(s,video);video.play().catch(()=>remoteFallback(s));
   event.track.addEventListener('ended',()=>remoteFallback(s),{once:true});
  };
  pc.onconnectionstatechange=()=>{if(['failed','closed'].includes(pc.connectionState))remoteFallback(s);else remoteStatus(s);};
  // Never let ICE gathering or signalling stall the screenshot connection.
  s.videoTimer=setTimeout(()=>remoteFallback(s),20000);
  const offer=await pc.createOffer();if(s!==remoteSession||s.closed||s.videoFailed)return;
  await pc.setLocalDescription(offer);
  if(pc.iceGatheringState!=='complete')await new Promise((resolve,reject)=>{
   const cleanup=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',changed);};
   const changed=()=>{if(pc.iceGatheringState==='complete'){cleanup();resolve();}};
   const timer=setTimeout(()=>{cleanup();reject(new Error('ICE gathering timed out'));},8000);
   pc.addEventListener('icegatheringstatechange',changed);changed();
  });
  if(s!==remoteSession||s.closed||s.videoFailed)return;
  s.videoController=new AbortController();const timeout=setTimeout(()=>s.videoController?.abort(),6000);
  try{await remoteRequest('/api/remote/'+s.id+'/signal',{type:'offer',sdp:pc.localDescription.sdp},s.videoController.signal);}finally{clearTimeout(timeout);}
 }catch{remoteFallback(s);}
}
async function remotePoll(s){
 if(s!==remoteSession||s.closed)return;
 if(!document.getElementById('modal')?.open||!document.getElementById('remote-viewer')||document.hidden){remoteStop();return;}
 s.controller=new AbortController();const timeout=setTimeout(()=>s.controller.abort(),6000);
 try{
  const requestAt=performance.now(),result=await remoteRequest('/api/remote/'+s.id+'/poll',{},s.controller.signal);if(s!==remoteSession)return;
  if(['stopped','expired','closed'].includes(result.status)){remoteStop('Session ended. Open the desktop again to reconnect.',false);return;}
  if(result.error){remoteStop(result.error);return;}
  const age=typeof result.video_age==='number'?result.video_age:NaN;
  s.videoReportedAt=Number.isFinite(age)&&age>=0?requestAt-age*1000:-Infinity;
  if(result.video_error)remoteFallback(s);
  if(result.answer&&s.pc&&!s.answerApplied&&!s.videoFailed){s.answerApplied=true;try{await s.pc.setRemoteDescription(result.answer);}catch{remoteFallback(s);}}
  if(remoteVideoFresh(s))clearTimeout(s.videoTimer);
  const frame=result.frame;
  if(frame&&frame.data&&frame.at!==s.frameAt){
   const age=typeof result.frame_age==='number'?result.frame_age:NaN;s.frameAt=frame.at;s.receivedAt=Number.isFinite(age)&&age>=0?requestAt-age*1000:-Infinity;s.imageReady=false;
   document.getElementById('remote-screen').src='data:image/png;base64,'+frame.data;
  }
  remoteStatus(s);s.timer=setTimeout(()=>remotePoll(s),700);
 }catch(error){if(s===remoteSession)remoteStop(error.name==='AbortError'?'Connection timed out. Session stopped.':error.message);}finally{clearTimeout(timeout);}
}
function remoteViewerHtml(){
 const keys=[['Tab','Tab'],['Escape','Esc'],['Enter','Enter'],['Backspace','⌫'],['ArrowLeft','←'],['ArrowUp','↑'],['ArrowDown','↓'],['ArrowRight','→']];
 return '<div id="remote-viewer"><div class="remote-session-bar"><div><span id="remote-transport" class="remote-transport">Connecting</span><span id="remote-status" role="status" aria-live="polite">Waiting for the PC screen…</span></div>'+action('remote-stop','Stop session','','danger')+'</div><div class="remote-display-tools"><button class="secondary" data-action="remote-fullscreen">Fullscreen</button><button class="secondary" data-action="remote-zoom" aria-pressed="false">Original size</button><span id="remote-video-note">Connecting to your PC.</span></div><div id="remote-screen-wrap" class="remote-screen-wrap"><div id="remote-placeholder" class="remote-placeholder"><span>▣</span><strong>Your PC screen will appear here</strong><p>Keep the PC awake and its desktop agent running.</p></div><video id="remote-video" class="hidden" autoplay muted playsinline tabindex="0" aria-label="Live remote PC screen. Tap to control the selected point." aria-disabled="true"></video><img id="remote-screen" class="hidden" alt="Remote PC screen. Tap to control the selected point." tabindex="0" draggable="false" aria-disabled="true"></div><div class="remote-controls"><div class="remote-control-row"><label for="remote-mode">Touch action</label><select id="remote-mode" data-remote-input disabled><option value="left">Left click</option><option value="right">Right click</option><option value="double">Double click</option><option value="drag">Drag</option><option value="pan">Pan the screen</option></select><button class="secondary" data-action="remote-scroll" data-delta="120" data-remote-input disabled>Scroll ↑</button><button class="secondary" data-action="remote-scroll" data-delta="-120" data-remote-input disabled>Scroll ↓</button></div><div class="remote-keys" aria-label="Remote keyboard">'+keys.map(([key,label])=>'<button class="secondary" data-action="remote-key" data-key="'+key+'" data-remote-input disabled aria-label="Send '+key+'">'+label+'</button>').join('')+'<button class="secondary" data-action="remote-key" data-key="a" data-modifier="ctrl" data-remote-input disabled>Ctrl+A</button><button class="secondary" data-action="remote-key" data-key="c" data-modifier="ctrl" data-remote-input disabled>Ctrl+C</button><button class="secondary" data-action="remote-key" data-key="v" data-modifier="ctrl" data-remote-input disabled>Ctrl+V</button><button class="secondary" data-action="remote-key" data-key="Tab" data-modifier="alt" data-remote-input disabled>Alt+Tab</button></div><form id="remote-text-form"><label for="remote-text">Type on your PC</label><div class="remote-text-row"><textarea id="remote-text" rows="2" maxlength="1000" autocomplete="off" placeholder="Text to type on the PC" data-remote-input disabled></textarea><button type="submit" class="primary" data-remote-input disabled>Send text</button></div></form></div><p class="remote-limits">Primary monitor · no audio, sign-in, or administrator prompts. Closing this viewer stops the session. On the PC, press <strong>Ctrl + Alt + F12</strong> to disable desktop mode.</p></div>';
}
async function remoteOpen(id){
 if(remoteStarting)return;remoteStarting=true;remoteStop();const generation=remoteGeneration;
 try{
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),6000);remoteStartController=controller;
  let result;try{result=await remoteRequest('/api/remote/start',{device_id:id},controller.signal);}finally{clearTimeout(timeout);if(remoteStartController===controller)remoteStartController=null;}
  if(generation!==remoteGeneration||document.hidden){fetch('/api/remote/'+result.id+'/stop',{method:'POST',headers:{'Content-Type':'application/json','X-Relay-Request':'1'},credentials:'same-origin',body:'{}',keepalive:true}).catch(()=>{});return;}
  const s={id:result.id,closed:false,timer:null,controller:null,cleanup:[],frameAt:null,receivedAt:-Infinity,imageReady:false,pending:0,inputChain:Promise.resolve(),pc:null,videoSupported:result.video_supported===true&&typeof RTCPeerConnection!=='undefined',videoFailed:false,videoDecoded:false,videoDecodedAt:-Infinity,videoReportedAt:-Infinity,answerApplied:false};
  remoteSession=s;remoteActive=true;openModal(device(id)?.name||'Your desktop',remoteViewerHtml(),'RELAY DESKTOP · IN YOUR BROWSER');document.getElementById('modal').classList.add('remote-modal');
  remoteBind(s);s.freshTimer=setInterval(()=>remoteStatus(s),250);remotePoll(s);remoteStartVideo(s,result);
 }catch(error){if(generation===remoteGeneration){remoteStop();toast(error.name==='AbortError'?'Starting the session timed out. Try again.':error.message);}}finally{remoteStarting=false;}
}
async function handleRemoteAction(button){
 const name=button.dataset.action;
 if(name==='remote-open')return remoteOpen(button.dataset.id);
 if(name==='remote-setup'||name==='remote-help')return remoteHelp(button.dataset.id);
 if(name==='remote-stop')return remoteStop();
 if(name==='remote-scroll')return remoteInput({type:'scroll',delta:Number(button.dataset.delta)});
 if(name==='remote-key')return remoteInput({type:'key',key:button.dataset.key,modifiers:button.dataset.modifier?[button.dataset.modifier]:[]});
 if(name==='remote-zoom'){const original=document.getElementById('remote-screen-wrap').classList.toggle('remote-original');button.textContent=original?'Fit screen':'Original size';button.setAttribute('aria-pressed',String(original));return;}
 if(name==='remote-fullscreen'){
  const viewer=document.getElementById('remote-viewer');
  try{if(document.fullscreenElement)await document.exitFullscreen();else if(viewer.requestFullscreen)await viewer.requestFullscreen();else toast('Fullscreen is unavailable in this browser. Use landscape orientation for a larger screen.');}catch{toast('This browser could not enter fullscreen.');}
 }
}
document.getElementById('modal').addEventListener('close',()=>remoteStop());
document.getElementById('modal').addEventListener('cancel',()=>remoteStop());
window.addEventListener('hashchange',()=>remoteStop());
document.addEventListener('visibilitychange',()=>{if(document.hidden)remoteStop('Session stopped because this page is no longer visible.');});
window.addEventListener('pagehide',()=>remoteStop());

