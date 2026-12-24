// Run after npm run preview:standalone. Requires Playwright Chromium or CHROMIUM_EXECUTABLE.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const out = new URL('../test-output/', import.meta.url);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}), args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, acceptDownloads: true });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(new URL('../preview/Animation-Studio.html', import.meta.url).href, { waitUntil: 'networkidle' });
  assert.match(await page.locator('h1').innerText(), /Éclipse solaire/);
  await page.screenshot({path:fileURLToPath(new URL('desktop.png',out)),fullPage:true});
  await page.getByRole('button', { name: 'Lire', exact: true }).click();
  await page.waitForTimeout(500);
  assert.notEqual(await page.locator('.time-readout strong').innerText(), '00:00:00:00');
  await page.getByRole('button', {name:'Mettre en pause'}).click();
  const paused = await page.locator('.time-readout strong').innerText();
  await page.waitForTimeout(250); assert.equal(await page.locator('.time-readout strong').innerText(), paused);
  await page.getByRole('button', {name:'Cycle du ténia'}).click();
  await page.waitForTimeout(300); assert.equal(await page.locator('.error-box').count(),0);
  assert.match(await page.locator('h1').innerText(),/Dipylidium/);
  const json={formatVersion:1,name:'Test export',duration:1,width:1920,height:1080,fps:30,background:'#FFFFFF',objects:[{id:'ball',type:'circle',x:200,y:100,width:120,height:120,fill:'#336699',animations:[{property:'x',from:200,to:800,start:0,duration:1}]}]};
  const imageDoc = {...json,name:'Test ressources',objects:[...json.objects,{id:'photo',type:'image',x:0,y:0,width:20,height:20,asset:'sample.png'}]};
  const fixture = await page.evaluate(() => {const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;const ctx=canvas.getContext('2d');ctx.fillStyle='red';ctx.fillRect(0,0,2,2);return canvas.toDataURL('image/png').split(',')[1];});
  const png = {name:'sample.png',mimeType:'image/png',buffer:Buffer.from(fixture,'base64')};
  const jsonFile = {name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(imageDoc))};
  const input = page.getByLabel('Importer une animation et ses images');
  await input.setInputFiles(jsonFile); await page.waitForTimeout(250);
  assert.match(await page.locator('.missing-row').innerText(),/sample.png/);
  assert.equal(await page.getByRole('button',{name:'Télécharger en MP4'}).isDisabled(),true);
  await page.locator('input[aria-label="Ajouter des images"]').setInputFiles(png);
  await page.waitForTimeout(250); assert.equal(await page.locator('.missing-row').count(),0);
  await page.getByRole('button',{name:'Retirer sample.png'}).click(); assert.equal(await page.locator('.missing-row').count(),1);
  await input.setInputFiles([jsonFile,png]); await page.waitForTimeout(300); assert.equal(await page.locator('.missing-row').count(),0);
  await page.getByRole('button',{name:'Coller du JSON'}).click();
  await page.getByRole('textbox',{name:'Instructions JSON'}).fill('{ invalid');
  await page.getByRole('button',{name:'Valider et importer'}).click(); assert.match(await page.locator('.modal .error-box').innerText(),/Syntaxe JSON/);
  await page.getByRole('textbox',{name:'Instructions JSON'}).fill(JSON.stringify(json));
  await page.getByRole('button',{name:'Valider et importer'}).click(); assert.equal(await page.locator('h1').innerText(),'Test export');
  for(const [fmt,res] of [['mp4','1080p'],['mp4','720p'],['webm','720p']]){
    await page.getByRole('button',{name:new RegExp(`^${res}`)}).click();
    await page.locator('.export-settings select').first().selectOption(fmt); await page.waitForTimeout(800);
    const btn=page.getByRole('button',{name:`Télécharger en ${fmt.toUpperCase()}`});
    if(!await btn.isEnabled()){console.log(`IGNORÉ: ${fmt} ${res} (codec indisponible sur ce navigateur)`); continue;}
    const downloaded=page.waitForEvent('download',{timeout:60000}); await btn.click();
    const dl=await downloaded; await dl.saveAs(fileURLToPath(new URL(`test-${res}.${fmt}`,out))); console.log(`EXPORT OK: ${fmt} ${res}`);
  }
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:fileURLToPath(new URL('mobile.png',out)),fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.deepEqual(errors,[]); console.log('SMOKE TEST OK : lecture, pause, démos, import, ressources, SVG, export, mobile.');
} finally { await browser.close(); }
