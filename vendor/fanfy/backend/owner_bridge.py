"""Owner-side provider adapter, isolated from the UI. No DB or HTTP listener.
One inherited socket connects to one unprivileged queue worker. Only a fixed
text-only request type is supported. An owner-only marker precedes dispatch.
"""
import json, os, pwd, socket, subprocess, sys
from pathlib import Path
from worker import provider,PROMPT

LIMIT=512*1024

def main():
    owner_dir=Path(os.environ['FANFY_OWNER_STATE']); mode=os.environ['FANFY_BROKER_MODE']
    if mode not in ('writer','fixture') or os.getuid()!=0: raise SystemExit('Private launcher required')
    if owner_dir.stat().st_uid!=0 or owner_dir.stat().st_mode & 0o077: raise SystemExit('Insecure marker directory')
    if mode=='writer':
        client,_=provider();client.close()  # Resolve auth/config only, never generate at startup.
    account=pwd.getpwnam('arcon-fanfy-preview-api'); server_sock,worker_sock=socket.socketpair()
    childenv={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8','HOME':'/nonexistent','FANFY_DB':os.environ['FANFY_DB'],'FANFY_OWNER_SOCKET':'1','FANFY_GENERATION':'writer','FANFY_PROVIDER_FD':str(worker_sock.fileno()),'PYTHONDONTWRITEBYTECODE':'1'}
    child=subprocess.Popen(['/usr/bin/python3',str(Path(__file__).with_name('worker.py'))],env=childenv,user=account.pw_uid,group=account.pw_gid,extra_groups=[],pass_fds=(worker_sock.fileno(),));worker_sock.close()
    try:
        with server_sock,server_sock.makefile('rwb') as channel:
            if channel.readline(8)!=b'READY\n':raise RuntimeError('Worker did not acquire queue')
            (Path(os.environ['RUNTIME_DIRECTORY'])/'ready').write_text(str(os.getpid()))
            while True:
                try:
                    record=channel.readline(LIMIT+1)
                    if not record:break
                    if len(record)>LIMIT or not record.endswith(b'\n'):raise ValueError('oversize')
                    info=json.loads(record)
                    if set(info)!={'story','prompt','title'} or not isinstance(info['story'],dict) or len(record)>65537:raise ValueError('invalid')
                    text=record.decode('utf-8').strip()
                    if mode=='fixture':
                        out='Контрольная сцена через изолированный обработчик.'
                    else:
                        client,model=provider()
                        try:
                            prompt=PROMPT.read_text()
                            # Running was committed by the queue before reaching this boundary.
                            messages=[{'role':'system','content':prompt},{'role':'user','content':text}]
                            choice=client.chat.completions.create(model=model,messages=messages,tools=[],timeout=100).choices[0]
                            out=choice.message.content
                            if choice.finish_reason!='stop' or choice.message.tool_calls or not isinstance(out,str) or not out.strip() or len(out)>64000:raise ValueError('incomplete')
                        finally:client.close()
                    answer={'text':out}
                except Exception:answer={'error':'not-confirmed'}
                channel.write(json.dumps(answer,ensure_ascii=False).encode()+b'\n');channel.flush()
    finally:
        if child.poll() is None:child.terminate()
        child.wait(timeout=4)
    raise SystemExit('Queue worker ended')
if __name__=='__main__':main()
