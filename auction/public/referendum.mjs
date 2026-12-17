import { capLabel, maxLeverage, sealVote } from './ballot.mjs';

const $ = id => document.getElementById(id);
const climates = { 2: 'Rainforest', 5: 'Gathering clouds', 10: 'Tropical storm', 25: 'Volcanic unrest', 50: 'Eruption' };
const rules = 'One vote per winning egg. The middle vote sets the season cap. With an even count, the lower middle wins. Abstentions are excluded. No votes means 10×.';
let last;

// The guided review and the timed ballot use the same scale and accessible value.
function slider(host, initial, onInput) {
  host.innerHTML = `
    <label class="vote-scale">
      <span>Season leverage limit <output></output></span>
      <input type="range" min="0" max="${maxLeverage}" step="1" aria-label="Season leverage limit">
      <span aria-hidden="true">Spot only <span>${maxLeverage}×</span></span>
    </label>`;
  const input = host.querySelector('input');
  input.value = initial ?? 10;
  const update = () => {
    const label = capLabel(input.valueAsNumber);
    input.setAttribute('aria-valuetext', label);
    host.querySelector('output').value = label;
    host.style.setProperty('--fill', input.valueAsNumber / maxLeverage * 100 + '%');
  };
  update();
  input.oninput = () => { update(); onInput(input.valueAsNumber); };
  return input;
}

export function reviewVote(host, state, seat) {
  const poll = state.league.vote;
  if (!poll?.key) {
    host.textContent = 'Season limit · ' + capLabel(poll.cap);
    return;
  }
  const { choice, revision } = seat.vote;
  host.innerHTML = `<div class="review-scale"></div>
    <label class="vote-opt"><input type="checkbox"> <span></span></label>
    <small>One vote per egg. The lower median sets the limit for simulated perpetuals. No votes means 10×.</small>`;
  const opt = host.querySelector('input');
  const label = host.querySelector('.vote-opt span');
  const update = () => {
    label.textContent = opt.checked ? 'Vote for ' + capLabel(input.valueAsNumber).toLowerCase() : 'Vote for this limit · Optional';
    host.classList.toggle('abstaining', !opt.checked);
  };
  const input = slider(host.firstElementChild, choice, () => { opt.checked = true; update(); });
  opt.checked = choice != null;
  opt.onchange = update;
  update();
  return () => {
    const value = opt.checked ? input.valueAsNumber : null;
    if (value !== choice) return sealVote(state.room, poll.key, seat.id, revision, value);
  };
}

export const singleReview = state => state.guided && state.solo &&
  state.mine.filter(s => s.vault && s.holdings).length === 1;

export function renderVote(state, seat, submit) {
  const poll = state.league.vote;
  const host = $('referendum');
  const voting = !!poll?.key;
  $('reveal').hidden = state.guided || !voting || !state.solo;
  $('hatch').hidden = state.guided || voting || !state.league.preparing || !state.solo || !state.league.board.length;
  host.hidden = !poll || (state.league.preparing && singleReview(state));
  if (host.hidden) { last = null; return; }
  const key = JSON.stringify([state.room, seat?.id, seat?.vote, poll.cap, state.league.preparing]);
  if (last === key) return;
  last = key;
  const tier = [2, 5, 10, 25].find(limit => poll.cap <= limit) ?? 50;
  host.dataset.climate = tier;
  host.classList.toggle('compact', !state.league.preparing);
  $('vote-open').hidden = !voting;
  $('vote-result').hidden = voting;
  $('choices').replaceChildren();
  $('vote-status').textContent = '';
  if (!voting) {
    const count = poll.turnout;
    $('cap').textContent = capLabel(poll.cap);
    $('climate').textContent = poll.cap === 0 ? 'Calm waters' : climates[tier];
    $('tally').textContent = count
      ? count + ' of ' + state.league.board.length + ' eggs voted · Lower median'
      : 'No votes cast · Default cap';
    $('vote-ending').textContent = poll.cap === 0 ? 'Perpetuals are off this season.' : state.league.preparing
      ? 'You can still adjust your coins until hatch. This cap applies to simulated perpetuals.'
      : 'Maximum leverage for simulated perpetuals.';
    return;
  }
  $('vote-rules').textContent = rules;
  $('vote-egg').textContent = seat ? 'Vote for ' + state.eggs[seat.id].name : 'Winning eggs vote in private';
  if (!seat) {
    $('vote-status').textContent = 'The cap and turnout will appear here when voting closes. Portfolios stay editable for one more day.';
    return;
  }
  const { choice, revision } = seat.vote;
  const status = $('vote-status');
  const hostChoices = $('choices');
  const cast = document.createElement('button');
  const withdraw = document.createElement('button');
  const saved = choice != null;
  const receipt = saved ? capLabel(choice) + ' saved.' : revision ? 'Vote withdrawn.' : 'No vote cast.';
  const update = value => {
    cast.textContent = saved ? 'Update vote' : 'Cast vote';
    cast.disabled = value === choice;
    status.textContent = receipt + (cast.disabled ? ' You can change it until voting closes.' :
      ' Select “' + cast.textContent + '” to submit ' + capLabel(value) + '.');
  };
  const input = slider(hostChoices, choice, update);
  update(input.valueAsNumber);
  const send = value => submit(async () => {
    status.textContent = 'Sealing your vote…';
    try {
      return await sealVote(state.room, poll.key, seat.id, revision, value);
    } catch {
      throw Error('Could not seal the vote in this browser. Use localhost or HTTPS.');
    }
  }, status);
  cast.className = 'primary';
  cast.onclick = () => send(input.valueAsNumber);
  hostChoices.append(cast);
  if (saved) {
    withdraw.textContent = 'Withdraw';
    withdraw.onclick = () => send(null);
    hostChoices.append(withdraw);
  }
}
