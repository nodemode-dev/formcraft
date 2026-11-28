import { describe, expect, it } from 'vitest';
import { modelFormat, previewable, splatFormat } from '@src/ui/viewers/kinds';

describe('modelFormat', () => {
  it('recognises model extensions case insensitively', () => {
    expect(modelFormat({ name: 'robot.glb', mime: '' })).toBe('glb');
    expect(modelFormat({ name: 'robot.GLTF', mime: '' })).toBe('gltf');
    expect(modelFormat({ name: 'a.b.Fbx', mime: 'application/octet-stream' })).toBe('fbx');
  });

  it('falls back to the mime type when the extension is unknown', () => {
    expect(modelFormat({ name: 'download', mime: 'model/gltf-binary' })).toBe('glb');
    expect(modelFormat({ name: 'scene.bin', mime: 'model/gltf+json' })).toBe('gltf');
  });

  it('prefers the extension over the mime type', () => {
    expect(modelFormat({ name: 'x.fbx', mime: 'model/gltf-binary' })).toBe('fbx');
  });

  it('returns null for other formats and for names without an extension', () => {
    expect(modelFormat({ name: 'x.obj', mime: 'model/obj' })).toBe('obj');
    expect(modelFormat({ name: 'glb', mime: '' })).toBeNull();
    expect(modelFormat({ name: '.glb', mime: '' })).toBeNull();
    expect(modelFormat({ name: 'trailing.', mime: '' })).toBeNull();
  });
});

describe('splatFormat', () => {
  it('recognises each splat extension', () => {
    for (const ext of ['spz', 'ply', 'splat', 'ksplat', 'sog']) {
      expect(splatFormat({ name: `scene.${ext}` })).toBe(ext);
    }
    expect(splatFormat({ name: 'SCENE.PLY' })).toBe('ply');
  });

  it('returns null for other names', () => {
    expect(splatFormat({ name: 'scene.glb' })).toBeNull();
    expect(splatFormat({ name: 'ply' })).toBeNull();
    expect(splatFormat({ name: '' })).toBeNull();
  });
});

describe('previewable', () => {
  it('previews any splat regardless of its name', () => {
    expect(previewable({ kind: 'splat', name: 'whatever', mime: '' })).toBe(true);
  });

  it('previews a model only when its format is known', () => {
    expect(previewable({ kind: 'model', name: 'a.glb', mime: '' })).toBe(true);
    expect(previewable({ kind: 'model', name: 'a.obj', mime: '' })).toBe(true);
  });

  it('does not preview other kinds even with a model extension', () => {
    expect(previewable({ kind: 'image', name: 'a.glb', mime: '' })).toBe(false);
    expect(previewable({ kind: 'other', name: 'a.ply', mime: '' })).toBe(false);
  });
});
