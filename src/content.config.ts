import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// A text field that may be left empty. Empty, missing or null all become ''.
const optionalText = z
  .string()
  .nullish()
  .transform((value) => (value ?? '').trim());

// A link that must start with `prefix`, or be empty to hide it.
const optionalLink = (prefix: string) =>
  optionalText.refine((value) => value === '' || value.startsWith(prefix), {
    message: `Must start with ${prefix}, or be empty to hide the link`,
  });

// YAML reads 2024 as a number; keep every date and year as text.
const dateText = z.coerce.string().trim().min(1);

const profile = defineCollection({
  loader: glob({ pattern: 'profile.md', base: './src/content' }),
  schema: z.object({
    name: z.string().trim().min(1),
    headline: z.string().trim().min(1),
    location: optionalText,
    summary: z.string().trim().min(1).max(160),
    email: optionalText,
    linkedin: optionalLink('https://www.linkedin.com/in/'),
    github: optionalLink('https://github.com/'),
  }),
});

const cv = defineCollection({
  loader: glob({ pattern: 'cv.md', base: './src/content' }),
  schema: z.object({
    experience: z
      .array(
        z.object({
          role: z.string().trim().min(1),
          company: z.string().trim().min(1),
          location: optionalText,
          start: dateText,
          end: dateText.default('Present'),
          highlights: z.array(z.string().trim().min(1)).default([]),
        }),
      )
      .min(1),
    education: z.array(
      z.object({
        degree: z.string().trim().min(1),
        school: z.string().trim().min(1),
        location: optionalText,
        start: dateText.optional(),
        end: dateText,
      }),
    ),
    certifications: z.array(
      z.object({
        name: z.string().trim().min(1),
        issuer: optionalText,
        year: dateText.optional(),
      }),
    ),
    skills: z.array(
      z.object({
        group: z.string().trim().min(1),
        items: z.array(z.string().trim().min(1)).min(1),
      }),
    ),
  }),
});

export const collections = { profile, cv };
