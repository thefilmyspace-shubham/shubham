import { describe, expect, it } from 'vitest';
import { kindOf, needsProxy } from './platform';

describe('needsProxy', () => {
  const base = { has_video: true, width: 1920, height: 1080, codec: 'h264', pix_fmt: 'yuv420p' };
  it('plays plain 1080p H.264 directly', () => {
    expect(needsProxy(base)).toBe(false);
    expect(needsProxy({ ...base, pix_fmt: 'yuvj420p' })).toBe(false);
  });
  it('proxies DJI HEVC, 10-bit, ProRes and 4K', () => {
    expect(needsProxy({ ...base, codec: 'hevc', pix_fmt: 'yuv420p10le', width: 3840, height: 2160 })).toBe(true);
    expect(needsProxy({ ...base, pix_fmt: 'yuv420p10le' })).toBe(true);
    expect(needsProxy({ ...base, codec: 'prores' })).toBe(true);
    expect(needsProxy({ ...base, width: 2160, height: 3840 })).toBe(true);
  });
  it('never proxies audio or images', () => {
    expect(needsProxy({ has_video: false, codec: 'mp3' })).toBe(false);
  });
  it('knows DJI and camera file types', () => {
    expect(kindOf('DJI_20260420092537_0571_D.MP4')).toBe('video');
    expect(kindOf('A001.MOV')).toBe('video');
  });
});
