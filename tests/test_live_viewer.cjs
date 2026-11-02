const fs=require('fs'),vm=require('vm'),assert=require('assert');
const elements=new Map(),counters={fetch:0,close:0,stop:0};
function element(id){if(!elements.has(id))elements.set(id,{id,textContent:'',disabled:false,attrs:{},classList:{toggle(){},add(){},remove(){}},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];},addEventListener(){},removeEventListener(){},pause(){},srcObject:null});return elements.get(id);}
const input=element('input');
const ctx=vm.createContext({console,performance:{now:()=>10000},document:{getElementById:element,querySelectorAll:()=>[input],addEventListener(){},hidden:false,fullscreenElement:null},window:{addEventListener(){}},setTimeout,clearTimeout,setInterval,clearInterval,AbortController,fetch:async()=>{counters.fetch++;return{ok:true,json:async()=>({ok:true})};},counters,assert});
vm.runInContext(fs.readFileSync(process.argv[2],'utf8'),ctx);
(async()=>{
 vm.runInContext(`
 const media={naturalWidth:400,naturalHeight:200,getBoundingClientRect:()=>({left:10,top:20,width:200,height:200})};
 assert.equal(remotePoint({clientX:110,clientY:120},media).x,.5);
 assert.equal(remotePoint({clientX:110,clientY:120},media).y,.5);
 assert.equal(remotePoint({clientX:110,clientY:30},media),null);
 assert.equal(remotePoint({clientX:999,clientY:999},media,true).x,1);
 remoteSession={closed:false,imageReady:false,receivedAt:0,videoDecoded:true,videoDecodedAt:9900,videoReportedAt:9900,videoFailed:false,pc:{connectionState:'connected',close(){counters.close++;}},cleanup:[]};
 assert.equal(remoteControls(remoteSession),true);assert.equal(remoteSession.display,'video');
 remoteSession.videoReportedAt=5000;assert.equal(remoteControls(remoteSession),false);
 remoteSession.imageReady=true;remoteSession.receivedAt=9900;assert.equal(remoteControls(remoteSession),true);assert.equal(remoteSession.display,'image');
 remoteSession.receivedAt=5000;assert.equal(remoteControls(remoteSession),false);
 `,ctx);
 await vm.runInContext(`remoteInput({type:'text',text:'must not send'})`,ctx);
 assert.equal(counters.fetch,0);
 vm.runInContext(`
 remoteSession.pending=0;remoteSession.inputChain=Promise.resolve();remoteSession.receivedAt=9900;
 `,ctx);
 await vm.runInContext(`remoteInput({type:'text',text:'fixture'}); remoteSession.inputChain`,ctx);
 assert.equal(counters.fetch,1);
 vm.runInContext(`
 const video=document.getElementById('remote-video');video.srcObject={getTracks:()=>[{stop(){counters.stop++;}}]};
 remoteFallback(remoteSession);assert.equal(remoteSession.videoFailed,true);assert.equal(remoteSession.pc,null);assert.equal(counters.close,1);assert.equal(counters.stop,1);
 remoteStop('Fixture stopped',false);assert.equal(remoteSession,null);assert.equal(remoteActive,false);assert.equal(document.getElementById('remote-status').textContent,'Fixture stopped');
 `,ctx);
 console.log('Viewer fixtures passed: letterbox coordinates, bounds, live/fallback freshness, stale input, input delivery, video cleanup, stop.');
})().catch(error=>{console.error(error);process.exitCode=1;});
