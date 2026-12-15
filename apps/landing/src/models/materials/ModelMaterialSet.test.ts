import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { ModelMaterialSet, overlayFade } from './ModelMaterialSet';
import { useModelMaterials, type UseModelMaterialsOptions } from './useModelMaterials';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const hex = (c: THREE.Color) => `#${c.getHexString()}`;

describe('ModelMaterialSet', () => {
  for (const mode of ['anatomy', 'analysis'] as const) {
    it(`${mode}: builds every surface and overlay material once`, () => {
      const set = new ModelMaterialSet(mode, 'high', '#f62979', '#f36b83');
      expect(Object.keys(set.surfaces).sort()).toEqual(
        ['bone', 'boneSection', 'cartilage', 'ligament', 'marker', 'markerBase', 'meniscus', 'metal', 'tendon'].sort(),
      );
      expect(set.all.length).toBe(Object.keys(set.surfaces).length + Object.keys(set.overlays).length);
      expect(new Set(set.all).size).toBe(set.all.length);
      set.dispose();
    });
  }

  it('applies accent, clipping planes and the dissolve in place (no new materials)', () => {
    const set = new ModelMaterialSet('analysis', 'low', '#ff8129', '#f7e75c');
    const before = [...set.all];
    const plane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);

    set.setAccent('#42bfa9', '#a5e7c4');
    expect(hex(set.overlays.accent.color)).toBe('#42bfa9');
    expect(hex(set.overlays.secondary.color)).toBe('#a5e7c4');
    expect(hex(set.shared.uEdgeColor.value)).toBe('#42bfa9');

    set.setPlanes([plane]);
    for (const m of set.all) expect(m.clippingPlanes).toEqual([plane]);
    set.setPlanes(undefined);
    for (const m of set.all) expect(m.clippingPlanes).toBeNull();

    set.setAppear(1.7);
    expect(set.shared.uAppear.value).toBe(1);
    set.setAppear(0.5);
    expect(set.shared.uAppear.value).toBe(0.5);
    const base = set.overlays.accent.userData.mgBaseOpacity as number;
    expect(set.overlays.accent.opacity).toBeCloseTo(base * overlayFade(0.5), 6);
    set.setAppear(0.2);
    expect(set.overlays.accent.opacity).toBe(0);

    expect(set.all).toEqual(before);
    set.dispose();
  });

  it('registered extras receive planes, the overlay fade and the accent until unregistered', () => {
    const set = new ModelMaterialSet('analysis', 'high', '#55c5e2', '#b88ce7');
    const label = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8 });
    label.userData.mgBaseOpacity = 0.8;
    const unregister = set.register(label, 'secondary');
    expect(hex(label.color)).toBe('#b88ce7');
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.2);
    set.setPlanes([plane]);
    expect(label.clippingPlanes).toEqual([plane]);
    set.setAppear(0.625);
    expect(label.opacity).toBeCloseTo(0.8 * overlayFade(0.625), 6);
    unregister();
    set.setPlanes(undefined);
    expect(label.clippingPlanes).toEqual([plane]);
    set.dispose();
  });
});

describe('useModelMaterials', () => {
  let container: HTMLDivElement | null = null;
  afterEach(() => container?.remove());

  it('keeps one set across accent/appear/plane changes and recreates it only for mode or quality', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const seen: ModelMaterialSet[] = [];
    const Probe = (props: UseModelMaterialsOptions) => {
      seen.push(useModelMaterials(props));
      return null;
    };
    const plane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
    const render = (props: UseModelMaterialsOptions) => act(() => root.render(createElement(Probe, props)));

    render({ mode: 'anatomy', accent: '#f62979', secondaryAccent: '#f36b83' });
    const first = seen[seen.length - 1];
    render({ mode: 'anatomy', accent: '#42bfa9', secondaryAccent: '#a5e7c4', appear: 0.4, clippingPlanes: [plane] });
    const second = seen[seen.length - 1];
    expect(second).toBe(first);
    expect(first.appear).toBe(0.4);
    expect(first.planes).toEqual([plane]);
    expect(hex(first.overlays.accent.color)).toBe('#42bfa9');

    render({ mode: 'analysis', accent: '#42bfa9', secondaryAccent: '#a5e7c4' });
    const third = seen[seen.length - 1];
    expect(third).not.toBe(first);
    expect(third.mode).toBe('analysis');
    render({ mode: 'analysis', accent: '#42bfa9', secondaryAccent: '#a5e7c4', quality: 'low' });
    expect(seen[seen.length - 1].quality).toBe('low');
    act(() => root.unmount());
  });
});
