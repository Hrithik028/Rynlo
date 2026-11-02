'use strict';
let relayInstallPrompt=null;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();relayInstallPrompt=event;});
if('serviceWorker' in navigator && window.isSecureContext){navigator.serviceWorker.register('/sw.js').catch(()=>{});}
async function installRelay(){
 if(relayInstallPrompt){await relayInstallPrompt.prompt();await relayInstallPrompt.userChoice;relayInstallPrompt=null;return;}
 openModal('Relay on your phone','<p>Open your HTTPS Relay hub address on your phone. On iPhone, choose <strong>Share → Add to Home Screen</strong>. On Android, choose <strong>Install app</strong> or <strong>Add to Home screen</strong> in the browser menu.</p><p>Relay opens as its own app window. The PC agent and hub must stay running; screens and private workspace data are never saved for offline access.</p>','INSTALL RELAY');
}
