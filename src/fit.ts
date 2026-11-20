// Keep the text panel's contents inside its box. The panel's box is set by the stylesheet (on a
// phone, the space between the ball and the map's legend). When the contents are taller than
// that, they are zoomed out just enough to fit - but never below MIN_ZOOM, where the type would
// get too small to read. On a screen so short that even that is not enough, the panel scrolls
// instead (and a scroll or swipe that starts on it scrolls it, rather than changing scene).

const MIN_ZOOM = 0.8;

let scrollingPanel: HTMLElement | null = null;

export function keepInside(panel: HTMLElement): void {
  const body = panel.firstElementChild as HTMLElement | null;
  if (!body) return;

  const fit = () => {
    body.style.zoom = '1'; // measure at full size
    const room = panel.clientHeight;
    const needed = body.scrollHeight;
    const zoom = needed > room && room > 0 ? Math.max(MIN_ZOOM, room / needed) : 1;
    body.style.zoom = zoom.toFixed(4);
    const scrolls = needed * zoom > room + 1;
    panel.classList.toggle('scrolls', scrolls);
    scrollingPanel = scrolls ? panel : null;
  };

  new ResizeObserver(fit).observe(panel);
  window.addEventListener('resize', fit);
  document.fonts?.ready.then(fit); // the type's final size is only known once its font has loaded
  fit();
}

/** Whether an event started on a panel that is scrolling, and so should scroll it. */
export const onScrollingPanel = (event: Event): boolean =>
  scrollingPanel !== null && event.target instanceof Node && scrollingPanel.contains(event.target);
