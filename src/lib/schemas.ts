// The content files' schemas. They live here, not in content.config.ts, so the tests can check them
// without Astro's virtual modules. Every error message names its field, so a failed build says what to fix.
import { posix } from 'node:path';
import { z } from 'astro/zod';

/** The only folder a portrait (or any image of the owner) may come from. See SPEC.md, "Personal images and models". */
export const PERSONAL_FOLDER = 'src/assets/personal/';

/**
 * Astro's `image()` helper, or a stand-in for it in tests. It reads the image path as text; Astro's own type
 * describes only what it returns (the image's metadata), so the schema states the text input itself.
 */
export type ImageHelper<T extends z.ZodType> = () => T;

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

const requiredText = (field: string) =>
  z
    .string({ error: `${field} is required` })
    .trim()
    .min(1, `${field} must not be empty`);

/** True when `path`, written relative to src/content/, points into the personal folder (and nowhere else). */
export function isInPersonalFolder(path: string): boolean {
  if (path.includes('\\') || path.includes('://') || path.startsWith('/')) return false;
  const resolved = posix.normalize(posix.join('src/content', path));
  return resolved.startsWith(PERSONAL_FOLDER) && resolved.length > PERSONAL_FOLDER.length;
}

export function profileSchema<T extends z.ZodType>(image: ImageHelper<T>) {
  const portraitImage = z
    .string()
    .trim()
    .refine(isInPersonalFolder, {
      message: `portrait.image must be a file in ${PERSONAL_FOLDER}, written as ../assets/personal/<file>`,
    })
    .pipe(image() as unknown as z.ZodType<z.output<T>, string>);

  return z.object({
    name: requiredText('name'),
    headline: requiredText('headline'),
    location: optionalText,
    summary: requiredText('summary').max(160, 'summary must be at most 160 characters'),
    keySkills: z
      .array(requiredText('Each key skill'), { error: 'keySkills must be a list of three items' })
      .length(3, 'keySkills must have exactly three items'),
    // Optional. Leave `image` empty to hide the portrait; delete the block if you don't want one.
    portrait: z
      .object({
        // Empty or missing means no portrait.
        image: z.preprocess(
          (value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value),
          portraitImage.optional(),
        ),
        alt: optionalText,
        caption: optionalText,
      })
      .superRefine((portrait, context) => {
        if (portrait.image && !portrait.alt) {
          context.addIssue({
            code: 'custom',
            path: ['alt'],
            message: 'portrait.alt is required when portrait.image is set',
          });
        }
      })
      .optional(),
    email: optionalText,
    linkedin: optionalLink('https://www.linkedin.com/in/'),
    github: optionalLink('https://github.com/'),
  });
}

// One bullet under a role.
const highlight = z.string({ error: 'Each highlight must be text' }).trim().min(1, 'Each highlight must not be empty');

// Bullets under an area's name, such as "Stakeholders".
const highlightArea = z.object({
  area: requiredText('highlights.area'),
  items: z
    .array(highlight, { error: 'highlights.items must be a list of bullets' })
    .min(1, 'highlights.items must have at least one bullet'),
});

/** A role's bullets, read as groups: an area's name (empty for a role whose bullets have no areas) and its bullets. */
export interface HighlightGroup {
  area: string;
  items: string[];
}

const HIGHLIGHTS_SHAPE =
  'highlights must be a list of bullets, or a list of areas, each with an area name and its items';

export const cvSchema = z.object({
  experience: z
    .array(
      z.object({
        role: requiredText('role'),
        company: requiredText('company'),
        location: optionalText,
        start: dateText,
        end: dateText.default('Present'),
        // Optional: one line under the role, before its bullets.
        intro: optionalText,
        // Either plain bullets, or areas, each with a name and its bullets; not both in one role. Plain bullets
        // become one group without a name, so the pages and the tests handle a single shape.
        highlights: z
          .array(z.unknown(), { error: HIGHLIGHTS_SHAPE })
          .default([])
          .transform((list, context): HighlightGroup[] => {
            const plain = list.filter((item) => typeof item === 'string').length;
            if (plain > 0 && plain < list.length) {
              context.addIssue({ code: 'custom', message: HIGHLIGHTS_SHAPE, input: list });
              return z.NEVER;
            }
            // Read the list in the shape it has, so an error points at the area or bullet that is wrong.
            const result =
              plain === list.length ? z.array(highlight).safeParse(list) : z.array(highlightArea).safeParse(list);
            if (!result.success) {
              for (const issue of result.error.issues) {
                context.addIssue({ code: 'custom', message: issue.message, path: issue.path, input: list });
              }
              return z.NEVER;
            }
            const groups = result.data;
            if (groups.length === 0) return [];
            return groups.every((item) => typeof item === 'string')
              ? [{ area: '', items: groups }]
              : (groups as HighlightGroup[]);
          }),
      }),
    )
    .min(1),
  education: z.array(
    z.object({
      degree: requiredText('degree'),
      school: requiredText('school'),
      location: optionalText,
      start: dateText.optional(),
      end: dateText,
    }),
  ),
  certifications: z.array(
    z.object({
      name: requiredText('name'),
      issuer: optionalText,
      year: dateText.optional(),
    }),
  ),
  skills: z.array(
    z.object({
      group: requiredText('group'),
      items: z.array(z.string().trim().min(1)).min(1),
    }),
  ),
  languages: z
    .array(
      z.object({
        language: requiredText('languages.language'),
        level: requiredText('languages.level'),
      }),
      { error: 'languages must be a list of languages, each with a level' },
    )
    .min(1, 'languages must list at least one language'),
});
