'use strict';

function titleQueries(text) {
  const sources = new Map();
  const add = (input, key = input.toLocaleLowerCase('ru').replace(/\s+/g, ' ')) => {
    if (input) sources.set(key, input);
  };
  const idPattern = /(?:www\.)?kinopoisk\.ru\/(?:film|series)\/(\d+)|\b(tt\d{7,10})\b/gi;
  for (const raw of text.split(/\r?\n|;/)) {
    const line = raw.trim().replace(/^(?:[-–—•*]\s+|\d+[.)]\s+)/, '');
    const ids = [...line.matchAll(idPattern)];
    for (const [part, kp, imdb] of ids) {
      add(kp ? 'https://' + part : imdb.toLowerCase(), kp ? 'kp:' + kp : imdb.toLowerCase());
    }

    const quoted = [...line.matchAll(/«([^»]+)»|"([^"]+)"|“([^”]+)”/g)];
    for (const match of quoted) {
      const after = line.slice(match.index + match[0].length);
      // A shared link immediately after the only quoted title already identifies it.
      if (quoted.length === 1 && /^(?:\s*[:–—-]?\s*(?:https?:\/\/)?(?:www\.)?(?:kinopoisk\.ru\/(?:film|series)\/|imdb\.com\/title\/))/i.test(after)) continue;
      const year = after.match(/^\s*\(((?:19|20)\d{2})\)/);
      add((match[1] || match[2] || match[3]).trim() + (year ? ' (' + year[1] + ')' : ''));
    }
    if (quoted.length) continue;

    const withoutLinks = line.replace(/https?:\/\/[^\s,]+/gi, '').replace(idPattern, '').trim();
    if (ids.length && !withoutLinks.includes(',')) continue;
    if (!withoutLinks && !ids.length && /^https?:\/\//i.test(line)) add(line);
    for (const part of withoutLinks.split(/,\s*(?!(?:19|20)\d{2}\b)/)) {
      const item = part.trim().replace(/^(?:фильм|сериал)\s*[:—–]\s*/i, '').trim();
      if (/[\p{L}\p{N}]/u.test(item)) add(item);
    }
  }
  return [...sources.values()];
}

let draftDatabase;
function screenshotDraft(mode, file) {
  if (!draftDatabase) {
    draftDatabase = new Promise((resolve, reject) => {
      const req = indexedDB.open('ct-capture', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('drafts');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
  }
  return draftDatabase.then(db => new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', mode);
    const drafts = tx.objectStore('drafts');
    const req = mode === 'readonly' ? drafts.get('screenshot') : file ? drafts.put(file, 'screenshot') : drafts.delete('screenshot');
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  }));
}

let ocrLibrary;
async function recognizeScreenshot(file, onProgress) {
  if (!ocrLibrary) {
    ocrLibrary = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'ocr/tesseract.min.js';
      script.onload = () => resolve(window.Tesseract);
      script.onerror = () => reject(new Error('Не удалось загрузить распознавание'));
      document.head.append(script);
    }).catch(error => { ocrLibrary = null; throw error; });
  }
  const engine = await ocrLibrary;
  const path = new URL('ocr/', location.href);
  const worker = await engine.createWorker('rus+eng', 1, {
    workerPath: new URL('worker.min.js', path).href,
    corePath: new URL('tesseract-core-lstm.wasm.js', path).href,
    langPath: path.href,
    workerBlobURL: false,
    logger: onProgress,
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: engine.PSM.SPARSE_TEXT });
    const result = await worker.recognize(file);
    return result.data.text.trim();
  } finally {
    await worker.terminate();
  }
}
