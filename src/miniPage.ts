// No patient information is embedded in the public shell.
export const page = (nonce: string) => `<!doctype html>
<html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ronda MD · Mi jornada</title>
<style>
*{box-sizing:border-box}body{margin:auto;padding:20px;max-width:680px;background:#f4f7f8;color:#153c4b;font:16px/1.45 system-ui}
header,article{display:flex;align-items:center;justify-content:space-between;gap:14px}
strong{font-size:21px}span,small{color:#096859}h1{font-size:26px;margin-bottom:0}h2{font-size:17px;margin:0;padding:14px;background:#e2f3ee}
section{background:white;border:1px solid #dfe8ea;border-radius:15px;margin:16px 0;overflow:hidden}
article{padding:14px}article+article{border-top:1px solid #dfe8ea}div,h2{overflow-wrap:anywhere}
button{background:#087867;color:white;border:none;border-radius:10px;padding:12px;font:600 14px system-ui}
button:disabled{opacity:.55}small{display:block;margin-top:5px}dialog{border:0;border-radius:16px;max-width:min(90%,420px);color:inherit;overflow-wrap:anywhere}dialog::backdrop{background:#1236}#cancel{background:#edf3f5;color:inherit}
</style>
<header><strong>Ronda <span>MD</span></strong><button id="reload">Actualizar</button></header>
<h1>Mi jornada</h1><p id="notice" role="status">Abriendo desde Telegram…</p><main></main>
<dialog><h2>¿Marcar como hecha?</h2><p></p><button id="cancel">Cancelar</button> <button id="done">Sí, hecha</button></dialog>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<script nonce="${nonce}">
const tg=window.Telegram?.WebApp, el=s=>document.querySelector(s);
const main=el('main'), notice=el('#notice'), modal=el('dialog');
let busy=false, selected;
function add(parent,tag,text){
 const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
}
function draw(data){
 main.replaceChildren();
 const groups=new Map();
 for(const t of data.tasks){
   if(!groups.has(t.episode)){
     const section=add(main,'section','');
     add(section,'h2',t.label||'Sin ficha vinculada');groups.set(t.episode,section);
   }
   const row=add(groups.get(t.episode),'article','');
   const body=add(row,'div',t.action);
   add(body,'small',[t.status==='en_espera'?'En espera':'Pendiente',t.due].filter(Boolean).join(' · '));
   add(row,'button','Hecha').onclick=()=>{
     if(busy)return;
     selected=t;modal.querySelector('p').textContent=(t.label||'Sin ficha')+' · '+t.action;modal.showModal();
   };
 }
 notice.textContent=data.more?'Primeras 100 tareas abiertas':data.tasks.length+' por resolver · '+new Date().toLocaleTimeString('es-HN');
}
async function request(body){
 const res=await fetch('/ronda',{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Init-Data':tg.initData},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
 if(!res.ok)throw res.status;
 return res.json();
}
async function sync(task){
 if(busy||modal.open||document.hidden)return;
 busy=true;el('#reload').disabled=true;
 try{
   if(task)await request({...task,op:'done'});
   draw(await request({op:'list'}));
 }catch(e){
   main.replaceChildren();
   notice.textContent=e===401?'Volvé a abrir la app desde Telegram.':e===409?'La tarea cambió. Actualizá antes de continuar.':'No se pudo verificar el estado. Tocá Actualizar.';
 }finally{busy=false;el('#reload').disabled=false}
}
el('#cancel').onclick=()=>modal.close();
el('#done').onclick=()=>{modal.close();sync(selected)};
if(tg?.initData){
 tg.ready();el('#reload').onclick=()=>sync();
 document.addEventListener('visibilitychange',()=>sync());
 setInterval(()=>sync(),30000);sync();
}else{notice.textContent='Abrí Mi jornada desde el menú del bot de Telegram.';el('#reload').hidden=true}
</script></html>`;
