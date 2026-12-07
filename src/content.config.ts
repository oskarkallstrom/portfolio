import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { cvSchema, profileSchema } from './lib/schemas';

const profile = defineCollection({
  loader: glob({ pattern: 'profile.md', base: './src/content' }),
  schema: ({ image }) => profileSchema(image),
});

const cv = defineCollection({
  loader: glob({ pattern: 'cv.md', base: './src/content' }),
  schema: cvSchema,
});

export const collections = { profile, cv };
