const themeButton = document.querySelector('#home-theme');
const brandImage = document.querySelector('#home-brand-image');
const preferredScheme = window.matchMedia('(prefers-color-scheme: dark)');
let themePreference;
try { themePreference = localStorage.getItem('vsk-theme'); } catch {}

function showTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  brandImage.src = dark ? '/assets/v-link-dark.png' : '/assets/v-link.png';
  themeButton.setAttribute('aria-pressed', String(dark));
  themeButton.setAttribute('aria-label', dark ? 'Light mode' : 'Dark mode');
  themeButton.lastElementChild.textContent = dark ? 'Light mode' : 'Dark mode';
}

showTheme(themePreference ? themePreference === 'dark' : preferredScheme.matches);
themeButton.addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  themePreference = dark ? 'dark' : 'light';
  showTheme(dark);
  try { localStorage.setItem('vsk-theme', themePreference); } catch {}
});
preferredScheme.addEventListener('change', event => {
  if (!themePreference) showTheme(event.matches);
});

const siteMenu = document.querySelector('#vsk-menu-toggle');
const siteNav = document.querySelector('#vsk-navigation');
function showNavigation(open) {
  siteMenu.setAttribute('aria-expanded', String(open));
  siteNav.classList.toggle('is-open', open);
}
siteMenu.addEventListener('click', () => showNavigation(siteMenu.getAttribute('aria-expanded') !== 'true'));
siteNav.addEventListener('click', event => {
  if (event.target.closest('a')) showNavigation(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && siteMenu.getAttribute('aria-expanded') === 'true') {
    showNavigation(false);
    siteMenu.focus();
  }
});
const navRoutes = { shop: ['/shop.html','/store-operator.html'], profile: ['/profile-manager.html','/app'], restaurant: ['/restaurant.html'] };
for (const link of siteNav.querySelectorAll('[data-nav]')) {
  if (navRoutes[link.dataset.nav]?.includes(location.pathname)) link.setAttribute('aria-current','page');
}

window.vskSetNavigationAccount = user => {
  document.querySelector('#vsk-nav-login').hidden = Boolean(user);
  document.querySelector('#vsk-nav-signup').hidden = Boolean(user);
  document.querySelector('#vsk-nav-account').hidden = !user;
};
fetch('/api/me', { credentials:'same-origin', signal:AbortSignal.timeout(5000) }).then(async response => {
  if (response.ok) window.vskSetNavigationAccount(await response.json());
}).catch(() => {});
