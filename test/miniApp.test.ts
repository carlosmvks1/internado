import worker, { makeDeps as workerDeps, type Env } from "../src/index";
import { HttpTelegramClient } from "../src/telegram";

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { handleUpdate } from "../src/bot";
import { runBatch } from "../src/process";
import { miniApp } from "../src/miniApp";
import { changeTask, setFollowup } from "../src/reminders";
import { callback, CHAT, FakeAi, makeDepsWithFichas, task, textUpdate } from "./helpers";

const token = "demo-test";
function setup() {
  const h = makeDepsWithFichas(new FakeAi({ tasks: [task(1, { action: "reclamar BH" })], no_action: [] }));
  const date = h.deps.now().getTime() / 1000;
  function sign(id = CHAT, timestamp = date) {
    const user = JSON.stringify({ id });
    const key = createHmac("sha256", "WebAppData").update(token).digest();
    const hash = createHmac("sha256", key).update("auth_date=" + timestamp + "\nuser=" + user).digest("hex");
    return new URLSearchParams({user, hash, auth_date: String(timestamp)}).toString();
  }
  const post = (body: unknown, auth = sign(CHAT, h.deps.now().getTime() / 1000)) => miniApp(new Request("https://demo.test/ronda", {
    method: "POST", headers: { "X-Telegram-Init-Data": auth }, body: JSON.stringify(body)
  }), token, h.deps);
  async function list() {
    const res = await post({ op: "list" });
    assert.equal(res.status, 200);
    return (await res.json<{tasks: Array<{id:number; action:string; label:string}>}>()).tasks;
  }
  async function draft() {
    await handleUpdate(textUpdate("A reclamar BH"), h.deps);
    await handleUpdate(textUpdate("/procesar"), h.deps);
    await runBatch(h.queue[0]!, h.deps);
  }
  const confirm = () => handleUpdate(callback("b:a:" + h.queue[0]), h.deps);
  return { ...h, post, sign, date, list, draft, confirm };
}

test("Telegram → borrador privado → confirmación → Mini App → hecha → Telegram", async () => {
  const h = setup();
  await h.draft();
  assert.deepEqual(await h.list(), []);
  await h.confirm();
  const [t] = await h.list();
  assert.ok(t?.label);
  assert.match(t.action, /BH/i);
  assert.ok(!("notes" in t));
  const fire = new Date(h.deps.now().getTime() + 3600000).toISOString();
  await h.deps.repo.insertReminder({task_id:t.id,chat_id:CHAT,kind:"snooze",anchor:"manual",fire_at:fire},h.deps.now());
  assert.equal((await h.deps.repo.activeReminders(t.id)).length, 1);
  const done = () => h.post({...t, op:"done"});
  assert.deepEqual((await Promise.all([done(), done()])).map(r=>r.status).sort(), [200,409]);
  assert.deepEqual(await h.list(), []);
  assert.equal((await h.deps.repo.activeReminders(t.id)).length, 0);
  await handleUpdate(callback("v:d:1"), h.deps);
  assert.match(h.tg.edits.at(-1)!.text, /BH/i);
  assert.equal(h.raw.prepare("SELECT count(*) n FROM task_events WHERE field='status' AND new_value='hecha'").get()!.n,1);
});

test("rechaza otra cuenta, firma incorrecta, datos repetidos y vencidos", async () => {
  const h = setup();
  for(const auth of ["", h.sign(99), h.sign()+"&user=x", h.sign().replace("hash=","hash=f"), h.sign(CHAT,h.date-901)]) {
    assert.equal((await h.post({op:"list"},auth)).status,401);
  }
});

test("una vista anterior no pisa cambios del bot ni tareas de otro chat", async () => {
  const h = setup();
  await h.draft(); await h.confirm();
  const [t] = await h.list();
  assert.ok(t);
  await changeTask(t.id,{status:"en_espera"},h.deps);
  assert.equal((await h.post({...t,op:"done"})).status,409);
  h.raw.prepare("UPDATE tasks SET chat_id=99").run();
  assert.equal((await h.post({...t,op:"done"})).status,404);
  assert.deepEqual(await h.list(),[]);
});

test("la página pública no incluye tareas, datos firmados ni credenciales", async () => {
  const h = setup();
  await h.draft(); await h.confirm();
  const res = await miniApp(new Request("https://demo.test/ronda"), token, h.deps);
  assert.match(res.headers.get("cache-control")!, /no-store/);
  const html = await res.text();
  assert.ok(!html.includes(token) && !html.includes("reclamar BH"));
  assert.match(html, /X-Telegram-Init-Data/);
  assert.doesNotThrow(() => new Function(html.split('<script nonce="')[1]!.split('">')[1]!.split("</script>")[0]!));
});

type Harness = ReturnType<typeof setup>;
async function chart(h: Harness, episode=1) {
  const r=await h.post({op:"chart",episode});
  assert.equal(r.status,200);
  return r.json<{id:number;label:string;entryHead:number;taskHead:number;day:string;diagnoses:string|null;age:string|null;
    sex:string|null;ward:string|null;service:string|null;background:string|null;entries:{id:number;text:string}[];tasks:{id:number}[]}>();
}
type Chart = Awaited<ReturnType<typeof chart>>;
function add(e: Chart, kind:string,text:string) {
  return {op:"append",episode:e.id,label:e.label,head:kind==="pendiente"?e.taskHead:e.entryHead,kind,text};
}
function consult(e: Chart, ids:number[]){
  return {op:"consult",episode:e.id,label:e.label,head:e.entryHead,service:"Infectología",question:"Valorar evolución.",
    age:e.age,sex:e.sex,ward:e.ward,serviceAtEntry:e.service,diagnoses:e.diagnoses,includeBackground:false,ids};
}

test("el botón /ronda está condicionado al origen HTTPS y al chat autorizado", async()=>{
  const h=setup();
  const env={TELEGRAM_BOT_TOKEN:token,ALLOWED_USER_ID:String(CHAT),MINI_APP_ORIGIN:"https://prueba.test"} as Env;
  const get=()=>worker.fetch(new Request("https://prueba.test/ronda"),env);
  assert.equal((await get()).status,404);
  assert.equal(workerDeps(env).config.miniAppUrl,undefined);
  env.MINI_APP_ENABLED="1";
  assert.equal((await get()).status,200);
  assert.equal(workerDeps({...env,MINI_APP_ORIGIN:"http://prueba.test"}).config.miniAppUrl,undefined);
  assert.equal(workerDeps({...env,MINI_APP_ORIGIN:"https://prueba.test/otra"}).config.miniAppUrl,undefined);
  h.deps.config=workerDeps(env).config;
  const other=textUpdate("/ronda_anterior");
  other.message.from.id++;
  await handleUpdate(other,h.deps);
  assert.equal(h.tg.sent.length,0);
  await handleUpdate(textUpdate("/ronda_anterior"),h.deps);
  const sent=h.tg.sent[0]!;
  assert.equal(sent.opts?.miniAppUrl,"https://prueba.test/ronda");
  let markup:unknown;
  const fakeFetch=async (_url:unknown,request?:RequestInit)=>{
    markup=JSON.parse(String(request?.body)).reply_markup;
    return Response.json({ok:true,result:{message_id:1}});
  };
  const tg=new HttpTelegramClient(token,fakeFetch as typeof fetch);
  await tg.sendMessage(CHAT,sent.text,sent.opts);
  const keyboard=sent.opts?.keyboard;
  assert.ok(keyboard?.length);
  assert.match(sent.text,/jornada|ronda/i);
  const expected={inline_keyboard:[[{text:"Abrir Ronda MD",web_app:{url:sent.opts!.miniAppUrl}}],...keyboard]};
  assert.deepEqual(markup,expected);
  await tg.editMessage(CHAT,1,sent.text,keyboard,sent.opts!.miniAppUrl);
  assert.deepEqual(markup,expected);
});

test("ingreso y resultado desde Telegram aparecen en ficha aun sin pendientes",async()=>{
  const h=setup();
  await handleUpdate(textUpdate("/nuevo XYZ 58"),h.deps);
  const data=await (await h.post({op:"list"})).json<{episodes:{id:number;alias:string}[]}>();
  const e=data.episodes.find(x=>x.alias==="XYZ")!;
  assert.ok(e);
  await handleUpdate(callback("p:w:"+e.id+":r"),h.deps);
  const prompt=h.tg.sent.at(-1)!;
  const m=textUpdate("Creatinina 2.30 mg/dL");
  await handleUpdate({...m,message:{...m.message,reply_to_message:{...m.message,message_id:prompt.id}}},h.deps);
  const view=await chart(h,e.id);
  assert.equal(view.entries[0]?.text,"Creatinina 2.30 mg/dL");
  assert.equal(view.tasks.length,0);
  assert.equal((await chart(h)).entries.length,0);
});

test("antecedentes, evolución y resultado de la Mini App llegan al registro del bot",async()=>{
  const h=setup();
  const e=await chart(h);
  const edit={op:"background",episode:e.id,label:e.label,previous:null,text:"Antecedente ficticio"};
  assert.equal((await h.post(edit)).status,200);
  assert.equal((await h.post({...edit,text:"Sobrescribir"})).status,409);
  assert.equal((await h.deps.repo.getEpisode(e.id))?.background,edit.text);
  for(const [kind,text] of [["clinico","Sin tos ni fiebre"],["resultado","K 4.1 mmol/L"]] as const) {
    const body=add(await chart(h),kind,text);
    assert.deepEqual((await Promise.all([h.post(body),h.post(body)])).map(r=>r.status).sort(),[200,409]);
  }
  await handleUpdate(callback("p:g:1:"),h.deps);
  const result=h.tg.edits.at(-1)!.text;
  assert.match(result,/Sin tos ni fiebre/);
  assert.match(result,/K 4.1 mmol\/L/);
  assert.equal((await chart(h)).entries.length,2);
  assert.equal((await h.deps.repo.listInbox(CHAT)).length,0);
});

test("cambio de cama, reutilización y reingreso no mezclan historias",async()=>{
  const h=setup(), repo=h.deps.repo, now=h.deps.now();
  const e=await chart(h);
  await h.post(add(e,"resultado","Resultado A"));
  const stale=add(await chart(h),"clinico","Dato sin verificar");
  await repo.moveBed(1,"80",now);
  assert.equal((await h.post(stale)).status,409);
  assert.equal((await chart(h)).entries[0]?.text,"Resultado A");
  const replacement=await repo.createPatient(CHAT,"A","90",now);
  assert.ok(replacement.ok);
  assert.deepEqual((await chart(h,replacement.episode.id)).entries,[]);
  const before=await chart(h);
  await repo.discharge(e.id,now);
  assert.equal((await h.post(add(before,"pendiente","gestión"))).status,409);
  const after=await repo.admit(1,"80",now);
  assert.ok(after.ok);
  assert.deepEqual((await chart(h,after.episode.id)).entries,[]);
});

test("la cuenta autorizada no puede leer ni anotar en otro chat",async()=>{
  const h=setup(), other=await h.deps.repo.createPatient(91,"FIC","90",h.deps.now());
  assert.ok(other.ok);
  for(const op of ["chart","append","consult","background"]){
    assert.equal((await h.post({op,episode:other.episode.id})).status,404);
  }
  assert.doesNotMatch(await (await h.post({op:"list"})).text(),/FIC/);
});

test("IC usa solo los datos elegidos, respeta certeza y no agrega la nota multicama",async()=>{
  const h=setup(), now=h.deps.now(), repo=h.deps.repo;
  const id=await repo.insertLinkedNote({chatId:CHAT,messageId:400,episodeId:1,text:"A se descartó TEP. B dato ajeno",sentAt:now,receivedAt:now});
  const item=await repo.insertEntry({chatId:CHAT,episodeId:1,text:"TEP",source:"pase",kind:"impresion",certainty:"descartada",noteId:id,observedAt:now},now);
  await h.post(add(await chart(h),"clinico","texto excluido"));
  await h.post(add(await chart(h,2),"resultado","otro ingreso"));
  await repo.setRecordField(1,"background","antecedente reservado",now);
  const e=await chart(h);
  assert.doesNotMatch(JSON.stringify(e),/dato ajeno/);
  const body=consult(e,[item]);
  const res=await h.post(body);
  assert.equal(res.status,200);
  const draft=await res.json<{written:string;oral:string;facts:unknown[]}>();
  for(const s of [draft.written,draft.oral]){
    assert.match(s,/Descartada \(Dr\): TEP/);
    assert.doesNotMatch(s,/dato ajeno|texto excluido|otro ingreso|reservado|urgente/i);
  }
  assert.equal(draft.facts.length,1);
  assert.equal((await h.post({...body,ids:[(await chart(h,2)).entryHead]})).status,409);
  await h.post(add(e,"clinico","Nueva anotación"));
  assert.equal((await h.post(body)).status,409);
  assert.deepEqual(await h.list(),[]);
  assert.equal((h.deps.ai as FakeAi).calls,0);
  assert.equal(h.tg.sent.length,0);
});

test("jornada ordena plazos de camas distintas y sincroniza avisos, espera y reapertura",async()=>{
  const h=setup(),e=await chart(h);
  for(const [i,name] of [[1,"IC infecto"],[2,"Entregar BH"],[3,"Sin hora"]] as const){
    const body=add(await chart(h,i),"pendiente",name);
    assert.equal((await h.post(body)).status,200);
    assert.equal((await h.post(body)).status,409);
  }
  await handleUpdate(textUpdate("/pendientes"),h.deps);
  assert.match(h.tg.sent.at(-1)!.text,/Entregar BH/);
  for(const [i,t] of (await h.list()).slice(0,2).entries()){
    const deadline={...t,op:"deadline",day:e.day,when:"hoy",relation:"antes_de",hhmm:i===0?"11:00":"10:00"};
    assert.equal((await h.post({...deadline,hhmm:"24:00"})).status,400);
    assert.equal((await h.post(deadline)).status,200);
    assert.equal((await h.deps.repo.getTask(t.id))?.due_at,i===0?"2026-12-05T17:00:00.000Z":"2026-12-05T16:00:00.000Z");
    assert.equal((await h.deps.repo.activeReminders(t.id)).length,2);
  }
  assert.deepEqual((await h.list()).map(t=>t.action),["Entregar BH","IC infecto","Sin hora"]);
  const first=(await h.list())[0]!;
  assert.equal((await h.post({...first,op:"wait"})).status,200);
  await handleUpdate(textUpdate("/espera"),h.deps);
  assert.match(h.tg.sent.at(-1)!.text,/Entregar BH/);
  assert.equal((await h.post({...(await h.list())[0],op:"done"})).status,200);
  const {finished}=await (await h.post({op:"list"})).json<{finished:Record<string,unknown>[]}>();
  assert.equal((await h.post({...finished[0],op:"reopen"})).status,200);
  assert.equal((await h.deps.repo.activeReminders(first.id)).length,2);
  const clear={...(await h.list())[0],op:"deadline",day:e.day,clear:true};
  assert.equal((await h.post(clear)).status,200);
  assert.equal((await h.deps.repo.activeReminders(first.id)).length,0);
  h.clock.now=new Date("2026-12-06T06:01:00Z");
  assert.equal((await h.post({...(await h.list())[0],op:"deadline",day:e.day,clear:true})).status,409);
});

test("los atajos de ficha e IC apuntan al ingreso incluso si otro paciente ocupa la cama",async()=>{
  const h=setup();
  h.deps.config.miniAppUrl="https://prueba.test/ronda";
  // F1: /ronda A abre la ficha rápida en Telegram; su botón 📱 Mini App apunta a la ficha de ese ingreso.
  await handleUpdate(textUpdate("/ronda A"),h.deps);
  const ficha=h.tg.sent.at(-1)!;
  assert.equal(ficha.opts?.html,true);
  assert.match(ficha.text,/^<b>🛏 Cama 90 · A<\/b>/);
  assert.equal(ficha.opts?.keyboard?.flat().find(b=>b.web_app)?.web_app?.url,"https://prueba.test/ronda?ficha=1");
  await handleUpdate(textUpdate("/ic cama 90"),h.deps);
  const link=h.tg.sent.at(-1)?.opts?.miniAppUrl;
  assert.equal(link,"https://prueba.test/ronda?ic=1");
  await h.deps.repo.moveBed(1,"81",h.deps.now());
  await h.deps.repo.createPatient(CHAT,"A","90",h.deps.now());
  assert.equal((await chart(h,Number(new URL(link!).searchParams.get("ic")))).label,"A · cama 81");
  for(const command of ["/ic A","/ronda A","/ic 404","/ic"]){
    await handleUpdate(textUpdate(command),h.deps);
    assert.equal(h.tg.sent.at(-1)?.opts?.miniAppUrl,undefined);
  }
});

test("rechaza estado y plazo obsoletos aun si dos cambios comparten milisegundo",async()=>{
  const h=setup();
  await h.post(add(await chart(h),"pendiente","Reclamar informe"));
  const task=(await h.list())[0]!;
  await changeTask(task.id,{due_text:"mañana"},h.deps);
  assert.equal((await h.post({...task,op:"done"})).status,409);
  const fresh=(await h.list())[0]!;
  await h.deps.repo.moveBed(1,"22",h.deps.now());
  assert.equal((await h.post({...fresh,op:"done"})).status,409);
  assert.equal((await h.deps.repo.getTask(task.id))?.status,"pendiente");
});

test("una referencia sin vincular nunca se presenta como ficha ni se confunde con otra tarea",async()=>{
  const h=setup();
  await h.draft();await h.confirm();
  h.raw.prepare("UPDATE tasks SET episode_id=NULL, patient='cama 1'").run();
  const [t]=await h.list();
  assert.ok(t);
  assert.equal(t.label,"Sin vincular · cama 1");
  assert.equal((await chart(h,1)).tasks.length,0);
  h.raw.prepare("UPDATE tasks SET patient='cama 2'").run();
  assert.equal((await h.post({...t,op:"done"})).status,409);
  const [current]=await h.list();
  assert.equal(current?.label,"Sin vincular · cama 2");
  assert.equal((await h.post({...current,op:"done"})).status,200);
});

test("el resumen de la página y /ronda distinguen espera, hoy, mañana y borradores",async()=>{
  const h=setup();
  h.deps.config.miniAppUrl="https://prueba.test/ronda";
  const read=async()=> (await h.post({op:"list"})).json<{
    tasks:Array<{id:number;action:string;since?:string;followup?:string;dueToday:boolean}>;
    summary:{pending:number;waiting:number;dueToday:number;overdue:number;draftUndecided:number;inbox:number;doneToday:number}
  }>();
  for(const [id,action,when] of [[1,"Revisar solicitud","hoy"],[2,"Llevar orden","hoy"],[3,"Recoger informe","mañana"]] as const){
    const e=await chart(h,id);
    assert.equal((await h.post(add(e,"pendiente",action))).status,200);
    const row=(await h.list()).find(t=>t.action===action)!;
    const r=await h.post({...row,op:"deadline",day:e.day,when,relation:"antes_de",hhmm:id===1?"06:00":"10:00"});
    assert.equal(r.status,200);
  }
  const first=(await h.list())[0]!;
  assert.equal((await read()).summary.overdue,1);
  assert.equal((await h.post({...first,op:"wait"})).status,200);
  const when=await setFollowup((await h.deps.repo.getTask(first.id))!,60,h.deps);
  await h.draft();
  await handleUpdate(textUpdate("Pendiente general de prueba"),h.deps);
  const b=await read();
  assert.equal(b.summary.pending,2);
  assert.equal(b.summary.waiting,1);
  assert.equal(b.summary.overdue,1);
  assert.equal(b.summary.dueToday,1);
  assert.equal(b.summary.draftUndecided,1);
  assert.equal(b.summary.inbox,1);
  assert.deepEqual(b.tasks.filter(t=>t.dueToday).map(t=>t.action),["Llevar orden"]);
  const waiting=b.tasks.find(t=>t.id===first.id)!;
  assert.equal(waiting.followup,when!.toISOString());
  assert.equal(waiting.since,h.deps.now().toISOString());
  await handleUpdate(textUpdate("/ronda_anterior"),h.deps);
  const msg=h.tg.sent.at(-1)!;
  assert.match(msg.text,/2 pendientes · 🔴 1 vencida · ⏰ 1 con hora hoy · ⏸ 1 en espera/);
  assert.ok(msg.opts?.miniAppUrl && msg.opts.keyboard?.flat().some(b=>b.callback_data==="v:r:1"));
  assert.equal((await h.post({...waiting,op:"done"})).status,200);
  assert.equal((await read()).summary.doneToday,1);
  assert.equal((await h.deps.repo.activeReminders(first.id)).length,0);
});
