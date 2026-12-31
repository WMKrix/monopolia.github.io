"""Chromium UI integration using in-memory HTML, localStorage and WebSocket adapters.
The Worker runs unchanged in a Node emulator. No live Cloudflare account is required.
Requires: Python playwright, websockets; Chromium; Node.js.
Run: python tests/browser.test.py
"""
import base64
from contextlib import ExitStack
import json
import os
import pathlib
import re
import subprocess
import threading
import time
import uuid
from playwright.sync_api import sync_playwright, expect
from websockets.sync.server import serve
from websockets.sync.client import connect as ws_connect

ROOT=pathlib.Path(__file__).resolve().parents[1]
class QueuedSocket:
    def __init__(self):self.messages=[];self.lock=threading.Lock()
    def send(self,data):
        with self.lock:self.messages.append({'kind':'message','data':data})
    def close(self,code=1000,reason=''):
        with self.lock:self.messages.append({'kind':'close','code':code,'reason':reason})
    def drain(self):
        with self.lock:out=self.messages[:];self.messages.clear();return out
class Bridge:
    def __init__(self):
        self.proc=subprocess.Popen(['node',str(ROOT/'tests/worker-harness.cjs')],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,bufsize=1)
        assert json.loads(self.proc.stdout.readline())['kind']=='ready'
        self.connections={};self.results={};self.responses={};self.lock=threading.Lock();self.write_lock=threading.Lock();self.errors=[]
        threading.Thread(target=self.read,daemon=True).start()
        self.server=serve(self.handler,'127.0.0.1',0);self.port=self.server.socket.getsockname()[1]
        threading.Thread(target=self.server.serve_forever,daemon=True).start()
    def command(self,kind,**kwargs):
        rid=str(uuid.uuid4());event=threading.Event()
        with self.lock:self.results[rid]=[event,None]
        with self.write_lock:
            self.proc.stdin.write(json.dumps(dict(kind=kind,rid=rid,**kwargs))+'\n');self.proc.stdin.flush()
        if not event.wait(10):raise RuntimeError('Worker harness timeout: '+kind)
        with self.lock: result=self.results.pop(rid)[1]
        if result and result.get('kind')=='failure':raise RuntimeError(result['message'])
        return result
    def read(self):
        for line in self.proc.stdout:
            event=json.loads(line);kind=event['kind'];id=event.get('id')
            if kind in ('message','close'):
                with self.lock: ws=self.connections.get(id)
                if ws:
                    try:
                        if kind=='message':ws.send(event['data'])
                        else:ws.close(event['code'],event['reason'])
                    except Exception:pass
            elif kind in ('storage','http'):
                with self.lock:self.responses[id]=event
            elif kind in ('done','failure'):
                with self.lock:
                    if event['rid'] in self.results:
                        item=self.results[event['rid']];item[1]=event;item[0].set()
                if kind=='failure':self.errors.append(event['message'])
    def handler(self,ws):
        id=str(uuid.uuid4())
        with self.lock:self.connections[id]=ws
        try:
            self.command('connect',id=id,url='https://test.invalid'+ws.request.path)
            for message in ws:self.command('message',id=id,data=message)
        except Exception as e:
            if type(e).__name__ not in ('ConnectionClosedOK','ConnectionClosedError'):self.errors.append(str(e))
        finally:
            try:self.command('disconnect',id=id)
            except Exception as e:self.errors.append(str(e))
            with self.lock:self.connections.pop(id,None)
    def fake_connect(self,id,url):
        with self.lock:self.connections[id]=QueuedSocket()
        self.command('connect',id=id,url=url)
    def fake_poll(self,id):
        with self.lock:s=self.connections.get(id)
        return s.drain() if isinstance(s,QueuedSocket) else []
    def fake_close(self,id):
        self.command('disconnect',id=id)
        with self.lock:self.connections.pop(id,None)
    def storage(self,room):
        id=str(uuid.uuid4());self.command('storage',id=id,room=room)
        with self.lock:return self.responses.pop(id)['data']
    def http(self,url,method='GET'):
        id=str(uuid.uuid4());self.command('http',id=id,url=url,method=method)
        with self.lock:return self.responses.pop(id)
    def close(self):
        self.server.shutdown();self.proc.terminate();self.proc.wait(timeout=5)

def wait_storage(bridge,code,predicate):
    for _ in range(100):
        value=bridge.storage(code)
        if value and predicate(value):return value
        time.sleep(.05)
    raise AssertionError('Expected state not found: '+str(value))

HTML=(ROOT/'index.html').read_text().replace('<link rel="stylesheet" href="style.css"><script src="game.js" defer></script>','')
CSS=(ROOT/'style.css').read_text();JS=(ROOT/'game.js').read_text()
ART={f'image/{p.name}':f'data:image/{"webp" if p.suffix==".webp" else "png"};base64,{base64.b64encode(p.read_bytes()).decode()}' for p in (ROOT/'image').iterdir() if p.is_file()}
ADAPTER='''
window.__testStorage=Object.assign({},SEED);
Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem(k){return Object.hasOwn(__testStorage,k)?__testStorage[k]:null},setItem(k,v){__testStorage[k]=String(v)},removeItem(k){delete __testStorage[k]}}});
Math.random=(()=>{let i=0;return ()=>[.01,.2,.35,.1][i++%4]})();
const originalImageSrc=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');
const mapping=IMAGES;Object.defineProperty(HTMLImageElement.prototype,'src',{configurable:true,get:originalImageSrc.get,set(v){if(mapping[v])originalImageSrc.set.call(this,mapping[v]);else if(v.startsWith('image/')){queueMicrotask(()=>this.onerror?.(new Event('error')));}else originalImageSrc.set.call(this,v);}});
window.__testSockets=[];
class TestSocket{
 static CONNECTING=0;static OPEN=1;static CLOSING=2;static CLOSED=3;
 constructor(url){this.id=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');this.readyState=0;__testSockets.push(this);this.connected=__connect(this.id,String(url)).then(()=>{if(this.readyState!==0)return;this.readyState=1;this.onopen?.({});this.poll();});}
 async poll(){if(this.readyState!==1)return;const events=await __poll(this.id);for(const e of events){if(e.kind==='message')this.onmessage?.({data:e.data});else if(this.readyState===1){this.readyState=3;this.onclose?.({code:e.code,reason:e.reason});await __disconnect(this.id);return;}}if(this.readyState===1)setTimeout(()=>this.poll(),35);}
 send(data){if(this.readyState!==1)throw Error('Not connected');__message(this.id,data);}
 close(code=1000,reason=''){if(this.readyState>=2)return;this.readyState=3;this.connected.then(()=>__disconnect(this.id));this.onclose?.({code,reason});}
}
window.WebSocket=TestSocket;
'''
def main():
    bridge=Bridge();errors=[];screens=pathlib.Path(os.environ.get('WMKRIX_SCREENSHOTS','/tmp/wmkrix-screens'));screens.mkdir(parents=True,exist_ok=True)
    try:
        assert bridge.http('https://test.invalid/')['status']==200
        assert bridge.http('https://test.invalid/ws?room=abcd')['status']==400
        assert bridge.http('https://test.invalid/ws?room=0001')['status']==426
        assert bridge.http('https://test.invalid/ws','OPTIONS')['headers']['access-control-allow-origin']=='*'
        with ExitStack() as stack:
            clients=[]
            for i in range(4):
                raw=stack.enter_context(ws_connect(f'ws://127.0.0.1:{bridge.port}/ws?room=0071&key={uuid.uuid4()}&name=Player{i}'));clients.append(raw)
                welcome=json.loads(raw.recv(timeout=5));assert welcome['type']=='welcome' and welcome['isHost']==(i==0)
            extra=stack.enter_context(ws_connect(f'ws://127.0.0.1:{bridge.port}/ws?room=0071&key={uuid.uuid4()}&name=Extra'));assert json.loads(extra.recv(timeout=5))['type']=='rejected'
            clients[-1].send(json.dumps({'type':'ping'}))
            for _ in range(10):
                message=json.loads(clients[-1].recv(timeout=5))
                if message['type']=='pong':break
            assert message['type']=='pong'
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
            def load(tab,seed=None,missing=False):
                tab.goto('about:blank');images=dict(ART)
                if missing:images.pop('image/token-1.png')
                html=HTML.replace('src="image/board-bg.webp"',f'src="{ART["image/board-bg.webp"]}"')
                tab.set_content(html);tab.add_style_tag(content=CSS);tab.add_script_tag(content=ADAPTER.replace('SEED',json.dumps(seed or {})).replace('IMAGES',json.dumps(images)));tab.add_script_tag(content=JS)
            def page(width=1280,height=920,missing=False):
                context=browser.new_context(viewport={'width':width,'height':height},reduced_motion='reduce');tab=context.new_page();tab.on('pageerror',lambda e:errors.append(str(e)))
                tab.expose_function('__connect',bridge.fake_connect);tab.expose_function('__poll',bridge.fake_poll);tab.expose_function('__disconnect',bridge.fake_close);tab.expose_function('__message',lambda id,data:bridge.command('message',id=id,data=data));load(tab,missing=missing);return context,tab
            def disconnect(tab):
                stored=tab.evaluate('({...__testStorage})');tab.evaluate('__testSockets.forEach(s=>s.close())');tab.wait_for_timeout(200);return stored
            c,solo=page();solo.locator('#nickname').fill('Тестер');solo.locator('#solo').click();expect(solo.locator('#game')).to_be_visible();assert solo.locator('.cell').count()==28;assert solo.locator('.player').count()==3;assert solo.locator('.wallet').count()==9
            solo.screenshot(path=str(screens/'desktop.png'),full_page=True)
            solo.locator('#roll').click();expect(solo.locator('#modal-title')).to_have_text('Quantum AI',timeout=10000)
            solo.locator('#modal-close').click();solo.locator('#save-exit').click();solo.get_by_role('button',name='Сохранить и выйти',exact=True).last.click();expect(solo.locator('#modal-title')).to_have_text('Игра сохранена!');solo.get_by_role('button',name='В главное меню',exact=True).click();expect(solo.locator('#continue-solo')).to_be_visible()
            saved=solo.evaluate("JSON.parse(localStorage.getItem('monopoly_solo_save'))");assert saved['phase']=='buy' and saved['players'][0]['position']==3
            load(solo,solo.evaluate('({...__testStorage})'));solo.locator('#continue-solo').click();expect(solo.locator('#modal-title')).to_have_text('Quantum AI');solo.get_by_role('button',name='Купить за 220₿').click();expect(solo.locator('#cell-3')).to_have_class(re.compile(r'(?=.*\bowned\b)(?=.*\bactive-cell\b)'),timeout=5000);assert solo.evaluate("JSON.parse(localStorage.getItem('monopoly_solo_save')).properties[3].owner") == saved['players'][0]['id']
            solo.locator('#exchange').click();expect(solo.locator('#modal-title')).to_have_text('Валютная биржа');solo.get_by_role('button',name='Обменять',exact=True).click();assert solo.evaluate("JSON.parse(localStorage.getItem('monopoly_solo_save')).players[0].wallet.USD")==1400
            solo.locator('#end-turn').click();solo.wait_for_timeout(100);assert solo.evaluate("JSON.parse(localStorage.getItem('monopoly_solo_save')).turn")==1;c.close()
            c,mobile=page(390,844,True);mobile.locator('#solo').click();expect(mobile.locator('#game')).to_be_visible();mobile.wait_for_timeout(250);assert mobile.evaluate('document.documentElement.scrollWidth<=innerWidth');assert mobile.locator('.piece img').first.get_attribute('src').startswith('data:image/svg+xml,');mobile.screenshot(path=str(screens/'mobile.png'),full_page=True);c.close()
            hctx,host=page();gctx,guest=page(390,844)
            host.locator('#nickname').fill('Хост');host.locator('#create').click();expect(host.locator('#lobby')).to_be_visible();code=host.locator('#lobby-code').inner_text();assert len(code)==4
            guest.locator('#nickname').fill('Гость');guest.locator('#room-code').fill(code);guest.locator('#join').click();expect(guest.locator('#lobby')).to_be_visible();expect(host.locator('#lobby-count')).to_have_text('(2/4)');host.locator('#start-online').click();expect(host.locator('#game')).to_be_visible();expect(guest.locator('#game')).to_be_visible();expect(guest.locator('#roll')).to_be_disabled()
            first=wait_storage(bridge,code,lambda x:x.get('savedState',{}).get('revision')==0)['savedState'];assert first['players'][0]['name']=='Хост'
            hostkey=host.evaluate(f"JSON.parse(localStorage.getItem('monopoly_room_keys'))['{code}']")
            with ws_connect(f'ws://127.0.0.1:{bridge.port}/ws?room={code}&key={uuid.uuid4()}&name=Stranger') as intruder:
                rejected=json.loads(intruder.recv());assert rejected['type']=='rejected' and rejected['slots']==[]
            forged=json.loads(json.dumps(first));forged['revision']=1;forged['players'][1]['wallet']['USD']=999999
            guest.evaluate('(s)=>__testSockets.at(-1).send(JSON.stringify({type:"sync_state",state:s}))',forged);expect(guest.locator('#toast')).to_have_text('Только хост может сохранять состояние');assert bridge.storage(code)['savedState']['revision']==0
            bridge.command('hibernate',room=code)
            host.locator('#roll').click();expect(host.locator('#modal-title')).to_have_text('Quantum AI',timeout=10000);host.get_by_role('button',name='Выставить на аукцион').click();expect(guest.locator('#modal-title')).to_have_text('Аукцион · Quantum AI',timeout=10000);guest.get_by_role('button',name='+50',exact=True).click();expect(host.locator('.auction-amount')).to_have_text('50₿');expect(guest.locator('.auction-amount')).to_have_text('50₿');host.locator('#modal-close').click();host.locator('#save-exit').click();host.get_by_role('button',name='Сохранить и выйти',exact=True).last.click();expect(host.locator('#modal-title')).to_have_text('Игра сохранена!',timeout=10000);expect(guest.locator('#modal-title')).to_have_text('Игра сохранена!',timeout=10000)
            paused=wait_storage(bridge,code,lambda x:x.get('paused') is True);assert paused['paused_game']['auction']['bid']==50;assert 0<=paused['paused_game']['auction']['remainingMs']<=10000
            bridge.command('hibernate',room=code)
            host.get_by_role('button',name='В главное меню',exact=True).click();guest.get_by_role('button',name='В главное меню',exact=True).click();host.locator('#recent-rooms button').first.click();expect(host.locator('#game')).to_be_visible();expect(host.locator('.auction-amount')).to_have_text('50₿');guest.locator('#recent-rooms button').first.click();expect(guest.locator('#game')).to_be_visible();expect(guest.locator('.auction-amount')).to_have_text('50₿');host.get_by_role('button',name='Пас',exact=True).click();expect(host.locator('#cell-3')).to_have_class(re.compile(r'(?=.*\bowned\b)(?=.*\bactive-cell\b)'),timeout=10000);expect(guest.locator('#cell-3')).to_have_class(re.compile(r'(?=.*\bowned\b)(?=.*\bactive-cell\b)'),timeout=10000)
            owned=wait_storage(bridge,code,lambda x:x['savedState']['properties'][3]['owner'] is not None);assert owned['savedState']['properties'][3]['owner']==first['players'][1]['id']
            host.locator('#end-turn').click();expect(guest.locator('#roll')).to_be_enabled(timeout=10000);host_seed=disconnect(host);host.goto('about:blank');expect(guest.locator('#toast')).to_have_text('Вы стали хостом комнаты.',timeout=10000);guest.locator('#roll').click();guest.wait_for_timeout(2000)
            guest_seed=disconnect(guest);guest.goto('about:blank');auto=wait_storage(bridge,code,lambda x:x.get('paused') is True);assert auto['paused_game']['revision']>=owned['savedState']['revision']+1
            bridge.command('hibernate',room=code);load(host,host_seed);expect(host.locator('#game')).to_be_visible(timeout=10000);assert host.evaluate(f"JSON.parse(localStorage.getItem('monopoly_room_keys'))['{code}']")==hostkey
            newctx,newguest=page(390,844);newguest.locator('#room-code').fill(code);newguest.locator('#join').click();expect(newguest.locator('#modal-title')).to_have_text('Восстановление места');newguest.get_by_role('button',name='Гость',exact=True).click();expect(newguest.locator('#game')).to_be_visible();assert newguest.locator('.player-head b').filter(has_text='Гость (вы)').count()==1
            disconnect(host);disconnect(newguest);hctx.close();gctx.close();newctx.close();browser.close()
        assert not errors,errors
        assert not bridge.errors,bridge.errors
        print('Browser (in-memory adapters): desktop/mobile, 28 cells, fallback art, solo save/resume, buy/exchange, four-player limit, ping/pong, two clients, guest snapshot rejection, auction pause/resume, host transfer, auto-pause, hibernation, seat replacement: passed. No uncaught page errors.')
    finally:bridge.close()
if __name__=='__main__':main()
