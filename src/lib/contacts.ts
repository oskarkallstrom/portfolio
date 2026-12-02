export interface ContactFields {
  email?: string | null;
  linkedin?: string | null;
  github?: string | null;
}

export interface ContactLink {
  kind: 'email' | 'linkedin' | 'github';
  /** Short name, for example "LinkedIn". */
  label: string;
  /** The address without the scheme, for print and the PDF. */
  display: string;
  href: string;
}

/** Turns the contact fields into links. An empty field gives no link, so no link has an empty address. */
export function contactLinks(fields: ContactFields): ContactLink[] {
  const links: ContactLink[] = [];
  const email = fields.email?.trim();
  const linkedin = fields.linkedin?.trim();
  const github = fields.github?.trim();
  if (email) links.push({ kind: 'email', label: 'Email', display: email, href: `mailto:${email}` });
  if (linkedin) links.push({ kind: 'linkedin', label: 'LinkedIn', display: stripScheme(linkedin), href: linkedin });
  if (github) links.push({ kind: 'github', label: 'GitHub', display: stripScheme(github), href: github });
  return links;
}

function stripScheme(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
}
