import fs from 'node:fs';
import {alertsEnv} from './my-alerts-env.mjs';
export function plusEnv(){
 const env=alertsEnv();env.sqlite.exec(fs.readFileSync(new URL('../../worker/migrations/0036_plus_billing.sql',import.meta.url),'utf8'));
 env.sqlite.exec(fs.readFileSync(new URL('../../worker/migrations/0037_direct_payments.sql',import.meta.url),'utf8'));
 env.sqlite.exec(fs.readFileSync(new URL('../../worker/migrations/0038_plus_metrics.sql',import.meta.url),'utf8'));
 env.sqlite.exec('CREATE TABLE snapshots(key TEXT PRIMARY KEY,json TEXT,at TEXT); CREATE TABLE listings(id INTEGER PRIMARY KEY,item INTEGER,price INTEGER,sold INTEGER,seller TEXT,channel INTEGER,room INTEGER,last_seen TEXT,opts TEXT,gone_at TEXT);');
 return env;
}
export function seedDeals(env){
 const at=new Date().toISOString().slice(0,19).replace('T',' '),rows=[2040804,2070004,4000000];
 let id=0;for(const item of rows)for(let i=0;i<7;i++)env.sqlite.prepare('INSERT INTO listings VALUES(?,?,?,?,?,?,?,?,?,?)').run(++id,item,i===0?70000:100000+i*1000,0,`Demo seller ${i}`,1,i+1,at,null,null);
}
