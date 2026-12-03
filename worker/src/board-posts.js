// New guilds and parties made on the site are announced in the GMS Hub Discord (owner 2026-12-03: "그거랑 파티관련된것도
// 디코에추가"): #길드원-모집-guilds and #파티-구함-party. Short cards (owner rule: 3–4 lines, one link), posted by the bot.
import {focusName,discordSafe} from '../../assets/guild-model.js';
import {partyType,jobName} from '../../assets/party-model.js';

async function post(env,channel,embed){
 if(!env.DISCORD_BOT_TOKEN||!channel)return null;
 try{
  const r=await fetch(`https://discord.com/api/v10/channels/${channel}/messages`,{method:'POST',headers:{Authorization:`Bot ${env.DISCORD_BOT_TOKEN}`,'Content-Type':'application/json'},
   body:JSON.stringify({embeds:[embed],allowed_mentions:{parse:[]}}),signal:AbortSignal.timeout(5000)});
  return r.ok;
 }catch{return false;}
}
const world=w=>w==='windia'?'Windia':'Zenith';

export function guildCard(g){
 const ko=g.language!=='en',url=`https://gms-hub.com/${ko?'ko':'en'}/guild/?g=${encodeURIComponent(g.id)}&utm_source=discord&utm_medium=board`;
 const focus=String(g.focus||'').split(',').filter(Boolean).map(f=>focusName(f,ko)).join(' · ');
 return {
  title:`🛡️ ${ko?'길드원 모집':'Guild recruiting'} · ${discordSafe(g.name).slice(0,40)}`,url,color:0x1d3557,
  description:[`**${world(g.world)}** · ${focus} · ${ko?`${g.min_level}레벨부터`:`Lv ${g.min_level}+`}${g.hours?` · ${discordSafe(g.hours)}`:''}`,
   discordSafe(g.intro).slice(0,140),`[${ko?'가입 신청하기 →':'Apply on GMS Hub →'}](${url})`].filter(Boolean).join('\n')
 };
}
export function partyCard(p){
 const ko=p.language!=='en',t=partyType(p.category),url=`https://gms-hub.com/${ko?'ko':'en'}/party/?party=${encodeURIComponent(p.id)}&utm_source=discord&utm_medium=board`;
 const start=p.starts_at<=Date.now()+60000?(ko?'지금 출발':'starting now'):`<t:${Math.floor(p.starts_at/1000)}:R>`;
 return {
  title:`🤝 ${ko?t?.ko:t?.en} · ${discordSafe(p.title).slice(0,60)}`,url,color:parseInt(String(t?.color||'#398b75').slice(1),16),
  description:[`**${world(p.world)}**${p.channel?` · CH ${p.channel}`:''} · ${discordSafe(p.place)} · ${start}`,
   `Lv. ${p.min_level}–${p.max_level} · ${jobName(p.wanted,ko)} · ${ko?`${p.capacity-1}자리`:`${p.capacity-1} spots`}`,
   `[${ko?'참여 신청하기 →':'Request to join →'}](${url})`].join('\n')
 };
}
export const announceGuild=(env,g)=>post(env,env.DISCORD_GUILD_CHANNEL,guildCard(g));
export const announceParty=(env,p)=>post(env,env.DISCORD_PARTY_CHANNEL,partyCard(p));
