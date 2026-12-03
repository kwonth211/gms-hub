import {readSession} from './account.js';
import {announceParty} from './board-posts.js';
import {validateParty,validateCharacter,partyType,jobName} from '../../assets/party-model.js';

const json=(data,cors,status=200)=>Response.json(data,{status,headers:{...cors,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const one=(env,sql,...v)=>env.DB.prepare(sql).bind(...v).first();
const run=(env,sql,...v)=>env.DB.prepare(sql).bind(...v).run();
const rows=async(env,sql,...v)=>(await env.DB.prepare(sql).bind(...v).all()).results||[];
const safe=s=>String(s).replace(/[`*_~|\\<>@\r\n]/g,' ').slice(0,280);
export async function partyDm(env,user,text) {
  if(!env.DISCORD_BOT_TOKEN)return false;
  const call=async(path,body)=>{
    try {const r=await fetch('https://discord.com/api/v10'+path,{method:'POST',headers:{Authorization:`Bot ${env.DISCORD_BOT_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});return r.ok?await r.json():null;}catch{return null;}
  };
  const ch=await call('/users/@me/channels',{recipient_id:user});
  return !!ch?.id && !!await call(`/channels/${ch.id}/messages`,{content:text,allowed_mentions:{parse:[]},flags:4});
}
export function partyMessage(p,kind,nick,lang='ko') {
  const ko=lang==='ko';
  const labels=ko?{join:'새 참여 신청',accepted:'파티 참여가 수락됐어요',declined:'파티 참여 신청 결과: 거절',left:'파티원이 신청을 취소하거나 나갔어요',closed:'파티 모집이 마감됐어요'}:{join:'New party request',accepted:'Your party request was accepted',declined:'Your party request was declined',left:'A player withdrew or left the party',closed:'Party recruitment closed'};
  return `🤝 **${labels[kind]}**\n${safe(p.title)} · ${p.world==='windia'?'Windia':'Zenith'}\n${safe(nick)} · ${safe(p.place)}${p.channel?` · CH ${p.channel}`:''}${kind==='accepted'?`\n${ko?'게임에서 파티장에게 귓속말해 초대를 받으세요:':'Whisper the leader in game for an invitation:'} ${safe(p.nick)}`:''}\nhttps://gms-hub.com/${ko?'ko':'en'}/party/?party=${encodeURIComponent(p.id)}`;
}
async function present(env,p,user,supplied) {
  const members=supplied||await rows(env,'SELECT * FROM party_members WHERE party_id=? ORDER BY created_at',p.id);
  const owner=p.owner===user;
  const mine=members.find(m=>m.user_id===user);
  return {id:p.id,category:p.category,world:p.world,title:p.title,place:p.place,note:p.note,language:p.language,
    nick:p.nick,level:p.level,job:p.job,wanted:p.wanted,minLevel:p.min_level,maxLevel:p.max_level,capacity:p.capacity,
    channel:p.channel,startsAt:p.starts_at,expiresAt:p.expires_at,status:p.status==='open'&&p.expires_at<=Date.now()?'expired':p.status,
    createdAt:p.created_at,owner,mine:mine?.status||null,
    count:1+members.filter(m=>m.status==='accepted').length,
    members:members.filter(m=>owner||m.status==='accepted'||m.user_id===user).map(m=>({id:m.id,nick:m.nick,level:m.level,job:m.job,status:m.status,self:m.user_id===user}))};
}
export async function handleParties(req,env,cors={}) {
  const headers={...cors,'Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
  if(req.method==='OPTIONS')return new Response(null,{headers});
  const url=new URL(req.url),s=await readSession(env.DISCORD_CLIENT_SECRET,(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,''));
  if(req.headers.has('Authorization')&&!s)return json({error:'login'},headers,401);
  if(req.method==='GET') {
    const id=url.searchParams.get('party'),mine=url.searchParams.get('mine')==='1';
    if(mine&&!s)return json({error:'login'},headers,401);
    let list;
    if(id) {const p=await one(env,'SELECT * FROM parties WHERE id=?',id);if(!p)return json({error:'missing'},headers,404);list=[p];}
    else if(mine) list=await rows(env,`SELECT p.* FROM parties p WHERE p.created_at>? AND (p.owner=? OR EXISTS(SELECT 1 FROM party_members m WHERE m.party_id=p.id AND m.user_id=?)) ORDER BY p.created_at DESC LIMIT 50`,Date.now()-7*864e5,s.u,s.u);
    else {
      const where=["p.status='open'",'p.expires_at>?'],args=[Date.now()];
      if(['windia','zenith'].includes(url.searchParams.get('world'))){where.push('p.world=?');args.push(url.searchParams.get('world'));}
      if(partyType(url.searchParams.get('category'))){where.push('p.category=?');args.push(url.searchParams.get('category'));}
      list=await rows(env,`SELECT p.* FROM parties p WHERE ${where.join(' AND ')} ORDER BY p.created_at DESC LIMIT 100`,...args);
    }
    const all=list.length?await rows(env,`SELECT * FROM party_members WHERE party_id IN (${list.map(()=>'?').join(',')}) ORDER BY created_at`,...list.map(p=>p.id)):[];
    return json({parties:await Promise.all(list.map(p=>present(env,p,s?.u,all.filter(m=>m.party_id===p.id)))),limit:100},headers);
  }
  if(req.method!=='POST')return json({error:'method'},headers,405);
  if(!s)return json({error:'login'},headers,401);
  let b;try{const text=await req.text();if(text.length>3500)return json({error:'large'},headers,413);b=JSON.parse(text);}catch{return json({error:'bad'},headers,400);}
  if(!b||typeof b!=='object')return json({error:'bad'},headers,400);
  const now=Date.now();
  if(b.action==='create') {
    if(!validateParty(b,now))return json({error:'bad'},headers,400);
    const id=crypto.randomUUID();
    const r=await run(env,`INSERT INTO parties(id,owner,category,world,title,place,note,language,nick,level,job,wanted,min_level,max_level,capacity,channel,starts_at,expires_at,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM parties WHERE owner=? AND status='open' AND expires_at>?)<3`,
      id,s.u,b.category,b.world,b.title.trim(),b.place.trim(),b.note.trim(),b.language,b.nick.trim(),b.level,b.job,b.wanted,b.minLevel,b.maxLevel,b.capacity,b.channel,b.startsAt,b.startsAt+b.duration*3600000,now,now,s.u,now);
    if(!r.meta.changes)return json({error:'limit'},headers,409);
    const p=await one(env,'SELECT * FROM parties WHERE id=?',id);
    await announceParty(env,p);
    return json({ok:true,party:await present(env,p,s.u)},headers,201);
  }
  if(typeof b.party!=='string'||b.party.length>60)return json({error:'bad'},headers,400);
  const p=await one(env,'SELECT * FROM parties WHERE id=?',b.party);
  if(!p)return json({error:'missing'},headers,404);
  const active=p.status==='open'&&p.expires_at>now;
  let dm=null;
  if(b.action==='edit') {
    if(p.owner!==s.u)return json({error:'forbidden'},headers,403);
    if(!active)return json({error:'closed'},headers,409);
    if(!validateParty(b,now)||b.world!==p.world||b.category!==p.category||b.startsAt+b.duration*3600000>p.created_at+30*3600000)return json({error:'bad'},headers,400);
    const r=await run(env,`UPDATE parties SET title=?,place=?,note=?,language=?,nick=?,level=?,job=?,wanted=?,min_level=?,max_level=?,capacity=?,channel=?,starts_at=?,expires_at=?,updated_at=?
      WHERE id=? AND owner=? AND status='open' AND expires_at>? AND (SELECT COUNT(*) FROM party_members WHERE party_id=? AND status='accepted')<?`,b.title.trim(),b.place.trim(),b.note.trim(),b.language,b.nick.trim(),b.level,b.job,b.wanted,b.minLevel,b.maxLevel,b.capacity,b.channel,b.startsAt,b.startsAt+b.duration*3600000,now,p.id,s.u,now,p.id,b.capacity);
    if(!r.meta.changes)return json({error:'full'},headers,409);
  } else if(b.action==='join') {
    if(p.owner===s.u)return json({error:'owner'},headers,409);
    if(!active)return json({error:'closed'},headers,409);
    if(!validateCharacter(b)||!['ko','en'].includes(b.lang))return json({error:'bad'},headers,400);
    if(b.level<p.min_level||b.level>p.max_level||(p.wanted!=='any'&&b.job!==p.wanted))return json({error:'requirements'},headers,409);
    const prior=await one(env,'SELECT id FROM party_members WHERE party_id=? AND user_id=?',p.id,s.u);
    if(prior)return json({error:'duplicate'},headers,409);
    const r=await run(env,`INSERT OR IGNORE INTO party_members(id,party_id,user_id,nick,level,job,language,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM parties WHERE id=? AND status='open' AND expires_at>?)
      AND (SELECT COUNT(*) FROM party_members WHERE party_id=? AND status='accepted')<?
      AND (SELECT COUNT(*) FROM party_members WHERE party_id=? AND status='pending')<20
      AND (SELECT COUNT(*) FROM party_members m JOIN parties p ON p.id=m.party_id WHERE m.user_id=? AND m.status='pending' AND p.status='open' AND p.expires_at>?)<5`,
      crypto.randomUUID(),p.id,s.u,b.nick.trim(),b.level,b.job,b.lang,now,now,p.id,now,p.id,p.capacity-1,p.id,s.u,now);
    if(!r.meta.changes)return json({error:'unavailable'},headers,409);
    dm=await partyDm(env,p.owner,partyMessage(p,'join',b.nick,p.language==='en'?'en':'ko'));
  } else if(b.action==='accept'||b.action==='decline') {
    if(p.owner!==s.u)return json({error:'forbidden'},headers,403);
    if(!active)return json({error:'closed'},headers,409);
    if(typeof b.member!=='string')return json({error:'bad'},headers,400);
    const m=await one(env,'SELECT * FROM party_members WHERE id=? AND party_id=?',b.member,p.id);
    if(!m||m.status!=='pending')return json({error:'changed'},headers,409);
    const status=b.action==='accept'?'accepted':'declined';
    try {
      const r=await run(env,"UPDATE party_members SET status=?,updated_at=? WHERE id=? AND party_id=? AND status='pending' AND EXISTS(SELECT 1 FROM parties WHERE id=? AND status='open' AND expires_at>?)",status,now,m.id,p.id,p.id,now);
      if(!r.meta.changes)return json({error:'changed'},headers,409);
    }catch(e){if(String(e).includes('party_unavailable'))return json({error:'full'},headers,409);throw e;}
    dm=await partyDm(env,m.user_id,partyMessage(p,status,m.nick,m.language));
  } else if(b.action==='leave') {
    const m=await one(env,"SELECT * FROM party_members WHERE party_id=? AND user_id=? AND status IN ('pending','accepted')",p.id,s.u);
    if(!m)return json({error:'changed'},headers,409);
    const r=await run(env,"UPDATE party_members SET status='left',updated_at=? WHERE id=? AND status IN ('pending','accepted')",now,m.id);
    if(!r.meta.changes)return json({error:'changed'},headers,409);
    if(active)dm=await partyDm(env,p.owner,partyMessage(p,'left',m.nick,p.language==='en'?'en':'ko'));
  } else if(b.action==='close') {
    if(p.owner!==s.u)return json({error:'forbidden'},headers,403);
    await run(env,"UPDATE parties SET status='closed',updated_at=? WHERE id=? AND owner=?",now,p.id,s.u);
  } else return json({error:'bad'},headers,400);
  return json({ok:true,dm,party:await present(env,await one(env,'SELECT * FROM parties WHERE id=?',p.id),s.u)},headers);
}
export async function pruneParties(env) {
  await run(env,"UPDATE parties SET status='expired' WHERE status='open' AND expires_at<=?",Date.now());
  await run(env,'DELETE FROM party_members WHERE party_id IN (SELECT id FROM parties WHERE expires_at<?)',Date.now()-7*864e5);
  await run(env,'DELETE FROM parties WHERE expires_at<?',Date.now()-7*864e5);
}
