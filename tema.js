// Tema aleasă de vizitator, pusă înainte de prima afișare (de aceea e separat de pagina.js, care are defer).
// Fără alegere: tema dispozitivului. CSP-ul nu permite cod în pagină.
'use strict';
(() => {
  const root = document.documentElement, device = matchMedia('(prefers-color-scheme: dark)');
  let chosen = null;
  try { chosen = localStorage.getItem('predici-tema'); } catch { /* stocare indisponibilă */ }
  const show = () => {
    root.dataset.theme = chosen === 'light' || chosen === 'dark' ? chosen : device.matches ? 'dark' : 'light';
    for (const b of document.querySelectorAll('[data-pick-theme]')) b.setAttribute('aria-pressed', String(b.dataset.pickTheme === root.dataset.theme));
  };
  show();
  device.addEventListener('change', show);
  addEventListener('storage', event => { if (event.key === 'predici-tema') { chosen = event.newValue; show(); } });      // altă filă
  addEventListener('DOMContentLoaded', () => {
    show();
    for (const b of document.querySelectorAll('[data-pick-theme]')) b.addEventListener('click', () => {
      chosen = b.dataset.pickTheme;
      try { localStorage.setItem('predici-tema', chosen); } catch { /* doar pentru această vizită */ }
      show();
    });
  });
})();
