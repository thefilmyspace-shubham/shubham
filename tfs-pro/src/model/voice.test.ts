import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { acrSignature, acrStringToSign, parseAcr, parseAcrCreds } from './voice';

describe('humming search (ACRCloud)', () => {
  it('reads the saved setting and only accepts ACRCloud hosts', () => {
    expect(parseAcrCreds('https://identify-ap-southeast-1.acrcloud.com/ | abc | s3cret')).toEqual({ host: 'identify-ap-southeast-1.acrcloud.com', key: 'abc', secret: 's3cret' });
    expect(parseAcrCreds('evil.com|a|b')).toBeNull();
    expect(parseAcrCreds('identify-eu-west-1.acrcloud.com|a')).toBeNull();
  });
  it('signs like ACRCloud asks (HMAC-SHA1, base64)', async () => {
    const text = acrStringToSign('key1', 1700000000);
    expect(text).toBe('POST\n/v1/identify\nkey1\naudio\n1\n1700000000');
    expect(await acrSignature('sec', text)).toBe(createHmac('sha1', 'sec').update(text).digest('base64'));
  });
  it('turns the answer into songs, best first, and no result into []', () => {
    expect(parseAcr({ status: { code: 1001, msg: 'No result' } })).toEqual([]);
    expect(() => parseAcr({ status: { code: 3001, msg: 'Missing/Invalid Access Key' } })).toThrow(/key/);
    const got = parseAcr({
      status: { code: 0 },
      metadata: {
        humming: [
          { title: 'Tum Hi Ho', artists: [{ name: 'Arijit Singh' }], score: 0.62, album: { name: 'Aashiqui 2' }, external_metadata: { youtube: { vid: 'abc' } } },
          { title: 'Kesariya', artists: [{ name: 'Arijit Singh' }], score: 0.81 },
          { title: 'Kesariya', artists: [{ name: 'Arijit Singh' }], score: 0.5 },
        ],
      },
    });
    expect(got.map((g) => g.title)).toEqual(['Kesariya', 'Tum Hi Ho']);
    expect(got[0].score).toBe(81);
    expect(got[1].links[0].url).toContain('abc');
  });
});
