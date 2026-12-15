import catalog from '../../auction/review/catalog.js';

// A single opt-in in the art catalog enables the offline build, review and
// regression checks. The paid Meshy workflow is always a separate command.
export const reviewRigs = catalog.filter(entry => entry.rigged).map(({name}) => {
  if (!/^[A-Za-z]+$/.test(name)) throw Error('Invalid rig name in review catalog');
  return name.toLowerCase();
});

export const surfaceRigs = catalog.filter(r=>r.rigged&&r.surface).map(r=>r.name.toLowerCase());
export const stressRigs = catalog.filter(r=>r.stress).map(r=>r.name.toLowerCase());
