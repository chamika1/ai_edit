const loaded = new Map<string, Promise<void>>();

export function fontName(id: string) {
  return `StudioFont-${id.replace(/[^\w-]/g, '')}`;
}

export function fontStack(id?: string) {
  return id ? `"${fontName(id)}", "Studio Sinhala", sans-serif` : '"Studio Sinhala", sans-serif';
}

export function loadStudioFont(id: string, source: string): Promise<void> {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return Promise.resolve();
  const key = `${id}:${source}`;
  const existing = loaded.get(key);
  if (existing) return existing;
  const load = new FontFace(fontName(id), `url(${JSON.stringify(source)})`).load()
    .then((face) => { document.fonts.add(face); })
    .catch(() => { loaded.delete(key); });
  loaded.set(key, load);
  return load;
}
