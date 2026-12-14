// The season and the Christmas decorations, from the visitor's own clock (SPEC: "The 3D
// background"). The site asks no server for the time, so a wrong clock gives a wrong season.

export type Season = 'winter' | 'spring' | 'summer' | 'autumn';

export const SEASONS: readonly Season[] = ['winter', 'spring', 'summer', 'autumn'];

export interface SeasonInfo {
  season: Season;
  /** Christmas decorations: 1 December to 13 January. */
  advent: boolean;
}

export function seasonFor(date: Date): SeasonInfo {
  const month = date.getMonth();
  const day = date.getDate();
  const season: Season =
    month === 11 || month <= 1 ? 'winter' : month <= 4 ? 'spring' : month <= 7 ? 'summer' : 'autumn';
  return { season, advent: month === 11 || (month === 0 && day <= 13) };
}
