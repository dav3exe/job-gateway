/**
 * Keeps the page where it is while what is under a switcher changes. A shorter tab (or its loading rows) would make
 * the page too short for where the reader is, and the browser would then throw them up the page. So the main area
 * keeps the height it needs to stay put, and gives it back as they scroll up.
 */
let holding = false;

/** `extra`: room to scroll that much further down as well, when what is above the switcher grew. */
export function holdPlace(extra = 0): void {
  const main = document.getElementById('main');
  if (!main || window.scrollY <= 0) return;
  /** Just tall enough for the window to stay where it is now. */
  const needed = () => Math.ceil(window.innerHeight - main.getBoundingClientRect().top);
  let height = needed() + Math.max(0, Math.ceil(extra));
  main.style.minHeight = `${String(height)}px`;
  if (holding) return;
  holding = true;
  const giveBack = () => {
    const now = needed();
    const atTop = window.scrollY <= 0;
    if (atTop) {
      main.style.minHeight = '';
      holding = false;
      window.removeEventListener('scroll', giveBack);
      return;
    }
    height = Number.parseFloat(main.style.minHeight) || 0;
    if (now < height) main.style.minHeight = `${String(now)}px`;
  };
  window.addEventListener('scroll', giveBack, { passive: true });
}
