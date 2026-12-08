"""Single-user worker. No tools, shell execution, automatic re-dispatch, or fallback."""
import argparse
import fcntl
import json
import os
import time
from pathlib import Path
from urllib.parse import urlsplit
import server
import generation as gen

PROMPT = Path(__file__).resolve().parents[1]/'docs/ai/coauthor-system-prompt.ru.txt'

def provider():
    from hermes_cli.config import load_config
    from agent.auxiliary_client import CodexAuxiliaryClient, resolve_provider_client
    cfg=load_config()['model']
    if cfg.get('provider')!='openai-codex': raise RuntimeError('Not the personal provider')
    client,name=resolve_provider_client('openai-codex',cfg['default'])
    if type(client) is not CodexAuxiliaryClient: raise RuntimeError('Unexpected provider')
    url=urlsplit(str(client.base_url))
    if url.scheme!='https' or url.hostname!='chatgpt.com' or url.port not in (None,443): raise RuntimeError('Unexpected provider origin')
    client._real_client.max_retries=0
    return client,name

def run_job(db,job,mode,channel=None):
    stage='failed'
    try:
        if mode=='fixture':
            time.sleep(1.3)
            body='Тест без модели. Глава: '+job['title']+'.'
        else:
            if channel is None:raise RuntimeError('Missing private owner channel')
            stage='uncertain'
            channel.write(job['snapshot'].encode()+b'\n');channel.flush()
            reply=channel.readline(512*1024+1)
            if not reply.endswith(b'\n'):raise ValueError('Incomplete response')
            body=json.loads(reply)['text']
        gen.finish(db,job,body)
    except Exception:
        db.rollback();gen.fail(db,job['id'],stage)

def main():
    p=argparse.ArgumentParser();p.add_argument('--check-provider',action='store_true');a=p.parse_args()
    if a.check_provider:
        c,_=provider();c.close();print('Personal provider resolved; no completion called.');return
    mode=gen.mode()
    if mode not in ('fixture','writer') or not os.environ.get('FANFY_DB'):raise SystemExit('Explicit mode and DB required')
    if mode=='writer' and os.environ.get('FANFY_OWNER_SOCKET')!='1':raise SystemExit('Requires private owner launcher')
    channel=os.fdopen(int(os.environ['FANFY_PROVIDER_FD']),'r+b',buffering=0) if mode=='writer' else None
    with open(str(server.DB)+'.worker-lock','a') as lock, server.connect() as db:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB);gen.recover(db,mode)
        if channel:channel.write(b'READY\n');channel.flush()
        last=0
        while True:
            if mode=='writer' and time.monotonic()-last>=5:
                gen.heartbeat(db);last=time.monotonic()
            job=gen.claim(db,mode)
            if job:run_job(db,job,mode,channel)
            else:time.sleep(.4)
if __name__=='__main__':main()
