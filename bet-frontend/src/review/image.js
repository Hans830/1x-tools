import html2canvas from 'html2canvas'

function surface(width,height){
  const c=document.createElement('canvas')
  c.width=Math.max(1,Math.round(width))
  c.height=Math.max(1,Math.round(height))
  return c
}

export function compress(source){
  let scale=Math.min(1,1920/Math.max(source.width,source.height),1080/Math.min(source.width,source.height))
  for(let i=0;i<5;i++,scale*=.8){
    const c=surface(source.width*scale,source.height*scale)
    const ctx=c.getContext('2d')
    ctx.fillStyle='#fff'
    ctx.fillRect(0,0,c.width,c.height)
    ctx.drawImage(source,0,0,c.width,c.height)
    const value=c.toDataURL('image/webp',.86)
    if(!value.startsWith('data:image/webp;base64,'))throw Error('WebP encoding unavailable. Send without a screenshot.')
    if(value.length<=890000)return value
  }
  throw Error('Image too large. Crop it before attaching.')
}

export async function upload(file){
  if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>12582912)
    throw Error('Choose a PNG, JPEG or WebP under 12 MB.')
  const bitmap=await createImageBitmap(file)
  try {
    if(bitmap.width*bitmap.height>32000000)throw Error('Choose an image under 32 megapixels.')
    return compress(bitmap)
  } finally {bitmap.close()}
}

// Mask the cloned tree, never the active application. Preserve box geometry.
function sanitize(doc,masked){
  const style=doc.createElement('style')
  style.textContent='input,textarea,select,[contenteditable],iframe,video,object,embed,[data-review-private]{visibility:hidden!important}'+
    (masked?'img,canvas,svg,video,picture{visibility:hidden!important} *::before,*::after{color:transparent!important;text-shadow:none!important;background-image:none!important}':'')
  doc.head.append(style)
  for(const el of doc.body.querySelectorAll('*')){
    if(masked){
      const css=doc.defaultView.getComputedStyle(el)
      if(css.backgroundImage.includes('url('))el.style.setProperty('background-image','none','important')
      for(const node of Array.from(el.childNodes)){
        if(node.nodeType!==3||!node.textContent.trim()||/^(SCRIPT|STYLE|OPTION|TEXTAREA)$/.test(el.tagName))continue
        const safe=/^(Overview|Activity|Accounts|Filters|Statistics|Settings|Admin|More|Slips|Period|Matches|Deposits|Withdrawals|Operating result|Deductions|Wins and bonuses|Cancel|Save|Close|Edit|Delete|Record|Search|Next|Previous|Apply filters|Today|Month|Day|Week|Year)$/i
        // Hide the entire text parent for mixed strings, including split currency spans.
        if(!safe.test(node.textContent.trim())){
          el.style.setProperty('color','transparent','important')
          el.style.setProperty('-webkit-text-fill-color','transparent','important')
          el.style.setProperty('text-shadow','none','important')
          break
        }
      }
    }
  }
}

export async function capture(rect,mode,masked){
  const area=mode==='Element'&&rect
  const x=area?Math.max(0,rect.left-76):0,y=area?Math.max(0,rect.top-76):0
  const width=(area?Math.min(innerWidth,rect.right+76):innerWidth)-x
  const height=(area?Math.min(innerHeight,rect.bottom+76):innerHeight)-y
  if(width<1||height<1)throw Error('Select a visible element.')
  const scale=Math.min(2,devicePixelRatio,1920/Math.max(width,height),1080/Math.min(width,height))
  const canvas=await html2canvas(document.documentElement,{
    x:scrollX+x,y:scrollY+y,width,height,scale,logging:false,imageTimeout:3000,
    ignoreElements:el=>el.hasAttribute('data-review-ui')||el.tagName==='IFRAME',
    onclone:doc=>sanitize(doc,masked)
  })
  if(rect){
    const ctx=canvas.getContext('2d')
    ctx.setTransform(scale,0,0,scale,0,0)
    ctx.strokeStyle='#e12241';ctx.lineWidth=3
    ctx.strokeRect(rect.left-x+1.5,rect.top-y+1.5,rect.width-3,rect.height-3)
  }
  return compress(canvas)
}

export function mark(image,start,end,tool){
  const c=surface(image.naturalWidth,image.naturalHeight),ctx=c.getContext('2d')
  ctx.drawImage(image,0,0)
  const [x,y]=start,[dx,dy]=[end[0]-x,end[1]-y],w=Math.abs(dx),h=Math.abs(dy)
  if(Math.max(w,h)<6)return
  if(tool==='Crop'){
    if(Math.min(w,h)<10)return
    const out=surface(w,h)
    out.getContext('2d').drawImage(c,-Math.min(x,end[0]),-Math.min(y,end[1]))
    return compress(out)
  }
  ctx.strokeStyle='#ea1941';ctx.lineWidth=Math.max(3,c.width/260)
  if(tool==='Blackout'||tool==='Highlight'){
    ctx.fillStyle=tool==='Blackout'?'#000':'#ffe00077'
    ctx.fillRect(x,y,dx,dy)
  }else if(tool==='Circle'){
    ctx.beginPath();ctx.ellipse(x+dx/2,y+dy/2,w/2,h/2,0,0,2*Math.PI);ctx.stroke()
  }else{
    ctx.translate(...end);ctx.rotate(Math.atan2(dy,dx));ctx.beginPath()
    ctx.moveTo(-Math.hypot(w,h),0);ctx.lineTo(0,0);ctx.lineTo(-16,-10);ctx.moveTo(0,0);ctx.lineTo(-16,10);ctx.stroke()
  }
  return compress(c)
}
