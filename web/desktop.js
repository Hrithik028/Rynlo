'use strict';
labels.desktop='Desktop';
descriptions.desktop=['PC access','Open your desktop, manage computers, or run commands.'];
function desktopStatus(d){
 const x=d.desktop||{};
 return !x.enabled?'Not enabled':!x.configured?'Needs setup':x.client_running?'Client running':'Connection saved';
}
function desktopCard(d){
 const x=d.desktop||{},status=desktopStatus(d);
 return '<article class="desktop-card"><div class="machine-head"><span class="desktop-symbol">▣</span>'+badge(x.client_running?'online':x.configured?'configured':'offline')+'</div><h3>'+escape(d.name)+'</h3><p>'+escape(d.platform)+' · '+escape(status)+'</p><div class="desktop-target"><small>'+(x.provider==='gateway'?'HTTPS DESKTOP GATEWAY':'RUSTDESK DEVICE ID')+'</small><strong>'+(x.provider==='gateway'?'Browser connection':escape(x.peer_id||'Not detected yet'))+'</strong></div><div class="desktop-facts"><span>Screen, mouse & keyboard</span><span>'+(x.service_running?'Windows service running':x.service_installed?'Service not reported running':'Portable client / service not detected')+'</span></div><div class="row-actions">'+(x.configured?action('desktop-phone','Connect from phone →',d.id,'primary'):action('desktop-edit','Set up desktop →',d.id,'primary'))+action('desktop-edit','Settings',d.id)+'</div><small class="desktop-observed">Last report '+relative(x.last_checked)+' · '+(x.presence_fresh?'Agent online':'Agent offline; desktop availability unknown')+'</small></article>';
}
function desktopPage(){
 return '<div class="desktop-intro"><div><span class="eyebrow">PC ACCESS / BUILT INTO RYNLO</span><h2>Your screen.<br>Right here in Rynlo.</h2><p>Your apps, your screen, your controls. Connect to an online Windows PC without leaving Rynlo.</p></div><div class="desktop-diagram"><span>'+uiIcon('phone')+'Your phone</span><i>···</i><span>'+uiIcon('hub')+'Your hub</span><i>···</i><span>'+uiIcon('monitor')+'Your PC</span></div></div><div class="section-heading"><h3>Rynlo desktop</h3>'+action('install-relay','Install on phone')+action('remote-help','Setup & limits')+'</div>'+(state.devices.length?'<div class="cards">'+state.devices.map(remoteCard).join('')+'</div>':'<div class="panel">'+empty('▣','Pair your PC first','Pair the Rynlo agent before enabling desktop access.',action('pair','Pair a computer'))+'</div>')+'<div class="notice">For different networks, both the phone and PC agent must reach your HTTPS Rynlo hub. '+(state.public_url?'Use the same hosted hub address on both devices.':'This local preview is only reachable on this PC.')+' Screenshot fallback passes through your hub without being stored in the database. Live video uses WebRTC when available, with screenshot fallback. Windows sign-in, audio and administrator prompts are not supported.</div><details class="legacy-desktop"><summary>Optional external desktop connections</summary><p>Keep using a saved RustDesk or HTTPS gateway connection if you prefer.</p><div class="cards">'+state.devices.map(desktopCard).join('')+'</div></details>';
}
function desktopEdit(id){
 const d=device(id),x=d.desktop||{};
 openModal('Desktop connection','<p>Choose how your phone should reach '+escape(d.name)+'. The desktop password is entered only in RustDesk or your gateway.</p><form id="desktop-settings-form" data-device="'+escape(id)+'"><label for="desktop-provider">Connection type</label><select name="provider" id="desktop-provider"><option value="rustdesk">RustDesk phone app</option><option value="gateway">Existing HTTPS browser gateway</option></select><div id="desktop-config-fields"></div><label class="check-label"><input name="enabled" type="checkbox" '+(x.enabled?'checked':'')+'> Show this desktop connection in Rynlo</label><p class="field-help">Disabling this entry hides its connection in Rynlo. To stop remote access itself, stop or disable RustDesk on the PC.</p><p class="form-error" id="desktop-error" role="alert"></p><div class="form-actions">'+action('close','Cancel')+'<button class="primary" type="submit">Save connection</button></div></form>','COMPUTER DESKTOP');
 $('#desktop-provider').value=x.provider||'rustdesk'; desktopFields(d);
}
function desktopFields(d){
 const x=d.desktop||{};
 $('#desktop-config-fields').innerHTML=$('#desktop-provider').value==='rustdesk'?'<label for="desktop-peer">RustDesk device ID</label><input id="desktop-peer" name="peer_id" value="'+escape(x.peer_id||'')+'" maxlength="64" placeholder="ID shown on this PC in RustDesk" autocomplete="off"><p class="field-help">The agent detects the ID when RustDesk is running. You can also enter the ID manually. A device ID is not a password.</p>':'<label for="desktop-gateway">HTTPS gateway URL</label><input id="desktop-gateway" name="gateway_url" type="url" value="'+escape(x.gateway_url||'')+'" placeholder="https://desktop.example.com/guacamole/"><p class="field-help">Use an existing authenticated browser gateway. Do not include passwords or access tokens in the URL.</p>';
}
function phoneGuide(id){
 const d=device(id),x=d?.desktop||{};
 if(x.provider==='gateway'&&x.configured){
  openModal('Open '+d.name,'<p>This computer uses your existing HTTPS desktop gateway. Continue in your phone browser and authenticate at the gateway.</p><a class="primary" href="'+escape(x.connection_url)+'" target="_blank" rel="noopener noreferrer" data-action="desktop-launch" data-id="'+escape(id)+'">Open desktop gateway ↗</a><p class="field-help">The gateway controls its own desktop credentials and network routing. Rynlo does not store its password.</p>','BROWSER DESKTOP');return;
 }
 const target=x.peer_id?'<div class="desktop-target"><small>THIS COMPUTER’S ID</small><strong id="desktop-copy-id">'+escape(x.peer_id)+'</strong></div><div class="row-actions">'+action('desktop-copy','Copy PC ID',id)+(x.configured?'<a class="primary" href="'+escape(x.connection_url)+'" data-action="desktop-launch" data-id="'+escape(id)+'">Open in '+(x.provider==='gateway'?'browser':'RustDesk')+' ↗</a>':'')+'</div>':'';
 openModal(d?'Connect to '+d.name:'Control your PC from your phone','<p>Use your phone’s RustDesk app for the actual desktop session. Rynlo provides the connection details; it never receives your desktop password.</p>'+target+'<ol class="phone-guide"><li><strong>On the PC:</strong> open RustDesk. Wait for its Ready/network indicator. For unattended access, set a permanent password in Settings → Security and install the Windows service.</li><li><strong>On your phone:</strong> install the official app, then open the PC ID or paste it into the remote ID field.</li><li><strong>Authenticate in RustDesk:</strong> enter the password you set on the PC, or approve an attended session on the PC.</li><li><strong>Test another network:</strong> turn off phone Wi-Fi, use mobile data, and verify both screen display and input. Both devices must stay online.</li></ol><div class="row-actions"><a class="secondary" href="https://github.com/rustdesk/rustdesk/releases/latest" target="_blank" rel="noopener noreferrer">Official Android download ↗</a><a class="secondary" href="https://apps.apple.com/app/rustdesk-remote-desktop/id1581225015" target="_blank" rel="noopener noreferrer">iPhone App Store ↗</a></div><p class="field-help">If the Open button does not launch the phone app, use Copy PC ID and enter it manually. Android host permissions are unnecessary when the phone is only controlling your PC. Your password is never embedded in a connection link.</p>','PHONE → PC');
}
async function handleDesktopAction(button){
 const name=button.dataset.action,id=button.dataset.id;
 if(name==='desktop'){location.hash='desktop';return;}
 if(name==='desktop-edit')return desktopEdit(id);
 if(name==='desktop-phone'||name==='desktop-help')return phoneGuide(id);
 if(name==='desktop-copy'){await navigator.clipboard.writeText(device(id)?.desktop?.peer_id||'');toast('PC ID copied. Paste it into RustDesk on your phone.');return;}
 if(name==='desktop-launch'){
  // The anchor's normal user-initiated navigation handles the native app handoff.
  await api('/api/devices/'+id+'/desktop/connect',{});return;
 }
}
document.addEventListener('change',event=>{
 if(event.target.id==='desktop-provider')desktopFields(device($('#desktop-settings-form').dataset.device));
});
document.addEventListener('submit',async event=>{
 if(event.target.id!=='desktop-settings-form')return;
 event.preventDefault();const form=event.target,button=form.querySelector('[type=submit]');button.disabled=true;
 const body=Object.fromEntries(new FormData(form));body.enabled=form.elements.enabled.checked;
 try{await api('/api/devices/'+form.dataset.device+'/desktop',body);closeModal();await refresh();toast('Desktop connection saved. Authenticate in RustDesk when connecting.');}
 catch(error){$('#desktop-error').textContent=error.message;button.disabled=false;}
});

