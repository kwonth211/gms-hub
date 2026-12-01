import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {syncableKey} from '../assets/account-sync.js';
const code=fs.readFileSync(new URL('../assets/journey-analytics.js',import.meta.url),'utf8');
function browser({store=new Map(),search='?utm_source=reddit&utm_medium=social&utm_campaign=glove-dec01',internal=false,time=10000000}={}){
 const sent=[],listeners={};let now=time,serial=0;
 if(internal)store.set('gmshub_internal','1');
 const context={document:{body:{dataset:{priceApi:'https://api.example.com'}},documentElement:{lang:'en'},referrer:'',addEventListener:(k,f)=>listeners[k]=f},navigator:{userAgent:'Browser',sendBeacon:(url,body)=>{sent.push({url,...JSON.parse(body)});return true;}},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},location:{hostname:'gms-hub.com',href:'https://gms-hub.com/en/tools/market/'+search,pathname:'/en/tools/market/',search},crypto:{randomUUID:()=>`fixture-session-00000000-${++serial}-${now}`},Date:{now:()=>now},URL,URLSearchParams,fetch:()=>Promise.resolve({})};
 vm.runInNewContext(code,context);return {context,sent,store,listeners,advance:n=>now+=n};
}
test('journey keeps first campaign across reloads and tabs, deduplicates and expires after inactivity',()=>{
 const a=browser();a.context.gmsJourney.event('alert_start');a.context.gmsJourney.event('alert_start');assert.equal(a.sent.length,2);
 const b=browser({store:a.store,search:'?utm_source=other'});assert.equal(b.sent.length,0);assert.equal(b.context.gmsJourney.id(),a.context.gmsJourney.id());
 b.context.gmsJourney.track('market_item',{result:'empty'});assert.equal(b.sent[0].source,'reddit');assert.equal(b.sent[0].campaign,'glove-dec01');assert.equal(b.sent[0].event,'market');
 b.advance(1800001);b.context.gmsJourney.event('alert_start');assert.notEqual(b.sent[1].id,b.sent[0].id);assert.equal(b.sent[1].source,'other');assert.equal(syncableKey('gms-journey-v1'),false);
});
test('owner visits send nothing, server-only outcomes cannot be emitted, OAuth gets only anonymous id',()=>{
 const owner=browser({internal:true});assert.equal(owner.context.gmsJourney.id(),null);owner.context.gmsJourney.event('alert_start');assert.equal(owner.sent.length,0);
 const a=browser();for(const stage of ['alert_saved','delivered','login_complete','paid'])a.context.gmsJourney.event(stage);assert.equal(a.sent.length,1);
 const url=new URL(a.context.gmsJourney.loginUrl('https://api.example.com/discord/oauth/start?intent=login'));assert.equal(url.searchParams.get('journey'),a.context.gmsJourney.id());assert.equal(a.sent.at(-1).event,'login_start');
 assert.equal(a.context.gmsJourney.loginUrl('https://other.example/discord/oauth/start'),'https://other.example/discord/oauth/start');
 assert.ok(a.sent.every(x=>!('user_id' in x)&&!('item' in x)&&!('phone' in x)));
});
