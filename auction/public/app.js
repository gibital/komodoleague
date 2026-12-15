import { parseTicks, seal } from './seal.mjs';
const $ = (id) => document.getElementById(id);
const modal = $('modal');
const sol = (n) =>
  (n / 10).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 6 }) + ' SOL';
const lot = (id) => 'Egg ' + String(id + 1).padStart(2, '0');
const row = (key, value) =>
  '<div class="row"><span>' + key + '</span><strong>' + value + '</strong></div>';
let state,
  filter = false,
  busy = false,
  baseTime = 0,
  poolRevision = '',
  revision = '';
function message(id, text = '') {
  $(id).textContent = text;
  $(id).hidden = !text;
}
function read(b) {
  if (!b) return;
  try {
    return JSON.parse(localStorage.getItem('komodo:' + b.digest));
  } catch {
    return null;
  }
}
function remember(b) {
  try {
    localStorage.setItem('komodo:' + b.digest, JSON.stringify(b));
  } catch {
    throw Error('Enable local storage to keep the seal. No bid was sent.');
  }
}
async function request(action, body = {}) {
  const response = await fetch('/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ room: state?.room, ...body }),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || 'Please refresh.');
  return data;
}
function accept(data) {
  if (!data.reader)
    throw Error('This tab is connected to an older rehearsal. Open the updated auction server.');
  const changed = state && state.phase !== data.phase;
  state = data;
  baseTime = Date.now();
  if (changed) modal.close();
  if (data.phase === 'closed' && changed) filter = false;
}
async function run(task) {
  if (busy) return;
  busy = true;
  try {
    await task();
    message('error');
    render();
  } catch (e) {
    message('error', e.message);
    if (modal.open) modal.close();
    $('error').scrollIntoView({ block: 'center' });
  } finally {
    busy = false;
  }
}
function start(room, bots = true, authResult, ref) {
  return run(async () => {
    const data = await request(room ? 'join' : 'create', { room, bots, ref });
    accept(data);
    filter = false;
    history.replaceState(null, '', '/?room=' + data.room);
    modal.close();
    window.scrollTo(0, 0);
    if (authResult) {
      const outcome = new Map([
        ['connected', 'Your X handle will appear alongside your wallet on any eggs you win.'],
        ['expired', 'The connection window closed. Your sealed bids are unchanged.'],
        ['cancelled', 'You skipped X sign-in. Your sealed bids are unchanged.'],
        ['failed', 'X sign-in failed. Your sealed bids are unchanged.'],
      ]).get(authResult);
      if (outcome)
        display(
          'Competition profile',
          '<p>' + outcome + '</p><button class="submit" id="return">Back to eggs</button>',
        );
      if ($('return')) $('return').onclick = () => modal.close();
    }
  });
}
const refresh = () => state && run(async () => accept(await request('state')));
function tick() {
  if (!state) return;
  if (state.phase === 'closed') {
    $('timer').textContent = 'Settled';
    return;
  }
  const deadline = state.close;
  const left = Math.max(0, deadline - state.time - Math.floor((Date.now() - baseTime) / 1000));
  $('timer').textContent = [Math.floor(left / 60), left % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
  if (!left) {
    $('timer').textContent = 'Settling…';
    refresh();
  }
}
function showMine(mine) {
  filter = mine;
  render();
  $('catalogue').scrollIntoView();
}
function status(b, result) {
  if (b?.outcome === 'won') return 'You won';
  if (b?.outcome === 'lost') return 'Outbid · Refunded';
  if (state.results) return result && result.awarded !== false ? 'Awarded' : 'Unclaimed';
  if (b) return read(b) ? 'Sealed · ' + sol(read(b).ticks) : 'Sealed on another device';
  return state.phase === 'bidding' ? 'From 0.1 SOL' : 'Bidding closed';
}
function bidderCount(result) {
  return result?.bidders == null
    ? ''
    : ' · ' + result.bidders + (result.bidders === 1 ? ' bidder' : ' bidders');
}
function renderPool() {
  const { summary, phase, eggs, bots } = state;
  $('pool').hidden = !summary;
  if (!summary) return;
  const settled = phase === 'closed';
  const amount = settled
    ? summary.totalBid
    : summary.collateral === null
      ? null
      : summary.collateral + (summary.boostUnits ?? 0) / 4;
  $('prizes').hidden = !state.feeTicks;
  if (state.feeTicks) {
    const prize = settled ? state.economics.prizeUnits : summary.prizeUnits;
    $('jackpot').textContent = prize == null ? 'Pending' : sol(prize / 4);
    $('shares').textContent = [70, 25, 5]
      .map(
        (share, i) =>
          ['1st', '2nd', '3rd'][i] + ' · ' + (prize == null ? share + '%' : sol((prize * share) / 400)),
      )
      .join('   /   ');
    if (settled) {
      const { submissions, developerUnits, seatPrizeUnits, losingBoostUnits } = state.economics;
      const sources = [sol(submissions / 2) + ' from ' + submissions + ' submissions'];
      if (state.splitHostFee) sources.push(sol(seatPrizeUnits / 4) + ' from half of seat fees');
      sources.push(sol((losingBoostUnits ?? prize - submissions * 2) / 4) + ' from losing boosts');
      $('prizeNote').textContent =
        sources.join(' · ') + '. Separate developer fees total ' + sol(developerUnits / 4) + '.';
    } else {
      $('prizeNote').textContent =
        'Every bid and raise adds 0.05 SOL. Updated daily.' +
        (state.splitHostFee ? ' Half of each seat fee and losing boosts join the pool at close.' : '');
    }
  }
  const formatted = (amount / 10).toLocaleString('en-US', { maximumFractionDigits: 3 });
  $('poolLabel').textContent = settled ? 'Total bid across all eggs' : 'In escrow across all eggs';
  $('poolAmount').textContent = amount === null ? 'Pending' : formatted + ' SOL';
  if (settled) {
    const awarded = state.results.filter((r) => r.awarded).length;
    $('poolPeriod').textContent = awarded + ' of ' + eggs.length + ' seats awarded';
    $('poolNote').textContent = state.feeTicks
      ? 'Sum of final bids including boosts. Raises replace earlier bids.'
      : 'Sum of final bids across the auction.';
  } else {
    const stamp = new Date(summary.asOf * 1000).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
    });
    $('poolPeriod').textContent =
      amount === null ? 'Awaiting first daily snapshot' : 'Daily snapshot · ' + stamp + ' UTC';
    $('poolNote').textContent =
      'Only bids count. Updates need three distinct wallets since the last snapshot.' +
      (summary.daySeconds === 60 ? ' One minute represents a day here.' : '');
  }
  if (bots) $('poolNote').textContent += ' Includes simulated rivals.';
}
function inviteLink(bid, egg) {
  if (!bid?.invite) return;
  const box = document.createElement('div');
  box.className = 'referral';
  const title = document.createElement('strong');
  title.textContent = 'Boost your bid on ' + egg.name;
  const desc = document.createElement('p');
  desc.textContent =
    'Get 0.025 SOL on this egg for every bid or raise from a new player who joins through your link. If you lose, the boosts go to the prize pool.';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'inline';
  button.id = 'copy-referral';
  button.textContent = 'Copy referral link';
  const url = new URL('/', location.origin);
  url.searchParams.set('room', state.room);
  url.searchParams.set('ref', bid.invite);
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url.href);
      button.textContent = 'Link copied';
    } catch {
      const field = document.createElement('input');
      field.readOnly = true;
      field.value = url.href;
      field.setAttribute('aria-label', 'Referral link');
      button.replaceWith(field);
      field.select();
    }
  };
  box.append(title, desc, button);
  $('panel').querySelector('.copy').append(box);
}
function renderX(container) {
  container.replaceChildren();
  if (!state.mine.length || state.results) {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  const blurb = document.createElement('div');
  const title = document.createElement('strong');
  const note = document.createElement('p');
  const action = document.createElement('button');
  action.type = 'button';
  action.className = 'social-action';
  const linked = state.xHandle;
  title.textContent = linked ? 'Connected as @' + linked : 'Compete under your X handle';
  note.textContent = linked
    ? 'Your handle will appear beside your winning wallets after settlement. Disconnect before bidding closes to keep it private.'
    : 'Optional. Show your X handle beside your wallet only on eggs you win. We never post for you.';
  action.textContent = linked ? 'Disconnect' : 'Connect X';
  action.disabled = !linked && !state.xEnabled;
  if (action.disabled) note.textContent += ' X sign-in is unavailable in this rehearsal.';
  action.onclick = () =>
    run(async () => {
      if (linked) {
        accept(await request('x-disconnect'));
        if (modal.open) modal.close();
      } else {
        const { url } = await request('x-connect');
        location.assign(url);
      }
    });
  blurb.append(title, note);
  container.append(blurb, action);
}
function addWinner(button, result) {
  const panel = document.createElement('span');
  panel.className = 'winner';
  const wallet = document.createElement('span');
  wallet.className = 'winner-wallet';
  const address = result.winner;
  wallet.textContent = 'Winner · ' + address.slice(0, 5) + '…' + address.slice(-5);
  wallet.title = address;
  const balance = document.createElement('span');
  const amount = document.createElement('strong');
  amount.textContent = sol(result.trading);
  balance.append('Starting balance ', amount);
  panel.append(wallet);
  if (result.xHandle) {
    const handle = document.createElement('strong');
    handle.textContent = '@' + result.xHandle;
    panel.append(handle);
  }
  panel.append(balance);
  button.append(panel);
}
function render() {
  if (!state) return;
  tick();
  // A snapshot can change without changing any of this player's egg cards.
  // Leave the grid and keyboard focus alone when only the pool has changed.
  const summaryKey = JSON.stringify([state.room, state.phase, state.summary]);
  if (summaryKey !== poolRevision) {
    renderPool();
    poolRevision = summaryKey;
  }
  const key = JSON.stringify([
    state.room,
    state.mine,
    state.phase,
    state.solo,
    state.canSkipDay,
    state.xHandle,
    state.xEnabled,
    filter,
  ]);
  if (key === revision) return;
  revision = key;
  const { phase, mine, results, solo } = state;
  if ($('social')) renderX($('social'));
  $('podium').hidden = !state.podium;
  if (state.podium) {
    const heading = document.createElement('h2');
    heading.textContent = 'Prize payouts';
    const note = document.createElement('p');
    note.textContent = 'Simulated standings after 30 days. ' + (state.exampleNote ?? '');
    const rows = state.podium.map(({ rank, owner, lamports }) => {
      const line = document.createElement('div');
      line.className = 'row';
      const label = document.createElement('span');
      label.textContent = '#' + rank + '  ·  ' + owner.slice(0, 5) + '…' + owner.slice(-5);
      label.title = owner;
      const amount = document.createElement('strong');
      amount.textContent = sol(lamports / 100000000);
      line.append(label, amount);
      return line;
    });
    $('podium').replaceChildren(heading, note, ...rows);
  }
  const wins = mine.filter((b) => b.outcome === 'won');
  $('mode').textContent =
    'Simulated SOL · ' +
    (state.bots ? 'Includes simulated rivals' : 'Players only') +
    ' · ' +
    (solo ? 'Local rehearsal' : 'Shared rehearsal');
  $('phase').textContent = {
    bidding: 'Bidding closes in',
    closed: 'Auction closed',
  }[phase];
  $('next-day').hidden = !state.canSkipDay;
  $('advance').hidden = !solo || !!results;
  $('rivals').hidden = !state.rivalStats;
  if (state.rivalStats) {
    const { wallets, referred, positions, raises } = state.rivalStats;
    const metrics = [
      ['Simulated rivals', wallets],
      ['Joined by referral', referred],
      ['Bids across eggs', positions],
      ['Raises', raises],
    ];
    $('rivals').replaceChildren(
      ...metrics.map(([label, value]) => {
        const cell = document.createElement('div');
        const caption = document.createElement('span');
        caption.className = 'label';
        caption.textContent = label;
        const amount = document.createElement('strong');
        amount.textContent = value;
        cell.append(caption, amount);
        return cell;
      }),
    );
  }
  $('advance').textContent = 'Close bidding now';
  $('jump').textContent = results ? 'View results ↓' : 'Explore eggs ↓';
  $('mine').textContent = 'My bids · ' + mine.length;
  $('title').textContent = filter ? 'My bids' : results ? 'Results' : 'All eggs';
  $('all').setAttribute('aria-pressed', String(!filter));
  $('filter').setAttribute('aria-pressed', String(filter));
  let info = '';
  if (results)
    info = wins.length
      ? 'You won ' +
        wins.length +
        (wins.length === 1 ? ' seat.' : ' seats.') +
        ' Select a winning egg to open its trading vault.'
      : 'Auction settled. Select an egg to see its result.';
  else if (mine.length) info = 'Bid sealed. Your bids settle automatically when bidding closes.';
  if (!results && state.referred)
    info += ' You joined by referral. Each submission boosts your inviter’s bid by 0.025 SOL.';
  message('notice', info);
  const fees = mine.reduce((n, b) => n + (b.submissions ?? 0), 0);
  $('ledger').textContent =
    !filter || !mine.length
      ? ''
      : results
        ? 'Seat fees ' +
          sol(mine.reduce((n, b) => n + b.price, 0)) +
          '  ·  Trading balances ' +
          sol(mine.reduce((n, b) => n + b.trading, 0)) +
          '  ·  Returned ' +
          sol(mine.reduce((n, b) => n + b.returned, 0))
        : (read({ digest: state.latest })
            ? sol(state.funded - read({ digest: state.latest }).free - fees)
            : 'Balance unavailable') +
          ' in simulated escrow across ' +
          mine.length +
          (mine.length === 1 ? ' egg.' : ' eggs.');
  if (filter && fees) $('ledger').textContent += '  ·  Submission fees ' + sol(fees);
  const cards = state.eggs.flatMap(({ id, image, name }) => {
    const b = mine.find((x) => x.id === id);
    if (filter && !b) return [];
    const button = document.createElement('button');
    button.className = 'lot';
    button.innerHTML =
      '<span class="frame"><img loading="lazy" src="' +
      image +
      '" alt=""><span class="number">' +
      lot(id) +
      '</span></span><span class="row"><span class="name">' +
      name +
      '</span><span class="go" aria-hidden="true">↗</span></span><small>' +
      status(b, results?.[id]) +
      bidderCount(results?.[id]) +
      '</small>';
    if (results?.[id]?.winner) addWinner(button, results[id]);
    button.onclick = () => showLot(id);
    return [button];
  });
  $('grid').replaceChildren(...cards);
  if (!cards.length) {
    $('grid').innerHTML =
      '<p>No bids in this auction. <button id="browse" class="inline">Browse the eggs</button></p>';
    $('browse').onclick = () => showMine(false);
  }
}
function display(title, content, egg) {
  $('panel').innerHTML =
    (egg ? '<img class="feature" src="' + egg.image + '" alt="">' : '') +
    '<div class="copy"><span class="label">' +
    (egg ? lot(egg.id) + ' · Season 01' : 'Komodo League') +
    '</span><h2 id="dialogTitle">' +
    title +
    '</h2>' +
    content +
    '</div>';
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function tokenAmount(value, symbol) {
  const decimals = symbol === 'SOL' ? 9 : 6;
  const raw = String(value).padStart(decimals + 1, '0');
  return raw.slice(0, -decimals) + ('.' + raw.slice(-decimals)).replace(/\.?0+$/, '') + ' ' + symbol;
}
function tradePanel(egg, notice = '') {
  const seat = state.mine.find((b) => b.id === egg.id);
  const detail = seat.canTrade
    ? '<p>The Jupiter router runs locally with two simulated Orca pools and practice prices. One minute represents a trading day.</p>' +
      '<label for="from">Spend</label><div class="field"><select id="from"><option>SOL</option><option>USDC</option></select><input id="quantity" inputmode="decimal" autocomplete="off" aria-label="Amount to trade" placeholder="0.00"><button id="max" class="inline">Max</button></div>' +
      '<div id="estimate" aria-live="polite"></div><button id="swap" class="submit">Preview swap</button>'
    : '<p>Trading is unavailable in this rehearsal. Your simulated funds are held in this egg’s vault.</p>';
  display(
    egg.name,
    '<span class="label">Trading vault · Simulated</span>' +
      '<div class="winning-seat">' +
      row('Wrapped SOL', tokenAmount(seat.holdings.SOL, 'SOL')) +
      row('Devnet USDC', tokenAmount(seat.holdings.USDC, 'USDC')) +
      '</div>' +
      '<p id="fill" role="status"></p>' +
      detail +
      '<details><summary>Seat details</summary><p>Controlled by your winning practice wallet. Withdrawals unlock after 30 simulated days.</p><code id="seat-address"></code></details>' +
      '<button class="inline" id="receipt">Back to auction receipt</button>',
  );
  $('receipt').onclick = () => showLot(egg.id);
  $('seat-address').textContent = seat.vault;
  $('fill').textContent = notice;
  if (!seat.canTrade) return;
  const side = $('from'),
    input = $('quantity'),
    button = $('swap'),
    estimate = $('estimate');
  let preview;
  function reset() {
    preview = null;
    estimate.textContent = '';
    button.textContent = 'Preview swap';
  }
  side.onchange = () => {
    input.value = '';
    reset();
  };
  input.oninput = reset;
  $('max').onclick = () => {
    input.value = tokenAmount(seat.holdings[side.value], side.value).split(' ')[0];
    reset();
  };
  button.onclick = () =>
    run(async () => {
      const digits = side.value === 'SOL' ? 9 : 6;
      const match = /^(\d{1,10})(?:[.,](\d+))?$/.exec(input.value.trim());
      const amount =
        match && (match[2] || '').length <= digits
          ? BigInt(match[1] + (match[2] || '').padEnd(digits, '0'))
          : 0n;
      if (!amount || amount > BigInt(seat.holdings[side.value])) {
        reset();
        estimate.textContent = 'Enter a positive amount within this seat’s balance.';
        return;
      }
      const out = side.value === 'SOL' ? 'USDC' : 'SOL';
      const confirm = preview && preview.side === side.value && preview.amount === String(amount);
      button.disabled = side.disabled = input.disabled = $('max').disabled = true;
      try {
        if (confirm) {
          const data = await request('swap', { id: egg.id, key: preview.key });
          accept(data);
          const after = data.mine.find((b) => b.id === egg.id);
          const spent = BigInt(seat.holdings[side.value]) - BigInt(after.holdings[side.value]);
          const received = BigInt(after.holdings[out]) - BigInt(seat.holdings[out]);
          if (button.isConnected && modal.open)
            tradePanel(
              egg,
              'Swapped ' + tokenAmount(spent, side.value) + ' for ' + tokenAmount(received, out) + '.',
            );
        } else {
          const data = await request('quote', { id: egg.id, amount: String(amount), side: side.value });
          preview = data.preview;
          estimate.innerHTML =
            row('Jupiter route', preview.route) +
            row('Estimated receipt', tokenAmount(preview.received, out)) +
            row('Minimum receipt', tokenAmount(preview.minimum, out)) +
            '<p>2% impact limit · 1% slippage limit after this quote · Valid for 30 seconds</p>';
          button.textContent = 'Confirm simulated swap';
        }
      } catch (error) {
        reset();
        estimate.textContent = error.message;
      } finally {
        button.disabled = side.disabled = input.disabled = false;
        if (button.isConnected && modal.open) $('max').disabled = false;
      }
    });
}

function showLot(id) {
  const egg = state.eggs[id],
    b = state.mine.find((b) => b.id === id),
    old = read(b);
  if (state.phase !== 'bidding') {
    const result = state.results?.[id];
    let content = '<p>' + status(b, result) + bidderCount(result) + '</p>';
    if (result?.winner) {
      content +=
        '<div class="winning-seat"><div class="row"><strong>Winning wallet</strong><button id="copy-wallet" class="inline">Copy</button></div><code id="address"></code>' +
        (result.xHandle
          ? '<a class="inline" target="_blank" rel="noopener noreferrer" id="profile"></a>'
          : '') +
        row('Starting balance', sol(result.trading)) +
        (b?.vault ? '<button id="open-seat" class="submit">Open trading vault</button>' : '') +
        '</div>';
    }
    if (b?.outcome) {
      content += '<h3>Your bid</h3>';
      content +=
        row('Your maximum', sol(b.max)) +
        (b.submissions ? row('Submission fees × ' + b.submissions, sol(b.submissions)) : '') +
        (b.credits
          ? row('Referral boosts', sol(b.credits / 4)) + row('Effective bid', sol(b.max + b.credits / 4))
          : '') +
        (b.credits && b.outcome === 'lost' ? row('Boosts to prize pool', sol(b.credits / 4)) : '') +
        (b.outcome === 'won' && 'runnerUp' in b
          ? row('Runner-up bid', b.runnerUp === null ? 'None' : sol(b.runnerUp))
          : '') +
        row('Seat fee', sol(b.price)) +
        (state.splitHostFee && b.outcome === 'won'
          ? row('Host and prize pool', sol(b.price / 2) + ' each')
          : '') +
        (result?.winner ? '' : row('Starting balance', sol(b.trading))) +
        row('Back to you', sol(b.returned));
      if (b.trading)
        content +=
          '<p>This balance is reserved for ' +
          egg.name +
          '’s competition seat. Withdrawals unlock after 30 simulated days.</p>';
    }
    if (b?.outcome === 'won')
      content +=
        '<a id="share" class="submit" target="_blank" rel="noopener noreferrer">Draft a post on X ↗</a>';
    display(egg.name, content, egg);
    if (result?.winner) {
      $('address').textContent = result.winner;
      $('copy-wallet').onclick = async (event) => {
        const button = event.currentTarget;
        try {
          await navigator.clipboard.writeText(result.winner);
          button.textContent = 'Copied';
        } catch {
          button.textContent = 'Select address below';
        }
      };
      if (result.xHandle) {
        $('profile').href = 'https://x.com/' + encodeURIComponent(result.xHandle);
        $('profile').textContent = '@' + result.xHandle + ' ↗';
      }
    }
    if ($('open-seat')) $('open-seat').onclick = () => tradePanel(egg);
    if ($('share')) {
      const text =
        'I won ' +
        egg.name +
        ' in the Komodo League auction rehearsal! My simulated starting balance is ' +
        sol(b.trading) +
        '.';
      $('share').href = 'https://x.com/intent/tweet?text=' + encodeURIComponent(text);
    }
    return;
  }
  const wallet = state.latest ? read({ digest: state.latest }) : { free: state.funded };
  if (!wallet || (b && !old)) {
    display(
      egg.name,
      '<p>Return to the original browser to bid. Your existing bids will settle automatically.</p>',
      egg,
    );
    return;
  }
  const fee = state.feeTicks ?? 0;
  if (wallet.free <= fee) {
    display(egg.name, '<p>Insufficient balance for another submission.</p>', egg);
    inviteLink(b, egg);
    return;
  }
  const limit = wallet.free - fee + (old?.ticks || 0);
  const min = (old?.ticks || 0) + 1;
  display(
    egg.name,
    (old ? row('Your sealed maximum', sol(old.ticks)) : '') +
      '<form id="bid"><label for="amount">Your maximum bid</label><div class="field"><button type="button" id="less" aria-label="Decrease by 0.1 SOL">−</button><input id="amount" inputmode="decimal" autocomplete="off" required value="' +
      (min / 10).toFixed(1) +
      '" aria-describedby="warning"><strong>SOL</strong><button type="button" id="more" aria-label="Increase by 0.1 SOL">+</button></div>' +
      '<div id="warning" role="alert"></div><div id="estimate"></div><p>' +
      (fee
        ? 'Each bid or raise costs an extra 0.1 SOL, even if you lose. A losing bid returns your maximum.'
        : 'Losing bids are returned in full.') +
      ' Winning wallets and starting balances are public after settlement.</p><button class="submit" id="seal">Seal ' +
      (old ? 'higher ' : '') +
      'bid</button></form>',
    egg,
  );
  inviteLink(b, egg);
  const field = $('amount');
  const validate = () => {
    const ticks = parseTicks(field.value, limit);
    const ok = ticks !== null && ticks >= min;
    $('seal').disabled = !ok;
    $('warning').textContent = ok
      ? ''
      : 'Use 0.1 SOL steps from ' + sol(min) + ' to ' + sol(limit) + '.';
    $('estimate').innerHTML = ok
      ? row('Reserve now', sol(ticks - (old?.ticks || 0))) +
        (fee
          ? row('Nonrefundable fee', sol(fee)) +
            row('Total due now', sol(ticks - (old?.ticks || 0) + fee))
          : '') +
        row('Minimum to trade if you win', sol(Math.min(ticks, 10))) +
        row('Seat fee cap before boosts', sol(Math.max(0, ticks - 10)))
      : '';
    return ok ? ticks : null;
  };
  field.oninput = validate;
  for (const [key, step] of [
    ['less', -1],
    ['more', 1],
  ])
    $(key).onclick = () => {
      field.value = (
        Math.min(limit, Math.max(min, (parseTicks(field.value, limit) ?? min) + step)) / 10
      ).toFixed(1);
      validate();
    };
  $('bid').onsubmit = (event) => {
    event.preventDefault();
    const ticks = validate();
    if (ticks === null || busy) return;
    $('seal').disabled = true;
    run(async () => {
      const first = !state.mine.length;
      const bid = await seal(state, id, ticks, read);
      remember(bid.record);
      accept(await request('bid', bid.request));
      display(
        'Bid sealed',
        row(egg.name, sol(ticks)) +
          row('Added to escrow', sol(ticks - (old?.ticks || 0))) +
          (fee ? row('Submission fee', sol(fee)) : '') +
          (first
            ? '<div id="invite"></div>'
            : '<p>You can bid on more eggs or close this page. Settlement is automatic.</p>') +
          '<button class="submit" id="again">Back to eggs</button>',
        egg,
      );
      if (first) renderX($('invite'));
      inviteLink(
        state.mine.find((item) => item.id === id),
        egg,
      );
      $('again').onclick = () => {
        modal.close();
        showMine(false);
      };
    });
  };
  validate();
  field.select();
}
$('dismiss').onclick = () => modal.close();
$('mine').onclick = $('filter').onclick = () => showMine(true);
$('all').onclick = () => showMine(false);
$('rules').onclick = () =>
  display(
    'How bidding works',
    '<p>Each egg awards one seat. Bid on several eggs to compete with separate balances. All SOL is simulated.</p>' +
      '<p><strong>Seal your maximum.</strong> Use 0.1 SOL steps. Your device proves each increase fits your available balance. Only the increase goes into escrow.</p>' +
      (state?.feeTicks
        ? '<p><strong>Submission fee.</strong> Every accepted bid and raise costs 0.1 SOL extra. Half goes to the top three traders, split 70% / 25% / 5%. Direct bids send the other half to the developer.</p><p><strong>Referral links.</strong> Each egg you bid on has its own link. Each submission by a new player who joins through that link sends 0.025 SOL to the developer and adds 0.025 SOL to your bid before ranking. Losing boosts go to the prize pool. Your own submission fees are returned only if the auction is cancelled.</p>'
        : '') +
      '<p><strong>Daily escrow.</strong> The total includes all eggs. It updates only after at least three wallets have bid or raised since the last update. Standings stay hidden.</p>' +
      '<p><strong>Settlement.</strong> Bids open automatically after closing. The earliest bid to reach its final boosted amount wins ties. Losing bidders recover their own maximum. Everyone sees the total, bidder counts, winning wallets and starting balances. Winners see the runner-up bid. Connecting X is optional and displays your handle only on eggs you win.</p>' +
      '<p><strong>Local test.</strong> The operator controls the decryption key and could read bids early. Keep browser storage to make further bids.</p>' +
      '<p><strong>Win a seat.</strong> Pay the next highest bid plus 0.1 SOL, or 0.1 SOL if alone. We cap the fee so you keep at least 1 SOL to trade, or your entire bid if smaller.</p>' +
      (state?.splitHostFee
        ? '<p>The host and prize pool split the seat fee equally. A lower runner-up bid leaves you more to trade.</p>'
        : '') +
      row('Winning bid', '10 SOL') +
      row('Runner-up', '6 SOL') +
      row('Seat fee', '6.1 SOL') +
      (state?.splitHostFee ? row('Host and prize pool', '3.05 SOL each') : '') +
      row('Trading balance', '3.9 SOL') +
      '<p>To try a shared auction on this Mac, open this page’s full URL in another browser profile. Shared auctions follow the timer.</p>',
  );
$('new').onclick = () => {
  display(
    'New auction',
    '<p>Start a new 15-minute auction. Each new field has 36–54 rivals competing across 30 eggs. Some join by referral or raise their bids. Choose Players only to play without simulated rivals.</p><button class="submit" id="bots">With simulated rivals</button><button class="submit" id="empty">Players only</button>',
  );
  $('bots').onclick = () => start(null, true);
  $('empty').onclick = () => start(null, false);
};
$('next-day').onclick = () =>
  run(async () => {
    const button = $('next-day');
    button.disabled = true;
    button.textContent = 'Advancing…';
    try {
      accept(await request('day'));
    } finally {
      button.disabled = false;
      button.textContent = 'Next day';
    }
  });
$('advance').onclick = () => {
  display(
    'Close bidding now?',
    state.canSkipDay !== undefined && state.bots
      ? '<p>Fast-forward through all remaining rival bids and settle every egg. This can take around 15 seconds.</p>'
      : '<p>This ends bidding on all 30 eggs and settles every seat.</p>',
  );
  const button = document.createElement('button');
  button.className = 'submit';
  button.textContent = 'Close and settle';
  button.onclick = () =>
    run(async () => {
      button.disabled = true;
      button.textContent = 'Verifying bids and settling…';
      accept(await request('advance'));
      modal.close();
    });
  $('panel').querySelector('.copy').append(button);
};
setInterval(tick, 1000);
setInterval(() => {
  if (state && state.phase !== 'closed') refresh();
}, 4000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
const params = new URLSearchParams(location.search);
start(params.get('room'), true, params.get('x'), params.get('ref'));
