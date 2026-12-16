const { monthRange, addMonthsClamped, recurrenceDate, computeStreak, shiftMonth, isValidIsoDate } = require('../../src/utils/dates');
const { budgetPercent, budgetStatus, round2 } = require('../../src/utils/money');
const { csvCell, toCsv } = require('../../src/utils/csv');
const { parseDuration } = require('../../src/utils/duration');
const { money } = require('../../src/validators/common');
const { password } = require('../../src/validators/auth');
const { sniffImage } = require('../../src/services/transactionService');
const { signAccessToken, verifyAccessToken, hashRefreshToken, generateRefreshToken } = require('../../src/utils/tokens');

describe('U: dates', () => {
  test('U01 monthRange handles December → January', () => {
    expect(monthRange('2026-12')).toEqual({ start: '2026-12-01', next: '2027-01-01' });
  });
  test('U02 addMonthsClamped keeps month-end anchoring (Jan 31 → Feb 28 → Mar 31)', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClamped('2026-01-31', 2)).toBe('2026-03-31');
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29');
  });
  test('U03 weekly recurrence adds 7 days per run', () => {
    expect(recurrenceDate('2026-12-01', 'weekly', 2)).toBe('2026-12-15');
  });
  test('U04 streak counts back from today, or from yesterday if nothing today', () => {
    expect(computeStreak(['2026-12-15', '2026-12-14', '2026-12-13', '2026-12-10'], '2026-12-15')).toBe(3);
    expect(computeStreak(['2026-12-14', '2026-12-13'], '2026-12-15')).toBe(2);
    expect(computeStreak(['2026-12-12'], '2026-12-15')).toBe(0);
  });
  test('U05 shiftMonth and date validation', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('2026-02-28')).toBe(true);
  });
});

describe('U: money', () => {
  test('U06 budget percentage and status thresholds (80% amber, 100% red)', () => {
    expect(budgetPercent(800, 1000)).toBe(80);
    expect(budgetStatus(79.9)).toBe('ok');
    expect(budgetStatus(80)).toBe('warning');
    expect(budgetStatus(100)).toBe('over');
    expect(budgetPercent(5, 0)).toBe(0);
  });
  test('U07 round2 avoids float drift (0.1 + 0.2)', () => {
    expect(round2(0.1 + 0.2)).toBe(0.3);
  });
  test('U08 money schema: accepts 45000.5, rejects negative, zero, 3 decimals, text', () => {
    expect(money.safeParse(45000.5).success).toBe(true);
    expect(money.safeParse('12.34').data).toBe('12.34');
    for (const bad of [-5, 0, '1.234', 'abc', '1e5', '']) expect(money.safeParse(bad).success).toBe(false);
  });
  test('U09 password policy: 8+ chars with a letter and a number', () => {
    expect(password.safeParse('S3cure!pass').success).toBe(true);
    for (const bad of ['short1', 'allletters', '12345678', 'a1'.repeat(40)]) expect(password.safeParse(bad).success).toBe(false);
  });
});

describe('U: csv, durations, files, tokens', () => {
  test('U10 CSV escapes quotes/commas and neutralises formula injection', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=HYPERLINK("x")', { text: true })).toBe(`"'=HYPERLINK(""x"")"`);
    expect(toCsv([{ a: 1 }], [{ key: 'a', header: 'A' }])).toBe('A\r\n1\r\n');
  });
  test('U11 parseDuration', () => {
    expect(parseDuration('15m')).toBe(900000);
    expect(parseDuration('7d')).toBe(604800000);
    expect(() => parseDuration('soon')).toThrow();
  });
  test('U12 image sniffing uses magic bytes, not the file name', () => {
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImage(Buffer.from('89504e470d0a1a0a0000', 'hex'))).toBe('image/png');
    expect(sniffImage(Buffer.from('<script>alert(1)</script>'))).toBeNull();
  });
  test('U13 JWT helper signs/verifies and rejects tampering', () => {
    const t = signAccessToken(42);
    expect(verifyAccessToken(t).sub).toBe('42');
    const [h, p, s] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), sub: '1' })).toString('base64url');
    expect(() => verifyAccessToken(`${h}.${forged}.${s}`)).toThrow();
  });
  test('U14 refresh tokens are random and stored as 64-char hashes', () => {
    const a = generateRefreshToken();
    expect(a).not.toBe(generateRefreshToken());
    expect(hashRefreshToken(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});
