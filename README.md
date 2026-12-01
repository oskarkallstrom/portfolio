# portfolio

A personal portfolio website, built with Astro as a static site. Version 1 has an About page and a CV page with a downloadable PDF. See [SPEC.md](SPEC.md) for scope and acceptance criteria, and [CLAUDE.md](CLAUDE.md) for the rules Claude Code follows in this repo.

## Secrets and settings

Names only. Values never go in this file, the code or the repo.

| Name | Kind | What it is for | Where it is set |
| --- | --- | --- | --- |
| `PUBLIC_SITE_URL` | Public setting | The site's final address, used for canonical links | Hosting platform's build settings; `.env.local` on your own computer |
| `PUBLIC_CF_ANALYTICS_TOKEN` | Public setting | Cloudflare Web Analytics site token. Visible in the page by design. Leave unset to turn stats off | Hosting platform's build settings only |

There are no secrets in version 1. If one is added later, it goes in this table by name, and its value goes in the platform's secret store.
