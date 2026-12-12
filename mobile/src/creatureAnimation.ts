import { AnimationMixer, LoopOnce, LoopRepeat, PropertyBinding, SkinnedMesh, type AnimationClip, type Object3D } from 'three';
import { applyCreatureMorph } from './applyCreatureMorph.ts';
import type { MorphProfile } from './creatureMorph';

// Experimental controller for an already-loaded, artist-authored glTF scene.
// It does not own or dispose the scene, geometry, materials, or textures.
export function createCreatureAnimation(root: Object3D, animations: AnimationClip[], initial: MorphProfile) {
 if (!root || !Array.isArray(animations)) throw new Error('Invalid creature scene');
 const bones = new Set<Object3D>();
 root.traverse(object => { if (object instanceof SkinnedMesh) for (const bone of object.skeleton.bones) bones.add(bone); });
 if (!bones.size) throw new Error('Creature requires a skinned mesh');
 const idle = animations.filter(clip => clip.name === 'Idle');
 if (idle.length !== 1 || !Number.isFinite(idle[0].duration) || idle[0].duration <= 0 || idle[0].tracks.length === 0) throw new Error('Creature requires one nonempty Idle animation');
 // Growth comes from recorded signals, so idle clips must not overwrite it.
 if (idle[0].tracks.some(track => track.name.includes('morphTargetInfluences'))) throw new Error('Idle animation must not animate morph weights');
 // A nonempty clip can still target a missing node or a static object. Require
 // at least one changing transform on a bone actually used by the skin.
 const movesSkin = idle[0].tracks.some(track => {
  try {
   const parsed = PropertyBinding.parseTrackName(track.name);
   if (!['position', 'quaternion', 'scale'].includes(parsed.propertyName) || parsed.propertyIndex !== undefined) return false;
   const node = PropertyBinding.findNode(root, parsed.nodeName);
   const target = parsed.objectName === 'bones' && node instanceof SkinnedMesh && typeof parsed.objectIndex === 'string' ? node.skeleton.getBoneByName(parsed.objectIndex) : parsed.objectName ? null : node;
   const size = track.getValueSize();
   if (!target || !bones.has(target) || !Number.isInteger(size) || size < 1 || track.times.length < 2 || track.values.length !== track.times.length * size || !Array.from(track.times).every(Number.isFinite) || !Array.from(track.values).every(Number.isFinite)) return false;
   for (let i = size; i < track.values.length; i++) if (track.values[i] !== track.values[i % size]) return true;
   return false;
  } catch { return false; }
 });
 if (!movesSkin) throw new Error('Idle animation must move a bound skin bone');
 applyCreatureMorph(root, initial);
 const mixer = new AnimationMixer(root);
 let active = mixer.clipAction(idle[0]);
 active.play();
 let disposed = false;
 let returnToIdle = false, returnFade = 0;
 function play(name: string, fadeSeconds = 0.2, once = false) {
  if (disposed) throw new Error('Creature animation is disposed');
  if (typeof name !== 'string' || !name || !Number.isFinite(fadeSeconds) || fadeSeconds < 0 || fadeSeconds > 5 || typeof once !== 'boolean') throw new Error('Invalid animation request');
  const matches = animations.filter(clip => clip.name === name);
  if (matches.length !== 1 || !Number.isFinite(matches[0].duration) || matches[0].duration <= 0 || matches[0].tracks.length === 0) throw new Error('Creature animation unavailable');
  if (matches[0].tracks.some(track => track.name.includes('morphTargetInfluences'))) throw new Error('Animation must not animate morph weights');
  const next = mixer.clipAction(matches[0]);
  if (next === active && !once && !returnToIdle) return;
  // Cancel earlier interrupted fades before beginning a new transition.
  for (const clip of animations) { const action = mixer.existingAction(clip); if (action && action !== active && action !== next) action.stop(); }
  next.reset().setLoop(once ? LoopOnce : LoopRepeat, once ? 1 : Infinity).setEffectiveTimeScale(1).setEffectiveWeight(1);
  next.clampWhenFinished = once;
  next.play();
  if (next !== active) {
   if (fadeSeconds === 0) active.stop();
   else active.crossFadeTo(next, fadeSeconds, false);
  }
  active = next; returnToIdle = once; returnFade = fadeSeconds;
 }
 const onFinished = (event: { action: typeof active }) => {
  if (!disposed && returnToIdle && event.action === active) play('Idle', returnFade);
 };
 mixer.addEventListener('finished', onFinished);
 return {
  update(seconds: number) {
   if (disposed) throw new Error('Creature animation is disposed');
   if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Invalid animation delta');
   mixer.update(seconds);
  },
  apply(profile: MorphProfile) {
   if (disposed) throw new Error('Creature animation is disposed');
   return applyCreatureMorph(root, profile);
  },
  play,
  currentClip() { if (disposed) throw new Error('Creature animation is disposed'); return active.getClip().name; },
  dispose() {
   if (disposed) return;
   disposed = true;
   mixer.removeEventListener('finished', onFinished);
   mixer.stopAllAction();
   mixer.uncacheRoot(root);
  },
 };
}
