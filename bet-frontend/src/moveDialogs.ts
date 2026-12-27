// Hans UI 1.0 · shared viewport positioning for both independent builds.
type Point={x:number;y:number}
const selector='.reviewPanel,.tests4,.peek4,.pop4,[role=dialog],.sync-modal,.record-activity-modal,.account-modal,.activity-detail-modal'
const tracked=new Map<HTMLElement,HTMLElement|null>()
const pointers=new WeakMap<HTMLElement,Point>()
const limit=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(n,hi))
function place(box:HTMLElement){
 const v=window.visualViewport
 const w=v?.width??innerWidth,h=v?.height??innerHeight
 const left=v?.offsetLeft??0,top=v?.offsetTop??0
 const zoom=(box as HTMLElement & {currentCSSZoom?:number}).currentCSSZoom||1
 const edge=box.classList.contains('record-menu')?5:0
 box.style.setProperty('--ui-w',Math.max(1,(w-2*edge)/zoom)+'px')
 box.style.setProperty('--ui-h',Math.max(1,(h-2*edge)/zoom)+'px')
 const r=box.getBoundingClientRect()
 const [x,y]=box.style.translate.split(' ').map(parseFloat)
 const anchor=pointers.get(box)
 const dx=limit(anchor?.x??r.left,left+edge,left+w-r.width-edge)-r.left
 const dy=limit(anchor?.y??r.top,top+edge,top+h-r.height-edge)-r.top
 if(Math.abs(dx)>.05||Math.abs(dy)>.05)box.style.translate=((x||0)+dx/zoom)+'px '+((y||0)+dy/zoom)+'px'
}
const resize=new ResizeObserver(entries=>entries.forEach(e=>place(e.target as HTMLElement)))
function track(box:HTMLElement){
 if(tracked.has(box))return
 const active=document.activeElement
 tracked.set(box,active instanceof HTMLElement&&!box.contains(active)?active:null)
 box.dataset.uiSurface=''
 resize.observe(box)
 place(box)
}
export function attachMenu(box:HTMLElement,anchor:Point){
 pointers.set(box,anchor)
 track(box)
 place(box)
}
function scan(){
 for(const [box,previous] of tracked)if(!box.isConnected){
   resize.unobserve(box);tracked.delete(box)
   if(previous?.isConnected&&document.activeElement===document.body)previous.focus({preventScroll:true})
 }
 document.querySelectorAll<HTMLElement>(selector).forEach(track)
}
let scheduled=false
new MutationObserver(entries=>{
 if(scheduled||!entries.some(e=>Array.from(e.addedNodes).some(n=>n instanceof Element&&(n.matches(selector)||n.querySelector(selector)))||Array.from(tracked.keys()).some(b=>!b.isConnected)))return
 scheduled=true
 queueMicrotask(()=>{scheduled=false;scan()})
}).observe(document.documentElement,{childList:true,subtree:true})
function fit(){tracked.forEach((_,box)=>place(box))}
window.addEventListener('resize',fit)
visualViewport?.addEventListener('resize',fit)
visualViewport?.addEventListener('scroll',fit)
document.addEventListener('pointerdown',e=>{
 const target=e.target
 if(!(target instanceof Element)||e.button!==0||target.closest('button,input,textarea,select,a'))return
 const handle=target.closest<HTMLElement>('.panel-heading,h2,h3,header,.reviewPanel .noteRow:first-child')
 const box=handle?.closest<HTMLElement>(selector)
 if(!handle||!box||pointers.has(box))return
 const [x,y]=box.style.translate.split(' ').map(parseFloat)
 const zoom=(box as HTMLElement & {currentCSSZoom?:number}).currentCSSZoom||1
 handle.setPointerCapture(e.pointerId)
 handle.onpointermove=v=>{
   box.style.translate=((x||0)+(v.clientX-e.clientX)/zoom)+'px '+((y||0)+(v.clientY-e.clientY)/zoom)+'px'
   place(box)
 }
 handle.onlostpointercapture=()=>{handle.onpointermove=null}
})
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||e.defaultPrevented)return
 const top=Array.from(tracked.keys()).filter(box=>box.isConnected).at(-1)
 if(!top||top.classList.contains('record-menu'))return
 const close=top.querySelector<HTMLButtonElement>('button[aria-label^="Close"],button[title^="Close"]')||
   Array.from(top.querySelectorAll('button')).find(b=>/^(Close|Cancel|×)( ×)?$/i.test(b.textContent?.trim()||''))
 if(close&&!close.disabled){e.preventDefault();close.click()}
})
