// @ts-check
import { defineConfig } from 'astro/config';
import { loadEnv } from 'vite';
import { cvPdf } from './scripts/cv-pdf.mjs';

// Read PUBLIC_ settings from the shell or from .env files (.env.local on your own computer).
const { PUBLIC_SITE_URL } = loadEnv(process.env.NODE_ENV ?? 'production', process.cwd(), 'PUBLIC_');

export default defineConfig({
  // The address this build is for, used for canonical links. The deploy workflow sets it for every build.
  site: PUBLIC_SITE_URL || undefined,
  build: {
    // The CSS is small, so put it in each page: one request less, and the PDF step needs no asset files.
    inlineStylesheets: 'always',
  },
  devToolbar: { enabled: false },
  integrations: [cvPdf()],
});
