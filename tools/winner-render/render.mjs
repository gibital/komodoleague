import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import ts from '../../mobile/node_modules/typescript/lib/typescript.js';

const sha256 = value => createHash('sha256').update(value).digest('hex');
const sceneUrl = new URL('../../mobile/src/creatureScene.ts', import.meta.url);
const threeUrl = new URL('../../mobile/node_modules/three/build/three.module.js', import.meta.url);
const defaultChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export function validateWinner(artifact) {
  if (!artifact || artifact.schema !== 1 || artifact.kind !== 'paper-winner-artifact' || artifact.status !== 'awaiting-render' || typeof artifact.commitmentSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(artifact.commitmentSha256) || !Number.isInteger(artifact.rank) || artifact.rank < 1 || artifact.rank > 3 || typeof artifact.tournamentId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(artifact.tournamentId) || typeof artifact.wallet !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(artifact.wallet) || !Array.isArray(artifact.evolution?.traits) || artifact.evolution.traits.length > 32 || artifact.evolution.traits.some(trait => typeof trait !== 'string' || !/^[a-z]+:[a-z-]{1,40}$/.test(trait))) throw new Error('Invalid paper winner artifact');
  const { commitmentSha256, status, ...payload } = artifact;
  if (sha256(JSON.stringify(payload)) !== commitmentSha256) throw new Error('Winner artifact commitment mismatch');
  return artifact;
}

export async function renderWinner(artifact, outputPrefix, chromePath = process.env.CHROME_EXECUTABLE_PATH || defaultChrome) {
  validateWinner(artifact);
  if (typeof outputPrefix !== 'string' || !outputPrefix) throw new Error('An output prefix is required');
  const [sceneSource, threeSource, rendererSource] = await Promise.all([readFile(sceneUrl), readFile(threeUrl), readFile(new URL(import.meta.url))]);
  const scene = ts.transpileModule(sceneSource.toString('utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  const traits = JSON.stringify(artifact.evolution.traits).replace(/</g, '\\u003c');
  const html = `<!doctype html><html><head><meta charset="utf-8"><script type="importmap">{"imports":{"three":"/three.js"}}</script><style>html,body{margin:0;width:768px;height:768px;overflow:hidden}canvas{display:block}</style></head><body><script type="module">import * as THREE from 'three';import {createCreatureScene} from '/scene.js';try{const built=createCreatureScene(true,${traits});built.camera.aspect=1;built.camera.updateProjectionMatrix();const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:true});renderer.setPixelRatio(1);renderer.setSize(768,768);document.body.appendChild(renderer.domElement);renderer.render(built.scene,built.camera);window.renderReady=true;}catch(e){window.renderError=String(e)}</script></body></html>`;
  const server = createServer((req, res) => {
    const path = new URL(req.url || '/', 'http://localhost').pathname;
    if (path === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); }
    else if (path === '/scene.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); res.end(scene); }
    else if (path === '/three.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); res.end(threeSource); }
    else { res.writeHead(404); res.end(); }
  });
  await new Promise((accept, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', accept); });
  let browser;
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Unable to start local renderer');
    const origin = `http://127.0.0.1:${address.port}`;
    browser = await puppeteer.launch({ executablePath: chromePath, headless: true, args: ['--disable-background-networking', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage();
    await page.setViewport({ width: 768, height: 768, deviceScaleFactor: 1 });
    await page.setRequestInterception(true);
    page.on('request', request => { if (request.url().startsWith(`${origin}/`)) void request.continue(); else void request.abort(); });
    await page.goto(origin, { waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction('window.renderReady || window.renderError', { timeout: 30000 });
    const failure = await page.evaluate(() => window.renderError || null);
    if (failure) throw new Error(`Scene render failed: ${failure}`);
    const canvas = await page.$('canvas');
    if (!canvas) throw new Error('Render canvas missing');
    const png = Buffer.from(await canvas.screenshot({ type: 'png' }));
    const metadata = { schema: 1, kind: 'paper-winner-render', winnerCommitmentSha256: artifact.commitmentSha256, tournamentId: artifact.tournamentId, wallet: artifact.wallet, rank: artifact.rank, traits: artifact.evolution.traits, sceneSha256: sha256(sceneSource), threeSha256: sha256(threeSource), rendererSha256: sha256(rendererSource), browserVersion: await browser.version(), width: 768, height: 768, imageSha256: sha256(png), note: 'Local prototype rendering of simulated winner traits; not an NFT or an on-chain proof.' };
    await writeFile(`${outputPrefix}.png`, png, { flag: 'wx' });
    try { await writeFile(`${outputPrefix}.render.json`, `${JSON.stringify(metadata, null, 2)}\n`, { flag: 'wx' }); }
    catch (error) { throw new Error(`Image created but render manifest could not be written: ${error.message}`); }
    return metadata;
  } finally {
    if (browser) await browser.close();
    await new Promise(accept => server.close(accept));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , manifest, prefix] = process.argv;
  if (!manifest || !prefix || process.argv.length !== 4) throw new Error('Usage: node render.mjs winner.json output-prefix');
  const artifact = JSON.parse(await readFile(manifest, 'utf8'));
  const metadata = await renderWinner(artifact, prefix);
  console.log(`Rendered simulated winner #${metadata.rank}: ${prefix}.png`);
}
