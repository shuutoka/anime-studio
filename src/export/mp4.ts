import {
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  WebMOutputFormat,
  Output,
  Quality,
  StreamTarget,
  canEncodeVideo,
} from 'mediabunny';
import type { AnimationDocument } from '../engine/types';
import { getExportFrameCount, getSceneTimeForFrame } from '../engine/timeline';
import { renderFrame, type ImageAssets } from '../engine/render';

export interface ExportOptions {
  document: AnimationDocument;
  speed: number;
  width: 1920 | 1280;
  height: 1080 | 720;
  fileName: string;
  assets: ImageAssets;
  onProgress: (progress: number, frame: number, total: number) => void;
  onStatus: (status: string) => void;
  isCancelled: () => boolean;
  writable?: FileSystemWritableFileStream;
  format?: VideoFormat;
  quality?: VideoQuality;
}

export type VideoFormat = 'mp4' | 'webm';
export type VideoQuality = 'medium' | 'high';
export const VIDEO_FORMATS = {
  mp4: { codec: 'avc', mime: 'video/mp4', label: 'MP4 / H.264' },
  webm: { codec: 'vp9', mime: 'video/webm', label: 'WebM / VP9' },
} as const;

export interface ExportResult { fileName: string; bytes?: number; savedDirectly: boolean; }

export function makeSafeFileName(name: string, format: VideoFormat = 'mp4'): string {
  const base = name.trim().replace(/\.(mp4|webm)$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, '_').replace(/^\.+|\.+$/g, '').slice(0, 120);
  return `${base || 'animation'}.${format}`;
}

export async function checkVideoSupport(width: number, height: number, format: VideoFormat = 'mp4', quality: VideoQuality = 'high'): Promise<{ supported: boolean; message: string }> {
  if (typeof VideoEncoder === 'undefined') return { supported: false, message: 'Ce navigateur ne fournit pas WebCodecs. Essayez la dernière version de Chrome ou Edge sur ordinateur.' };
  try {
    const supported = await canEncodeVideo(VIDEO_FORMATS[format].codec, { width, height, frameRate: 30, quality: new Quality(quality) });
    return supported
      ? { supported: true, message: `${VIDEO_FORMATS[format].label} disponible sur cet appareil.` }
      : { supported: false, message: `L’encodage ${VIDEO_FORMATS[format].label} n’est pas disponible en ${width}×${height}. Essayez un autre format ou une résolution inférieure.` };
  } catch (error) {
    return { supported: false, message: error instanceof Error ? error.message : 'Impossible de vérifier l’encodage vidéo.' };
  }
}

export const checkMp4Support = (width: number, height: number) => checkVideoSupport(width, height);

export async function exportVideo(options: ExportOptions): Promise<ExportResult> {
  const { document, speed, width, height, assets, onProgress, onStatus, isCancelled } = options;
  const format = options.format ?? 'mp4';
  const quality = options.quality ?? 'high';
  const fileName = makeSafeFileName(options.fileName || document.name, format);
  const support = await checkVideoSupport(width, height, format, quality);
  if (!support.supported) {
    try { await options.writable?.abort(); } catch { /* already closed */ }
    throw new Error(support.message);
  }

  let writable: FileSystemWritableFileStream | null = options.writable ?? null;
  let output: Output | null = null;
  let videoSource: CanvasSource | null = null;
  let direct = false;
  direct = Boolean(writable);
  const target = writable
    ? new StreamTarget(writable, { chunked: true, chunkSize: 4 * 1024 * 1024 })
    : new BufferTarget();
  const canvas = window.document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Impossible de créer la surface de rendu vidéo.');
  const frameCount = getExportFrameCount(document, speed);
  try {
    videoSource = new CanvasSource(canvas, { codec: VIDEO_FORMATS[format].codec, quality: new Quality(quality) });
    output = new Output({ format: format === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat(), target });
    output.addVideoTrack(videoSource, { frameRate: 30 });
    output.setMetadataTags({ title: document.name, artist: 'Science & Découverte — Animation Studio' });
    await output.start();
    onStatus(`Rendu et encodage ${VIDEO_FORMATS[format].label}…`);
    const frameDuration = 1 / 30;
    for (let frame = 0; frame < frameCount; frame++) {
      if (isCancelled()) {
        await output.cancel();
        throw new DOMException('Export annulé.', 'AbortError');
      }
      const time = getSceneTimeForFrame(frame, speed, document);
      renderFrame(canvas, document, time, width, height, assets);
      await videoSource.add(frame * frameDuration, frameDuration, { keyFrame: frame === 0 });
      if (frame % 6 === 0 || frame === frameCount - 1) onProgress((frame + 1) / frameCount, frame + 1, frameCount);
      // Yield regularly so playback controls, progress, and cancel remain responsive.
      if (frame % 6 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    if (isCancelled()) {
      await output.cancel();
      throw new DOMException('Export annulé.', 'AbortError');
    }
    onStatus('Finalisation de la vidéo…');
    await output.finalize();
    if (direct) return { fileName, savedDirectly: true };
    const buffer = (target as BufferTarget).buffer;
    if (!buffer) throw new Error('Le conteneur vidéo n’a pas produit de fichier.');
    const blob = new Blob([buffer], { type: VIDEO_FORMATS[format].mime });
    const url = URL.createObjectURL(blob);
    try {
      const anchor = window.document.createElement('a'); anchor.href = url; anchor.download = fileName; anchor.click();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
    return { fileName, bytes: blob.size, savedDirectly: false };
  } catch (error) {
    if (output && output.state !== 'canceled' && output.state !== 'finalized') {
      try { await output.cancel(); } catch { /* Preserve the original error. */ }
    }
    throw error;
  } finally {
    try { videoSource?.close(); } catch { /* encoder may already be closed */ }
    canvas.width = 1; canvas.height = 1;
    if (direct && output?.state !== 'finalized') {
      try { await writable?.abort(); } catch { /* file may already be closed */ }
    }
  }
}

export const exportMp4 = (options: ExportOptions) => exportVideo({ ...options, format: 'mp4' });
