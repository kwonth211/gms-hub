import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {handleGuilds,pruneGuilds,guildMessage,ensureGuildTables} from '../worker/src/guilds.js';
import {signSession} from '../worker/src/account.js';
import {validateGuild,validatePost,canEditMember,selectGuilds,guildShareText} from '../assets/guild-model.js';
import {guildBody} from '../scripts/guild-page.mjs';

function fixture(withSchema=true){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');
 if(withSchema)sqlite.exec(fs.readFileSync(new URL('../worker/migrations/0041_guilds.sql',import.meta.url),'utf8'));
 const DB={prepare(sql,args=[]){return {bind:(...v)=>DB.prepare(sql,v),first:async()=>sqlite.prepare(sql).get(...args)||null,all:async()=>({results:sqlite.prepare(sql).all(...args)}),run:async()=>({meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}})};}};
 return {DB,sqlite,DISCORD_CLIENT_SECRET:'guild-test-secret'};
}
const master='111111111',officer='222222222',player='333333333',stranger='444444444';
const input=(b={})=>({action:'create',world:'windia',name:'단풍잎',language:'ko',focus:['hunt','social'],intro:'매일 저녁에 같이 사냥하는 길드예요.',hours:'평일 21~24시',minLevel:20,questions:'주 접속 시간',discord:'',notice:'',recruiting:true,nick:'GmsHub',level:45,job:'mage',...b});
async function call(env,user,body,query=''){
 const token=user?await signSession(env.DISCORD_CLIENT_SECRET,{id:user,name:'Tester'}):'';
 const r=await handleGuilds(new Request('https://api.test/guilds'+query,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),env,{});
 return {status:r.status,data:await r.json()};
}
const apply=(g,b={})=>({action:'apply',guild:g,nick:'Mapler',level:30,job:'thief',lang:'ko',message:'저녁마다 접속해요',...b});

test('validation keeps names, links and posts clean',()=>{
 assert.ok(validateGuild(input(),{create:true}));
 for(const b of [{world:'fake'},{name:'a'},{name:'<b>bad</b>'},{name:'너무너무너무너무긴길드이름'},{focus:[]},{focus:['hunt','x']},{intro:'짧음'},{discord:'https://evil.example/x'},{webhook:'https://evil.example/api/webhooks/1/abc'},{minLevel:0},{nick:'@everyone'}])
  assert.equal(validateGuild(input(b),{create:true}),false,JSON.stringify(b));
 assert.ok(validateGuild(input({discord:'https://discord.gg/abcDEF12'})));
 assert.ok(validatePost({kind:'notice',title:'이번 주 공지',body:'보스는 토요일'}));
 assert.equal(validatePost({kind:'event',title:'보스',startsAt:Date.now()+90*864e5}),false);
 assert.ok(canEditMember(0,1)&&canEditMember(1,3)&&!canEditMember(1,1)&&!canEditMember(3,4));
});

test('the worker makes its own tables on first use',async()=>{
 const e=fixture(false);
 assert.equal((await call(e,null,null)).status,200);
 await ensureGuildTables(e);
 assert.ok(e.sqlite.prepare("SELECT name FROM sqlite_master WHERE name='guild_rsvps'").get());
});

test('create, apply, accept, roster ranks, notices, events and attendance',async()=>{
 const e=fixture();
 assert.equal((await call(e,null,input())).status,401);
 const made=await call(e,master,input());assert.equal(made.status,201);
 const g=made.data.guild;assert.equal(g.me.rank,0);assert.equal(g.members,1);assert.ok(g.code);
 assert.equal((await call(e,officer,input({nick:'Other'}))).data.error,'name','same name in the same world is refused');
 assert.equal((await call(e,officer,input({nick:'Other',world:'zenith'}))).status,201,'the other world may use it');
 // public view hides the code, notes and posts
 const pub=(await call(e,null,null,'?g='+g.id)).data.guild;assert.equal(pub.code,undefined);assert.equal(pub.posts,undefined);assert.equal(pub.roster.length,1);
 assert.equal((await call(e,player,apply(g.id,{level:10}))).data.error,'requirements');
 const ap=await call(e,player,apply(g.id));assert.equal(ap.status,201);assert.equal(ap.data.guild.application.status,'pending');
 assert.equal((await call(e,player,apply(g.id))).data.error,'duplicate');
 const view=(await call(e,master,null,'?g='+g.id)).data.guild;assert.equal(view.apps.length,1);
 assert.equal((await call(e,stranger,{action:'accept',guild:g.id,app:view.apps[0].id})).status,403);
 const ok=await call(e,master,{action:'accept',guild:g.id,app:view.apps[0].id});assert.equal(ok.status,200);assert.equal(ok.data.guild.members,2);
 const mapler=ok.data.guild.roster.find(m=>m.nick==='Mapler');assert.equal(mapler.rank,4);assert.ok(mapler.linked);
 // rank changes follow the game: officers manage ranks below their own only
 assert.equal((await call(e,player,{action:'member',guild:g.id,member:mapler.id,level:31,job:'thief',rank:1})).status,200,'own level only');
 assert.equal((await call(e,master,{action:'member',guild:g.id,member:mapler.id,level:31,job:'thief',rank:1,note:'보스 담당'})).data.guild.roster.find(m=>m.nick==='Mapler').rank,1);
 assert.equal((await call(e,player,{action:'member',guild:g.id,member:made.data.guild.roster[0].id,level:45,job:'mage',rank:3})).status,403,'an officer cannot touch the master');
 const added=await call(e,player,{action:'add',guild:g.id,nick:'NoDiscord',level:22,job:'archer',rank:3});assert.equal(added.status,201);assert.equal(added.data.guild.members,3);
 assert.equal((await call(e,player,{action:'add',guild:g.id,nick:'Boss',level:22,job:'archer',rank:1})).status,400,'cannot add someone at your own rank');
 // the code links an in-game member to the roster entry an officer added
 const linked=await call(e,stranger,{action:'link',guild:g.id,code:g.code,nick:'nodiscord',level:23,job:'archer'});assert.equal(linked.status,200);assert.equal(linked.data.guild.members,3);assert.equal(linked.data.guild.me.rank,3);
 assert.equal((await call(e,stranger,{action:'link',guild:g.id,code:'wrong',nick:'x1',level:1,job:'archer'})).status,409,'already a member');
 // notice + event + attendance
 assert.equal((await call(e,stranger,{action:'post',guild:g.id,kind:'notice',title:'공지',body:'x'})).status,403);
 await call(e,master,{action:'post',guild:g.id,kind:'notice',title:'이번 주 공지',body:'토요일 보스'});
 const ev=await call(e,player,{action:'post',guild:g.id,kind:'event',title:'킹 클랑 잡기',place:'플로리나 비치',startsAt:Date.now()+864e5});assert.equal(ev.status,201);
 const event=ev.data.guild.posts.find(p=>p.kind==='event');
 const rs=await call(e,stranger,{action:'rsvp',guild:g.id,post:event.id,answer:'yes'});assert.deepEqual(rs.data.guild.posts.find(p=>p.id===event.id).rsvp.yes,['NoDiscord']);
 // leaving and kicking
 assert.equal((await call(e,master,{action:'remove',guild:g.id,member:made.data.guild.roster[0].id})).data.error,'master');
 assert.equal((await call(e,stranger,{action:'remove',guild:g.id,member:linked.data.guild.me.id})).data.left,true);
 // My guilds shows pending counts to officers
 await call(e,'555555555',apply(g.id,{nick:'Second'}));
 const mine=(await call(e,master,null,'?mine=1')).data;assert.equal(mine.guilds[0].pending,1);
 // transfer
 const t=await call(e,master,{action:'transfer',guild:g.id,member:mapler.id});assert.equal(t.data.guild.me.rank,1);
 assert.equal((await call(e,master,{action:'close',guild:g.id})).status,403,'the old master is an officer now');
 assert.equal((await call(e,player,{action:'close',guild:g.id})).status,200);
 assert.equal((await call(e,null,null)).data.guilds.filter(x=>x.id===g.id).length,0);
 await pruneGuilds(e);
});

test('messages and share text never ping anyone',()=>{
 const g={id:'x',name:'@everyone',world:'windia',focus:['hunt'],minLevel:10,members:3,intro:'<@123> hi',hours:''};
 for(const text of [guildMessage(g,'apply',{nick:'@here',level:3,job:'mage',message:'@everyone'}),guildShareText(g,{url:'https://gms-hub.com/ko/guild/?g=x'})])assert.ok(!/@(everyone|here)|<@/.test(text),text);
 assert.equal(selectGuilds([{name:'a',intro:'',hours:'',world:'windia',language:'ko',focus:['hunt'],minLevel:30,recruiting:true,updatedAt:1}],{level:'20'}).length,0);
});

test('the page renders in both languages with the login link',()=>{
 for(const lang of ['ko','en']){const html=guildBody({lang,login:'https://api.test/discord/oauth/start',css:'/assets/guild.css',botInstall:'https://discord.com/oauth2/authorize?client_id=1',link:(p)=>`/${lang}${p}`});assert.ok(html.includes('data-guild'));assert.ok(html.includes('https://api.test/discord/oauth/start'));}
});

test('Discord board cards for new guilds and parties are short, linked and never ping',async()=>{
 const {guildCard,partyCard,announceGuild}=await import('../worker/src/board-posts.js');
 const g=guildCard({id:'g1',name:'@everyone',world:'windia',language:'ko',focus:'hunt,boss',min_level:20,hours:'평일 21시',intro:'<@123> 같이 사냥해요'});
 assert.ok(g.url.startsWith('https://gms-hub.com/ko/guild/?g=g1'));assert.ok(!/@everyone|<@/.test(JSON.stringify(g)));assert.ok(g.description.split('\n').length<=4);
 const p=partyCard({id:'p1',category:'kpq',title:'커닝 파퀘',world:'zenith',channel:3,place:'라케리스 앞',starts_at:Date.now(),min_level:21,max_level:30,wanted:'any',capacity:4,language:'en'});
 assert.ok(p.url.startsWith('https://gms-hub.com/en/party/?party=p1'));assert.ok(p.description.includes('3 spots'));
 assert.equal(await announceGuild({},{}),null,'no token, no post');
});

test('region, pace, adults-only, the boss kill log and the scam warning on applications', async () => {
 const e=fixture();
 const g=(await call(e,master,input({region:'kr',style:'casual',adult:true}))).data.guild;
 assert.equal(g.region,'kr');assert.equal(g.style,'casual');assert.equal(g.adult,true);
 assert.equal((await call(e,master,input({name:'다른길드',region:'mars'}))).status,400);
 const k=await call(e,master,{action:'kill',guild:g.id,boss:'700000',channel:5,killedAt:Date.now()-600000});assert.equal(k.status,201);assert.equal(k.data.guild.kills[0].channel,5);
 assert.equal((await call(e,master,{action:'kill',guild:g.id,boss:'nope',channel:5,killedAt:Date.now()})).status,400);
 assert.equal((await call(e,stranger,{action:'kill',guild:g.id,boss:'700000',channel:5,killedAt:Date.now()})).status,403,'members only');
 assert.equal((await call(e,null,null,'?g='+g.id)).data.guild.kills,undefined,'the public view has no kill log');
 e.sqlite.exec("CREATE TABLE IF NOT EXISTS snapshots (key TEXT PRIMARY KEY, json TEXT, at TEXT)");
 e.sqlite.prepare("INSERT INTO snapshots(key,json,at) VALUES('scam-list',?,datetime('now'))").run(JSON.stringify({rows:[{nick:'Mapler',n:3,by:2,last:'2026-12-01'}]}));
 await call(e,player,apply(g.id));
 const apps=(await call(e,master,null,'?g='+g.id)).data.guild.apps;assert.equal(apps[0].scam.reports,3);
 assert.equal((await call(e,master,{action:'unkill',guild:g.id,kill:k.data.guild.kills[0].id})).data.guild.kills.length,0);
});
