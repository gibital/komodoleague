import { wallets, watchProviders } from './wallet.mjs';

const $ = id => document.getElementById(id);
const brands = [
  ['Solflare','https://www.solflare.com/download/'],
  ['Backpack','https://backpack.app/download'],
  ['Phantom','https://phantom.com/download'],
];
const brand = name => brands.find(([n]) => n.toLowerCase() === name?.toLowerCase());
const el = (tag,cls,label) => {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  if (label) element.textContent = label;
  return element;
};
const paths = {
  wallet:'M3 7h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2l12-2v5 M21 12h-5v4h5',
  down:'m6 9 6 6 6-6', next:'m9 5 7 7-7 7', link:'M6 18 18 6M7 6h11v11',
  copy:'M9 9h11v12H9z M15 6V3H4v12h2',
  switch:'M3 8h17l-4-4M21 16H4l4 4', exit:'M10 4H4v16h6M10 12h11m-4-4 4 4-4 4',
  shield:'M12 2 4 5v6q0 7 8 11 8-4 8-11V5z M8.5 12l2.5 2.5 5-5',
};
function icon(key) {
  const s = document.createElementNS('http://www.w3.org/2000/svg','svg');
  s.setAttribute('viewBox','0 0 24 24');
  s.setAttribute('aria-hidden','true');
  const path = document.createElementNS(s.namespaceURI,'path');
  path.setAttribute('d',paths[key]);
  s.append(path);
  return s;
}
function logo(name) {
  const known = brand(name);
  const tile = el('span','wallet-logo');
  if (known) {
    const img = el('img');
    img.src = '/wallets/'+known[0].toLowerCase()+'.png';
    img.alt = '';
    tile.append(img);
  } else tile.append(icon('wallet'));
  return tile;
}
function button(label,fn,cls='wallet-row') {
  const b = el('button',cls,label);
  b.type = 'button';
  b.onclick = fn;
  return b;
}
export function remembered(room) {
  try { return localStorage.getItem(room ? 'kl-wallet:'+room : 'kl-recent-wallet'); }
  catch { return null; }
}
function remember(room,name) {
  try {
    localStorage.setItem('kl-wallet:'+room,name);
    localStorage.setItem('kl-recent-wallet',name);
  } catch { /* Storage is optional for login. */ }
}
export function providerFor(state) {
  const name = remembered(state.room);
  return wallets().find(w=>w.name===name && (!state.signed || w.canSign));
}
export function walletPicker({view,connect,activate,disconnect,practice}) {
  const dialog = $('wallet-panel'), content = $('wallet-body'), trigger = $('wallet');
  const dismiss = $('wallet-close');
  let screen, setupName, attempt, feedbackTimer;
  const locked = () => !view().results && view().latest && !view().linked;
  function feedback(text) {
    const status = $('wallet-feedback');
    status.textContent = text;
    status.hidden = false;
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(()=>{ status.hidden = true; },3500);
  }
  function close() {
    attempt?.abort();
    attempt = undefined;
    screen = '';
    trigger.setAttribute('aria-expanded','false');
    dialog.close();
  }
  dismiss.onclick = close;
  dialog.oncancel = event => { event.preventDefault(); if (!dismiss.disabled) close(); };
  dialog.onclick = event => { if (event.target===dialog && !dismiss.disabled) close(); };
  function page(kind,title,description) {
    screen = kind;
    dialog.dataset.screen = kind;
    dismiss.disabled = false;
    const h = el('h2','',title);
    h.id = 'wallet-title';
    h.tabIndex = -1;
    const hint = el('p','',description);
    hint.id = 'wallet-hint';
    const eyebrow = el('div','wallet-kicker',view().guided ? 'Solana · Guided demo' : 'Solana · Local rehearsal');
    content.replaceChildren(eyebrow,h,hint);
    $('wallet-feedback').hidden = true;
    if (kind === 'account') {
      const rect = trigger.getBoundingClientRect();
      dialog.style.setProperty('--account-top', Math.max(8,rect.bottom + 10)+'px');
      dialog.style.setProperty('--account-right', Math.max(8,innerWidth - rect.right)+'px');
    }
    if (!dialog.open) dialog.showModal();
    trigger.setAttribute('aria-expanded','true');
    h.focus({preventScroll:true});
    dialog.scrollTop = 0;
  }
  function choose() {
    const state = view();
    if (locked()) {
      page('practice','Practice wallet','Your bids belong to this browser. Use your practice wallet here after the auction closes to open winning seats.');
      content.append(button('Back to auction',close,'wallet-confirm'));
      return;
    }
    const recent = remembered() || remembered(state.room);
    const all = wallets();
    const installed = all.filter(p=>!state.signed || p.canSign);
    const order = p => p.name === recent ? -1 : p.name === 'Solflare' ? 0 : 1;
    installed.sort((a,b)=>order(a)-order(b));
    const title = state.identity ? 'Switch wallet' : state.linked ? 'Reconnect wallet' : 'Connect wallet';
    page('choose',title, state.linked && state.latest ? 'Use the wallet you bid with to continue.' :
      state.results ? 'Connect your winning wallet to open your trading vault.' :
      installed.length ? 'Choose a wallet to sign in to Komodo League.' :
      all.length ? 'This sprint requires devnet and version 0 transaction signing.' :
      'No wallet detected. Choose a wallet for setup help.');
    const options = el('div','wallet-list');
    options.id = 'wallet-options';
    for (const provider of installed) {
      const row = button('',()=>start(provider));
      row.dataset.provider = provider.name;
      row.append(logo(provider.name),el('strong','',provider.name));
      const current = state.identity && !state.identity.practice && remembered(state.room)===provider.name;
      row.append(el('small','wallet-badge',current ? 'Current' : recent===provider.name ? 'Last used' : 'Detected'),icon('next'));
      options.append(row);
    }
    if (state.canPractice && !state.identity) {
      const row = button('',()=>{close();practice();});
      row.append(logo(),el('strong','','Practice wallet'),icon('next'));
      options.append(row);
    }
    content.append(options);
    const missing = brands.filter(([name])=>!all.some(p=>brand(p.name)?.[0]===name));
    if (missing.length) {
      const setupOptions = el('div','wallet-list');
      for (const [name,href] of missing) {
        const row = button('',()=>setup(name,href));
        row.append(logo(name),el('strong','',name),el('small','','Set up'),icon('next'));
        setupOptions.append(row);
      }
      if (installed.length || options.childElementCount) {
        const more = el('details','wallet-more');
        more.append(el('summary','','Get another wallet'),setupOptions);
        content.append(more);
      } else content.append(setupOptions);
    }
    if (!installed.length || all.length > installed.length) {
      if (all.length > installed.length && installed.length)
        content.append(el('p','wallet-tip','Only wallets supporting devnet transaction signing are listed.'));
      const retry = button('Check again',choose,'wallet-text');
      content.append(retry);
    }
    const note = el('div','wallet-note');
    note.append(icon('shield'),el('span','',state.signed ?
      'Sign a message to log in. Bids need separate approval. No real SOL moves.' :
      'Sign a message to log in. No transaction or fees.'));
    content.append(note);
  }
  function setup(name,href) {
    setupName = name;
    page('setup','Set up '+name,'We couldn’t detect '+name+'. If it’s installed, unlock the extension and allow it on this site. On mobile, open this page in your wallet’s browser.');
    const link = el('a','wallet-row');
    link.href = href;
    link.rel = 'noopener noreferrer';
    link.target = '_blank';
    link.setAttribute('aria-label','Download '+name+' (opens in a new tab)');
    link.append(logo(name),el('strong','','Download '+name),icon('link'));
    const message = el('div','wallet-tip');
    message.setAttribute('role','status');
    message.hidden = true;
    const check = button('Check again',()=>{
      const provider = wallets().find(p=>brand(p.name)?.[0]===name);
      if (provider && (!view().signed || provider.canSign)) return choose();
      message.hidden = false;
      message.textContent = provider ? name+' needs devnet and version 0 signing.' : name+' still isn’t detected. Try reloading the page.';
    },'wallet-confirm');
    const actions = el('div','wallet-list');
    actions.append(link,check,message);
    content.append(actions,button('Back to wallets',choose,'wallet-text'));
  }
  async function start(provider) {
    const controller = new AbortController();
    attempt = controller;
    const {signal} = controller;
    const room = view().room;
    const pending = step => {
      const signing = step==='sign';
      page('pending',signing?'Sign in to Komodo League':'Open '+provider.name,
        signing ? 'Approve the sign-in message in '+provider.name+'. This does not move funds.' :
          'Approve the connection in your wallet to continue.');
      const status = el('div','wallet-status');
      status.setAttribute('role','status');
      status.append(logo(provider.name),el('strong','',signing?'Waiting for signature':'Connecting…'),el('span','wallet-spinner'));
      const cancel = button('Cancel',()=>{controller.abort();choose();},'wallet-text');
      content.append(status,cancel);
    };
    pending('connect');
    try {
      const verified = await connect(provider,signal,step=>{
        if (signal.aborted) return;
        if (step==='verify') {
          dismiss.disabled = true;
          content.querySelector('.wallet-status strong').textContent = 'Verifying signature…';
          content.querySelector('.wallet-text').disabled = true;
        } else pending(step);
      });
      if (signal.aborted) return;
      remember(room,provider.name);
      close();
      activate(verified);
      feedback('Connected to '+provider.name);
    } catch (err) {
      if (signal.aborted) return;
      const rejected = err?.code===4001 || /declin|reject|cancel|denied/i.test(err?.message);
      page('retry',rejected ? 'Connection canceled' : 'Couldn’t connect',
        rejected ? 'No changes were made. Try again or choose another wallet.' :
          err?.userMessage || 'Unlock your wallet and check its permissions, then try again.');
      content.append(button('Try '+provider.name+' again',()=>start(provider),'wallet-confirm'),
        button('Choose another wallet',choose,'wallet-text'));
    }
  }
  function account() {
    const state = view(), {address,practice} = state.identity;
    const name = practice ? 'Practice wallet' : remembered(state.room) || 'Solana wallet';
    page('account',name,'Connected to Komodo League');
    const addressBox = el('div','wallet-address');
    const code = el('code','',address);
    addressBox.append(logo(name),code);
    const copy = button('Copy address',async()=>{
      try { await navigator.clipboard.writeText(address); copy.lastChild.textContent='Copied'; }
      catch {
        const range = document.createRange();
        range.selectNodeContents(code);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        copy.lastChild.textContent = 'Address selected';
      }
    });
    copy.prepend(icon('copy'));
    const leave = button('Disconnect',()=>{
      close();
      disconnect();
    });
    leave.prepend(icon('exit'));
    content.append(addressBox,copy);
    if (state.results || !state.latest) {
      const change = button('Switch wallet',choose);
      change.prepend(icon('switch'));
      content.append(change);
    } else content.append(el('p','wallet-tip','Your first bid locks this wallet for the auction.'));
    content.append(leave);
  }
  function render() {
    const {identity} = view();
    const name = identity?.practice ? null : remembered(view().room);
    trigger.hidden = !!(view().guided && view().results && !view().solo && !view().linked);
    trigger.classList.toggle('connected',!!identity);
    if (!identity) {
      trigger.textContent = locked() ? 'Practice wallet' : 'Connect wallet';
      trigger.removeAttribute('aria-label');
      return;
    }
    const short = identity.practice ? 'Practice wallet' : identity.address.slice(0,4)+'…'+identity.address.slice(-4);
    trigger.replaceChildren(logo(name),el('span','',short),icon('down'));
    trigger.setAttribute('aria-label','Wallet options for '+short);
  }
  trigger.onclick = () => view().identity ? account() : choose();
  watchProviders(()=>{
    if (!dialog.open) return;
    if (screen==='setup' && wallets().some(p=>
      brand(p.name)?.[0]===setupName && (!view().signed || p.canSign))) return choose();
    if (screen!=='choose') return;
    const focused = document.activeElement.dataset.provider;
    choose();
    if (focused && $('wallet-options')) [...$('wallet-options').children].find(b=>b.dataset.provider===focused)?.focus();
  });
  return {close,choose,render,feedback,open:()=>dialog.open};
}
