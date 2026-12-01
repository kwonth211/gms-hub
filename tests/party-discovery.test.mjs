import test from 'node:test';
import assert from 'node:assert/strict';
import {selectParties,partyStartLabel,partyPreset,partyShareText} from '../assets/party-model.js';
const now=Date.UTC(2026,11,1,10),base={id:'a',category:'kpq',world:'windia',language:'ko',title:'커닝 파퀘',place:'라케리스 앞',nick:'Leader',wanted:'any',minLevel:21,maxLevel:40,count:1,capacity:4,status:'open',startsAt:now,expiresAt:now+3600000,createdAt:now-5000};
test('discovery combines available seats, level boundaries, class, world and language without modifying source',()=>{
 const rows=[base,{...base,id:'b',wanted:'mage',language:'any'},{...base,id:'full',count:4},{...base,id:'expired',expiresAt:now},{...base,id:'closed',status:'closed'},{...base,id:'other-world',world:'zenith'},{...base,id:'high',minLevel:41}];
 assert.deepEqual(selectParties(rows,{world:'windia',language:'en',level:'21',job:'mage',available:true},now).map(p=>p.id),['b']);
 assert.deepEqual(selectParties(rows,{world:'windia',level:'40',job:'thief',available:true},now).map(p=>p.id),['a']);
 assert.equal(selectParties(rows,{level:'20'},now).length,0);
 assert.equal(selectParties(rows,{search:' LEADER '},now).length,7);
 assert.equal(rows[0],base);assert.equal(rows[2].id,'full');
});
test('starting-soon sorts current parties ahead of scheduled parties, with newest as tie-breaker',()=>{
 const rows=[{...base,id:'later',startsAt:now+3600000,createdAt:now},{...base,id:'old-now',startsAt:now-500000,createdAt:now-1000},{...base,id:'new-now',startsAt:now-100,createdAt:now-200},{...base,id:'soon',startsAt:now+60000,createdAt:now-300}];
 assert.deepEqual(selectParties(rows,{},now).map(p=>p.id),['new-now','old-now','soon','later']);
 assert.equal(selectParties(rows,{sort:'latest'},now)[0].id,'later');
});
test('departure labels show countdown and explicit timezone across day boundaries',()=>{
 assert.equal(partyStartLabel(now,{now}),'지금 출발');
 assert.match(partyStartLabel(now+61000,{now,timeZone:'Asia/Seoul'}),/^2분 뒤/);
 assert.match(partyStartLabel(now+65*60000,{ko:false,now,timeZone:'UTC'}),/^In 1h 5m .*UTC$/);
 const tomorrow=partyStartLabel(now+86400000,{ko:false,now,timeZone:'UTC'});
 assert.match(tomorrow,/24h/);assert.match(tomorrow,/Dec 2/);
});
test('examples have localized text and do not invent a training spot or boss location',()=>{
 for(const ko of [true,false]){assert.ok(partyPreset('kpq',ko).place);for(const id of ['hunt','boss','quest']){assert.ok(partyPreset(id,ko).title);assert.equal(partyPreset(id,ko).place,'');}}
});
test('Discord copy includes actionable context and neutralizes user-written mentions and formatting',()=>{
 const url='https://gms-hub.com/en/party/?party=a';
 const text=partyShareText({...base,title:'@everyone **hello**',place:'<@123>\nspot',channel:3},{ko:false,url,now,timeZone:'UTC'});
 assert.ok(!text.includes('@'));assert.ok(!text.includes('**'));assert.ok(!text.includes('<'));
 assert.match(text,/Windia · CH 3/);assert.match(text,/3 spots open/);assert.ok(text.endsWith(url));assert.match(text,/leader accepts/);
});
