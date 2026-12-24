import type { AnimationDocument, SceneObject } from './types';
import { validateAnimation } from './validate';

export const JSON_LIMIT = 20 * 1024 * 1024;
export const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);
export const isJsonFile = (file: File) => /\.json$/i.test(file.name) || file.type === 'application/json';
export const isImageFile = (file: File) => IMAGE_TYPES.has(file.type);
export function parseDocument(text: string): AnimationDocument {
  if (!text.trim()) throw new Error('Le document JSON est vide.');
  if (new Blob([text]).size > JSON_LIMIT) throw new Error('Le JSON dépasse 20 Mo.');
  let value: unknown;
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(trimmed);
  try { value = JSON.parse(fenced?.[1] ?? trimmed); }
  catch (error) { throw new Error(`Syntaxe JSON invalide : ${error instanceof Error ? error.message : 'vérifiez le document.'}`); }
  const result = validateAnimation(value);
  if (!result.ok || !result.value) throw new Error(result.errors.join('\n'));
  return result.value;
}
export function flattenObjects(objects: SceneObject[], depth = 0): { object: SceneObject; depth: number }[] {
  return objects.flatMap(object => [{ object, depth }, ...flattenObjects(object.children ?? [], depth + 1)]);
}
export function getRequiredAssets(document: AnimationDocument): string[] {
  return [...new Set(flattenObjects(document.objects).flatMap(({ object }) => object.type === 'image' && object.asset ? [object.asset] : []))];
}
export function getMissingAssets(document: AnimationDocument, names: string[]): string[] {
  return getRequiredAssets(document).filter(name => !names.includes(name));
}
export function timecode(seconds: number): string {
  const frames = Math.max(0, Math.floor(seconds * 30 + 0.00001));
  return [Math.floor(frames / 108000), Math.floor(frames / 1800) % 60, Math.floor(frames / 30) % 60, frames % 30].map(n => String(n).padStart(2, '0')).join(':');
}
export function formatDuration(seconds: number): string {
  const hundredths = Math.max(0, Math.round(seconds * 100));
  const whole = Math.floor(hundredths / 100);
  const fractional = hundredths % 100;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}${fractional ? `.${String(fractional).padStart(2, '0')}` : ''}`;
}
