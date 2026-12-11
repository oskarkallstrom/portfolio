interface ImportMetaEnv {
  /** The site's final address, for canonical links. Optional. */
  readonly PUBLIC_SITE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
