import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnimationDocument } from '../engine/types';
import { DEFAULT_DOCUMENT } from '../engine/types';
import { eclipseDemo, tapewormDemo } from '../engine/examples';
import { prepareSvgAssets, renderFrame, type ImageAssets } from '../engine/render';
import { flattenObjects, formatDuration, getMissingAssets, getRequiredAssets, isImageFile, isJsonFile, JSON_LIMIT, parseDocument, timecode } from '../engine/project';
import { getExportDuration, getExportFrameCount, getSceneTimeForFrame, SPEEDS } from '../engine/timeline';
import { checkVideoSupport, exportVideo, makeSafeFileName, VIDEO_FORMATS, type VideoFormat, type VideoQuality } from '../export/mp4';

const demos = [
  { id: 'eclipse', label: 'Éclipse solaire', detail: 'Astronomie · 20 s', symbol: '◉', file: 'eclipse_solaire.json', doc: eclipseDemo },
  { id: 'tapeworm', label: 'Cycle du ténia', detail: 'Biologie · 30 s', symbol: '≋', file: 'cycle_tenia_chat.json', doc: tapewormDemo },
];
const RESOLUTIONS = { '1080p': [1920, 1080], '720p': [1280, 720] } as const;
const ACCEPT = '.json,application/json,image/png,image/jpeg,image/webp,image/gif,image/avif';
const ICONS: Record<string, string> = { text: 'T', rectangle: '▭', circle: '●', ellipse: '◐', line: '╱', arrow: '↗', group: '▤', image: '▧', svg: '◇' };
const emptyAssets = (): ImageAssets => Object.create(null) as ImageAssets;
const formatSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
const tickLabel = (t: number, duration: number) => duration < 8 ? `${Number(t.toFixed(2))}s` : formatDuration(t);
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Une erreur inconnue est survenue.';
const downloadJson = (data: AnimationDocument, filename: string) => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
type SavePicker = (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<{ createWritable: () => Promise<FileSystemWritableFileStream> }>;

export default function AnimationStudio() {
  const [animation, setAnimation] = useState<AnimationDocument>(() => structuredClone(eclipseDemo));
  const [sourceName, setSourceName] = useState('eclipse_solaire.json');
  const [activeDemo, setActiveDemo] = useState('eclipse');
  const [playhead, setPlayhead] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [resolution, setResolution] = useState<keyof typeof RESOLUTIONS>('1080p');
  const [format, setFormat] = useState<VideoFormat>('mp4');
  const [quality, setQuality] = useState<VideoQuality>('high');
  const [outputName, setOutputName] = useState('eclipse_solaire');
  const [isPlaying, setIsPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [previewQuality, setPreviewQuality] = useState<'auto' | 'full'>('auto');
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState(0);
  const [frameProgress, setFrameProgress] = useState(0);
  const [status, setStatus] = useState('Exemple chargé. Prêt à lire ou à exporter.');
  const [error, setError] = useState('');
  const [support, setSupport] = useState<{ supported: boolean; message: string } | null>(null);
  const [assets, setAssets] = useState<ImageAssets>(emptyAssets);
  const [svgAssets, setSvgAssets] = useState<ImageAssets>(emptyAssets);
  const [svgReady, setSvgReady] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [pasteError, setPasteError] = useState('');
  const [directSave, setDirectSave] = useState(false);
  const [animatedOnly, setAnimatedOnly] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const clockRef = useRef(0);
  const cancelRef = useRef(false);
  const transferRef = useRef(false);
  const urlsRef = useRef<Map<string, string>>(new Map());
  const duration = animation.duration;
  const [outWidth, outHeight] = RESOLUTIONS[resolution];
  const previewWidth = previewQuality === 'full' ? outWidth : Math.min(960, outWidth);
  const previewHeight = Math.round(previewWidth * outHeight / outWidth);
  const totalOutput = getExportDuration(animation, speed);
  const totalFrames = getExportFrameCount(animation, speed);
  const allObjects = useMemo(() => flattenObjects(animation.objects), [animation]);
  const layerRows = useMemo(() => animatedOnly ? allObjects.filter(({ object }) => object.animations?.length || object.start !== undefined || object.end !== undefined) : allObjects, [allObjects, animatedOnly]);
  const assetNames = useMemo(() => Object.keys(assets), [assets]);
  const needed = useMemo(() => getRequiredAssets(animation), [animation]);
  const missing = useMemo(() => getMissingAssets(animation, assetNames), [animation, assetNames]);
  const mergedAssets = useMemo(() => Object.assign(emptyAssets(), assets, svgAssets), [assets, svgAssets]);
  const currentFileName = makeSafeFileName(outputName || sourceName, format);
  const savePicker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  const locked = busy || importing;

  const seek = useCallback((t: number) => {
    const next = Math.min(duration, Math.max(0, t));
    clockRef.current = next; setPlayhead(next); setIsPlaying(false);
  }, [duration]);
  const togglePlay = useCallback(() => {
    if (locked || !animation.objects.length || !svgReady) return;
    if (isPlaying) { setIsPlaying(false); setPlayhead(clockRef.current); }
    else { if (clockRef.current >= duration) { clockRef.current = 0; setPlayhead(0); } setIsPlaying(true); }
  }, [locked, animation.objects.length, svgReady, isPlaying, duration]);
  const clearAssets = () => { urlsRef.current.forEach(url => URL.revokeObjectURL(url)); urlsRef.current.clear(); setAssets(emptyAssets()); };
  const setDocument = (doc: AnimationDocument, name: string, demo = '') => {
    clearAssets(); setSvgReady(false); setAnimation(doc); setSourceName(name); setActiveDemo(demo);
    setOutputName(name.replace(/\.json$/i, '').replace(/\s+/g, '_'));
    clockRef.current = 0; setPlayhead(0); setIsPlaying(false); setProgress(0); setFrameProgress(0); setError(''); setStatus(`Animation chargée : ${doc.name}`);
  };

  useEffect(() => {
    let alive = true; setSupport(null);
    checkVideoSupport(outWidth, outHeight, format, quality).then(result => { if (alive) setSupport(result); });
    return () => { alive = false; };
  }, [outWidth, outHeight, format, quality]);
  useEffect(() => {
    let alive = true; let dispose = () => {}; const prepared = emptyAssets();
    setSvgReady(false); setSvgAssets(emptyAssets());
    prepareSvgAssets(animation.objects, prepared).then(cleanup => {
      if (!alive) cleanup(); else { dispose = cleanup; setSvgAssets(prepared); setSvgReady(true); }
    }).catch(e => { if (alive) setError(`SVG : ${errorMessage(e)}`); });
    return () => { alive = false; dispose(); };
  }, [animation]);
  useEffect(() => () => { urlsRef.current.forEach(url => URL.revokeObjectURL(url)); urlsRef.current.clear(); }, []);
  const draw = useCallback((t: number) => {
    if (!canvasRef.current) return;
    try { renderFrame(canvasRef.current, animation, t, previewWidth, previewHeight, mergedAssets); }
    catch (e) { setIsPlaying(false); setError(`Aperçu : ${errorMessage(e)}`); }
  }, [animation, previewWidth, previewHeight, mergedAssets]);
  useEffect(() => { if (!isPlaying && !busy) draw(clockRef.current); }, [draw, playhead, isPlaying, busy]);
  useEffect(() => {
    if (!isPlaying || busy || !svgReady) return;
    let raf = 0, lastUi = 0, lastFrame = -1;
    const started = performance.now() - clockRef.current / speed * 1000;
    const tick = (now: number) => {
      let t = (now - started) / 1000 * speed;
      if (loop) t %= duration;
      else t = Math.min(duration, t);
      clockRef.current = t;
      const frame = Math.floor(t / speed * 30);
      if (frame !== lastFrame || (!loop && t >= duration)) { draw(!loop && t >= duration ? duration : Math.min(duration, frame * speed / 30)); lastFrame = frame; }
      if (now - lastUi >= 80 || (!loop && t >= duration)) { setPlayhead(t); lastUi = now; }
      if (!loop && t >= duration) { setIsPlaying(false); setStatus('Lecture terminée.'); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, busy, svgReady, duration, speed, loop, draw]);
  useEffect(() => {
    const keyboard = (ev: KeyboardEvent) => {
      if (locked || pasteOpen || ev.altKey || ev.ctrlKey || ev.metaKey || (ev.target instanceof HTMLElement && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'A'].includes(ev.target.tagName))) return;
      if (ev.code === 'Space') { ev.preventDefault(); togglePlay(); }
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { ev.preventDefault(); seek(clockRef.current + (ev.key === 'ArrowLeft' ? -1 : 1) * speed / 30); }
      if (ev.key === 'Home') { ev.preventDefault(); seek(0); }
    };
    window.addEventListener('keydown', keyboard); return () => window.removeEventListener('keydown', keyboard);
  }, [locked, pasteOpen, togglePlay, seek, speed]);

  const importFiles = async (files: File[]) => {
    if (!files.length || transferRef.current || busy) return;
    transferRef.current = true; setImporting(true); setIsPlaying(false); setError('');
    const images = files.filter(isImageFile), jsons = files.filter(isJsonFile);
    const newUrls = new Map<string, string>();
    try {
      if (jsons.length > 1) throw new Error('Choisissez un seul fichier JSON par animation.');
      if (files.some(file => !isJsonFile(file) && !isImageFile(file))) throw new Error('Formats acceptés : JSON, PNG, JPEG, WebP, GIF, AVIF.');
      let doc: AnimationDocument | undefined;
      if (jsons[0]) { if (jsons[0].size > JSON_LIMIT) throw new Error('Le JSON dépasse 20 Mo.'); doc = parseDocument(await jsons[0].text()); }
      const next = Object.assign(emptyAssets(), doc ? {} : assets);
      for (const file of images) {
        if (newUrls.has(file.name)) throw new Error(`Le fichier ${file.name} est présent deux fois.`);
        if (file.size > 50 * 1024 * 1024) throw new Error(`${file.name} dépasse 50 Mo.`);
        const url = URL.createObjectURL(file); newUrls.set(file.name, url);
        const image = new Image(); image.src = url;
        try { await image.decode(); } catch { throw new Error(`Image illisible : ${file.name}`); }
        next[file.name] = image;
      }
      if (doc) setDocument(doc, jsons[0].name);
      newUrls.forEach((url, name) => { const previous = urlsRef.current.get(name); if (previous) URL.revokeObjectURL(previous); urlsRef.current.set(name, url); });
      setAssets(next); setStatus(doc ? `Animation importée${images.length ? ` avec ${images.length} image(s)` : ''}.` : `${Object.keys(next).length} image(s) importée(s).`);
    } catch (e) { newUrls.forEach(url => URL.revokeObjectURL(url)); setError(errorMessage(e)); setStatus('Import refusé. La scène précédente est conservée.'); }
    finally { transferRef.current = false; setImporting(false); }
  };
  const removeAsset = (name: string) => {
    const url = urlsRef.current.get(name); if (url) URL.revokeObjectURL(url); urlsRef.current.delete(name);
    const next = Object.assign(emptyAssets(), assets); delete next[name]; setAssets(next);
  };
  const importPasted = () => {
    try { const doc = parseDocument(jsonText); setDocument(doc, makeSafeFileName(doc.name).replace(/\.mp4$/, '.json')); setPasteOpen(false); setJsonText(''); setPasteError(''); }
    catch (e) { setPasteError(errorMessage(e)); }
  };
  const doExport = async () => {
    if (locked || transferRef.current || !support?.supported || missing.length || !svgReady || !animation.objects.length) return;
    transferRef.current = true; setBusy(true); setIsPlaying(false); setProgress(0); setFrameProgress(0); setError(''); cancelRef.current = false;
    let writable: FileSystemWritableFileStream | undefined;
    try {
      if (directSave && savePicker) {
        const handle = await savePicker.call(window, { suggestedName: currentFileName, types: [{ description: VIDEO_FORMATS[format].label, accept: { [VIDEO_FORMATS[format].mime]: [`.${format}`] } }] });
        writable = await handle.createWritable();
      }
      if (cancelRef.current) throw new DOMException('Export annulé.', 'AbortError');
      const result = await exportVideo({ document: animation, speed, width: outWidth, height: outHeight, fileName: currentFileName, assets: mergedAssets, format, quality, writable,
        onProgress: (p, frame) => { setProgress(p); setFrameProgress(frame); }, onStatus: setStatus, isCancelled: () => cancelRef.current });
      setProgress(1); setStatus(result.savedDirectly ? `Enregistré : ${result.fileName}` : `Téléchargement lancé : ${result.fileName}${result.bytes ? ` (${formatSize(result.bytes)})` : ''}`);
    } catch (e) {
      try { await writable?.abort(); } catch { /* may already be closed */ }
      if (e instanceof DOMException && e.name === 'AbortError') setStatus('Export annulé.');
      else { setError(errorMessage(e)); setStatus('Échec de l’export.'); }
    } finally { transferRef.current = false; setBusy(false); }
  };
  const fullScreen = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await previewRef.current?.requestFullscreen(); } catch (e) { setError(`Plein écran : ${errorMessage(e)}`); } };
  const progressPercent = duration ? playhead / duration * 100 : 0;
  const seekFrame = (delta: number) => seek(getSceneTimeForFrame(Math.max(0, Math.round(clockRef.current * 30 / speed) + delta), speed, animation));
  const exportDisabled = locked || !support?.supported || !svgReady || missing.length > 0 || !animation.objects.length;

  return <main className="studio" onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();}} onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();if(!locked)void importFiles([...e.dataTransfer.files]);}}}>
    <header className="topbar">
      <div className="brand"><div className="brand-mark" aria-hidden="true"><i>▶</i></div><div><strong>Animation Studio</strong><small>Science & Découverte</small></div><span className="version">0.2.1</span></div>
      <div className="top-center"><span className="local-dot"/> <span>Traitement local</span></div>
      <nav className="top-actions"><a className="button ghost" href="./format-json.md" target="_blank" rel="noreferrer">Format JSON ↗</a><button className="button quiet" disabled={locked} onClick={() => setDocument(structuredClone(DEFAULT_DOCUMENT), 'nouvelle_animation.json')}>+ Nouveau</button><button className="button primary" disabled={locked} onClick={() => fileRef.current?.click()}>↑ Importer</button></nav>
    </header>
    <input ref={fileRef} type="file" hidden multiple accept={ACCEPT} aria-label="Importer une animation et ses images" onChange={e => { void importFiles([...e.target.files ?? []]); e.target.value = ''; }}/>
    <input ref={imageRef} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,image/gif,image/avif" aria-label="Ajouter des images" onChange={e => { void importFiles([...e.target.files ?? []]); e.target.value = ''; }}/>
    <div className="workbench">
      <aside className="sidebar left-sidebar">
        <section className="panel-section"><div className="section-title"><h2>Projet</h2><button className="mini-icon" title="Télécharger le JSON actif" aria-label="Télécharger le JSON actif" disabled={locked} onClick={() => downloadJson(animation, sourceName)}>↓</button></div>
          <div className="file-card"><span className="file-icon">{'{ }'}</span><div><strong title={sourceName}>{sourceName}</strong><small>JSON v1 · {allObjects.length} objets</small></div><span className="local-dot"/></div>
          <button className={`dropzone ${dragging ? 'dragging' : ''}`} disabled={locked} onClick={() => fileRef.current?.click()} onDragOver={e => { e.preventDefault(); if (!locked) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={e => { e.preventDefault(); e.stopPropagation(); setDragging(false); if (!locked) void importFiles([...e.dataTransfer.files]); }}><span className="drop-icon">⇧</span><strong>{importing ? 'Import en cours…' : 'Déposer des fichiers'}</strong><small>JSON + images</small><span className="drop-action">ou parcourir</span></button>
          <button className="button outline wide" disabled={locked} onClick={() => { setPasteError(''); setPasteOpen(true); }}>▤ Coller du JSON</button>
        </section>
        <section className="panel-section"><div className="section-title"><h2>Exemples</h2></div><div className="demo-list">{demos.map(d => <button key={d.id} disabled={locked} className={`demo-row ${activeDemo === d.id ? 'selected' : ''}`} onClick={() => setDocument(structuredClone(d.doc), d.file, d.id)}><span className={`demo-art ${d.id}`}>{d.symbol}</span><span className="demo-text"><strong>{d.label}</strong><small>{d.detail}</small></span><span className="demo-open">›</span></button>)}</div></section>
        <section className="panel-section resources"><div className="section-title"><h2>Ressources <span>{assetNames.length}</span></h2><button className="mini-icon" title="Ajouter des images" aria-label="Ajouter des images" disabled={locked} onClick={() => imageRef.current?.click()}>+</button></div>
          {!assetNames.length && !needed.length && <div className="resources-empty">Aucune image requise.</div>}
          {assetNames.map(name => <div className="asset-row" key={name}><img src={assets[name].src} alt=""/><span title={name}>{name}</span><button aria-label={`Retirer ${name}`} title="Retirer" disabled={locked} onClick={() => removeAsset(name)}>×</button></div>)}
          {missing.map(name => <div className="missing-row" key={name}><span>!</span><span title={name}>{name}<small>Image manquante</small></span></div>)}
          <button className="button outline wide" disabled={locked} onClick={() => imageRef.current?.click()}>+ Ajouter des images</button>
        </section>
      </aside>
      <section className="center-workspace">
        <div className="stage-header"><div className="stage-title"><span className="small-label">MONITEUR DE SCÈNE</span><h1>{animation.name}</h1></div><div className="stage-tools"><select aria-label="Qualité de prévisualisation" value={previewQuality} onChange={e => setPreviewQuality(e.target.value as 'auto'|'full')} disabled={busy}><option value="auto">Aperçu léger</option><option value="full">Pleine résolution</option></select><button className="mini-icon" title="Plein écran" aria-label="Plein écran" onClick={fullScreen}>⛶</button></div></div>
        <div className="monitor" ref={previewRef}><div className="screen-wrap"><canvas ref={canvasRef} width={previewWidth} height={previewHeight} aria-label={`Aperçu ${animation.name}`}/>{!animation.objects.length && <div className="empty-preview"><strong>Prêt à créer ?</strong><span>Importez un JSON ou ouvrez un exemple.</span><button className="button primary" onClick={() => fileRef.current?.click()} disabled={locked}>Importer une animation</button></div>}</div><div className="monitor-caption"><span><i className="local-dot"/> {isPlaying ? 'Lecture' : 'Aperçu'} · {previewWidth} × {previewHeight}</span><span>{animation.width} × {animation.height} · 30 FPS</span></div></div>
        <div className="transport"><div className="transport-buttons"><button title="Début (Home)" aria-label="Revenir au début" disabled={locked} onClick={() => seek(0)}>|‹</button><button title="Image précédente" aria-label="Image précédente" disabled={locked} onClick={() => seekFrame(-1)}>‹</button><button className="play-button" aria-label={isPlaying ? 'Mettre en pause' : 'Lire'} disabled={locked || !animation.objects.length || !svgReady} onClick={togglePlay}>{isPlaying ? 'Ⅱ' : '▶'}</button><button title="Image suivante" aria-label="Image suivante" disabled={locked} onClick={() => seekFrame(1)}>›</button><button title="Fin" aria-label="Aller à la fin" disabled={locked} onClick={() => seek(duration)}>›|</button><button className={loop ? 'active' : ''} title="Lecture en boucle" aria-label="Lecture en boucle" aria-pressed={loop} disabled={locked} onClick={() => setLoop(!loop)}>↻</button></div><div className="time-readout"><strong>{timecode(playhead / speed)}</strong><span> / {timecode(totalOutput)}</span></div><select aria-label="Vitesse de lecture" value={speed} disabled={locked} onChange={e=>setSpeed(Number(e.target.value))}>{SPEEDS.map(v=><option key={v} value={v}>{v}×</option>)}</select></div>
        <section className="timeline-panel"><div className="timeline-header"><div><h2>Chronologie</h2><span>Temps de scène</span></div><button className={`button small ${animatedOnly ? 'selected-filter' : 'outline'}`} aria-pressed={animatedOnly} onClick={() => setAnimatedOnly(!animatedOnly)}>{animatedOnly ? 'Animés seulement' : 'Tous les objets'}</button></div>
          <div className="ruler-section"><div className="ruler-label">Objets <b>{layerRows.length}</b></div><div className="ruler"><div className="ruler-times">{Array.from({ length: 5 }, (_, i) => <span key={i}>{tickLabel(duration * i / 4, duration)}</span>)}</div><input aria-label="Position de lecture" disabled={locked} type="range" min={0} max={duration} step="any" value={playhead} onChange={e => seek(Number(e.target.value))}/></div></div>
          <div className="tracks">{layerRows.length ? layerRows.map(({ object, depth }) => {
            const start = Math.max(0, Math.min(duration, object.start ?? 0)), end = Math.max(start, Math.min(duration, object.end ?? duration));
            return <div className="track-row" key={object.id}><div className="layer-name" title={object.id} style={{paddingLeft: 10 + depth * 10}}><span>{ICONS[object.type]}</span>{object.id}</div><div className="track-content" onClick={e => { if (!locked) { const rect = e.currentTarget.getBoundingClientRect(); seek((e.clientX - rect.left) / rect.width * duration); } }}><span className="track-life" style={{left:`${start/duration*100}%`,width:`${(end-start)/duration*100}%`}}/>{(object.animations ?? []).map((a,i)=> <span key={i} className="track-key" title={`${a.property} · ${a.start}s → ${a.start+a.duration}s`} style={{left:`${Math.min(a.start,duration)/duration*100}%`,width:`${Math.max(0,Math.min(a.duration,duration-a.start))/duration*100}%`}}/>)}<span className="playhead-line" style={{left:`${progressPercent}%`}}/></div></div>;
          }) : <div className="no-tracks">Aucun objet {animatedOnly ? 'animé' : ''} dans cette scène.</div>}</div>
          <div className="timeline-foot"><span>30 FPS · {allObjects.length} objets</span><span>Espace : lecture · ← → : image</span></div>
        </section>
      </section>
      <aside className="sidebar right-sidebar"><section className="panel-section export-settings"><div className="section-title"><h2>Exporter la vidéo</h2><span className="export-symbol">↗</span></div><p className="section-description">Rendu image par image, sur votre appareil.</p>
        <label className="field"><span>Format</span><select value={format} disabled={locked} onChange={e => setFormat(e.target.value as VideoFormat)}><option value="mp4">MP4 · H.264</option><option value="webm">WebM · VP9</option></select></label>
        <div className="field"><span id="resolution-label">Résolution</span><div className="segmented" role="group" aria-labelledby="resolution-label">{(['1080p','720p'] as const).map(r=><button key={r} type="button" className={resolution===r?'chosen':''} aria-pressed={resolution===r} disabled={locked} onClick={()=>setResolution(r)}><strong>{r}</strong><small>{RESOLUTIONS[r].join(' × ')}</small></button>)}</div></div>
        <label className="field"><span>Qualité vidéo</span><select disabled={locked} value={quality} onChange={e => setQuality(e.target.value as VideoQuality)}><option value="high">Élevée</option><option value="medium">Standard · fichier plus léger</option></select></label>
        <div className="metrics"><div><small>Durée finale</small><strong>{formatDuration(totalOutput)}</strong></div><div><small>Images</small><strong>{totalFrames.toLocaleString('fr-FR')}</strong></div></div>
        <div className="small-detail"><span>Fréquence</span><strong>30 FPS</strong></div><div className="small-detail"><span>Vitesse</span><strong>{speed}×</strong></div><div className="small-detail"><span>Audio</span><strong>Sans piste audio</strong></div>
        <label className="field filename-field"><span>Nom du fichier</span><div className="filename-input"><input aria-label="Nom du fichier vidéo" disabled={locked} value={outputName} onChange={e=>setOutputName(e.target.value)}/><span>.{format}</span></div></label>
        {savePicker && <label className="checkbox-row"><input type="checkbox" checked={directSave} disabled={locked} onChange={e=>setDirectSave(e.target.checked)}/><span>Écriture directe sur disque<small>Recommandée pour les exports longs.</small></span></label>}
        <div className={`codec-card ${support?.supported ? 'ok' : support ? 'bad' : ''}`}><span className="codec-indicator"/><div><strong>{support?.supported ? 'Encodeur disponible' : support ? 'Encodeur indisponible' : 'Vérification de l’encodeur'}</strong><small>{support?.message ?? 'Test de compatibilité en cours…'}</small></div></div>
        {missing.length > 0 && <p className="warning">Ajoutez {missing.length} image(s) manquante(s) avant l’export.</p>}
        <button className="button primary export-button" disabled={exportDisabled} onClick={doExport}>{busy ? 'Rendu en cours…' : `↓ Télécharger en ${format.toUpperCase()}`}</button>
        {busy && <button className="button outline wide cancel-button" onClick={()=>{cancelRef.current=true;setStatus('Annulation en cours…');}}>Annuler</button>}
        <div className="progress-area" aria-live="polite"><div className="progress-caption"><span>{busy ? `${frameProgress.toLocaleString('fr-FR')} / ${totalFrames.toLocaleString('fr-FR')} images` : progress === 1 ? 'Export terminé' : 'Prêt pour le rendu'}</span><strong>{Math.round(progress*100)} %</strong></div><progress value={progress} max={1}/></div>
      </section><section className="panel-section job-status"><div className="section-title"><h2>Activité</h2></div><p role="status">{status}</p>{error&&<div role="alert" className="error-box"><strong>Une action est nécessaire</strong><pre>{error}</pre><button className="button small outline" onClick={()=>setError('')}>Fermer</button></div>}</section></aside>
    </div>
    <footer><span><i className="local-dot"/> {locked ? busy ? 'Encodage local' : 'Import local' : 'Studio prêt'}</span><span>Science & Découverte · Aucun fichier envoyé à un serveur</span><a href="./format-json.md" target="_blank" rel="noreferrer">Documentation ↗</a></footer>
    {pasteOpen && <div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)setPasteOpen(false);}}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="paste-title" onKeyDown={e=>{if(e.key==='Escape')setPasteOpen(false);}}><div className="section-title"><h2 id="paste-title">Importer du JSON</h2><button className="mini-icon" aria-label="Fermer" onClick={()=>setPasteOpen(false)}>×</button></div><p>Collez les instructions JSON v1, même dans un bloc de code Markdown. Elles sont validées avant de remplacer la scène.</p><textarea autoFocus aria-label="Instructions JSON" placeholder={'{\n  "formatVersion": 1,\n  "name": "Mon animation", ...\n}'} value={jsonText} onChange={e=>setJsonText(e.target.value)}/>{pasteError&&<pre role="alert" className="error-box">{pasteError}</pre>}<div className="modal-actions"><button className="button outline" onClick={()=>setPasteOpen(false)}>Annuler</button><button className="button primary" disabled={!jsonText.trim()} onClick={importPasted}>Valider et importer</button></div></section></div>}
  </main>;
}
