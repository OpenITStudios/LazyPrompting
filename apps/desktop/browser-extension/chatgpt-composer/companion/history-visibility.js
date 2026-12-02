/* Reversible rendering reduction. Never remove or reparent site DOM. */
(() => {
  "use strict";
  if(globalThis.__lpHistoryVisibility)return;
  const CLASS="lp-history-hidden";
  const KEEP=6;
  let boundary=null,parent=null;
  function releaseDetached(){
    if(boundary&&!boundary.isConnected||parent&&!parent.isConnected){boundary=null;parent=null;}
  }
  function reset(doc){
    for(const el of doc.querySelectorAll("."+CLASS))el.classList.remove(CLASS);
    boundary=null;parent=null;
  }
  function apply(doc,{all=[],selection=null,activeElement=null,early=false}={}){
    releaseDetached();
    const cutoff=all.length-KEEP;
    if(cutoff<=0){reset(doc);return {status:"ALL"};}
    const next=all[cutoff];
    const owner=next.parentNode;
    if(!owner||all.some(el=>el.parentNode!==owner)){
      reset(doc);return {status:"UNSUPPORTED"};
    }
    // Normal append: only the previously visible prefix crosses the boundary.
    // Replacements, truncation and reorder reconcile against current structure.
    const start=parent===owner&&boundary?all.indexOf(boundary):-1;
    const incremental=start>=0&&start<=cutoff&&
      all.slice(0,start).every(el=>el.classList.contains(CLASS))&&
      all.slice(start).every(el=>!el.classList.contains(CLASS));
    const pending=all.slice(incremental?start:0,cutoff)
      .filter(el=>!el.classList.contains(CLASS));
    const protectedTurn=el=>[activeElement,selection?.anchorNode,selection?.focusNode]
      .some(node=>node&&el.contains(node))||Boolean(el.querySelector("[data-start]"));
    // Never force scrolling. Defer while a reader or selection is in the prefix.
    if(pending.length&&((!early&&next.getBoundingClientRect().top>0)||pending.some(protectedTurn)))
      return {status:"DEFERRED"};
    if(!incremental){
      const old=new Set(all.slice(0,cutoff));
      for(const el of doc.querySelectorAll("."+CLASS))
        if(!old.has(el))el.classList.remove(CLASS);
    }
    for(const el of pending)el.classList.add(CLASS);
    boundary=next;parent=owner;
    return {status:"ACTIVE"};
  }
  globalThis.__lpHistoryVisibility=Object.freeze({CLASS,apply,reset,releaseDetached});
})();
