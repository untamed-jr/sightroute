import { describe, expect, it, jest } from '@jest/globals';
import type { Camera } from '@sightroute/core';
import {
  buildNoteText,
  cleanComment,
  createOsmNote,
  MAX_COMMENT_LENGTH,
  OsmNoteError,
  OSM_NOTES_URL,
  osmNodeUrl,
  type NoteReport,
} from '../src/report/osmNote';
import { MAX_REPORTS_PER_HOUR, rateLimitStatus, WINDOW_MS } from '../src/report/rateLimit';

type FetchArgs = [input: string, init?: RequestInit];
const missing: NoteReport = {
  kind: 'missing',
  type: 'alpr',
  lat: 40.123456789,
  lon: -105.5,
  facing: 'north',
  comment: '  on the pole\n by the  gas station ',
};
const camera: Camera = { id: 'osm-n987', lat: 41, lon: -100, type: 'speed' };

function ok(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}
function mockFetch(impl: (...a: FetchArgs) => Promise<Response>) {
  return jest.fn(impl);
}

describe('buildNoteText', () => {
  it('describes a missing ALPR with facing, comment, tags and hashtag', () => {
    const text = buildNoteText(missing);
    expect(text).toContain(
      'Sightroute user report: possible ALPR (license plate reader) camera here',
    );
    expect(text).toContain('facing north');
    expect(text).toContain('Comment: on the pole by the gas station');
    expect(text).toContain('Suggested tags: man_made=surveillance, surveillance:type=ALPR');
    expect(text).toContain('#sightroute');
  });

  it('omits facing when unsure and the comment when empty; uses speed and red-light tags', () => {
    const speed = buildNoteText({
      kind: 'missing',
      type: 'speed',
      lat: 1,
      lon: 2,
      facing: 'unsure',
    });
    expect(speed).not.toContain('facing');
    expect(speed).not.toContain('Comment:');
    expect(speed).toContain('highway=speed_camera');
    expect(buildNoteText({ kind: 'missing', type: 'red_light', lat: 1, lon: 2 })).toContain(
      'enforcement=traffic_signals',
    );
  });

  it('links the OSM node for a gone camera', () => {
    const text = buildNoteText({ kind: 'gone', camera, comment: 'removed in May' });
    expect(text).toContain('https://www.openstreetmap.org/node/987');
    expect(text).toContain('may be gone or wrong');
    expect(text).toContain('Comment: removed in May');
    expect(text).toContain('#sightroute');
  });

  it('caps the comment length', () => {
    expect(cleanComment('x'.repeat(1000))).toHaveLength(MAX_COMMENT_LENGTH);
    expect(osmNodeUrl('weird-id')).toBeUndefined();
  });
});

describe('createOsmNote', () => {
  it('posts lat, lon and text anonymously and returns the note link', async () => {
    const fetchImpl = mockFetch(async () => ok({ type: 'Feature', properties: { id: 4242 } }));
    const note = await createOsmNote(missing, { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(note).toEqual({ id: 4242, url: 'https://www.openstreetmap.org/note/4242' });
    const [url, init] = fetchImpl.mock.calls[0] as FetchArgs;
    expect(url).toBe(OSM_NOTES_URL);
    expect(init?.method).toBe('POST');
    const headers = init?.headers as Record<string, string>;
    expect(Object.keys(headers).map((h) => h.toLowerCase())).not.toContain('authorization');
    expect(init?.credentials).toBe('omit');
    const params = new URLSearchParams(String(init?.body));
    expect(params.get('lat')).toBe('40.123457');
    expect(params.get('lon')).toBe('-105.500000');
    expect(params.get('text')).toBe(buildNoteText(missing));
  });

  it('pins a gone-camera note at the camera', async () => {
    const fetchImpl = mockFetch(async () => ok({ properties: { id: 1 } }));
    await createOsmNote(
      { kind: 'gone', camera },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    const params = new URLSearchParams(String((fetchImpl.mock.calls[0] as FetchArgs)[1]?.body));
    expect(params.get('lat')).toBe('41.000000');
    expect(params.get('lon')).toBe('-100.000000');
  });

  const cases: Array<[string, () => Promise<Response>, string]> = [
    ['429', async () => new Response('', { status: 429 }), 'rate_limited'],
    ['503', async () => new Response('', { status: 503 }), 'server'],
    ['400', async () => new Response('bad', { status: 400 }), 'rejected'],
    ['no id', async () => ok({ properties: {} }), 'bad_response'],
    ['not json', async () => new Response('<html>', { status: 200 }), 'bad_response'],
    [
      'offline',
      async () => {
        throw new TypeError('Network request failed');
      },
      'network',
    ],
  ];
  it.each(cases)('maps %s to an OsmNoteError kind', async (_name, impl, kind) => {
    const promise = createOsmNote(missing, {
      fetchImpl: mockFetch(impl) as unknown as typeof fetch,
    });
    await expect(promise).rejects.toBeInstanceOf(OsmNoteError);
    await expect(promise).rejects.toMatchObject({ kind });
  });

  it('aborts and reports a network error on timeout', async () => {
    const fetchImpl = mockFetch(
      (_u, init) =>
        new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener('abort', () => rej(new Error('aborted')));
        }),
    );
    await expect(
      createOsmNote(missing, { fetchImpl: fetchImpl as unknown as typeof fetch, timeoutMs: 10 }),
    ).rejects.toMatchObject({ kind: 'network' });
  });
});

describe('rateLimitStatus', () => {
  const now = 10 * WINDOW_MS;
  it('allows up to 5 per rolling hour, then says when to retry', () => {
    expect(rateLimitStatus([], now)).toEqual({ allowed: true, remaining: MAX_REPORTS_PER_HOUR });
    const five = [1, 2, 3, 4, 5].map((m) => now - m * 60_000);
    const blocked = rateLimitStatus(five, now);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAt).toBe(now - 5 * 60_000 + WINDOW_MS);
    expect(rateLimitStatus(five, now + WINDOW_MS - 4 * 60_000).allowed).toBe(true);
  });
  it('ignores sends older than an hour', () => {
    expect(rateLimitStatus([now - WINDOW_MS - 1, now - WINDOW_MS], now).remaining).toBe(5);
  });
});
