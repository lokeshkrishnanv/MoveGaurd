/**
 * Modal stack shared by every Dialog: the top modal's layer stays interactive, every other direct child of <body>
 * becomes `inert` (unreachable by Tab, pointer and assistive technology), and page scrolling is locked while any
 * modal is open. Elements marked `data-mg-inert-ignore` (toast/live regions) stay live so announcements continue.
 */

const stack: HTMLElement[] = [];
const madeInert = new Set<Element>();
let savedOverflow = '';
let savedPaddingRight = '';

function applyInert(): void {
  madeInert.forEach((el) => el.removeAttribute('inert'));
  madeInert.clear();
  const top = stack[stack.length - 1];
  if (!top) return;
  for (const child of Array.from(document.body.children)) {
    if (child === top || child.contains(top)) continue;
    if (child.hasAttribute('inert') || child.hasAttribute('data-mg-inert-ignore')) continue;
    if (child.tagName === 'SCRIPT' || child.tagName === 'STYLE' || child.tagName === 'TEMPLATE') continue;
    child.setAttribute('inert', '');
    madeInert.add(child);
  }
}

function lockScroll(): void {
  const body = document.body;
  savedOverflow = body.style.overflow;
  savedPaddingRight = body.style.paddingRight;
  const scrollbar = window.innerWidth - document.documentElement.clientWidth;
  if (scrollbar > 0) {
    const current = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
    body.style.paddingRight = `${current + scrollbar}px`;
  }
  body.style.overflow = 'hidden';
}

function unlockScroll(): void {
  document.body.style.overflow = savedOverflow;
  document.body.style.paddingRight = savedPaddingRight;
}

/** Registers an open modal layer (a direct child of <body>). Returns the function that unregisters it. */
export function pushModal(layer: HTMLElement): () => void {
  if (stack.length === 0) lockScroll();
  stack.push(layer);
  applyInert();
  return () => {
    const index = stack.indexOf(layer);
    if (index === -1) return;
    stack.splice(index, 1);
    applyInert();
    if (stack.length === 0) unlockScroll();
  };
}

export function isTopModal(layer: HTMLElement | null): boolean {
  return layer !== null && stack[stack.length - 1] === layer;
}

export function openModalCount(): number {
  return stack.length;
}
