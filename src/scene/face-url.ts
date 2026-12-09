// The face photo's address on the site (SPEC.md, "The avatar"). The scene takes the photo only from
// src/assets/personal/, where the personal-image checker holds it to 512 px and 50 KB (AC-48), and the build serves it
// exactly as committed, as a file of its own (never inlined into the scene's code). With no photo there, the address
// is null and the stand-in face stays. Only main.ts imports this: `import.meta.glob` exists only in the build.
const found = import.meta.glob<string>('../assets/personal/face.{webp,avif,jpg,png}', { eager: true, query: '?url&no-inline', import: 'default' });

/** The face photo's address, or null when there is none. */
export const FACE_URL: string | null = Object.values(found)[0] ?? null;
