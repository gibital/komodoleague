// Issuer metadata establishes identity. Replay always measures a fixed quantity
// of the CoinGecko instrument, never the underlying share or live wallet units.
const { readFileSync, writeFileSync, renameSync } = require('node:fs');
const { join } = require('node:path');
const { address } = require('@solana/kit');
const { setTimeout: delay } = require('node:timers/promises');
const path = join(__dirname,'../artifacts/auction-equities.json');
const symbols = ['AAPLx','NVDAx','TSLAx','MSFTx','SPYx','QQQx'];
const HOUR = 3600000;

function instrument(symbol, issuer, list) {
  if (!symbols.includes(symbol) || issuer.symbol !== symbol || issuer.isTradingHalted !== false)
    throw Error('Unavailable xStock ' + symbol);
  const deployments = issuer.deployments.filter(d=>d.network === 'Solana');
  if (deployments.length !== 1) throw Error('Ambiguous issuer mint for ' + symbol);
  const mint = address(deployments[0].address);
  const hits = list.filter(c=>c.platforms?.solana === mint && c.symbol?.toLowerCase() === symbol.toLowerCase());
  if (hits.length !== 1 || !/^[a-z0-9-]+$/.test(hits[0].id)) throw Error('No unique CoinGecko match for ' + symbol);
  return {symbol, mint, name:issuer.name, id:hits[0].id, groups:['Equities','xStocks'], equity:true};
}

async function download() {
  const {hourly} = require('./history.cjs');
  const archive = JSON.parse(readFileSync(join(__dirname,'../artifacts/auction-history.json'),'utf8'));
  const {start}=archive, length=archive.series.solana.prices.length;
  const tier=process.env.COINGECKO_API_TIER, key=process.env.COINGECKO_API_KEY;
  if (!key || !['demo','pro'].includes(tier)) throw Error('Configure CoinGecko first.');
  const origin = tier === 'pro' ? 'https://pro-api.coingecko.com' : 'https://api.coingecko.com';
  async function get(route, gecko=false) {
    const url=(gecko ? origin+'/api/v3' : 'https://api.xstocks.fi/api/v2/public/assets/')+route;
    const headers=gecko ? {['x-cg-'+tier+'-api-key']:key} : {};
    if (gecko) await delay(tier==='pro'?350:2400);
    const response=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(25000)});
    if (!response.ok) throw Error(route+' returned HTTP '+response.status);
    return response.json();
  }
  const list=await get('/coins/list?include_platform=true',true);
  const coins=[], series={};
  for (const symbol of symbols) {
    const issuer=await get(symbol);
    const coin=instrument(symbol,issuer,list);
    const {id}=coin;
    const values={prices:[],caps:[],volumes:[]};
    for(let i=0;i<length;i+=89*24) {
      const from=start+i*HOUR, to=start+Math.min(i+89*24,length-1)*HOUR;
      if(from===to) break;
      const data=await get('/coins/'+id+'/market_chart/range?vs_currency=usd&from='+from/1000+'&to='+to/1000,true);
      const n=(to-from)/HOUR+1;
      for(const [out,field] of [['prices','prices'],['caps','market_caps'],['volumes','total_volumes']]) {
        const part=hourly(data[field],from,n);
        if(i) part[0] ??= values[out][i];
        values[out].splice(i,n,...part);
      }
    }
    if(values.prices.length!==length || !values.prices.some(Boolean)) throw Error('Missing history '+symbol);
    console.log(symbol,id,coin.mint,values.prices.filter(Boolean).length,'hourly prices');
    coins.push(coin); series[id]=values;
  }
  writeFileSync(path+'.tmp',JSON.stringify({start,length,coins,series}));
  renameSync(path+'.tmp',path);
}

function extend(catalog,archive,stocks) {
  if (!archive || !catalog.asOf) return;
  if (!stocks) {
    try { stocks=JSON.parse(readFileSync(path,'utf8')); }
    catch(e) { if(e.code==='ENOENT') return; throw e; }
  }
  if (stocks.start!==archive.start || stocks.length!==archive.series.solana?.prices.length) return;
  const coins=[...catalog.coins],series={...archive.series};
  for(const c of stocks.coins) {
    const row=stocks.series[c.id];
    if (!symbols.includes(c.symbol) || !c.equity || series[c.id] || row?.prices.length!==stocks.length ||
        coins.some(other=>other.mint===c.mint || other.symbol.toLowerCase()===c.symbol.toLowerCase())) continue;
    coins.push({...c,route:{base:'USDC',simulated:true}});
    series[c.id]=row;
  }
  return [{...catalog,coins},{start:archive.start,series}];
}
module.exports={instrument,extend};
if (require.main===module) download().catch(e=>{console.error(e.message,e.cause?.code??'');process.exitCode=1;});
