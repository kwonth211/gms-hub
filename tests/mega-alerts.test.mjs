import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { signSession } from '../worker/src/account.js';
import worker, { MegaAlerts } from '../worker/src/index.js';
import { keywordEvent, keywordMessage, queueMegaAlerts } from '../worker/src/mega-alerts.js';
import { keywordRule, searchText, matchesWords, keywordWords } from '../assets/mega-match.js';
import { megaphoneBody } from '../scripts/megaphone-page.mjs';
import { alertsBody } from '../scripts/alerts-page.mjs';

const uid = '111111', other = '222222', secret = 'local-only';
const sample = { id:285044, intent:'sell', nick:'Aria', channel:10, text:'S> [Steely Throwing-Knives] 15m', item:2070005, price:15000000 };
const names = new Map([['steely throwing-knives',2070005],['work gloves',1082002]]);
const nameOf = (id,lang) => id===2070005 ? lang==='ko'?'뇌전 수리검':'Steely Throwing-Knives' : id===1082002?'노가다 목장갑':'';
function fixture(t) {
  const db = new DatabaseSync(':memory:');
  const sql = { exec(stmt,...args) {
    if (!args.length && stmt.trim().startsWith('CREATE')) { db.exec(stmt); return []; }
    return db.prepare(stmt).all(...args);
  }};
  const storage = { sql, alarm:null, async getAlarm(){return this.alarm;},async setAlarm(at){this.alarm=at;} };
  const calls = [], env = { DISCORD_CLIENT_SECRET:secret,DISCORD_BOT_TOKEN:'fake' };
  const obj = new MegaAlerts({storage},env);
  env.MEGA_ALERTS = { idFromName:n=>n,get:()=>({fetch:(url,opt)=>obj.fetch(new Request(url,opt))}) };
  const realFetch=globalThis.fetch;
  globalThis.fetch = async (url,opt) => {
    const path = new URL(url).pathname, data = JSON.parse(opt.body);
    assert.equal(new URL(url).origin,'https://discord.com');
    assert.equal(opt.headers.Authorization,'Bot fake');
    if (path.endsWith('/users/@me/channels')) return env.denied ? new Response(null,{status:403}) : Response.json({ id:'dm-'+data.recipient_id });
    calls.push({path,...data});
    return new Response(null,{status:env.status || 200});
  };
  t.after(()=>{ globalThis.fetch=realFetch; db.close(); });
  const call = async (method='GET',body,user=uid,query='',origin='https://gms-hub.com') => {
    const token = user==='none'?'forged':await signSession(secret,{id:user},user==='expired'?1:Date.now());
    return worker.fetch(new Request('https://local.invalid/account/mega-alerts'+query,{
      method,headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined
    }),env);
  };
  const add = async (keyword,options={},user=uid) => call('POST',{keyword,lang:'ko',...options},user);
  const ingest = (rows=[sample],source='game',author) => queueMegaAlerts(env,rows,source,nameOf,names,author);
  const flush = async () => { db.exec('UPDATE pending SET due=0');storage.alarm=null;await obj.alarm(); };
  return {db, env, obj, storage, calls, call, add, ingest, flush};
}

test('literal keywords match every word, Korean item names, aliases and nickname',()=>{
  assert.equal(keywordRule({keyword:'  Aria  뇌전 Aria '}).canonical,'aria 뇌전');
  for(const keyword of [' ', 'a','a b','S>', 'a'.repeat(41),'ab\ncd','ab bb cc dd ee ff gg', null, ['test']]) assert.equal(keywordRule({keyword}),null);
  for(const body of [{source:'other'},{intent:'bad'}])assert.equal(keywordRule({keyword:'abc',...body}),null);
  const ev=keywordEvent({...sample,item:null,text:'S> [Work Gloves] 10m'},'game',nameOf,names);
  assert(matchesWords(ev.hay,keywordWords('목장갑 ARIA')));
  assert(matchesWords(keywordEvent({...sample,item:null,text:'B> work gloves'},'game',nameOf,names).hay,['목장갑']));
  assert(matchesWords(searchText(['LFM KPQ']),['커파']));
  assert(matchesWords(searchText(['Gloves Attack Scroll']),['장공']));
  assert(!matchesWords(ev.hay,keywordWords('Aria .*')));
});

test('session and origin checks, private responses, owner-scoped deletion, duplicates, invalid DM', async t=>{
  const {env,call,add}=fixture(t);
  assert.equal((await call('OPTIONS',null,'none')).status,200);
  for(const method of ['GET','POST','DELETE'])assert.equal((await call(method,null,'none')).status,401);
  assert.equal((await call('GET',null,uid,'','https://other.invalid')).status,403);
  assert.equal((await add('x')).status,400);
  env.denied=true;assert.equal((await add('장공')).status,422);env.denied=false;
  const r=await add('Aria 뇌전',{user:other,channel:'wrong'});
  assert.equal(r.headers.get('cache-control'),'no-store');
  const data=await r.json();assert.equal(data.alerts.length,1);
  assert(!/111111|222222|dm-|channel|wrong/.test(JSON.stringify(data)));
  const id=data.alerts[0].id;
  assert.equal((await add('뇌전 ARIA')).status,409);
  assert.equal((await call('DELETE',null,other,'?id='+id)).status,200);
  assert.equal((await (await call()).json()).alerts.length,1);
  assert.equal((await (await call('GET',null,other)).json()).alerts.length,0);
  assert.equal((await call('DELETE',null,uid,'?id='+id)).status,200);
  assert.equal((await (await call()).json()).alerts.length,0);
});

test('concurrent requests cannot exceed ten rules or take any price slots',async t=>{
  const {add,call}=fixture(t);
  const results=await Promise.all(Array.from({length:14},(_,i)=>add('watch'+i)));
  assert.equal(results.filter(r=>r.status===200).length,10);
  assert.equal((await (await call()).json()).alerts.length,10);
  assert.equal((await add('other',{},other)).status,200);
});

test('two matching keywords, original post link, two sources, filters, repeat suppression and logout-safe delivery',async t=>{
  const {add,ingest,flush,calls,storage,call}=fixture(t);
  await add('뇌전',{source:'game',intent:'sell'});await add('Aria');await add('뇌전',{intent:'buy',lang:'en'},other);
  await ingest();assert(storage.alarm);await flush();
  assert.equal(calls.length,1);assert.equal(calls[0].path,'/api/v10/channels/dm-111111/messages');
  assert.deepEqual(calls[0].allowed_mentions.parse,[]);
  for(const s of ['뇌전','Aria','CH10','/w Aria','/ko/megaphone/?m=285044','/ko/alerts/#keywords'])assert(calls[0].content.includes(s));
  assert((await (await call()).json()).alerts.every(a=>a.last_sent>0));
  await ingest([{...sample,id:102}]);await flush();assert.equal(calls.length,1);
  await ingest([{...sample,id:7,text:'offer',intent:'buy',en:'Steely',ko:'뇌전'}],'free',uid);await flush();
  assert.equal(calls.length,2);assert(calls[1].content.includes('/en/megaphone/?f=7'));assert(calls[1].content.includes('15,000,000'));
});

test('non-item messages and 25 recipients fan out across alarms, without truncating the audience',async t=>{
  const {add,ingest,flush,calls,storage}=fixture(t);
  for(let i=0;i<25;i++)await add('커파',{},String(555000+i));
  await ingest([{id:1,nick:'Mage',text:'LF KPQ',intent:null}]);
  await flush();assert.equal(calls.length,12);assert(storage.alarm);
  await flush();await flush();assert.equal(new Set(calls.map(c=>c.path)).size,25);
});

test('deleting a queued rule cancels it, and other rules still work',async t=>{
  const {add,call,ingest,flush,calls}=fixture(t);
  const {alerts}=await (await add('뇌전')).json();await add('KPQ');
  await ingest();await call('DELETE',null,uid,'?id='+alerts[0].id);
  await flush();assert.equal(calls.length,0);
  await ingest([{id:103,text:'KPQ',nick:'Mage'}]);await flush();assert.equal(calls.length,1);
});

test('bounded retries, recovery and reconnect after blocked DMs',async t=>{
  const {add,env,call,ingest,flush,calls}=fixture(t);
  await add('Aria');await ingest();env.status=429;await flush();env.status=200;await flush();
  assert.equal(calls.length,2);
  await ingest([{...sample,id:4,text:'new offer'}]);env.status=403;await flush();await flush();await flush();
  assert.equal((await (await call()).json()).alerts[0].blocked,1);
  env.status=200;assert.equal((await (await add('Aria')).json()).alerts[0].blocked,0);
});

test('DM stays within the message limit, with mentions disabled and code spans closed',()=>{
  const event={...sample,text:'`@everyone'+'x'.repeat(195)};
  const text=keywordMessage(Array(3).fill({event,keywords:Array(3).fill('a'.repeat(40))}),true);
  assert(text.length<2000);assert(!text.includes('``@everyone'));
});

test('both pages offer localized registration and alert management',()=>{
  for(const lang of ['ko','en']){
    const mega=megaphoneBody({lang}), watch=alertsBody({lang});
    for (const page of [mega,watch]) {
      assert(page.includes(lang==='ko'?'고확 키워드 알림':'Megaphone alerts'));
      assert(page.includes('name="source"'));assert(page.includes('name="intent"'));
    }
    assert(mega.includes('/'+lang+'/alerts/#keywords'));
    assert(watch.includes('/'+lang+'/megaphone/'));
  }
});

test('a burst keeps the latest four digests, and transient outages do not block a rule', async t => {
  const {db,add,call,ingest,flush,env,calls}=fixture(t);
  await add('커파');
  await ingest(Array.from({length:40},(_,i)=>({id:i+1,nick:'Player',text:'🍁 KPQ '+i})));
  assert.equal(db.prepare('SELECT count(*) AS n FROM pending').get().n,12);
  env.status=503;
  await flush();await flush();await flush();
  assert.equal((await (await call()).json()).alerts[0].blocked,0);
  env.status=200;
  await flush();
  assert.match(calls.at(-1).content,/KPQ 31/);
  await env.MEGA_ALERTS.get('windia').fetch('https://keywords/forget',{method:'POST',body:JSON.stringify({user:uid})});
  for(const table of ['rules','pending','recent','pace'])assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
});

test('deep links select a single stored message without exposing hidden posts',async t=>{
  const {listMegaphones}=await import('../worker/src/megaphone.js');
  const {listFreeMegas}=await import('../worker/src/free-mega.js');
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE megaphones(id INTEGER PRIMARY KEY,seen_at,kind,color,channel,nick,text,opts);
    CREATE TABLE free_megaphones(id INTEGER PRIMARY KEY,at,nick,intent,item,price,text,channel,owner,hidden);
    INSERT INTO megaphones(id) VALUES(1),(2);
    INSERT INTO free_megaphones(id,hidden,owner) VALUES(1,0,123456),(2,1,123456);`);
  const env={DB:{prepare:stmt=>({bind:(...params)=>({all:()=>({results:db.prepare(stmt).all(...params)})})})}};
  for(const list of [listMegaphones,listFreeMegas]) {
    const {rows}=await list(env,new URLSearchParams('id=1'));
    assert.deepEqual(rows.map(r=>r.id),[1]);
    assert(!('owner' in rows[0]));
    assert.deepEqual((await list(env,new URLSearchParams('id=3'))).rows,[]);
  }
  assert.deepEqual((await listFreeMegas(env,new URLSearchParams('id=2'))).rows,[]);
});
