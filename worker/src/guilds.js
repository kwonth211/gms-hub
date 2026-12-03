// Guilds on the site (2026-12-03): recruiting board, applications, roster with the game's five ranks, notices and
// events with attendance, Discord DMs to officers and an optional Discord webhook per guild. One endpoint, /guilds.
// D1 rule: every read is by id or by an index and capped (no scans in requests).
import {readSession} from './account.js';
import {partyDm} from './parties.js';
import {announceGuild} from './board-posts.js';
import {validateGuild,validateApplication,validateCharacter,validatePost,validateKill,canManage,canEditMember,GUILD_LIMITS,DISCORD_WEBHOOK,discordSafe,rankName,guildJobName} from '../../assets/guild-model.js';

const json=(data,cors,status=200)=>Response.json(data,{status,headers:{...cors,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const one=(env,sql,...v)=>env.DB.prepare(sql).bind(...v).first();
const run=(env,sql,...v)=>env.DB.prepare(sql).bind(...v).run();
const rows=async(env,sql,...v)=>(await env.DB.prepare(sql).bind(...v).all()).results||[];
const clean=(s,max)=>String(s??'').replace(/\r\n?/g,'\n').trim().slice(0,max);
const code=()=>crypto.randomUUID().replace(/-/g,'').slice(0,10);

// The worker makes its own tables the first time a guild call lands in an isolate (the schema is also kept in
// migrations/0041_guilds.sql). One cheap probe per isolate after that.
let ready=false;
const DDL=[
 `CREATE TABLE IF NOT EXISTS guilds (id TEXT PRIMARY KEY, owner TEXT NOT NULL, world TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE, language TEXT NOT NULL, focus TEXT NOT NULL DEFAULT '', intro TEXT NOT NULL DEFAULT '', hours TEXT NOT NULL DEFAULT '', min_level INTEGER NOT NULL DEFAULT 1, questions TEXT NOT NULL DEFAULT '', discord TEXT NOT NULL DEFAULT '', webhook TEXT NOT NULL DEFAULT '', notice TEXT NOT NULL DEFAULT '', code TEXT NOT NULL, recruiting INTEGER NOT NULL DEFAULT 1, region TEXT NOT NULL DEFAULT '', style TEXT NOT NULL DEFAULT '', adult INTEGER NOT NULL DEFAULT 0, members INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
 `CREATE UNIQUE INDEX IF NOT EXISTS guilds_name ON guilds(world, name) WHERE status='active'`,
 `CREATE INDEX IF NOT EXISTS guilds_list ON guilds(status, recruiting, updated_at)`,
 `CREATE INDEX IF NOT EXISTS guilds_owner ON guilds(owner)`,
 `CREATE TABLE IF NOT EXISTS guild_members (id TEXT PRIMARY KEY, guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, user_id TEXT, nick TEXT NOT NULL COLLATE NOCASE, level INTEGER NOT NULL, job TEXT NOT NULL, rank INTEGER NOT NULL DEFAULT 3 CHECK(rank BETWEEN 0 AND 4), note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(guild_id, nick))`,
 `CREATE INDEX IF NOT EXISTS guild_members_user ON guild_members(user_id)`,
 `CREATE TABLE IF NOT EXISTS guild_apps (id TEXT PRIMARY KEY, guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, user_id TEXT NOT NULL, nick TEXT NOT NULL, level INTEGER NOT NULL, job TEXT NOT NULL, language TEXT NOT NULL, message TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','withdrawn')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
 `CREATE INDEX IF NOT EXISTS guild_apps_guild ON guild_apps(guild_id, status)`,
 `CREATE INDEX IF NOT EXISTS guild_apps_user ON guild_apps(user_id, status)`,
 `CREATE TABLE IF NOT EXISTS guild_posts (id TEXT PRIMARY KEY, guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, author TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('notice','event')), title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '', starts_at INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
 `CREATE INDEX IF NOT EXISTS guild_posts_guild ON guild_posts(guild_id, kind, created_at)`,
 `CREATE TABLE IF NOT EXISTS guild_kills (id TEXT PRIMARY KEY, guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, member_id TEXT NOT NULL, author TEXT NOT NULL, boss TEXT NOT NULL, channel INTEGER NOT NULL, killed_at INTEGER NOT NULL, created_at INTEGER NOT NULL)`,
 `CREATE INDEX IF NOT EXISTS guild_kills_guild ON guild_kills(guild_id, killed_at)`,
 `CREATE TABLE IF NOT EXISTS guild_rsvps (post_id TEXT NOT NULL REFERENCES guild_posts(id) ON DELETE CASCADE, member_id TEXT NOT NULL REFERENCES guild_members(id) ON DELETE CASCADE, answer TEXT NOT NULL CHECK(answer IN ('yes','maybe','no')), updated_at INTEGER NOT NULL, PRIMARY KEY(post_id, member_id))`
];
// Columns added after the first release (2026-12-03 night): region, play style, adults only. ALTER fails harmlessly
// where the column already exists.
const ALTERS=["ALTER TABLE guilds ADD COLUMN region TEXT NOT NULL DEFAULT ''","ALTER TABLE guilds ADD COLUMN style TEXT NOT NULL DEFAULT ''","ALTER TABLE guilds ADD COLUMN adult INTEGER NOT NULL DEFAULT 0"];
export async function ensureGuildTables(env){
 if(ready)return;
 try{await one(env,'SELECT 1 FROM guild_kills LIMIT 1');await one(env,'SELECT region,style,adult FROM guilds LIMIT 1');}
 catch{
  for(const sql of DDL)await run(env,sql);
  for(const sql of ALTERS)await run(env,sql).catch(()=>{});
 }
 ready=true;
}

// Discord: a short line to a guild's own channel (webhook) and DMs to the people who decide.
export async function guildWebhook(url,text){
 if(!url||!DISCORD_WEBHOOK.test(url))return null; // null = no channel set; false = set but failed
 try{const r=await fetch(url+'?wait=false',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'GMS Hub',content:text.slice(0,1900),allowed_mentions:{parse:[]}}),signal:AbortSignal.timeout(5000)});return r.ok;}catch{return false;}
}
const link=(g,lang,extra='')=>`https://gms-hub.com/${lang==='en'?'en':'ko'}/guild/?g=${encodeURIComponent(g.id)}${extra}`;
export function guildMessage(g,kind,data={},lang='ko'){
 const ko=lang!=='en',name=discordSafe(g.name);
 const who=data.nick?`${discordSafe(data.nick)} · Lv. ${data.level} · ${guildJobName(data.job,ko)}`:'';
 if(kind==='apply')return `📮 **${ko?'새 가입 신청':'New guild application'}** · ${name}\n${who}${data.message?`\n> ${discordSafe(data.message)}`:''}\n${link(g,lang,'&tab=apps')}`;
 if(kind==='accepted')return `🎉 **${ko?`${name} 길드 가입이 수락됐어요`:`You were accepted into ${name}`}**\n${ko?'게임에서 길드 마스터나 부마스터에게 귓속말해 초대를 받으세요.':'Whisper the master or an officer in game for the invite.'}\n${link(g,lang)}`;
 if(kind==='declined')return `📭 **${ko?`${name} 길드 가입 신청 결과: 거절`:`${name} declined your application`}**\n${ko?'모집 중인 다른 길드도 찾아보세요.':'Other guilds are recruiting too.'}\nhttps://gms-hub.com/${ko?'ko':'en'}/guild/`;
 if(kind==='notice')return `📢 **${ko?'길드 공지':'Guild notice'}** · ${name}\n**${discordSafe(data.title)}**${data.body?`\n${discordSafe(data.body)}`:''}\n${link(g,lang,'&tab=board')}`;
 if(kind==='event')return `🗓️ **${ko?'길드 일정':'Guild event'}** · ${name}\n**${discordSafe(data.title)}** · <t:${Math.floor(data.startsAt/1000)}:F> (<t:${Math.floor(data.startsAt/1000)}:R>)${data.place?`\n📍 ${discordSafe(data.place)}`:''}\n${ko?'참석 여부는 여기서 눌러 주세요':'Tap to answer'}: ${link(g,lang,'&tab=board')}`;
 if(kind==='joined')return `👋 **${ko?'새 길드원':'New member'}** · ${name}\n${who}`;
 return '';
}

const focusList=s=>String(s||'').split(',').filter(Boolean);
function publicGuild(g){
 return {id:g.id,world:g.world,name:g.name,language:g.language,focus:focusList(g.focus),intro:g.intro,hours:g.hours,minLevel:g.min_level,
  questions:g.questions,discord:g.discord,recruiting:!!g.recruiting,members:g.members,status:g.status,createdAt:g.created_at,updatedAt:g.updated_at,
  region:g.region||'',style:g.style||'',adult:!!g.adult};
}
async function viewer(env,g,user){
 if(!user)return null;
 return one(env,'SELECT * FROM guild_members WHERE guild_id=? AND user_id=?',g.id,user);
}
async function detail(env,g,user){
 const me=await viewer(env,g,user),manage=canManage(me?.rank);
 const members=await rows(env,'SELECT * FROM guild_members WHERE guild_id=? ORDER BY rank, level DESC, nick LIMIT 200',g.id);
 const out={...publicGuild(g),
  roster:members.map(m=>({id:m.id,nick:m.nick,level:m.level,job:m.job,rank:m.rank,linked:!!m.user_id,self:!!user&&m.user_id===user,...(manage?{note:m.note}:{})})),
  me:me?{id:me.id,rank:me.rank,nick:me.nick}:null};
 if(user&&!me){const a=await one(env,"SELECT id,status,created_at FROM guild_apps WHERE guild_id=? AND user_id=? ORDER BY created_at DESC LIMIT 1",g.id,user);out.application=a?{id:a.id,status:a.status,createdAt:a.created_at}:null;}
 if(me){
  out.notice=g.notice;
  const posts=await rows(env,`SELECT * FROM guild_posts WHERE guild_id=? AND (kind='notice' OR starts_at>?) ORDER BY CASE kind WHEN 'event' THEN 0 ELSE 1 END, CASE kind WHEN 'event' THEN starts_at ELSE -created_at END LIMIT ?`,g.id,Date.now()-6*3600000,GUILD_LIMITS.posts);
  const events=posts.filter(p=>p.kind==='event');
  const answers=events.length?await rows(env,`SELECT r.post_id,r.member_id,r.answer,m.nick FROM guild_rsvps r JOIN guild_members m ON m.id=r.member_id WHERE r.post_id IN (${events.map(()=>'?').join(',')})`,...events.map(p=>p.id)):[];
  out.posts=posts.map(p=>({id:p.id,kind:p.kind,title:p.title,body:p.body,place:p.place,startsAt:p.starts_at,createdAt:p.created_at,author:p.author,
   ...(p.kind==='event'?{rsvp:{yes:answers.filter(a=>a.post_id===p.id&&a.answer==='yes').map(a=>a.nick),maybe:answers.filter(a=>a.post_id===p.id&&a.answer==='maybe').map(a=>a.nick),no:answers.filter(a=>a.post_id===p.id&&a.answer==='no').map(a=>a.nick),mine:answers.find(a=>a.post_id===p.id&&a.member_id===me.id)?.answer||null}}:{})}));
 }
 if(me){
  out.kills=(await rows(env,'SELECT * FROM guild_kills WHERE guild_id=? AND killed_at>? ORDER BY killed_at DESC LIMIT 30',g.id,Date.now()-48*3600000))
   .map(k=>({id:k.id,boss:k.boss,channel:k.channel,killedAt:k.killed_at,author:k.author,mine:k.member_id===me.id}));
 }
 if(manage){
  out.code=g.code;out.webhookSet=!!g.webhook;
  out.apps=(await rows(env,"SELECT * FROM guild_apps WHERE guild_id=? AND status='pending' ORDER BY created_at LIMIT ?",g.id,GUILD_LIMITS.pendingPerGuild)).map(a=>({id:a.id,nick:a.nick,level:a.level,job:a.job,language:a.language,message:a.message,createdAt:a.created_at}));
  // Korean guild posts ask applicants to wait for a "박제 이력" check; the public scam list does it for them.
  if(out.apps.length){
   const flagged=await scamNames(env);
   for(const a of out.apps){const hit=flagged.get(a.nick.toLowerCase());if(hit)a.scam=hit;}
  }
 }
 return out;
}
async function scamNames(env){
 try{
  const row=await one(env,"SELECT json FROM snapshots WHERE key='scam-list'");
  const list=row?JSON.parse(row.json).rows||[]:[];
  return new Map(list.map(r=>[String(r.nick).toLowerCase(),{reports:r.n,by:r.by,last:r.last}]));
 }catch{return new Map();}
}
async function recount(env,id){
 await run(env,'UPDATE guilds SET members=(SELECT COUNT(*) FROM guild_members WHERE guild_id=?),updated_at=? WHERE id=?',id,Date.now(),id);
}
async function notifyOfficers(env,g,text){
 const officers=await rows(env,'SELECT user_id FROM guild_members WHERE guild_id=? AND rank<=1 AND user_id IS NOT NULL ORDER BY rank LIMIT 3',g.id);
 let sent=false;for(const o of officers)sent=(await partyDm(env,o.user_id,text))||sent;
 return sent;
}
const guildFields=b=>[b.language,b.focus.join(','),clean(b.intro,800),clean(b.hours,40),b.minLevel,clean(b.questions,200),b.discord,clean(b.notice,300),b.recruiting?1:0,b.region||'',b.style||'',b.adult?1:0];

export async function handleGuilds(req,env,cors={}){
 const headers={...cors,'Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
 if(req.method==='OPTIONS')return new Response(null,{headers});
 await ensureGuildTables(env);
 const url=new URL(req.url),s=await readSession(env.DISCORD_CLIENT_SECRET,(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,''));
 if(req.headers.has('Authorization')&&!s)return json({error:'login'},headers,401);
 const user=s?.u||null;
 if(req.method==='GET'){
  const id=url.searchParams.get('g');
  if(id){
   if(id.length>60)return json({error:'bad'},headers,400);
   const g=await one(env,"SELECT * FROM guilds WHERE id=?",id);
   if(!g)return json({error:'missing'},headers,404);
   return json({guild:await detail(env,g,user)},headers);
  }
  if(url.searchParams.get('mine')==='1'){
   if(!user)return json({error:'login'},headers,401);
   const mine=await rows(env,`SELECT g.*, m.rank AS my_rank FROM guild_members m JOIN guilds g ON g.id=m.guild_id WHERE m.user_id=? AND g.status='active' LIMIT 20`,user);
   const apps=await rows(env,`SELECT a.id,a.status,a.created_at,g.id AS gid,g.name,g.world FROM guild_apps a JOIN guilds g ON g.id=a.guild_id WHERE a.user_id=? AND a.created_at>? ORDER BY a.created_at DESC LIMIT 20`,user,Date.now()-30*864e5);
   const pending=mine.filter(g=>canManage(g.my_rank)).length?await rows(env,`SELECT guild_id,COUNT(*) AS n FROM guild_apps WHERE status='pending' AND guild_id IN (${mine.map(()=>'?').join(',')}) GROUP BY guild_id`,...mine.map(g=>g.id)):[];
   return json({guilds:mine.map(g=>({...publicGuild(g),myRank:g.my_rank,pending:pending.find(p=>p.guild_id===g.id)?.n||0})),applications:apps.map(a=>({id:a.id,status:a.status,createdAt:a.created_at,guild:a.gid,name:a.name,world:a.world}))},headers);
  }
  const where=["status='active'"],args=[];
  if(['windia','zenith'].includes(url.searchParams.get('world'))){where.push('world=?');args.push(url.searchParams.get('world'));}
  const list=await rows(env,`SELECT * FROM guilds WHERE ${where.join(' AND ')} ORDER BY recruiting DESC, updated_at DESC LIMIT 150`,...args);
  return json({guilds:list.map(publicGuild),limit:150},headers);
 }
 if(req.method!=='POST')return json({error:'method'},headers,405);
 if(!user)return json({error:'login'},headers,401);
 let b;try{const text=await req.text();if(text.length>6000)return json({error:'large'},headers,413);b=JSON.parse(text);}catch{return json({error:'bad'},headers,400);}
 if(!b||typeof b!=='object')return json({error:'bad'},headers,400);
 const now=Date.now();
 if(b.action==='create'){
  if(!validateGuild(b,{create:true}))return json({error:'bad'},headers,400);
  const owned=await one(env,"SELECT COUNT(*) AS n FROM guilds WHERE owner=? AND status='active'",user);
  if(owned.n>=GUILD_LIMITS.ownedPerUser)return json({error:'limit'},headers,409);
  const taken=await one(env,"SELECT id FROM guilds WHERE world=? AND name=? AND status='active'",b.world,b.name.trim());
  if(taken)return json({error:'name'},headers,409);
  const id=crypto.randomUUID();
  try{
   await run(env,`INSERT INTO guilds(id,owner,world,name,language,focus,intro,hours,min_level,questions,discord,notice,recruiting,region,style,adult,webhook,code,members,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`,
    id,user,b.world,b.name.trim(),...guildFields(b),b.webhook&&b.webhook!=='keep'?b.webhook:'',code(),now,now);
  }catch(e){if(/UNIQUE/i.test(String(e)))return json({error:'name'},headers,409);throw e;}
  await run(env,'INSERT INTO guild_members(id,guild_id,user_id,nick,level,job,rank,created_at,updated_at) VALUES(?,?,?,?,?,?,0,?,?)',crypto.randomUUID(),id,user,b.nick.trim(),b.level,b.job,now,now);
  const fresh=await one(env,'SELECT * FROM guilds WHERE id=?',id);
  if(fresh.recruiting)await announceGuild(env,fresh);
  return json({ok:true,guild:await detail(env,fresh,user)},headers,201);
 }
 if(typeof b.guild!=='string'||b.guild.length>60)return json({error:'bad'},headers,400);
 const g=await one(env,'SELECT * FROM guilds WHERE id=?',b.guild);
 if(!g)return json({error:'missing'},headers,404);
 if(g.status!=='active')return json({error:'closed'},headers,409);
 const me=await viewer(env,g,user),manage=canManage(me?.rank),master=me?.rank===0;
 let dm=null,hook=null;
 const done=async(status=200)=>json({ok:true,dm,hook,guild:await detail(env,await one(env,'SELECT * FROM guilds WHERE id=?',g.id),user)},headers,status);
 switch(b.action){
  case 'edit':{
   if(!manage)return json({error:'forbidden'},headers,403);
   if(!validateGuild({...b,world:g.world}))return json({error:'bad'},headers,400);
   const name=master?b.name.trim():g.name;
   const webhook=!master||b.webhook===undefined||b.webhook==='keep'?g.webhook:b.webhook;
   try{await run(env,'UPDATE guilds SET name=?,language=?,focus=?,intro=?,hours=?,min_level=?,questions=?,discord=?,notice=?,recruiting=?,region=?,style=?,adult=?,webhook=?,updated_at=? WHERE id=?',name,...guildFields(b),webhook,now,g.id);}
   catch(e){if(/UNIQUE/i.test(String(e)))return json({error:'name'},headers,409);throw e;}
   if(b.testWebhook&&master)hook=await guildWebhook(webhook,`✅ ${b.lang==='en'?'GMS Hub is connected. New applications, notices and events will show up here.':'GMS Hub와 연결됐어요. 새 가입 신청, 공지, 일정이 이 채널에 올라와요.'}\n${link(g,b.lang)}`);
   return done();
  }
  case 'close':{
   if(!master)return json({error:'forbidden'},headers,403);
   await run(env,"UPDATE guilds SET status='closed',recruiting=0,updated_at=? WHERE id=?",now,g.id);
   return json({ok:true},headers);
  }
  case 'apply':{
   if(me)return json({error:'member'},headers,409);
   if(!g.recruiting)return json({error:'notRecruiting'},headers,409);
   if(!validateApplication(b))return json({error:'bad'},headers,400);
   if(b.level<g.min_level)return json({error:'requirements'},headers,409);
   const prior=await one(env,"SELECT id FROM guild_apps WHERE guild_id=? AND user_id=? AND status='pending'",g.id,user);
   if(prior)return json({error:'duplicate'},headers,409);
   const mine=await one(env,"SELECT COUNT(*) AS n FROM guild_apps WHERE user_id=? AND status='pending'",user);
   if(mine.n>=GUILD_LIMITS.pendingPerUser)return json({error:'unavailable'},headers,409);
   const queue=await one(env,"SELECT COUNT(*) AS n FROM guild_apps WHERE guild_id=? AND status='pending'",g.id);
   if(queue.n>=GUILD_LIMITS.pendingPerGuild)return json({error:'busy'},headers,409);
   await run(env,'INSERT INTO guild_apps(id,guild_id,user_id,nick,level,job,language,message,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',crypto.randomUUID(),g.id,user,b.nick.trim(),b.level,b.job,b.lang,clean(b.message,400),now,now);
   const glang=g.language==='en'?'en':'ko',text=guildMessage(g,'apply',{...b,message:clean(b.message,400)},glang);
   dm=await notifyOfficers(env,g,text);hook=await guildWebhook(g.webhook,text);
   return done(201);
  }
  case 'withdraw':{
   const r=await run(env,"UPDATE guild_apps SET status='withdrawn',updated_at=? WHERE guild_id=? AND user_id=? AND status='pending'",now,g.id,user);
   if(!r.meta.changes)return json({error:'changed'},headers,409);
   return done();
  }
  case 'accept':case 'decline':{
   if(!manage)return json({error:'forbidden'},headers,403);
   if(typeof b.app!=='string')return json({error:'bad'},headers,400);
   const a=await one(env,"SELECT * FROM guild_apps WHERE id=? AND guild_id=?",b.app,g.id);
   if(!a||a.status!=='pending')return json({error:'changed'},headers,409);
   if(b.action==='accept'){
    const count=await one(env,'SELECT COUNT(*) AS n FROM guild_members WHERE guild_id=?',g.id);
    const already=await one(env,'SELECT id,user_id FROM guild_members WHERE guild_id=? AND nick=?',g.id,a.nick);
    if(already?.user_id&&already.user_id!==a.user_id)return json({error:'nickTaken'},headers,409);
    if(!already&&count.n>=GUILD_LIMITS.members)return json({error:'full'},headers,409);
    if(already)await run(env,'UPDATE guild_members SET user_id=?,level=?,job=?,updated_at=? WHERE id=?',a.user_id,a.level,a.job,now,already.id);
    else await run(env,'INSERT INTO guild_members(id,guild_id,user_id,nick,level,job,rank,created_at,updated_at) VALUES(?,?,?,?,?,?,4,?,?)',crypto.randomUUID(),g.id,a.user_id,a.nick,a.level,a.job,now,now);
    await recount(env,g.id);
   }
   const r=await run(env,"UPDATE guild_apps SET status=?,updated_at=? WHERE id=? AND status='pending'",b.action==='accept'?'accepted':'declined',now,a.id);
   if(!r.meta.changes)return json({error:'changed'},headers,409);
   dm=await partyDm(env,a.user_id,guildMessage(g,b.action==='accept'?'accepted':'declined',a,a.language));
   if(b.action==='accept')hook=await guildWebhook(g.webhook,guildMessage(g,'joined',a,g.language==='en'?'en':'ko'));
   return done();
  }
  case 'link':{
   // Players already in the guild in game join the site roster with the code an officer shares in guild chat.
   if(me)return json({error:'member'},headers,409);
   if(typeof b.code!=='string'||b.code!==g.code)return json({error:'code'},headers,403);
   if(!validateCharacter(b))return json({error:'bad'},headers,400);
   const nick=b.nick.trim(),row=await one(env,'SELECT * FROM guild_members WHERE guild_id=? AND nick=?',g.id,nick);
   if(row?.user_id)return json({error:'nickTaken'},headers,409);
   if(row)await run(env,'UPDATE guild_members SET user_id=?,level=?,job=?,updated_at=? WHERE id=?',user,b.level,b.job,now,row.id);
   else{
    const count=await one(env,'SELECT COUNT(*) AS n FROM guild_members WHERE guild_id=?',g.id);
    if(count.n>=GUILD_LIMITS.members)return json({error:'full'},headers,409);
    await run(env,'INSERT INTO guild_members(id,guild_id,user_id,nick,level,job,rank,created_at,updated_at) VALUES(?,?,?,?,?,?,3,?,?)',crypto.randomUUID(),g.id,user,nick,b.level,b.job,now,now);
   }
   await run(env,"UPDATE guild_apps SET status='withdrawn',updated_at=? WHERE guild_id=? AND user_id=? AND status='pending'",now,g.id,user);
   await recount(env,g.id);
   return done();
  }
  case 'code':{
   if(!manage)return json({error:'forbidden'},headers,403);
   await run(env,'UPDATE guilds SET code=? WHERE id=?',code(),g.id);
   return done();
  }
  case 'add':{
   if(!manage)return json({error:'forbidden'},headers,403);
   if(!validateCharacter(b)||!Number.isInteger(b.rank)||b.rank<=me.rank||b.rank>4)return json({error:'bad'},headers,400);
   const count=await one(env,'SELECT COUNT(*) AS n FROM guild_members WHERE guild_id=?',g.id);
   if(count.n>=GUILD_LIMITS.members)return json({error:'full'},headers,409);
   try{await run(env,'INSERT INTO guild_members(id,guild_id,user_id,nick,level,job,rank,note,created_at,updated_at) VALUES(?,?,NULL,?,?,?,?,?,?,?)',crypto.randomUUID(),g.id,b.nick.trim(),b.level,b.job,b.rank,clean(b.note,120),now,now);}
   catch(e){if(/UNIQUE/i.test(String(e)))return json({error:'nickTaken'},headers,409);throw e;}
   await recount(env,g.id);
   return done(201);
  }
  case 'member':{
   if(!me)return json({error:'forbidden'},headers,403);
   if(typeof b.member!=='string')return json({error:'bad'},headers,400);
   const t=await one(env,'SELECT * FROM guild_members WHERE id=? AND guild_id=?',b.member,g.id);
   if(!t)return json({error:'changed'},headers,409);
   const self=t.id===me.id;
   if(!self&&!canEditMember(me.rank,t.rank))return json({error:'forbidden'},headers,403);
   if(!Number.isInteger(b.level)||b.level<1||b.level>200||!validateCharacter({nick:t.nick,level:b.level,job:b.job}))return json({error:'bad'},headers,400);
   let rank=t.rank;
   if(!self&&b.rank!==undefined){if(!Number.isInteger(b.rank)||b.rank<=me.rank||b.rank>4)return json({error:'bad'},headers,400);rank=b.rank;}
   const note=manage&&typeof b.note==='string'?clean(b.note,120):t.note;
   await run(env,'UPDATE guild_members SET level=?,job=?,rank=?,note=?,updated_at=? WHERE id=?',b.level,b.job,rank,note,now,t.id);
   return done();
  }
  case 'remove':{
   if(!me)return json({error:'forbidden'},headers,403);
   if(typeof b.member!=='string')return json({error:'bad'},headers,400);
   const t=await one(env,'SELECT * FROM guild_members WHERE id=? AND guild_id=?',b.member,g.id);
   if(!t)return json({error:'changed'},headers,409);
   const self=t.id===me.id;
   if(self&&master)return json({error:'master'},headers,409);
   if(!self&&!canEditMember(me.rank,t.rank))return json({error:'forbidden'},headers,403);
   await run(env,'DELETE FROM guild_members WHERE id=?',t.id);
   await recount(env,g.id);
   return self?json({ok:true,left:true},headers):done();
  }
  case 'transfer':{
   if(!master)return json({error:'forbidden'},headers,403);
   const t=typeof b.member==='string'&&await one(env,'SELECT * FROM guild_members WHERE id=? AND guild_id=?',b.member,g.id);
   if(!t||t.id===me.id)return json({error:'bad'},headers,400);
   if(!t.user_id)return json({error:'unlinked'},headers,409);
   const owned=await one(env,"SELECT COUNT(*) AS n FROM guilds WHERE owner=? AND status='active'",t.user_id);
   if(owned.n>=GUILD_LIMITS.ownedPerUser)return json({error:'limit'},headers,409);
   await run(env,'UPDATE guild_members SET rank=1,updated_at=? WHERE id=?',now,me.id);
   await run(env,'UPDATE guild_members SET rank=0,updated_at=? WHERE id=?',now,t.id);
   await run(env,'UPDATE guilds SET owner=?,updated_at=? WHERE id=?',t.user_id,now,g.id);
   return done();
  }
  case 'post':{
   if(!manage)return json({error:'forbidden'},headers,403);
   if(!validatePost(b,now))return json({error:'bad'},headers,400);
   const id=crypto.randomUUID(),title=clean(b.title,60),body=clean(b.body,1000),place=b.kind==='event'?clean(b.place,60):'',startsAt=b.kind==='event'?b.startsAt:0;
   await run(env,'INSERT INTO guild_posts(id,guild_id,author,kind,title,body,place,starts_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)',id,g.id,me.nick,b.kind,title,body,place,startsAt,now);
   // Keep the board short: the oldest posts beyond the cap go.
   await run(env,`DELETE FROM guild_posts WHERE guild_id=? AND id NOT IN (SELECT id FROM guild_posts WHERE guild_id=? ORDER BY created_at DESC LIMIT ?)`,g.id,g.id,GUILD_LIMITS.posts);
   if(b.discord!==false)hook=await guildWebhook(g.webhook,guildMessage(g,b.kind,{title,body,place,startsAt},g.language==='en'?'en':'ko'));
   return done(201);
  }
  case 'unpost':{
   if(!manage)return json({error:'forbidden'},headers,403);
   await run(env,'DELETE FROM guild_posts WHERE id=? AND guild_id=?',String(b.post||''),g.id);
   return done();
  }
  case 'kill':{
   if(!me)return json({error:'forbidden'},headers,403);
   if(!validateKill(b,now))return json({error:'bad'},headers,400);
   await run(env,'INSERT INTO guild_kills(id,guild_id,member_id,author,boss,channel,killed_at,created_at) VALUES(?,?,?,?,?,?,?,?)',crypto.randomUUID(),g.id,me.id,me.nick,b.boss,b.channel,b.killedAt,now);
   await run(env,'DELETE FROM guild_kills WHERE guild_id=? AND id NOT IN (SELECT id FROM guild_kills WHERE guild_id=? ORDER BY killed_at DESC LIMIT 60)',g.id,g.id);
   return done(201);
  }
  case 'unkill':{
   if(!me)return json({error:'forbidden'},headers,403);
   const k=await one(env,'SELECT * FROM guild_kills WHERE id=? AND guild_id=?',String(b.kill||''),g.id);
   if(!k)return json({error:'changed'},headers,409);
   if(k.member_id!==me.id&&!manage)return json({error:'forbidden'},headers,403);
   await run(env,'DELETE FROM guild_kills WHERE id=?',k.id);
   return done();
  }
  case 'rsvp':{
   if(!me)return json({error:'forbidden'},headers,403);
   if(!['yes','maybe','no'].includes(b.answer)||typeof b.post!=='string')return json({error:'bad'},headers,400);
   const p=await one(env,"SELECT id FROM guild_posts WHERE id=? AND guild_id=? AND kind='event'",b.post,g.id);
   if(!p)return json({error:'changed'},headers,409);
   await run(env,'INSERT INTO guild_rsvps(post_id,member_id,answer,updated_at) VALUES(?,?,?,?) ON CONFLICT(post_id,member_id) DO UPDATE SET answer=excluded.answer,updated_at=excluded.updated_at',p.id,me.id,b.answer,now);
   return done();
  }
 }
 return json({error:'bad'},headers,400);
}

// Daily cleanup: finished events and decided applications fade after 30 days; closed guilds go after 30 days.
export async function pruneGuilds(env){
 await ensureGuildTables(env);
 const cut=Date.now()-30*864e5;
 await run(env,"DELETE FROM guild_posts WHERE kind='event' AND starts_at<?",cut);
 await run(env,"DELETE FROM guild_apps WHERE status!='pending' AND updated_at<?",cut);
 await run(env,"DELETE FROM guilds WHERE status='closed' AND updated_at<?",cut);
 await run(env,'DELETE FROM guild_kills WHERE killed_at<?',Date.now()-3*864e5);
}
export {rankName};
