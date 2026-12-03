// Edge case: a contact field left empty is not shown, so no link has an empty address.
import { expect, test } from '@playwright/test';
import { contactLinks } from '../src/lib/contacts';

test('empty contact fields are not shown', () => {
  expect(contactLinks({ email: '', linkedin: '   ', github: null })).toEqual([]);
  expect(contactLinks({})).toEqual([]);

  const links = contactLinks({ email: ' hello@example.com ', linkedin: '', github: 'https://github.com/example' });
  expect(links.map((link) => link.kind)).toEqual(['email', 'github']);
  expect(links.map((link) => link.href)).toEqual(['mailto:hello@example.com', 'https://github.com/example']);
});
