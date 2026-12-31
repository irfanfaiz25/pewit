import { describe, expect, it } from 'vitest';
import { looksSecret } from './looksSecret';

/** What is a password in each text; `null` for one that is harmless. */
const TEXTS: readonly [string, string | null][] = [
  ['password: hunter2', 'hunter2'],
  ['Password = Kopi-Senja-42', 'Kopi-Senja-42'],
  ['kata sandi: rahasiaku99', 'rahasiaku99'],
  ['Sandi wifi: kucinghitam', 'kucinghitam'],
  ['Wifi password: "tamu2026"', 'tamu2026'],
  ['- pass: Qwerty!9', 'Qwerty!9'],
  ['pwd: admin', 'admin'],
  ['**Password:** correcthorse', 'correcthorse'],
  ['PIN: 482913', '482913'],
  ['pin ATM: abaikan\npin: 1234', '1234'],
  ['passcode: 0042', '0042'],
  ['token: 9f8a7b6c5d4e', '9f8a7b6c5d4e'],
  ['API key: AbC123xyz789', 'AbC123xyz789'],
  ['api_key=live98765abc', 'live98765abc'],
  ['client secret: x7Yp-22Qz', 'x7Yp-22Qz'],
  ['kunci api: k3y-untuk-tes', 'k3y-untuk-tes'],
  ['access key: Zx81Spectrum', 'Zx81Spectrum'],
  ['secret: s3cr3tValue', 's3cr3tValue'],
  ['Server A\nuser: budi\npassword: Rumah#7', 'Rumah#7'],
  ['password admin: Admin@2026 (ganti tiap bulan)', 'Admin@2026'],
  ['kata sandi email: Mawar2024!', 'Mawar2024!'],
  ['pakai sk-abcdEFGH1234567890ijkl ya', 'sk-abcdEFGH1234567890ijkl'],
  ['stripe sk_test_51Habcdefghijk', 'sk_test_51Habcdefghijk'],
  ['ghp_abcdefghijklmnopqrstuvwxyz0123', 'ghp_abcdefghijklmnopqrstuvwxyz0123'],
  ['glpat-abcdefghij1234567890', 'glpat-abcdefghij1234567890'],
  ['bot: xoxb-1234567890-abcdef', 'xoxb-1234567890-abcdef'],
  ['AKIAIOSFODNN7EXAMPLE', 'AKIAIOSFODNN7EXAMPLE'],
  ['maps AIzaSyA1234567890abcdefghijklmnopqrstu', 'AIzaSyA1234567890abcdefghijklmnopqrstu'],
  [
    'jwt eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.SflKxwRJSMeKKF2QT4',
    'eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.SflKxwRJSMeKKF2QT4',
  ],
  [
    'key\n-----BEGIN PRIVATE KEY-----\nabc\ndef\n-----END PRIVATE KEY-----',
    '-----BEGIN PRIVATE KEY-----\nabc\ndef\n-----END PRIVATE KEY-----',
  ],
  ['Beli susu dan telur', null],
  ['Remember to change the password', null],
  ['Password: ask Budi', null],
  ['password: lihat di 1Password', null],
  ['Kata sandi: lupa', null],
  ['password: required', null],
  ['Password baru harus dikirim besok', null],
  ['PIN: 4 digit', null],
  ['pin the map to the wall', null],
  ['Pin: Jakarta', null],
  ['Token: 500 ribu untuk listrik', null],
  ['token: habis', null],
  ['Token usage: 12000 this week', null],
  ['Secret: tell nobody about the party', null],
  ['Secret Santa: Rina', null],
  ['api key: minta ke tim infra', null],
  ['API key docs: https://docs.example.com/keys2', null],
  ['token: https://example.com/a1b2c3', null],
  ['Call 0812-3456-7890', null],
  ['Meeting id: 882 1234 5678', null],
  ['order ABC123XYZ sudah dikirim', null],
  ['pass the salt: please', null],
  ['Compass: north', null],
  ['password: {{secret:zz}}', null],
  ['password: ••••••', null],
  ['password: [secret]', null],
  ['Rapat jam 10: bahas token desain', null],
  ['sk-ii habis, beli lagi', null],
  ['commit 4de42cf feat(notes)', null],
  ['Passport: A1234567', null],
];

describe('looksSecret', () => {
  it('has 60 texts, half of them harmless', () => {
    expect(TEXTS).toHaveLength(60);
    expect(TEXTS.filter(([, secret]) => secret === null)).toHaveLength(30);
  });

  it.each(TEXTS)('%j', (text, secret) => {
    expect(looksSecret(text)).toEqual(secret === null ? [] : [secret]);
  });

  it('finds each once, the longest first', () => {
    expect(looksSecret('password: abc123\npwd: abc12345\npass: abc123')).toEqual([
      'abc12345',
      'abc123',
    ]);
  });
});
