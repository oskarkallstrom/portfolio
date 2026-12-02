interface ImportMetaEnv {
  /** The site's final address, for canonical links. Optional. */
  readonly PUBLIC_SITE_URL?: string;
  /** Cloudflare Web Analytics site token. Public by design. Leave unset to turn stats off. */
  readonly PUBLIC_CF_ANALYTICS_TOKEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
