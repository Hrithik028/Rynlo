"""Exercise runtime without model calls or capture; --source skips packaging."""
import json,os,subprocess,sys,time,queue,threading,socket
from pathlib import Path
from urllib.request import Request,urlopen
root=Path(__file__).resolve().parents[1]
exe=root/'apps/windows/runtime/relay-runtime/relay-runtime.exe'
source='--source' in sys.argv
command=[sys.executable,str(root/'apps/runtime/relay_runtime.py')] if source else [str(exe)]
env=dict(os.environ,PYTHONPATH=str(root))
state=root/'work'/('source-runtime-qa' if source else 'native-runtime-qa')
config=dict(state=str(state),origin='http://127.0.0.1:8788',local=True,root=str(root),coding=False,desktop=False,shell=False)
p=subprocess.Popen(command,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,creationflags=subprocess.CREATE_NO_WINDOW)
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
 snapshot=api('/api/state')
 assert snapshot['devices'] and snapshot['devices'][0]['online'],'READY emitted before acknowledged heartbeat'
 print('Hub start, owner cookie, auto-pair and acknowledged readiness passed.',flush=True)
 # A second launcher must refuse the occupied port, never authenticate to another hub.
 other=subprocess.run(command,env=env,input=json.dumps(dict(config,state=str(state/'second')))+'\n',capture_output=True,text=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW)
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
