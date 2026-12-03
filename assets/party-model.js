export const PARTY_TYPES = [
  {id:'kpq', ko:'파티퀘스트', en:'Party quests', subKo:'커닝 파퀘 · 함께 클리어', subEn:'Kerning PQ · clear together', image:'/assets/maps/10003010.webp', sprite:'/assets/monsters/32.gif', color:'#7274d9', size:4},
  {id:'hunt', ko:'사냥 파티', en:'Training', subKo:'사냥터 · 자리와 역할 맞추기', subEn:'Find your spot and your role', image:'/assets/maps/10005060.webp', sprite:'/assets/monsters/45.gif', color:'#398b75', size:6},
  {id:'boss', ko:'보스 파티', en:'Bosses', subKo:'머쉬맘 · 필드 보스', subEn:'Mushmom · field bosses', image:'/assets/maps/10001103.webp', sprite:'/assets/monsters/700000.gif', color:'#be7549', size:6},
  {id:'quest', ko:'퀘스트 동행', en:'Quest companions', subKo:'재료 모으기 · 연계 퀘스트', subEn:'Materials · quest chains', image:'/assets/maps/10000021.webp', sprite:'/assets/monsters/22.gif', color:'#527fae', size:6},
  // 2026-12-03: "자리 팝니다 / 대타 구해요" and "R>1 @ Decayed Tunnel, top left" posts fill every LFG channel.
  {id:'spot', ko:'자리 양도·대타', en:'Spot hand-off', subKo:'사냥 자리 넘기기 · 대타 구하기', subEn:'Hand over a spot · find a stand-in', image:'/assets/maps/10005090.webp', sprite:'/assets/monsters/38.gif', color:'#8a6bbf', size:6}
];
export const PARTY_JOBS = ['any','warrior','mage','archer','thief'];
export const jobName = (id,ko=true) => ({any:ko?'직업 무관':'Any class',warrior:ko?'전사':'Warrior',mage:ko?'마법사':'Magician',archer:ko?'궁수':'Bowman',thief:ko?'도적':'Thief'})[id] || id;
export const partyType = id => PARTY_TYPES.find(x=>x.id===id);
export function selectParties(parties,{category='',world='',language='',search='',level='',job='',available=false,sort='soon'}={},now=Date.now()) {
  const query=search.trim().toLocaleLowerCase(),lv=Number(level);
  return parties.filter(p=>(!category||p.category===category)&&(!world||p.world===world)&&
    (!language||p.language===language||p.language==='any')&&
    (!query||[p.title,p.place,p.nick].some(v=>v.toLocaleLowerCase().includes(query)))&&
    (!level||(lv>=p.minLevel&&lv<=p.maxLevel))&&(!job||p.wanted==='any'||p.wanted===job)&&
    (!available||(p.status==='open'&&p.expiresAt>now&&p.count<p.capacity)))
    .sort((a,b)=>sort==='latest'?b.createdAt-a.createdAt:
      Math.max(a.startsAt,now)-Math.max(b.startsAt,now)||b.createdAt-a.createdAt);
}
export function partyStartLabel(startsAt,{ko=true,now=Date.now(),timeZone}={}) {
  if(startsAt<=now)return ko?'지금 출발':'Starting now';
  const minutes=Math.ceil((startsAt-now)/60000),hours=Math.floor(minutes/60),rest=minutes%60;
  const relative=ko?(hours?`${hours}시간${rest?` ${rest}분`:''} 뒤`:`${minutes}분 뒤`):
    (hours?`In ${hours}h${rest?` ${rest}m`:''}`:`In ${minutes}m`);
  const absolute=new Date(startsAt).toLocaleString(ko?'ko-KR':'en-US',{
    month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZoneName:'short',...(timeZone?{timeZone}:{})});
  return `${relative} · ${absolute}`;
}
export function partyPreset(category,ko=true) {
  return ({
    kpq:{title:ko?'커닝 파퀘, 처음 오셔도 괜찮아요':'Kerning PQ · beginners welcome',place:ko?'커닝시티 라케리스 앞':'Kerning City · next to Lakelis',note:ko?'처음 하는 분도 함께해요. 단계마다 설명하고 출발해요.':'First runs welcome. We will explain each stage before starting.'},
    hunt:{title:ko?'함께 사냥하실 분 구해요':'Looking for training partners',place:'',note:ko?'사냥할 자리와 역할은 모인 뒤 나눠요.':'We will split spots and roles when everyone arrives.'},
    boss:{title:ko?'필드 보스 같이 잡으실 분':'Field boss party',place:'',note:ko?'만날 채널과 보스 위치를 확인하고 모여요.':'Meet at the listed channel and boss location.'},
    quest:{title:ko?'퀘스트 재료 같이 모아요':'Gather quest materials together',place:'',note:ko?'필요한 재료와 수량을 알려 주세요.':'Let us know which materials you need and how many.'},
    spot:{title:ko?'사냥 자리 넘겨요 · 대타 구해요':'Spot open · stand-in wanted',place:'',note:ko?'맡을 자리(위층·왼쪽·청소 등)와 시간을 적어 주세요.':'Say which spot (top, left, cleaner) and for how long.'}
  })[category];
}
export function partyShareText(p,{ko=true,url,now=Date.now(),timeZone}={}) {
  // Copyable Discord text must not turn player input into pings or formatting.
  const safe=v=>String(v??'').replace(/@/g,'＠').replace(/[<>`*_~|\\]/g,'').replace(/[\r\n]+/g,' ');
  const t=partyType(p.category),world=p.world==='windia'?'Windia':'Zenith';
  return [
    `[GMS Hub · ${ko?t.ko:t.en}] ${safe(p.title)}`,
    `${world}${p.channel?` · CH ${p.channel}`:''} · ${safe(p.place)}`,
    `Lv. ${p.minLevel}–${p.maxLevel} · ${jobName(p.wanted,ko)} · ${p.count}/${p.capacity} · ${ko?`남은 자리 ${Math.max(0,p.capacity-p.count)}명`:`${Math.max(0,p.capacity-p.count)} spots open`}`,
    partyStartLabel(p.startsAt,{ko,now,timeZone}),
    ko?'링크에서 참여 신청 → 파티장 수락 후 합류':'Request to join via the link → join after the leader accepts',url
  ].join('\n');
}
export const escapeParty = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const plain = (s,max,min=0) => typeof s==='string' && s.trim().length>=min && s.trim().length<=max && !/[\u0000-\u001f\u007f<>]/.test(s);
export function validateCharacter(b) {
  return plain(b?.nick,20,2) && /^[\p{L}\p{N}_-]+$/u.test(b.nick.trim()) && Number.isInteger(b.level) && b.level>=1 && b.level<=100 && PARTY_JOBS.slice(1).includes(b.job);
}
export function validateParty(b,now=Date.now()) {
  const type=partyType(b?.category);
  return !!type && validateCharacter(b) && plain(b.title,60,3) && plain(b.place,60,2) && typeof b.note==='string' && plain(b.note.replace(/[\r\n]/g,' '),280) &&
    ['windia','zenith'].includes(b.world) && ['ko','en','any'].includes(b.language) && PARTY_JOBS.includes(b.wanted) &&
    Number.isInteger(b.minLevel) && b.minLevel>=1 && Number.isInteger(b.maxLevel) && b.maxLevel<=100 && b.minLevel<=b.maxLevel &&
    b.level>=b.minLevel && b.level<=b.maxLevel && Number.isInteger(b.capacity) && b.capacity>=2 && b.capacity<=type.size &&
    Number.isInteger(b.channel) && b.channel>=0 && b.channel<=40 && [2,4,6].includes(b.duration) &&
    Number.isSafeInteger(b.startsAt) && b.startsAt>=now-60000 && b.startsAt<=now+864e5 &&
    (b.category!=='kpq' || (b.minLevel>=21 && b.level>=21));
}
