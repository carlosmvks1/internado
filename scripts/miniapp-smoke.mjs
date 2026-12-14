// Prueba local del Worker completo. Miniflare intercepta todas las salidas y usa D1 temporal.
import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const script = process.argv[2] ? readFileSync(process.argv[2],'utf8') :
  (await build({ entryPoints:['src/index.ts'], bundle:true, format:'esm', write:false, target:'es2022' })).outputFiles[0].text;
const token = randomUUID();
const sent = [];
const mf = new Miniflare({...convertV4MiniflareOptions({cf:false,host:'127.0.0.1',
  modules:true, script, compatibilityDate:'2026-11-01',
  bindings:{ALLOWED_USER_ID:'42',TELEGRAM_BOT_TOKEN:token,MINI_APP_ENABLED:'1',MINI_APP_ORIGIN:'https://test.invalid'},
  d1Databases:['DB'],
  outboundService:async req=>{
    const url=new URL(req.url);
    assert.equal(url.hostname,'api.telegram.org');
    const msg=await req.json();
    sent.push(msg);
    return Response.json({ok:true,result:{message_id:sent.length}});
  }
}),telemetry:{enabled:false}});
const origin='https://test.invalid';
const secret=createHash('sha256').update('ronda-md-webhook:'+token).digest('hex');
const date=Math.floor(Date.now()/1000);
let seq=0;
async function telegram(text){
  const id=++seq;
  const message={text,message_id:id,date,chat:{id:42,type:'private'},from:{id:42,is_bot:false,first_name:'Test'}};
  const response=await mf.dispatchFetch(origin+'/telegram/webhook',{method:'POST',headers:{
    'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':secret
  },body:JSON.stringify({update_id:id,message})});
  assert.equal(response.status,200);
  return sent.at(-1);
}
const user=JSON.stringify({id:42,first_name:'Ficticio'});
const key=createHmac('sha256','WebAppData').update(token).digest();
const hash=createHmac('sha256',key).update('auth_date='+date+'\nquery_id=abc\nuser='+user).digest('hex');
const signed=new URLSearchParams({query_id:'abc',user,auth_date:String(date),hash}).toString();
async function api(body){
  const response=await mf.dispatchFetch(origin+'/ronda',{method:'POST',headers:{
    'Content-Type':'application/json','X-Telegram-Init-Data':signed
  },body:JSON.stringify(body)});
  assert.equal(response.status,200,body.op);
  return response.json();
}
try {
  const db=await mf.getD1Database('DB');
  for(const file of readdirSync('migrations').filter(x=>x.endsWith('.sql')).sort()){
    const statements=readFileSync('migrations/'+file,'utf8').replace(/--[^\n]*/g,'').split(';').map(s=>s.trim()).filter(Boolean);
    await db.batch(statements.map(s=>db.prepare(s)));
  }
  const launch=await telegram('/ronda');
  assert.equal(launch.reply_markup.inline_keyboard[0][0].web_app.url,origin+'/ronda');
  await telegram('/nuevo XYZ 15');
  const list=await api({op:'list'});
  const e=list.episodes[0];
  assert.equal(e.alias,'XYZ');
  const scope={episode:e.id,label:e.label};
  await api({...scope,op:'background',previous:null,text:'Antecedente de prueba'});
  await api({...scope,op:'append',kind:'resultado',head:0,text:'Informe ficticio'});
  await api({...scope,op:'append',kind:'pendiente',head:0,text:'Reclamar informe'});
  const chart=await api({...scope,op:'chart'});
  assert.equal(chart.background,'Antecedente de prueba');
  const ic=await api({...scope,op:'consult',ids:[chart.entries[0].id],head:chart.entryHead,age:chart.age,
    diagnoses:chart.diagnoses,sex:chart.sex,ward:chart.ward,serviceAtEntry:chart.service,
    includeBackground:false,question:'Pregunta de ejemplo',service:'Servicio de prueba'});
  assert.match(ic.oral,/Informe ficticio/);
  assert.match((await telegram('/pendientes')).text,/Reclamar informe/);
  await api({...chart.tasks[0],op:'deadline',day:chart.day,when:'mañana',hhmm:'10:00',relation:'antes_de'});
  assert.match((await telegram('/pendientes')).text,/10:00/);
  const current=await api({op:'list'});
  await api({...current.tasks[0],op:'done'});
  assert.doesNotMatch((await telegram('/pendientes')).text,/Reclamar informe/);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM reminders WHERE status='scheduled'").first()).n,0);
  console.log('OK · Worker, webhook simulado, D1 local, ficha, IC, plazos y tablero del bot');
} finally {
  await mf.dispose();
}
