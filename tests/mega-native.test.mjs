import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';

const exec=promisify(execFile);
// pngjs and tesseract.js come with the scan tools (scripts/scan-tools); without them the image tests are skipped.
const need=createRequire(new URL('../scripts/scan-tools/package.json',import.meta.url));
let PNG;
try { ({PNG}=need('pngjs'));need.resolve('tesseract.js'); } catch { PNG=null; }

const load=(name)=>({width:340,height:156,data:gunzipSync(fs.readFileSync(new URL(`fixtures/${name}.rgba.gz`,import.meta.url)))});

// macOS takes about 15 seconds for the first text recognition of a newly built program and 0.1 seconds after that, while
// the reader gives each call 4 seconds. One build per source version is kept and warmed up here before the reader uses it.
async function ocrProgram(dir) {
 const src=new URL('../scripts/scan-tools/maple-ocr.swift',import.meta.url).pathname;
 const ocr=path.join(os.tmpdir(),`gms-maple-ocr-${createHash('sha256').update(fs.readFileSync(src)).digest('hex').slice(0,12)}`);
 if(!fs.existsSync(ocr)) {
  const fresh=path.join(dir,'ocr');
  await exec('swiftc',['-O',src,'-o',fresh]);
  fs.renameSync(fresh,ocr);
 }
 const image=load('mega-scroll-hud'),png=new PNG({width:image.width,height:image.height}),file=path.join(dir,'warm.png');
 png.data=image.data;fs.writeFileSync(file,PNG.sync.write(png));
 await exec(ocr,[file,'Scroll','2'],{timeout:60000,maxBuffer:2e6});
 return ocr;
}

test('real scrolls over the EXP HUD are read without filling catalogue values', {skip:process.platform!=='darwin'?'needs macOS':!PNG&&'run npm ci in scripts/scan-tools'},async()=>{
 const {OptionReader}=await import('../scripts/scan-tools/mega-options.mjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gms-tooltip-test-'));
 let reader;
 try {
  reader=new OptionReader({ocr:await ocrProgram(dir),catalog:[]});
  for(const [fixture,en,chance,stats] of [
   ['mega-scroll-hud','Dagger Attack Scroll: Intermediate',60,{PAD:2}],
   ['mega-wand-scroll-hud','Wand Magic Attack Scroll: Greater',10,{MAD:8}]
  ]) {
   const image=load(fixture),before=load(`${fixture}-before`),item={en,cat:'Use',inc:stats};
   const isolated=await reader.readColorPanel(image,before,item,{x:9,y:80});
   assert.ok(isolated,'the linked scroll box must be isolated');
   assert.deepEqual(await reader.readPanel(image,isolated.rows,isolated.panel,item,before),{scroll:{chance,stats}},en);
   assert.deepEqual(reader.lastMissing,[]);
  }
 } finally {
  await reader?.fallback?.then(w=>w.terminate());reader?.close();fs.rmSync(dir,{recursive:true,force:true});
 }
});
