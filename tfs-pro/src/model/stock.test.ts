import { describe, expect, it } from 'vitest';
import { libraryMatches, parseDuration, parseResults, pickFile, searchUrl, stockError, stockFileName } from './stock';
import { elError, genFileName, musicRequest, parseAudd, parseVoices, sfxRequest, ttsRequest } from './voice';

// Answers shaped like the services' documented responses (trimmed).
const pexelsVideos = {
  videos: [{
    id: 1093662, width: 1080, height: 1920, duration: 12, url: 'https://www.pexels.com/video/man-pouring-chai-1093662/', image: 'https://images.pexels.com/videos/1093662/p.jpg',
    user: { name: 'Ravi' },
    video_files: [
      { id: 1, quality: 'hd', file_type: 'video/mp4', width: 720, height: 1280, link: 'https://videos.pexels.com/video-files/1093662/720.mp4' },
      { id: 2, quality: 'uhd', file_type: 'video/mp4', width: 2160, height: 3840, link: 'https://videos.pexels.com/video-files/1093662/4k.mp4' },
      { id: 3, quality: 'hd', file_type: 'video/mp4', width: 1080, height: 1920, link: 'https://videos.pexels.com/video-files/1093662/1080.mp4' },
    ],
  }, {
    id: 5, width: 1920, height: 1080, duration: 8, url: 'https://www.pexels.com/video/city-5/', image: 'x.jpg', user: { name: 'A' },
    video_files: [{ id: 9, file_type: 'video/mp4', width: 1920, height: 1080, link: 'https://videos.pexels.com/video-files/5/1080.mp4' }],
  }],
};
const pixabayVideos = {
  hits: [{
    id: 125, pageURL: 'https://pixabay.com/videos/id-125/', tags: 'tea, chai, cup', duration: 20, user: 'Coverr',
    videos: {
      large: { url: 'https://cdn.pixabay.com/video/125/large.mp4', width: 1920, height: 1080, thumbnail: 'https://cdn.pixabay.com/video/125/large.jpg' },
      medium: { url: 'https://cdn.pixabay.com/video/125/medium.mp4', width: 1280, height: 720, thumbnail: 'https://cdn.pixabay.com/video/125/medium.jpg' },
      small: { url: 'https://cdn.pixabay.com/video/125/small.mp4', width: 960, height: 540, thumbnail: '' },
      tiny: { url: 'https://cdn.pixabay.com/video/125/tiny.mp4', width: 640, height: 360, thumbnail: '' },
    },
  }],
};
const freepikPhotos = {
  data: [{ id: 15667327, title: 'Cup of masala chai', url: 'https://www.freepik.com/free-photo/chai_15667327.htm', image: { type: 'photo', orientation: 'vertical', source: { url: 'https://img.freepik.com/x.jpg', size: '626x939' } }, author: { name: 'freepik' } }],
};

describe('stock search', () => {
  it('reads Pexels videos and keeps only portrait ones for a 9:16 project', () => {
    const items = parseResults('pexels', 'video', pexelsVideos, 'portrait');
    expect(items).toHaveLength(1);
    const it0 = items[0];
    expect(it0.title).toBe('man pouring chai');
    expect(it0.author).toBe('Ravi');
    expect(it0.preview).toContain('720.mp4');
    // 1080x1920 frame: the 1080p file covers it, so no 4K download.
    expect(pickFile(it0, 1080, 1920)!.url).toContain('1080.mp4');
    // A 4K frame needs the 4K file; a tiny frame takes the smallest that covers it.
    expect(pickFile(it0, 2160, 3840)!.url).toContain('4k.mp4');
    expect(pickFile(it0, 540, 960)!.url).toContain('720.mp4');
    expect(stockFileName(it0, pickFile(it0, 1080, 1920)!.url)).toBe('pexels-1093662-man-pouring-chai.mp4');
  });

  it('reads Pixabay videos (largest file first, biggest when none covers the frame)', () => {
    const [v] = parseResults('pixabay', 'video', pixabayVideos, 'any');
    expect(v.thumb).toContain('medium.jpg');
    expect(v.duration).toBe(20);
    expect(pickFile(v, 1080, 1920)!.url).toContain('large.mp4');
    expect(pickFile(v, 1280, 720)!.url).toContain('medium.mp4');
    expect(parseResults('pixabay', 'video', pixabayVideos, 'portrait')).toHaveLength(0);
  });

  it('reads Freepik (paid, the download link is asked for later)', () => {
    const [p] = parseResults('freepik', 'image', freepikPhotos, 'portrait');
    expect(p.paid).toBe(true);
    expect(p.files).toHaveLength(0);
    expect([p.w, p.h]).toEqual([626, 939]);
  });

  it('builds search addresses with the key in the right place', () => {
    const px = searchUrl('pexels', 'video', 'chai pour', 'portrait', 'K1');
    expect(px.url).toBe('https://api.pexels.com/videos/search?query=chai%20pour&per_page=24&page=1&orientation=portrait');
    expect(px.headers).toEqual([['Authorization', 'K1']]);
    const pb = searchUrl('pixabay', 'image', 'chai', 'portrait', 'K2', 2);
    expect(pb.url).toContain('key=K2');
    expect(pb.url).toContain('orientation=vertical');
    expect(pb.url).toContain('page=2');
    const fp = searchUrl('freepik', 'image', 'chai', 'any', 'K3');
    expect(fp.headers[0]).toEqual(['x-freepik-api-key', 'K3']);
    expect(stockError('pexels', 401, '')).toContain('key galat');
  });

  it('finds TFS library files by name and folder', () => {
    const root = '/B-roll';
    const files = ['/B-roll/Food/Chai/pour 01.mp4', '/B-roll/Food/samosa.mp4', '/B-roll/Office/typing.mov', '/B-roll/chai-close.mp4'];
    expect(libraryMatches(files, root, 'chai').sort()).toEqual(['/B-roll/Food/Chai/pour 01.mp4', '/B-roll/chai-close.mp4']);
    expect(libraryMatches(files, root, 'food pour')).toEqual(['/B-roll/Food/Chai/pour 01.mp4']);
    expect(libraryMatches(files, root, 'typ')).toEqual(['/B-roll/Office/typing.mov']);
    expect(libraryMatches(files, root, 'bike')).toEqual([]);
    expect(parseDuration('00:01:05')).toBe(65);
  });
});

describe('voice, sfx, music, song finder', () => {
  it('lists voices with clones first', () => {
    const v = parseVoices({ voices: [
      { voice_id: 'a', name: 'Rachel', category: 'premade', labels: { gender: 'female', accent: 'american' }, preview_url: 'p.mp3' },
      { voice_id: 'b', name: 'Shubham VO', category: 'cloned', labels: {} },
    ] });
    expect(v.map((x) => x.id)).toEqual(['b', 'a']);
    expect(v[1].meta).toBe('female · american');
  });

  it('builds ElevenLabs requests', () => {
    const t = ttsRequest('Namaste', { voice: 'v1', model: 'eleven_multilingual_v2', stability: 0.5, similarity: 0.75, speed: 1 });
    expect(t.url).toBe('https://api.elevenlabs.io/v1/text-to-speech/v1?output_format=mp3_44100_128');
    expect(t.body).toEqual({ text: 'Namaste', model_id: 'eleven_multilingual_v2', voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: 1 } });
    expect(sfxRequest('whoosh', 40).body).toEqual({ text: 'whoosh', duration_seconds: 30 });
    expect(musicRequest('dhol', 30, true).body).toEqual({ prompt: 'dhol', music_length_ms: 30000, force_instrumental: true });
    expect(genFileName('vo', 'Namaste doston! Aaj…')).toMatch(/^vo-namaste-doston-aaj-[a-z0-9]+\.mp3$/);
    expect(elError(401, '')).toContain('key galat');
    expect(elError(400, JSON.stringify({ detail: { status: 'quota_exceeded', message: 'You have 10 credits left' } }))).toContain('credits');
  });

  it('reads AudD answers', () => {
    const song = parseAudd({ status: 'success', result: { artist: 'Arijit Singh', title: 'Kesariya', album: 'Brahmastra', release_date: '2022-07-17', label: 'Sony Music', timecode: '00:42', song_link: 'https://lis.tn/x', spotify: { external_urls: { spotify: 'https://open.spotify.com/track/1' } } } });
    expect(song!.title).toBe('Kesariya');
    expect(song!.links.map((l) => l.name)).toEqual(['Spotify', 'Sab jagah']);
    expect(parseAudd({ status: 'success', result: null })).toBeNull();
    expect(() => parseAudd({ status: 'error', error: { error_code: 900, error_message: 'bad token' } })).toThrow(/token/);
  });
});
