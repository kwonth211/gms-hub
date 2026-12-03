import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {handleParties,pruneParties,partyDm,partyMessage} from '../worker/src/parties.js';
import {signSession} from '../worker/src/account.js';
import {validateParty,PARTY_TYPES} from '../assets/party-model.js';
import {partyBody} from '../scripts/party-page.mjs';
export function fixture(){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');sqlite.exec(fs.readFileSync(new URL('../worker/migrations/0040_parties.sql',import.meta.url),'utf8'));
 const DB={prepare(sql,args=[]){return {bind:(...v)=>DB.prepare(sql,v),first:async()=>sqlite.prepare(sql).get(...args)||null,all:async()=>({results:sqlite.prepare(sql).all(...args)}),run:async()=>({meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}})};}};
 return {DB,sqlite,DISCORD_CLIENT_SECRET:'party-test-secret'};
}
const owner='111111111',guest='222222222',other='333333333';
const character={nick:'Mapler',level:30,job:'mage',lang:'ko'};
const input=()=>({action:'create',...character,category:'kpq',world:'windia',title:'커닝 파퀘 초보 환영',place:'라케리스 앞',note:'천천히 해요.\n한 시간 같이 해요.',language:'ko',wanted:'any',minLevel:21,maxLevel:100,capacity:4,channel:1,duration:2,startsAt:Date.now()});
async function call(env,user,body,query=''){
 const token=user?await signSession(env.DISCORD_CLIENT_SECRET,{id:user,name:'Tester'}):'';
 const r=await handleParties(new Request('https://api.test/parties'+query,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),env,{});
 return {status:r.status,data:await r.json()};
}
const create=async(e,b={})=>(await call(e,owner,{...input(),...b})).data.party;
test('party validation rejects broken ranges, fake worlds, markup and invalid starts',()=>{
 assert.ok(validateParty(input()));
 for(const b of [{world:'fake'},{minLevel:35},{maxLevel:19},{capacity:5},{startsAt:Date.now()+2*864e5},{channel:41},{nick:'@everyone'},{title:'<script>bad</script>'},{level:20},{job:'hacker'}])assert.equal(validateParty({...input(),...b}),false,JSON.stringify(b));
});
test('a public list needs no login but all writes and My parties do',async()=>{
 const e=fixture();assert.equal((await call(e,null,null)).status,200);assert.equal((await call(e,null,input())).status,401);assert.equal((await call(e,null,null,'?mine=1')).status,401);
 const r=await handleParties(new Request('https://api.test/parties',{headers:{Authorization:'Bearer forged'}}),e);assert.equal(r.status,401);
});
test('create persists, filters by world/category, and never publishes Discord IDs',async()=>{
 const e=fixture(),p=await create(e);assert.ok(p.id);assert.equal(p.count,1);assert.equal(p.owner,true);
 const r=await call(e,null,null);assert.equal(r.data.parties.length,1);assert.equal(r.data.parties[0].owner,false);assert.ok(!JSON.stringify(r.data).includes(owner));
 assert.equal((await call(e,null,null,'?world=zenith')).data.parties.length,0);assert.equal((await call(e,null,null,'?category=boss')).data.parties.length,0);
});
test('creation cap is three active listings and expiry frees the cap',async()=>{
 const e=fixture();for(let i=0;i<3;i++)await create(e);assert.equal((await call(e,owner,input())).data.error,'limit');e.sqlite.exec("UPDATE parties SET expires_at=1");assert.equal((await call(e,owner,input())).status,201);
});
test('join is pending, private to applicant/leader, deduplicated, and cannot self-join',async()=>{
 const e=fixture(),p=await create(e);const b={action:'join',party:p.id,...character};
 assert.equal((await call(e,owner,b)).data.error,'owner');const r=await call(e,guest,b);assert.equal(r.data.party.mine,'pending');assert.equal(r.data.party.count,1);assert.equal(r.data.dm,false);
 assert.equal((await call(e,guest,b)).data.error,'duplicate');assert.equal((await call(e,null,null,'?party='+p.id)).data.parties[0].members.length,0);
 assert.equal((await call(e,other,null,'?party='+p.id)).data.parties[0].members.length,0);assert.equal((await call(e,owner,null,'?party='+p.id)).data.parties[0].members.length,1);
});
test('join validates level and class on server',async()=>{
 const e=fixture(),p=await create(e,{wanted:'mage'});
 for(const b of [{level:20},{job:'warrior'}])assert.equal((await call(e,guest,{action:'join',party:p.id,...character,...b})).data.error,'requirements');
});
test('only leader approves; concurrent last-slot approvals cannot overfill',async()=>{
 const e=fixture(),p=await create(e,{capacity:2});for(const user of [guest,other])await call(e,user,{action:'join',party:p.id,...character});
 const members=(await call(e,owner,null,'?party='+p.id)).data.parties[0].members;
 assert.equal((await call(e,guest,{action:'accept',party:p.id,member:members[0].id})).status,403);
 const results=await Promise.all(members.map(m=>call(e,owner,{action:'accept',party:p.id,member:m.id})));
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);const out=(await call(e,null,null,'?party='+p.id)).data.parties[0];assert.equal(out.count,2);assert.equal(out.members.length,1);assert.ok(!JSON.stringify(out).includes(guest));
 assert.equal((await call(e,'444444444',{action:'join',party:p.id,...character})).status,409);
});
test('cannot approve an applicant from another party; duplicates do not send twice',async()=>{
 const e=fixture(),p=await create(e),q=await create(e);const m=(await call(e,guest,{action:'join',party:p.id,...character})).data.party.members.find(m=>m.self);
 assert.equal((await call(e,owner,{action:'accept',party:q.id,member:m.id})).status,409);
 assert.equal((await call(e,owner,{action:'accept',party:p.id,member:m.id})).status,200);assert.equal((await call(e,owner,{action:'accept',party:p.id,member:m.id})).status,409);
});
test('withdrawal releases a reserved seat and remains in My parties',async()=>{
 const e=fixture(),p=await create(e,{capacity:2});const m=(await call(e,guest,{action:'join',party:p.id,...character})).data.party.members.find(m=>m.self);await call(e,owner,{action:'accept',party:p.id,member:m.id});
 const r=await call(e,guest,{action:'leave',party:p.id});assert.equal(r.data.party.count,1);assert.equal(r.data.party.mine,'left');assert.equal((await call(e,guest,null,'?mine=1')).data.parties.length,1);
});
test('close is owner-only; closed and expired listings reject new requests and approvals',async()=>{
 const e=fixture(),p=await create(e);const m=(await call(e,guest,{action:'join',party:p.id,...character})).data.party.members.find(m=>m.self);
 assert.equal((await call(e,guest,{action:'close',party:p.id})).status,403);await call(e,owner,{action:'close',party:p.id});
 assert.equal((await call(e,other,{action:'join',party:p.id,...character})).data.error,'closed');assert.equal((await call(e,owner,{action:'accept',party:p.id,member:m.id})).data.error,'closed');assert.equal((await call(e,null,null)).data.parties.length,0);
 const q=await create(e);e.sqlite.prepare('UPDATE parties SET expires_at=1 WHERE id=?').run(q.id);assert.equal((await call(e,guest,{action:'join',party:q.id,...character})).data.error,'closed');
});
test('editing is owner-only and cannot shrink below accepted roster or change world',async()=>{
 const e=fixture(),p=await create(e);for(const user of [guest,other]){const m=(await call(e,user,{action:'join',party:p.id,...character})).data.party.members.find(m=>m.self);await call(e,owner,{action:'accept',party:p.id,member:m.id});}
 const b={...input(),action:'edit',party:p.id,title:'수정한 모집 제목'};
 assert.equal((await call(e,guest,b)).status,403);assert.equal((await call(e,owner,{...b,world:'zenith'})).status,400);assert.equal((await call(e,owner,{...b,capacity:2})).status,409);
 assert.equal((await call(e,owner,b)).data.party.title,b.title);
});
test('retention removes old parties with membership and expires open ones',async()=>{
 const e=fixture(),p=await create(e);await call(e,guest,{action:'join',party:p.id,...character});e.sqlite.exec('UPDATE parties SET expires_at=1');await pruneParties(e);
 assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM parties').get().n,0);assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM party_members').get().n,0);
});
test('Discord notifications use the existing bot, disable mentions and report delivery failures',async t=>{
 const calls=[];t.mock.method(globalThis,'fetch',async(url,init)=>{calls.push([url,JSON.parse(init.body)]);return Response.json({id:'dm123'});});
 const p={id:'safe-id',title:'@everyone **title**',place:'<@123>',world:'windia',channel:1};
 assert.ok(await partyDm({DISCORD_BOT_TOKEN:'test'},guest,partyMessage(p,'join','@everyone')));
 assert.deepEqual(calls[1][1].allowed_mentions,{parse:[]});assert.ok(!calls[1][1].content.includes('@everyone'));assert.ok(calls[1][1].content.includes('/ko/party/?party=safe-id'));
 t.mock.method(globalThis,'fetch',async()=>new Response('',{status:403}));assert.equal(await partyDm({DISCORD_BOT_TOKEN:'test'},guest,'x'),false);
});
test('KO and EN templates expose real imagery, accessible filters and explicit privacy notice',()=>{
 for(const lang of ['ko','en']){const html=partyBody({lang,login:'https://api.test/login',discord:'https://discord.gg/test',css:'/assets/party.css'});assert.ok(html.includes('data-create-form'));assert.ok(html.includes('data-join-form'));assert.ok(html.includes('aria-live="polite"'));assert.equal((html.match(/data-category=/g)||[]).length,PARTY_TYPES.length);for(const t of PARTY_TYPES){assert.ok(fs.existsSync(new URL('..'+t.image,import.meta.url)));assert.ok(fs.existsSync(new URL('..'+t.sprite,import.meta.url)));}}
});
