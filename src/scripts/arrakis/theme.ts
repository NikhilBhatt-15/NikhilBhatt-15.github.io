// The site-wide Arrakis theme: `data-theme="arrakis"` on <html>, remembered between pages.
const root = document.documentElement;
export const isArrakis = () => root.dataset.theme === 'arrakis';

export function setArrakis(on: boolean) {
  const apply = () => {
    if (on) root.dataset.theme = 'arrakis';
    else delete root.dataset.theme;
    dispatchEvent(new Event('arrakis'));
  };
  try {
    on ? localStorage.setItem('theme', 'arrakis') : localStorage.removeItem('theme');
  } catch {}
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // The new look rises over the old one as a dune (keyframes in global.css).
  if (!reduced && 'startViewTransition' in document) document.startViewTransition(apply);
  else apply();
}
