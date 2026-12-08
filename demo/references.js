'use strict';

globalThis.rixuReferences=(()=>{
 const archiveName='文献档案.json';
 const formats={
  gb2025:['GB/T 7714—2025（顺序编码）','china-national-standard-gb-t-7714-2025-numeric.csl'],
  gb2015:['GB/T 7714—2015（顺序编码）','china-national-standard-gb-t-7714-2015-numeric.csl'],
  apa:['APA 第 7 版','apa.csl']
 };
 const types={
  journal:['期刊论文','article-journal','JOUR','article'],
  conference:['会议论文','paper-conference','CPAPER','inproceedings'],
  thesis:['学位论文','thesis','THES','phdthesis'],
  book:['图书','book','BOOK','book'],
  report:['报告','report','RPRT','techreport']
 };
 const pathFor=file=>'./references/'+file;
 let engine, resources, active;

 function tidy(value,limit=500){
  return typeof value==='string'?value.replace(/\s+/g,' ').trim().slice(0,limit):'';
 }
 function normalizeDOI(value){
  const input=tidy(value,400).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').replace(/^doi\s*:\s*/i,'');
  return /^10\.\d{4,9}\/[^\s<>"?#]+$/i.test(input)?input:'';
 }
 function cleanTags(values){
  return [...new Set(values.map(value=>tidy(value,40)).filter(Boolean))].slice(0,20);
 }
 function authorsFrom(value){
  return Array.isArray(value)?value.map(value=>tidy(value,150)).filter(Boolean).slice(0,100):[];
 }
 async function records(folder=store){
  const data=await readJson(folder,archiveName,[]);
  if(!Array.isArray(data))throw new Error('文献档案文件格式有误。');
  return data.filter(item=>item&&typeof item.id==='string'&&typeof item.title==='string');
 }
 async function saveRecord(folder,record){
  const data=await records(folder);
  await writeJson(folder,archiveName,[record,...data.filter(item=>item.id!==record.id)]);
 }
 function optionList(values,selected){
  return Object.entries(values).map(([key,[label]])=>`<option value="${key}" ${key===selected?'selected':''}>${label}</option>`).join('');
 }
 function field(label,name,value,extra=''){
  return `<label>${label}<input name="${name}" value="${esc(value)}" maxlength="500" ${extra}></label>`;
 }
 function dialogBody(file,record){
  return `<p class="subdued form-hint">${esc(file?.name||record.fileName||'本地文献记录')}</p>${file?`<div class="ref-tools">
   <button type="button" class="btn" data-ref="fill">${icon('spark')} AI 自动提取</button><span class="subdued" id="ref-status" role="status">从论文前 3 页提取。保存前可逐项核对。</span></div>`:''}
   <div class="ref-form">
    ${field('标题','title',record.title,'required class="ref-title"')}
    <label>文献类型<select name="type">${optionList(types,record.type)}</select></label>
    ${field('期刊、会议或出版机构','journal',record.journal)}
    <label class="ref-authors">作者（每行一位，按署名顺序）<textarea name="authors" rows="3" placeholder="中文姓名直接填写；西文用 Family, Given">${esc((record.authors||[]).join('\n'))}</textarea></label>
    ${field('发表年份','year',record.year,'inputmode="numeric" pattern="[0-9]{4}" placeholder="如 2026"')}
    ${field('DOI','doi',record.doi,'placeholder="10.1234/…"')}
    ${field('卷','volume',record.volume)}${field('期','issue',record.issue)}
    ${field('页码或文章编号','pages',record.pages)}
    ${field('标签（用逗号分隔）','tags',(record.tags||[]).join('，'))}
   </div>
   <div class="ref-tools">
    <button type="button" class="btn" data-ref="one-citation">保存并生成引用</button>
    <button type="button" class="text-btn" data-ref="library">查看全部档案</button>
   </div>`;
 }

 async function editFile(file,loaded){
  if(!file)return;
  const folder=store;
  const bytes=loaded?undefined:new Uint8Array(await (await file.handle.getFile()).arrayBuffer());
  const id=loaded?.id||await globalThis.rixuPaperReader.paperId(bytes);
  const existing=(await records(folder)).find(item=>item.id===id);
  edit(folder,existing||{id,type:'journal',fileName:file.name},file,loaded?.doc);
 }
 function edit(folder,record,file,doc){
  active={mode:'editor',folder,record,file,doc};
  modal('文献档案',dialogBody(file,record),async values=>{
   const entry=readForm(values,record,file);
   await saveRecord(folder,entry);
   toast('文献档案已保存');
  },'保存档案');
  widen();
 }
 function widen(){
  const d=el('#dialog');
  d.classList.add('reference-dialog');
  d.addEventListener('close',()=>d.classList.remove('reference-dialog'),{once:true});
 }
 function readForm(values,previous,file){
  const title=tidy(values.get('title'));
  if(!title)throw new Error('请填写论文标题。');
  const year=tidy(values.get('year'),10);
  if(year&&!/^\d{4}$/.test(year))throw new Error('发表年份应为四位数字。');
  const rawDOI=tidy(values.get('doi'),400), doi=normalizeDOI(rawDOI);
  if(rawDOI&&!doi)throw new Error('请填写有效 DOI，例如 10.1234/example。');
  const type=values.get('type');
  return {id:previous.id,fileName:file?.name||previous.fileName||'',title,type:types[type]?type:'journal',year,doi,
   authors:authorsFrom(String(values.get('authors')||'').split(/\r?\n|[；;]/)),
   journal:tidy(values.get('journal')),volume:tidy(values.get('volume'),40),issue:tidy(values.get('issue'),40),
   pages:tidy(values.get('pages'),100),tags:cleanTags(String(values.get('tags')||'').split(/[，,;；\n]/)),
   updatedAt:new Date().toISOString()};
 }
 function dialogForm(){return el('#dialog form')}
 function writeSuggestions(form,suggestion){
  for(const key of ['title','authors','journal','year','doi','volume','issue','pages','tags']){
   const value=suggestion[key], input=form.elements[key];
   if(!input.value.trim()&&value)input.value=value;
  }
  if(suggestion.type&&types[suggestion.type]&&form.elements.type.value==='journal'){
   form.elements.type.value=suggestion.type;
  }
 }
 async function sourceInfo(doc){
  const result=[];
  for(let page=1;page<=Math.min(doc.numPages,3);page++){
   const contents=await (await doc.getPage(page)).getTextContent();
   result.push(contents.items.filter(item=>typeof item.str==='string').map(item=>item.str+(item.hasEOL?'\n':' ')).join(''));
  }
  const embedded=await doc.getMetadata().catch(()=>({}));
  return {pages:result,info:embedded.info||{},xmp:embedded.metadata};
 }
 function candidates(pageText){
  return [...new Set((pageText.match(/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+/gi)||[])
   .map(value=>normalizeDOI(value.replace(/[.,;:]+$/,''))).filter(Boolean))];
 }
 async function fill(context){
  if(context.busy)return;
  context.busy=true;
  const form=dialogForm(), status=el('#ref-status'), button=form.querySelector('[data-ref=fill]');
  const save=form.querySelector('[type=submit]');
  let loaded, fallback;
  status.textContent='读取论文首页…';button.disabled=true;save.disabled=true;
  try{
   if(!context.doc){
    const bytes=new Uint8Array(await (await context.file.handle.getFile()).arrayBuffer());
    loaded=(await globalThis.rixuPaperReader.openPDF(bytes)).opening;
   }
   const doc=context.doc||await loaded.promise;
   const {pages,info,xmp}=await sourceInfo(doc);
   if(active!==context||!form.isConnected||!el('#dialog').open)return;
   const firstDOIs=candidates(pages[0]||'');
   const embeddedDOI=[xmp?.get('prism:doi'),xmp?.get('dc:identifier')].map(normalizeDOI).find(Boolean);
   const rawTitle=tidy(info.Title);
   const embeddedTitle=!/^(microsoft word|untitled|anonymous|unknown)|\.pdf$/i.test(rawTitle)?rawTitle:'';
   const embeddedAuthors=String(info.Author||'').split(/[;；、]/).map(value=>value.trim())
    .filter(value=>value&&!/^(?:anonymous|unknown|author|user|admin|匿名|未知)$/i.test(value));
   fallback={title:embeddedTitle,authors:embeddedAuthors.join('\n'),doi:embeddedDOI};
   const model=localAI?localStorage.getItem('rixu-model'):'';
   const text=pages.map((value,index)=>'第 '+(index+1)+' 页\n'+value).join('\n').slice(0,12000);
   if(!pages.some(value=>value.trim())){
    writeSuggestions(form,fallback);
    status.textContent='这些页没有可提取的文字，已读取可用的 PDF 内嵌资料。其余请手动填写。';
    return;
   }
   if(!model){
    writeSuggestions(form,{...fallback,doi:embeddedDOI||(firstDOIs.length===1?firstDOIs[0]:'')});
    status.textContent='已填入可识别的 PDF 信息。配置本机 Ollama 模型后可让 AI 补齐。';
    return;
   }
   status.textContent='本机 Ollama 正在提取书目信息…';
   const answer=await aiRequest('/api/paper-ai',{model,kind:'metadata',text});
   if(active!==context||!form.isConnected||!el('#dialog').open)return;
   const candidate=normalizeDOI(answer.doi);
   const hasDOI=candidate&&(firstDOIs.some(value=>value.toLowerCase()===candidate.toLowerCase())||
    Boolean(embeddedDOI&&embeddedDOI.toLowerCase()===candidate.toLowerCase()));
   const year=tidy(answer.year,10);
   writeSuggestions(form,{
    type:answer.type,title:tidy(answer.title)||fallback.title,authors:authorsFrom(answer.authors).join('\n')||fallback.authors,journal:tidy(answer.journal),
    year:/^\d{4}$/.test(year)&&new RegExp('\\b'+year+'\\b').test(text)?year:'',
    doi:hasDOI?candidate:embeddedDOI,volume:tidy(answer.volume,40),issue:tidy(answer.issue,40),pages:tidy(answer.pages,100),
    tags:Array.isArray(answer.tags)?cleanTags(answer.tags.slice(0,6)).join('，'):''
   });
   status.textContent='已填入建议，已有手填内容保留。请对照 PDF 核对并保存。';
  }catch(err){
   if(fallback&&active===context&&form.isConnected&&el('#dialog').open)writeSuggestions(form,fallback);
   if(status.isConnected)status.textContent=err.name==='PasswordException'?'PDF 已加密，请手动填写文献档案。':err.message;
  }finally{
   await loaded?.destroy().catch(()=>{});
   context.busy=false;button.disabled=false;save.disabled=false;
  }
 }
 async function library(){
  const folder=store;
  const entries=await records(folder);
  const context={mode:'library',folder,entries,selected:new Set()};
  active=context;
  modal('文献档案库',`<div class="ref-tools">
   <input type="search" id="ref-query" class="filter" aria-label="搜索文献档案" placeholder="标题、作者、DOI 或标签">
   <button type="button" class="btn" data-ref="check-visible">选择当前结果</button>
   <button type="button" class="btn primary" data-ref="batch-citation">引用或导出</button></div>
   <div class="ref-library" id="ref-list"></div>`);
  widen();
  el('#ref-query').addEventListener('input',()=>libraryRows(context));
  libraryRows(context);
 }
 function matching(context){
  const query=el('#ref-query').value.trim().toLowerCase();
  return context.entries.filter(record=>[record.title,record.journal,record.year,record.doi,...(record.authors||[]),...(record.tags||[])].join(' ').toLowerCase().includes(query));
 }
 function libraryRows(context){
  el('#ref-list').innerHTML=matching(context).map(record=>`<div class="ref-entry">
   <input type="checkbox" data-ref-check="${esc(record.id)}" ${context.selected.has(record.id)?'checked':''} aria-label="选择 ${esc(record.title)}">
   <div><strong>${esc(record.title)}</strong><small>${esc([...(record.authors||[]),record.journal,record.year,record.doi].filter(Boolean).join(' · '))}</small>
   ${(record.tags||[]).map(tag=>`<span class="ref-tag">${esc(tag)}</span>`).join('')}</div>
   <button class="btn" data-ref="edit-record" data-id="${esc(record.id)}">编辑</button></div>`).join('')||
   '<p class="empty">没有匹配的档案。可在论文旁点「文献档案」创建。</p>';
 }

 function namesForCSL(authors){
  return (authors||[]).map(name=>{
   if(/\p{Script=Han}/u.test(name))return {literal:name};
   const comma=name.indexOf(',');
   if(comma>=0)return {family:name.slice(0,comma).trim(),given:name.slice(comma+1).trim()};
   const words=name.split(/\s+/);
   return words.length===1?{literal:name}:{family:words.pop(),given:words.join(' ')};
  });
 }
 function cslRecord(record){
  const type=types[record.type]?.[1]||'article-journal';
  return {id:record.id,type,title:record.title,author:namesForCSL(record.authors),
   language:/\p{Script=Han}/u.test(record.title)?'zh-CN':'en-US',
   ...(record.year?{issued:{'date-parts':[[Number(record.year)]]}}:{}),
   ...(record.journal?{[record.type==='thesis'||record.type==='book'||record.type==='report'?'publisher':'container-title']:record.journal}:{}),
   ...(record.volume?{volume:record.volume}:{}),...(record.issue?{issue:record.issue}:{}),
   ...(record.pages?{page:record.pages}:{}),...(record.doi?{DOI:record.doi}:{})};
 }
 async function loadScript(name){
  return new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   script.src=pathFor(name);script.onload=resolve;script.onerror=()=>reject(new Error('无法加载本地 CSL 引用引擎。'));
   document.head.append(script);
  });
 }
 function loadEngine(){
  engine||=(async()=>{
   for(const script of ['csl-loader.js','citeproc_commonjs.js','csl-ready.js'])await loadScript(script);
   if(!globalThis.rixuCSL?.Engine)throw new Error('无法启动 CSL 引用引擎。');
   return globalThis.rixuCSL;
  })().catch(err=>{engine=null;throw err});
  return engine;
 }
 async function asset(file){
  const response=await fetch(pathFor(file));
  if(!response.ok)throw new Error('缺少本地 CSL 样式文件。');
  return response.text();
 }
 function locales(){
  resources||=Promise.all([asset('locales-zh-CN.xml'),asset('locales-en-US.xml')])
   .catch(err=>{resources=null;throw err});
  return resources;
 }
 function safeCitation(html){
  const source=new DOMParser().parseFromString(html,'text/html');
  function format(node){
   if(node.nodeType===3)return esc(node.textContent);
   if(node.nodeType!==1)return '';
   const children=Array.from(node.childNodes,format).join('');
   const tag=node.tagName.toLowerCase();
   if(['i','em','b','strong','sup','sub'].includes(tag))return '<'+tag+'>'+children+'</'+tag+'>';
   if(tag==='div'){
    if(node.classList.contains('csl-left-margin'))return '<span>'+children+'</span> ';
    if(node.classList.contains('csl-right-inline'))return '<span>'+children+'</span>';
    return '<div>'+children+'</div>';
   }
   if(tag==='span'){
    const style=node.getAttribute('style')||'';
    if(/font-style:\s*italic/i.test(style))return '<i>'+children+'</i>';
    if(/font-weight:\s*bold/i.test(style))return '<b>'+children+'</b>';
   }
   return children;
  }
  const formatted=Array.from(source.body.childNodes,format).join('');
  const text=new DOMParser().parseFromString(formatted,'text/html').body.textContent.trim();
  return {html:formatted,text};
 }
 async function citationText(entries,style){
  const [CSL,selected,locale]=await Promise.all([loadEngine(),asset(formats[style][1]),locales()]);
  const items=new Map(entries.map(item=>[item.id,cslRecord(item)]));
  const ids=[...items.keys()];
  const processor=new CSL.Engine({
   retrieveLocale:code=>/^zh/i.test(code)?locale[0]:locale[1],
   retrieveItem:id=>items.get(id)
  },selected,style==='apa'?'en-US':'zh-CN',true);
  processor.setOutputFormat('html');
  processor.updateItems(ids);
  const inline=safeCitation(processor.makeCitationCluster(ids.map(id=>({id}))));
  const bibliography=processor.makeBibliography();
  if(!bibliography)throw new Error('所选 CSL 样式没有生成参考文献。');
  const lines=bibliography[1].map(safeCitation);
  return {inline,reference:{text:lines.map(line=>line.text.replace(/\s+/g,' ')).join('\n'),html:lines.map(line=>line.html).join('')}};
 }
 function citation(entries){
  const context={mode:'citation',entries,request:0};
  active=context;
  modal('引用与导出',`<p class="subdued">共 ${entries.length} 条文献。正文编号要按论文中的引用顺序核对。</p>
   <label>引用样式<select id="reference-style">${optionList(formats,'gb2025')}</select></label>
   <div class="ref-citation" id="ref-result" role="status"></div>
   <div class="ref-tools">
    <button type="button" class="btn" data-ref="export-ris">${icon('down')} 下载 RIS</button>
    <button type="button" class="btn" data-ref="export-bibtex">${icon('down')} 下载 BibTeX</button>
    <button type="button" class="text-btn" data-ref="library">返回档案库</button>
   </div>
   <p class="subdued">Word：在 Zotero 导入 RIS → 点 Add/Edit Citation 插入引文 → 点 Add/Edit Bibliography 生成参考文献表。</p>
   <p class="ref-credit subdued">引用排版由 Frank Bennett 的 citeproc-js 和 CSL 项目提供。</p>`);
  widen();
  const select=el('#reference-style');
  select.addEventListener('change',()=>renderCitation(context,select.value));
  renderCitation(context,select.value);
 }
 async function renderCitation(context,style){
  const request=++context.request;
  const result=el('#ref-result');
  context.output=null;
  result.textContent='正在生成引用格式…';
  try{
   const output=await citationText(context.entries,style);
   if(active!==context||request!==context.request||!result.isConnected)return;
   context.output=output;
   result.innerHTML=`<div class="ref-output-head"><strong>正文引文示例</strong><button class="text-btn" type="button" data-ref="copy-inline">复制引文</button></div>
    <pre>${esc(output.inline.text)}</pre>
    <div class="ref-output-head"><strong>参考文献</strong><button class="text-btn" type="button" data-ref="copy-reference">复制参考文献</button></div>
    <div class="ref-bibliography">${output.reference.html}</div>`;
  }catch(err){if(active===context&&request===context.request&&result.isConnected)result.textContent=err.message}
 }
 async function copyCitation(data){
  if(!data)return;
  try{
   if(!navigator.clipboard||typeof ClipboardItem==='undefined')throw new Error();
   await navigator.clipboard.write([new ClipboardItem({
    'text/plain':new Blob([data.text],{type:'text/plain'}),'text/html':new Blob([data.html],{type:'text/html'})
   })]);
  }catch{
   const area=document.createElement('textarea');
   area.value=data.text;
   area.style.position='fixed';area.style.opacity='0';
   el('#dialog').append(area);
   area.select();
   const handler=event=>{event.clipboardData.setData('text/plain',data.text);event.clipboardData.setData('text/html',data.html);event.preventDefault()};
   document.addEventListener('copy',handler,{once:true});
   const copied=document.execCommand('copy');
   document.removeEventListener('copy',handler);area.remove();
   if(!copied)throw new Error('无法访问剪贴板，可选中文本后手动复制。');
  }
  toast('已复制引用');
 }
 function ris(entries){
  return entries.map(record=>{
   const text=[];
   const add=(key,value)=>{if(value)text.push(key+'  - '+tidy(value))};
   add('TY',types[record.type]?.[2]||'JOUR');add('TI',record.title);
   (record.authors||[]).forEach(name=>add('AU',name));
   add(['book','thesis','report'].includes(record.type)?'PB':record.type==='conference'?'T2':'JO',record.journal);
   add('PY',record.year);add('VL',record.volume);add('IS',record.issue);
   const [first,last]=String(record.pages||'').split(/\s*[-–—]\s*/,2);
   add('SP',first);add('EP',last);add('DO',record.doi);
   (record.tags||[]).forEach(tag=>add('KW',tag));
   return [...text,'ER  - ',''].join('\r\n');
  }).join('\r\n');
 }
 const bibEscape=value=>tidy(value).replace(/[\\{}%&#_$~^]/g,char=>({
  '\\':'\\textbackslash{}','~':'\\textasciitilde{}','^':'\\textasciicircum{}'
 })[char]||'\\'+char);
 function bibtex(entries){
  return entries.map((record,index)=>{
   const authors=(record.authors||[]).map(value=>/\p{Script=Han}/u.test(value)?'{'+bibEscape(value)+'}':bibEscape(value));
   const fields=[['title','{'+bibEscape(record.title)+'}'],['author',authors.join(' and ')]];
   const containerField=record.type==='conference'?'booktitle':record.type==='thesis'?'school':record.type==='report'?'institution':record.type==='book'?'publisher':'journal';
   for(const [key,value] of [[containerField,record.journal],['year',record.year],['volume',record.volume],['number',record.issue],['pages',record.pages],['doi',record.doi],['keywords',(record.tags||[]).join(', ')]])fields.push([key,bibEscape(value)]);
   return '@'+(types[record.type]?.[3]||'article')+'{rixu'+(record.year||'')+record.id.slice(0,8)+(index+1)+',\n'+
    fields.filter(([,value])=>value).map(([key,value])=>'  '+key+' = {'+value+'}').join(',\n')+'\n}';
  }).join('\n\n')+'\n';
 }
 function downloadFile(name,text){
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
 }

 document.addEventListener('change',event=>{
  const checkbox=event.target.closest('[data-ref-check]');
  if(!checkbox||active?.mode!=='library')return;
  if(checkbox.checked)active.selected.add(checkbox.dataset.refCheck);
  else active.selected.delete(checkbox.dataset.refCheck);
 });
 document.addEventListener('click',event=>{
  const button=event.target.closest('[data-ref]');
  if(!button||!active)return;
  const context=active;
  Promise.resolve().then(async()=>{
   switch(button.dataset.ref){
    case 'fill':await fill(context);break;
    case 'library':await library();break;
    case 'edit-record':edit(context.folder,context.entries.find(entry=>entry.id===button.dataset.id));break;
    case 'check-visible':matching(context).forEach(record=>context.selected.add(record.id));libraryRows(context);break;
    case 'one-citation':{
     const entry=readForm(new FormData(dialogForm()),context.record,context.file);
     await saveRecord(context.folder,entry);citation([entry]);break;
    }
    case 'batch-citation':{
     const entries=[...context.selected].map(id=>context.entries.find(record=>record.id===id)).filter(Boolean);
     if(!entries.length)throw new Error('请先选择要引用的文献。');
     citation(entries);break;
    }
    case 'copy-inline':await copyCitation(context.output?.inline);break;
    case 'copy-reference':await copyCitation(context.output?.reference);break;
    case 'export-ris':downloadFile('日序文献.ris',ris(context.entries));break;
    case 'export-bibtex':downloadFile('日序文献.bib',bibtex(context.entries));break;
   }
  }).catch(error);
 });
 return {editFile,library};
})();
