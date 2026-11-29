import { describe, expect, it } from 'vitest';

import { splitLinks } from '../../web/src/lib/split-links.js';

describe('splitLinks', () => {
  it('leaves text without a link whole', () => {
    expect(splitLinks('Здравствуйте, чем помочь?')).toEqual([{ text: 'Здравствуйте, чем помочь?' }]);
  });

  it('turns every address in a support message into a link, keeping the words around it', () => {
    expect(splitLinks('Инструкция: https://example.com/guide?x=1 и бот t.me/support_bot')).toEqual([
      { text: 'Инструкция: ' },
      { text: 'https://example.com/guide?x=1', href: 'https://example.com/guide?x=1' },
      { text: ' и бот ' },
      { text: 't.me/support_bot', href: 'https://t.me/support_bot' },
    ]);
  });

  it('leaves the sentence’s own punctuation outside the link', () => {
    expect(splitLinks('Откройте (https://example.com/a).')).toEqual([
      { text: 'Откройте (' },
      { text: 'https://example.com/a', href: 'https://example.com/a' },
      { text: ').' },
    ]);
  });

  it('gives a www address a scheme to open with', () => {
    expect(splitLinks('www.example.com')).toEqual([{ text: 'www.example.com', href: 'https://www.example.com' }]);
  });
});
