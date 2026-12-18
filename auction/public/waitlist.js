const form = document.querySelector('form');
const button = form.querySelector('button');
const message = document.getElementById('error');
const wallet = form.elements.wallet;

function clearError() {
  message.textContent = '';
  for (const field of form.querySelectorAll('[aria-invalid]')) {
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  }
}

function showError(text, field) {
  message.textContent = text;
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', 'error');
    field.focus();
  }
}

form.addEventListener('input', clearError);
const resend = document.getElementById('resend');
const verify = document.getElementById('verify');
const token = new URLSearchParams(location.hash.slice(1)).get('confirm');
let timer;

function show(id) {
  for (const section of document.querySelectorAll('section')) section.hidden = section.id !== id;
  document.querySelector('#' + id + ' h1').focus();
}

function edit() {
  clearInterval(timer);
  show('join');
  form.elements.email.focus();
}

async function post(path, body) {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      signal: AbortSignal.timeout(25000),
    });
    const result = await response.json();
    if (response.ok && result.ok) return result;
    return { error: result.error || 'Please try again later.', field: result.field };
  } catch {
    return { error: 'Check your connection and try again.' };
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  clearError();
  // Keep private keys and recovery phrases out of the request.
  if (wallet.value.trim() && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet.value.trim())) {
    showError('Enter a public Solana address or leave this blank. Never share a private key or recovery phrase.', wallet);
    return;
  }
  const data = Object.fromEntries(new FormData(form));
  button.disabled = true;
  button.textContent = 'Sending…';
  for (const input of form.querySelectorAll('input')) input.readOnly = true;
  const result = await post(form.action, data);
  button.textContent = 'Join the waitlist →';
  button.disabled = false;
  for (const input of form.querySelectorAll('input')) input.readOnly = false;
  if (result.error) {
    show('join');
    showError(result.error, form.elements.namedItem(result.field));
    return;
  }
  document.getElementById('destination').textContent = data.email;
  show('pending');
  const until = Date.now() + 60000;
  function update() {
    const remaining = Math.ceil((until - Date.now()) / 1000);
    resend.disabled = remaining > 0;
    resend.textContent = resend.disabled ? 'Resend in ' + remaining + 's' : 'Send another link';
    if (!resend.disabled) clearInterval(timer);
  }
  timer = setInterval(update, 1000);
  update();
});

resend.addEventListener('click', () => {
  resend.disabled = true;
  resend.textContent = 'Sending…';
  form.requestSubmit();
});
document.getElementById('edit').addEventListener('click', edit);
verify.addEventListener('click', async () => {
  verify.disabled = true;
  verify.textContent = 'Confirming…';
  const result = await post('/api/waitlist/confirm', { token });
  if (result.ok) {
    show('joined');
  } else {
    document.getElementById('verify-error').textContent = result.error;
    verify.textContent = 'Confirm my email →';
    verify.disabled = false;
  }
});
button.disabled = document.documentElement.dataset.waitlist === 'closed';
if (token) {
  history.replaceState(null, '', '/waitlist');
  show('confirm');
}
