'use strict';
// Never cache API responses, screen frames, credentials, or user workspace content.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 if(event.request.mode!=='navigate')return;
 event.respondWith(fetch(event.request).catch(()=>new Response('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Rynlo is offline</title><body><h1>Reconnect to Rynlo</h1><p>Your hub is unavailable. Check your connection and keep your PC or cloud hub running.</p><p>No desktop screen or workspace information is stored offline.</p><button onclick="location.reload()">Try again</button></body></html>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
});
