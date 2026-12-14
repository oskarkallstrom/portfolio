// The scene's painted textures: city facades, plaster, floorboards, the tiled stove, the desk
// screen, the whiteboard, the poster and the stand-in head's face. Ported from the design. Each one is
// drawn in its own step (a `yield`), so the page can pause between them and stay responsive.
import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { FIGURE_COLOURS } from './face';
import type { Random } from './random';
import { SCENE_TEXT } from './text';

/** A 2D canvas to paint on. The page uses real canvases; the tests pass recording stand-ins. */
export interface Canvas2D {
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
}
export type MakeCanvas = (width: number, height: number) => Canvas2D;

export const domCanvas: MakeCanvas = (width, height) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('2D canvas unavailable');
  return { canvas, g };
};

export interface Textures {
  dot: Texture;
  star: Texture;
  upper: Texture;
  upperLit: Texture;
  ground: Texture;
  groundLit: Texture;
  modern: Texture;
  modernLit: Texture;
  stucco: Texture;
  stuccoWide: Texture;
  boards: Texture;
  tiles: Texture;
  screen: Texture;
  board: Texture;
  poster: Texture;
  face: Texture;
}

/** A rounded rectangle path. */
export const rr = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void => {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
};

/** Paints every texture into `out`, one per step. The random draws follow the design's order. */
export function* paintTextures(
  make: MakeCanvas,
  rng: Random,
  anisotropy: number,
  out: Partial<Textures>,
): Generator<void, Textures> {
  const rnd = () => rng.next();
  const tex = (c: HTMLCanvasElement, rep?: boolean): Texture => {
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = anisotropy;
    if (rep) t.wrapS = t.wrapT = RepeatWrapping;
    return t;
  };

  {
    const { canvas: c, g } = make(64, 64),
      gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.3, 'rgba(255,255,255,0.6)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    out.dot = new CanvasTexture(c);
  }
  {
    const { canvas: c, g } = make(128, 128),
      gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,220,160,0.9)');
    gr.addColorStop(0.5, 'rgba(255,190,110,0.25)');
    gr.addColorStop(1, 'rgba(255,180,100,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(255,240,215,1)';
    g.beginPath();
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8 - Math.PI / 2,
        r = k % 2 ? 14 : 34;
      g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
    out.star = new CanvasTexture(c);
  }
  yield;

  // City facades: a repeating tile of four upper floors (13.6 m tall) and a ground-floor band
  // (4.2 m), eight 3.4 m bays across. The second canvas holds the windows lit at night.
  const WARM = ['#FFB25C', '#FFC57E', '#FFD7A0', '#F59E47', '#FFE3BD'];
  const grain = (g: CanvasRenderingContext2D, w: number, h: number, n: number) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.06)';
      g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 7, 2 + rnd() * 7);
    }
  };
  {
    const { canvas: fC, g: fx } = make(1024, 512),
      { canvas: eC, g: ex } = make(1024, 512);
    fx.fillStyle = '#EEEBE4';
    fx.fillRect(0, 0, 1024, 512);
    grain(fx, 1024, 512, 1800);
    // The grain and the windows are a step each on a slow phone (AC-39).
    yield;
    ex.fillStyle = '#000000';
    ex.fillRect(0, 0, 1024, 512);
    for (let r = 0; r < 4; r++) {
      const f = 4 - r;
      fx.fillStyle = '#F6F3ED';
      fx.fillRect(0, r * 128 + 119, 1024, 6);
      fx.fillStyle = 'rgba(0,0,0,0.14)';
      fx.fillRect(0, r * 128 + 125, 1024, 3);
      for (let b = 0; b < 8; b++) {
        const x = b * 128 + 41,
          y = r * 128 + 32,
          w = 46,
          h = 72;
        fx.fillStyle = 'rgba(0,0,0,0.22)';
        fx.fillRect(x - 4, y - 4, w + 10, h + 10);
        fx.fillStyle = '#F8F6F1';
        fx.fillRect(x - 6, y - 6, w + 12, h + 12);
        if (f === 1) {
          fx.beginPath();
          fx.moveTo(x - 12, y - 8);
          fx.lineTo(x + w / 2, y - 26);
          fx.lineTo(x + w + 12, y - 8);
          fx.closePath();
          fx.fill();
          fx.fillStyle = 'rgba(0,0,0,0.2)';
          fx.fillRect(x - 12, y - 8, w + 24, 3);
        }
        if (f === 2) {
          fx.fillStyle = '#F8F6F1';
          fx.fillRect(x - 11, y - 16, w + 22, 8);
          fx.fillStyle = 'rgba(0,0,0,0.2)';
          fx.fillRect(x - 11, y - 8, w + 22, 2);
        }
        const gr = fx.createLinearGradient(0, y, 0, y + h);
        gr.addColorStop(0, '#66788A');
        gr.addColorStop(1, '#222A33');
        fx.fillStyle = gr;
        fx.fillRect(x, y, w, h);
        if (rnd() < 0.35) {
          fx.fillStyle = 'rgba(236,228,214,0.6)';
          fx.fillRect(x, y, w * 0.26, h);
          fx.fillRect(x + w * 0.74, y, w * 0.26, h);
        }
        fx.fillStyle = '#F8F6F1';
        fx.fillRect(x + w / 2 - 2, y, 4, h);
        fx.fillRect(x, y + h * 0.27, w, 4);
        fx.fillStyle = '#FFFFFF';
        fx.fillRect(x - 9, y + h + 6, w + 18, 6);
        if (rnd() < 0.42) {
          ex.globalAlpha = 0.5 + rnd() * 0.5;
          ex.fillStyle = rng.pick(WARM);
          ex.fillRect(x, y, w, h);
          ex.globalAlpha = 1;
          ex.fillStyle = '#000000';
          ex.fillRect(x + w / 2 - 2, y, 4, h);
          ex.fillRect(x, y + h * 0.27, w, 4);
        }
      }
    }
    out.upper = tex(fC, true);
    out.upperLit = tex(eC, true);
  }
  yield;
  {
    const { canvas: gC, g: gx } = make(1024, 128),
      { canvas: gE, g: gxe } = make(1024, 128);
    gx.fillStyle = '#E9E5DD';
    gx.fillRect(0, 0, 1024, 128);
    grain(gx, 1024, 128, 500);
    for (let k = 0; k < 6; k++) {
      gx.fillStyle = 'rgba(0,0,0,0.07)';
      gx.fillRect(0, 22 + k * 15, 1024, 2);
    }
    gx.fillStyle = '#F8F6F1';
    gx.fillRect(0, 0, 1024, 10);
    gx.fillStyle = 'rgba(0,0,0,0.25)';
    gx.fillRect(0, 10, 1024, 5);
    gx.fillStyle = '#6E6A66';
    gx.fillRect(0, 116, 1024, 12);
    gxe.fillStyle = '#000000';
    gxe.fillRect(0, 0, 1024, 128);
    for (let b = 0; b < 8; b++) {
      const x = b * 128 + 16,
        y = 24,
        w = 96,
        h = 90;
      if (b % 4 === 2) {
        gx.fillStyle = '#4A3326';
        gx.fillRect(x + 28, y - 4, 40, h + 2);
        gx.fillStyle = 'rgba(255,255,255,0.15)';
        gx.fillRect(x + 32, y, 32, 28);
        continue;
      }
      gx.fillStyle = '#2C2C2E';
      gx.fillRect(x - 4, y - 4, w + 8, h + 2);
      const gr = gx.createLinearGradient(0, y, 0, y + h);
      gr.addColorStop(0, '#55606C');
      gr.addColorStop(1, '#1D2228');
      gx.fillStyle = gr;
      gx.fillRect(x, y, w, h);
      gx.fillStyle = '#2C2C2E';
      gx.fillRect(x + w / 2 - 2, y, 4, h);
      if (rnd() < 0.7) {
        gxe.globalAlpha = 0.45 + rnd() * 0.45;
        gxe.fillStyle = '#FFE6C4';
        gxe.fillRect(x, y, w, h);
        gxe.globalAlpha = 1;
        gxe.fillStyle = '#000000';
        gxe.fillRect(x + w / 2 - 2, y, 4, h);
      }
    }
    out.ground = tex(gC);
    out.groundLit = tex(gE);
    out.ground.wrapS = out.groundLit.wrapS = RepeatWrapping;
  }
  {
    const { canvas: mC, g: mx } = make(256, 256),
      { canvas: mE, g: mxe } = make(256, 256);
    mx.fillStyle = '#C9C5BC';
    mx.fillRect(0, 0, 256, 256);
    mxe.fillStyle = '#000000';
    mxe.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 4; r++) {
      mx.fillStyle = '#2B323A';
      mx.fillRect(0, r * 64 + 18, 256, 30);
      for (let k = 0; k < 8; k++) {
        mx.fillStyle = '#B5B1A8';
        mx.fillRect(k * 32, r * 64 + 18, 3, 30);
        if (rnd() < 0.3) {
          mxe.globalAlpha = 0.4 + rnd() * 0.4;
          mxe.fillStyle = '#FFE9CC';
          mxe.fillRect(k * 32 + 3, r * 64 + 18, 29, 30);
          mxe.globalAlpha = 1;
        }
      }
    }
    out.modern = tex(mC, true);
    out.modernLit = tex(mE, true);
  }
  yield;
  {
    const { canvas: sC, g: sx } = make(512, 512);
    sx.fillStyle = '#FFFFFF';
    sx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 260; i++) {
      const r = 10 + rnd() * 60,
        x = rnd() * 512,
        y = rnd() * 512,
        gr = sx.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, rnd() < 0.5 ? 'rgba(120,100,80,0.07)' : 'rgba(255,255,255,0.12)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      sx.fillStyle = gr;
      sx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 9000; i++) {
      sx.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.1)';
      sx.fillRect(rnd() * 512, rnd() * 512, 1.5, 1.5);
    }
    out.stucco = tex(sC, true);
    out.stucco.repeat.set(0.3, 0.3);
    out.stuccoWide = tex(sC, true);
  }
  yield;
  {
    const { canvas: pC, g: px } = make(1024, 1024);
    for (let r = 0; r < 16; r++) {
      let x = -rnd() * 300;
      while (x < 1024) {
        const L = 220 + rnd() * 300,
          k = rnd();
        px.fillStyle =
          'rgb(' + Math.round(170 + k * 40) + ',' + Math.round(122 + k * 30) + ',' + Math.round(78 + k * 22) + ')';
        px.fillRect(x, r * 64, L, 64);
        px.fillStyle = 'rgba(60,35,20,0.5)';
        px.fillRect(x, r * 64, 2, 64);
        x += L;
      }
      px.fillStyle = 'rgba(60,35,20,0.45)';
      px.fillRect(0, r * 64, 1024, 2);
    }
    for (let i = 0; i < 4000; i++) {
      px.fillStyle = 'rgba(70,40,20,0.08)';
      px.fillRect(rnd() * 1024, rnd() * 1024, 30 + rnd() * 60, 1);
    }
    out.boards = tex(pC, true);
    out.boards.repeat.set(2.2, 2.2);
  }
  {
    const { canvas: kC, g: kx } = make(256, 512);
    kx.fillStyle = '#F2EFE8';
    kx.fillRect(0, 0, 256, 512);
    for (let y = 0; y < 512; y += 64)
      for (let x = 0; x < 256; x += 64) {
        kx.strokeStyle = 'rgba(120,120,120,0.45)';
        kx.lineWidth = 2;
        kx.strokeRect(x + 1, y + 1, 62, 62);
        kx.strokeStyle = 'rgba(70,110,160,0.45)';
        kx.lineWidth = 2;
        kx.beginPath();
        kx.arc(x + 32, y + 32, 12, 0, Math.PI * 2);
        kx.stroke();
        kx.beginPath();
        kx.moveTo(x + 32, y + 14);
        kx.lineTo(x + 32, y + 50);
        kx.moveTo(x + 14, y + 32);
        kx.lineTo(x + 50, y + 32);
        kx.stroke();
      }
    out.tiles = tex(kC, true);
    out.tiles.repeat.set(3, 2);
  }
  yield;
  {
    // The desk screen: a kanban board and a chart, in the site's palette. Where the design had
    // words, a plain bar stands in until the owner approves words (text.ts, AC-49).
    const K = ['#5FE3B5', '#62B6F7', '#8F8CF5', '#F27CA6', '#FF8A65', '#FFC867'];
    const { canvas: uC, g: ux } = make(1024, 640);
    ux.fillStyle = '#0F151C';
    ux.fillRect(0, 0, 1024, 640);
    ux.fillStyle = '#0A0E13';
    ux.fillRect(0, 0, 170, 640);
    for (let i = 0; i < 6; i++) {
      ux.fillStyle = i === 1 ? '#5FE3B5' : '#2A3642';
      rr(ux, 28, 96 + i * 52, 114, 22, 8);
      ux.fill();
    }
    ux.fillStyle = '#5FE3B5';
    ux.beginPath();
    ux.arc(48, 46, 16, 0, Math.PI * 2);
    ux.fill();
    ux.fillStyle = '#D9E2EA';
    if (SCENE_TEXT.screenTitle) {
      ux.font = '600 30px system-ui, sans-serif';
      ux.fillText(SCENE_TEXT.screenTitle, 200, 56);
    } else {
      rr(ux, 200, 36, 124, 20, 6);
      ux.fill();
    }
    ux.fillStyle = '#5FE3B5';
    rr(ux, 840, 24, 150, 46, 23);
    ux.fill();
    if (SCENE_TEXT.screenButton) {
      ux.fillStyle = '#0A0E13';
      ux.font = '700 22px system-ui, sans-serif';
      ux.fillText(SCENE_TEXT.screenButton, 878, 55);
    }
    for (let c = 0; c < 3; c++) {
      const x = 200 + c * 190;
      ux.fillStyle = '#16202A';
      rr(ux, x, 96, 172, 520, 14);
      ux.fill();
      ux.fillStyle = '#7F8D9B';
      rr(ux, x + 16, 112, 70, 10, 5);
      ux.fill();
      for (let k = 0; k < 4 - (c % 2); k++) {
        const y = 140 + k * 112;
        ux.fillStyle = '#1E2833';
        rr(ux, x + 12, y, 148, 96, 10);
        ux.fill();
        ux.fillStyle = K[(c * 2 + k) % 6]!;
        rr(ux, x + 24, y + 14, 44, 8, 4);
        ux.fill();
        ux.fillStyle = '#3A4756';
        rr(ux, x + 24, y + 36, 110, 7, 3);
        ux.fill();
        rr(ux, x + 24, y + 52, 80, 7, 3);
        ux.fill();
        ux.fillStyle = K[(c + k + 3) % 6]!;
        ux.beginPath();
        ux.arc(x + 138, y + 76, 9, 0, Math.PI * 2);
        ux.fill();
      }
    }
    ux.fillStyle = '#16202A';
    rr(ux, 780, 96, 220, 250, 14);
    ux.fill();
    ux.fillStyle = '#D9E2EA';
    if (SCENE_TEXT.screenStat) {
      ux.font = '700 40px system-ui, sans-serif';
      ux.fillText(SCENE_TEXT.screenStat, 800, 150);
    } else {
      rr(ux, 800, 122, 96, 26, 6);
      ux.fill();
    }
    ux.strokeStyle = '#5FE3B5';
    ux.lineWidth = 4;
    ux.beginPath();
    (
      [
        [800, 320],
        [834, 300],
        [868, 308],
        [902, 270],
        [936, 250],
        [970, 200],
        [990, 186],
      ] as const
    ).forEach((p, i) => {
      if (i) ux.lineTo(p[0], p[1]);
      else ux.moveTo(p[0], p[1]);
    });
    ux.stroke();
    ux.lineTo(990, 330);
    ux.lineTo(800, 330);
    ux.closePath();
    ux.fillStyle = 'rgba(95,227,181,0.18)';
    ux.fill();
    ux.fillStyle = '#16202A';
    rr(ux, 780, 362, 220, 254, 14);
    ux.fill();
    for (let i = 0; i < 5; i++) {
      ux.fillStyle = K[i]!;
      rr(ux, 800, 386 + i * 44, 40 + rnd() * 130, 22, 6);
      ux.fill();
    }
    out.screen = tex(uC);
  }
  {
    // The whiteboard: boxes, arrows and a grid, without words (the owner's choice, 2026-12-07).
    const { canvas: wC, g: wb } = make(1024, 640);
    wb.fillStyle = '#F6F6F2';
    wb.fillRect(0, 0, 1024, 640);
    wb.lineWidth = 5;
    wb.lineCap = 'round';
    wb.lineJoin = 'round';
    wb.strokeStyle = '#2F5DA8';
    (
      [
        [70, 80],
        [330, 80],
        [590, 80],
        [330, 300],
      ] as const
    ).forEach((b) => wb.strokeRect(b[0], b[1], 180, 110));
    (
      [
        [250, 135, 330, 135],
        [510, 135, 590, 135],
        [420, 190, 420, 300],
      ] as const
    ).forEach((a) => {
      wb.beginPath();
      wb.moveTo(a[0], a[1]);
      wb.lineTo(a[2], a[3]);
      wb.stroke();
    });
    wb.strokeStyle = '#C8423A';
    wb.beginPath();
    wb.ellipse(680, 135, 120, 75, -0.1, 0, Math.PI * 2);
    wb.stroke();
    wb.strokeStyle = '#1F2328';
    wb.beginPath();
    wb.moveTo(640, 330);
    wb.lineTo(640, 590);
    wb.lineTo(960, 590);
    wb.moveTo(640, 460);
    wb.lineTo(960, 460);
    wb.moveTo(800, 330);
    wb.lineTo(800, 590);
    wb.stroke();
    (
      [
        [700, 380, '#2F5DA8'],
        [880, 400, '#C8423A'],
        [720, 520, '#2E8B57'],
        [900, 540, '#2F5DA8'],
      ] as const
    ).forEach((d) => {
      wb.fillStyle = d[2];
      wb.beginPath();
      wb.arc(d[0], d[1], 14, 0, Math.PI * 2);
      wb.fill();
    });
    const [first, second] = SCENE_TEXT.board ?? [];
    wb.fillStyle = '#2F5DA8';
    wb.font = 'italic 600 44px "Marker Felt", "Comic Sans MS", cursive';
    if (first) wb.fillText(first, 104, 152);
    if (second) wb.fillText(second, 395, 375);
    out.board = tex(wC);
  }
  {
    const { canvas: qC, g: qx } = make(512, 720);
    qx.fillStyle = '#E9DFC9';
    qx.fillRect(0, 0, 512, 720);
    qx.fillStyle = '#1F3A4D';
    qx.fillRect(56, 60, 400, 300);
    qx.fillStyle = '#FF8A65';
    qx.beginPath();
    qx.arc(330, 220, 110, 0, Math.PI * 2);
    qx.fill();
    qx.fillStyle = '#5FE3B5';
    qx.beginPath();
    qx.arc(180, 470, 140, Math.PI, 0);
    qx.fill();
    qx.fillStyle = '#FFC867';
    qx.fillRect(56, 560, 400, 60);
    out.poster = tex(qC);
  }
  {
    // The stand-in head's face, in the head model's skin and hair colours. It stays until the owner's head model
    // arrives, and if the model fails (face.ts).
    const { canvas: hC, g: hx } = make(512, 256);
    hx.fillStyle = FIGURE_COLOURS.skin;
    hx.fillRect(0, 0, 512, 256);
    hx.fillStyle = FIGURE_COLOURS.hairBack;
    rr(hx, 286, -30, 196, 205, 70);
    hx.fill();
    for (const s of [-1, 1]) {
      const gr = hx.createRadialGradient(128 + s * 26, 150, 0, 128 + s * 26, 150, 14);
      gr.addColorStop(0, 'rgba(214,120,104,0.35)');
      gr.addColorStop(1, 'rgba(214,120,104,0)');
      hx.fillStyle = gr;
      hx.fillRect(100 + s * 26, 120, 60, 60);
      const cx = 128 + s * 24,
        cy = 122;
      hx.fillStyle = '#FBF7F2';
      hx.beginPath();
      hx.ellipse(cx, cy, 10, 5, 0, 0, Math.PI * 2);
      hx.fill();
      hx.fillStyle = '#4A3424';
      hx.beginPath();
      hx.arc(cx, cy + 0.5, 4.2, 0, Math.PI * 2);
      hx.fill();
      hx.fillStyle = '#111111';
      hx.beginPath();
      hx.arc(cx, cy + 0.5, 2, 0, Math.PI * 2);
      hx.fill();
      hx.fillStyle = '#FFFFFF';
      hx.fillRect(cx + 1, cy - 2, 1.8, 1.8);
      hx.strokeStyle = '#3A2A20';
      hx.lineWidth = 2.4;
      hx.beginPath();
      hx.ellipse(cx, cy + 1, 11, 6, 0, Math.PI * 1.08, Math.PI * 1.92);
      hx.stroke();
      hx.strokeStyle = 'rgba(150,90,70,0.6)';
      hx.lineWidth = 1.5;
      hx.beginPath();
      hx.ellipse(cx, cy - 3, 10, 7, 0, Math.PI * 0.2, Math.PI * 0.8);
      hx.stroke();
      hx.strokeStyle = '#6E5038';
      hx.lineWidth = 3.2;
      hx.beginPath();
      hx.moveTo(cx - 11, cy - 12);
      hx.quadraticCurveTo(cx, cy - 18, cx + 11, cy - 13);
      hx.stroke();
    }
    hx.fillStyle = 'rgba(160,100,80,0.35)';
    hx.beginPath();
    hx.ellipse(128, 143, 5, 3, 0, 0, Math.PI * 2);
    hx.fill();
    hx.fillStyle = '#5B2626';
    hx.beginPath();
    hx.moveTo(107, 158);
    hx.quadraticCurveTo(128, 163, 149, 158);
    hx.quadraticCurveTo(128, 184, 107, 158);
    hx.closePath();
    hx.fill();
    hx.save();
    hx.clip();
    hx.fillStyle = '#F4F1EA';
    hx.fillRect(100, 156, 60, 9);
    hx.restore();
    hx.strokeStyle = '#A55A4E';
    hx.lineWidth = 1.6;
    hx.stroke();
    out.face = tex(hC);
  }
  return out as Textures;
}
