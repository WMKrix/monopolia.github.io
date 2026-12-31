const CORS={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Cache-Control':'no-store'};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHASES=['roll','buy','auction','debt','event','end','finished'];
const ACTIONS=new Set(['roll','buy','auction','bid','pass','pay','event','exchange','build','sell_building','mortgage','redeem','end']);
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...CORS,'Content-Type':'application/json; charset=utf-8'}});
const copy=x=>JSON.parse(JSON.stringify(x));
const isInt=(x,min=0,max=1e9)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const safeSend=(ws,value)=>{try{ws.send(JSON.stringify(value));}catch{}};
const fail=(ws,message,requestId)=>safeSend(ws,{type:'error',message,requestId});
function validSnapshot(s,members){
 if(!s||s.saveVersion!==1||!isInt(s.revision)||!PHASES.includes(s.phase)||!Array.isArray(s.players)||s.players.length<2||s.players.length>4||!isInt(s.turn,0,s.players.length-1)||!isInt(s.round,1)||!isInt(s.laps)||!Array.isArray(s.properties)||s.properties.length!==28||!Array.isArray(s.logs)||s.logs.length>100||!s.logs.every(x=>typeof x==='string'&&x.length<=500)||!Array.isArray(s.dice)||s.dice.length!==2||!s.dice.every(x=>isInt(x,1,6)))return false;
 const ids=new Set(),tokens=new Set(),currencies=['USD','EUR','BTC'];
 for(const p of s.players){const m=members.find(x=>x.clientId===p?.id);if(!m||ids.has(p.id)||p.name!==m.name||p.bot!==false||p.token!==m.token||tokens.has(p.token)||!isInt(p.position,0,27)||!isInt(p.laps)||!isInt(p.jail,0,1)||typeof p.bankrupt!=='boolean'||!currencies.every(c=>isInt(p.wallet?.[c])))return false;ids.add(p.id);tokens.add(p.token);}
 if(!currencies.every(c=>Number.isFinite(s.rates?.[c])&&s.rates[c]>=.1&&s.rates[c]<=10)||!isInt(s.doubles,0,3)||!isInt(s.marketVersion)||typeof s.freeExchange!=='boolean')return false;
 const specials=new Set([0,4,7,12,14,17,21,25,26,27]);for(let i=0;i<28;i++){const a=s.properties[i];if(specials.has(i)){if(a!==null)return false;}else if(!a||!(a.owner===null||ids.has(a.owner))||!isInt(a.level,0,5)||typeof a.mortgaged!=='boolean'||(a.owner===null&&(a.level||a.mortgaged))||(a.mortgaged&&a.level))return false;}
 if(s.phase==='buy'&&(specials.has(s.players[s.turn].position)||s.properties[s.players[s.turn].position].owner!==null))return false;
 if(s.phase==='auction'){const a=s.auction;if(!a||!isInt(a.index,0,27)||specials.has(a.index)||s.properties[a.index].owner!==null||!isInt(a.bid)||!(a.bidder===null||ids.has(a.bidder))||!Array.isArray(a.passed)||!a.passed.every(id=>ids.has(id))||!Number.isFinite(a.deadline))return false;}
 if(s.phase==='debt'){const d=s.debt;if(!d||!isInt(d.amount,1)||!currencies.includes(d.currency)||!(d.to===null||ids.has(d.to)))return false;}
 if(s.phase==='event'&&(!s.event||typeof s.event.text!=='string'||typeof s.event.title!=='string'||!['board','fund','chance'].includes(s.event.kind)||!currencies.includes(s.event.currency)||!isInt(Math.abs(s.event.amount),1)))return false;
 if(s.phase==='finished'&&!(s.winner===null||ids.has(s.winner)))return false;
 if(s.lastMove!==null&&(!s.lastMove||!ids.has(s.lastMove.id)||!isInt(s.lastMove.from,0,27)||!isInt(s.lastMove.steps,2,12)||!isInt(s.lastMove.revision,1,s.revision)))return false;
 return true;
}
export default {async fetch(request,env){
 const url=new URL(request.url);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:CORS});
 if(url.pathname==='/')return json({service:'WMKRIX GAMES',protocol:1,websocket:'/ws?room=XXXX'});
 if(url.pathname!=='/ws')return json({error:'Not found'},404);
 const room=url.searchParams.get('room')||'';
 if(!/^\d{4}$/.test(room))return json({error:'Room must contain four digits'},400);
 if(request.method!=='GET'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return json({error:'WebSocket required'},426);
 return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(request);
}};
export class Room{
 constructor(state,env){this.state=state;this.env=env;this.members=[];this.snapshot=null;this.paused=false;this.host=null;this.code=null;this.chain=Promise.resolve();state.blockConcurrencyWhile(async()=>{const data=await state.storage.get(['members','savedState','paused_game','paused','host','code']);this.members=data.get('members')||[];this.code=data.get('code')||null;this.paused=!!data.get('paused');this.snapshot=(this.paused?data.get('paused_game'):null)||data.get('savedState')||null;const sockets=this.connections(),storedHost=data.get('host');this.host=sockets.some(w=>w.deserializeAttachment().clientId===storedHost)?storedHost:sockets[0]?.deserializeAttachment()?.clientId||null;if(this.host&&this.host!==storedHost){await this.state.storage.put('host',this.host);this.publishHost();}});}
 serial(fn){const run=this.chain.then(fn,fn);this.chain=run.catch(()=>{});return run;}
 connections(exclude=null){return this.state.getWebSockets().filter(w=>w!==exclude&&w.readyState===1&&w.deserializeAttachment()?.clientId);}
 publicPlayers(){const online=new Set(this.connections().map(w=>w.deserializeAttachment().clientId));return this.members.map(({clientId,name,token})=>({clientId,playerId:clientId,name,token,online:online.has(clientId)}));}
 broadcast(value,exclude=null){for(const w of this.connections(exclude))safeSend(w,value);}
 socketFor(id){return this.connections().find(w=>w.deserializeAttachment().clientId===id);}
 publishRoster(){this.broadcast({type:'players',players:this.publicPlayers()});}
 publishHost(){this.broadcast({type:'host',clientId:this.host,savedState:this.snapshot});}
 async persist(snapshot=this.snapshot,paused=this.paused){await this.state.storage.put({members:this.members,savedState:snapshot,paused,host:this.host,code:this.code});this.snapshot=snapshot;this.paused=paused;}
 async freeze(snapshot=this.snapshot){if(!snapshot)return;const s=copy(snapshot);if(s.phase==='auction'&&!Number.isFinite(s.auction.remainingMs)){s.auction.remainingMs=Math.max(0,Math.min(10000,s.auction.deadline-Date.now()));}await this.state.storage.put({paused_game:s,savedState:s,paused:true,members:this.members,host:this.host,code:this.code});this.snapshot=s;this.paused=true;}
 async resume(){if(!this.paused)return;const s=copy(this.snapshot);if(s?.phase==='auction'){s.auction.deadline=Date.now()+(Number.isFinite(s.auction.remainingMs)?s.auction.remainingMs:10000);delete s.auction.remainingMs;}await this.persist(s,false);await this.state.storage.delete('paused_game');}
 async fetch(request){return this.serial(async()=>{const url=new URL(request.url);this.code=url.searchParams.get('room');const pair=new WebSocketPair(),[client,server]=Object.values(pair);const secret=url.searchParams.get('key')||'',name=(url.searchParams.get('name')||'Инвестор').trim().slice(0,24)||'Инвестор';const reject=(message,slots=[])=>{server.accept();safeSend(server,{type:'rejected',message,slots});server.close(1008,'Room rejected');return new Response(null,{status:101,webSocket:client});};
 if(!UUID.test(secret))return reject('Неверный ключ игрока.');
 let member=this.members.find(m=>m.secret===secret);
 if(url.searchParams.get('create')==='1'&&!member&&(this.members.length||this.snapshot))return reject('Код уже занят. Создайте другую комнату.');
 if(!member){const replace=url.searchParams.get('replace');if(this.snapshot){if(replace){member=this.members.find(m=>m.clientId===replace);if(!member||this.socketFor(member.clientId))return reject('Место уже занято.');member.secret=secret;}else{return reject('Партия уже началась. Выберите свободное сохранённое место.',this.publicPlayers().filter(p=>!p.online));}}else{if(this.members.length>=4)return reject('Комната заполнена.');const token=[0,1,2,3].find(t=>!this.members.some(m=>m.token===t));const playerId=crypto.randomUUID();member={clientId:playerId,playerId,secret,name,token};this.members.push(member);}}else if(!this.snapshot)member.name=name;
 const previous=this.socketFor(member.clientId);if(previous){previous.serializeAttachment(null);try{previous.close(4001,'Replaced by new connection');}catch{}}
 this.state.acceptWebSocket(server);server.serializeAttachment({clientId:member.clientId});if(!this.host||!this.socketFor(this.host))this.host=member.clientId;
 const wasPaused=this.paused;if(this.paused)await this.resume();else await this.persist();
 safeSend(server,{type:'welcome',clientId:member.clientId,isHost:this.host===member.clientId,players:this.publicPlayers(),savedState:this.snapshot,room:url.searchParams.get('room'),resumed:wasPaused});
 this.publishRoster();this.publishHost();if(wasPaused)this.broadcast({type:'resumed',savedState:this.snapshot},server);
 return new Response(null,{status:101,webSocket:client});});}
 async webSocketMessage(ws,message){return this.serial(async()=>{const id=ws.deserializeAttachment()?.clientId;if(!id||!this.members.some(m=>m.clientId===id))return;if(message==='ping'){try{ws.send('pong');}catch{}return;}if(typeof message!=='string'||new TextEncoder().encode(message).byteLength>100000){fail(ws,'Сообщение слишком большое или неверного типа');return;}let data;try{data=JSON.parse(message);}catch{fail(ws,'Некорректный JSON');return;}if(!data||typeof data!=='object')return;
 if(data.type==='ping'){safeSend(ws,{type:'pong'});return;}
 if(this.paused){fail(ws,'Комната на паузе',data.requestId);return;}
 if(data.type==='profile'){if(this.snapshot)return fail(ws,'Партия уже началась');const member=this.members.find(m=>m.clientId===id);if(!isInt(data.token,0,3)||this.members.some(m=>m!==member&&m.token===data.token))return fail(ws,'Фишка занята');member.token=data.token;await this.persist();this.publishRoster();return;}
 if(data.type==='action'){if(!this.snapshot||this.snapshot.phase==='finished'||!data.payload||!ACTIONS.has(data.payload.kind)||!isInt(data.revision)||data.revision!==this.snapshot.revision)return fail(ws,'Состояние изменилось. Повторите действие.',data.requestId);if(JSON.stringify(data.payload).length>2000)return fail(ws,'Слишком большое действие');const host=this.socketFor(this.host);if(!host)return fail(ws,'Хост недоступен');safeSend(host,{type:'action',from:id,payload:data.payload,revision:data.revision,requestId:data.requestId});return;}
 if(data.type==='sync_state'||data.type==='save_and_pause'){
 if(id!==this.host)return fail(ws,'Только хост может сохранять состояние',data.requestId);
 const s=data.state;if(!validSnapshot(s,this.members))return fail(ws,'Некорректная структура партии',data.requestId);
 if(this.snapshot){const old=this.snapshot;if(s.players.length!==old.players.length||!old.players.every((p,i)=>s.players[i]?.id===p.id))return fail(ws,'Состав партии изменён',data.requestId);if(data.type==='sync_state'&&s.revision!==old.revision+1)return fail(ws,'Устаревшая версия партии',data.requestId);if(data.type==='save_and_pause'&&(s.revision!==old.revision||JSON.stringify(s)!==JSON.stringify(old)))return fail(ws,'Дождитесь подтверждения синхронизации',data.requestId);}else{if(data.type!=='sync_state'||s.revision!==0||s.phase!=='roll'||s.turn!==0||s.round!==1||s.laps!==0||s.players.some(p=>p.position!==0||p.bankrupt||p.jail||p.laps||['USD','EUR','BTC'].some(c=>p.wallet[c]!==1500))||s.properties.some(a=>a?.owner!==null&&a!==null)||s.players.length!==this.connections().length||!this.publicPlayers().filter(p=>p.online).every(p=>s.players.some(x=>x.id===p.clientId)))return fail(ws,'Неверный начальный состав',data.requestId);this.members=this.members.filter(m=>s.players.some(p=>p.id===m.clientId));}
 if(data.type==='save_and_pause'){await this.freeze(s);this.broadcast({type:'paused',room:this.code,savedState:this.snapshot,players:this.publicPlayers()});for(const w of this.connections()){try{w.close(4000,'Game paused');}catch{}}return;}
 await this.persist(copy(s),false);this.broadcast({type:'sync_state',state:this.snapshot,requestId:data.requestId});return;
 }
 if(data.type==='action_error'&&id===this.host){const target=this.socketFor(data.to);if(target)fail(target,String(data.message||'Действие отклонено').slice(0,200),data.requestId);return;}
 fail(ws,'Неизвестный тип сообщения',data.requestId);});}
 async disconnect(ws){return this.serial(async()=>{const id=ws.deserializeAttachment()?.clientId;if(!id)return;ws.serializeAttachment(null);const remaining=this.connections(ws);if(!this.snapshot&&!remaining.some(w=>w.deserializeAttachment()?.clientId===id)){this.members=this.members.filter(m=>m.clientId!==id);await this.persist();}if(this.host===id&&!remaining.some(w=>w.deserializeAttachment()?.clientId===id)){this.host=remaining[0]?.deserializeAttachment()?.clientId||null;await this.state.storage.put('host',this.host);this.publishHost();}if(!remaining.length&&this.snapshot&&!this.paused)await this.freeze();this.publishRoster();});}
 async webSocketClose(ws,code,reason){await this.disconnect(ws);try{if(code>=1000&&code<5000&&![1004,1005,1006,1015].includes(code))ws.close(code,reason);else ws.close();}catch{}}
 async webSocketError(ws){await this.disconnect(ws);try{ws.close(1011,'Connection error');}catch{}}
}
