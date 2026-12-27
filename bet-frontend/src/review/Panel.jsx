import React,{useEffect,useMemo,useRef,useState} from 'react'
import {capture,upload,mark} from './image'
import {local,client,allNotes,archive} from './store'
import './review.css'

const categories=['Visual','Bug','Missing feature','Usability','Performance','Suggestion']
const priorities=['Low','Medium','High','Critical']
const states=['Open','Under review','In development','Implemented','Rejected']
function options(items){return items.map(x=><option key={x}>{x}</option>)}
function describe(target,app,page){
  const source=target.closest('[data-review-src]')?.dataset.reviewSrc||''
  const parts=[]
  for(let el=target;el&&el!==document.body&&parts.length<12;el=el.parentElement){
    parts.unshift(el.tagName.toLowerCase()+':nth-child('+(Array.from(el.parentElement.children).indexOf(el)+1)+')')
  }
  const styles=getComputedStyle(target)
  const rect=target.getBoundingClientRect().toJSON()
  return {app,page,asset:document.querySelector('script[type=module][src]')?.getAttribute('src')?.split('/').pop().split('?')[0],build:'I6 + Review 1',source,component:target.closest('[data-review-component]')?.dataset.reviewComponent||source.split('/').pop().split('.')[0],
    selector:parts.join(' > '),rect,viewport:[innerWidth,innerHeight],orientation:innerWidth>innerHeight?'landscape':'portrait',
    deviceScale:devicePixelRatio,browser:navigator.userAgent.slice(0,320),created:new Date().toISOString(),
    css:Object.fromEntries(['color','backgroundColor','fontSize','display','padding','position','overflow','zIndex'].map(k=>[k,styles[k]]))}
}
function metadata(n){try{return JSON.parse(n.context)||{}}catch{return {}}}
function frame(r){return {left:r.left,top:r.top,width:r.width,height:r.height}}
function bounded(x,y,w,h){return {left:Math.max(0,Math.min(innerWidth-w,x)),top:Math.max(0,Math.min(innerHeight-h,y))}}
function Pins({notes,open}){
  const [pins,set]=useState([])
  useEffect(()=>{
    function refresh(){
      const seen=new Set(),next=[]
      for(const note of notes){
        const m=metadata(note)
        if(!m.source||!m.selector||seen.has(m.selector)||typeof m.selector!=='string'||m.selector.length>600||!/^[a-z0-9:()> -]+$/i.test(m.selector))continue
        let el
        try{el=document.querySelector(m.selector)}catch{continue}
        if(!el||el.closest('[data-review-src]')?.dataset.reviewSrc!==m.source)continue
        const rect=el.getBoundingClientRect()
        if(!rect.width||rect.bottom<0||rect.top>=innerHeight)continue
        seen.add(m.selector)
        next.push({note,position:bounded(rect.right-10,rect.top-10,30,30)})
        if(next.length===30)break
      }
      set(next)
    }
    refresh()
    window.addEventListener('scroll',refresh,true);window.addEventListener('resize',refresh)
    return ()=>{window.removeEventListener('scroll',refresh,true);window.removeEventListener('resize',refresh)}
  },[notes])
  return pins.map(({note,position},i)=><button className="rv-pin" key={note.id} style={position} onClick={()=>open(note.id)} aria-label={'Review note '+(i+1)}>{i+1}</button>)
}

function Editor({image,change,checked,check}){
  const [tool,choose]=useState('Blackout'),[stack,history]=useState([]),[box,preview]=useState(null)
  const start=useRef()
  function point(e){
    const img=e.currentTarget,r=img.getBoundingClientRect()
    return [Math.min(1,Math.max(0,(e.clientX-r.left)/r.width))*img.naturalWidth,Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))*img.naturalHeight]
  }
  return <div>
    <div className="rv-row">
      <select aria-label="Drawing tool" value={tool} onChange={e=>choose(e.target.value)}>{options(['Blackout','Arrow','Circle','Highlight','Crop'])}</select>
      <button disabled={!stack.length} onClick={()=>{change(stack.at(-1));history(stack.slice(0,-1))}}>Undo mark</button>
      <button onClick={()=>change('')}>Remove image</button>
    </div>
    <small>Drag on the preview. Only Blackout or Crop removes private details.</small>
    <div className="rv-picture">
      <img alt="Review preview" draggable={false} src={image} onPointerDown={e=>{
        start.current=point(e);e.currentTarget.setPointerCapture(e.pointerId)
      }} onPointerMove={e=>{
        if(!start.current)return
        const [x,y]=start.current,[a,b]=point(e),w=e.currentTarget.naturalWidth/100,h=e.currentTarget.naturalHeight/100
        preview({left:Math.min(a,x)/w+'%',top:Math.min(b,y)/h+'%',width:Math.abs(a-x)/w+'%',height:Math.abs(b-y)/h+'%'})
      }} onPointerCancel={()=>{preview(null);start.current=null}} onPointerUp={e=>{
        if(!start.current)return
        const result=mark(e.currentTarget,start.current,point(e),tool)
        if(result){history([...stack.slice(-5),image]);change(result)}
        preview(null);start.current=null
      }}/>
      {box&&<span style={box}/>}
    </div>
    <label className="rv-check"><input type="checkbox" checked={checked} onChange={e=>check(e.target.checked)}/>I checked this image and agree to share it with app admins.</label>
  </div>
}

export default function Panel({app,page,owner,admin,close}){
  const scope=JSON.stringify([app,owner])+':', api=useMemo(()=>client(owner),[owner])
  const [mode,show]=useState('bar'),[pos,move]=useState(null),[outline,setRect]=useState(null)
  const [notes,list]=useState([]),[outbox,queue]=useState([]),[draft,setDraft]=useState(null),[ready,init]=useState(false)
  const [msg,say]=useState(''),[busy,wait]=useState(false),[checked,check]=useState(false)
  const [mask,protect]=useState(true),[pins,toggle]=useState(false),[filter,search]=useState('')
  const [selected,select]=useState(''),[photo,view]=useState(null),[revision,rev]=useState(0)
  const target=useRef(),drag=useRef(),bar=useRef(),sending=useRef(null),panel=useRef()
  const relevant=useMemo(()=>notes.filter(n=>n.page===page),[notes,page])
  const active=notes.find(n=>n.id===selected)
  const edit=fields=>setDraft(old=>({...old,...fields}))
  const error=e=>say(e.message||'Unable to complete review action.')
  async function run(fn){
    say('');wait(true)
    try{await fn()}catch(e){error(e)}finally{wait(false)}
  }
  async function refresh(){list(await allNotes(api))}
  async function sync(){
    if(sending.current)await sending.current.catch(()=>{})
    const task=(async()=>{
      const rows=await local(scope)
      for(const {payload} of rows.filter(x=>x.payload)){
        await api('',payload)
        await local(scope,payload.id,null)
        queue(old=>old.filter(x=>x.id!==payload.id))
      }
      await refresh()
    })()
    sending.current=task
    try{await task}finally{if(sending.current===task)sending.current=null}
  }
  useEffect(()=>{
    let live=true
    local(scope).then(rows=>{
      if(!live)return
      setDraft(rows.find(n=>n.draft)?.draft||null)
      queue(rows.filter(n=>n.payload).map(n=>n.payload));init(true)
    }).catch(error)
    const online=()=>{if(live&&!sending.current)sync().catch(error)}
    if(navigator.onLine)online()
    window.addEventListener('online',online)
    return ()=>{live=false;window.removeEventListener('online',online)}
  },[])
  useEffect(()=>{
    if(ready&&draft)local(scope,'draft',{draft}).catch(error)
  },[ready,draft])
  useEffect(()=>{
    if(mode==='edit'||mode==='inbox')panel.current?.focus()
    const escape=e=>{if(e.key==='Escape'&&!busy&&mode!=='bar'){
      e.preventDefault();e.stopImmediatePropagation();show('bar');setRect(null)
    }}
    window.addEventListener('keydown',escape,true)
    return ()=>window.removeEventListener('keydown',escape,true)
  },[mode,busy])
  useEffect(()=>{
    if(!bar.current||!pos)return
    const node=bar.current
    const observer=new ResizeObserver(()=>{
      const r=node.getBoundingClientRect()
      if(r.right>innerWidth||r.bottom>innerHeight)move(bounded(r.x,r.y,r.width,r.height))
    })
    observer.observe(node)
    return ()=>observer.disconnect()
  },[mode,!!pos])
  function image(value){edit({image:value});check(false)}
  async function attach(file){const result=await upload(file);image(result);rev(v=>v+1)}
  useEffect(()=>{
    if(mode!=='edit'||busy)return
    const paste=e=>{const f=e.clipboardData?.files[0];if(f){e.preventDefault();run(()=>attach(f))}}
    window.addEventListener('paste',paste)
    return ()=>window.removeEventListener('paste',paste)
  },[mode,busy])
  function begin(el){
    say('')
    target.current=el
    const context=describe(el||document.body,app,page)
    if(!el){context.source='';context.rect=null}
    setDraft({id:crypto.randomUUID(),context,page,message:'',priority:'Medium',category:'Visual',image:''})
    check(false);protect(true);setRect(null);show('edit')
    if(el)run(async()=>image(await capture(context.rect,'Element',true)))
  }
  useEffect(()=>{
    if(mode!=='inspect')return
    const intercept=e=>{
      if(e.target.closest('[data-review-ui]'))return
      e.stopImmediatePropagation()
      if(e.type==='pointermove'){setRect(e.target.getBoundingClientRect());return}
      if(e.type==='click'){e.preventDefault();begin(e.target)}
    }
    const names=['pointermove','pointerdown','pointerup','mousedown','mouseup','click']
    names.forEach(name=>window.addEventListener(name,intercept,true))
    return ()=>names.forEach(name=>window.removeEventListener(name,intercept,true))
  },[mode,page])
  useEffect(()=>{
    const resize=()=>{const r=bar.current?.getBoundingClientRect();if(r)move(bounded(r.x,r.y,r.width,r.height))}
    window.addEventListener('resize',resize)
    return ()=>window.removeEventListener('resize',resize)
  },[])
  useEffect(()=>{
    if(!active?.image||mode!=='inbox'){view(null);return}
    let live=true,url
    api('/'+active.id+'/image').then(blob=>{if(live){url=URL.createObjectURL(blob);view({id:active.id,url})}}).catch(error)
    return ()=>{live=false;if(url)URL.revokeObjectURL(url)}
  },[active?.id,active?.image,mode])
  async function discard(){await local(scope,'draft',null);setDraft(null);show('bar');target.current=null}
  async function submit(){
    const payload={...draft,message:draft.message.trim(),context:JSON.stringify(draft.context),image:draft.image.split(',')[1]||''}
    await local(scope,payload.id,{payload},true)
    queue(old=>[payload,...old.filter(n=>n.id!==payload.id)])
    setDraft(null);show('bar');target.current=null
    if(!navigator.onLine){say('Queued on this device. Reconnect in Review mode.');return}
    await sync();say('Feedback submitted.')
  }
  function inbox(id=''){show('inbox');select(id);search('');if(navigator.onLine)run(sync)}
  return <div data-review-ui="" className="rv-root" onKeyDown={e=>e.stopPropagation()}>
    {pins&&mode==='bar'&&<Pins notes={relevant} open={inbox}/>}
    {outline&&mode==='inspect'&&<div className="rv-outline" style={frame(outline)}/>}
    {(mode==='bar'||mode==='inspect')&&<div ref={bar} className="rv-bar" style={pos||{right:12,top:72}}>
      <div className="rv-row">
        <button className="rv-grip" aria-label="Move toolbar" onPointerDown={e=>{
          const r=bar.current.getBoundingClientRect()
          drag.current=[e.clientX-r.x,e.clientY-r.y];e.currentTarget.setPointerCapture(e.pointerId)
        }} onPointerMove={e=>{
          if(!drag.current)return
          const r=bar.current.getBoundingClientRect()
          move(bounded(e.clientX-drag.current[0],e.clientY-drag.current[1],r.width,r.height))
        }} onLostPointerCapture={()=>drag.current=null}>⠿</button>
        {mode==='inspect'?<button onClick={()=>show('bar')}>Tap a target · Cancel</button>:<>
          {draft?<button className="rv-go" onClick={()=>show('edit')}>Resume draft</button>:<>
            <button disabled={!ready||busy} className="rv-go" onClick={()=>show('inspect')}>Inspect</button>
            <button disabled={!ready||busy} onClick={()=>begin(null)}>Comment</button></>}
          <button onClick={()=>inbox()}>Notes {outbox.length?'↑'+outbox.length:notes.length}</button>
          <button aria-label="Toggle markers" aria-pressed={pins} onClick={()=>toggle(!pins)}>{pins?'Hide pins':'Pins'}</button>
          <button aria-label="Exit review" onClick={close}>×</button></>}
      </div>
      {msg&&<small role="status">{msg}</small>}
    </div>}
    {(mode==='edit'||mode==='inbox')&&<div className="rv-shade">
      <div className="rv-panel" role="dialog" aria-modal="true" tabIndex={-1} ref={panel} aria-label="Review mode" onKeyDown={e=>{
        if(e.key!=='Tab')return
        const els=panel.current.querySelectorAll('button:enabled,input:enabled,textarea,select:enabled,a[href]')
        if(e.shiftKey&&(e.target===els[0]||e.target===panel.current)){e.preventDefault();els[els.length-1]?.focus()}
        if(!e.shiftKey&&e.target===els[els.length-1]){e.preventDefault();els[0]?.focus()}
      }}>
        <div className="rv-head"><strong>{app} · {mode==='edit'?'Comment':admin?'Admin inbox':'My notes'}</strong>
          <button disabled={busy} onClick={()=>show('bar')}>{mode==='edit'?'Keep draft':'Close'}</button></div>
        {busy&&<div role="status">Working…</div>}
        {msg&&<p role="status">{msg}</p>}
        {mode==='edit'&&draft&&<>
          <small>{draft.page} · {draft.context.source||'Page'} · {draft.context.viewport.join(' × ')}</small>
          <textarea aria-label="Comment" maxLength={4000} placeholder="What should change?" rows={3} value={draft.message} onChange={e=>edit({message:e.target.value})}/>
          <div className="rv-row">
            <select aria-label="Category" value={draft.category} onChange={e=>edit({category:e.target.value})}>{options(categories)}</select>
            <select aria-label="Priority" value={draft.priority} onChange={e=>edit({priority:e.target.value})}>{options(priorities)}</select>
          </div>
          <label className="rv-check"><input type="checkbox" checked={mask} onChange={e=>protect(e.target.checked)}/>Hide content in the next app capture</label>
          <div className="rv-row">
            {target.current?.isConnected&&draft.page===page&&<button disabled={busy} onClick={()=>run(async()=>{image(await capture(target.current.getBoundingClientRect(),'Element',mask));rev(v=>v+1)})}>Element</button>}
            <button disabled={busy||draft.page!==page} onClick={()=>run(async()=>{image(await capture(target.current?.isConnected?target.current.getBoundingClientRect():null,'Page',mask));rev(v=>v+1)})}>Viewport</button>
            <label className="rv-file">Attach or paste<input type="file" aria-label="Attach" disabled={busy} accept="image/png,image/webp,image/jpeg" onChange={e=>{const f=e.target.files[0];if(f)run(()=>attach(f));e.target.value=''}}/></label>
          </div>
          <small>Attachments are unmasked. Drafts stay in this browser. Check all screenshots for sensitive details.</small>
          {draft.image&&<Editor key={revision} image={draft.image} change={image} checked={checked} check={check}/>}
          <details><summary>Technical details</summary><pre>{JSON.stringify(draft.context,null,2)}</pre></details>
          <div className="rv-row">
            <button disabled={busy} onClick={()=>confirm('Discard this local draft?')&&run(discard)}>Discard</button>
            <button className="rv-go" disabled={busy||!draft.message.trim()||!!draft.image&&!checked} onClick={()=>run(submit)}>Send feedback</button>
          </div>
        </>}
        {mode==='inbox'&&<>
          <div className="rv-row">
            <button disabled={busy} onClick={()=>run(sync)}>Refresh / retry</button>
            <button className="rv-go" disabled={busy||!notes.length} onClick={()=>run(()=>archive(api,notes,app))}>Export all ZIP</button>
          </div>
          {outbox.map(n=><div key={n.id} className="rv-note">Queued · {n.message}<button disabled={busy||!!sending.current} onClick={()=>confirm('Remove unsent note from this device?')&&run(async()=>{await local(scope,n.id,null);queue(old=>old.filter(x=>x.id!==n.id))})}>Remove local</button></div>)}
          <select aria-label="Status filter" value={filter} onChange={e=>search(e.target.value)}><option value="">All statuses · {notes.length}</option>{options(states)}</select>
          {!notes.length&&!busy&&<p>No submissions loaded.</p>}
          {notes.filter(n=>!filter||n.status===filter).map(n=><div className="rv-note" key={n.id}>
            <button aria-expanded={selected===n.id} onClick={()=>select(selected===n.id?'':n.id)}>{n.page} · {n.priority} · {n.status}</button>
            <p>{n.message}</p>
            <small>{n.author} · {n.category} · {new Date(n.created).toLocaleString()}</small>
            {selected===n.id&&<>
              {photo?.id===n.id&&<a href={photo.url} target="_blank" rel="noreferrer"><img src={photo.url} alt="Submitted feedback"/></a>}
              <pre>{JSON.stringify(metadata(n),null,2)}</pre>
              {admin&&<select aria-label="Change status" disabled={busy} value={n.status} onChange={e=>{const status=e.target.value;run(async()=>{await api('/'+n.id+'/status',{status,previous:n.status});await refresh()})}}>{options(states)}</select>}
              <button disabled={busy} onClick={()=>confirm('Permanently delete this note and its image?')&&run(async()=>{await api('/'+n.id,null,'DELETE');select('');await refresh()})}>Delete permanently</button>
            </>}
          </div>)}
        </>}
      </div>
    </div>}
  </div>
}
