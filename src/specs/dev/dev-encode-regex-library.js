// A small library of regular expressions for everyday checks, written for
// JavaScript. "check" patterns test a whole value (^…$); "find" patterns pick
// things out of longer text. Every pattern is tested against its examples and
// against long inputs, so none of them backtracks out of control.

export const PATTERN_CATEGORIES = ['Web and network', 'Numbers', 'Dates and times', 'IDs and codes', 'Text and code']

const IPV6_HEX = '[0-9a-f]{1,4}'

export const REGEX_LIBRARY = [
  // ── Web and network ─────────────────────────────────────────────────────
  {
    id: 'email', name: 'Email address', category: 'Web and network', kind: 'check',
    source: "^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$", flags: '',
    description: 'The everyday form of an address (name@domain.tld). It checks the shape only; sending an email is the only real test.',
    matches: ['ada@example.com', 'first.last+news@mail.example.co.uk', "o'brien@example.ie"],
    rejects: ['ada@', '@example.com', 'ada@example', 'ada lovelace@example.com', 'ada@-example.com'],
  },
  {
    id: 'url', name: 'Web address (http or https)', category: 'Web and network', kind: 'check',
    source: '^https?:\\/\\/(?:[A-Za-z0-9-]+\\.)+[A-Za-z]{2,63}(?::\\d{1,5})?(?:[/?#]\\S*)?$', flags: 'i',
    description: 'An http:// or https:// link with a domain name, an optional port, path, query and fragment. Hosts without a dot (localhost) and bare IP addresses are not accepted.',
    matches: ['https://example.com', 'http://sub.example.co.uk:8080/path/page?q=1&r=2#top', 'HTTPS://EXAMPLE.ORG/'],
    rejects: ['ftp://example.com', 'https://localhost', 'example.com', 'https://exa mple.com', 'https://example.c'],
  },
  {
    id: 'url-find', name: 'Links in text', category: 'Web and network', kind: 'find',
    source: "https?:\\/\\/[^\\s<>\"']+[^\\s<>\"'.,;:!?)\\]]", flags: 'gi',
    description: 'Finds http and https links inside text, leaving off punctuation that ends a sentence.',
    matches: ['See https://example.com/a?b=1.', 'Docs: http://example.org/x_(y)'],
    rejects: ['no link here', 'www.example.com without a scheme'],
  },
  {
    id: 'domain', name: 'Domain name', category: 'Web and network', kind: 'check',
    source: '^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\\.)+[A-Za-z]{2,63}$', flags: '',
    description: 'A host name such as example.com or mail.example.co.uk: labels of up to 63 letters, digits and inner hyphens, and a top-level domain of letters.',
    matches: ['example.com', 'mail.example.co.uk', 'xn--bcher-kva.example'],
    rejects: ['example', '-example.com', 'example-.com', 'exa_mple.com', 'example.123'],
  },
  {
    id: 'ipv4', name: 'IPv4 address', category: 'Web and network', kind: 'check',
    source: '^(?:(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)$', flags: '',
    description: 'Four numbers from 0 to 255 separated by dots, without leading zeros.',
    matches: ['192.168.0.1', '255.255.255.255', '0.0.0.0', '10.0.0.254'],
    rejects: ['256.1.1.1', '1.2.3', '01.2.3.4', '1.2.3.4.5', '1.2.3.-4'],
  },
  {
    id: 'ipv6', name: 'IPv6 address', category: 'Web and network', kind: 'check',
    source: `^(?:(?:${IPV6_HEX}:){7}${IPV6_HEX}|(?:${IPV6_HEX}:){1,7}:|(?:${IPV6_HEX}:){1,6}:${IPV6_HEX}|(?:${IPV6_HEX}:){1,5}(?::${IPV6_HEX}){1,2}|(?:${IPV6_HEX}:){1,4}(?::${IPV6_HEX}){1,3}|(?:${IPV6_HEX}:){1,3}(?::${IPV6_HEX}){1,4}|(?:${IPV6_HEX}:){1,2}(?::${IPV6_HEX}){1,5}|${IPV6_HEX}:(?::${IPV6_HEX}){1,6}|:(?:(?::${IPV6_HEX}){1,7}|:))$`,
    flags: 'i',
    description: 'Full and shortened (::) IPv6 addresses. Addresses with an IPv4 tail or a %zone are not covered.',
    matches: ['2001:db8::1', '::1', '::', 'fe80::1ff:fe23:4567:890a', '2001:0db8:85a3:0000:0000:8a2e:0370:7334', '1::'],
    rejects: ['2001:db8::1::1', '12345::', '1:2:3:4:5:6:7:8:9', 'g::1', '1:2:3:4:5:6:7'],
  },
  {
    id: 'mac', name: 'MAC address', category: 'Web and network', kind: 'check',
    source: '^[0-9A-Fa-f]{2}([:-])[0-9A-Fa-f]{2}(?:\\1[0-9A-Fa-f]{2}){4}$', flags: '',
    description: 'Six pairs of hex digits separated by colons or hyphens, the same separator throughout.',
    matches: ['00:1A:2b:3C:4d:5E', '00-1A-2B-3C-4D-5E'],
    rejects: ['00:1A-2B:3C:4D:5E', '001A2B3C4D5E', '00:1A:2B:3C:4D', '00:1A:2B:3C:4D:5G'],
  },
  {
    id: 'hex-color', name: 'Hex colour', category: 'Web and network', kind: 'check',
    source: '^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$', flags: '',
    description: 'A CSS colour such as #fff, #1a2b3c or #1a2b3c80 (with transparency).',
    matches: ['#fff', '#FFFA', '#1a2b3c', '#1a2b3c80'],
    rejects: ['#ff', '#12345', 'fff', '#ggg', '#1234567'],
  },
  {
    id: 'slug', name: 'URL slug', category: 'Web and network', kind: 'check',
    source: '^[a-z0-9]+(?:-[a-z0-9]+)*$', flags: '',
    description: 'Lowercase words and digits joined by single hyphens, as in my-first-post.',
    matches: ['my-first-post', '2025-review', 'post'],
    rejects: ['-post', 'post-', 'double--hyphen', 'Upper-Case', 'with space'],
  },
  {
    id: 'username', name: 'Username', category: 'Web and network', kind: 'check',
    source: '^[A-Za-z][A-Za-z0-9_]{2,15}$', flags: '',
    description: 'A common username rule: 3 to 16 letters, digits or underscores, starting with a letter. Change the numbers to fit your own rule.',
    matches: ['ada', 'grace_hopper', 'User2025'],
    rejects: ['ab', '2fast', 'way_too_long_username', 'bad-name'],
  },

  // ── Numbers ─────────────────────────────────────────────────────────────
  {
    id: 'integer', name: 'Whole number', category: 'Numbers', kind: 'check',
    source: '^[+-]?\\d+$', flags: '',
    description: 'Digits with an optional + or - sign.',
    matches: ['42', '-7', '+0', '007'],
    rejects: ['4.2', '1,000', '', '--1'],
  },
  {
    id: 'decimal', name: 'Decimal number', category: 'Numbers', kind: 'check',
    source: '^[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?$', flags: '',
    description: 'Numbers with an optional sign, decimal point and exponent, as most programming languages write them.',
    matches: ['3.14', '-0.5', '.5', '10.', '6.02e23', '1E-9', '42'],
    rejects: ['1,5', '1.2.3', 'e5', '.', '1e'],
  },
  {
    id: 'thousands', name: 'Number with thousands commas', category: 'Numbers', kind: 'check',
    source: '^-?\\d{1,3}(?:,\\d{3})*(?:\\.\\d+)?$', flags: '',
    description: 'Numbers written with commas between thousands, such as 1,234,567.89.',
    matches: ['1,234,567.89', '999', '12,345', '-1,000'],
    rejects: ['1234,567', '1,23', ',123', '1,2345'],
  },
  {
    id: 'percentage', name: 'Percentage', category: 'Numbers', kind: 'check',
    source: '^-?\\d+(?:\\.\\d+)?\\s?%$', flags: '',
    description: 'A number followed by a percent sign, with or without a space.',
    matches: ['50%', '12.5 %', '-3%'],
    rejects: ['%50', '50', '5.%'],
  },
  {
    id: 'hex-number', name: 'Hexadecimal number', category: 'Numbers', kind: 'check',
    source: '^(?:0[xX])?[0-9A-Fa-f]+$', flags: '',
    description: 'Hex digits, with or without a 0x prefix.',
    matches: ['FF', '0x1f', 'deadBEEF'],
    rejects: ['0x', 'GG', '0x1g'],
  },
  {
    id: 'number-find', name: 'Numbers in text', category: 'Numbers', kind: 'find',
    source: '(?<![\\w.])[+-]?\\d+(?:[.,]\\d+)?(?![\\w.])', flags: 'g',
    description: 'Finds whole and decimal numbers inside text (skips digits that are part of words such as A4).',
    matches: ['It costs 12.50 for 3 items', 'Down -4 degrees'],
    rejects: ['A4 paper', 'version v2'],
  },

  // ── Dates and times ─────────────────────────────────────────────────────
  {
    id: 'iso-date', name: 'Date (YYYY-MM-DD)', category: 'Dates and times', kind: 'check',
    source: '^\\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])$', flags: '',
    description: 'An ISO 8601 date. It checks the ranges, not the calendar: 2023-02-31 passes, so confirm real dates with a date library.',
    matches: ['2025-01-31', '1999-12-01'],
    rejects: ['2025-13-01', '2025-1-5', '25-01-01', '2025-00-10', '2025/01/31'],
  },
  {
    id: 'iso-datetime', name: 'Date and time (ISO 8601)', category: 'Dates and times', kind: 'check',
    source: '^\\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])T(?:[01]\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d(?:\\.\\d+)?)?(?:Z|[+-](?:[01]\\d|2[0-3]):?[0-5]\\d)?$', flags: '',
    description: 'A timestamp such as 2025-01-31T14:30:00Z or 2025-01-31T14:30:00.250+02:00.',
    matches: ['2025-01-31T14:30:00Z', '2025-01-31T14:30', '2025-01-31T14:30:00.250+02:00', '2025-01-31T23:59:59-0500'],
    rejects: ['2025-01-31 14:30', '2025-01-31T24:00', '2025-01-31T14:30:00+25:00'],
  },
  {
    id: 'time-24', name: 'Time, 24-hour', category: 'Dates and times', kind: 'check',
    source: '^(?:[01]\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?$', flags: '',
    description: 'HH:MM or HH:MM:SS from 00:00 to 23:59:59.',
    matches: ['00:00', '09:30', '23:59:59'],
    rejects: ['24:00', '9:30', '12:60', '12:30:60'],
  },
  {
    id: 'time-12', name: 'Time, 12-hour', category: 'Dates and times', kind: 'check',
    source: '^(?:0?[1-9]|1[0-2]):[0-5]\\d\\s?[AaPp][Mm]$', flags: '',
    description: 'A time with AM or PM, such as 9:30 am or 12:05PM.',
    matches: ['9:30 am', '12:05PM', '01:00 pm'],
    rejects: ['13:00 pm', '0:30 am', '9:30', '9:3 am'],
  },
  {
    id: 'date-dmy', name: 'Date (DD/MM/YYYY)', category: 'Dates and times', kind: 'check',
    source: '^(?:0[1-9]|[12]\\d|3[01])\\/(?:0[1-9]|1[0-2])\\/\\d{4}$', flags: '',
    description: 'Day first, as written in most of the world. Like all date patterns it checks ranges, not the calendar.',
    matches: ['31/01/2025', '01/12/1999'],
    rejects: ['32/01/2025', '01/13/2025', '1/1/2025', '01-01-2025'],
  },
  {
    id: 'date-mdy', name: 'Date (MM/DD/YYYY)', category: 'Dates and times', kind: 'check',
    source: '^(?:0[1-9]|1[0-2])\\/(?:0[1-9]|[12]\\d|3[01])\\/\\d{4}$', flags: '',
    description: 'Month first, as written in the United States.',
    matches: ['01/31/2025', '12/01/1999'],
    rejects: ['13/01/2025', '01/32/2025', '1/31/2025'],
  },

  // ── IDs and codes ───────────────────────────────────────────────────────
  {
    id: 'uuid', name: 'UUID', category: 'IDs and codes', kind: 'check',
    source: '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$', flags: 'i',
    description: 'A standard UUID of version 1 to 8, in its 8-4-4-4-12 form.',
    matches: ['886313e1-3b8a-5372-9b90-0c9aee199e5d', '017F22E2-79B0-7CC3-98C4-DC0C0C07398F'],
    rejects: ['886313e13b8a53729b900c9aee199e5d', '886313e1-3b8a-0372-9b90-0c9aee199e5d', '886313e1-3b8a-5372-7b90-0c9aee199e5d'],
  },
  {
    id: 'semver', name: 'Version number (SemVer)', category: 'IDs and codes', kind: 'check',
    source: '^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?(?:\\+([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?$', flags: '',
    description: 'Semantic versions such as 1.4.2, 2.0.0-beta.1 or 1.0.0+build.5. Groups 1–3 capture major, minor and patch.',
    matches: ['1.4.2', '2.0.0-beta.1', '1.0.0+build.5', '10.20.30-rc.1+sha.5114f85'],
    rejects: ['1.4', '01.4.2', '1.4.2-', 'v1.4.2', '1.4.2+'],
  },
  {
    id: 'card', name: 'Card number (format only)', category: 'IDs and codes', kind: 'check',
    source: '^(?:\\d[ -]?){12,18}\\d$', flags: '',
    description: '13 to 19 digits, optionally grouped with spaces or hyphens. It does not check the Luhn checksum or the card brand.',
    matches: ['4111 1111 1111 1111', '5500-0000-0000-0004', '378282246310005'],
    rejects: ['4111 1111 1111', '4111-1111-1111-1111-1111', '4111 1111 1111 111a'],
  },
  {
    id: 'us-zip', name: 'US ZIP code', category: 'IDs and codes', kind: 'check',
    source: '^\\d{5}(?:-\\d{4})?$', flags: '',
    description: 'Five digits, optionally followed by a hyphen and four more (ZIP+4).',
    matches: ['90210', '12345-6789'],
    rejects: ['1234', '123456', '12345-678'],
  },
  {
    id: 'uk-postcode', name: 'UK postcode', category: 'IDs and codes', kind: 'check',
    source: '^[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}$', flags: 'i',
    description: 'The shape of a UK postcode, such as SW1A 1AA or M1 1AE. It does not know which postcodes exist.',
    matches: ['SW1A 1AA', 'M1 1AE', 'b33 8th', 'CR26XH'],
    rejects: ['SW1A', '12345', 'SW1A 1A'],
  },
  {
    id: 'ca-postcode', name: 'Canadian postal code', category: 'IDs and codes', kind: 'check',
    source: '^[ABCEGHJ-NPRSTVXY]\\d[ABCEGHJ-NPRSTV-Z] ?\\d[ABCEGHJ-NPRSTV-Z]\\d$', flags: 'i',
    description: 'Letter, digit, letter, then digit, letter, digit (K1A 0B1), using only the letters Canada Post allows.',
    matches: ['K1A 0B1', 'm5v3l9'],
    rejects: ['D1A 0B1', 'K1A 0B', '123 456'],
  },
  {
    id: 'phone-e164', name: 'Phone number (international, E.164)', category: 'IDs and codes', kind: 'check',
    source: '^\\+[1-9]\\d{6,14}$', flags: '',
    description: 'A + sign and 7 to 15 digits with no spaces, the form phone APIs expect.',
    matches: ['+14155552671', '+442071838750'],
    rejects: ['14155552671', '+0123456789', '+1 415 555 2671'],
  },
  {
    id: 'phone-us', name: 'Phone number (US)', category: 'IDs and codes', kind: 'check',
    source: '^(?:\\+?1[ .-]?)?\\(?([2-9]\\d{2})\\)?[ .-]?([2-9]\\d{2})[ .-]?(\\d{4})$', flags: '',
    description: 'US numbers written with or without +1, brackets, spaces, dots or hyphens. Groups capture the area code, exchange and line.',
    matches: ['(415) 555-2671', '415.555.2671', '+1 415 555 2671', '4155552671'],
    rejects: ['555-2671', '(015) 555-2671', '415-555-267'],
  },
  {
    id: 'iban', name: 'IBAN (format only)', category: 'IDs and codes', kind: 'check',
    source: '^[A-Z]{2}\\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?$', flags: '',
    description: 'A country code, two check digits and 12 to 30 letters or digits, in groups of four or not. It does not verify the check digits.',
    matches: ['GB82 WEST 1234 5698 7654 32', 'DE89370400440532013000'],
    rejects: ['GB82', '1234 5678 9012', 'gb82 west 1234 5698 7654 32'],
  },

  // ── Text and code ───────────────────────────────────────────────────────
  {
    id: 'hashtag', name: 'Hashtags', category: 'Text and code', kind: 'find',
    source: '(?<![\\p{L}\\p{N}_#])#[\\p{L}\\p{N}_]+', flags: 'gu',
    description: 'Finds #hashtags in any alphabet (#café, #日本), but not the # in C# or in URL fragments after a word.',
    matches: ['Loving #summer and #café vibes', '#日本 trip'],
    rejects: ['no tags', 'page#section', '# not a tag'],
  },
  {
    id: 'mention', name: '@mentions', category: 'Text and code', kind: 'find',
    source: '(?<![\\w@.])@[A-Za-z0-9_]{1,30}\\b', flags: 'g',
    description: 'Finds @username mentions, but not the @ inside email addresses.',
    matches: ['Thanks @ada_l and @grace!', '@team'],
    rejects: ['mail ada@example.com', 'just @ alone'],
  },
  {
    id: 'html-tag', name: 'HTML tags', category: 'Text and code', kind: 'find',
    source: '<\\/?[A-Za-z][A-Za-z0-9-]*(?:\\s[^<>]*)?\\/?>', flags: 'g',
    description: 'Finds opening, closing and self-closing tags. Fine for quick clean-ups; use a real HTML parser for anything that matters.',
    matches: ['<p class="x">Hi</p>', '<br/> and <img src="a.png" />'],
    rejects: ['a < b > c', '<3 you'],
  },
  {
    id: 'duplicate-words', name: 'Doubled words', category: 'Text and code', kind: 'find',
    source: '\\b(\\w+)\\s+\\1\\b', flags: 'gi',
    description: 'Finds accidental repeats such as “the the”. Group 1 holds the word.',
    matches: ['This is the the end', 'It It happens'],
    rejects: ['the then', 'one two one'],
  },
  {
    id: 'trailing-space', name: 'Spaces at line ends', category: 'Text and code', kind: 'find',
    source: '(?<![ \\t])[ \\t]+$', flags: 'gm',
    description: 'Finds spaces and tabs before the end of each line, so you can delete them with an empty replacement.',
    matches: ['line with spaces   \nnext', 'tab\t'],
    rejects: ['clean line\nanother'],
  },
  {
    id: 'blank-lines', name: 'Blank lines', category: 'Text and code', kind: 'find',
    source: '^[ \\t]*$', flags: 'gm',
    description: 'Finds lines that are empty or hold only spaces and tabs.',
    matches: ['first\n\nsecond', 'a\n   \nb'],
    rejects: ['a\nb'],
  },
  {
    id: 'invisible', name: 'Invisible formatting characters', category: 'Text and code', kind: 'find',
    source: '\\p{Cf}', flags: 'gu',
    description: 'Finds zero-width spaces, direction marks, soft hyphens and byte order marks, which hide in pasted text.',
    matches: ['zero\u200Bwidth', '\uFEFFstart'],
    rejects: ['plain text'],
  },
  {
    id: 'non-ascii', name: 'Non-ASCII characters', category: 'Text and code', kind: 'find',
    source: '\\P{ASCII}', flags: 'gu',
    description: 'Finds every character outside plain ASCII: accents, symbols, emoji and other alphabets.',
    matches: ['café', 'price: 5€', 'hi 👋'],
    rejects: ['plain ascii text 123'],
  },
  {
    id: 'emoji', name: 'Emoji', category: 'Text and code', kind: 'find',
    source: '\\p{Extended_Pictographic}', flags: 'gu',
    description: 'Finds emoji and other pictographs. Skin tones and joined emoji are separate code points; each base emoji is one match.',
    matches: ['Party 🎉 time', 'ok 👍🏽'],
    rejects: ['no emoji :)'],
  },
  {
    id: 'markdown-link', name: 'Markdown links', category: 'Text and code', kind: 'find',
    source: '\\[([^[\\]\\n]+)\\]\\(([^()\\s]+)(?:\\s+"([^"\\n]*)")?\\)', flags: 'g',
    description: 'Finds [text](url "title") links. Groups capture the text, the address and the title. Link text with brackets inside it is skipped.',
    matches: ['See [the docs](https://example.com "Docs").', '[a](b)'],
    rejects: ['[no link]', '(just brackets)'],
  },
  {
    id: 'identifier', name: 'Variable name (JavaScript)', category: 'Text and code', kind: 'check',
    source: '^[A-Za-z_$][\\w$]*$', flags: '',
    description: 'An ASCII JavaScript identifier: a letter, _ or $, then letters, digits, _ or $. Reserved words are not excluded.',
    matches: ['userName', '_private', '$el', 'x1'],
    rejects: ['1st', 'user-name', 'has space'],
  },
  {
    id: 'jwt', name: 'JSON Web Token', category: 'Text and code', kind: 'check',
    source: '^[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]*$', flags: '',
    description: 'Three Base64url parts separated by dots (the signature may be empty for unsigned tokens).',
    matches: ['eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln', 'eyJhbGciOiJub25lIn0.e30.'],
    rejects: ['abc.def', 'a.b.c.d', 'ey J.x.y'],
  },
  {
    id: 'base64', name: 'Base64 text', category: 'Text and code', kind: 'check',
    source: '^(?:[A-Za-z0-9+/]{4})+(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$|^[A-Za-z0-9+/]{2}==$|^[A-Za-z0-9+/]{3}=$', flags: '',
    description: 'Standard Base64 with correct padding and no line breaks.',
    matches: ['SGVsbG8=', 'SGk=', 'Zm9vYmFy', 'Zg=='],
    rejects: ['SGVsbG8', 'SGVsbG8==', 'SGV$bG8=', ''],
  },
  {
    id: 'password', name: 'Strong password rule', category: 'Text and code', kind: 'check',
    source: '^(?=[^a-z]*[a-z])(?=[^A-Z]*[A-Z])(?=\\D*\\d)(?=[A-Za-z\\d]*[^A-Za-z\\d]).{12,}$', flags: '',
    description: 'At least 12 characters with a lowercase letter, a capital, a digit and a symbol. Length matters more than these rules; consider just requiring 15 or more characters.',
    matches: ['Correct-Horse-7', 'abcDEF123!@#'],
    rejects: ['short1A!', 'alllowercase123!', 'NoDigitsHere!!', 'NoSymbols12345'],
  },
]

/** The pattern as a JavaScript literal, e.g. /^\d+$/i. */
export function patternLiteral(entry) {
  return `/${entry.source.replace(/(?<!\\)\//g, '\\/')}/${entry.flags.replace('g', '')}`
}

/** The flags to use when testing a pattern on pasted text: "check" patterns test each line. */
export function testFlags(entry) {
  const flags = new Set(entry.flags + 'g')
  if (entry.kind === 'check') flags.add('m')
  return [...'dgimsuvy'].filter(f => flags.has(f)).join('')
}

/** Patterns whose name, description or category contain every word of the query. */
export function searchPatterns(query, list = REGEX_LIBRARY) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return list
  return list.filter(entry => {
    const hay = `${entry.name} ${entry.description} ${entry.category} ${entry.id}`.toLowerCase()
    return words.every(word => hay.includes(word))
  })
}
