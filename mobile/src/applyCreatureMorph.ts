import { Mesh, type Object3D } from 'three';
import type { MorphProfile } from './creatureMorph';

// These are artist-authored glTF morph-target names, not extra geometry to
// attach. Validate the whole model before changing any influences.
export const MORPH_TARGETS = {
 maturity: 'komodo_maturity', bodyDepth: 'komodo_body_depth', headShape: 'komodo_head_shape',
 hideRugosity: 'komodo_hide_rugosity', dorsalGrowth: 'komodo_dorsal_growth', throatGrowth: 'komodo_throat_growth',
} as const;
export function applyCreatureMorph(root: Object3D, profile: MorphProfile) {
 if (!root || profile?.version !== 1 || !profile.weights) throw new Error('Invalid creature morph');
 const changes: { influences: number[]; index: number; value: number }[] = [];
 const found = new Set<string>();
 root.traverse(object => {
  if (!(object instanceof Mesh) || !object.morphTargetDictionary || !object.morphTargetInfluences) return;
  for (const [key, name] of Object.entries(MORPH_TARGETS)) {
   const index = object.morphTargetDictionary[name];
   if (index === undefined) continue;
   const weight = profile.weights[key as keyof typeof MORPH_TARGETS];
   if (!Number.isInteger(index) || index < 0 || index >= object.morphTargetInfluences.length || changes.some(change => change.influences === object.morphTargetInfluences && change.index === index) || (weight !== null && (!Number.isInteger(weight) || weight < 0 || weight > 10000))) throw new Error('Invalid creature morph target');
   found.add(name); changes.push({ influences: object.morphTargetInfluences, index, value: (weight ?? 0) / 10000 });
  }
 });
 const missing = Object.values(MORPH_TARGETS).filter(name => !found.has(name));
 if (missing.length) throw new Error(`Creature is missing morph targets: ${missing.join(', ')}`);
 for (const change of changes) change.influences[change.index] = change.value;
 return { ecosystemAvailable: profile.ecosystemObservedAtMs !== null, bracketPositionAvailable: profile.weights.headShape !== null };
}
