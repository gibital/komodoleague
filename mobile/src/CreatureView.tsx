import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import * as THREE from 'three';
import { createCreatureScene, disposeScene } from './creatureScene';

export default function CreatureView({ hatched, traits = [] }: { hatched: boolean; traits?: readonly string[] }) {
  const cleanup = useRef<(() => void) | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => { cleanup.current?.(); cleanup.current = null; }, []);
  function onContextCreate(gl: ExpoWebGLRenderingContext) {
    cleanup.current?.();
    let frame = 0, active = AppState.currentState === 'active', reduced = false, stopped = false;
    let renderer: THREE.WebGLRenderer | null = null;
    let dispose = () => {};
    try {
      const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
      const canvas = { width, height, style: {}, addEventListener: () => {}, removeEventListener: () => {}, setAttribute: () => {} } as unknown as HTMLCanvasElement;
      renderer = new THREE.WebGLRenderer({ canvas, context: gl as unknown as WebGLRenderingContext, antialias: true, alpha: false });
      renderer.setSize(width, height, false);
      const built = createCreatureScene(hatched, traits);
      built.camera.aspect = width / height; built.camera.updateProjectionMatrix();
      dispose = () => { disposeScene(built.scene); renderer?.dispose(); };
      const render = () => {
        frame = 0;
        if (stopped || !active) return;
        const time = reduced ? 0 : Date.now() / 1000;
        built.creature.rotation.y = Math.sin(time * 0.45) * 0.12;
        built.creature.position.y = reduced ? 0 : Math.sin(time * 1.5) * 0.025;
        try { renderer?.render(built.scene, built.camera); gl.endFrameEXP(); }
        catch { cleanup.current?.(); cleanup.current = null; setFailed(true); return; }
        if (!reduced) frame = requestAnimationFrame(render);
      };
      const redraw = () => { if (frame) cancelAnimationFrame(frame); frame = 0; if (active && !stopped) frame = requestAnimationFrame(render); };
      const appSubscription = AppState.addEventListener('change', state => { active = state === 'active'; redraw(); });
      const motionSubscription = AccessibilityInfo.addEventListener('reduceMotionChanged', enabled => { reduced = enabled; redraw(); });
      AccessibilityInfo.isReduceMotionEnabled().then(enabled => { if (!stopped) { reduced = enabled; redraw(); } }).catch(() => {});
      cleanup.current = () => { stopped = true; if (frame) cancelAnimationFrame(frame); appSubscription.remove(); motionSubscription.remove(); dispose(); };
      redraw();
    } catch {
      stopped = true;
      dispose();
      setFailed(true);
    }
  }
  if (failed || Platform.OS === 'web') return <View style={styles.fallback}><Text style={styles.fallbackText}>{hatched ? 'KOMODO' : '◉'}</Text><Text style={styles.fallbackNote}>3D preview unavailable on this device.</Text></View>;
  return <GLView key={`${hatched ? 'hatched' : 'egg'}:${traits.join('|')}`} style={styles.view} onContextCreate={onContextCreate} accessibilityLabel={hatched ? 'Komodo creature' : 'Komodo egg'} />;
}
const styles = StyleSheet.create({ view: { width: '100%', height: 260 }, fallback: { height: 260, width: '100%', alignItems: 'center', justifyContent: 'center' }, fallbackText: { color: '#c1ee97', fontSize: 42, fontWeight: '800' }, fallbackNote: { color: '#9db5a3', marginTop: 8, fontSize: 11 } });
