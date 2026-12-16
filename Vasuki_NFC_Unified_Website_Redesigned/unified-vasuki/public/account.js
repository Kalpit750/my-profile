const accountForm = document.querySelector('#account-form');
const statusMessage = document.querySelector('#account-status');
const passwordInput = document.querySelector('#auth-password');
const showPassword = document.querySelector('#show-password');
const loginButton = document.querySelector('#mode-login');
const signupButton = document.querySelector('#mode-signup');
const submitAccount = document.querySelector('#sign-in');
let signUp = new URLSearchParams(location.search).get('mode') === 'signup';

function showMode(create) {
  signUp = create;
  loginButton.setAttribute('aria-pressed', String(!create));
  signupButton.setAttribute('aria-pressed', String(create));
  for (const id of ['signup-name', 'signup-operator', 'password-repeat', 'password-help']) {
    document.querySelector('#' + id).hidden = !create;
  }
  for (const name of ['name', 'confirmation', 'operatorCode']) accountForm.elements[name].disabled = !create;
  accountForm.elements.name.required = create;
  accountForm.elements.confirmation.required = create;
  passwordInput.autocomplete = create ? 'new-password' : 'current-password';
  document.querySelector('#account-heading').textContent = create ? 'Create your account' : 'Welcome back';
  submitAccount.textContent = create ? 'Create account' : 'Log in';
  const url = new URL(location.href);
  create ? url.searchParams.set('mode', 'signup') : url.searchParams.delete('mode');
  history.replaceState(null, '', url);
  vskStatus(statusMessage, '');
}
loginButton.onclick = () => showMode(false);
signupButton.onclick = () => showMode(true);

showPassword.onclick = () => {
  const reveal = passwordInput.type === 'password';
  passwordInput.type = reveal ? 'text' : 'password';
  showPassword.textContent = reveal ? 'Hide' : 'Show';
  showPassword.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
  showPassword.setAttribute('aria-pressed', String(reveal));
};

function showAccount(data) {
  document.querySelector('#login-panel').hidden = true;
  document.querySelector('#signed-in').hidden = false;
  document.querySelector('#account-name').textContent = data.name;
  document.querySelector('#operator-link').hidden = !data.cardOperator;
  document.querySelector('#account-email').textContent = data.email;
  document.querySelector('#account-device').textContent = 'Current session started ' + new Date(data.sessionStarted).toLocaleString('en-IN') + '.';
  window.vskSetNavigationAccount(data);
}

function showError(message) {
  vskStatus(statusMessage, message);
  statusMessage.focus();
}

accountForm.onsubmit = async event => {
  event.preventDefault();
  const input = Object.fromEntries(new FormData(accountForm));
  if (signUp && input.password !== input.confirmation) {
    showError('The passwords do not match.');
    return;
  }
  delete input.confirmation;
  submitAccount.disabled = loginButton.disabled = signupButton.disabled = true;
  submitAccount.textContent = signUp ? 'Creating account…' : 'Logging in…';
  try {
    const data = await vskApi(signUp ? '/api/signup' : '/api/login', { method:'POST', body:input });
    const next = new URLSearchParams(location.search).get('next');
    if (next) {
      const destination = new URL(next, location.origin);
      if (destination.origin === location.origin && destination.pathname !== '/account.html') {
        location.href = destination.href;
        return;
      }
    }
    vskStatus(statusMessage, '');
    showAccount(data);
  } catch (error) {
    showError(error.message);
  } finally {
    submitAccount.disabled = loginButton.disabled = signupButton.disabled = false;
    submitAccount.textContent = signUp ? 'Create account' : 'Log in';
  }
};

document.querySelector('#logout').onclick = async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try { await vskApi('/api/logout', { method:'POST' }); location.href = '/account.html'; }
  catch (error) { showError(error.message); button.disabled = false; }
};

showMode(signUp);
vskApi('/api/me').then(showAccount).catch(error => {
  document.querySelector('#login-panel').hidden = false;
  if (error.status !== 401) showError(error.message);
});
