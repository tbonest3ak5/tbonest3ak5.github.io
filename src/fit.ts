// Keep the text panel's contents inside its box. The panel's box is set by the stylesheet (on a
// phone, the space below the ball; on a wide screen, the left of the page).
//
// On a wide screen, contents taller than the box are zoomed out just enough to fit - but never
// below MIN_ZOOM, where the type would get too small to read. On a phone they are left at full
// size, as zooming out would make them hard to read there. Whatever still does not fit scrolls,
// and a scroll or swipe that starts on the panel scrolls it, rather than changing scene. Its top
// and bottom edges fade out wherever there is more to scroll to, as a hint that there is.
//
// On a phone the map's legend is moved to the end of the panel's contents, so that it scrolls with
// them rather than keeping a strip of the screen to itself; on a wide screen it is put back on
// its own, in the corner.

const MIN_ZOOM = 0.8;
const FADE = 28; // pixels: how far in from an edge the fade reaches, when there is more beyond it

let scrollingPanel: HTMLElement | null = null;

export function keepInside(panel: HTMLElement): void {
  const body = panel.firstElementChild as HTMLElement | null;
  if (!body) return;

  // Fade an edge wherever there is more to scroll to past it.
  const showEdges = () => {
    const more = panel.scrollHeight - panel.clientHeight;
    const scrolls = panel.classList.contains('scrolls');
    const above = scrolls ? Math.min(FADE, panel.scrollTop) : 0;
    const below = scrolls ? Math.min(FADE, more - panel.scrollTop) : 0;
    panel.style.setProperty('--fade-top', `${Math.max(0, above)}px`);
    panel.style.setProperty('--fade-bottom', `${Math.max(0, below)}px`);
  };

  const legend = document.querySelector<HTMLElement>('.legend');
  const legendHome = legend?.parentElement ?? null;

  const fit = () => {
    const wide = document.body.classList.contains('wide');
    if (legend && legendHome) {
      const home = wide ? legendHome : body;
      if (legend.parentElement !== home) home.appendChild(legend);
    }
    body.style.zoom = '1'; // measure at full size
    const room = panel.clientHeight;
    const needed = body.scrollHeight;
    const smallest = wide ? MIN_ZOOM : 1;
    const zoom = needed > room && room > 0 ? Math.max(smallest, room / needed) : 1;
    body.style.zoom = zoom.toFixed(4);
    const scrolls = needed * zoom > room + 1;
    panel.classList.toggle('scrolls', scrolls);
    scrollingPanel = scrolls ? panel : null;
    showEdges();
  };

  panel.addEventListener('scroll', showEdges, { passive: true });
  new ResizeObserver(fit).observe(panel);
  window.addEventListener('resize', fit);
  document.fonts?.ready.then(fit); // the type's final size is only known once its font has loaded
  fit();
}

/** Whether an event started on a panel that is scrolling, and so should scroll it. */
export const onScrollingPanel = (event: Event): boolean =>
  scrollingPanel !== null && event.target instanceof Node && scrollingPanel.contains(event.target);
