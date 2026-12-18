const http=require('http'),fs=require('fs'),crypto=require('crypto');
const PORT=process.env.PORT||3000,PUB=(process.env.RENDER_EXTERNAL_URL||'').replace(/\/$/,''),BASE=PUB||`http://127.0.0.1:${PORT}`;
const TOKEN=(process.env.BOT_TOKEN||(fs.existsSync('token.txt')?fs.readFileSync('token.txt','utf8'):'')).trim();
const ADMINS=(process.env.ADMIN_IDS||'').split(',').map(x=>x.trim()).filter(Boolean);
const RU=process.env.UPSTASH_REDIS_REST_URL,RT=process.env.UPSTASH_REDIS_REST_TOKEN;
const APASS=process.env.ADMIN_PASSWORD||crypto.randomBytes(4).toString('hex');
const WH=crypto.createHash('sha256').update('wh'+TOKEN).digest('hex').slice(0,32);
let db={secret:crypto.randomBytes(16).toString('hex'),users:{},promos:{START:500},feed:[]};
async function load(){try{if(RU){const r=await(await fetch(RU+'/get/giftbox',{headers:{Authorization:'Bearer '+RT}})).json();if(r.result)db=JSON.parse(r.result)}else if(fs.existsSync('db.json'))db=JSON.parse(fs.readFileSync('db.json'))}catch(e){console.log('Не удалось загрузить базу, остановка, чтобы не затереть данные:',e.message);process.exit(1)}}
let tm;const save=()=>{clearTimeout(tm);tm=setTimeout(flush,800)};
async function flush(){const s=JSON.stringify(db);try{if(RU)await fetch(RU,{method:'POST',headers:{Authorization:'Bearer '+RT},body:JSON.stringify(['SET','giftbox',s])});else fs.writeFileSync('db.json',s)}catch(e){console.log('Не удалось сохранить:',e.message)}}
process.on('SIGTERM',async()=>{await flush();process.exit(0)});
let ITEMS;const FILE=/^[\w.-]+\.(png|webp|jpg|jpeg|gif|svg|tgs)$/i;
try{const L=JSON.parse(fs.readFileSync(__dirname+'/items.json','utf8'));if(!Array.isArray(L)||L.length<3)throw'нужно хотя бы 3 предмета';
 ITEMS=L.map(x=>{if(!(+x.price>0)||!x.name||(x.img&&!FILE.test(x.img))||(x.anim&&!FILE.test(x.anim)))throw'неверный предмет: '+JSON.stringify(x);return[String(x.name),Math.trunc(+x.price),x.img||null,x.anim||null]})}
catch(e){console.log('Ошибка в items.json:',e.message||e);process.exit(1)}
const TIERS=[['Сладкий',0,50],['Плюшевый',50,500],['Королевский',500,1e12]];
const CASES=TIERS.map(([name,lo,hi])=>{const w=ITEMS.map(x=>x[1]>=lo&&x[1]<=hi?Math.round(1e7/Math.pow(x[1],1.2)):0),t=w.reduce((a,v)=>a+v,0),ev=w.reduce((a,v,i)=>a+v*ITEMS[i][1],0)/t;return{name,price:Math.max(10,Math.round(ev/.9/10)*10),w}}).filter(c=>c.w.some(v=>v));
const sign=id=>crypto.createHmac('sha256',db.secret).update(String(id)).digest('hex').slice(0,24);
function user(id,name){const u=db.users[id]||(db.users[id]={id:String(id),name:'Игрок',coins:1000,inv:[],used:[],daily:0,opened:0,banned:false});if(name)u.name=String(name).slice(0,32);return u}
function tgUser(init){const p=new URLSearchParams(init),h=p.get('hash');p.delete('hash');
 const str=[...p].map(([k,v])=>k+'='+v).sort().join('\n'),key=crypto.createHmac('sha256','WebAppData').update(TOKEN).digest();
 if(!TOKEN||crypto.createHmac('sha256',key).update(str).digest('hex')!==h||Date.now()/1000-p.get('auth_date')>86400)throw'Открой игру заново из бота';
 const x=JSON.parse(p.get('user'));return user(x.id,x.first_name)}
function daily(u){if(Date.now()-u.daily<864e5)throw'Бонус уже получен, приходи завтра';u.daily=Date.now();u.coins+=300}
function promo(u,c){c=String(c||'').toUpperCase();if(!Object.hasOwn(db.promos,c))throw'Нет такого кода';if(u.used.includes(c))throw'Код уже использован';u.used.push(c);u.coins+=db.promos[c]}
function win(u,i){u.inv.push(i);db.feed.unshift({name:u.name,i});db.feed.length=Math.min(db.feed.length,10)}
const actions={state(){},daily:u=>daily(u),promo:(u,b)=>promo(u,b.code),
 open(u,b){const c=Number.isInteger(b.case)&&CASES[b.case];if(!c)throw'Нет кейса';const n=Math.min(5,Math.max(1,Math.trunc(+b.count)||1));
  if(u.coins<c.price*n)throw'Не хватает монет';u.coins-=c.price*n;u.opened+=n;const got=[];
  for(let k=0;k<n;k++){let r=crypto.randomInt(c.w.reduce((a,x)=>a+x)),i=0;while(r>=c.w[i])r-=c.w[i++];win(u,i);got.push(i)}return{got}},
 sellall(u,b){const n=b.all===true?u.inv.length:Math.min(Math.trunc(+b.count)||0,u.inv.length);if(n<=0)throw'Нечего продавать';
  const sold=u.inv.splice(u.inv.length-n,n),sum=sold.reduce((x,i)=>x+ITEMS[i][1],0);u.coins+=sum;return{sold:sum}},
 sell(u,b){const i=u.inv[b.slot];if(i===undefined)throw'Нет предмета';u.inv.splice(b.slot,1);u.coins+=ITEMS[i][1]},
 upgrade(u,b){const i=u.inv[b.slot];if(i===undefined)throw'Выбери предмет';const p=ITEMS[i][1];let base,m=0;
  if(+b.mult>0){m=+b.mult;if(![2,3,5,10].includes(m))throw'Неверный множитель';base=90/m}
  else{const t=ITEMS[b.target];if(!t||t[1]<=p)throw'Выбери цель дороже';base=p/t[1]*90}
  const chance=Math.min(95,Math.min(75,base)+(u.luck||0)),roll=crypto.randomInt(10000)/100;u.inv.splice(b.slot,1);const ok=roll<chance;let coins=0;
  if(ok){if(m){coins=p*m;u.coins+=coins}else win(u,b.target)}return{ok,roll,coins,chance}}};
function admin(a,id,value,code){const u=Object.hasOwn(db.users,id)?db.users[id]:null;
 if(a==='coins'&&u)u.coins=Math.max(0,u.coins+(Math.trunc(+value)||0));
 if(a==='ban'&&u)u.banned=!u.banned;
 if(a==='luck'&&u)u.luck=Math.min(50,Math.max(0,Math.trunc(+value)||0));
 if(a==='promo'&&/^[A-Z0-9А-Я]{3,20}$/i.test(code)&&+value>0)db.promos[code.toUpperCase()]=Math.trunc(+value);
 if(a==='delpromo')delete db.promos[String(code).toUpperCase()];
 save();return u}
const bad={};function adminOk(req,pass){const ip=String(req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',')[0].trim(),b=bad[ip]||(bad[ip]={n:0,t:0});
 if(b.n>=10&&Date.now()-b.t<9e5)throw'Слишком много попыток, подожди 15 минут';
 const a=Buffer.from(String(pass)),c=Buffer.from(APASS);if(a.length===c.length&&crypto.timingSafeEqual(a,c)){b.n=0;return}b.n++;b.t=Date.now();throw'Неверный пароль'}
const body=req=>new Promise(res=>{let s='';req.on('data',d=>{s+=d;if(s.length>2e4)req.destroy()});req.on('end',()=>{try{res(JSON.parse(s)||{})}catch{res({})}})});
http.createServer(async(req,res)=>{
 const send=(code,o)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(o))};
 const path=req.url.split('?')[0];
 if(req.method==='GET'){if(path==='/healthz')return res.end('ok');
  if(path.startsWith('/img/')){const n=decodeURIComponent(path.slice(5)),f=__dirname+'/public/img/'+n,ext=n.split('.').pop().toLowerCase();
   if(!FILE.test(n)||!fs.existsSync(f))return send(404,{});
   res.writeHead(200,{'Content-Type':{svg:'image/svg+xml',jpg:'image/jpeg',jpeg:'image/jpeg',tgs:'application/octet-stream'}[ext]||'image/'+ext,'Cache-Control':'public,max-age=3600'});return res.end(fs.readFileSync(f))}const f={'/':'index.html','/admin':'admin.html'}[path];if(!f)return send(404,{});res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(fs.readFileSync(__dirname+'/public/'+f))}
 if(path==='/tg'){if(req.headers['x-telegram-bot-api-secret-token']!==WH)return send(403,{});const up=await body(req);send(200,{});handle(up).catch(e=>console.log(e));return}
 const b=await body(req);
 try{
  if(path==='/api/admin'){adminOk(req,b.pass);admin(b.do,b.id,b.value,b.code);return send(200,{users:Object.values(db.users),promos:db.promos})}
  if(!b.init&&b.k!==sign(b.u))throw'Открой игру из бота';
  const u=b.init?tgUser(b.init):user(b.u);if(u.banned)throw'Аккаунт заблокирован';
  if(!Object.hasOwn(actions,b.do))throw'Неизвестное действие';
  const extra=actions[b.do](u,b);save();send(200,{...extra,user:u,items:ITEMS,cases:CASES,feed:db.feed});
 }catch(e){send(400,{error:String(e)})}
}).listen(PORT,'0.0.0.0',async()=>{await load();console.log(`Игра: ${BASE}/?u=local&k=${sign('local')}\nАдминка: ${BASE}/admin\nПароль админки: ${process.env.ADMIN_PASSWORD?'из ADMIN_PASSWORD':APASS}`);bot()});

async function tg(m,p){return(await fetch(`https://api.telegram.org/bot${TOKEN}/${m}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p)})).json()}
const KB={keyboard:[['🎮 Играть'],['🎁 Бонус','👤 Профиль']],resize_keyboard:true};
async function handle(up){const m=up.message;if(!m?.text||m.chat.type!=='private')return;
 const u=user(m.from.id,m.from.first_name),t=m.text.trim(),isA=ADMINS.includes(String(m.from.id));let out;
 try{if(u.banned)throw'Аккаунт заблокирован';
  const [cmd,a1,a2]=t.split(/\s+/);
  if(t==='🎁 Бонус'){daily(u);out='+300 монет'}
  else if(t==='👤 Профиль')out=`Монеты: ${u.coins}\nПредметов: ${u.inv.length}`;
  else if(cmd==='/promo'){promo(u,a1);out='Код активирован'}
  else if(isA&&cmd==='/stats')out=`Игроков: ${Object.keys(db.users).length}\nКодов: ${Object.keys(db.promos).join(', ')}`;
  else if(isA&&cmd==='/give'){const x=admin('coins',a1,a2);out=x?`${x.name}: ${x.coins} монет`:'Нет такого игрока'}
  else if(isA&&cmd==='/luck'){const x=admin('luck',a1,a2);out=x?`${x.name}: лаки ${x.luck}%`:'Нет такого игрока'}
  else if(isA&&cmd==='/ban'){const x=admin('ban',a1);out=x?`${x.name}: ${x.banned?'забанен':'разбанен'}`:'Нет такого игрока'}
  else if(isA&&cmd==='/newpromo'){admin('promo',0,a2,a1);out='Готово'}
  else if(isA&&cmd==='/delpromo'){admin('delpromo',0,0,a1);out='Удалено'}
  else if(PUB){await tg('sendMessage',{chat_id:m.chat.id,text:'GiftBox готов. Жми кнопку!',reply_markup:{inline_keyboard:[[{text:'🎮 Открыть игру',web_app:{url:PUB}}]]}});out='Промокод: /promo КОД'}
  else out=`Открой на этом компьютере:\n${BASE}/?u=${u.id}&k=${sign(u.id)}`;
 }catch(e){out=String(e)}
 save();await tg('sendMessage',{chat_id:m.chat.id,text:out,reply_markup:KB})}
async function bot(){
 if(!TOKEN)return console.log('BOT_TOKEN не задан, бот выключен');
 const me=await tg('getMe',{}).catch(()=>null);if(!me?.ok)return console.log('Токен не принят Telegram: '+(me?.description||'нет связи'));
 console.log('Бот @'+me.result.username+' подключён');
 if(PUB){const r=await tg('setWebhook',{url:PUB+'/tg',secret_token:WH,allowed_updates:['message']});console.log(r.ok?'Webhook установлен':'Webhook: '+r.description);
  await tg('setChatMenuButton',{menu_button:{type:'web_app',text:'Играть',web_app:{url:PUB}}});return}
 await tg('deleteWebhook',{});let offset=0;
 for(;;){try{const r=await tg('getUpdates',{offset,timeout:30});if(!r.ok){console.log('Telegram:',r.description);await new Promise(z=>setTimeout(z,5000));continue}
  for(const up of r.result){offset=up.update_id+1;await handle(up).catch(e=>console.log(e))}}catch(e){await new Promise(z=>setTimeout(z,5000))}}}
