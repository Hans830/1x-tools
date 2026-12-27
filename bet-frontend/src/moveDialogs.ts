// Use the heading as a handle so forms, lists and text selection remain usable.
document.addEventListener('pointerdown', (e) => {
  const target = e.target as HTMLElement;
  if (e.button !== 0 || target.closest('button,input,textarea,select,a')) return;
  const handle = target.closest(
    '.panel-heading,h2,h3,header,.reviewPanel .noteRow:first-child',
  ) as HTMLElement;
  const box = handle?.closest(
    '.reviewPanel,.tests4,.peek4,.pop4,[role=dialog],.sync-modal,.record-activity-modal',
  ) as HTMLElement;
  if (!box) return;
  let r = box.getBoundingClientRect(),
    x = e.clientX,
    y = e.clientY;
  const [a, b] = box.style.translate.split(' ').map(parseFloat);
  handle.setPointerCapture(e.pointerId);
  handle.onpointermove = (v) => {
    const dx = Math.max(50 - r.right, Math.min(innerWidth - 50 - r.left, v.clientX - x)),
      dy = Math.max(-r.top, Math.min(innerHeight - 48 - r.top, v.clientY - y));
    box.style.translate = (a || 0) + dx + 'px ' + ((b || 0) + dy) + 'px';
  };
  handle.onlostpointercapture = () => {
    handle.onpointermove = null;
  };
});
