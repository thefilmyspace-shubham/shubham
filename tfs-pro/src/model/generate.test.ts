import { describe, expect, it } from 'vitest';
import { checkpoints, comfyOutputs, comfyViewUrl, defaultWorkflow, fillWorkflow, freepikTask, genSize, isApiWorkflow, mysticRequest, Workflow } from './generate';

describe('generate', () => {
  it('fills the default workflow: prompt, negative, seed, size', () => {
    const wf = fillWorkflow(defaultWorkflow('sdxl.safetensors'), { prompt: 'chai stall at night, cinematic', negative: 'cartoon', seed: 42, ...genSize('9:16') });
    expect(wf['6'].inputs.text).toBe('chai stall at night, cinematic');
    expect(wf['7'].inputs.text).toBe('cartoon');
    expect(wf['3'].inputs.seed).toBe(42);
    expect([wf['5'].inputs.width, wf['5'].inputs.height]).toEqual([768, 1344]);
    expect(isApiWorkflow(wf)).toBe(true);
    expect(isApiWorkflow({ nodes: [], links: [] })).toBe(false); // the UI format, not API
  });

  it('finds the prompt through a ControlNet node in a user workflow', () => {
    const user: Workflow = {
      '10': { class_type: 'CLIPTextEncode', inputs: { text: 'old negative', clip: ['1', 1] } },
      '11': { class_type: 'CLIPTextEncode', inputs: { text: 'old prompt', clip: ['1', 1] } },
      '12': { class_type: 'ControlNetApply', inputs: { conditioning: ['11', 0], control_net: ['2', 0], image: ['3', 0], strength: 1 } },
      '13': { class_type: 'KSamplerAdvanced', inputs: { noise_seed: 1, positive: ['12', 0], negative: ['10', 0] } },
      '14': { class_type: 'EmptySD3LatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
    };
    const wf = fillWorkflow(user, { prompt: 'new', seed: 7, width: 1344, height: 768 });
    expect(wf['11'].inputs.text).toBe('new');
    expect(wf['10'].inputs.text).toBe('old negative'); // empty negative leaves it
    expect(wf['13'].inputs.noise_seed).toBe(7);
    expect(wf['14'].inputs.width).toBe(1344);
    expect(user['11'].inputs.text).toBe('old prompt'); // the original is not changed
    expect(() => fillWorkflow({ '1': { class_type: 'LoadImage', inputs: {} } }, { prompt: 'x', seed: 1, width: 1, height: 1 })).toThrow(/prompt/);
  });

  it('reads ComfyUI history: images, videos, errors', () => {
    const hist = { p1: { status: { status_str: 'success', completed: true }, outputs: { '9': { images: [{ filename: 'TFS_00001_.png', subfolder: '', type: 'output' }] }, '20': { gifs: [{ filename: 'clip.mp4', subfolder: 'vid', type: 'output' }] }, '30': { images: [{ filename: 'p.png', subfolder: '', type: 'temp' }] } } } };
    const r = comfyOutputs(hist, 'p1');
    expect(r.done).toBe(true);
    expect(r.files.map((f) => f.filename)).toEqual(['TFS_00001_.png', 'clip.mp4']);
    expect(comfyViewUrl('http://127.0.0.1:8188/', r.files[1])).toBe('http://127.0.0.1:8188/view?filename=clip.mp4&subfolder=vid&type=output');
    expect(comfyOutputs({}, 'p1').done).toBe(false);
    const bad = comfyOutputs({ p1: { status: { status_str: 'error', messages: [['execution_error', { exception_message: 'Out of memory' }]] } } }, 'p1');
    expect(bad.error).toBe('Out of memory');
    expect(checkpoints({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [['a.safetensors', 'b.ckpt']] } } } })).toEqual(['a.safetensors', 'b.ckpt']);
  });

  it('builds Freepik AI requests and reads tasks', () => {
    expect(mysticRequest('x', '9:16').body).toEqual({ prompt: 'x', aspect_ratio: 'social_story_9_16', resolution: '2k' });
    expect(freepikTask({ data: { task_id: 't1', status: 'IN_PROGRESS', generated: [] } })).toEqual({ id: 't1', status: 'IN_PROGRESS', urls: [] });
    expect(freepikTask({ data: { task_id: 't1', status: 'COMPLETED', generated: ['https://cdn.freepik.com/a.png'] } }).urls).toEqual(['https://cdn.freepik.com/a.png']);
  });
});

describe('Higgsfield', () => {
  it('builds the auth header and request', async () => {
    const { higgsAuth, higgsRequest, higgsModel } = await import('./generate');
    expect(higgsAuth('abc:xyz')).toBe('Key abc:xyz');
    expect(higgsAuth(' abc | xyz ')).toBe('Key abc:xyz');
    expect(higgsAuth('abc xyz')).toBe('Key abc:xyz');
    expect(() => higgsAuth('onlyone')).toThrow();
    expect(higgsRequest('bytedance/seedream/v4/text-to-image', 'chai', '9:16')).toEqual({
      url: 'https://platform.higgsfield.ai/bytedance/seedream/v4/text-to-image',
      body: { prompt: 'chai', aspect_ratio: '9:16' },
    });
    expect(higgsModel('https://platform.higgsfield.ai/a/b/')).toBe('a/b');
    expect(() => higgsModel('../requests')).toThrow();
    expect(() => higgsModel('a/../b')).toThrow();
    expect(() => higgsModel('a?x=1')).toThrow();
  });

  it('reads answers of different shapes', async () => {
    const { higgsAnswer } = await import('./generate');
    const q = higgsAnswer({ status: 'queued', request_id: 'r1', status_url: 'https://platform.higgsfield.ai/requests/r1/status' });
    expect(q).toMatchObject({ id: 'r1', status: 'queued', urls: [] });
    expect(q.statusUrl).toBe('https://platform.higgsfield.ai/requests/r1/status');
    // A status link to another host is not followed.
    expect(higgsAnswer({ request_id: 'r2', status_url: 'https://evil.example/x' }).statusUrl).toBe('https://platform.higgsfield.ai/requests/r2/status');
    expect(higgsAnswer({ status: 'in_progress' }).status).toBe('running');
    expect(higgsAnswer({ status: 'Completed', images: [{ url: 'https://cdn.x/a.png' }, { url: 'https://cdn.x/b.png' }] }).urls).toEqual(['https://cdn.x/a.png', 'https://cdn.x/b.png']);
    expect(higgsAnswer({ status: 'completed', video: { url: 'https://cdn.x/v.mp4', thumbnail: 'https://cdn.x/t.jpg' } }).urls).toEqual(['https://cdn.x/v.mp4']);
    expect(higgsAnswer({ status: 'nsfw' })).toMatchObject({ status: 'failed', error: 'NSFW: Higgsfield ne mana kar diya' });
  });
});
