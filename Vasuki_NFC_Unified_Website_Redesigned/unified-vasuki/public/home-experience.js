const homePreviews = {
  store: { title: 'NFC products', description: 'Printed and blank cards, review stands and accessories.', action: 'Browse products', href: '/shop.html' },
  profile: { title: 'Profile Manager', description: 'Manage your digital profile and share it by NFC or QR.', action: 'Manage profile', href: '/profile-manager.html' },
  restaurant: { title: 'Restaurant & Café', description: 'Open your menu, customer ordering and kitchen workspace.', action: 'Open restaurant workspace', href: '/restaurant.html' }
};
const launchPicker = document.querySelector('.launch-picker');
launchPicker.addEventListener('click', event => {
  const button = event.target.closest('[data-preview]');
  if (!button) return;
  const selected = homePreviews[button.dataset.preview];
  for (const item of launchPicker.querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button));
  for (const visual of document.querySelectorAll('[data-visual]')) visual.hidden = visual.dataset.visual !== button.dataset.preview;
  document.querySelector('#preview-heading').textContent = selected.title;
  document.querySelector('#preview-description').textContent = selected.description;
  const action = document.querySelector('#preview-action');
  action.href = selected.href;
  action.textContent = selected.action + ' ↗';
});
