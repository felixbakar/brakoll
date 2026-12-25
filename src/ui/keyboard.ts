/**
 * iPhone and Android lay the keyboard on top of the page without telling the layout, so the
 * bottom of a sheet ends up behind it. The visual viewport is the part that can be seen.
 */
export function watchKeyboard(view: VisualViewport | null = window.visualViewport) {
  if (!view) return;
  const root = document.documentElement;
  const fit = () => {
    // Zooming in also makes the visible part smaller, but that is not a keyboard.
    const open = view.scale < 1.02 && window.innerHeight - view.height > 120;
    root.classList.toggle('kb', open);
    if (!open) { root.style.removeProperty('--seen-top'); root.style.removeProperty('--seen'); return; }
    root.style.setProperty('--seen-top', `${Math.max(0, Math.round(view.offsetTop))}px`);
    root.style.setProperty('--seen', `${Math.round(view.height)}px`);
    keepInView();
  };
  view.addEventListener('resize', fit);
  view.addEventListener('scroll', fit);
  document.addEventListener('focusin', () => { if (root.classList.contains('kb')) requestAnimationFrame(keepInView); });
}

/** Scrolls inside the sheet only, so that the page behind it stays where it is. */
function keepInView() {
  const field = document.activeElement, body = field?.closest<HTMLElement>('.sheet-body');
  if (!field || !body || !field.matches('input, textarea, select')) return;
  const f = field.getBoundingClientRect(), b = body.getBoundingClientRect(), room = 34;
  if (f.top - room < b.top) body.scrollTop -= b.top - f.top + room;
  else if (f.bottom + room > b.bottom) body.scrollTop += Math.min(f.bottom - b.bottom + room, f.top - b.top - room);
}
