// A photograph, large: opened by pressing its preview (on the globe or the map), and closed by
// pressing anywhere, or with Escape. The page dims at once, and the picture fades in once it has
// loaded.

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

/** Whether a photograph is open (while it is, the page doesn't change scenes). */
export const photoOpen = (): boolean => open;

export function openPhoto(photo: Photo): void {
  const url = (suffix: string) => `${import.meta.env.BASE_URL}photos/${photo.file}${suffix}.webp`;
  // The 2400-pixel copy where the screen can use it, the 1200-pixel one elsewhere.
  const large = Math.max(window.innerWidth, window.innerHeight) * (window.devicePixelRatio || 1) > 1500;
  box.classList.remove('loaded');
  image.src = url(large ? '' : '-1200');
  if (image.complete && image.naturalWidth > 0) box.classList.add('loaded'); // (already loaded once before)
  image.alt = photo.place;
  caption.textContent = photo.year ? `${photo.place} · ${photo.year}` : photo.place;
  box.setAttribute('aria-label', photo.place);

  clearTimeout(hideLater);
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
box.addEventListener('click', closePhoto);
window.addEventListener('keydown', (event) => {
  if (open && event.key === 'Escape') closePhoto();
});
