export const PARTY_TYPES = [
  {id:'kpq', ko:'파티퀘스트', en:'Party quests', subKo:'커닝 파퀘 · 함께 클리어', subEn:'Kerning PQ · clear together', image:'/assets/maps/10003010.webp', sprite:'/assets/monsters/32.gif', color:'#7274d9', size:4},
  {id:'hunt', ko:'사냥 파티', en:'Training', subKo:'사냥터 · 자리와 역할 맞추기', subEn:'Find your spot and your role', image:'/assets/maps/10005060.webp', sprite:'/assets/monsters/45.gif', color:'#398b75', size:6},
  {id:'boss', ko:'보스 파티', en:'Bosses', subKo:'머쉬맘 · 필드 보스', subEn:'Mushmom · field bosses', image:'/assets/maps/10001103.webp', sprite:'/assets/monsters/700000.gif', color:'#be7549', size:6},
  {id:'quest', ko:'퀘스트 동행', en:'Quest companions', subKo:'재료 모으기 · 연계 퀘스트', subEn:'Materials · quest chains', image:'/assets/maps/10000021.webp', sprite:'/assets/monsters/22.gif', color:'#527fae', size:6}
];
export const PARTY_JOBS = ['any','warrior','mage','archer','thief'];
export const jobName = (id,ko=true) => ({any:ko?'직업 무관':'Any class',warrior:ko?'전사':'Warrior',mage:ko?'마법사':'Magician',archer:ko?'궁수':'Bowman',thief:ko?'도적':'Thief'})[id] || id;
export const partyType = id => PARTY_TYPES.find(x=>x.id===id);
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
