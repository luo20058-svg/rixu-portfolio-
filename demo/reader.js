'use strict';

globalThis.rixuPaperReader = (() => {
 let active, pdfModule;

 function panel(state) {
  return `<section class="reader panel">
   <header class="reader-head"><button class="btn" data-reader="back">${icon('left')} 常用论文</button>
   <h1>${esc(state.name)}</h1><span class="subdued" id="paper-status" role="status">正在打开 PDF…</span></header>
   <div class="reader-layout"><div class="reader-main">
    <div class="reader-tools">
     <button class="icon-btn" data-reader="prev" aria-label="上一页" disabled>${icon('left')}</button>
     <label class="paper-counter"><input type="number" min="1" value="1" aria-label="PDF 页码" id="paper-number" disabled><span id="paper-total">/ —</span></label>
     <button class="icon-btn" data-reader="next" aria-label="下一页" disabled>${icon('right')}</button>
     <button class="btn" data-reader="minus" aria-label="缩小 PDF">−</button><button class="btn" data-reader="plus" aria-label="放大 PDF">＋</button>
     <form class="paper-search"><input type="search" id="paper-query" placeholder="搜索原文" aria-label="搜索原文"><button class="btn" type="submit">查找下一处</button></form>
    </div><div class="paper-viewport" id="paper-viewport"><div class="paper-page" id="paper-page"></div></div>
   </div><aside class="reader-notes" aria-label="论文笔记">
    <div class="paper-notes-heading"><h2>论文笔记</h2><button class="btn" data-reader="reference" disabled>${icon('book')} 文献档案</button></div><div id="paper-selection" class="selection-card subdued">在 PDF 上选中文字，即可翻译或划重点。</div>
    <div class="reader-actions">
     <button class="btn" data-reader="highlight" disabled>高亮划重点</button>
     <button class="btn" data-reader="translate" disabled>翻译选中</button>
     <button class="btn" data-reader="extract" disabled>归纳重要数据</button>
    </div>
    <div id="paper-ai-result" aria-live="polite"></div>
    <div id="paper-notes"></div>
   </aside></div></section>`;
 }

 function restoreView() {
  view='papers';
  render();
 }

 function close() {
  if(!active)return;
  const current=active;
  active=null;
  current.opening?.destroy().catch(()=>{});
 }

 async function open(file) {
  if(!file)return;
  close();
  const state={name:file.name,page:1,zoom:1,selection:null,records:[],revision:0,queue:Promise.resolve()};
  state.file=file;
  active=state;
  el('#crumb').textContent='论文阅读';
  el('#view').innerHTML=panel(state);
  const viewport=el('#paper-viewport');
  viewport.addEventListener('pointerup',()=>capture(state));
  el('.paper-search').onsubmit=event=>{event.preventDefault();perform(state,()=>search(state))};
  el('#paper-number').onchange=event=>perform(state,()=>showPage(state,Number(event.currentTarget.value)));
  try {
   const bytes=new Uint8Array(await (await file.handle.getFile()).arrayBuffer());
   const id=await paperId(bytes);
   if(active!==state)return;
   state.key=id+'.json';
   state.folder=await getDir(store,['论文笔记'],true);
   const saved=await readJson(state.folder,state.key,{});
   state.records=Array.isArray(saved?.records)?saved.records:[];
   const {pdf,opening}=await openPDF(bytes);
   if(active!==state){await opening.destroy();return}
   state.opening=opening;
   state.doc=await state.opening.promise;
   if(active!==state)return;
   state.pdf=pdf;
   el('[data-reader=reference]').disabled=false;
   el('#paper-total').textContent='/ '+state.doc.numPages;
   const number=el('#paper-number');
   number.max=state.doc.numPages;number.disabled=false;
   listNotes(state);
   await showPage(state,Number(saved?.page)||1);
  } catch(err) {
   if(active!==state)return;
   const message=location.protocol==='file:'?'请从 Windows 桌面版或解压后的本地 AI 版打开论文。':
    err.name==='PasswordException'?'这份 PDF 需要密码。请解锁后再导入。':'无法打开这份 PDF。请检查文件是否完整。';
   el('#paper-status').textContent=message;
   el('#paper-page').textContent=message;
   throw err;
  }
 }

 function save(state) {
  const snapshot={page:state.page,records:[...state.records]};
  state.queue=state.queue.catch(()=>{}).then(()=>writeJson(state.folder,state.key,snapshot));
  return state.queue;
 }

 function whenOpen(state) {
  return active===state&&state.doc;
 }

 async function showPage(state,number) {
  if(!whenOpen(state))return;
  const page=Math.max(1,Math.min(state.doc.numPages,Math.trunc(number)||1));
  const revision=++state.revision;
  state.renderTask?.cancel();
  state.textTask?.cancel();
  state.selection=null;
  state.page=page;
  state.ready=false;
  el('#paper-number').value=page;
  el('[data-reader=prev]').disabled=page===1;
  el('[data-reader=next]').disabled=page===state.doc.numPages;
  el('#paper-status').textContent='正在加载第 '+page+' 页…';
  actionState(state);
  save(state).catch(error);
  try {
   const source=await state.doc.getPage(page);
   if(!whenOpen(state)||revision!==state.revision)return;
   const viewport=el('#paper-viewport');
   const base=source.getViewport({scale:1});
   const fit=Math.min(1.35,Math.max(.25,(viewport.clientWidth-28)/base.width));
   const ratio=Math.min(window.devicePixelRatio||1,2);
   const display=source.getViewport({scale:fit*state.zoom});
   const canvas=document.createElement('canvas'), layer=document.createElement('div');
   const sheet=el('#paper-page');
   sheet.replaceChildren(canvas,layer);
   sheet.style.width=display.width+'px';sheet.style.height=display.height+'px';
   sheet.style.setProperty('--scale-factor',display.scale);
   sheet.style.setProperty('--total-scale-factor',display.scale);
   canvas.width=Math.ceil(display.width*ratio);
   canvas.height=Math.ceil(display.height*ratio);
   layer.className='textLayer';
   state.renderTask=source.render({canvas,viewport:display,transform:[ratio,0,0,ratio,0,0]});
   state.textTask=new state.pdf.TextLayer({textContentSource:source.streamTextContent(),container:layer,viewport:display});
   await Promise.all([state.renderTask.promise,state.textTask.render()]);
   if(!whenOpen(state)||revision!==state.revision)return;
   state.ready=true;
   viewport.scrollTop=0;
   paintHighlights(state);
   el('#paper-status').textContent='第 '+page+' 页，共 '+state.doc.numPages+' 页';
   actionState(state);
  } catch(err) {
   if(active===state&&revision===state.revision&&err.name!=='RenderingCancelledException'&&err.name!=='AbortException'){
    el('#paper-status').textContent='这一页加载失败';
    throw err;
   }
  }
 }

 function actionState(state) {
  const quote=state.selection?.quote;
  el('#paper-selection').textContent=quote?quote.slice(0,260)+(quote.length>260?'…':''):'在 PDF 上选中文字，即可翻译或划重点。';
  el('[data-reader=highlight]').disabled=!quote;
  el('[data-reader=translate]').disabled=!quote||state.aiBusy;
  el('[data-reader=extract]').disabled=!state.ready||state.aiBusy;
 }

 function capture(state) {
  if(!whenOpen(state)||!state.ready)return;
  const selection=getSelection(), sheet=el('#paper-page'), layer=sheet.querySelector('.textLayer');
  if(!selection?.rangeCount||!layer)return;
  const range=selection.getRangeAt(0);
  if(!layer.contains(range.commonAncestorContainer))return;
  const quote=selection.toString().trim(), size=sheet.getBoundingClientRect();
  const rectangles=Array.from(range.getClientRects())
   .filter(rect=>rect.width>0&&rect.height>0)
   .map(rect=>[(rect.left-size.left)/size.width,(rect.top-size.top)/size.height,rect.width/size.width,rect.height/size.height]);
  state.selection=quote&&rectangles.length?{page:state.page,quote,rectangles}:null;
  actionState(state);
 }

 function paintHighlights(state) {
  const sheet=el('#paper-page');
  sheet.querySelector('.paper-marks')?.remove();
  const marks=document.createElement('div');marks.className='paper-marks';
  for(const record of state.records) {
   if(record.kind!=='highlight'||record.page!==state.page||!Array.isArray(record.rectangles))continue;
   for(const box of record.rectangles) {
    if(!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite))continue;
    const mark=document.createElement('i');
    [mark.style.left,mark.style.top,mark.style.width,mark.style.height]=box.map(value=>value*100+'%');
    if(state.focused===record.id)mark.classList.add('paper-mark-focus');
    marks.append(mark);
   }
  }
  marks.setAttribute('aria-hidden','true');sheet.append(marks);
 }

 const normalize=value=>value.normalize('NFKC').replace(/\s+/g,' ').trim();
 const numbers=value=>normalize(value).replace(/(?<=\d),(?=\d{3}\b)/g,'').match(/\d+(?:\.\d+)?/g)||[];

 async function pageText(state,page) {
  const documentPage=await state.doc.getPage(page);
  const contents=await documentPage.getTextContent();
  return contents.items.filter(item=>typeof item.str==='string').map(item=>item.str+(item.hasEOL?'\n':' ')).join('').trim();
 }

 async function search(state) {
  if(!whenOpen(state))return;
  const query=normalize(el('#paper-query').value).toLocaleLowerCase();
  if(!query)return;
  const start=state.query===query?(state.searchPage%state.doc.numPages)+1:state.page;
  state.query=query;
  el('#paper-status').textContent='正在查找…';
  for(let i=0;i<state.doc.numPages;i++){
   if(!whenOpen(state))return;
   const number=(start-1+i)%state.doc.numPages+1;
   const source=normalize(await pageText(state,number));
   const match=source.toLocaleLowerCase().indexOf(query);
   if(match>=0){
    state.searchPage=number;
    await showPage(state,number);
    if(whenOpen(state))el('#paper-status').textContent='第 '+number+' 页 · '+source.slice(Math.max(0,match-23),match+query.length+23);
    return;
   }
  }
  state.searchPage=state.page;
  if(whenOpen(state))el('#paper-status').textContent='没有找到匹配的文字';
 }

 function listNotes(state) {
  el('#paper-notes').innerHTML=state.records.length?`<div class="saved-notes">${state.records.map((record,index)=>`
   <article class="paper-note"><div class="paper-note-head"><button class="text-btn" data-reader="jump" data-note="${index}">第 ${esc(record.page)} 页 · ${({highlight:'高亮',translate:'翻译',extract:'数据归纳'})[record.kind]||'笔记'}</button>
   <button class="icon-btn" data-reader="remove" data-note="${index}" aria-label="删除笔记">${icon('trash')}</button></div>
   ${record.quote?`<blockquote>${esc(record.quote)}</blockquote>`:''}
   ${record.text?`<p>${esc(record.text)}</p>`:''}
   ${record.items?dataItems(record.items):''}
   ${record.kind==='highlight'?`<button class="text-btn" data-reader="annotate" data-note="${index}">${record.text?'编辑批注':'添加批注'}</button>`:''}
   </article>`).join('')}</div>`:'<p class="subdued">还没有保存的笔记。</p>';
 }

 function dataItems(items) {
  return `<ul class="paper-data">${items.map(item=>`<li><strong>${esc(item.label)}</strong> · ${esc(item.value)}<blockquote>${esc(item.quote)}</blockquote></li>`).join('')}</ul>`;
 }

 async function updateNotes(state,records){
  const previous=state.records;
  state.records=records;
  try{await save(state)}
  catch(err){state.records=previous;throw err}
  if(!whenOpen(state))return;
  paintHighlights(state);listNotes(state);
 }

 async function addNote(state,record) {
  await updateNotes(state,[{id:crypto.randomUUID(),...record},...state.records]);
  if(whenOpen(state))toast('已保存到论文笔记');
 }

 async function analyze(state,kind) {
  const model=localAI?localStorage.getItem('rixu-model'):'';
  if(!model)throw new Error(localAI?'请先在「AI 分类设置」中选择本机 Ollama 模型。':'请用 Windows 桌面版或本地 AI 版连接 Ollama。');
  const selection=state.selection, page=state.page;
  if(kind==='translate'&&!selection)return;
  if(state.aiBusy)return;
  state.aiBusy=true;
  state.draft=null;
  actionState(state);
  const target=el('#paper-ai-result');
  target.innerHTML='<p class="subdued">本机 Ollama 正在处理…</p>';
  try {
   const original=selection?.quote||await pageText(state,page);
   if(!original)throw new Error('这一页没有可提取的文字。');
   if(original.length>12000)throw new Error('这段原文太长，请选中一部分再处理。');
   if(!whenOpen(state))return;
   const result=await aiRequest('/api/paper-ai',{model,kind,text:original});
   if(!whenOpen(state))return;
   let draft;
   if(kind==='translate'){
    if(typeof result.translation!=='string'||!result.translation.trim())throw new Error('模型没有返回有效译文。');
    draft={kind,page,quote:original,text:result.translation.trim()};
   }else{
    const source=normalize(original);
    const items=(Array.isArray(result.items)?result.items:[]).filter(item=>
     item&&typeof item.label==='string'&&typeof item.value==='string'&&typeof item.quote==='string'&&
     normalize(item.quote).length>=5&&source.includes(normalize(item.quote))&&
     numbers(item.value).every(number=>numbers(item.quote).includes(number))).slice(0,8);
    if(!items.length){target.innerHTML='<p class="subdued">原文未说明可核对的重要数据，或模型没有返回有效引文。</p>';return}
    draft={kind,page,items};
   }
   state.draft=draft;
   target.innerHTML=`<div class="ai-draft"><strong>${kind==='translate'?'翻译预览':'数据归纳预览'} · 第 ${page} 页</strong>
   ${draft.items?`<p class="subdued">保存前请对照引文核对数值与单位，原文未说明的项目不生成。</p>${dataItems(draft.items)}`:`<blockquote>${esc(draft.quote)}</blockquote><p>${esc(draft.text)}</p>`}
   <button class="btn primary" data-reader="save-draft">保存到笔记</button></div>`;
  } catch(err) {
   if(whenOpen(state))target.innerHTML=`<p class="notice">${esc(err.message)}</p>`;
  } finally {
   state.aiBusy=false;
   if(whenOpen(state))actionState(state);
  }
 }

 function perform(state,fn){
  if(state.busy)return;
  state.busy=true;
  Promise.resolve().then(fn).catch(error).finally(()=>{state.busy=false});
 }

 document.addEventListener('mousedown',event=>{
  if(active&&event.target.closest('[data-reader=highlight],[data-reader=translate],[data-reader=extract]'))event.preventDefault();
 });
 document.addEventListener('selectionchange',()=>{if(active)capture(active)});
 document.addEventListener('click',event=>{
  const button=event.target.closest('[data-reader]');
  const state=active;
  if(!button||!state)return;
  const action=button.dataset.reader;
  if(action==='back'){close();restoreView();return}
  if(!state.doc)return;
  if(action==='translate'||action==='extract'){analyze(state,action).catch(error);return}
  const note=state.records[Number(button.dataset.note)];
  perform(state,async()=>{
   switch(action){
    case 'reference':await globalThis.rixuReferences.editFile(state.file,{id:state.key.slice(0,-5),doc:state.doc});break;
    case 'prev':case 'next':await showPage(state,state.page+(action==='prev'?-1:1));break;
    case 'minus':case 'plus':
     state.zoom=Math.min(3,Math.max(.5,state.zoom*(action==='plus'?1.2:1/1.2)));
     await showPage(state,state.page);break;
    case 'highlight':if(state.selection)await addNote(state,{kind:'highlight',...state.selection});break;
    case 'jump':
     if(note){state.focused=note.id;await showPage(state,note.page);el('.paper-mark-focus')?.scrollIntoView({block:'nearest'})}
     break;
    case 'remove':if(note)await updateNotes(state,state.records.filter(item=>item.id!==note.id));break;
    case 'annotate':
     if(note)modal('论文批注',`<label>批注<input name="text" value="${esc(note.text)}" maxlength="1500" autofocus></label>`,async values=>{
      await updateNotes(state,state.records.map(item=>item.id===note.id?{...item,text:values.get('text').trim()}:item));
     });
     break;
    case 'save-draft':
     if(state.draft){await addNote(state,state.draft);state.draft=null;el('#paper-ai-result').replaceChildren()}
     break;
   }
  });
 });
 async function paperId(bytes){
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,'0')).join('');
 }
 async function openPDF(bytes) {
  pdfModule||=import('./pdfjs/pdf.mjs').catch(err=>{pdfModule=null;throw err});
  const pdf=await pdfModule;
  pdf.GlobalWorkerOptions.workerSrc=new URL('./pdfjs/pdf.worker.mjs',location.href).href;
  const resource=folder=>new URL('./pdfjs/'+folder+'/',location.href).href;
  return {pdf,opening:pdf.getDocument({data:bytes,cMapUrl:resource('cmaps'),cMapPacked:true,
   standardFontDataUrl:resource('standard_fonts'),wasmUrl:resource('wasm'),iccUrl:resource('iccs'),
   isEvalSupported:false,enableXfa:false})};
 }
 return {open,close,paperId,openPDF,isOpen:()=>Boolean(active)};
})();
