"""Isolated Claude SDK runner. Stdout is a bounded Relay protocol, never a shell."""
import asyncio, json, sys, threading, uuid
from pathlib import Path

def emit(value):
    sys.stdout.write(json.dumps(value)+'\n');sys.stdout.flush()

async def run(p):
    from claude_agent_sdk import ClaudeSDKClient, ClaudeAgentOptions, PermissionResultAllow, PermissionResultDeny, AssistantMessage, TextBlock, ResultMessage, SystemMessage
    loop=asyncio.get_running_loop();answers={};approval_lock=asyncio.Lock()
    def reader():
        for line in sys.stdin:
            try:msg=json.loads(line)
            except ValueError:continue
            identity=msg.get('id');result=msg.get('result')
            def deliver(identity=identity,result=result):
                future=answers.get(identity)
                if future and not future.done():future.set_result(result)
            loop.call_soon_threadsafe(deliver)
    threading.Thread(target=reader,daemon=True).start()
    async def permission(tool,input,context):
        if tool=='AskUserQuestion':return PermissionResultDeny(message='Ask the owner in your response; Relay accepts their reply as the next instruction.')
        details={'tool':tool,'input':input}
        if len(json.dumps(details))>48000:return PermissionResultDeny(message='Request too large for remote approval. Review on the PC.')
        async with approval_lock:
            identity=uuid.uuid4().hex;future=loop.create_future();answers[identity]=future
            emit({'id':identity,'method':'claude/canUseTool','params':details})
            try:
                result=await asyncio.wait_for(future,p['timeout'])
                return PermissionResultAllow(updated_input=input) if result and result.get('decision')=='accept' else PermissionResultDeny(message='Declined by Relay owner.')
            finally:answers.pop(identity,None)
    options=ClaudeAgentOptions(cwd=p['cwd'],permission_mode='default',can_use_tool=permission,
        resume=p.get('session_id') or None,fork_session=bool(p.get('session_id')),model=p.get('model') or None,
        max_turns=50,setting_sources=['user','project','local'],stderr=lambda text:None)
    # Do not opt into bypassPermissions, auto-edit, or automatic permission updates.
    async with ClaudeSDKClient(options=options) as client:
        await client.query(p['prompt'])
        async for message in client.receive_response():
            if isinstance(message,SystemMessage) and message.subtype=='init':
                emit({'method':'session','params':{'session_id':message.data.get('session_id','')}})
            elif isinstance(message,AssistantMessage):
                text='\n'.join(b.text for b in message.content if isinstance(b,TextBlock))
                if text:emit({'method':'output','params':{'text':text}})
            elif isinstance(message,ResultMessage):
                emit({'method':'complete','params':{'session_id':message.session_id,'failed':message.is_error,'text':message.result or ''}})
                return
    raise RuntimeError('Claude exited without a completion result.')

def main():
    if '--login' in sys.argv:
        import subprocess,claude_agent_sdk
        cli=Path(claude_agent_sdk.__file__).parent/'_bundled'/('claude.exe' if sys.platform=='win32' else 'claude')
        raise SystemExit(subprocess.call([str(cli),'auth','login']))
    try:
        line=sys.stdin.readline(64001)
        if len(line)>64000:raise ValueError('Instruction too large.')
        p=json.loads(line)['params']
        asyncio.run(asyncio.wait_for(run(p),timeout=p['timeout']))
    except BaseException as exc:
        emit({'method':'failed','params':{'message':str(exc)[:1200] or type(exc).__name__}})
        raise SystemExit(1)

if __name__=='__main__':main()
