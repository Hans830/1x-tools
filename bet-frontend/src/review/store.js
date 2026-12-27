// One editable draft and an independent durable outbox per signed-in account.
const database=new Promise((resolve,reject)=>{
  const req=indexedDB.open('hans-review-v1',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('notes')
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
})
export async function local(scope,key,value,finish=false){
  const db=await database
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('notes','readwrite'), store=tx.objectStore('notes')
    const result=key===undefined?store.getAll(IDBKeyRange.bound(scope,scope+'\uffff')):
      value===null?store.delete(scope+key):store.put(value,scope+key)
    if(finish)store.delete(scope+'draft')
    tx.oncomplete=()=>resolve(result.result)
    tx.onabort=()=>reject(tx.error)
  })
}

export function client(owner){
  return async function api(path='',data,method=data?'POST':'GET'){
    const token=document.cookie.split('; ').find(x=>x.startsWith('LEDGER-XSRF-TOKEN='))?.split('=').slice(1).join('=')
    const res=await fetch('/api/ui-feedback'+path,{
      method,cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(20000),
      headers:{'X-Review-Owner':owner,'X-LEDGER-USER':owner,...(token?{'X-LEDGER-CSRF':decodeURIComponent(token)}:{}),
        ...(data?{'Content-Type':'application/json'}:{})},
      body:data?JSON.stringify(data):undefined
    })
    if(!res.ok)throw Error('Review request failed ('+res.status+'). '+(res.status===409?'Refresh the inbox.':'Check sign-in and connection.'))
    return path.endsWith('/image')?res.blob():res.json()
  }
}
export async function allNotes(api){
  const notes=new Map()
  for(let offset=0;;offset+=50){
    const rows=await api('?offset='+offset)
    for(const n of rows)notes.set(n.id,n)
    if(rows.length<50)return [...notes.values()]
  }
}
export async function archive(api,notes,app){
  const {zipSync,strToU8}=await import('fflate')
  const files={},loaded=[]
  for(const note of notes){
    const n={...note}
    if(n.image){
      const blob=await api('/'+n.id+'/image')
      n.image=n.id+'.webp'
      files[n.image]=new Uint8Array(await blob.arrayBuffer())
    }
    try{n.context=JSON.parse(n.context)}catch{}
    loaded.push(n)
  }
  files['feedback.json']=strToU8(JSON.stringify({app,notes:loaded},null,2))
  files['feedback.txt']=strToU8(loaded.map(n=>[n.id,n.author,n.created,n.page,n.priority,n.category,n.status,n.context.source,n.message,n.image||''].join('\n')).join('\n\n'))
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([zipSync(files,{level:0})],{type:'application/zip'}))
  a.download=app+'-feedback.zip';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
