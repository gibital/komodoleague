// Both tickets use the same screened route list. The receive side can never
// retain an asset that the current spend side cannot trade directly.
const $ = id => document.getElementById(id);
const fmt = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 7 });
export function units(amount, symbol) {
  return Number(amount) / (symbol === 'SOL' ? 1e9 : symbol === 'USDC' ? 1e6 : 1e7);
}
export const displayUnits = (amount, symbol) => fmt.format(units(amount, symbol));
export const available = (seat, symbol) =>
  symbol === 'USDC' && seat.desk ? seat.desk.spot : seat.holdings[symbol];

export function pairButtons(from, to) {
  return `<div class="trade-pair">
    <div><span>Spend</span><button type="button" class="token-key" id="${from}"></button></div>
    <button class="reverse-pair" type="button" aria-label="Reverse trade direction" title="Reverse trade direction">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h17l-4-4M21 16H4l4 4"/></svg>
    </button>
    <div><span>Receive</span><button type="button" class="token-key" id="${to}"></button></div>
  </div>`;
}

function badge(symbol) {
  const icon = document.createElement('span');
  icon.setAttribute('aria-hidden', 'true');
  icon.className = 'token-badge';
  icon.textContent = symbol.slice(0, 1);
  const hue = Array.from(symbol).reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
  icon.style.setProperty('--accent', ({SOL:'#b69cff', USDC:'#83cbff', SKR:'#b4f593'})[symbol] ?? 'hsl(' + hue + ' 72% 74%)');
  return icon;
}

function chooseToken(owner, label, symbols, seat, select) {
  const dialog = document.createElement('dialog');
  dialog.className = 'token-sheet';
  dialog.setAttribute('aria-label', label);
  dialog.innerHTML = `<header><h3></h3><button type="button" aria-label="Close coin picker">×</button></header>
    <input type="search" placeholder="Search by ticker" aria-label="Search by ticker" autocomplete="off">
    <div class="sheet-label"><span>Eligible coins</span><span>Available</span></div>
    <div class="token-list"></div>`;
  dialog.querySelector('h3').textContent = label;
  const list = dialog.querySelector('.token-list');
  for (const symbol of symbols) {
    const button = document.createElement('button');
    button.type = 'button';
    button.value = symbol;
    button.setAttribute('aria-pressed', String(symbol === owner.value));
    const amount = document.createElement('span');
    amount.textContent = displayUnits(available(seat, symbol), symbol);
    amount.className = 'token-units';
    button.append(badge(symbol), symbol, amount);
    button.onclick = () => {
      dialog.close();
      if (owner.value !== symbol) select(symbol);
    };
    list.append(button);
  }
  const empty = document.createElement('p');
  empty.textContent = 'No matching coins in this vault.';
  empty.hidden = true;
  const search = dialog.querySelector('input');
  search.hidden = symbols.length <= 5;
  search.oninput = () => {
    for (const button of list.children) button.hidden = !button.value.toUpperCase().includes(search.value.trim().toUpperCase());
    empty.hidden = !!list.querySelector('button:not([hidden])');
  };
  search.onkeydown = event => {
    if (event.key === 'ArrowDown') list.querySelector('button:not([hidden])')?.focus();
  };
  // Enter in the search box must never submit the strategy form underneath it.
  search.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      const matches = list.querySelectorAll('button:not([hidden])');
      if (matches.length === 1) matches[0].click();
    }
  });
  dialog.append(empty);
  dialog.querySelector('header button').onclick = () => dialog.close();
  dialog.onclick = event => {
    const box = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom)) dialog.close();
  };
  dialog.onclose = () => {
    dialog.remove();
    if (owner.isConnected) owner.focus({preventScroll:true});
  };
  owner.closest('.trade-pair').append(dialog);
  dialog.showModal();
  if (!search.hidden && !matchMedia('(pointer: coarse)').matches) search.focus();
  else list.querySelector('[aria-pressed=true]')?.focus();
}

export function bindPair(from, to, getSeat, initial, changed) {
  const spend = $(from), receive = $(to);
  const reverse = spend.closest('.trade-pair').querySelector('.reverse-pair');
  const seat = getSeat();
  const symbols = Object.keys(seat.holdings);
  const routes = symbol => seat.pairs?.[symbol] ?? symbols.filter(s => s !== symbol);
  const sources = symbols.filter(s => routes(s).length);
  function display(button, symbol, options, label) {
    button.value = symbol;
    button.replaceChildren(badge(symbol), symbol);
    button.setAttribute('aria-label', label + ' ' + symbol);
    button.disabled = options.length < 2;
    if (!button.disabled) button.setAttribute('aria-haspopup', 'dialog');
    else button.removeAttribute('aria-haspopup');
    button.onclick = () => chooseToken(button, label + ' coin', options, getSeat(), selected => {
      if (button === spend) set(selected, selected === receive.value ? spend.value : receive.value);
      else set(spend.value, selected);
      changed(button === spend);
    });
  }
  function set(source, target) {
    const choices = routes(source);
    if (!choices.includes(target)) target = choices[0];
    display(spend, source, sources, 'Spend');
    display(receive, target, choices, 'Receive');
    reverse.disabled = !routes(target).includes(source);
  }
  reverse.onclick = () => {
    set(receive.value, spend.value);
    changed(true);
  };
  set(initial);
  return set;
}
