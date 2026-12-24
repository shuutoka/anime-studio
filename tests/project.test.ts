import { describe, expect, it } from 'vitest';
import { eclipseDemo } from '../src/engine/examples';
import { flattenObjects, getMissingAssets, getRequiredAssets, parseDocument, timecode } from '../src/engine/project';
import { makeSafeFileName } from '../src/export/mp4';
import type { AnimationDocument } from '../src/engine/types';

const withAssets: AnimationDocument = { ...eclipseDemo, objects: [
  { id: 'group', type: 'group', x: 0, y: 0, children: [
    { id: 'a', type: 'image', x: 0, y: 0, width: 10, height: 10, asset: 'earth.png' },
    { id: 'b', type: 'image', x: 0, y: 0, width: 10, height: 10, asset: 'earth.png' },
    { id: 'c', type: 'image', x: 0, y: 0, width: 10, height: 10, asset: 'moon.png' },
  ] },
] };
describe('import et ressources', () => {
  it('importe le JSON existant et accepte le BOM UTF-8', () => {
    expect(parseDocument('\uFEFF' + JSON.stringify(eclipseDemo))).toEqual(eclipseDemo);
    expect(parseDocument('```json\n' + JSON.stringify(eclipseDemo) + '\n```')).toEqual(eclipseDemo);
  });
  it('refuse le JSON vide, malformé et le format non compatible', () => {
    expect(() => parseDocument('')).toThrow('vide');
    expect(() => parseDocument('{')).toThrow('Syntaxe JSON');
    expect(() => parseDocument('{"formatVersion": 2}')).toThrow('formatVersion');
  });
  it('détecte les ressources absentes dans les groupes sans doublons', () => {
    expect(flattenObjects(withAssets.objects).map(x => x.depth)).toEqual([0, 1, 1, 1]);
    expect(getRequiredAssets(withAssets)).toEqual(['earth.png', 'moon.png']);
    expect(getMissingAssets(withAssets, ['earth.png'])).toEqual(['moon.png']);
    expect(getMissingAssets(withAssets, ['earth.png', 'moon.png'])).toEqual([]);
  });
  it('refuse les animations ayant un tableau invalide', () => {
    expect(() => parseDocument(JSON.stringify({...eclipseDemo, objects:[{...eclipseDemo.objects[0],animations:{}}]}))).toThrow('animations doit être un tableau');
  });
  it('formate le temps à la précision image', () => {
    expect(timecode(3661 + 15/30)).toBe('01:01:01:15');
    expect(timecode(1/30)).toBe('00:00:00:01');
  });
  it('utilise une extension réelle et appropriée au conteneur', () => {
    expect(makeSafeFileName('mon film.mp4', 'webm')).toBe('mon_film.webm');
    expect(makeSafeFileName('mon film.webm', 'mp4')).toBe('mon_film.mp4');
  });
});
