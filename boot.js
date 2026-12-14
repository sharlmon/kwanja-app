'use strict';
// Runs before the page is drawn. A shop that is already signed in gets a spinner, not the website, while the books load.
(() => {
  const page = location.hash.slice(1).split('/')[0];
  if (['home', 'welcome', 'repair-demo', 'how-it-works', 'features', 'about', 'pricing', 'questions', 'login', 'signup'].includes(page)) return;
  let signedIn = /(?:^|;\s*)__client_uat[^=;]*=[1-9]/.test(document.cookie);
  try { signedIn = signedIn || localStorage.getItem('kwanja-signed-in') === '1'; } catch { /* storage unavailable */ }
  if (!signedIn && !['overview', 'ledger', 'contacts', 'settings', 'history', 'closing', 'notifications'].includes(page)) return;
  document.documentElement.classList.add('booting');
  // Never leave anyone watching a spinner: after this long, show whatever there is.
  setTimeout(() => document.documentElement.classList.remove('booting'), 12000);
})();
