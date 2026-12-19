// A photograph, large: opened by pressing its preview (on the globe or the map), and closed by
// pressing anywhere, or with Escape. The page dims at once, and the picture fades in once it has
// loaded. Where the page allows it (see onSwipe), swiping across goes on to the next photograph
// or back to the one before, without closing.

import type { Photo } from './globe';

const box = document.createElement('div');
box.id = 'lightbox';
box.hidden = true;
box.tabIndex = -1;
box.setAttribute('role', 'dialog');
box.setAttribute('aria-modal', 'true');
const figure = document.createElement('figure');
const image = document.createElement('img');
const caption = document.createElement('figcaption');
figure.append(image, caption);
box.append(figure);
document.body.append(box);

let open = false;
let returnFocus: Element | null = null;
let hideLater = 0;
let swiped: ((step: 1 | -1) => void) | null = null;

/**
 * What a swipe across an open photograph does: given the way to go (1, on to the next - the
 * finger moving left - or -1, back), or null for swipes to do nothing.
 */
export function onSwipe(handler: ((step: 1 | -1) => void) | null): void {
  swiped = handler;
}

const url = (photo: Photo, suffix: string) => `${import.meta.env.BASE_URL}photos/${photo.file}${suffix}.webp`;
// The 2400-pixel copy where the screen can use it, the 1200-pixel one elsewhere.
const sizeSuffix = () => (Math.max(window.innerWidth, window.innerHeight) * (window.devicePixelRatio || 1) > 1500 ? '' : '-1200');

/** Fetch a photograph's large copy ahead of time (the ones either side of the one open). */
export function preloadPhoto(photo: Photo): void {
  new Image().src = url(photo, sizeSuffix());
}

/** Whether a photograph is open (while it is, the page doesn't change scenes). */
export const photoOpen = (): boolean => open;

/** Open a photograph; `from` is the side a new one comes in from, when swiped to (1: the right). */
export function openPhoto(photo: Photo, from: 1 | -1 | 0 = 0): void {
  box.style.setProperty('--enter', `${from * 28}px`);
  box.classList.remove('loaded');
  void figure.offsetWidth; // (so that the new picture comes in afresh, even when it is there at once)
  image.src = url(photo, sizeSuffix());
  if (image.complete && image.naturalWidth > 0) box.classList.add('loaded'); // (already loaded once before)
  image.alt = photo.place;
  caption.textContent = photo.year ? `${photo.place} · ${photo.year}` : photo.place;
  box.setAttribute('aria-label', photo.place);

  clearTimeout(hideLater);
  if (open) return; // (swiped to: the box is already open)
  returnFocus = document.activeElement;
  box.hidden = false;
  open = true;
  requestAnimationFrame(() => box.classList.add('open'));
  box.focus();
}

export function closePhoto(): void {
  if (!open) return;
  open = false;
  box.classList.remove('open');
  hideLater = window.setTimeout(() => (box.hidden = true), 300); // (once it has faded)
  if (returnFocus instanceof HTMLElement) returnFocus.focus();
}

image.addEventListener('load', () => box.classList.add('loaded'));

// A swipe: mostly across, and far enough. (Anything less is a tap, which closes the photograph.)
let swipe: { id: number; x: number; y: number } | null = null;
let wasSwipe = false;
box.addEventListener('pointerdown', (event) => {
  swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
  wasSwipe = false;
});
box.addEventListener('pointerup', (event) => {
  if (!swipe || event.pointerId !== swipe.id) return;
  const [dx, dy] = [event.clientX - swipe.x, event.clientY - swipe.y];
  swipe = null;
  if (!swiped || Math.abs(dx) < 40 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
  wasSwipe = true;
  swiped(dx < 0 ? 1 : -1);
});
box.addEventListener('pointercancel', () => (swipe = null));
box.addEventListener('click', () => {
  if (wasSwipe) wasSwipe = false;
  else closePhoto();
});
window.addEventListener('keydown', (event) => {
  if (open && event.key === 'Escape') closePhoto();
});
