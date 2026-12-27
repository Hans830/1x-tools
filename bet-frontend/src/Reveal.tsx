import { createContext,useContext,useState, useEffect } from 'react';
export const Privacy=createContext(false)
export function PrivateAmount({value}:{value:string|number|undefined|null}){
  const masked=useContext(Privacy)
  return value==null?<>—</>:masked?<Reveal key={String(value)} value={String(value)}/>:<>{value}</>
}
export function Reveal({ value }: { value: string }) {
  const [shown, show] = useState<string>()
  const open=shown===value
  const set=(on:boolean)=>show(on?value:undefined)
  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => set(false), 4000);
      const hide=()=>set(false)
      document.addEventListener('visibilitychange',hide)
      window.addEventListener('blur',hide)
      return () => {clearTimeout(timer);document.removeEventListener('visibilitychange',hide);window.removeEventListener('blur',hide)};
    }
    return undefined;
  }, [open, value]);
  return (
    <span
      className="i1-reveal"
      aria-label={open?value:'Reveal for four seconds'}
      tabIndex={0}
      role="button"
      title="Reveal for four seconds"
      onPointerDown={e=>e.stopPropagation()}
      onPointerUp={e=>e.stopPropagation()}
      onDoubleClick={e=>e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        set(!open);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          set(!open);
        }
      }}
    >
      {open ? value : '••••'}
    </span>
  );
}
