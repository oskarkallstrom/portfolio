// The figure's face (SPEC.md, "The avatar"): the owner's face photo drawn over the face area of the head's image, in
// place of the stand-in's drawn eyes, brows, nose and mouth. The round head, the hair cap, the ears, the body and their
// movements stay as they are. The photo is a crop from forehead to chin and ear to ear whose edges fade to transparent;
// here it is laid onto the front of the head as a photo taken straight on would fall on it, so it isn't wrapped around
// the whole head. Until the photo arrives, or if it fails, the stand-in face stays (engine.ts loads it).

/** The scroll progress (0 at the top of the page, 1 at the bottom) from which the room shows; the face photo is
 *  requested when the page first reaches it. */
export const ROOM_AT = 0.4;

/** The figure's colours, matched to the face photo so they suit it whether the photo or the stand-in face is shown:
 *  the skin (head, ears, neck and hands), the hair cap, and the hair at the back of the head's image. */
export const FIGURE_COLOURS = {
  skin: '#E2B99A',
  hair: '#7A5A3E',
  hairBack: '#6E5038',
} as const;

/** The head's image: wrapped around the head's sphere, longitude across (the front of the face at x = FACE_W / 4) and
 *  latitude down (the top of the head at y = 0). */
export const FACE_W = 512;
export const FACE_H = 256;

/** How the head is stretched (art.ts): narrower than it is deep, and taller. */
const HEAD_SCALE = { x: 0.92, y: 1.1 };

/** Where the photo sits on the front of the head, in head radii from its centre (up is positive): the top of the
 *  photo (the forehead, just under the hair cap's front edge) and its bottom (the chin). Its width follows from the
 *  photo's own proportions. */
export const FACE_PLACE = { top: 0.66, bottom: -1.0 };

/** Pixels as a canvas's getImageData gives them: RGBA, 4 bytes each, row by row. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * Lays `photo` onto the front of the head's image `head`, in place: each pixel of the head's image is a point on the
 * head, and takes the photo's colour where a photo taken straight on would show that point, blended by the photo's own
 * transparency (its faded edges) and faded out towards the sides of the head, so the photo never stretches around them.
 */
export function layPhoto(head: Pixels, photo: Pixels, place = FACE_PLACE): void {
  const h = place.top - place.bottom;
  const w = (h * photo.width) / photo.height;
  const pw = photo.width, ph = photo.height, src = photo.data, out = head.data;
  for (let y = 0; y < head.height; y++) {
    const theta = (Math.PI * (y + 0.5)) / head.height;
    const ring = Math.sin(theta), up = Math.cos(theta) * HEAD_SCALE.y;
    for (let x = 0; x < head.width; x++) {
      const phi = (2 * Math.PI * (x + 0.5)) / head.width;
      // The point's direction from the head's centre; +z faces forward (the front of the face, at x = width / 4).
      const front = Math.sin(phi) * ring;
      if (front <= 0) continue;
      const across = -Math.cos(phi) * ring * HEAD_SCALE.x;
      // Where the photo shows that point, in photo pixels.
      const px = (across / w + 0.5) * pw - 0.5, py = ((place.top - up) / h) * ph - 0.5;
      if (px <= -1 || py <= -1 || px >= pw || py >= ph) continue;
      // Bilinear sample with premultiplied alpha, so transparent pixels' colours never bleed into the edge.
      const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0;
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < 4; k++) {
        const sx = x0 + (k & 1), sy = y0 + (k >> 1);
        if (sx < 0 || sy < 0 || sx >= pw || sy >= ph) continue;
        const weight = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy);
        const i = (sy * pw + sx) * 4, alpha = (src[i + 3]! / 255) * weight;
        r += src[i]! * alpha;
        g += src[i + 1]! * alpha;
        b += src[i + 2]! * alpha;
        a += alpha;
      }
      // Towards the side of the head the photo fades out, whatever its own edges do.
      const side = Math.min(1, Math.max(0, (front - 0.1) / 0.25));
      if (a <= 0 || side <= 0) continue;
      // r, g and b are the colour times the photo's alpha (premultiplied), so the blend is colour + head × (1 - alpha).
      const o = (y * head.width + x) * 4, keep = 1 - a * side;
      out[o] = r * side + out[o]! * keep;
      out[o + 1] = g * side + out[o + 1]! * keep;
      out[o + 2] = b * side + out[o + 2]! * keep;
    }
  }
}
