// @ts-check
// FEAT-01: saved theme and language, applied before the first paint. Light and English are the defaults, even when the system is dark.
try {
  const r = document.documentElement;
  r.dataset.theme = localStorage.getItem('dina.theme') === 'dark' ? 'dark' : 'light';
  r.lang = localStorage.getItem('dina.lang') === 'th' ? 'th' : 'en';
} catch { /* storage blocked: keep the defaults */ }
