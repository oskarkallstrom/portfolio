// Words the scene may draw (AC-49). Every word in the design was a stand-in, so nothing is
// approved yet and the scene draws no text: the screen shows plain bars where the design had
// words, and the whiteboard shows only its drawing. To add words, the owner approves them and
// they go here, one per place.

export interface SceneText {
  /** The title on the desk screen. */
  screenTitle?: string;
  /** The label on the screen's button. */
  screenButton?: string;
  /** The big number on the screen's chart card. */
  screenStat?: string;
  /** Words on the whiteboard, drawn at the design's two places. */
  board?: readonly [string?, string?];
}

export const SCENE_TEXT: Readonly<SceneText> = {};

/** Every text the scene may draw. Empty until the owner approves words. */
export function approvedText(text: Readonly<SceneText> = SCENE_TEXT): string[] {
  const words = [text.screenTitle, text.screenButton, text.screenStat, ...(text.board ?? [])];
  return words.filter((word): word is string => typeof word === 'string' && word.length > 0);
}
