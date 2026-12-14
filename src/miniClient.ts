// Client embedded by the Worker. All clinical text goes through textContent or form values.
export const miniClient = String.raw`
'use strict';
const tg=window.Telegram?.WebApp, el=s=>document.querySelector(s);
const main=el('main'), notice=el('#notice'), modal=el('dialog'), reload=el('#reload');
let screen='Jornada', tab='Por hora', episode=null, board, chart, busy=false, expired=false, filter='';
let openConsult=false;
const title=t=>[t.label||'General',t.episode?'Ingreso #'+t.episode:''].filter(Boolean).join(' · ');
const add=(root,tag,text='',cls='')=>{
 const n=document.createElement(tag); n.textContent=text; n.className=cls; root.append(n);return n;
};
function button(root,text,action,cls=''){
 const b=add(root,'button',text,cls);b.type='button';
 b.onclick=()=>{if(!busy&&!expired)action()};return b;
}
function field(root,title,tag='input',value='',max=1000){
 const label=add(root,'label',title), f=add(label,tag);
 f.value=value;f.maxLength=max;f.autocomplete='off';return f;
}
function choose(root,title,options,current){
 const s=field(root,title,'select');
 for(const [value,name] of options)add(s,'option',name).value=value;
 if(current)s.value=current;return s;
}
function tabs(root,values,current,action){
 const nav=add(root,'nav','','tabs');
 for(const label of values)button(nav,label,()=>action(label),current===label?'on':'').setAttribute('aria-pressed',String(label===current));
}
function box(root,text){
 const section=add(root,'section');if(text)add(section,'h2',text);return section;
}
function when(date){
 return new Intl.DateTimeFormat('es-HN',{timeZone:board.tz,day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(date));
}
function dialog(text){
 modal.replaceChildren();const h=add(modal,'div','','between');
 add(h,'h2',text);button(h,'×',()=>modal.close(),'close').setAttribute('aria-label','Cerrar');
 if(!modal.open)modal.showModal();modal.scrollTop=0;
}
function alertBox(text){
 let box=modal.querySelector('.warn');
 if(!box)box=add(modal,'p','','warn');
 box.textContent=text;box.scrollIntoView({block:'nearest'});
}
const foot=()=>add(modal,'div','','foot');
function confirmAction(titleText,info,data){
 dialog(titleText);add(modal,'p',info,'pre');
 const actions=add(modal,'div','','flex');
 button(actions,'Cancelar',()=>modal.close());
 button(actions,'Confirmar',()=>sync(data),'primary');
}
function navigate(id=null,view='Jornada'){
 if(busy)return;
 if(modal.open)modal.close();
 openConsult=false;screen=view;episode=id;filter='';tab=id?'Resumen':'Por hora';chart=null;
 main.replaceChildren();window.scrollTo(0,0);sync();
}
function switchTab(value){tab=value;draw()}
function taskLine(root,t,identity=true){
 const b=button(root,'',()=>manageTask(t),'row cardrow');
 const clock=add(b,'span',t.time||'—','clock'+(t.overdue?' late':''));
 if(t.status==='hecha')clock.textContent='✓';
 const body=add(b,'div','','grow');
 if(identity)add(body,'small',title(t));
 add(body,'div',t.action);
 add(body,'small',[t.status==='hecha'?'Hecha':t.status==='en_espera'?'En espera':'Pendiente',t.overdue?'Venció':'',t.due].filter(Boolean).join(' · '));
 if(t.status==='en_espera'&&t.since)add(body,'small','Desde '+when(t.since)+(t.followup?' · Seguimiento '+when(t.followup):' · Sin seguimiento'));
 add(b,'span','›','chev');
}
function taskGroup(root,name,tasks,identity=true){
 if(!tasks.length)return;
 add(root,'div',name+' · '+tasks.length,'eyebrow');
 const s=box(root);for(const t of tasks)taskLine(s,t,identity);
}
function manageTask(t){
 dialog(title(t));add(modal,'p',t.action,'pre');
 add(modal,'small',t.due||'Sin hora límite');
 const actions=add(modal,'div','','flex');
 const op=(name,verb)=>button(actions,name,()=>confirmAction(name,title(t)+'\n'+t.action,{...t,op:verb}),verb==='done'?'primary':'');
 if(t.status!=='hecha'){
   op('Marcar hecha','done');
   if(t.status==='en_espera')op('Volver a pendientes','reopen');else op('En espera','wait');
   button(actions,'Editar plazo',()=>deadline(t));
 }else op('Reabrir','reopen');
 if(t.episode)button(modal,'Abrir ficha',()=>navigate(t.episode,'Pacientes'),'quiet wide');
}
function deadline(t){
 dialog('Plazo · '+title(t));add(modal,'p',t.action);
 add(modal,'small','Actual · '+(t.due||'Sin hora')+' · '+board.tz);
 const day=choose(modal,'Día',[['','Elegí el día'],['hoy','Hoy'],['mañana','Mañana']]);
 const type=choose(modal,'Plazo',[['antes_de','Antes de las'],['a_las','A las']],t.kind);
 const time=field(modal,'Hora');time.type='time';time.value=t.time||'';
 const data={...t,op:'deadline',day:board.day};
 button(modal,'Revisar plazo',()=>{
   if(!day.value||!time.value)return alertBox('Indicá el día y la hora.');
   confirmAction('¿Guardar plazo?',title(t)+'\n'+t.action+'\n'+day.value+' · '+type.selectedOptions[0].text+' '+time.value+' · '+board.tz,
     {...data,when:day.value,hhmm:time.value,relation:type.value});
 },'primary wide');
 if(t.at||t.due)button(modal,'Quitar plazo',()=>confirmAction('¿Quitar plazo?',title(t)+'\n'+t.action+'\nSe cancelarán los avisos del plazo anterior.',{...data,clear:true}),'quiet wide');
}
function jornada(){
 const t=board.tasks;
 const hero=add(main,'div','','hero');
 add(hero,'div','Mi jornada · '+board.tz,'eyebrow');
 add(hero,'h1',t.length+(board.more?'+':'')+' por resolver');
 const pending=t.filter(x=>x.status==='pendiente'),waiting=t.filter(x=>x.status==='en_espera');
 const next=pending.find(x=>x.dueToday),s=board.summary;
 add(hero,'p',[s.overdue===1?'1 vencido':s.overdue+' vencidos',s.dueToday+' con hora hoy',s.waiting+' en espera'].join(' · '));
 if(s.doneToday)add(hero,'p',s.doneToday===1?'1 hecha hoy':s.doneToday+' hechas hoy');
 if(next)button(hero,'Próximo · '+next.due+' · '+(next.label||'General')+' · '+next.action,()=>manageTask(next));
 if(s.inbox||s.draftUndecided)add(main,'p',[s.inbox?'Sin procesar en /bandeja · '+s.inbox:'',s.draftUndecided?'Propuestas por confirmar en el bot · '+s.draftUndecided:''].filter(Boolean).join(' · '),'warn');
 tabs(main,['Por hora','Por cama','En espera','Hechas'],tab,switchTab);
 if(board.more)add(main,'p','Se muestran las primeras 100 tareas abiertas. Consultá también las fichas.','warn');
 if(tab==='Hechas'){
   taskGroup(main,'Últimas completadas',board.finished);
   if(!board.finished.length)box(main,'Sin tareas completadas');
 }else if(tab==='En espera'){
   taskGroup(main,'En espera',waiting);if(!waiting.length)box(main,'Nada en espera');
 }else if(tab==='Por cama'){
   const groups=new Map(board.episodes.map(e=>[e.id,[]]));
   for(const x of t){if(!x.episode)continue;if(!groups.has(x.episode))groups.set(x.episode,[]);groups.get(x.episode).push(x)}
   for(const group of groups.values())if(group.length)taskGroup(main,title(group[0]),group,false);
   taskGroup(main,'Generales',t.filter(x=>!x.episode&&!x.label),false);
   taskGroup(main,'Por vincular en /vincular',t.filter(x=>!x.episode&&x.label));
 }else{
   taskGroup(main,'Vencidos',pending.filter(x=>x.overdue));
   taskGroup(main,'Con hora hoy',pending.filter(x=>x.dueToday));
   taskGroup(main,'Próximos días',pending.filter(x=>x.at&&!x.overdue&&!x.dueToday));
   taskGroup(main,'Sin hora confirmada',pending.filter(x=>!x.at));
   taskGroup(main,'En espera',waiting);
 }
 if(!t.length&&['Por cama','Por hora'].includes(tab))add(box(main,'Sin pendientes'),'p','Las tareas confirmadas en Telegram aparecerán aquí.');
}
function patients(){
 add(main,'h1','Pacientes');
 add(main,'p',board.episodes.length+' ingresos activos · Orden por cama','muted');
 const f=add(main,'input');f.placeholder='Buscar cama, sala o alias';f.setAttribute('aria-label',f.placeholder);f.value=filter;
 const s=box(main);
 function list(){
   s.replaceChildren();
   for(const e of board.episodes){
     if(![e.alias,e.bed,e.ward,e.label].join(' ').toLowerCase().includes(filter.toLowerCase()))continue;
     const b=button(s,'',()=>navigate(e.id,'Pacientes'),'cardrow row');
     add(b,'span',e.bed||'—','bed');
     const body=add(b,'div','','grow');
     add(body,'b',e.alias+' · #'+e.id);
     add(body,'small',[e.age,e.service,e.ward].filter(Boolean).join(' · '));
     const count=board.tasks.filter(t=>t.episode===e.id).length;
     add(b,'span',board.more?'Ver ficha':count+' pend.','pill');
   }
   if(!s.children.length)add(s,'p',filter?'Sin coincidencias':'Registrá un ingreso en Telegram con /nuevo.');
 }
 f.oninput=()=>{filter=f.value;list()};list();
 if(board.moreEpisodes)add(main,'p','Solo se muestran los primeros 100 ingresos activos.','warn');
}
function fact(root,x){
 const f=add(root,'article','','fact');add(f,'small',x.title+' · '+when(x.at)+' · '+x.source);add(f,'p',x.text);
}
function timeline(root,items){
 if(!items.length){add(root,'p','Sin datos registrados.','muted');return}
 for(const x of items)fact(root,x);
}
function patient(){
 const e=chart,active=e.status==='activo';
 const hero=add(main,'div','','hero');
 add(hero,'div',(active?'Ingreso':'Egreso registrado')+' #'+e.id+' · '+(e.admitted||'Ficha abierta '+when(e.opened)),'eyebrow');
 add(hero,'h1',e.label);add(hero,'p',[e.sex,e.age,e.ward,e.service,e.weight,e.bsa&&'SC '+e.bsa].filter(Boolean).join(' · '));
 if(active){
   const actions=add(hero,'div','','flex');
   button(actions,'＋ Anotar',()=>writeEntry(e));button(actions,'Preparar IC',()=>consult(e));
 }
 tabs(main,['Resumen','Evolución','Resultados','Pendientes'],tab,switchTab);
 if(e.moreEntries)add(main,'p','Se muestran los últimos 300 registros agregados.','warn');
 if(tab==='Resumen'){
   const grid=add(main,'div','','grid'), left=add(grid,'div'),right=add(grid,'div');
   const s=box(left,'Diagnósticos consignados');add(s,'p',e.diagnoses||'Sin registrar','pre');
   const b=box(left,'Antecedentes');add(b,'p',e.background||'Sin registrar','pre');
   if(active)button(b,'Editar antecedentes',()=>background(e),'quiet');
   const latest=box(right,'Últimos cambios');timeline(latest,e.entries.slice(0,3));
   button(latest,'Ver evolución',()=>switchTab('Evolución'),'quiet');
   const todo=box(right,'Pendientes · '+e.tasks.length+(e.more?'+':''));
   for(const t of e.tasks.slice(0,3))taskLine(todo,t,false);
   if(e.tasks.length>3)button(todo,'Ver todos',()=>switchTab('Pendientes'),'quiet');
 }else if(tab==='Pendientes'){
   const s=box(main,'Tareas abiertas');
   if(e.more)add(s,'p','Primeras 100 tareas.','warn');
   if(!e.tasks.length)add(s,'p','Sin tareas abiertas.');
   for(const t of e.tasks)taskLine(s,t,false);
 }else{
   const results=tab==='Resultados';
   const s=box(main,results?'Resultados confirmados':'Registro del ingreso');
   add(s,'small','Más recientes primero · Fecha de la nota y fuente');
   timeline(s,e.entries.filter(x=>!results||x.kind==='resultado'));
 }
}
function background(e){
 dialog('Antecedentes · '+e.label);
 add(modal,'p','Este dato del paciente se comparte con sus otros ingresos.','muted');
 const f=field(modal,'Antecedentes completos','textarea',e.background||'',600);
 button(modal,'Revisar cambio',()=>{
   const text=f.value.trim();
   if(!text||text===e.background||/^[-—]$/.test(text))return alertBox('Escribí los antecedentes actualizados.');
   confirmAction('¿Reemplazar antecedentes?',e.label+' · #'+e.id+'\n'+text,{op:'background',episode:e.id,label:e.label,previous:e.background,text});
 },'primary wide');
}
function writeEntry(e){
 dialog('Anotar · '+e.label+' · #'+e.id);
 const type=choose(modal,'Guardar como',[['pendiente','Pendiente'],['clinico','Evolución · nota propia'],['resultado','Resultado'],['indicacion','Indicación del pase'],['motivo','Motivo del pase']]);
 const f=field(modal,'Texto para este ingreso','textarea');
 add(modal,'small','Se guarda tal como lo escribás, con la hora del registro. Anotá un dato por vez. Los plazos se fijan desde la tarea.');
 button(modal,'Revisar',()=>{
   const text=f.value.trim();if(!text)return alertBox('Falta el texto.');
   confirmAction('¿Guardar en '+e.label+'?', 'Ingreso #'+e.id+' · '+type.selectedOptions[0].text+'\n'+text,
     {op:'append',episode:e.id,label:e.label,kind:type.value,text,head:type.value==='pendiente'?e.taskHead:e.entryHead});
 },'primary wide');
}
function consult(e,previous={}){
 dialog('Preparar IC · '+e.label+' · #'+e.id);
 if(!e.entries.length){
   add(modal,'p','Anotá primero los datos clínicos que respaldan la solicitud.');
   button(modal,'Anotar',()=>writeEntry(e),'primary');return;
 }
 const service=field(modal,'Servicio solicitado','input',previous.service||'',80);
 service.placeholder='Ej. Infectología';
 const q=field(modal,'Motivo y pregunta para el servicio','textarea',previous.question||'',500);
 add(modal,'small','Escribí lo indicado por el equipo. El horario de recepción no justifica urgencia clínica.');
 add(modal,'h2','Datos para presentar');
 add(modal,'p','Se incluyen los diagnósticos consignados y los datos generales. Elegí hasta 30 registros.','muted');
 function check(text,checked,meta){
   const label=add(modal,'label','','choice');
   const c=add(label,'input');c.type='checkbox';c.checked=checked;
   const b=add(label,'span');add(b,'small',meta);add(b,'span',text);return c;
 }
 const bg=e.background&&check(e.background,!!previous.includeBackground,'Antecedentes');
 const choices=e.entries.map(x=>[x.id,check(x.text,previous.ids?.includes(x.id)||false,x.title+' · '+when(x.at)+' · '+x.source)]);
 button(foot(),'Preparar borrador',async()=>{
   const ids=choices.filter(x=>x[1].checked).map(x=>x[0]);
   if(!q.value.trim()||!service.value.trim()||!ids.length||ids.length>30)return alertBox('Indicá servicio, motivo y entre 1 y 30 registros.');
   const data={op:'consult',episode:e.id,label:e.label,ids,service:service.value.trim(),question:q.value.trim(),
    head:e.entryHead,age:e.age,sex:e.sex,serviceAtEntry:e.service,ward:e.ward,diagnoses:e.diagnoses,includeBackground:!!bg?.checked,background:bg?.checked?e.background:null};
   busy=true;
   try{
     const draft=await request(data);
     if(modal.open&&!expired)showIC(e,data,draft);
   }catch(error){handleError(error)}
   finally{busy=false}
 },'primary wide');
}
function showIC(e,data,draft,mode='Oral'){
 dialog('IC · '+data.service);
 add(modal,'small',e.label+' · #'+e.id+' · Borrador para revisar. No se envía ni cambia pendientes.');
 tabs(modal,['Oral','Escrita','Fuentes','Preguntas'],mode,next=>showIC(e,data,draft,next));
 if(mode==='Fuentes'){
   add(modal,'p','Motivo escrito por vos. Datos generales y diagnósticos de la ficha'+(data.includeBackground?' con antecedentes.':'.'),'muted');
   for(const x of draft.facts){const s=add(modal,'div','','fact');add(s,'small',x.at+' · '+x.title+' · '+x.source);add(s,'p',x.text)}
 }else if(mode==='Preguntas'){
   for(const p of draft.prompts)add(modal,'p',p,'fact');
 }else{
   const key=mode==='Oral'?'oral':'written';
   const f=field(modal,mode==='Oral'?'Guion para presentar':'Solicitud de interconsulta','textarea',draft[key],50000);f.id='out';
   f.oninput=()=>{draft[key]=f.value};
   add(modal,'small','Edición temporal. Las fuentes corresponden al borrador original.');
   const copy=button(modal,'Copiar texto',async()=>{
     try{await navigator.clipboard.writeText(f.value);copy.textContent='Copiado'}
     catch{f.focus();f.select();copy.textContent='Seleccionado · Usá Copiar'}
   },'primary wide');
 }
 button(modal,'Volver a elegir datos',()=>consult(e,data),'quiet wide');
}
function draw(){
 const nav=el('.bar');nav.replaceChildren();
 for(const view of ['Jornada','Pacientes'])button(nav,view,()=>navigate(null,view),screen===view?'on':'');
 main.replaceChildren();
 if(chart)patient();else if(screen==='Pacientes')patients();else jornada();
}
async function request(body){
 const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),12000);
 try{
   const res=await fetch('/ronda',{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Init-Data':tg.initData},body:JSON.stringify(body),signal:controller.signal});
   if(!res.ok)throw res.status;
   return await res.json();
 }finally{clearTimeout(timeout)}
}
function lock(){
 expired=true;modal.close();modal.replaceChildren();main.replaceChildren();el('.bar').replaceChildren();
 chart=null;board=null;notice.className='error';notice.textContent='Sesión vencida. Volvé a abrir /ronda en Telegram.';reload.hidden=true;
}
function handleError(error){
 if(error===401)return lock();
 if(modal.open)modal.close();
 main.replaceChildren();notice.className='error';window.scrollTo(0,0);
 notice.textContent=error===409?'Los datos cambiaron o la acción ya se aplicó. Actualizá y verificá antes de repetir.':
   error===400?'Revisá los campos y actualizá la vista.':
   error===404?'Ficha o tarea no disponible. Volvé a Jornada.':'No se pudo verificar el estado. Actualizá antes de repetir la acción.';
 if(error===404){episode=null;openConsult=false;screen='Jornada';tab='Por hora'}
}
async function sync(action){
 if(expired||busy||(!action&&(modal.open||document.hidden)))return;
 busy=true;reload.disabled=true;
 try{
   if(action){
     await request(action);modal.close();modal.replaceChildren();
     if(action.op==='append')tab=action.kind==='pendiente'?'Pendientes':action.kind==='resultado'?'Resultados':'Evolución';
   }
   const data=await request(episode?{op:'chart',episode}:{op:'list'});
   if(expired)return;
   board=data;chart=episode?data:null;
   notice.className='';
   notice.textContent=(action?'Guardado · ':'')+'Actualizado '+when(data.now);
   draw();
   if(openConsult&&chart){
     openConsult=false;
     if(chart.status==='activo')consult(chart);
     else notice.textContent='Este ingreso ya se cerró. Revisá la lista de pacientes.';
   }
 }catch(e){handleError(e)}
 finally{busy=false;reload.disabled=false}
}
if(tg?.initData){
 const params=new URLSearchParams(location.search);
 const target=Number(params.get('ic')||params.get('ficha'));
 if(Number.isSafeInteger(target)&&target>0){
   episode=target;screen='Pacientes';tab='Resumen';openConsult=params.has('ic');
 }
 tg.ready();tg.expand?.();reload.onclick=()=>sync();
 const expires=(Number(new URLSearchParams(tg.initData).get('auth_date'))+900)*1000;
 const check=()=>{if(Date.now()>expires)lock();else if(document.activeElement?.tagName!=='INPUT')sync()};
 setTimeout(lock,Math.max(0,Math.min(900000,expires-Date.now())));
 document.addEventListener('visibilitychange',check);
 setInterval(check,30000);
 check();
}else{notice.textContent='Abrí /ronda en el chat privado del bot de Telegram.';reload.hidden=true}
`;
