import { sealVote } from './ballot.mjs';

const $ = id => document.getElementById(id);
const climates = { 2: 'Rainforest', 5: 'Gathering clouds', 10: 'Tropical storm', 25: 'Volcanic unrest', 50: 'Eruption' };
const rules = 'One vote per winning egg. The middle vote sets the season cap. With an even count, the lower middle wins. Abstentions are excluded. No votes means 10×.';
let last;

export function renderVote(state, seat, submit) {
  const poll = state.league.vote;
  const host = $('referendum');
  const voting = !!poll?.key;
  $('reveal').hidden = state.guided || !voting || !state.solo;
  $('hatch').hidden = state.guided || voting || !state.league.preparing || !state.solo || !state.league.board.length;
  host.hidden = !poll;
  if (!poll) { last = null; return; }
  const key = JSON.stringify([state.room, seat?.id, seat?.vote, poll.cap, state.league.preparing]);
  if (last === key) return;
  last = key;
  host.dataset.cap = poll.cap || '';
  host.classList.toggle('compact', !state.league.preparing);
  $('vote-open').hidden = !voting;
  $('vote-result').hidden = voting;
  $('choices').replaceChildren();
  $('vote-status').textContent = '';
  if (!voting) {
    const count = poll.turnout;
    $('cap').textContent = poll.cap + '×';
    $('climate').textContent = climates[poll.cap];
    $('tally').textContent = count
      ? count + ' of ' + state.league.board.length + ' eggs voted · Lower median'
      : 'No votes cast · Default cap';
    $('vote-ending').textContent = state.league.preparing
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
  status.textContent = choice ? choice + '× saved. You can change or withdraw it until voting closes.'
    : revision ? 'Vote withdrawn. You can vote again until the deadline.' : 'Choose a cap to cast your vote. Skipping counts as an abstention.';
  for (const value of [...poll.options, ...(choice ? [null] : [])]) {
    const button = document.createElement('button');
    button.textContent = value ? value + '×' : 'Withdraw';
    button.setAttribute('aria-pressed', String(value === choice));
    button.disabled = value === choice;
    button.onclick = () => submit(async () => {
      status.textContent = 'Sealing your vote…';
      try {
        return await sealVote(state.room, poll.key, seat.id, revision, value);
      } catch {
        throw Error('Could not seal the vote in this browser. Use localhost or HTTPS.');
      }
    }, status);
    $('choices').append(button);
  }
}
