// Chargé avant l'application de simulation de l'équipe (equipe/, copiée sans modification), sans rien afficher :
// répond à ses appels `fetch("/api/analyze")` et `fetch("/api/health")` dans le navigateur, à la place du serveur
// FastAPI, avec le même JSON (src/equipe/api.ts). Tout le reste passe au vrai fetch.

import { analyzeRequest, type ImageTools } from './api.ts';
import { pngGamma, pngRgbaToGray, rgbaToGray, type GrayImage } from './imageMaze.ts';

/** Formats que cv2.imdecode (OpenCV installé par le Dockerfile de l'équipe) et le navigateur savent tous deux lire. */
function imageKind(b: Uint8Array): 'png' | 'jpeg' | 'bmp' | 'webp' | 'gif' | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d) return 'bmp';
  if (b.length >= 6 && /^GIF8[79]a$/.test(String.fromCharCode(...b.subarray(0, 6)))) return 'gif'; // lu par OpenCV ≥ 4.11
  if (b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'webp';
  return null;
}

/** Pixels RGBA tels qu'ils sont dans le fichier (sans prémultiplication par l'alpha ni conversion de couleurs). */
function rawPixels(bmp: ImageBitmap): Uint8Array {
  const w = bmp.width;
  const h = bmp.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const gl = c.getContext('webgl', { premultipliedAlpha: false, antialias: false });
  if (gl) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
      const out = new Uint8Array(w * h * 4);
      gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
      gl.deleteFramebuffer(fb);
      gl.deleteTexture(tex);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return out;
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  const ctx = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  ctx.drawImage(bmp, 0, 0);
  return new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer);
}

export const tools: ImageTools = {
  async decodeGray(bytes) {
    const kind = imageKind(bytes);
    if (!kind) return null;
    let bmp: ImageBitmap;
    try {
      bmp = await createImageBitmap(new Blob([bytes as BlobPart]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    } catch {
      return null;
    }
    const rgba = rawPixels(bmp);
    const { width, height } = bmp;
    bmp.close();
    // gris d'OpenCV : celui de libpng pour un PNG (avec la correction gamma du fichier), cvtColor sinon
    const gamma = kind === 'png' ? pngGamma(bytes) : null;
    const g: GrayImage = kind === 'png' && gamma !== null ? pngRgbaToGray(rgba, width, height, gamma) : rgbaToGray(rgba, width, height);
    return g;
  },
  async encodeDebugPng({ width, height, rgba }) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
    return c.toDataURL('image/png');
  },
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const req = input instanceof Request ? input : null;
  const url = new URL(req ? req.url : String(input), location.href);
  const method = (init?.method ?? req?.method ?? 'GET').toUpperCase();
  if (url.pathname === '/api/health' && method === 'GET') return json(200, { status: 'ok' });
  if (url.pathname !== '/api/analyze') return realFetch(input, init);
  if (method !== 'POST') return json(405, { detail: 'Method Not Allowed' });

  const form = init?.body instanceof FormData ? init.body : req ? await req.formData() : null;
  const file = form?.get('file');
  if (!form || !(file instanceof File)) {
    return json(422, { detail: [{ type: 'missing', loc: ['body', 'file'], msg: 'Field required', input: null }] });
  }
  const field = (k: string) => {
    const v = form.get(k);
    return typeof v === 'string' ? v : null;
  };
  // laisser le navigateur afficher « Analyse en cours... » avant le calcul
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  const res = await analyzeRequest({
    fileName: file.name,
    bytes: new Uint8Array(await file.arrayBuffer()),
    size: field('size'),
    forwardCost: field('forward_cost'),
    turnCost: field('turn_cost'),
    exploration: field('exploration'),
  }, tools);
  if (res.text !== undefined) return new Response(res.text, { status: res.status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return json(res.status, res.body);
};
