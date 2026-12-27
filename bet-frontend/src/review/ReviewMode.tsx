import {Component,type ReactNode,lazy,Suspense,useEffect,useState} from 'react'
import {createPortal} from 'react-dom'

class ReviewBoundary extends Component<{children:ReactNode,close:()=>void}>{
  override state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  override render(){
    if(!this.state.failed)return this.props.children
    return <div data-review-ui="" role="alert" style={{position:'fixed',zIndex:2147483647,top:10,left:10,background:'white',color:'#152843',padding:12,maxWidth:'90vw'}}>
      Review unavailable. Reconnect and reload the page. <button onClick={this.props.close}>Close</button>
    </div>
  }
}
const Panel=lazy(()=>import('./Panel.jsx'))
export default function ReviewMode(props:{owner:string,admin:boolean,app:string,page:string}){
  const [enabled,set]=useState(false)
  useEffect(()=>{
    const toggle=()=>set(true)
    const key=(e:KeyboardEvent)=>{
      if(e.altKey&&e.shiftKey&&e.code==='KeyR'){e.preventDefault();toggle()}
    }
    window.addEventListener('review-toggle',toggle)
    window.addEventListener('keydown',key)
    return ()=>{window.removeEventListener('review-toggle',toggle);window.removeEventListener('keydown',key)}
  },[])
  return enabled?createPortal(<ReviewBoundary close={()=>set(false)}><Suspense fallback={<div role="status">Opening review…</div>}><Panel {...props} close={()=>set(false)}/></Suspense></ReviewBoundary>,document.body):null
}
