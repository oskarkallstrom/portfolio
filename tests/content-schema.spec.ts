// AC-24 and the edge case "principles doesn't have exactly three items, a language has no level, or a portrait
// image is set without alt text": the content schema takes the new fields and names the field it rejects.
import { expect, test } from '@playwright/test';
import { z } from 'astro/zod';
import { cvSchema, isInPersonalFolder, profileSchema } from '../src/lib/schemas';

// Stands in for Astro's image() helper, which only works inside a build.
const profile = profileSchema(() => z.string().transform((path) => ({ src: path })));

const validProfile = {
  name: 'Ada Example',
  headline: 'Product Manager',
  location: 'Stockholm, Sweden',
  summary: 'One sentence.',
  tagline: 'A line about how I work.',
  principles: ['First.', 'Second.', 'Third.'],
  portrait: { image: '../assets/personal/portrait.jpg', alt: 'A person by a window.', caption: 'At home' },
  email: 'hello@example.com',
  linkedin: 'https://www.linkedin.com/in/example',
  github: 'https://github.com/example',
};

const validCv = {
  experience: [{ role: 'Product Manager', company: 'Example AB', start: '2020' }],
  education: [{ degree: 'M.Sc.', school: 'Example University', end: '2019' }],
  certifications: [{ name: 'Example Certificate' }],
  skills: [{ group: 'Product', items: ['Discovery'] }],
  languages: [
    { language: 'Swedish', level: 'Native' },
    { language: 'English', level: 'Fluent' },
  ],
};

/** The paths and messages of every problem the schema reports. */
async function problems(schema: z.ZodType, data: unknown) {
  const result = await schema.safeParseAsync(data);
  return result.success ? [] : result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
}

test('content schema accepts the new fields and rejects invalid ones', async () => {
  await test.step('accepts the new fields', async () => {
    expect(await problems(profile, validProfile)).toEqual([]);
    expect(await problems(cvSchema, validCv)).toEqual([]);

    const parsed = await profile.parseAsync(validProfile);
    expect(parsed.tagline).toBe('A line about how I work.');
    expect(parsed.principles).toHaveLength(3);
    expect(parsed.portrait).toEqual({ image: { src: '../assets/personal/portrait.jpg' }, alt: 'A person by a window.', caption: 'At home' });
    expect((await cvSchema.parseAsync(validCv)).languages).toEqual(validCv.languages);
  });

  await test.step('the portrait is optional, and an empty image hides it', async () => {
    const { portrait: _portrait, ...withoutPortrait } = validProfile;
    expect(await problems(profile, withoutPortrait)).toEqual([]);

    // The state the real profile.md ships in: no image, alt text still a placeholder.
    const empty = await profile.parseAsync({ ...validProfile, portrait: { image: '', alt: '[PLACEHOLDER] Alt text', caption: '' } });
    expect(empty.portrait?.image).toBeUndefined();
  });

  await test.step('principles must be exactly three', async () => {
    for (const principles of [['One.', 'Two.'], ['One.', 'Two.', 'Three.', 'Four.'], []]) {
      const found = await problems(profile, { ...validProfile, principles });
      expect(found, `${principles.length} principles`).toEqual([{ path: 'principles', message: 'principles must have exactly three items' }]);
    }
    expect((await problems(profile, { ...validProfile, principles: ['One.', '', 'Three.'] }))[0]?.path).toBe('principles.1');
    const { principles: _principles, ...withoutPrinciples } = validProfile;
    expect((await problems(profile, withoutPrinciples))[0]?.path).toBe('principles');
  });

  await test.step('the tagline is required', async () => {
    const found = await problems(profile, { ...validProfile, tagline: '  ' });
    expect(found).toEqual([{ path: 'tagline', message: 'tagline must not be empty' }]);
  });

  await test.step('a portrait image needs alt text', async () => {
    const found = await problems(profile, { ...validProfile, portrait: { image: '../assets/personal/portrait.jpg', alt: '' } });
    expect(found).toEqual([{ path: 'portrait.alt', message: 'portrait.alt is required when portrait.image is set' }]);
  });

  await test.step('a portrait image only comes from src/assets/personal/', async () => {
    for (const image of ['../assets/portrait.jpg', '../assets/personal/../portrait.jpg', '/src/assets/personal/portrait.jpg', 'https://example.com/portrait.jpg', '../assets/personal/']) {
      const found = await problems(profile, { ...validProfile, portrait: { ...validProfile.portrait, image } });
      expect(found.map((problem) => problem.path), image).toEqual(['portrait.image']);
      expect(found[0]?.message).toContain('src/assets/personal/');
    }
    expect(isInPersonalFolder('../assets/personal/sub/portrait.webp')).toBe(true);
  });

  await test.step('every language needs a level', async () => {
    const found = await problems(cvSchema, { ...validCv, languages: [{ language: 'Swedish' }] });
    expect(found).toEqual([{ path: 'languages.0.level', message: 'languages.level is required' }]);
    expect((await problems(cvSchema, { ...validCv, languages: [{ language: 'Swedish', level: '' }] }))[0]?.path).toBe('languages.0.level');
    expect((await problems(cvSchema, { ...validCv, languages: [] }))[0]?.path).toBe('languages');
  });
});

// The edge case "a role's bullets mix plain bullets and areas, or an area has no name or no bullets" (added on
// 2026-12-10, when the owner grouped each role's bullets by area).
test('a role takes an intro line and bullets, plain or grouped under areas', async () => {
  const job = validCv.experience[0];
  const withHighlights = (highlights: unknown, extra: Record<string, unknown> = {}) => ({
    ...validCv,
    experience: [{ ...job, ...extra, highlights }],
  });
  const groupsOf = async (data: unknown) => (await cvSchema.parseAsync(data)).experience[0]?.highlights;

  await test.step('no bullets, plain bullets, and areas are each read as groups', async () => {
    expect(await groupsOf(validCv)).toEqual([]);
    expect(await groupsOf(withHighlights(['One.', 'Two.']))).toEqual([{ area: '', items: ['One.', 'Two.'] }]);
    const areas = [
      { area: 'Product', items: ['One.'] },
      { area: 'Stakeholders', items: ['Two.', 'Three.'] },
    ];
    expect(await groupsOf(withHighlights(areas))).toEqual(areas);
  });

  await test.step('the intro is optional', async () => {
    expect((await cvSchema.parseAsync(validCv)).experience[0]?.intro).toBe('');
    expect((await cvSchema.parseAsync(withHighlights([], { intro: '  Led the team.  ' }))).experience[0]?.intro).toBe('Led the team.');
  });

  await test.step('mixing plain bullets and areas in one role is rejected, naming the field', async () => {
    const found = await problems(cvSchema, withHighlights(['One.', { area: 'Product', items: ['Two.'] }]));
    expect(found).toEqual([
      {
        path: 'experience.0.highlights',
        message: 'highlights must be a list of bullets, or a list of areas, each with an area name and its items',
      },
    ]);
  });

  await test.step('an area needs a name and at least one bullet, and the message says which', async () => {
    const cases = [
      { area: { items: ['One.'] }, path: 'area', message: 'highlights.area is required' },
      { area: { area: '', items: ['One.'] }, path: 'area', message: 'highlights.area must not be empty' },
      { area: { area: 'Product' }, path: 'items', message: 'highlights.items must be a list of bullets' },
      { area: { area: 'Product', items: [] }, path: 'items', message: 'highlights.items must have at least one bullet' },
    ];
    for (const { area, path, message } of cases) {
      // The second area is the wrong one, so the path shows which.
      const found = await problems(cvSchema, withHighlights([{ area: 'Stakeholders', items: ['One.'] }, area]));
      expect(found, JSON.stringify(area)).toEqual([{ path: `experience.0.highlights.1.${path}`, message }]);
    }
    expect(await problems(cvSchema, withHighlights(['One.', '']))).toEqual([
      { path: 'experience.0.highlights.1', message: 'Each highlight must not be empty' },
    ]);
    expect((await problems(cvSchema, withHighlights('One.')))[0]).toEqual({
      path: 'experience.0.highlights',
      message: 'highlights must be a list of bullets, or a list of areas, each with an area name and its items',
    });
  });
});
