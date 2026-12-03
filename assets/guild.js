import {GUILD_FOCUS,GUILD_RANKS,GUILD_JOBS,GUILD_LIMITS,GUILD_BOSSES,rankName,focusName,regionName,styleName,bossName,guildJobName,canManage,canEditMember,validateGuild,validateApplication,validateCharacter,validatePost,validateKill,selectGuilds,escapeGuild as esc,guildShareText} from './guild-model.js';
const root=document.querySelector('[data-guild]');
if(root){
 const ko=document.documentElement.lang==='ko',tr=(a,b)=>ko?a:b,lang=ko?'ko':'en';
 const $=s=>root.querySelector(s),api=document.body.dataset.priceApi;
 const list=$('[data-list]'),status=$('[data-status]'),board=$('[data-board]'),view=$('[data-view]');
 const compose=$('[data-compose]'),form=$('[data-guild-form]'),applyBox=$('[data-apply]'),applyForm=$('[data-apply-form]'),linkBox=$('[data-link]'),linkForm=$('[data-link-form]');
 let guilds=[],mine=false,current=null,editing=null,busy=false,seq=0,tab='info';
 const token=()=>{try{return JSON.parse(localStorage.getItem('gms-account')||'null')?.token||'';}catch{return '';}};
 const track=(event,data={})=>globalThis.track?.('guild_'+event,data);
 const errors={login:tr('다시 디스코드로 로그인해 주세요.','Please log in with Discord again.'),bad:tr('입력한 내용을 확인해 주세요. 길드 이름은 2~12자 글자·숫자, 닉네임은 글자·숫자·밑줄·하이픈만 써요.','Check your fields. Guild names are 2–12 letters or numbers; names use letters, numbers, _ and -.'),name:tr('이 월드에 같은 이름의 길드가 이미 있어요.','A guild with that name already exists in this world.'),limit:tr('길드는 한 사람이 2개까지 만들 수 있어요.','You can run up to 2 guilds.'),requirements:tr('가입 레벨보다 낮아요.','Your level is below this guild\'s minimum.'),duplicate:tr('이미 신청했어요. 답을 기다려 주세요.','You already applied. Wait for an answer.'),unavailable:tr('답을 기다리는 신청은 5개까지예요.','You can have 5 pending applications.'),busy:tr('이 길드에 대기 중인 신청이 너무 많아요. 나중에 다시 신청해 주세요.','This guild has too many pending applications. Try again later.'),notRecruiting:tr('지금은 모집하지 않는 길드예요.','This guild is not recruiting right now.'),member:tr('이미 이 길드의 길드원이에요.','You are already in this guild.'),changed:tr('다른 곳에서 바뀌었어요. 새로고침해 주세요.','This changed elsewhere. Refresh.'),forbidden:tr('마스터·부마스터만 할 수 있어요.','Only the master or an officer can do that.'),missing:tr('이 길드를 찾을 수 없어요.','This guild could not be found.'),closed:tr('해산한 길드예요.','This guild was disbanded.'),code:tr('연결 코드가 맞지 않아요. 길드 채팅의 최신 코드를 넣어 주세요.','That link code is wrong. Use the latest one from guild chat.'),nickTaken:tr('그 닉네임은 이미 다른 디스코드 계정과 연결돼 있어요.','That name is already linked to another Discord account.'),full:tr(`길드원은 ${GUILD_LIMITS.members}명까지예요.`,`Guilds hold up to ${GUILD_LIMITS.members} members.`),master:tr('마스터는 먼저 다른 길드원에게 마스터를 넘겨야 나갈 수 있어요.','Hand the master rank to someone else before leaving.'),unlinked:tr('디스코드로 연결된 길드원에게만 마스터를 넘길 수 있어요.','You can only hand the master rank to a member linked with Discord.')};
 const errorText=e=>errors[e.message]||tr('연결하지 못했어요. 입력은 그대로 두었어요. 다시 시도해 주세요.','Could not connect. Your input is kept. Please try again.');
 async function request(query='',body){
  const t=token(),r=await fetch(api+'/guilds'+query,{method:body?'POST':'GET',headers:{...(t?{Authorization:'Bearer '+t}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});
  let d={};try{d=await r.json();}catch{}
  if(!r.ok)throw Error(d.error||'network');return d;
 }
 const loginUrl=(ret)=>{const u=new URL(root.dataset.login,location.origin);u.searchParams.set('ret',ret);return u.href;};
 const here=()=>location.pathname+location.search;
 const loginBtn=(label)=>`<a class="gd-btn gd-primary" href="${esc(loginUrl(here()))}">${label||tr('디스코드로 로그인','Log in with Discord')}</a>`;
 const world=w=>w==='windia'?'Windia':'Zenith';
 const languageName=v=>v==='ko'?'한국어':v==='en'?'English':tr('언어 무관','Any language');
 const when=t=>new Date(t).toLocaleString(ko?'ko-KR':'en-US',{month:'short',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit'});
 const ago=t=>{const m=Math.round((Date.now()-t)/60000);return m<60?tr(`${Math.max(1,m)}분 전`,`${Math.max(1,m)}m ago`):m<1440?tr(`${Math.round(m/60)}시간 전`,`${Math.round(m/60)}h ago`):tr(`${Math.round(m/1440)}일 전`,`${Math.round(m/1440)}d ago`);};
 const sprite=g=>GUILD_FOCUS.find(f=>f.id===g.focus[0])?.sprite||'/assets/monsters/22.gif';
 const setUrl=(params)=>{const u=new URL(location.href);for(const k of ['g','tab','mine','code','compose'])u.searchParams.delete(k);for(const [k,v] of Object.entries(params))if(v)u.searchParams.set(k,v);history.replaceState(null,'',u.pathname+u.search);};

 // ---------- board ----------
 function cards(){
  const filtered=selectGuilds(guilds,{world:$('[data-world]').value,language:$('[data-language]').value,focus:$('[data-focus]').value,search:$('[data-search]').value,level:$('[data-level]').value,recruiting:!mine&&$('[data-recruiting]').checked,region:$('[data-region]').value,style:$('[data-style]').value});
  $('[data-count]').textContent=String(filtered.length);
  if(!filtered.length){list.innerHTML=`<div class="gd-empty"><img src="/assets/hh/npc-113.png" alt="" width="40" height="60"><h3>${mine?tr('아직 들어간 길드가 없어요','You are not in a guild yet'):guilds.length?tr('이 조건으로 모집 중인 길드가 없어요','No guilds match these filters'):tr('첫 길드원 모집을 열어 주세요','Be the first guild to recruit here')}</h3><p>${mine?tr('모집 중인 길드에 신청하거나, 직접 길드를 만들어 보세요.','Apply to a recruiting guild or start your own.'):tr('직접 길드를 만들고 첫 길드원을 모아 보세요.','Start a guild and gather your first members.')}</p><button class="gd-btn gd-primary" data-create>${tr('길드 만들기','Create a guild')}</button>${mine?`<button class="gd-text-btn" data-all>${tr('모집 중인 길드 보기','See recruiting guilds')}</button>`:''}</div>`;return;}
  list.innerHTML=filtered.map(g=>`<article class="gd-card${g.recruiting?'':' is-off'}"><div class="gd-card-art"><img src="${sprite(g)}" alt="" loading="lazy"></div><div class="gd-card-main"><div class="gd-card-top"><span class="gd-world">${world(g.world)}</span><span class="gd-tag ${g.recruiting?'is-on':''}">${g.recruiting?tr('모집 중','Recruiting'):tr('모집 마감','Closed')}</span>${g.myRank!==undefined?`<span class="gd-tag is-me">${esc(rankName(g.myRank,ko))}</span>`:''}${g.pending?`<span class="gd-tag is-alert">${tr('새 신청','Applications')} ${g.pending}</span>`:''}</div><h3><button class="gd-card-title" data-open="${g.id}">${esc(g.name)}</button></h3><p class="gd-card-intro">${esc(g.intro)}</p><div class="gd-card-chips">${g.focus.map(f=>`<span>${esc(focusName(f,ko))}</span>`).join('')}${g.region?`<span class="gd-x">${esc(regionName(g.region,ko))}</span>`:''}${g.style?`<span class="gd-x">${esc(styleName(g.style,ko))}</span>`:''}${g.adult?'<span class="gd-x">18+</span>':''}</div><p class="gd-card-meta">${tr(`${g.minLevel}레벨부터`,`Lv ${g.minLevel}+`)} · ${languageName(g.language)}${g.hours?` · ${esc(g.hours)}`:''}</p></div><div class="gd-card-side"><b>${g.members}<small>/${GUILD_LIMITS.members}</small></b><span>${tr('길드원','members')}</span><button class="gd-btn gd-secondary" data-open="${g.id}">${g.myRank!==undefined?tr('길드 관리','Open'):tr('길드 보기','View')}</button></div></article>`).join('');
 }
 async function load(){
  const n=++seq;list.setAttribute('aria-busy','true');
  try{
   if(mine&&!token()){list.innerHTML=`<div class="gd-empty"><h3>${tr('디스코드로 로그인하세요','Log in with Discord')}</h3><p>${tr('로그인하면 내 길드와 보낸 신청이 여기에 나와요.','Your guilds and applications show here once you log in.')}</p>${loginBtn()}</div>`;$('[data-count]').textContent='0';return;}
   const q=new URLSearchParams();if(mine)q.set('mine','1');else if($('[data-world]').value)q.set('world',$('[data-world]').value);
   const d=await request('?'+q);if(n!==seq)return;
   guilds=d.guilds;cards();
   status.innerHTML=mine&&d.applications?.length?`<span>${tr('보낸 신청','Your applications')}: ${d.applications.map(a=>`<button class="gd-link" data-open="${a.guild}">${esc(a.name)}</button> (${({pending:tr('대기','pending'),accepted:tr('수락','accepted'),declined:tr('거절','declined'),withdrawn:tr('취소','withdrawn')})[a.status]})`).join(', ')}</span>`:'';
  }catch(e){if(n===seq){list.innerHTML=`<div class="gd-empty"><h3>${tr('길드 목록을 불러오지 못했어요','Could not load guilds')}</h3><p>${esc(errorText(e))}</p><button class="gd-btn gd-secondary" data-refresh>${tr('다시 불러오기','Try again')}</button></div>`;}}
  finally{if(n===seq)list.setAttribute('aria-busy','false');}
 }
 function showBoard(isMine){mine=isMine;current=null;root.classList.remove('is-view');view.hidden=true;view.innerHTML='';board.hidden=false;$('[data-board-title]').textContent=mine?tr('내 길드','My guilds'):tr('길드원 모집 중','Recruiting now');$('[data-recruiting]').closest('label').hidden=mine;setUrl(mine?{mine:'1'}:{});load();}

 // ---------- guild view ----------
 const TABS=g=>[['info',tr('소개','About')],...(g.me?[['board',tr('공지·일정','Board')]]:[]),['roster',`${tr('길드원','Members')} ${g.members}`],...(canManage(g.me?.rank)?[['apps',`${tr('가입 신청','Applications')}${g.apps?.length?` ${g.apps.length}`:''}`],['settings',tr('관리','Settings')]]:[])];
 function head(g){
  const r=g.me?.rank;
  const action=g.me?`<span class="gd-tag is-me">${tr('내 직급','My rank')}: ${esc(rankName(r,ko))}</span>`:
   !token()?(g.recruiting?loginBtn(tr('디스코드로 로그인하고 신청','Log in with Discord to apply')):''):
   g.application?.status==='pending'?`<span class="gd-tag">${tr('신청 보냄 · 답을 기다리는 중','Applied · waiting for an answer')}</span><button class="gd-btn gd-secondary" data-act="withdraw">${tr('신청 취소','Withdraw')}</button>`:
   g.recruiting?`<button class="gd-btn gd-primary" data-apply-open>${tr('가입 신청','Apply to join')}</button>`:`<span class="gd-tag">${tr('지금은 모집하지 않아요','Not recruiting right now')}</span>`;
  return `<button class="gd-text-btn gd-back" data-back>← ${mine?tr('내 길드','My guilds'):tr('길드 목록','All guilds')}</button>
<div class="gd-vhead"><div class="gd-vhead-art"><img src="${sprite(g)}" alt=""></div><div class="gd-vhead-main"><p class="gd-eyebrow">${world(g.world)} · ${languageName(g.language)}</p><h2 data-view-title tabindex="-1">${esc(g.name)}</h2><div class="gd-card-chips">${g.focus.map(f=>`<span>${esc(focusName(f,ko))}</span>`).join('')}${g.region?`<span class="gd-x">${esc(regionName(g.region,ko))}</span>`:''}${g.style?`<span class="gd-x">${esc(styleName(g.style,ko))}</span>`:''}${g.adult?'<span class="gd-x">18+</span>':''}</div><p class="gd-card-meta">${tr(`${g.minLevel}레벨부터`,`Lv ${g.minLevel}+`)} · ${tr('길드원','Members')} ${g.members}/${GUILD_LIMITS.members}${g.hours?` · ${esc(g.hours)}`:''}</p></div><div class="gd-vhead-actions">${action}${!g.me&&token()?`<button class="gd-text-btn" data-link-open>${tr('이미 이 길드원이에요','Already a member?')}</button>`:''}</div></div>
<nav class="gd-tabs" role="tablist">${TABS(g).map(([id,l])=>`<button role="tab" aria-selected="${tab===id}" data-tab="${id}">${l}</button>`).join('')}</nav>`;
 }
 function infoTab(g){
  return `<div class="gd-panel"><p class="gd-intro">${esc(g.intro).replace(/\n/g,'<br>')}</p>${g.me&&g.notice?`<div class="gd-notice"><b>${tr('길드 공지','Pinned notice')}</b><p>${esc(g.notice).replace(/\n/g,'<br>')}</p></div>`:''}
<dl class="gd-facts"><div><dt>${tr('월드','World')}</dt><dd>${world(g.world)}</dd></div><div><dt>${tr('가입 레벨','Minimum level')}</dt><dd>${g.minLevel}</dd></div><div><dt>${tr('주로 접속','Usual hours')}</dt><dd>${esc(g.hours||tr('정해지지 않음','Not set'))}</dd></div><div><dt>${tr('대화 언어','Language')}</dt><dd>${languageName(g.language)}</dd></div>${g.region?`<div><dt>${tr('지역','Region')}</dt><dd>${esc(regionName(g.region,ko))}</dd></div>`:''}${g.style?`<div><dt>${tr('분위기','Pace')}</dt><dd>${esc(styleName(g.style,ko))}${g.adult?' · 18+':''}</dd></div>`:''}</dl>
${g.discord?`<p><a class="gd-btn gd-secondary" href="${esc(g.discord)}" target="_blank" rel="noopener nofollow">${tr('길드 디스코드 들어가기','Join the guild Discord')}</a></p>`:''}
<div class="gd-share"><button class="gd-btn gd-secondary" data-share-text>${tr('디스코드용 모집문 복사','Copy post for Discord')}</button><button class="gd-btn gd-secondary" data-share>${tr('길드 링크 복사','Copy guild link')}</button></div>
${!g.me?`<p class="gd-hint">${tr('수락되면 디스코드 DM이 와요. 그다음 게임에서 마스터나 부마스터에게 귓속말하면 길드 초대를 받아요.','You get a Discord DM when accepted. Then whisper the master or an officer in game for the invite.')}</p>`:''}</div>`;
 }
 function boardTab(g){
  const manage=canManage(g.me?.rank),posts=g.posts||[];
  const events=posts.filter(p=>p.kind==='event'),notices=posts.filter(p=>p.kind==='notice');
  const rsvp=p=>{const r=p.rsvp;return `<div class="gd-rsvp" role="group" aria-label="${tr('참석 여부','Attendance')}">${[['yes',tr('참석','Going')],['maybe',tr('미정','Maybe')],['no',tr('불참','Can\'t')]].map(([a,l])=>`<button data-rsvp="${a}" data-post="${p.id}" aria-pressed="${r.mine===a}">${l} <b>${r[a].length}</b></button>`).join('')}</div>${r.yes.length?`<p class="gd-who">${tr('참석','Going')}: ${r.yes.map(esc).join(', ')}</p>`:''}`;};
  return `<div class="gd-panel">${manage?`<details class="gd-composer"><summary class="gd-btn gd-primary">${tr('공지·일정 올리기','New notice or event')}</summary><form class="gd-form" data-post-form><div class="gd-seg" role="radiogroup"><label><input type="radio" name="kind" value="event" checked><span>${tr('일정','Event')}</span></label><label><input type="radio" name="kind" value="notice"><span>${tr('공지','Notice')}</span></label></div><label>${tr('제목','Title')}<input name="title" required maxlength="60" placeholder="${tr('예: 토요일 킹 클랑','e.g. Saturday King Clang')}"></label><div class="gd-grid" data-event-only><label>${tr('시작','Starts')}<input name="start" type="datetime-local" required></label><label>${tr('장소','Place')}<input name="place" maxlength="60" placeholder="${tr('플로리나 비치 · 3채널','Florina Beach · CH 3')}"></label></div><label>${tr('내용','Details')}<textarea name="body" maxlength="1000" rows="3"></textarea></label><label class="gd-toggle"><input type="checkbox" name="discord" checked><span>${tr('길드 디스코드 채널에도 올리기','Also post to the guild Discord channel')}</span></label><p class="gd-error" data-post-error role="alert"></p><button class="gd-btn gd-primary" type="submit">${tr('올리기','Post')}</button></form></details>`:''}
${killLog(g)}<h3>${tr('다가오는 일정','Upcoming events')}</h3>${events.length?events.map(p=>`<article class="gd-post is-event"><div class="gd-date"><b>${new Date(p.startsAt).toLocaleDateString(ko?'ko-KR':'en-US',{month:'short',day:'numeric'})}</b><span>${new Date(p.startsAt).toLocaleTimeString(ko?'ko-KR':'en-US',{hour:'2-digit',minute:'2-digit'})}</span></div><div><h4>${esc(p.title)}</h4><p class="gd-card-meta">${when(p.startsAt)}${p.place?` · ${esc(p.place)}`:''} · ${esc(p.author)}</p>${p.body?`<p>${esc(p.body).replace(/\n/g,'<br>')}</p>`:''}${rsvp(p)}</div>${manage?`<button class="gd-text-btn" data-unpost="${p.id}">${tr('삭제','Delete')}</button>`:''}</article>`).join(''):`<p class="gd-hint">${tr('올라온 일정이 없어요.','No events yet.')}</p>`}
<h3>${tr('공지','Notices')}</h3>${notices.length?notices.map(p=>`<article class="gd-post"><div><h4>${esc(p.title)}</h4><p class="gd-card-meta">${esc(p.author)} · ${ago(p.createdAt)}</p>${p.body?`<p>${esc(p.body).replace(/\n/g,'<br>')}</p>`:''}</div>${manage?`<button class="gd-text-btn" data-unpost="${p.id}">${tr('삭제','Delete')}</button>`:''}</article>`).join(''):`<p class="gd-hint">${tr('올라온 공지가 없어요.','No notices yet.')}</p>`}</div>`;
 }
 function killLog(g){
  const kills=g.kills||[],manage=canManage(g.me?.rank);
  const mins=t=>Math.max(0,Math.round((Date.now()-t)/60000));
  const ago=t=>{const m=mins(t);return m<60?tr(`${m}분 전`,`${m}m ago`):tr(`${Math.floor(m/60)}시간 ${m%60}분 전`,`${Math.floor(m/60)}h ${m%60}m ago`);};
  return `<h3>${tr('보스 처치 기록','Boss kill log')}</h3><p class="gd-hint">${tr('잡은 보스와 채널을 남기면 길드원 모두가 다음 리젠을 같이 계산해요. 48시간 지난 기록은 사라져요.','Log a kill and the whole guild can time the next spawn. Entries older than 48 hours drop off.')}</p>
<form class="gd-killform" data-kill-form><label>${tr('보스','Boss')}<select name="boss">${GUILD_BOSSES.map(b=>`<option value="${b.id}">${esc(ko?b.ko:b.en)}</option>`).join('')}</select></label><label>${tr('채널','Channel')}<input name="channel" type="number" min="1" max="40" required inputmode="numeric" placeholder="1"></label><label>${tr('언제','When')}<select name="ago"><option value="0">${tr('방금','Just now')}</option>${[5,10,20,30,45,60,90,120,180].map(m=>`<option value="${m}">${tr(`${m}분 전`,`${m} min ago`)}</option>`).join('')}</select></label><button class="gd-btn gd-primary" type="submit">${tr('기록','Log it')}</button></form>
<div class="gd-kills">${kills.length?kills.map(k=>`<div class="gd-kill"><b>${esc(bossName(k.boss,ko))}</b><span>CH ${k.channel}</span><span class="gd-card-meta">${esc(k.author)} · ${new Date(k.killedAt).toLocaleTimeString(ko?'ko-KR':'en-US',{hour:'2-digit',minute:'2-digit'})}</span><span class="gd-ago">${ago(k.killedAt)}</span>${k.mine||manage?`<button class="gd-text-btn" data-unkill="${k.id}" aria-label="${tr('기록 지우기','Delete entry')}">×</button>`:''}</div>`).join(''):`<p class="gd-hint">${tr('아직 기록이 없어요.','Nothing logged yet.')}</p>`}</div>`;
 }
 function rosterTab(g){
  const r=g.me?.rank,manage=canManage(r);
  const rankOpts=(sel,min)=>GUILD_RANKS.filter(x=>x.id>min).map(x=>`<option value="${x.id}" ${x.id===sel?'selected':''}>${esc(ko?x.ko:x.en)}</option>`).join('');
  const jobOpts=sel=>GUILD_JOBS.map(j=>`<option value="${j}" ${j===sel?'selected':''}>${esc(guildJobName(j,ko))}</option>`).join('');
  const counts=GUILD_RANKS.map(x=>[x,g.roster.filter(m=>m.rank===x.id).length]).filter(([,n])=>n);
  return `<div class="gd-panel"><p class="gd-rank-sum">${counts.map(([x,n])=>`<span>${esc(ko?x.ko:x.en)} <b>${n}</b></span>`).join('')}</p>
<div class="gd-table-wrap"><table class="gd-table"><thead><tr><th>${tr('닉네임','Name')}</th><th>${tr('레벨','Lv')}</th><th>${tr('직업','Class')}</th><th>${tr('직급','Rank')}</th>${manage?`<th>${tr('메모','Note')}</th><th></th>`:''}</tr></thead><tbody>${g.roster.map(m=>{const edit=m.self||canEditMember(r,m.rank);return `<tr${m.self?' class="is-self"':''}><td><b>${esc(m.nick)}</b>${m.linked?' <span class="gd-dc" title="Discord">●</span>':''}</td>${edit?`<td><input class="gd-mini" type="number" min="1" max="200" value="${m.level}" data-m-level="${m.id}" aria-label="${tr('레벨','Level')}"></td><td><select class="gd-mini" data-m-job="${m.id}" aria-label="${tr('직업','Class')}">${jobOpts(m.job)}</select></td>`:`<td>${m.level}</td><td>${esc(guildJobName(m.job,ko))}</td>`}<td>${!m.self&&canEditMember(r,m.rank)?`<select class="gd-mini" data-m-rank="${m.id}" aria-label="${tr('직급','Rank')}">${rankOpts(m.rank,r)}</select>`:`<span class="gd-rank r${m.rank}">${esc(rankName(m.rank,ko))}</span>`}</td>${manage?`<td>${canEditMember(r,m.rank)||m.self?`<input class="gd-mini gd-note" maxlength="120" value="${esc(m.note||'')}" data-m-note="${m.id}" aria-label="${tr('메모','Note')}">`:esc(m.note||'')}</td>`:''}${manage?`<td class="gd-row-actions">${edit?`<button class="gd-text-btn" data-m-save="${m.id}">${tr('저장','Save')}</button>`:''}${!m.self&&canEditMember(r,m.rank)?`<button class="gd-text-btn is-danger" data-m-remove="${m.id}">${tr('내보내기','Remove')}</button>`:''}${r===0&&!m.self&&m.linked?`<button class="gd-text-btn" data-m-transfer="${m.id}">${tr('마스터 넘기기','Make master')}</button>`:''}</td>`:''}</tr>`;}).join('')}</tbody></table></div>
${g.me&&!manage?`<p class="gd-hint">${tr('내 레벨과 직업은 직접 고쳐서 저장하세요.','Update your own level and class here.')} <button class="gd-text-btn" data-m-save="${g.me.id}">${tr('저장','Save')}</button></p>`:''}
${manage?`<details class="gd-composer"><summary class="gd-btn gd-secondary">${tr('길드원 직접 추가','Add a member')}</summary><form class="gd-form" data-add-form><p class="gd-hint">${tr('디스코드를 안 쓰는 길드원도 명단에 올려요. 나중에 연결 코드로 들어오면 같은 닉네임 줄에 이어져요.','Add members who do not use Discord. If they later join with the link code, they take over the same row.')}</p><div class="gd-grid"><label>${tr('게임 닉네임','In-game name')}<input name="nick" required minlength="2" maxlength="12"></label><label>${tr('레벨','Level')}<input name="level" type="number" min="1" max="200" required></label><label>${tr('직업','Class')}<select name="job">${jobOpts('warrior')}</select></label><label>${tr('직급','Rank')}<select name="rank">${rankOpts(3,r)}</select></label></div><p class="gd-error" data-add-error role="alert"></p><button class="gd-btn gd-primary" type="submit">${tr('추가','Add')}</button></form></details>`:''}
${g.me&&r!==0?`<p><button class="gd-text-btn is-danger" data-leave>${tr('길드 나가기','Leave the guild')}</button></p>`:''}</div>`;
 }
 function appsTab(g){
  return `<div class="gd-panel">${g.apps.length?g.apps.map(a=>`<article class="gd-app"><div><h4>${esc(a.nick)} <small>Lv. ${a.level} · ${esc(guildJobName(a.job,ko))} · ${a.language==='ko'?'한국어':'English'}</small></h4>${a.message?`<p>${esc(a.message).replace(/\n/g,'<br>')}</p>`:''}<p class="gd-card-meta">${ago(a.createdAt)}</p>${a.scam?`<a class="gd-scam" href="/${lang}/scam/?n=${encodeURIComponent(a.nick)}" target="_blank" rel="noopener">⚠ ${tr(`사기 제보 명단에 같은 닉네임이 있어요 (제보 ${a.scam.reports}건). 수락 전에 확인하세요.`,`This name is on the scam report list (${a.scam.reports} reports). Check before accepting.`)}</a>`:''}</div><div class="gd-app-actions"><button class="gd-btn gd-primary" data-app="accept" data-id="${a.id}">${tr('수락','Accept')}</button><button class="gd-btn gd-danger" data-app="decline" data-id="${a.id}">${tr('거절','Decline')}</button></div></article>`).join(''):`<div class="gd-empty"><h3>${tr('기다리는 신청이 없어요','No applications waiting')}</h3><p>${tr('모집문을 디스코드와 커뮤니티에 올려 보세요. 신청이 오면 디스코드 DM으로 알려 드려요.','Share your recruiting post. Each new application arrives by Discord DM.')}</p><button class="gd-btn gd-secondary" data-share-text>${tr('디스코드용 모집문 복사','Copy post for Discord')}</button></div>`}
<p class="gd-hint">${tr('수락하면 신청한 사람에게 디스코드 DM이 가고, 신입 직급으로 명단에 들어가요. 게임에서 초대하는 것도 잊지 마세요.','Accepting DMs the applicant and adds them as a Recruit. Remember to invite them in game.')}</p></div>`;
 }
 function settingsTab(g){
  const bot=root.dataset.bot;
  return `<div class="gd-panel"><div class="gd-setting"><h3>${tr('길드원 연결 코드','Member link code')}</h3><p>${tr('게임 길드 채팅에 이 코드와 링크를 올리세요. 이미 길드에 있는 사람이 신청 없이 명단에 들어와요.','Post this code and link in guild chat. Current members join the roster without applying.')}</p><div class="gd-code"><code>${esc(g.code)}</code><button class="gd-btn gd-secondary" data-copy-code>${tr('코드와 링크 복사','Copy code and link')}</button><button class="gd-text-btn" data-act="code">${tr('새 코드로 바꾸기','New code')}</button></div></div>
<div class="gd-setting"><h3>${tr('길드 정보·모집','Guild info and recruiting')}</h3><p>${tr('소개, 성향, 가입 레벨, 모집 여부, 디스코드 연결을 바꿔요.','Change the intro, style, minimum level, recruiting and Discord settings.')}</p><button class="gd-btn gd-primary" data-edit>${tr('길드 정보 수정','Edit guild info')}</button> <span class="gd-tag">${g.webhookSet?tr('디스코드 채널 연결됨','Discord channel connected'):tr('디스코드 채널 연결 안 됨','No Discord channel')}</span></div>
${bot?`<div class="gd-setting"><h3>${tr('길드 디스코드에 GMS Hub 봇 넣기','Add the GMS Hub bot to your guild Discord')}</h3><p>${tr('길드원이 디스코드에서 바로 /시세 로 아이템 가격을 찾고, 확성기 알림을 받아요.','Members look up item prices with /price and get megaphone alerts right inside Discord.')}</p><a class="gd-btn gd-secondary" href="${esc(bot)}" target="_blank" rel="noopener">${tr('봇 추가하기','Add the bot')}</a></div>`:''}
${g.me.rank===0?`<div class="gd-setting is-danger"><h3>${tr('길드 해산','Disband')}</h3><p>${tr('목록에서 사라지고, 30일 뒤 명단과 게시판도 지워져요.','The guild leaves the board; the roster and board are deleted after 30 days.')}</p><button class="gd-btn gd-danger" data-disband>${tr('길드 해산','Disband the guild')}</button></div>`:''}</div>`;
 }
 function render(){
  const g=current;if(!g)return;
  if(!TABS(g).some(([id])=>id===tab))tab='info';
  const body=tab==='board'?boardTab(g):tab==='roster'?rosterTab(g):tab==='apps'?appsTab(g):tab==='settings'?settingsTab(g):infoTab(g);
  view.innerHTML=head(g)+`<p class="gd-status" data-view-status role="status" aria-live="polite"></p>`+body;
  const start=view.querySelector('[name=start]');if(start){const d=new Date(Date.now()+864e5);d.setMinutes(0,0,0);start.value=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}
 }
 async function open(id,t=tab){
  tab=t||'info';board.hidden=true;view.hidden=false;root.classList.add('is-view');window.scrollTo({top:0});view.innerHTML=`<div class="gd-skel"></div><div class="gd-skel"></div>`;
  try{const d=await request('?g='+encodeURIComponent(id));current=d.guild;setUrl({g:id,tab:tab!=='info'?tab:''});render();document.title=`${current.name} · ${ko?'길드':'Guild'} | GMS Hub`;view.querySelector('[data-view-title]')?.focus();track('view',{tab});}
  catch(e){view.innerHTML=`<button class="gd-text-btn gd-back" data-back>← ${tr('길드 목록','All guilds')}</button><div class="gd-empty"><h3>${tr('길드를 열지 못했어요','Could not open this guild')}</h3><p>${esc(errorText(e))}</p></div>`;}
 }
 const say=(text,error=false)=>{const s=view.querySelector('[data-view-status]');if(s){s.textContent=text;s.classList.toggle('is-error',error);}};
 async function act(body,okText){
  if(busy)return false;busy=true;
  try{const d=await request('',{guild:current.id,lang,...body});if(d.left){showBoard(true);return true;}current=d.guild;render();
   say(okText||(d.hook===false?tr('저장됐어요. 디스코드 채널에는 올리지 못했어요. 웹후크 주소를 확인해 주세요.','Saved. Posting to the Discord channel failed; check the webhook URL.'):d.dm===false?tr('저장됐어요. 디스코드 DM은 보내지 못했어요.','Saved. The Discord DM could not be delivered.'):tr('저장됐어요.','Saved.')));return true;}
  catch(e){say(errorText(e),true);return false;}finally{busy=false;}
 }
 async function copy(text,msg){try{await navigator.clipboard.writeText(text);say(msg||tr('복사했어요.','Copied.'));}catch{prompt(tr('복사해서 쓰세요','Copy this'),text);}}
 const guildUrl=(extra='')=>`${location.origin}/${lang}/guild/?g=${encodeURIComponent(current.id)}${extra}`;

 // ---------- create / edit ----------
 function fillForm(g){
  form.reset();form.elements.world.disabled=!!g;form.elements.name.readOnly=!!g&&g.me?.rank!==0;
  $('[data-founder]').hidden=!!g;for(const el of $('[data-founder]').querySelectorAll('input,select'))el.disabled=!!g;
  $('[data-advanced]').hidden=!!g&&g.me?.rank!==0;
  if(g){form.elements.world.value=g.world;form.elements.name.value=g.name;form.elements.language.value=g.language;form.elements.minLevel.value=g.minLevel;form.elements.intro.value=g.intro;form.elements.hours.value=g.hours;form.elements.questions.value=g.questions;form.elements.discord.value=g.discord;form.elements.recruiting.checked=g.recruiting;form.elements.region.value=g.region||'';form.elements.style.value=g.style||'';form.elements.adult.checked=!!g.adult;for(const c of form.querySelectorAll('[name=focus]'))c.checked=g.focus.includes(c.value);form.elements.webhook.placeholder=g.webhookSet?tr('연결돼 있어요. 바꿀 때만 새 주소를 넣으세요.','Connected. Paste a new URL only to change it.'):'https://discord.com/api/webhooks/...';}
  else{form.elements.world.value=$('[data-world]').value||'windia';form.elements.language.value=ko?'ko':'en';try{const c=JSON.parse(sessionStorage.getItem('guild-character')||'null');if(c)for(const k of ['nick','level','job'])form.elements[k].value=c[k];}catch{}}
  $('[data-compose-title]').textContent=g?tr('길드 정보 수정','Edit guild info'):tr('길드 만들기','Create a guild');
  $('[data-submit]').textContent=g?tr('저장','Save'):tr('길드 만들기','Create guild');$('[data-form-error]').textContent='';
 }
 function create(){editing=null;fillForm(null);form.hidden=!token();$('[data-compose-auth]').innerHTML=token()?'':`<div class="gd-empty"><h3>${tr('디스코드로 로그인하세요','Log in with Discord')}</h3><p>${tr('길드를 만들고 신청을 받으려면 로그인이 필요해요. GMS Hub 디스코드 서버에도 같이 들어가요.','Log in to create a guild and receive applications. You also join the GMS Hub Discord server.')}</p><a class="gd-btn gd-primary" href="${esc(loginUrl(`/${lang}/guild/?compose=1`))}">${tr('디스코드로 로그인','Log in with Discord')}</a></div>`;compose.showModal();track('create_start');}
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;
  const f=form.elements,b={world:editing?editing.world:f.world.value,name:f.name.value.trim(),language:f.language.value,focus:[...form.querySelectorAll('[name=focus]:checked')].map(c=>c.value),intro:f.intro.value,hours:f.hours.value.trim(),questions:f.questions.value.trim(),discord:f.discord.value.trim(),minLevel:Number(f.minLevel.value),recruiting:f.recruiting.checked,region:f.region.value,style:f.style.value,adult:f.adult.checked,notice:editing?.notice||'',webhook:f.webhook.value.trim()||(editing?'keep':''),testWebhook:f.testWebhook.checked};
  if(!editing){b.nick=f.nick.value.trim();b.level=Number(f.level.value);b.job=f.job.value;}
  if(!validateGuild(b,{create:!editing})){$('[data-form-error]').textContent=b.focus.length<1||b.focus.length>4?tr('성향을 1~4개 골라 주세요.','Pick 1 to 4 styles.'):b.intro.trim().length<10?tr('길드 소개를 10자 이상 적어 주세요.','Write at least 10 characters about the guild.'):b.webhook&&b.webhook!=='keep'&&!/^https:\/\/(ptb\.|canary\.)?discord(app)?\.com\/api\/webhooks\//.test(b.webhook)?tr('웹후크 주소는 https://discord.com/api/webhooks/ 로 시작해요.','Webhook URLs start with https://discord.com/api/webhooks/.'):b.discord&&!/^https:\/\/(discord\.gg|(www\.)?discord\.com\/invite)\//.test(b.discord)?tr('디스코드 초대 링크는 https://discord.gg/ 로 시작해요.','Discord invites start with https://discord.gg/.'):errors.bad;return;}
  busy=true;$('[data-submit]').disabled=true;
  try{
   if(editing){const d=await request('',{action:'edit',guild:editing.id,lang,...b});compose.close();current=d.guild;tab='settings';render();say(b.testWebhook?(d.hook?tr('저장했고 디스코드 채널에 테스트 메시지를 보냈어요.','Saved and sent a test message to the Discord channel.'):tr('저장했어요. 테스트 메시지는 보내지 못했어요. 웹후크 주소를 확인해 주세요.','Saved. The test message failed; check the webhook URL.')):tr('저장됐어요.','Saved.'));}
   else{try{sessionStorage.setItem('guild-character',JSON.stringify({nick:b.nick,level:b.level,job:b.job}));}catch{}const d=await request('',{action:'create',lang,...b});compose.close();track('create',{world:b.world});current=d.guild;tab='settings';board.hidden=true;view.hidden=false;root.classList.add('is-view');window.scrollTo({top:0});setUrl({g:current.id,tab:'settings'});render();say(tr('길드를 만들었어요. 연결 코드를 길드 채팅에 올리고, 모집문을 퍼뜨려 보세요.','Guild created. Post the link code in guild chat and share your recruiting post.'));}
  }catch(err){$('[data-form-error]').textContent=errorText(err);}finally{busy=false;$('[data-submit]').disabled=false;}
 });

 // ---------- apply / link ----------
 function fillChar(f){try{const c=JSON.parse(sessionStorage.getItem('guild-character')||'null');if(c)for(const k of ['nick','level','job'])f.elements[k].value=c[k];}catch{}}
 applyForm.addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;const f=applyForm.elements,b={action:'apply',nick:f.nick.value.trim(),level:Number(f.level.value),job:f.job.value,message:f.message.value,lang};
  if(!validateApplication(b)){$('[data-apply-error]').textContent=errors.bad;return;}
  if(b.level<current.minLevel){$('[data-apply-error]').textContent=errors.requirements;return;}
  try{sessionStorage.setItem('guild-character',JSON.stringify({nick:b.nick,level:b.level,job:b.job}));}catch{}
  if(await act(b,tr('신청을 보냈어요. 수락되면 디스코드 DM으로 알려 드려요.','Application sent. You will get a Discord DM when they answer.'))){applyBox.close();track('apply');}
  else $('[data-apply-error]').textContent=view.querySelector('[data-view-status]')?.textContent||'';
 });
 linkForm.addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;const f=linkForm.elements,b={action:'link',code:f.code.value.trim(),nick:f.nick.value.trim(),level:Number(f.level.value),job:f.job.value};
  if(!validateCharacter(b)){$('[data-link-error]').textContent=errors.bad;return;}
  if(await act(b,tr('명단에 들어왔어요. 공지·일정 탭을 확인하세요.','You are on the roster. Check the Board tab.'))){linkBox.close();track('link');}
  else $('[data-link-error]').textContent=view.querySelector('[data-view-status]')?.textContent||'';
 });

 // ---------- events ----------
 const confirmAct=(msg)=>window.confirm(msg);
 root.addEventListener('click',async e=>{
  const el=e.target.closest('button,a');if(!el||!root.contains(el))return;
  if(el.matches('[data-create]')){create();return;}
  if(el.matches('[data-my]')){showBoard(true);return;}
  if(el.matches('[data-all],[data-back]')){showBoard(el.matches('[data-back]')?mine:false);return;}
  if(el.matches('[data-refresh]')){load();return;}
  if(el.dataset.open){open(el.dataset.open,'info');return;}
  if(el.dataset.tab){tab=el.dataset.tab;setUrl({g:current.id,tab:tab!=='info'?tab:''});render();return;}
  if(!current)return;
  if(el.matches('[data-apply-open]')){applyForm.reset();fillChar(applyForm);$('[data-apply-for]').textContent=`${current.name} · ${world(current.world)} · ${tr(`${current.minLevel}레벨부터`,`Lv ${current.minLevel}+`)}`;$('[data-question]').textContent=current.questions?`${tr('길드가 묻는 것','The guild asks')}: ${current.questions}`:tr('하고 싶은 말','Message');$('[data-apply-error]').textContent='';applyBox.showModal();return;}
  if(el.matches('[data-link-open]')){linkForm.reset();fillChar(linkForm);const c=new URLSearchParams(location.search).get('code');if(c)linkForm.elements.code.value=c;$('[data-link-error]').textContent='';linkBox.showModal();return;}
  if(el.dataset.act==='withdraw'){if(confirmAct(tr('신청을 취소할까요?','Withdraw your application?')))act({action:'withdraw'});return;}
  if(el.dataset.act==='code'){if(confirmAct(tr('새 코드로 바꾸면 예전 코드는 쓸 수 없어요. 바꿀까요?','The old code stops working. Make a new one?')))act({action:'code'});return;}
  if(el.matches('[data-share]')){copy(guildUrl(),tr('길드 링크를 복사했어요.','Guild link copied.'));track('share');return;}
  if(el.matches('[data-share-text]')){copy(guildShareText(current,{ko,url:guildUrl()}),tr('모집문을 복사했어요. 디스코드나 커뮤니티에 붙여 넣으세요.','Recruiting post copied. Paste it into Discord or a community.'));track('share_text');return;}
  if(el.matches('[data-copy-code]')){copy(`${tr('[GMS Hub 길드 연결]','[GMS Hub guild link]')} ${guildUrl('&code='+encodeURIComponent(current.code))}\n${tr('코드','Code')}: ${current.code}`,tr('코드와 링크를 복사했어요. 게임 길드 채팅에 올리세요.','Code and link copied. Post them in guild chat.'));return;}
  if(el.matches('[data-edit]')){editing=current;fillForm(current);form.hidden=false;$('[data-compose-auth]').innerHTML='';compose.showModal();return;}
  if(el.matches('[data-disband]')){if(confirmAct(tr(`${current.name} 길드를 해산할까요? 되돌릴 수 없어요.`,`Disband ${current.name}? This cannot be undone.`))){try{await request('',{action:'close',guild:current.id});showBoard(true);}catch(err){say(errorText(err),true);}}return;}
  if(el.dataset.app){act({action:el.dataset.app,app:el.dataset.id},el.dataset.app==='accept'?tr('수락했어요. 게임에서 길드 초대를 보내 주세요.','Accepted. Send the in-game guild invite.'):tr('거절했어요.','Declined.'));return;}
  if(el.dataset.rsvp){act({action:'rsvp',post:el.dataset.post,answer:el.dataset.rsvp},tr('참석 여부를 저장했어요.','Answer saved.'));return;}
  if(el.dataset.unkill){act({action:'unkill',kill:el.dataset.unkill});return;}
  if(el.dataset.unpost){if(confirmAct(tr('이 글을 지울까요?','Delete this post?')))act({action:'unpost',post:el.dataset.unpost});return;}
  const id=el.dataset.mSave||el.dataset.mRemove||el.dataset.mTransfer;
  if(el.dataset.mSave){const lv=view.querySelector(`[data-m-level="${id}"]`),job=view.querySelector(`[data-m-job="${id}"]`),rank=view.querySelector(`[data-m-rank="${id}"]`),note=view.querySelector(`[data-m-note="${id}"]`);const m=current.roster.find(x=>x.id===id);act({action:'member',member:id,level:Number(lv?.value||m.level),job:job?.value||m.job,...(rank?{rank:Number(rank.value)}:{}),...(note?{note:note.value}:{})});return;}
  if(el.dataset.mRemove){const m=current.roster.find(x=>x.id===id);if(confirmAct(tr(`${m.nick} 님을 명단에서 내보낼까요? 게임에서도 직접 추방해 주세요.`,`Remove ${m.nick} from the roster? Expel them in game too.`)))act({action:'remove',member:id});return;}
  if(el.dataset.mTransfer){const m=current.roster.find(x=>x.id===id);if(confirmAct(tr(`${m.nick} 님에게 마스터를 넘길까요? 나는 부마스터가 돼요.`,`Make ${m.nick} the master? You become an officer.`)))act({action:'transfer',member:id});return;}
  if(el.matches('[data-leave]')){if(confirmAct(tr('길드를 나갈까요?','Leave the guild?')))act({action:'remove',member:current.me.id});return;}
 });
 root.addEventListener('submit',async e=>{
  const f=e.target;
  if(f.matches('[data-kill-form]')){e.preventDefault();const el=f.elements,b={action:'kill',boss:el.boss.value,channel:Number(el.channel.value),killedAt:Date.now()-Number(el.ago.value)*60000};if(!validateKill(b)){say(tr('채널을 1~40으로 넣어 주세요.','Enter a channel from 1 to 40.'),true);return;}const prev=tab;if(await act(b,tr('기록했어요.','Logged.')))tab=prev;track('kill');return;}
  if(f.matches('[data-post-form]')){e.preventDefault();const el=f.elements,kind=el.kind.value,b={action:'post',kind,title:el.title.value.trim(),body:el.body.value,place:el.place.value.trim(),startsAt:el.start.value?new Date(el.start.value).getTime():0,discord:el.discord.checked};if(kind==='notice'){delete b.place;b.startsAt=0;}
   if(!validatePost(b)){f.querySelector('[data-post-error]').textContent=kind==='event'?tr('제목과 시작 시간을 넣어 주세요. 일정은 60일 안으로 잡아요.','Add a title and a start time within 60 days.'):tr('제목을 2자 이상 적어 주세요.','Add a title of 2+ characters.');return;}
   const prev=tab;if(await act(b)){tab=prev;track('post',{kind});}return;}
  if(f.matches('[data-add-form]')){e.preventDefault();const el=f.elements,b={action:'add',nick:el.nick.value.trim(),level:Number(el.level.value),job:el.job.value,rank:Number(el.rank.value)};if(!validateCharacter(b)){f.querySelector('[data-add-error]').textContent=errors.bad;return;}act(b,tr('명단에 추가했어요.','Added to the roster.'));}
 });
 root.addEventListener('change',e=>{
  if(e.target.matches('[data-world]')){if(!mine)load();return;}
  if(e.target.matches('[data-focus],[data-language],[data-recruiting],[data-region],[data-style]'))cards();
  if(e.target.name==='kind'){const ev=e.target.value==='event';const box=e.target.form.querySelector('[data-event-only]');box.hidden=!ev;box.querySelector('[name=start]').required=ev;}
 });
 root.addEventListener('input',e=>{if(e.target.matches('[data-search],[data-level]'))cards();});
 for(const d of [compose,applyBox,linkBox])d.addEventListener('click',e=>{if(e.target===d)d.close();});

 // ---------- start ----------
 const q=new URLSearchParams(location.search);
 if(q.get('g'))open(q.get('g'),q.get('tab')||'info');else showBoard(q.get('mine')==='1');
 if(q.get('compose')==='1'&&token())create();
 if(q.get('g')&&q.get('code'))setTimeout(()=>{if(current&&!current.me&&token())root.querySelector('[data-link-open]')?.click();},800);
}
