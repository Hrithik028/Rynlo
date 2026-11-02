"""Exercise packaged runtime without model calls or desktop capture."""
import json,os,subprocess,sys,time,queue,threading,socket
from pathlib import Path
from urllib.request import Request,urlopen
root=Path(__file__).resolve().parents[1]
exe=root/'apps/windows/runtime/relay-runtime/relay-runtime.exe'
state=root/'work/native-runtime-qa'
config=dict(state=str(state),origin='http://127.0.0.1:8788',local=True,root=str(root),coding=False,desktop=False,shell=False)
p=subprocess.Popen([str(exe)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,creationflags=subprocess.CREATE_NO_WINDOW)
q=queue.Queue()
threading.Thread(target=lambda:[q.put(line) for line in p.stdout],daemon=True).start()
try:
 p.stdin.write(json.dumps(config)+'\n');p.stdin.flush()
 until=time.monotonic()+90
 while True:
  line=q.get(timeout=max(.1,until-time.monotonic()))
  if line.startswith('RELAY_ERROR '):raise AssertionError(line)
  if line.startswith('RELAY_READY '):break
 ready=json.loads(line[12:]);cookie=ready['cookie']
 def api(path):
  with urlopen(Request(config['origin']+path,headers={'Cookie':cookie}),timeout=5) as r:return json.load(r)
 for _ in range(30):
  snapshot=api('/api/state')
  if snapshot['devices']:break
  time.sleep(.5)
 assert snapshot['devices'],'No heartbeat received'
 print('Packaged hub start, owner cookie, auto-pair and agent heartbeat passed.',flush=True)
 # A second launcher must refuse the occupied port, never authenticate to another hub.
 other=subprocess.run([str(exe)],input=json.dumps(dict(config,state=str(state/'second')))+'\n',capture_output=True,text=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW)
 assert other.returncode!=0 and 'RELAY_READY' not in other.stdout
 print('Occupied local port is rejected.',flush=True)
 p.stdin.close() # Simulate native app exiting/crashing.
 assert p.wait(timeout=25)==0
 try:
  with socket.create_connection(('127.0.0.1',8788),timeout=1):raise AssertionError('Hub stayed alive after parent EOF')
 except OSError:pass
 print('Parent pipe EOF stops the owned runtime and releases the port.',flush=True)
finally:
 if p.poll() is None:p.kill();p.wait()
