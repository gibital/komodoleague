'use strict';
const $ = (id) => document.getElementById(id);
const stages = ['Egg', 'Hatchling', 'Juvenile', 'Adult'];
const choices = ['Pending', 'Revise', 'Approved'];
const key = 'komodo.clutch.01.art.v1';
const warn = () => {
  $('warning').textContent = 'Local storage unavailable. Export notes before leaving this page.';
};
let saved = {};
try {
  saved = JSON.parse(localStorage.getItem(key) || '{}') || {};
} catch {
  warn();
}
const review = catalog.map(({ id, name }) => {
  const prior = saved[name];
  return {
    id,
    name,
    decision: choices.includes(prior?.decision) ? prior.decision : 'Pending',
    notes: typeof prior?.notes === 'string' ? prior.notes : '',
  };
});
function save() {
  try {
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(review.map((r) => [r.name, r]))));
  } catch {
    warn();
  }
}
function update() {
  const counts = choices.map((c) => review.filter((r) => r.decision === c).length);
  $('counts').textContent =
    counts[2] + ' approved · ' + counts[1] + ' to revise · ' + counts[0] + ' pending';
  let visible = 0;
  review.forEach(({ id, decision }, i) => {
    const article = $('row-' + id);
    const filter = $('show').value;
    const rigFilter = { surfaces: 'surface', stress: 'stress', rigs: 'rigged' }[filter];
    article.hidden = rigFilter ? !catalog[i][rigFilter] : filter !== 'all' && decision !== filter;
    if (!article.hidden) visible++;
    for (const b of article.querySelectorAll('[data-choice]'))
      b.setAttribute('aria-pressed', String(b.dataset.choice === decision));
  });
  $('empty').hidden = visible > 0;
}
let current = 0;
function inspect(index) {
  if (index < 0 || index >= catalog.length * 4) return;
  current = index;
  const entry = catalog[Math.floor(index / 4)],
    stage = index % 4;
  const source = entry.sources[stage];
  $('caption').textContent = entry.name + ' · ' + stages[stage];
  $('large').alt = $('caption').textContent;
  $('large').src = source;
  $('position').textContent = current + 1 + ' / ' + catalog.length * 4;
  $('prev').disabled = index === 0;
  $('next').disabled = index === catalog.length * 4 - 1;
  if (!$('viewer').open) $('viewer').showModal();
}
$('close').onclick = () => $('viewer').close();
$('prev').onclick = () => inspect(current - 1);
$('next').onclick = () => inspect(current + 1);
$('viewer').onkeydown = (event) => {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    inspect(current + (event.key === 'ArrowRight' ? 1 : -1));
  }
};
catalog.forEach(({ id, name, sources, rigged }, i) => {
  const entry = review[i],
    number = String(id).padStart(2, '0');
  $('jump').add(new Option(number + ' · ' + name, id));
  const article = document.createElement('article');
  article.id = 'row-' + id;
  article.innerHTML =
    '<div class="item-head"><h2><span class="no">' +
    number +
    '</span>' +
    name +
    '</h2><div class="actions" role="group" aria-label="Decision for ' +
    name +
    '"></div></div><div class="images"></div><details><summary>Art notes</summary><textarea rows="2" aria-label="Notes for ' +
    name +
    '" placeholder="Which stage or detail should change?"></textarea></details>';
  for (const value of choices) {
    const b = document.createElement('button');
    b.dataset.choice = value;
    b.textContent = value === 'Approved' ? 'Approve' : value;
    b.onclick = () => {
      entry.decision = value;
      if (value === 'Revise') notes.closest('details').open = true;
      save();
      update();
    };
    article.querySelector('.actions').append(b);
  }
  const notes = article.querySelector('textarea');
  notes.value = entry.notes;
  const summary = article.querySelector('summary');
  function noteLabel() {
    summary.textContent = notes.value ? 'Art notes · 1' : 'Art notes';
  }
  noteLabel();
  notes.oninput = () => {
    entry.notes = notes.value;
    noteLabel();
    save();
  };
  sources.forEach((source, j) => {
    const figure = document.createElement('figure');
    figure.innerHTML =
      '<figcaption>' +
      stages[j] +
      '</figcaption><button class="image"><img loading="' +
      (i < 2 ? 'eager' : 'lazy') +
      '" src="' +
      source +
      '" alt="' +
      name +
      ' · ' +
      stages[j] +
      '"></button>';
    figure.querySelector('button').onclick = () => inspect(i * 4 + j);
    article.querySelector('.images').append(figure);
  });
  if (rigged) {
    const panel = $('rig-preview').content.firstElementChild.cloneNode(true);
    panel.dataset.rig = name;
    if (catalog[i].surface) panel.dataset.surface = 'true';
    panel.setAttribute('aria-label', name + ' 3D evolution');
    panel.querySelector('canvas').setAttribute('aria-label', name + ' · drag or use arrow keys to rotate');
    panel.querySelector('input').setAttribute('aria-label', name + ' growth');
    panel.querySelector('.kicker').textContent = name + ' · 3D evolution';
    article.querySelector('.images').after(panel);
  }
  $('rows').append(article);
});
$('jump').onchange = () => {
  const id = $('jump').value;
  if (!id) return;
  $('show').value = 'all';
  update();
  $('row-' + id).scrollIntoView();
  $('jump').value = '';
};
$('show').onchange = () => {
  update();
  $('rows').scrollIntoView();
};
$('export').onclick = () => {
  const notes = review
    .map((r) => r.id + '. ' + r.name + ' — ' + r.decision + (r.notes ? '\n' + r.notes : ''))
    .join('\n\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob(['Komodo League · Season 01 · Baseline art review\n\n', notes], {
      type: 'text/plain;charset=utf-8',
    }),
  );
  a.download = 'komodo-art-review.txt';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
};
function filterFromLink() {
  const filter = location.hash.slice(1);
  $('show').value = ['surfaces', 'stress', 'rigs'].includes(filter) ? filter : 'all';
  update();
}
window.addEventListener('hashchange', filterFromLink);
filterFromLink();
