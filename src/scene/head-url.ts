// The head model's address on the site (SPEC.md, "The avatar"). The scene takes the model only from
// src/assets/personal/, where the personal-image checker holds it to AC-48's limits, and the build serves it exactly as
// committed, as a file of its own (never inlined into the scene's code). With no model there, the address is null and
// the stand-in head stays. Only main.ts imports this: `import.meta.glob` exists only in the build.
const found = import.meta.glob<string>('../assets/personal/head.glb', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
});

/** The head model's address, or null when there is none. */
export const HEAD_URL: string | null = Object.values(found)[0] ?? null;
