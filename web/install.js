'use strict';
let relayInstallPrompt=null;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();relayInstallPrompt=event;});
if('serviceWorker' in navigator && window.isSecureContext){navigator.serviceWorker.register('/sw.js').catch(()=>{});}
const RELAY_ANDROID_PATH='/downloads/rynlo-android-0.7.1.apk';
function phoneConnectionUrls(currentOrigin=location.origin,publicOrigin=state.public_url){
 for(const candidate of [currentOrigin,publicOrigin]){
  try{
   const url=new URL(candidate);
   if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/'||url.hostname==='localhost'||url.hostname.endsWith('.localhost')||url.hostname.startsWith('127.')||url.hostname==='[::1]')continue;
   return {hub:url.origin+'/',app:url.origin+RELAY_ANDROID_PATH};
  }catch{}
 }
 return null;
}
function phoneQrSvg(url,id,label){
 const code=qrcode(0,'M');code.addData(url,'Byte');code.make();
 return code.createSvgTag({cellSize:4,margin:16,scalable:true,title:{text:label,id:id+'-title'}});
}
async function installRelay(){
 const urls=phoneConnectionUrls();
 if(!urls){openModal('Connect your phone','<p>Configure an HTTPS hub before connecting from your phone. A localhost address only works on this computer.</p>','PHONE CONNECTION');return;}
 const body='<p class="phone-intro">Point your phone camera at either code. Already on your phone? Use the buttons below.</p><div class="phone-qr-grid">'+
 '<section class="phone-qr-card"><span class="phone-step">01 · GET THE APP</span><h3>Android app</h3><p>Install Rynlo on your phone.</p><div class="phone-qr">'+phoneQrSvg(urls.app,'phone-app','Scan to download Rynlo for Android')+'</div><a class="primary" href="'+escape(urls.app)+'" download>Download Android app ↓</a><small>v0.7.1 · Android 8+ · Personal test build</small><p class="phone-detail">Download in your phone browser. Android may ask you to allow installation from that browser.</p></section>'+
 '<section class="phone-qr-card"><span class="phone-step">02 · CONNECT YOUR HUB</span><h3>Your Rynlo hub</h3><p>Open your workspace in the browser.</p><div class="phone-qr">'+phoneQrSvg(urls.hub,'phone-hub','Scan to open this Rynlo hub')+'</div><a class="secondary" href="'+escape(urls.hub)+'" target="_blank" rel="noopener noreferrer">Open hub ↗</a><button class="text-button" data-action="phone-copy-hub">Copy hub address</button><p id="phone-copy-status" class="phone-copy-status" role="status" aria-live="polite"></p><code class="phone-hub-address">'+escape(urls.hub)+'</code><p class="phone-detail">In the Android app, paste this address into the hub field and tap Connect to hub.</p></section></div>'+
 '<div class="phone-sign-in"><strong>Then sign in with your owner token.</strong><p>Use the private token from your laptop. These QR codes contain only public links, never your token. Keep the laptop awake for PC access.</p></div><details class="phone-web-install"><summary>Prefer the browser app?</summary><p>Open the hub on your phone, then choose Install app or Add to Home screen in the browser menu. On iPhone, use Share → Add to Home Screen.</p><button class="secondary" data-action="phone-install-web">Install browser app</button></details>';
 openModal('Connect your phone',body,'RYNLO, WHEREVER YOU ARE');$('#modal').classList.add('phone-connect-modal');
}
async function handlePhoneAction(name){
 if(name==='phone-copy-hub'){
  const urls=phoneConnectionUrls();if(!urls)return;
  try{await navigator.clipboard.writeText(urls.hub);$('#phone-copy-status').textContent='Copied. Paste this address in the Android app.';}
  catch{$('#phone-copy-status').textContent='Select and copy the address below, or scan the QR code.';}
 }
 if(name==='phone-install-web'){
  if(relayInstallPrompt){await relayInstallPrompt.prompt();await relayInstallPrompt.userChoice;relayInstallPrompt=null;}
  else toast('On your phone, use the browser menu: Install app or Add to Home screen.');
 }
}
