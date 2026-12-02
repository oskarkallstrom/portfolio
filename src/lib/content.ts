import { getEntry } from 'astro:content';

/** Loads the profile and CV content. Fails the build with a clear message if a file is missing. */
export async function loadContent() {
  const profile = await getEntry('profile', 'profile');
  const cv = await getEntry('cv', 'cv');
  if (!profile) throw new Error('Missing src/content/profile.md');
  if (!cv) throw new Error('Missing src/content/cv.md');
  return { profile, cv };
}
