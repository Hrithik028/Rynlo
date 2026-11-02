"""Ephemeral, owner-bound remote desktop relay. Frames and input never enter SQLite."""
import base64, binascii, json, math, os, re, secrets, struct, time, zlib

class RemoteError(Exception):
    def __init__(self, message, code=400):
        super().__init__(message)
        self.code=code

def check(value,message,code=400):
    if not value: raise RemoteError(message,code)

def report(value):
    value=value if isinstance(value,dict) else {}
    return dict(enabled=value.get('enabled') is True,supported=value.get('supported') is True,
                error=str(value.get('error',''))[:160],checked=time.time(),video_supported=value.get('video_supported') is True)

def coordinate(value):
    check(type(value) in (int,float) and 0<=value<=1 and math.isfinite(value),'Invalid screen coordinates.')
    return float(value)

def input_event(value):
    check(isinstance(value,dict),'An input event is required.')
    kind=value.get('type')
    fields={'click':{'type','x','y','button'},'double_click':{'type','x','y'},
            'scroll':{'type','delta'},'key':{'type','key','modifiers'},'text':{'type','text'},'drag':{'type','points'}}
    check(isinstance(kind,str) and kind in fields and set(value)<=fields[kind],'Unsupported input event.')
    result={'type':kind}
    if kind in ('click','double_click'):
        result.update(x=coordinate(value.get('x')),y=coordinate(value.get('y')))
        if kind=='click':
            check(value.get('button') in ('left','right'),'Choose a mouse button.')
            result['button']=value['button']
    elif kind=='scroll':
        check(type(value.get('delta')) is int and 0<abs(value['delta'])<=1200,'Invalid scroll distance.')
        result['delta']=value['delta']
    elif kind=='text':
        text=value.get('text')
        check(isinstance(text,str) and 0<len(text)<=1000 and '\x00' not in text,'Enter between 1 and 1000 characters.')
        check(not any(0xd800<=ord(c)<=0xdfff for c in text),'Invalid text encoding.')
        result['text']=text
    elif kind=='key':
        key=value.get('key')
        keys={'Enter','Tab','Escape','Backspace','Delete','ArrowUp','ArrowDown','ArrowLeft','ArrowRight',
              'Home','End','PageUp','PageDown','Space'} | set('abcdefghijklmnopqrstuvwxyz0123456789')
        check(isinstance(key,str) and key in keys,'Unsupported key.')
        modifiers=value.get('modifiers',[])
        check(isinstance(modifiers,list) and len(modifiers)<=4 and all(isinstance(m,str) and m in ('ctrl','alt','shift','win') for m in modifiers),'Unsupported modifier.')
        check(len(set(modifiers))==len(modifiers),'Duplicate modifier.')
        result.update(key=key,modifiers=modifiers)
    else:
        points=value.get('points')
        check(isinstance(points,list) and 2<=len(points)<=40,'A drag needs 2 to 40 points.')
        result['points']=[]
        for p in points:
            check(isinstance(p,dict) and set(p)=={'x','y'},'Invalid drag point.')
            result['points'].append(dict(x=coordinate(p['x']),y=coordinate(p['y'])))
    return result

def frame_data(data):
    width,height=data.get('width'),data.get('height')
    check(type(width) is int and type(height) is int and 1<=width<=1280 and 1<=height<=800,'Invalid frame dimensions.')
    encoded=data.get('frame')
    check(isinstance(encoded,str) and len(encoded)<=1398104,'Frame is too large.',413)
    try: raw=base64.b64decode(encoded,validate=True)
    except (ValueError,binascii.Error): raise RemoteError('Invalid frame encoding.') from None
    check(len(raw)<=1048576 and raw.startswith(b'\x89PNG\r\n\x1a\n'),'A bounded PNG frame is required.')
    pos,compressed,ihdr,ended=8,bytearray(),None,False
    while pos<len(raw):
        check(pos+12<=len(raw),'Invalid PNG.')
        size=struct.unpack('>I',raw[pos:pos+4])[0]
        check(size<=1048576 and pos+12+size<=len(raw),'Invalid PNG chunk.')
        tag,payload=raw[pos+4:pos+8],raw[pos+8:pos+8+size]
        crc=struct.unpack('>I',raw[pos+8+size:pos+12+size])[0]
        check(zlib.crc32(tag+payload)&0xffffffff==crc,'Invalid PNG checksum.')
        if pos==8:
            check(tag==b'IHDR' and size==13,'PNG header required.')
            ihdr=struct.unpack('>IIBBBBB',payload)
            check(ihdr[:2]==(width,height) and ihdr[2]==8 and ihdr[3] in (2,6) and ihdr[4:]==(0,0,0),'Unsupported PNG header.')
        elif tag==b'IDAT': compressed.extend(payload)
        elif tag==b'IEND':
            check(size==0 and pos+12==len(raw),'Invalid PNG ending.')
            ended=True
        else: raise RemoteError('Unsupported PNG chunk.')
        pos+=size+12
    check(ended and compressed,'Incomplete PNG.')
    expected=height*(1+width*(3 if ihdr[3]==2 else 4))
    try:
        stream=zlib.decompressobj()
        pixels=stream.decompress(compressed,expected+1)
        check(len(pixels)==expected and stream.eof and not stream.unused_data and not stream.unconsumed_tail,'Invalid PNG pixels.')
        stride=expected//height
        check(all(pixels[i]<=4 for i in range(0,expected,stride)),'Invalid PNG filter.')
    except zlib.error: raise RemoteError('Invalid compressed PNG.') from None
    return dict(data=encoded,width=width,height=height,at=time.time())

def ice_configuration():
    """Server-owned ICE config. Invalid config disables video, never the HTTPS fallback."""
    try:
        config=json.loads(os.getenv('RELAY_ICE_SERVERS') or '[]')
        if not isinstance(config,list) or len(config)>4: raise ValueError()
        clean=[]
        for item in config:
            if not isinstance(item,dict) or set(item)-{'urls','username','credential'}: raise ValueError()
            urls=item.get('urls')
            urls=[urls] if isinstance(urls,str) else urls
            if not isinstance(urls,list) or not 1<=len(urls)<=4: raise ValueError()
            turn=False
            for url in urls:
                if not isinstance(url,str) or len(url)>512: raise ValueError()
                match=re.fullmatch(r'(stun|stuns|turn|turns):([a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\])(?::([0-9]{1,5}))?(?:\?transport=(udp|tcp))?',url)
                if not match or (match[3] and not 1<=int(match[3])<=65535): raise ValueError()
                turn=turn or match[1].startswith('turn')
            row={'urls':urls}
            for field in ('username','credential'):
                if field in item:
                    if not isinstance(item[field],str) or not 1<=len(item[field])<=2048: raise ValueError()
                    row[field]=item[field]
            if turn and not all(field in row for field in ('username','credential')): raise ValueError()
            clean.append(row)
        return clean,''
    except (ValueError,TypeError):
        return [],'Live video configuration is invalid. Screenshot fallback is available.'

def session_description(data,kind):
    check(data.get('type')==kind,'Invalid video signal type.')
    sdp=data.get('sdp')
    check(isinstance(sdp,str) and 0<len(sdp)<=131072 and sdp.startswith('v=0') and '\nm=video ' in sdp and '\x00' not in sdp,'Invalid video session description.')
    check('\nm=audio ' not in sdp and '\nm=application ' not in sdp,'Only a desktop video track is supported.')
    return dict(type=kind,sdp=sdp)


class RemoteSessions:
    IDLE=15
    LIFETIME=1200
    def __init__(self,hub):
        self.hub=hub
        self.sessions={}

    def available(self,device,now):
        r=device.get('remote_report',{})
        return (not device.get('revoked') and now-device.get('seen',0)<40 and
                now-r.get('checked',0)<20 and r.get('enabled') is True and r.get('supported') is True)

    def prune(self):
        with self.hub.lock:
            now=time.time()
            for identity,s in list(self.sessions.items()):
                d=self.hub.state['devices'].get(s['device_id'],{})
                if now>=min(s['expires'],s['idle']) or self.hub.sessions.get(s['owner'],0)<=now or not self.available(d,now):
                    self.sessions.pop(identity,None)

    def owned(self,owner,identity):
        self.prune()
        s=self.sessions.get(identity)
        check(s and secrets.compare_digest(s['owner'],owner),'Desktop session ended or unavailable.',404)
        return s

    def start(self,owner,device_id):
        with self.hub.lock:
            self.prune()
            d=self.hub.state['devices'].get(device_id,{})
            check(self.available(d,time.time()),'Start this computer agent with --allow-desktop first.',409)
            check(not any(s['device_id']==device_id for s in self.sessions.values()),'This computer already has a viewer. End that session first.',409)
            check(len(self.sessions)<8,'Too many desktop sessions.',429)
            now=time.time()
            ice,video_error=ice_configuration()
            video_supported=bool(d.get('remote_report',{}).get('video_supported')) and not video_error
            s=dict(id=secrets.token_hex(24),device_id=device_id,owner=owner,expires=now+self.LIFETIME,
                   idle=now+self.IDLE,frame=None,error='',queue=[],seq=0,offer=None,answer=None,
                   video_supported=video_supported,ice_servers=ice,video_error=video_error,video_seen=0)
            self.sessions[s['id']]=s
            self.hub.event('Relay desktop session started',d['name'])
            self.hub.save()
            return dict(id=s['id'],expires=s['expires'],video_supported=s['video_supported'],
                        ice_servers=s['ice_servers'] if s['video_supported'] else [],video_error=s['video_error'])

    def poll(self,owner,identity):
        with self.hub.lock:
            s=self.owned(owner,identity)
            s['idle']=time.time()+self.IDLE
            return dict(id=identity,expires=s['expires'],frame=s['frame'],frame_age=max(0,time.time()-s['frame']['at']) if s['frame'] else None,error=s['error'],status='active',answer=s['answer'],video_error=s['video_error'],
                        video_age=max(0,time.time()-s['video_seen']) if s['video_seen'] else None)

    def input(self,owner,identity,data):
        with self.hub.lock:
            s=self.owned(owner,identity)
            check(((s['frame'] and time.time()-s['frame']['at']<3) or (s['video_seen'] and time.time()-s['video_seen']<3)) and not s['error'],'Wait for a fresh screen before sending input.',409)
            event=input_event(data.get('event'))
            s['queue']=[v for v in s['queue'] if v['expires']>time.time()]
            check(len(s['queue'])<32,'Input queue full. Wait for the computer.',429)
            s['seq']+=1
            s['queue'].append(dict(seq=s['seq'],event=event,expires=time.time()+2))
            return dict(ok=True,seq=s['seq'])

    def stop(self,owner,identity):
        with self.hub.lock:
            s=self.owned(owner,identity)
            self.sessions.pop(identity,None)
            self.hub.event('Relay desktop session ended',self.hub.state['devices'][s['device_id']]['name'])
            self.hub.save()
            return dict(ok=True)

    def end_owner(self,owner):
        with self.hub.lock:
            self.sessions={k:v for k,v in self.sessions.items() if v['owner']!=owner}

    def end_device(self,device_id):
        with self.hub.lock:
            self.sessions={k:v for k,v in self.sessions.items() if v['device_id']!=device_id}

    def agent_poll(self,device):
        with self.hub.lock:
            self.prune()
            s=next((s for s in self.sessions.values() if s['device_id']==device['id']),None)
            if not s: return dict(session=None)
            now=time.time()
            events=[dict(v,ttl=max(0,min(2,v['expires']-now))) for v in s['queue'] if v['expires']>now]
            s['queue']=[]  # At most once: a lost response must never replay a click or keystroke.
            return dict(session=dict(id=s['id'],events=events,expires=min(s['idle'],s['expires']),
                        server_time=now,ttl=max(0,min(self.IDLE,s['idle']-now,s['expires']-now)),
                        offer=s['offer'],ice_servers=s['ice_servers'] if s['offer'] else []))

    def agent_frame(self,device,data):
        with self.hub.lock:
            self.prune()
            s=self.sessions.get(data.get('session_id'))
            check(s and s['device_id']==device['id'],'Desktop session ended or unavailable.',404)
            if data.get('error'):
                s.update(error='The computer could not capture or control its desktop. Check the local agent.',frame=None,queue=[])
            else:
                frame=frame_data(data)
                s.update(frame=frame,error='')
            return dict(ok=True)



    def signal(self,owner,identity,data):
        with self.hub.lock:
            s=self.owned(owner,identity)
            check(s['video_supported'],'Live video is unavailable. Use screenshot fallback.',409)
            offer=session_description(data,'offer')
            check(not s['offer'] or s['offer']==offer,'A video offer already exists for this session.',409)
            s['offer']=offer
            return dict(ok=True)

    def agent_answer(self,device,data):
        with self.hub.lock:
            self.prune()
            s=self.sessions.get(data.get('session_id'))
            check(s and s['device_id']==device['id'],'Desktop session ended or unavailable.',404)
            check(s['offer'],'No video negotiation is active.',409)
            if data.get('error') is True:
                s.update(video_error='Live video could not connect. Using screenshot fallback.',video_seen=0)
                return dict(ok=True)
            answer=session_description(data,'answer')
            check(not s['answer'] or s['answer']==answer,'A video answer already exists for this session.',409)
            s.update(answer=answer,video_error='')
            return dict(ok=True)

    def agent_video(self,device,data):
        with self.hub.lock:
            self.prune()
            s=self.sessions.get(data.get('session_id'))
            check(s and s['device_id']==device['id'],'Desktop session ended or unavailable.',404)
            check(type(data.get('streaming')) is bool,'Video status must be true or false.')
            check(s['answer'] or not data['streaming'],'Video is not negotiated.',409)
            check(not s['video_error'] or not data['streaming'],'Video has ended for this session.',409)
            if data['streaming']: s['error']=''
            s['video_seen']=time.time() if data['streaming'] else 0
            return dict(ok=True)

