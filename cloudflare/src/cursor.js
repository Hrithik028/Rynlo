// Cursor's public Cloud Agents API and read-only automation contract from its
// official Terraform provider. Credentials never enter snapshots or logs.
import {createHmac, createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {require, Problem} from './utils.js';

const text=(v,n=200)=>typeof v==='string'?v.slice(0,n):'';
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(v);
const id=v=>{require(validId(v),'Choose a valid Cursor chat.');return v;};
const page=v=>{require(typeof v==='string'&&v.length<=500,'Invalid page.');return v;};
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const agentUrl=v=>'https://cursor.com/agents/'+encodeURIComponent(v);

export class CursorAccess {
  constructor(hub,saved={}) {this.hub=hub;this.saved=saved;this.revision=0;this.connecting=false;}
  encryptionKey(){return createHmac('sha256',this.hub.env.RELAY_OWNER_TOKEN).update('rynlo/cursor/key/v1').digest();}
  key(){
    if(this.saved.disabled)return '';
    if(!this.saved.sealed)return this.hub.env.CURSOR_API_KEY||'';
    try {
      const box=this.saved.sealed,dec=createDecipheriv('aes-256-gcm',this.encryptionKey(),Buffer.from(box.iv,'base64'));
      dec.setAAD(Buffer.from('rynlo/cursor/v1'));dec.setAuthTag(Buffer.from(box.tag,'base64'));
      return Buffer.concat([dec.update(Buffer.from(box.data,'base64')),dec.final()]).toString();
    } catch {return '';}
  }
  status(){return {connected:Boolean(this.key()),source:this.saved.sealed?'workspace':this.key()?'hub':'',label:text(this.saved.label)};}
  async request(path,{key=this.key(),body,automation=false}={}) {
    require(key,'Connect your Cursor account first.',409);
    const options={
      method:body===undefined?'GET':'POST',redirect:'manual',signal:AbortSignal.timeout(15000),
      headers:{Authorization:automation?'Bearer '+key:'Basic '+Buffer.from(key+':').toString('base64'),'Content-Type':'application/json',...(automation?{'Connect-Protocol-Version':'1'}:{})},
      body:body===undefined?undefined:JSON.stringify(body),
    };
    let response;
    try {response=await fetch((automation?'https://api2.cursor.sh':'https://api.cursor.com')+path,options);}
    catch {throw new Problem(body===undefined?'Cursor is unreachable. Try again later.':'Cursor did not confirm this request. Check Cursor before retrying.',502);}
    const code=response.status;
    if(!response.ok){await response.body?.cancel();throw new Problem(code===401||code===403?'Cursor denied access. Check your API key and account permissions.':code===404?'This Cursor item is unavailable to your account.':code===429?'Cursor is busy. Wait before retrying.':'Cursor could not complete this request (HTTP '+code+'). Check Cursor before retrying.',code===404?404:502);}
    // Bound provider responses before decoding. Do not reflect upstream errors.
    let size=0,chunks=[];const reader=response.body?.getReader();
    if(reader)try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2_000_000){await reader.cancel();throw new Problem('This Cursor response is too large. Open it on Cursor.',502);}chunks.push(value);}}finally{reader.releaseLock();}
    try {const raw=JSON.parse(Buffer.concat(chunks).toString());require(object(raw),'Cursor returned an unexpected response.',502);return raw;}
    catch(e){if(e instanceof Problem)throw e;throw new Problem('Cursor returned an unreadable response.',502);}
  }
  async connect(value){
    require(typeof value==='string'&&value.trim().length>=16&&value.trim().length<=4096&&!/\s/.test(value.trim()),'Enter a valid Cursor API key.');
    require(!this.connecting,'A Cursor connection is already being checked.',409);
    const key=value.trim(),revision=this.revision;this.connecting=true;
    try {
      const info=await this.request('/v0/me',{key});
      require(typeof info.apiKeyName==='string','Cursor could not verify this key.',502);
      require(revision===this.revision,'Connection cancelled. Try again.',409);
      const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.encryptionKey(),iv);cipher.setAAD(Buffer.from('rynlo/cursor/v1'));
      this.saved={label:text(info.apiKeyName),sealed:{iv:iv.toString('base64'),data:Buffer.concat([cipher.update(key,'utf8'),cipher.final()]).toString('base64'),tag:cipher.getAuthTag().toString('base64')}};
      this.revision++;this.hub.save();return this.status();
    } finally {this.connecting=false;}
  }
  disconnect(){this.revision++;this.saved={disabled:true};this.hub.save();return this.status();}
  async agents(cursor=''){
    const raw=await this.request('/v1/agents?limit=50'+(page(cursor)?'&cursor='+encodeURIComponent(cursor):''));
    require(Array.isArray(raw.items||raw.agents),'Cursor returned an unexpected response.',502);
    return {items:(raw.items||raw.agents).filter(v=>object(v)&&validId(v.id)).slice(0,50).map(v=>({id:v.id,name:text(v.name)||'Cursor chat',status:text(v.status,40)||'Unknown',url:agentUrl(v.id)})),nextCursor:text(raw.nextCursor,500)};
  }
  async conversation(identity){
    id(identity);let raw;
    try{raw=await this.request('/v0/agents/'+identity+'/conversation');}
    catch(error){if(error instanceof Problem&&error.message.includes('(HTTP 400)'))throw new Problem('Cursor rejected this cloud chat ID. Copy the full agent page link from cursor.com/agents; editor-only chats are not available through this API.',400);throw error;}
    require(Array.isArray(raw.messages),'Cursor returned an unexpected conversation.',502);
    const messages=raw.messages.filter(v=>object(v)&&['user_message','assistant_message'].includes(v.type)&&typeof v.text==='string');
    return {id:identity,url:agentUrl(identity),truncated:messages.length>200||messages.some(v=>v.text.length>20000),messages:messages.slice(-200).map(v=>({role:v.type==='user_message'?'You':'Cursor',text:text(v.text,20000)}))};
  }
  async followup(identity,data){
    id(identity);require(data.confirmed===true,'Review and confirm this instruction first.');
    require(typeof data.prompt==='string'&&data.prompt.trim().length>0&&data.prompt.length<=12000,'Enter an instruction up to 12,000 characters.');
    const raw=await this.request('/v1/agents/'+identity+'/runs',{body:{prompt:{text:data.prompt.trim()}}});
    require(validId(raw.id)||validId(raw.run?.id),'Cursor did not return a run ID. Check Cursor before retrying.',502);
    return {ok:true,id:raw.run?.id||raw.id,url:agentUrl(identity)};
  }
  async automation(linkId){
    const link=this.hub.workspace.links.find(v=>v.id===linkId&&v.provider==='cursor'&&v.kind==='automation');
    require(link,'Save this Cursor automation link first.',404);
    const url=new URL(link.url),match=url.pathname.match(/^\/automations\/([a-f0-9-]{36})\/?$/i);
    require(url.hostname==='cursor.com'&&match&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(match[1]),'Use the individual automation link from Cursor, rather than the automations home page.');
    const key=this.key();require(key,'Connect your Cursor account first.',409);
    require(/^(key_|crsr_)/.test(key),'Use a Cursor user API key to read automations.');
    const auth=await this.request('/auth/exchange_user_api_key',{key,body:{},automation:true});
    require(typeof auth.accessToken==='string'&&auth.accessToken.length>0,'Cursor could not authorize automations.',502);
    const raw=await this.request('/aiserver.v1.AutomationsService/GetAutomation',{key:auth.accessToken,body:{automationId:match[1]},automation:true});
    const item=raw.workflow?.workflow;
    require(object(item),'Cursor has not granted access to this automation.',403);
    const config=item.workflow||{};
    const triggerTypes={cron:'Schedule',git:'Git event',slackTrigger:'Slack',linear:'Linear',webhook:'Webhook',slackChannelCreated:'Slack channel',pagerduty:'PagerDuty',sentry:'Sentry',microsoftTeamsTrigger:'Microsoft Teams',microsoftTeamsChannelCreated:'Microsoft Teams channel',slackReactionAdded:'Slack reaction',slackMention:'Slack mention',emailReceived:'Email'};
    return {name:text(item.name)||link.name,enabled:item.enabled===true,description:text(item.description,2000),url:link.url,
      prompts:Array.isArray(config.prompts)?config.prompts.slice(0,20).map(p=>text(p?.prompt,12000)):[],
      triggers:Array.isArray(config.triggers)?config.triggers.slice(0,20).map(t=>({type:Object.entries(triggerTypes).find(([k])=>object(t)&&Object.hasOwn(t,k))?.[1]||'Cursor trigger',schedule:text(t?.cron?.nominalCron||t?.cron?.cron,300)})):[]};
  }
}
