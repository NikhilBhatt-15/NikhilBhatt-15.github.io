// The site-wide Arrakis theme: `data-theme="arrakis"` on <html>. It is the default (set in Base.astro);
// a visitor who switches it off gets the original cinema look, remembered as 'classic'.
const root = document.documentElement;
export const isArrakis = () => root.dataset.theme === 'arrakis';

export function setArrakis(on: boolean) {
  const apply = () => {
    if (on) root.dataset.theme = 'arrakis';
    else delete root.dataset.theme;
    dispatchEvent(new Event('arrakis'));
  };
  try {
    localStorage.setItem('theme', on ? 'arrakis' : 'classic');
  } catch {}
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // The new look rises over the old one as a dune (keyframes in global.css).
  if (!reduced && 'startViewTransition' in document) document.startViewTransition(apply);
  else apply();
}
