// The figure's head and skin (SPEC.md, "The avatar"): when the owner's head model is asked for, and the colours that
// make the rest of the figure match it. The model itself is read in head.ts and put on the figure in art.ts; until it
// arrives, or if it fails, the stand-in head stays: the round head with its drawn face, the hair cap and the ears.

/** The scroll progress (0 at the top of the page, 1 at the bottom) from which the room shows; the head model is
 *  requested when the page first reaches it. */
export const ROOM_AT = 0.4;

/** The figure's colours, the head model's own skin and hair, so the figure matches whether the model or the stand-in
 *  head is shown: the skin (the neck, the hands, and the stand-in's head and ears), the stand-in's hair cap, and the
 *  hair at the back of the stand-in head's image. */
export const FIGURE_COLOURS = {
  skin: '#DDAC97',
  hair: '#4E3829',
  hairBack: '#463225',
} as const;
