'use strict';
const VERSION=1, MAX_ROUNDS=50, CURRENCIES=['USD','EUR','BTC'], SYMBOL={USD:'$',EUR:'€',BTC:'₿'}, COLORS=['#6af5ca','#ffbe68','#ac9aff','#ff829f'];
const SECTORS={tech:['IT и ИИ','BTC','#8c9aff'],bank:['Банки и Финтех','USD','#60d5b0'],auto:['Автопром и Роботы','EUR','#f3b56a'],energy:['Энергетика','USD','#f0da70'],media:['Медиа и Стриминг','EUR','#ed8dbb'],space:['Космос и Логистика','BTC','#79c9f7']};
const corp=(name,sector,price)=>({kind:'corp',name,sector,price,currency:SECTORS[sector][1],rent:Math.round(price*.24)});
const special=(kind,name)=>({kind,name});
const BOARD=[special('start','Старт'),corp('Neural Lab','tech',180),corp('Cloud Core','tech',200),corp('Quantum AI','tech',220),special('chance','Шанс'),corp('Nova Bank','bank',240),corp('Fintech One','bank',260),special('jail','Офшор / Тюрьма'),corp('Capital Trust','bank',280),corp('Auto Motion','auto',260),corp('Robot Works','auto',280),corp('Drive Future','auto',300),special('fund','Корп. фонд'),corp('Solar Grid','energy',300),special('exchange','Валютная биржа'),corp('Atom Power','energy',320),corp('Wind Systems','energy',340),special('tax','Налоговая'),corp('Stream Hub','media',340),corp('Media Vision','media',360),corp('Pixel Studio','media',380),special('board','Совет директоров'),corp('Orbit Cargo','space',400),corp('Lunar Link','space',420),corp('Mars Express','space',440),special('chance','Шанс'),special('fund','Корп. фонд'),special('tax','Налоговая')];
const DIFFICULTIES=['easy','medium','hard'], DIFFICULTY_LABEL={easy:'Лёгкий',medium:'Средний',hard:'Сложный'};
const KEY_TIER1_HASH = '6b52fa6376c29dace234208df3a48059f915b8dde78823f558e6abffb4ff79f9';
const KEY_TIER2_HASH = '786a2718bcc5fbb346e489f367ce549478ad621b937a5da4cfd8d417b8fe2daf';
async function checkAccessCode(raw) {
  const data = new TextEncoder().encode('wmkrix_monopoly_v1:' + String(raw || '').trim());
  const buf = await crypto.subtle.digest('SHA-256', data);
  const hex = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  if (hex === KEY_TIER1_HASH) return 1;
  if (hex === KEY_TIER2_HASH) return 2;
  return 0;
}
const difficultyOf=p=>p.difficulty??'easy';
const clone=o=>JSON.parse(JSON.stringify(o));
const integer=(n,min=0,max=1e9)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const money=n=>Math.floor(n).toLocaleString('ru-RU');
const player=(s,id)=>s.players.find(p=>p.id===id);
const current=s=>s.players[s.turn];
const log=(s,t)=>{s.logs.push(t);s.logs=s.logs.slice(-100);};
const assert=(v,msg)=>{if(!v)throw Error(msg);};
const randomDie=rng=>1+Math.floor(rng()*6);
const alive=s=>s.players.filter(p=>!p.bankrupt);
function newGame(roster,revision=0){return {saveVersion:VERSION,revision,players:roster.map((p,i)=>({id:p.id,name:p.name,token:p.token??i,bot:!!p.bot,...(p.bot?{difficulty:DIFFICULTIES.includes(p.difficulty)?p.difficulty:'easy'}:{}),position:0,wallet:{USD:800,EUR:600,BTC:500},laps:0,jail:0,bankrupt:false})),properties:BOARD.map(c=>c.kind==='corp'?{owner:null,level:0,mortgaged:false}:null),rates:{USD:1,EUR:1.1,BTC:1.4},round:1,laps:0,turn:0,phase:'roll',doubles:0,dice:[1,1],logs:['Партия началась.'],auction:null,debt:null,event:null,winner:null,freeExchange:false,lastMove:null,marketVersion:0};}
function validState(s){try{if(!s||s.saveVersion!==VERSION||!integer(s.revision)||!Array.isArray(s.players)||s.players.length<2||s.players.length>4||!integer(s.turn,0,s.players.length-1)||!integer(s.round,1)||!integer(s.laps)||!integer(s.doubles,0,3)||!integer(s.marketVersion)||typeof s.freeExchange!=='boolean'||!['roll','buy','auction','debt','event','end','finished'].includes(s.phase)||!Array.isArray(s.logs)||s.logs.length>100||!s.logs.every(x=>typeof x==='string')||!Array.isArray(s.properties)||s.properties.length!==28||!Array.isArray(s.dice)||s.dice.length!==2||!s.dice.every(x=>integer(x,1,6)))return false;
const ids=new Set(), tokens=new Set();for(const p of s.players){if(!p||typeof p.id!=='string'||!p.id||ids.has(p.id)||typeof p.name!=='string'||p.name.length>24||!integer(p.token,0,3)||tokens.has(p.token)||!integer(p.position,0,27)||!integer(p.laps)||!integer(p.jail,0,1)||typeof p.bot!=='boolean'||(p.bot&&p.difficulty!==undefined&&!DIFFICULTIES.includes(p.difficulty))||typeof p.bankrupt!=='boolean'||!CURRENCIES.every(c=>integer(p.wallet?.[c])))return false;ids.add(p.id);tokens.add(p.token);}
if(!CURRENCIES.every(c=>typeof s.rates?.[c]==='number'&&Number.isFinite(s.rates[c])&&s.rates[c]>=.1&&s.rates[c]<=10))return false;
for(let i=0;i<28;i++){const a=s.properties[i];if(BOARD[i].kind!=='corp'){if(a!==null)return false;}else if(!a||!(a.owner===null||ids.has(a.owner))||!integer(a.level,0,5)||typeof a.mortgaged!=='boolean'||(a.owner===null&&(a.level||a.mortgaged))||(a.mortgaged&&a.level))return false;}
if(s.phase==='buy'&&(BOARD[current(s).position].kind!=='corp'||s.properties[current(s).position].owner!==null))return false;
if(s.phase==='auction'){const a=s.auction;if(!a||!integer(a.index,0,27)||BOARD[a.index].kind!=='corp'||s.properties[a.index].owner!==null||!integer(a.bid)||!(a.bidder===null||ids.has(a.bidder))||!Array.isArray(a.passed)||!a.passed.every(id=>ids.has(id))||(a.easyBids!==undefined&&(!Array.isArray(a.easyBids)||!a.easyBids.every(id=>ids.has(id))))||!Number.isFinite(a.deadline))return false;}
if(s.phase==='debt'){const d=s.debt;if(!d||!integer(d.amount,1)||!CURRENCIES.includes(d.currency)||!(d.to===null||ids.has(d.to)))return false;}
if(s.phase==='event'&&(!s.event||typeof s.event.text!=='string'||typeof s.event.title!=='string'||!['board','fund','chance'].includes(s.event.kind)||!CURRENCIES.includes(s.event.currency)||!integer(Math.abs(s.event.amount),1)))return false;
if(s.phase==='finished'&&!(s.winner===null||ids.has(s.winner)))return false;if(s.lastMove!==null&&(!s.lastMove||!ids.has(s.lastMove.id)||!integer(s.lastMove.from,0,27)||!integer(s.lastMove.steps,2,12)||!integer(s.lastMove.revision,1,s.revision)))return false;return true;}catch{return false;}}
function rate(s,from,to){return s.rates[from]/s.rates[to];}
function quote(s,from,to,amount,free=s.freeExchange){return Math.floor(amount*rate(s,from,to)*(free?1:.95)+1e-9);}
function available(s,p,c){return p.wallet[c]+CURRENCIES.filter(x=>x!==c).reduce((n,x)=>n+quote(s,x,c,p.wallet[x]),0);}
function quickConvert(s,p,c,amount){if(available(s,p,c)<amount)return false;for(const from of CURRENCIES){if(from===c||p.wallet[c]>=amount)continue;const needed=amount-p.wallet[c], factor=rate(s,from,c)*(s.freeExchange?1:.95);let take=Math.min(p.wallet[from],Math.ceil(needed/factor-1e-9));const out=quote(s,from,c,take);if(out>0){p.wallet[from]-=take;p.wallet[c]+=out;log(s,`${p.name}: обмен ${take}${SYMBOL[from]} → ${out}${SYMBOL[c]}.`);}}return p.wallet[c]>=amount;}
function transfer(s,p,c,amount,to=null){assert(p.wallet[c]>=amount,'Недостаточно средств');p.wallet[c]-=amount;if(to)player(s,to).wallet[c]+=amount;}
function monopoly(s,p,sector){return BOARD.every((c,i)=>c.sector!==sector||(s.properties[i].owner===p.id&&!s.properties[i].mortgaged));}
function buildingPrice(i){return Math.ceil(BOARD[i].price*.45);}
function rent(s,i){const a=s.properties[i],c=BOARD[i];return a.mortgaged?0:c.rent*(a.level?[1,2.5,5,7,13,17][a.level]:monopoly(s,player(s,a.owner),c.sector)?2:1);}
function liquidatable(s,p,c){const w=clone(p.wallet);for(let i=0;i<28;i++){const a=s.properties[i];if(a?.owner===p.id&&!a.mortgaged)w[BOARD[i].currency]+=Math.floor(BOARD[i].price/2)+a.level*Math.floor(buildingPrice(i)/2);}return available(s,{wallet:w},c);}
function finish(s,winner){s.phase='finished';s.winner=winner?.id??null;s.auction=null;s.debt=null;s.event=null;s.lastMove=null;log(s,winner?`${winner.name} победил!`:'Партия завершена.');}
function netWorth(s,p){let total=CURRENCIES.reduce((n,c)=>n+p.wallet[c]*s.rates[c],0);for(let i=0;i<28;i++){const a=s.properties[i],c=BOARD[i];if(a?.owner===p.id)total+=(a.mortgaged?Math.ceil(c.price/2):c.price+a.level*buildingPrice(i))*s.rates[c.currency];}return total;}
function nextTurn(s){s.freeExchange=false;s.doubles=0;s.auction=null;s.debt=null;s.event=null;s.lastMove=null;for(let i=0;i<s.players.length;i++){s.turn=(s.turn+1)%s.players.length;if(s.turn===0){if(s.round>=MAX_ROUNDS){const ranking=alive(s).sort((a,b)=>netWorth(s,b)-netWorth(s,a)||a.token-b.token);log(s,'Лимит 50 кругов: победитель по стоимости капитала.');finish(s,ranking[0]);return;}s.round++;}if(!current(s).bankrupt)break;}s.phase='roll';log(s,`Ход: ${current(s).name}.`);}
function bankrupt(s,p,to){for(const c of CURRENCIES){if(to)player(s,to).wallet[c]+=p.wallet[c];p.wallet[c]=0;}for(const a of s.properties){if(a?.owner===p.id){a.owner=to;a.level=0;a.mortgaged=false;}}p.bankrupt=true;log(s,`${p.name} объявлен банкротом.`);if(alive(s).length<=1)finish(s,alive(s)[0]);else nextTurn(s);}
function afterLanding(s){s.debt=null;s.auction=null;s.event=null;s.phase=s.doubles>0&&current(s).jail===0?'roll':'end';}
function charge(s,p,c,amount,to=null){if(p.wallet[c]>=amount){transfer(s,p,c,amount,to);log(s,`${p.name} платит ${amount}${SYMBOL[c]}.`);afterLanding(s);}else if(liquidatable(s,p,c)<amount){bankrupt(s,p,to);}else{s.debt={currency:c,amount,to};s.phase='debt';log(s,`${p.name}: требуется ${amount}${SYMBOL[c]}.`);}}
function changeRates(s,rng){for(const c of ['EUR','BTC'])s.rates[c]=Math.max(.65,Math.min(2.5,Math.round(s.rates[c]*(.82+rng()*.36)*100)/100));s.marketVersion++;log(s,'Биржа обновила курсы валют.');}
function sendJail(s,p){p.position=7;p.jail=1;s.doubles=0;s.phase='end';log(s,`${p.name} отправлен в Офшор.`);}
function event(s,p,kind,rng){const cards=kind==='board'?[['USD',160,'Дивиденды совета директоров'],['EUR',-90,'Независимый аудит'],['BTC',120,'Премия за рост']]:kind==='fund'?[['EUR',110,'Корпоративный грант'],['USD',-65,'Взнос в фонд'],['BTC',90,'Инвестиционный бонус']]:[['USD',140,'Удачная инвестиция'],['BTC',-85,'Расходы на кибербезопасность'],['EUR',100,'Новый контракт'],['USD',-200,'Штраф регулятора']];const [currency,amount,title]=cards[Math.floor(rng()*cards.length)];s.event={kind,title,text:`${title}: ${amount>0?'+':''}${amount}${SYMBOL[currency]}`,currency,amount};s.phase='event';log(s,`${p.name}: ${s.event.text}.`);}
function land(s,p,rng){const i=p.position,c=BOARD[i],a=s.properties[i];if(c.kind==='corp'){if(a.owner===null)s.phase='buy';else if(a.owner!==p.id&&!a.mortgaged)charge(s,p,c.currency,rent(s,i),a.owner);else afterLanding(s);}else if(c.kind==='tax')charge(s,p,'USD',100);else if(['chance','fund','board'].includes(c.kind))event(s,p,c.kind,rng);else{if(c.kind==='exchange'){s.freeExchange=true;log(s,`${p.name}: обмен без комиссии до конца хода.`);}afterLanding(s);}}
function settleAuction(s){const a=s.auction;if(a.bidder){const p=player(s,a.bidder),c=BOARD[a.index];if(quickConvert(s,p,c.currency,a.bid)){transfer(s,p,c.currency,a.bid);s.properties[a.index].owner=p.id;log(s,`${p.name} выиграл аукцион: ${c.name}, ${a.bid}${SYMBOL[c.currency]}.`);}}else log(s,'Аукцион завершён без ставок.');afterLanding(s);}
function assetAction(s,p,a){const i=a.index,c=BOARD[i],o=s.properties[i];assert(integer(i,0,27)&&c?.kind==='corp'&&o.owner===p.id,'Актив не принадлежит вам');const group=BOARD.map((x,j)=>x.sector===c.sector?s.properties[j]:null).filter(Boolean);if(a.kind==='build'){assert(s.phase!=='debt'&&!o.mortgaged&&o.level<5&&monopoly(s,p,c.sector)&&group.every(x=>x.level>=o.level),'Нужна полная отрасль и равномерная застройка');assert(quickConvert(s,p,c.currency,buildingPrice(i)),'Не хватает средств');transfer(s,p,c.currency,buildingPrice(i));o.level++;log(s,`${p.name}: развитие ${c.name}, уровень ${o.level}.`);}else if(a.kind==='sell_building'){assert(o.level>0&&group.every(x=>x.level<=o.level),'Сначала продайте самый высокий уровень');o.level--;p.wallet[c.currency]+=Math.floor(buildingPrice(i)/2);log(s,`${p.name}: продан уровень ${c.name}.`);}else if(a.kind==='mortgage'){assert(!o.mortgaged&&group.every(x=>x.level===0),'Сначала продайте все постройки отрасли');o.mortgaged=true;p.wallet[c.currency]+=Math.floor(c.price/2);log(s,`${p.name}: залог ${c.name}.`);}else if(a.kind==='redeem'){assert(s.phase!=='debt'&&o.mortgaged,'Актив не в залоге или есть долг');const cost=Math.ceil(Math.floor(c.price/2)*1.1);assert(quickConvert(s,p,c.currency,cost),'Недостаточно средств для выкупа');transfer(s,p,c.currency,cost);o.mortgaged=false;log(s,`${p.name}: выкуп ${c.name}.`);}}
function reduce(original,id,a,now=Date.now(),rng=Math.random){assert(validState(original),'Некорректное состояние');assert(a&&typeof a.kind==='string','Некорректное действие');const s=clone(original),p=player(s,id),active=current(s);assert(s.phase!=='finished','Партия завершена');assert(p&&!p.bankrupt,'Игрок недоступен');if(a.kind==='auction_tick'){assert(s.phase==='auction'&&now>=s.auction.deadline,'Аукцион ещё идёт');settleAuction(s);}else if(['bid','pass'].includes(a.kind)){assert(s.phase==='auction','Аукцион не открыт');const q=s.auction;assert(now<q.deadline&&!q.passed.includes(id)&&q.bidder!==id,'Ставка сейчас недоступна');if(a.kind==='pass'){q.passed.push(id);log(s,`${p.name}: пас.`);}else{assert([10,50].includes(a.amount),'Недопустимый шаг ставки');const bid=q.bid+a.amount;assert(available(s,p,BOARD[q.index].currency)>=bid,'Недостаточно средств для ставки');// Persist the easy bot's bid count in the snapshot, including across reconnects.
if(p.bot&&difficultyOf(p)==='easy'){if(!q.easyBids)q.easyBids=alive(s).filter(x=>x.bot&&difficultyOf(x)==='easy').flatMap(x=>Array(Math.min(2,legacyAuctionBidCount(s,x))).fill(x.id));q.easyBids.push(id);}
q.bid=bid;q.bidder=id;q.deadline=now+10000;log(s,`${p.name}: ставка ${bid}${SYMBOL[BOARD[q.index].currency]}.`);}if(alive(s).every(x=>x.id===q.bidder||q.passed.includes(x.id)))settleAuction(s);}else{assert(id===active.id,'Сейчас ход другого игрока');if(a.kind==='roll'){assert(s.phase==='roll','Сейчас нельзя бросать кубики');s.lastMove=null;if(p.jail){p.jail=0;s.phase='end';log(s,`${p.name} пропускает ход в Офшоре.`);}else{const d=[randomDie(rng),randomDie(rng)];s.dice=d;s.doubles=d[0]===d[1]?s.doubles+1:0;log(s,`${p.name}: кубики ${d.join(' + ')}.`);if(s.doubles===3){sendJail(s,p);}else{const from=p.position,steps=d[0]+d[1];for(let n=0;n<steps;n++){p.position=(p.position+1)%28;if(p.position===0){p.laps++;s.laps++;for(const c of CURRENCIES)p.wallet[c]+=200;log(s,`${p.name}: зарплата +200 во всех валютах.`);if(s.laps%3===0)changeRates(s,rng);}}s.lastMove={id,from,steps,revision:s.revision+1};land(s,p,rng);}}}else if(a.kind==='buy'){assert(s.phase==='buy','Покупка недоступна');const i=p.position,c=BOARD[i];if(a.convert)assert(quickConvert(s,p,c.currency,c.price),'Не хватает средств');transfer(s,p,c.currency,c.price);s.properties[i].owner=id;log(s,`${p.name} приобрёл ${c.name}.`);afterLanding(s);}else if(a.kind==='auction'){assert(s.phase==='buy','Аукцион недоступен');s.auction={index:p.position,bid:0,bidder:null,passed:[],deadline:now+10000};s.phase='auction';log(s,`Аукцион: ${BOARD[p.position].name}.`);}else if(a.kind==='pay'){assert(s.phase==='debt','Нет обязательного платежа');const d=s.debt;if(a.convert)assert(quickConvert(s,p,d.currency,d.amount),'Нужно заложить активы или продать постройки');transfer(s,p,d.currency,d.amount,d.to);log(s,`${p.name} погасил ${d.amount}${SYMBOL[d.currency]}.`);afterLanding(s);}else if(a.kind==='event'){assert(s.phase==='event','Нет карточки события');const e=s.event;if(e.amount>0){p.wallet[e.currency]+=e.amount;afterLanding(s);}else charge(s,p,e.currency,-e.amount);}else if(a.kind==='exchange'){assert(['roll','end','buy','debt'].includes(s.phase),'Обмен недоступен');assert(CURRENCIES.includes(a.from)&&CURRENCIES.includes(a.to)&&a.from!==a.to&&integer(a.amount,1)&&p.wallet[a.from]>=a.amount,'Некорректная сумма обмена');const out=quote(s,a.from,a.to,a.amount);assert(out>0,'Сумма слишком мала');p.wallet[a.from]-=a.amount;p.wallet[a.to]+=out;log(s,`${p.name}: обмен ${a.amount}${SYMBOL[a.from]} → ${out}${SYMBOL[a.to]}.`);}else if(['build','sell_building','mortgage','redeem'].includes(a.kind)){assert(['roll','end','buy','debt'].includes(s.phase),'Управление активами недоступно');assetAction(s,p,a);}else if(a.kind==='end'){assert(s.phase==='end','Сначала завершите решение по клетке');nextTurn(s);}else throw Error('Неизвестное действие');}
s.revision++;assert(validState(s),'Нарушена структура состояния');return s;}
// Legacy snapshots have no per-bot auction counter; infer it conservatively from the log.
function legacyAuctionBidCount(s,p){
  let n=0;
  for(let i=s.logs.length-1;i>=0;i--){
    const line=s.logs[i];
    if(line.startsWith('Аукцион: '))break;
    if(line.startsWith(p.name+': ставка '))n++;
  }
  return n;
}
function sectorOwnership(s,id,sector){
  return s.properties.filter((o,i)=>o?.owner===id&&BOARD[i].sector===sector).length;
}
function strategicPurchase(s,p,c){
  return sectorOwnership(s,p.id,c.sector)===2||
    alive(s).some(x=>x.id!==p.id&&sectorOwnership(s,x.id,c.sector)===2);
}
function forwardDistance(from,to){return (to-from+BOARD.length)%BOARD.length;}
// Estimate the next-roll rent exposure in the currency being spent.
function rentReserve(s,p,currency){
  let exposure=0;
  for(let i=0;i<BOARD.length;i++){
    const a=s.properties[i],c=BOARD[i],dist=forwardDistance(p.position,i);
    if(a?.owner&&a.owner!==p.id&&!a.mortgaged&&dist>=2&&dist<=12){
      exposure=Math.max(exposure,Math.ceil(rent(s,i)*rate(s,c.currency,currency)/.95));
    }
  }
  return Math.max(250,exposure);
}
function botAction(s,p,rng=Math.random){
  if(!p||p.bankrupt)return null;
  const difficulty=difficultyOf(p),easy=difficulty==='easy',hard=difficulty==='hard';
  if(s.phase==='auction'){
    const a=s.auction,c=BOARD[a.index];
    if(a.bidder===p.id||a.passed.includes(p.id))return null;
    const group=sectorOwnership(s,p.id,c.sector);
    const limit=c.price*(easy?.7:hard&&strategicPurchase(s,p,c)?1.6:group===2?1.25:.85);
    const reserve=hard?rentReserve(s,p,c.currency):c.price*.35;
    if(easy){
      const bids=a.easyBids?a.easyBids.filter(id=>id===p.id).length:legacyAuctionBidCount(s,p);
      if(bids>=2)return {kind:'pass'};
    }
    return a.bid+10<=limit&&available(s,p,c.currency)>=a.bid+10+reserve?{kind:'bid',amount:10}:{kind:'pass'};
  }
  if(current(s).id!==p.id)return null;
  if(s.phase==='roll')return {kind:'roll'};
  if(s.phase==='buy'){
    const c=BOARD[p.position],funds=available(s,p,c.currency);
    // Easy retains 1.8 times the price AFTER payment. Medium uses the original threshold.
    const threshold=easy?c.price+c.price*1.8:c.price*(hard&&strategicPurchase(s,p,c)?1.05:1.35);
    return funds>=threshold?{kind:'buy',convert:true}:{kind:'auction'};
  }
  if(s.phase==='event')return {kind:'event'};
  if(s.phase==='debt'){
    const d=s.debt;
    if(available(s,p,d.currency)>=d.amount)return {kind:'pay',convert:true};
    const sales=[],mortgages=[];
    for(let i=0;i<BOARD.length;i++){
      const o=s.properties[i],c=BOARD[i];
      if(o?.owner!==p.id)continue;
      const full=monopoly(s,p,c.sector);
      if(o.level>0&&BOARD.every((x,j)=>x.sector!==c.sector||s.properties[j].level<=o.level))
        sales.push({kind:'sell_building',index:i,full,proceeds:Math.floor(buildingPrice(i)/2)*rate(s,c.currency,d.currency)});
      if(!o.mortgaged&&BOARD.every((x,j)=>x.sector!==c.sector||s.properties[j].level===0))
        mortgages.push({kind:'mortgage',index:i,full,proceeds:Math.floor(c.price/2)*rate(s,c.currency,d.currency)});
    }
    let chosen;
    if(hard){
      const best=items=>items.sort((a,b)=>b.proceeds-a.proceeds||a.index-b.index)[0];
      chosen=best(sales.filter(x=>!x.full))||best(mortgages.filter(x=>!x.full))||best(sales)||best(mortgages);
    }else chosen=sales[0]||mortgages[0];
    return chosen?{kind:chosen.kind,index:chosen.index}:null;
  }
  if(s.phase==='end'){
    const candidates=[];
    for(let i=0;i<BOARD.length;i++){
      const o=s.properties[i],c=BOARD[i];
      if(o?.owner!==p.id||o.mortgaged||o.level>=5||!monopoly(s,p,c.sector)||
        !BOARD.every((x,j)=>x.sector!==c.sector||s.properties[j].level>=o.level))continue;
      const remaining=p.wallet[c.currency]-buildingPrice(i);
      if(hard?remaining<250:remaining<=(easy?900:450))continue;
      if(!hard)return {kind:'build',index:i};
      // Two dice: 7 is most likely; opponents within 2–12 steps increase priority.
      const traffic=alive(s).filter(x=>x.id!==p.id&&!x.jail).reduce((n,x)=>{
        const d=forwardDistance(x.position,i);
        return n+(d>=2&&d<=12?7-Math.abs(7-d):0);
      },0);
      candidates.push({index:i,priority:c.price*(1+traffic/6)});
    }
    if(candidates.length){
      candidates.sort((a,b)=>b.priority-a.priority||a.index-b.index);
      return {kind:'build',index:candidates[0].index};
    }
    return {kind:'end'};
  }
  return null;
}
const Engine={BOARD,VERSION,MAX_ROUNDS,netWorth,CURRENCIES,SYMBOL,newGame,validState,reduce,botAction,available,quote,rate,rent,liquidatable,monopoly,buildingPrice,current,player,clone};
if(typeof module!=='undefined'&&module.exports)module.exports=Engine;
if(typeof document!=='undefined')(()=>{
const $=id=>document.getElementById(id), el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}, sleep=ms=>new Promise(r=>setTimeout(r,ms));
const KEYS={solo:'monopoly_solo_save',recent:'monopoly_online_saves',identity:'monopoly_room_keys',active:'monopoly_active_room',nick:'monopoly_nickname',tier1:'monopoly_unlock_t1',tier2:'monopoly_unlock_t2'};
const URL_WS='wss://monopolia.wmkrix2.workers.dev/ws';
function read(key,fallback=null){try{const value=localStorage.getItem(key);return value===null?fallback:JSON.parse(value);}catch{return fallback;}}
function write(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}}
function remove(key){try{localStorage.removeItem(key);}catch{}}
function uuid(){if(crypto.randomUUID)return crypto.randomUUID();const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;}
const art={tech:['#8c9aff','AI'],bank:['#60d5b0','$'],auto:['#f3b56a','⚙'],energy:['#f0da70','ϟ'],media:['#ed8dbb','▶'],space:['#79c9f7','✦'],chance:['#a28df5','?'],chest:['#e9bb70','◆'],start:['#6af5ca','↻'],jail:['#ff8994','▥'],exchange:['#80e5d8','⇄'],tax:['#f8cb78','%'],board:['#2e7367','W']};
function svg(key){let color,glyph;if(/^token-[1-4]$/.test(key)){const i=Number(key.slice(-1))-1;color=COLORS[i];glyph=['◆','♜','✦','♛'][i];}else [color,glyph]=art[key]||art.chest;return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${color}"/><stop offset="1" stop-color="#102331"/></linearGradient></defs><rect x="6" y="6" width="84" height="84" rx="22" fill="url(#g)" stroke="${color}" stroke-width="2"/><circle cx="48" cy="48" r="32" fill="#102331" fill-opacity=".55" stroke="#ffffff" stroke-opacity=".25"/><text x="48" y="62" font-family="Arial,sans-serif" font-size="${glyph.length>1?31:43}" font-weight="bold" fill="${color}" text-anchor="middle">${glyph}</text></svg>`)}`;}
function imageFallback(img,key){img.onerror=null;img.src=svg(key);img.classList.add('fallback-art');}window.imageFallback=imageFallback;const initialBg=$('board-bg');if(initialBg.complete&&!initialBg.naturalWidth){initialBg.style.visibility='';imageFallback(initialBg,'board');}
function image(key,cls=''){const n=el('img',cls);n.alt='';n.draggable=false;const path=/^token-/.test(key)?`${key}.png`:SECTORS[key]?`corp-${key}.png`:['chance','chest'].includes(key)?`${key}.png`:null;n.onerror=()=>imageFallback(n,key);n.src=path?`image/${path}`:svg(key);return n;}
function artKey(c){return c.kind==='corp'?c.sector:['fund','board'].includes(c.kind)?'chest':c.kind;}
let state=null,mode=null,room=null,clientId=null,isHost=false,roster=[],lobbyBots=[],socket=null,onlineIntent=false,ready=false,reconnectTimer=null,retries=0,pingTimer=null,lastPong=0,commitPending=null,requestPending=null,botTimer=null,auctionTimer=null,toastTimer=null,modalKind=null,animationGeneration=0,animating=false,pausedExit=false,displayState=null,actionTimeout=null;
const cells=[],pieces=new Map(),hudNodes=new Map();
function toast(message){const n=$('toast');n.textContent=message;n.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>n.hidden=true,3800);}
function status(t){$('connection').textContent=t;}
function show(id){for(const key of ['menu','lobby','game'])$(key).hidden=key!==id;if(id==='game')requestAnimationFrame(()=>{if(!animating)positionAll();});}
function getNick(){const n=$('nickname').value.trim().slice(0,24)||'Инвестор';$('nickname').value=n;write(KEYS.nick,n);return n;}
function readSolo(){const v=read(KEYS.solo);return validState(v)&&v.phase!=='finished'&&v.players.some(p=>!p.bot&&!p.bankrupt)?v:null;}
function saveSolo(){if(mode!=='solo'||!state)return false;if(state.phase==='finished'||state.players.find(p=>!p.bot)?.bankrupt){remove(KEYS.solo);return true;}const s=clone(state);if(s.phase==='auction')s.auction.remainingMs=Math.max(0,Math.min(10000,s.auction.deadline-Date.now()));return write(KEYS.solo,s);}
function restoreSolo(s){const n=clone(s);if(n.phase==='auction'){n.auction.deadline=Date.now()+(Number.isFinite(n.auction.remainingMs)?n.auction.remainingMs:10000);delete n.auction.remainingMs;}return n;}
function recentRooms(){const r=read(KEYS.recent,[]);return Array.isArray(r)?r.filter(x=>x&&/^\d{4}$/.test(x.code)&&Array.isArray(x.names)).slice(0,12):[];}
function recordRoom(){if(!room)return;const names=state?state.players.map(p=>p.name):roster.map(p=>p.name);write(KEYS.recent,[{code:room,date:new Date().toISOString(),names},...recentRooms().filter(r=>r.code!==room)].slice(0,12));}
function refreshMenu(){updateAccess();const s=readSolo();$('solo-save').hidden=!s;if(s){const p=s.players.find(x=>!x.bot);$('save-summary').textContent=`Круг ${s.round} • Ваш баланс: ${CURRENCIES.map(c=>money(p.wallet[c])+SYMBOL[c]).join(' / ')}`;}const recent=recentRooms();$('recent-section').hidden=!recent.length;$('recent-rooms').replaceChildren();for(const r of recent){const n=el('button','',`${r.code} · ${r.names.join(', ')} · ${new Date(r.date).toLocaleDateString('ru-RU')}`);n.onclick=()=>{$('room-code').value=r.code;connect(r.code);};$('recent-rooms').append(n);}}
function closeModal(){const access=modalKind==='access';if($('modal').open)$('modal').close();modalKind=null;if(access&&state)renderPhaseModal();}
function modal(title,kind){const n=$('modal');$('modal-title').textContent=title;$('modal-body').replaceChildren();$('modal-actions').replaceChildren();modalKind=kind;if(!n.open)n.showModal();return $('modal-body');}
function modalButton(text,fn,cls='',disabled=false){const b=el('button',cls,text);b.disabled=disabled;b.onclick=fn;$('modal-actions').append(b);return b;}
function accessLevel(){
  const t2=read(KEYS.tier2),t1=read(KEYS.tier1);
  if(t2===1||t2==='1')return 2;
  return t1===1||t1==='1'?1:0;
}
function difficultyUnlocked(d){return accessLevel()>=(d==='easy'?1:2);}
function savedDifficulty(s){return s.players.some(p=>p.bot&&difficultyOf(p)!=='easy')?'hard':'easy';}
function updateAccess(){
  const tier=accessLevel(),button=$('access-key');
  button.classList.toggle('key-tier1',tier===1);
  button.classList.toggle('key-tier2',tier===2);
  $('key-label').textContent=tier===2?'VIP':tier===1?'KEY 1':'';
  button.setAttribute('aria-label',tier===2?'Ключи доступа: VIP':tier===1?'Ключи доступа: KEY 1':'Ключи доступа: закрыто');
  for(const option of $('bot-difficulty').options){
    option.textContent=DIFFICULTY_LABEL[option.value]+(difficultyUnlocked(option.value)?'':' 🔒');
    // Keep locked choices visible and selectable: starting prompts for the required key.
    option.classList.toggle('locked',!difficultyUnlocked(option.value));
  }
  const unlocked=difficultyUnlocked($('bot-difficulty').value);
  $('solo').textContent=unlocked?'Начать с ботами':'Начать с ботами · 🔒 Нужен ключ';
  $('solo').classList.toggle('needs-key',!unlocked);
  const saved=readSolo();
  $('continue-solo').textContent=saved&&!difficultyUnlocked(savedDifficulty(saved))?'▶️ Продолжить игру 🔒':'▶️ Продолжить игру';
}
function refreshAccessUI(){updateAccess();if(mode==='online'&&!state)renderLobby();}
function showAccess(){
  const tier=accessLevel(),body=modal('🔑 Ключи доступа','access');
  const statuses=el('div','key-statuses');
  for(const [level,title,description] of [[1,'KEY 1','Лёгкие боты в одиночной игре'],[2,'VIP','Все сложности и боты онлайн']]){
    const row=el('div','key-status'+(tier>=level?' unlocked tier-'+level:''));
    row.append(el('b','',title+' · '+(tier>=level?'Открыт':'🔒 Закрыт')),el('small','',description));statuses.append(row);
  }
  const label=el('label','','Секретный код'),input=el('input'),feedback=el('p','key-feedback');
  input.type='password';input.autocomplete='off';input.spellcheck=false;input.placeholder='Введите код доступа';
  label.append(input);feedback.setAttribute('role','status');body.append(statuses,label,feedback);
  let busy=false;
  const submit=modalButton('Активировать',async()=>{
    if(busy)return;
    if(!input.value.trim()){feedback.textContent='Введите секретный код.';return;}
    if(!globalThis.crypto?.subtle){feedback.textContent='Проверка SHA-256 доступна на HTTPS или localhost.';return;}
    busy=true;submit.disabled=true;feedback.classList.remove('success');feedback.textContent='Проверяем код…';
    try{
      const result=await checkAccessCode(input.value);input.value='';
      if(modalKind!=='access'||!body.contains(input))return;
      if(!result){feedback.classList.remove('success');feedback.textContent='Неверный код доступа.';return;}
      // Only unlock flags are saved. The entered code is never stored.
      const opened=write(KEYS.tier1,1);
      const vip=result!==2||write(KEYS.tier2,1);
      refreshAccessUI();showAccess();
      const resultMessage=$('modal-body').querySelector('.key-feedback');
      resultMessage.textContent=opened&&vip?'Ключ активирован!':'Не удалось сохранить ключ. Проверьте localStorage.';
      resultMessage.classList.toggle('success',opened&&vip);
    }catch{feedback.textContent='Не удалось проверить код. Попробуйте ещё раз.';}
    finally{busy=false;submit.disabled=false;}
  },'primary');
  input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();submit.click();}};
  modalButton('Сбросить ключи',()=>{
    remove(KEYS.tier1);remove(KEYS.tier2);lobbyBots=[];refreshAccessUI();showAccess();
    const resultMessage=$('modal-body').querySelector('.key-feedback');
    resultMessage.textContent=accessLevel()?'Не удалось сбросить ключи.':'Ключи сброшены.';
    resultMessage.classList.toggle('success',!accessLevel());
  },'key-reset danger');
}
function confirmBox(title,text,onYes,yes='Подтвердить'){const b=modal(title,'confirm');b.append(el('p','',text));modalButton(yes,()=>{closeModal();onYes();},'primary');modalButton('Отмена',closeModal);}
function menuError(t){$('menu-error').textContent=t;}
function clearTimers(){clearTimeout(botTimer);clearTimeout(auctionTimer);clearTimeout(actionTimeout);botTimer=auctionTimer=actionTimeout=null;}
function stopNetwork(clearActive=true){lobbyBots=[];onlineIntent=false;ready=false;clearTimeout(reconnectTimer);clearInterval(pingTimer);reconnectTimer=pingTimer=null;const old=socket;socket=null;if(old)try{old.close(1000,'Leaving room');}catch{}if(clearActive)remove(KEYS.active);isHost=false;commitPending=requestPending=null;}
function cleanGame(){clearTimers();animationGeneration++;animating=false;state=displayState=null;pieces.clear();hudNodes.clear();$('pieces').replaceChildren();$('hud').replaceChildren();closeModal();if($('victory').open)$('victory').close();}
function goMenu(){if(mode==='online'){recordRoom();try{const url=new URL(location.href);url.searchParams.delete('room');history.replaceState(null,'',url);}catch{}}stopNetwork();cleanGame();mode=null;room=null;clientId=null;roster=[];pausedExit=false;status('Офлайн');show('menu');refreshMenu();}
function startSolo(saved=null){const difficulty=saved?savedDifficulty(saved):$('bot-difficulty').value;if(!difficultyUnlocked(difficulty)){showAccess();return;}stopNetwork();cleanGame();mode='solo';isHost=true;clientId=saved?saved.players.find(p=>!p.bot).id:uuid();if(saved)state=restoreSolo(saved);else{const n=Number($('bot-count').value);state=newGame([{id:clientId,name:getNick(),token:0},...Array.from({length:n},(_,i)=>({id:uuid(),name:['Альфа','Вектор','Орион'][i],token:i+1,bot:true,difficulty}))]);}saveSolo();status('Одиночная игра');show('game');render();schedule();}
function roomKey(code){let keys=read(KEYS.identity,{});if(!keys||typeof keys!=='object'||Array.isArray(keys))keys={};if(typeof keys[code]!=='string')keys[code]=uuid();write(KEYS.identity,keys);return keys[code];}
function send(data){if(socket?.readyState!==WebSocket.OPEN)return false;try{socket.send(JSON.stringify(data));return true;}catch{return false;}}
function connect(code,{create=false,replace=null,retry=false}={}){if(!/^\d{4}$/.test(code)){menuError('Введите ровно четыре цифры.');return;}if(!retry){stopNetwork();cleanGame();room=code;mode='online';roster=[];clientId=null;retries=0;pausedExit=false;show('menu');menuError('');}onlineIntent=true;ready=false;status('Подключение…');const url=new URL(URL_WS);url.searchParams.set('room',code);url.searchParams.set('name',getNick());url.searchParams.set('key',roomKey(code));if(create)url.searchParams.set('create','1');if(replace)url.searchParams.set('replace',replace);let ws;try{ws=new WebSocket(url.href);}catch{networkLost();return;}socket=ws;ws.onopen=()=>{if(socket!==ws)return;lastPong=Date.now();clearInterval(pingTimer);pingTimer=setInterval(()=>{if(socket!==ws)return;if(Date.now()-lastPong>45000){ws.close(4002,'Ping timeout');return;}send({type:'ping'});},15000);};ws.onmessage=e=>{if(socket!==ws)return;let m;try{m=JSON.parse(e.data);}catch{return;}handleMessage(m);};ws.onerror=()=>{if(socket===ws)status('Ошибка соединения');};ws.onclose=e=>{if(socket!==ws)return;socket=null;ready=false;clearInterval(pingTimer);if(e.code===4001){onlineIntent=false;goMenu();toast('Эта комната открыта в другой вкладке.');return;}if(e.code===1008){if(onlineIntent){onlineIntent=false;status('Вход отклонён');}return;}if(onlineIntent&&!pausedExit)networkLost();};}
function networkLost(){ready=false;commitPending=requestPending=null;clearTimers();status('Переподключение…');if(state)renderControls();else renderLobby();if(!onlineIntent||!room)return;clearTimeout(reconnectTimer);reconnectTimer=setTimeout(()=>{if(onlineIntent&&room)connect(room,{retry:true});},Math.min(15000,1000*2**Math.min(retries++,4)));}
function handleMessage(m){if(m.type==='pong'){lastPong=Date.now();return;}if(m.type==='rejected'){const code=room;stopNetwork();cleanGame();mode=null;room=null;show('menu');refreshMenu();menuError(m.message||'Комната недоступна.');status('Офлайн');if(m.slots?.length){const b=modal('Восстановление места','replace');b.append(el('p','','Выбирайте только своё место: код комнаты позволяет занять отключённый слот.'));for(const p of m.slots)modalButton(p.name,()=>{closeModal();connect(code,{replace:p.clientId});});modalButton('Отмена',closeModal);}return;}
if(m.type==='welcome'){if(m.savedState&&!validState(m.savedState)){goMenu();menuError('Версия сохранения не поддерживается.');return;}clientId=m.clientId;isHost=!!m.isHost;if(!isHost)lobbyBots=[];roster=m.players||[];ready=true;retries=0;commitPending=requestPending=null;write(KEYS.active,room);status(`Онлайн · ${room}`);state=m.savedState||null;recordRoom();if(state){show('game');render();if(m.resumed)toast('Партия восстановлена.');schedule();}else{show('lobby');renderLobby();}return;}
if(m.type==='players'){roster=m.players||[];recordRoom();if(state){renderHud();renderControls();}else renderLobby();return;}
if(m.type==='host'){const was=isHost;isHost=m.clientId===clientId;if(!isHost)lobbyBots=[];if(!was&&isHost){commitPending=requestPending=null;if(m.savedState&&validState(m.savedState)){state=m.savedState;show('game');render();}toast('Вы стали хостом комнаты.');}if(state){renderControls();schedule();}else renderLobby();return;}
if(m.type==='sync_state'||m.type==='resumed'){const next=m.state||m.savedState;if(!validState(next)){toast('Снимок отклонён: несовместимая версия.');return;}if(commitPending&&next.revision>=commitPending.revision)commitPending=null;if(requestPending&&m.requestId===requestPending)requestPending=null;if(!commitPending&&!requestPending)clearTimeout(actionTimeout);if(!state||next.revision>state.revision||m.type==='resumed'){const previous=state;state=next;lobbyBots=[];recordRoom();show('game');render(previous);schedule();}else{renderControls();schedule();}return;}
if(m.type==='action'&&isHost){if(!state||commitPending||m.revision!==state.revision){send({type:'action_error',to:m.from,requestId:m.requestId,message:'Состояние изменилось. Повторите действие.'});return;}apply(m.from,m.payload,m.requestId);return;}
if(m.type==='paused'){if(m.savedState&&validState(m.savedState))state=m.savedState;recordRoom();pausedExit=true;goMenu();const b=modal('Игра сохранена!','saved');b.append(el('p','','Партия поставлена на паузу. Вы можете закрыть вкладку и продолжить позже по тому же коду.'));modalButton('В главное меню',closeModal,'primary');return;}
if(m.type==='error'){const own=!m.requestId||m.requestId===requestPending||m.requestId===commitPending?.requestId;if(own){commitPending=requestPending=null;clearTimeout(actionTimeout);if(state)renderControls();else renderLobby();schedule();}toast(m.message||'Ошибка комнаты');}}
// Real participants always have priority. Reserve their tokens, including offline slots.
function reconcileLobbyBots(){
  if(!isHost||accessLevel()<2){lobbyBots=[];return;}
  lobbyBots=lobbyBots.slice(0,Math.max(0,4-roster.length));
  const used=new Set(roster.map(p=>p.token));
  for(const bot of lobbyBots){
    if(used.has(bot.token)||!integer(bot.token,0,3))bot.token=[0,1,2,3].find(t=>!used.has(t));
    used.add(bot.token);
  }
  lobbyBots=lobbyBots.filter(b=>integer(b.token,0,3));
}
function addLobbyBot(){
  if(mode!=='online'||state||!isHost||!ready||commitPending)return;
  if(accessLevel()<2){showAccess();return;}
  reconcileLobbyBots();
  if(roster.length+lobbyBots.length>=4)return;
  const difficulty=$('lobby-bot-difficulty').value;
  if(!DIFFICULTIES.includes(difficulty))return;
  const names=['Альфа','Вектор','Орион'],name=names.find(n=>!lobbyBots.some(b=>b.name===n));
  const token=[0,1,2,3].find(t=>!roster.some(p=>p.token===t)&&!lobbyBots.some(b=>b.token===t));
  if(token===undefined||!name)return;
  lobbyBots.push({id:uuid(),name,token,bot:true,difficulty});renderLobby();
}
function renderLobby(){
  if(mode!=='online'||state)return;
  reconcileLobbyBots();
  $('lobby-code').textContent=room||'';
  $('lobby-count').textContent=`(${roster.length+lobbyBots.length}/4)`;
  const list=$('lobby-players');list.replaceChildren();
  for(const p of roster){
    const n=el('div','lobby-person');
    n.append(image(`token-${p.token+1}`),el('span','',`${p.name}${p.clientId===clientId?' (вы)':''}${p.online?'':' · офлайн'}`));list.append(n);
  }
  for(const bot of lobbyBots){
    const n=el('div','lobby-person'),label=el('span','lobby-bot-name');
    label.append(el('b','',bot.name),el('small','',`Бот · ${DIFFICULTY_LABEL[bot.difficulty]}`));
    const removeBot=el('button','icon-button danger','×');
    removeBot.setAttribute('aria-label','Удалить бота '+bot.name);
    removeBot.disabled=!ready||!!commitPending;
    removeBot.onclick=()=>{if(!isHost||!ready||commitPending)return;lobbyBots=lobbyBots.filter(b=>b.id!==bot.id);renderLobby();};
    n.append(image(`token-${bot.token+1}`),label,removeBot);list.append(n);
  }
  const picker=$('token-picker');picker.replaceChildren();
  for(let t=0;t<4;t++){
    const mine=roster.find(p=>p.clientId===clientId),b=el('button',mine?.token===t?'selected':'');
    b.append(image(`token-${t+1}`),el('small','',`№ ${t+1}`));
    // A real player may take a provisional bot token; the bot is reassigned.
    b.disabled=!ready||!!commitPending||roster.some(p=>p.clientId!==clientId&&p.token===t);
    b.onclick=()=>send({type:'profile',token:t});picker.append(b);
  }
  const total=roster.length+lobbyBots.length,unlocked=accessLevel()>=2;
  $('lobby-bot-add').hidden=!isHost||total>=4;
  $('lobby-bot-difficulty').disabled=!unlocked||!ready||!!commitPending;
  $('add-bot').textContent=unlocked?'+ Добавить бота':'+ Добавить бота 🔒';
  $('add-bot').classList.toggle('needs-key',!unlocked);
  $('add-bot').disabled=!ready||!!commitPending;
  const humans=roster.filter(p=>p.online);
  $('start-online').disabled=!ready||!isHost||humans.length<1||humans.length+lobbyBots.length<2||!!commitPending;
  $('lobby-hint').textContent=isHost?'Для начала нужны минимум два участника (игроки или боты).':'Ожидайте начала партии от хоста.';
}
function startOnline(){
  if(!isHost||!ready||state||commitPending)return;
  reconcileLobbyBots();
  const players=roster.filter(p=>p.online).map(p=>({id:p.clientId,name:p.name,token:p.token}));
  if(!players.length||players.length+lobbyBots.length<2)return;
  commit(newGame([...players,...lobbyBots]),uuid());renderLobby();
}
function armTimeout(){clearTimeout(actionTimeout);actionTimeout=setTimeout(()=>{if(commitPending||requestPending){toast('Нет подтверждения. Восстанавливаем соединение.');try{socket?.close(4002,'Acknowledgement timeout');}catch{}}},10000);}
function commit(next,requestId){if(mode==='solo'){const previous=state;state=next;if(!saveSolo()&&state.phase!=='finished')status('Сохранение недоступно');render(previous);schedule();return;}commitPending={revision:next.revision,requestId};if(!send({type:'sync_state',state:next,requestId})){commitPending=null;toast('Соединение недоступно.');}else armTimeout();renderControls();}
function apply(id,a,requestId=uuid()){try{const next=reduce(state,id,a);commit(next,requestId);}catch(e){if(mode==='online'&&id!==clientId&&!player(state,id)?.bot)send({type:'action_error',to:id,requestId,message:e.message});else toast(e.message);renderControls();schedule();}}
function act(a){if(!state||animating||commitPending||requestPending)return;if(mode==='solo'){apply(clientId,a);return;}if(!ready){toast('Дождитесь соединения.');return;}if(isHost){apply(clientId,a);return;}requestPending=uuid();if(!send({type:'action',payload:a,revision:state.revision,requestId:requestPending})){requestPending=null;toast('Нет соединения.');}else armTimeout();renderControls();}
function schedule(){
  clearTimeout(botTimer);clearTimeout(auctionTimer);
  const eligible=()=>state&&state.phase!=='finished'&&!(mode==='solo'&&state.players.find(p=>!p.bot)?.bankrupt)&&!animating&&!commitPending&&!requestPending&&(mode==='solo'||(mode==='online'&&isHost&&ready));
  if(!eligible())return;
  const snapshot=state;
  const stillEligible=()=>eligible()&&state===snapshot;
  if(state.phase==='auction'){
    const delay=Math.max(0,state.auction.deadline-Date.now());
    auctionTimer=setTimeout(()=>{
      if(!stillEligible()||state.phase!=='auction')return;
      const p=alive(state)[0];if(p)apply(p.id,{kind:'auction_tick'});
    },delay+15);
  }
  let p,a;
  if(state.phase==='auction'){
    for(const x of alive(state).filter(x=>x.bot)){
      const candidate=botAction(state,x);if(candidate){p=x;a=candidate;break;}
    }
  }else{p=current(state);if(p.bot)a=botAction(state,p);}
  if(a)botTimer=setTimeout(()=>{
    if(!stillEligible()||(state.phase==='auction'&&Date.now()>=state.auction.deadline))return;
    apply(p.id,a);
  },state.phase==='auction'?650:850);
}
function coords(i){if(i<=7)return [8,8-i];if(i<=14)return [15-i,1];if(i<=21)return [1,i-13];return [i-20,8];}
function buildBoard(){for(let i=0;i<28;i++){const c=BOARD[i],n=el('div','cell');n.id=`cell-${i}`;const [r,col]=coords(i);n.style.gridRow=String(r);n.style.gridColumn=String(col);n.style.setProperty('--sector',c.sector?SECTORS[c.sector][2]:'#a4bdbe');n.append(image(artKey(c)),el('span','cell-name',c.name));if(c.kind==='corp')n.append(el('small','',`${c.price}${SYMBOL[c.currency]}`));n.append(el('span','level',''));n.tabIndex=0;n.setAttribute('role','button');n.setAttribute('aria-label',c.name);n.onclick=()=>{if(state&&c.kind==='corp')showCorporation(i,false);};n.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();n.click();}};$('board').append(n);cells.push(n);}}
function buildDice(){const pipMap={1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]},faceTransforms=['rotateY(0deg)','rotateY(90deg)','rotateX(90deg)','rotateX(-90deg)','rotateY(-90deg)','rotateY(180deg)'];for(const id of ['dice1','dice2']){const die=$(id);for(let v=1;v<=6;v++){const f=el('div','face');f.style.transform=`${faceTransforms[v-1]} translateZ(calc(var(--die) / 2))`;for(let i=0;i<9;i++)f.append(el('span',`pip${pipMap[v].includes(i)?' on':''}`));die.append(f);}}}
function showDice(values,spin=false){const rotations=['rotateY(0deg)','rotateY(-90deg)','rotateX(-90deg)','rotateX(90deg)','rotateY(90deg)','rotateY(180deg)'];values.forEach((v,i)=>{const die=$(`dice${i+1}`);die.setAttribute('aria-label',`Кубик: ${v}`);if(spin){die.classList.remove('rolling');void die.offsetWidth;die.classList.add('rolling');setTimeout(()=>die.classList.remove('rolling'),660);}die.style.transform=rotations[v-1];});}
function renderHud(previous=null){if(!state)return;for(const p of state.players){let n=hudNodes.get(p.id);if(!n){n=el('div','player');n.style.setProperty('--player',COLORS[p.token]);const head=el('div','player-head'),label=el('div');label.append(el('b',''),el('small',''));head.append(image(`token-${p.token+1}`),label);const wallets=el('div','wallets');for(const c of CURRENCIES){const w=el('div','wallet');w.append(el('small','',SYMBOL[c]),el('b','','0'));wallets.append(w);}n.append(head,wallets,el('div','float-zone'));$('hud').append(n);hudNodes.set(p.id,n);}n.classList.toggle('active',current(state).id===p.id&&state.phase!=='finished');n.classList.toggle('out',p.bankrupt);const label=n.querySelector('.player-head div');label.firstElementChild.textContent=p.name+(p.id===clientId?' (вы)':'');const member=roster.find(x=>x.clientId===p.id);label.lastElementChild.textContent=p.bankrupt?'Банкрот':p.bot?'Бот · '+DIFFICULTY_LABEL[difficultyOf(p)]:mode==='online'&&!member?.online?'Офлайн':`Кругов: ${p.laps}`;CURRENCIES.forEach((c,i)=>{n.querySelectorAll('.wallet b')[i].textContent=money(p.wallet[c]);const old=previous&&player(previous,p.id),delta=old?p.wallet[c]-old.wallet[c]:0;if(delta){const f=el('span',`float-money${delta<0?' minus':''}`,`${delta>0?'+':''}${delta}${SYMBOL[c]}`);n.querySelector('.float-zone').append(f);setTimeout(()=>f.remove(),1150);}});}if(previous)for(const c of CURRENCIES){const losers=state.players.filter(p=>p.wallet[c]<(player(previous,p.id)?.wallet[c]??p.wallet[c])),winners=state.players.filter(p=>p.wallet[c]>(player(previous,p.id)?.wallet[c]??p.wallet[c]));if(losers.length&&winners.length)flyMoney(losers[0].id,winners[0].id,SYMBOL[c]);}}
function flyMoney(from,to,symbol){const a=hudNodes.get(from)?.getBoundingClientRect(),b=hudNodes.get(to)?.getBoundingClientRect();if(!a||!b)return;const f=el('span','flying-money',symbol);f.style.left=`${a.x+a.width/2}px`;f.style.top=`${a.y+a.height/2}px`;f.style.setProperty('--dx',`${b.x+b.width/2-a.x-a.width/2}px`);f.style.setProperty('--dy',`${b.y+b.height/2-a.y-a.height/2}px`);$('effects').append(f);setTimeout(()=>f.remove(),800);}
function renderProperties(){for(let i=0;i<28;i++){const n=cells[i],a=state.properties[i],owner=a?.owner&&player(state,a.owner);n.classList.toggle('owned',!!owner);n.classList.toggle('mortgaged',!!a?.mortgaged);n.classList.toggle('active-cell',state.phase!=='finished'&&current(state).position===i);if(owner)n.style.setProperty('--owner',COLORS[owner.token]);else n.style.removeProperty('--owner');n.querySelector('.level').textContent=a?.mortgaged?'🔒':a?.level===5?'★':a?.level?String(a.level):'';}}
function ensurePieces(){for(const p of state.players){let n=pieces.get(p.id);if(!n){n=el('div','piece');n.style.setProperty('--player',COLORS[p.token]);n.append(image(`token-${p.token+1}`));$('pieces').append(n);pieces.set(p.id,n);}n.hidden=p.bankrupt;}}
function movePiece(p,index,hop=false){const n=pieces.get(p.id),cell=cells[index],board=$('board');if(!n||!cell||board.offsetWidth===0)return;const r=cell.getBoundingClientRect(),b=$('pieces').getBoundingClientRect(),size=n.offsetWidth||20;const x=r.left-b.left+r.width/2-size/2+(p.token%2?1:-1)*Math.min(10,r.width*.16),y=r.top-b.top+r.height/2-size/2+(p.token>=2?1:-1)*Math.min(10,r.height*.16);n.style.transform=`translate(${x}px,${y}px)`;if(hop){n.classList.remove('hop');void n.offsetWidth;n.classList.add('hop');}}
function positionAll(skip=null){if(!state)return;ensurePieces();for(const p of state.players)if(p.id!==skip)movePiece(p,p.position);}
async function animateMove(move,generation){const p=player(state,move.id);if(!p)return;animating=true;renderControls();movePiece(p,move.from);await sleep(650);for(let i=1;i<=move.steps;i++){if(generation!==animationGeneration)return;movePiece(p,(move.from+i)%28,true);await sleep(180);}if(generation!==animationGeneration)return;animating=false;positionAll();renderControls();renderPhaseModal();schedule();}
const PHASE_LABEL={roll:'Бросьте кубики',buy:'Решение о покупке',auction:'Открытый аукцион',debt:'Необходим платёж',event:'Карточка события',end:'Завершите ход',finished:'Партия завершена'};
function render(previous=null){if(!state)return;const move=previous&&state.lastMove?.revision===state.revision&&state.lastMove.revision>previous.revision?state.lastMove:null;animationGeneration++;animating=!!move;const generation=animationGeneration;renderHud(previous);renderProperties();ensurePieces();positionAll(move?.id);showDice(state.dice,!!move);$('game-title').textContent=mode==='online'?`Комната ${room}`:'Одиночная игра';$('turn-label').textContent=`Круг ${state.round} · Ход: ${current(state).name} · Полных кругов: ${state.laps}`;$('rates').replaceChildren(...CURRENCIES.map(c=>el('span','',`${SYMBOL[c]} 1 = ${state.rates[c].toFixed(2)}$`)));if(previous&&state.marketVersion!==previous.marketVersion){const n=$('notice');n.textContent='✦ Биржа обновила курсы!';n.classList.remove('flash');void n.offsetWidth;n.classList.add('flash');}else $('notice').textContent=state.freeExchange?'Бонус: обмен без комиссии':'';$('phase-label').textContent=PHASE_LABEL[state.phase];const g=$('game-log');g.replaceChildren(...state.logs.map(x=>el('div','log-line',x)));g.scrollTop=g.scrollHeight;renderControls();if(move){if(['buy','auction','debt','event'].includes(modalKind))closeModal();animateMove(move,generation);}else renderPhaseModal();displayState=state;}
function canAct(){return !!state&&!animating&&!commitPending&&!requestPending&&(mode==='solo'||ready)&&state.phase!=='finished';}
function isMyTurn(){return !!state&&current(state).id===clientId&&!current(state).bankrupt;}
function renderControls(){if(!state)return;const ok=canAct(),mine=isMyTurn(),phase=state.phase;const manage=['roll','end','buy','debt'].includes(phase);$('roll').disabled=!(ok&&mine&&phase==='roll');$('end-turn').disabled=!(ok&&mine&&phase==='end');$('exchange').disabled=!(ok&&mine&&manage);$('assets').disabled=!(ok&&mine&&manage);$('save-exit').disabled=!!commitPending||!!requestPending||(mode==='online'&&!ready);$('resolve').hidden=!((mine&&['buy','debt','event'].includes(phase))||phase==='auction');$('resolve').disabled=!ok;if(modalKind==='auction')updateAuction();}
function renderPhaseModal(){if(!state||animating)return;if(state.phase==='finished'||(mode==='solo'&&state.players.find(p=>!p.bot)?.bankrupt)){closeModal();if(mode==='solo')remove(KEYS.solo);const winner=player(state,state.winner),human=state.players.find(p=>p.id===clientId);$('victory-title').textContent=winner?.id===clientId?'Вы победили!':human?.bankrupt?'Вы банкрот':winner?`Победитель: ${winner.name}`:'Партия завершена';$('victory-detail').textContent=`Круг ${state.round} · ${state.laps} полных кругов`;$('play-again').textContent='Сыграть ещё раз';if(!$('victory').open)$('victory').showModal();clearTimers();return;}const phase=state.phase;if(['confirm','saved','replace','access'].includes(modalKind))return;if(phase==='auction'){showAuction();return;}if(isMyTurn()&&phase==='buy'){showCorporation(current(state).position,true);return;}if(isMyTurn()&&phase==='debt'){showDebt();return;}if(isMyTurn()&&phase==='event'){showEvent();return;}if(['buy','debt','auction','event'].includes(modalKind))closeModal();}
function showCorporation(i,decision){const c=BOARD[i],a=state.properties[i],p=player(state,clientId);if(!p)return;decision=decision&&isMyTurn()&&state.phase==='buy'&&p.position===i;const b=modal(c.name,decision?'buy':'corp');b.append(image(artKey(c),'card-art'),el('p','',`${SECTORS[c.sector][0]} · ${SYMBOL[c.currency]}`),el('p','',`Цена: ${c.price}${SYMBOL[c.currency]} · Аренда: ${a.owner?rent(state,i):c.rent}${SYMBOL[c.currency]} · Развитие: ${buildingPrice(i)}${SYMBOL[c.currency]}`),el('p','',a.owner?`Владелец: ${player(state,a.owner).name}${a.mortgaged?' · В залоге':''} · Уровень ${a.level}`:'Свободная корпорация'));if(decision){const has=p.wallet[c.currency]>=c.price,all=available(state,p,c.currency)>=c.price;modalButton(`Купить за ${c.price}${SYMBOL[c.currency]}`,()=>{closeModal();act({kind:'buy'});},'primary',!has||!canAct());if(!has)modalButton('Быстрая конвертация и покупка',()=>{closeModal();act({kind:'buy',convert:true});},'',!all||!canAct());modalButton('Выставить на аукцион',()=>{closeModal();act({kind:'auction'});},'',!canAct());}else modalButton('Закрыть',closeModal);}
function showAuction(){if(!state||state.phase!=='auction')return;const a=state.auction,c=BOARD[a.index],b=modal(`Аукцион · ${c.name}`,'auction');b.append(el('p','','Текущая ставка'),el('div','auction-amount',`${a.bid}${SYMBOL[c.currency]}`),el('p','',a.bidder?`Лидирует: ${player(state,a.bidder).name}`:'Ожидание первой ставки'));const clock=el('div','auction-clock'),fill=el('div');fill.id='auction-fill';clock.append(fill);const time=el('p','','');time.id='auction-time';b.append(clock,time,el('p','',`Пас: ${a.passed.map(id=>player(state,id)?.name).join(', ')||'—'}`));const p=player(state,clientId),allowed=!!p&&!p.bankrupt&&!a.passed.includes(clientId)&&a.bidder!==clientId;for(const amount of [10,50]){const button=modalButton(`+${amount}`,()=>act({kind:'bid',amount}),'primary',!allowed);button.dataset.bid=String(amount);}const pass=modalButton('Пас',()=>act({kind:'pass'}),'',!allowed);pass.dataset.pass='1';updateAuction();}
function updateAuction(){if(modalKind!=='auction'||!state||state.phase!=='auction')return;const a=state.auction,left=Math.max(0,a.deadline-Date.now()),fill=$('auction-fill'),time=$('auction-time');if(fill)fill.style.width=`${Math.min(100,left/100)}%`;if(time)time.textContent=`${(left/1000).toFixed(1)} сек.`;const p=player(state,clientId),ok=canAct()&&left>0&&p&&!p.bankrupt&&!a.passed.includes(clientId)&&a.bidder!==clientId;for(const b of $('modal-actions').querySelectorAll('[data-bid]'))b.disabled=!ok||available(state,p,BOARD[a.index].currency)<a.bid+Number(b.dataset.bid);const pass=$('modal-actions').querySelector('[data-pass]');if(pass)pass.disabled=!ok;}
function showDebt(){const d=state.debt,p=player(state,clientId),b=modal('Обязательный платёж','debt');b.append(el('p','',`Необходимо ${d.amount}${SYMBOL[d.currency]}${d.to?' игроку '+player(state,d.to).name:''}.`),el('p','',`Доступно после обмена: ${available(state,p,d.currency)}${SYMBOL[d.currency]}.`));modalButton('Оплатить',()=>{closeModal();act({kind:'pay'});},'primary',!canAct()||p.wallet[d.currency]<d.amount);modalButton('Быстрая конвертация и оплата',()=>{closeModal();act({kind:'pay',convert:true});},'',!canAct()||available(state,p,d.currency)<d.amount);modalButton('Залог / продажа построек',showAssets,'',!canAct());modalButton('Валютная биржа',showExchange,'',!canAct());}
function showEvent(){const e=state.event,b=modal(e.kind==='board'?'Совет директоров':e.kind==='fund'?'Корпоративный фонд':'Шанс','event'),card=el('div','event-card'),inner=el('div','event-inner');inner.append(image(e.kind==='chance'?'chance':'chest','card-art'),el('h2','',e.title),el('p','',e.text));card.append(inner);b.append(card);modalButton('Принять',()=>{closeModal();act({kind:'event'});},'primary',!canAct());}
function showExchange(){if(!state||!isMyTurn())return;const p=player(state,clientId),b=modal('Валютная биржа','exchange');b.append(el('p','',state.freeExchange?'Бонус: комиссия 0%.':'Комиссия 5% от результата обмена.'));const grid=el('div','exchange-grid'),from=el('select'),to=el('select');for(const c of CURRENCIES){for(const select of [from,to]){const option=el('option','',SYMBOL[c]);option.value=c;select.append(option);}}from.value='USD';to.value='EUR';from.setAttribute('aria-label','Из валюты');to.setAttribute('aria-label','В валюту');grid.append(from,to);const label=el('label','','Сумма'),amount=el('input');amount.type='number';amount.min='1';amount.step='1';amount.value='100';label.append(amount);const result=el('div','quote');b.append(grid,label,result);const submit=modalButton('Обменять',()=>{const a={kind:'exchange',from:from.value,to:to.value,amount:Number(amount.value)};closeModal();act(a);},'primary');function recalc(){const n=Number(amount.value),same=from.value===to.value,ok=!same&&integer(n,1)&&p.wallet[from.value]>=n;const out=ok?quote(state,from.value,to.value,n):0;result.textContent=same?'Выберите разные валюты':ok?`Получите ${out}${SYMBOL[to.value]}`:`Доступно: ${p.wallet[from.value]}${SYMBOL[from.value]}`;submit.disabled=!ok||out<=0||!canAct();}for(const n of [from,to,amount])n.oninput=recalc;recalc();}
function showAssets(){if(!state||!isMyTurn())return;const p=player(state,clientId),b=modal('Мои активы','assets');b.append(el('p','','Полная отрасль позволяет строить равномерно: 1–4 стартапа, затем штаб-квартира. Залог — 50%, выкуп — 110% суммы залога.'));let count=0;for(let i=0;i<28;i++){const o=state.properties[i],c=BOARD[i];if(o?.owner!==p.id)continue;count++;const n=el('div','asset');n.append(el('b','',c.name),el('p','',`${SYMBOL[c.currency]} · ${o.mortgaged?'В залоге':o.level===5?'Штаб-квартира':`Стартапы: ${o.level}/4`} · Аренда ${rent(state,i)}${SYMBOL[c.currency]}`));const row=el('div','actions'),group=BOARD.map((x,j)=>x.sector===c.sector?state.properties[j]:null).filter(Boolean);const add=(text,kind,enabled)=>{const button=el('button','',text);button.disabled=!enabled||!canAct();button.onclick=()=>{closeModal();act({kind,index:i});};row.append(button);};add(o.level===4?'Штаб-квартира':'Построить стартап','build',state.phase!=='debt'&&o.level<5&&!o.mortgaged&&monopoly(state,p,c.sector)&&group.every(x=>x.level>=o.level)&&available(state,p,c.currency)>=buildingPrice(i));add('Продать уровень','sell_building',o.level>0&&group.every(x=>x.level<=o.level));add('Залог','mortgage',!o.mortgaged&&group.every(x=>x.level===0));add('Выкуп','redeem',state.phase!=='debt'&&o.mortgaged&&available(state,p,c.currency)>=Math.ceil(Math.floor(c.price/2)*1.1));n.append(row);b.append(n);}if(!count)b.append(el('p','','У вас пока нет корпораций.'));modalButton('Закрыть',()=>{closeModal();renderPhaseModal();});}
function saveExit(){if(!state)return;if(mode==='online'&&!isHost){confirmBox('Выйти из комнаты?','Ваше место и последнее подтверждённое состояние сохранятся. Остальные игроки смогут продолжать.',()=>{recordRoom();goMenu();toast('Комната добавлена в недавние.');},'Выйти');return;}confirmBox('Сохранить и выйти?',mode==='online'?'Хост поставит комнату на паузу для всех участников.':'Текущая фаза хода будет сохранена на этом устройстве.',()=>{if(mode==='solo'){if(!saveSolo()){toast('Не удалось записать localStorage. Проверьте настройки браузера.');return;}goMenu();const b=modal('Игра сохранена!','saved');b.append(el('p','','Вы можете закрыть вкладку и продолжить позже.'));modalButton('В главное меню',closeModal,'primary');}else if(ready&&!commitPending&&!requestPending){requestPending=uuid();if(send({type:'save_and_pause',state,requestId:requestPending}))armTimeout();else{requestPending=null;toast('Не удалось отправить сохранение.');}renderControls();}},'Сохранить и выйти');}
$('nickname').value=typeof read(KEYS.nick)==='string'?read(KEYS.nick):'';$('nickname').onchange=getNick;$('join').onclick=()=>connect($('room-code').value.trim());$('room-code').oninput=()=>{$('room-code').value=$('room-code').value.replace(/\D/g,'').slice(0,4);};$('room-code').onkeydown=e=>{if(e.key==='Enter')$('join').click();};$('create').onclick=()=>{const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%10000).padStart(4,'0');$('room-code').value=code;connect(code,{create:true});};$('access-key').onclick=showAccess;$('bot-difficulty').onchange=updateAccess;$('add-bot').onclick=addLobbyBot;$('solo').onclick=()=>{if(!difficultyUnlocked($('bot-difficulty').value)){showAccess();return;}if(readSolo())confirmBox('Новая партия?','Текущее одиночное сохранение будет заменено.',()=>startSolo(),'Начать новую');else startSolo();};$('continue-solo').onclick=()=>{const s=readSolo();if(s)startSolo(s);else{refreshMenu();toast('Сохранение не найдено или несовместимо.');}};$('delete-save').onclick=()=>confirmBox('Удалить сохранение?','Восстановить одиночную партию будет невозможно.',()=>{remove(KEYS.solo);refreshMenu();},'Удалить');$('start-online').onclick=startOnline;$('leave-lobby').onclick=goMenu;$('invite').onclick=async()=>{const url=new URL(location.href);url.search='';url.searchParams.set('room',room);try{await navigator.clipboard.writeText(url.href);toast('Ссылка скопирована.');}catch{const b=modal('Ссылка-приглашение','invite'),i=el('input');i.value=url.href;i.readOnly=true;b.append(i);i.select();modalButton('Закрыть',closeModal);}};$('roll').onclick=()=>act({kind:'roll'});$('end-turn').onclick=()=>act({kind:'end'});$('exchange').onclick=showExchange;$('assets').onclick=showAssets;$('resolve').onclick=renderPhaseModal;$('save-exit').onclick=saveExit;$('modal-close').onclick=closeModal;$('modal').addEventListener('cancel',e=>{e.preventDefault();closeModal();});$('victory').addEventListener('cancel',e=>{e.preventDefault();goMenu();});$('victory-menu').onclick=goMenu;$('play-again').onclick=()=>{const solo=mode==='solo';goMenu();if(solo)startSolo();else $('create').click();};window.addEventListener('resize',()=>{if(!animating)positionAll();});window.addEventListener('pagehide',()=>{if(mode==='solo'&&state)saveSolo();});setInterval(updateAuction,100);buildBoard();buildDice();refreshMenu();show('menu');const invited=new URLSearchParams(location.search).get('room'),active=read(KEYS.active);if(/^\d{4}$/.test(invited||'')){$('room-code').value=invited;connect(invited);}else if(typeof active==='string'&&/^\d{4}$/.test(active)){$('room-code').value=active;connect(active);}
})();
