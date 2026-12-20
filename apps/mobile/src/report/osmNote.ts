import type { Camera, CameraType } from '@sightroute/core';

/** OpenStreetMap's notes API. Anonymous notes need no account or key. */
export const OSM_NOTES_URL = 'https://api.openstreetmap.org/api/0.6/notes.json';
export const OSM_NOTE_PAGE = 'https://www.openstreetmap.org/note/';
/** A note's text may be up to 10,000 characters on OSM; ours stays far below that. */
export const MAX_COMMENT_LENGTH = 280;
export const REQUEST_TIMEOUT_MS = 15_000;

export type FacingChoice = 'north' | 'east' | 'south' | 'west' | 'unsure';

export const FACING_DEGREES: Record<Exclude<FacingChoice, 'unsure'>, number> = {
  north: 0,
  east: 90,
  south: 180,
  west: 270,
};

/** Tags the nightly camera-data build queries (tools/camera-data/src/overpass.ts). */
export const SUGGESTED_TAGS: Record<CameraType, string> = {
  alpr: 'man_made=surveillance, surveillance:type=ALPR',
  speed: 'highway=speed_camera',
  red_light: 'enforcement=traffic_signals',
};

const TYPE_NAME: Record<CameraType, string> = {
  alpr: 'ALPR (license plate reader) camera',
  speed: 'speed camera',
  red_light: 'red-light camera',
};

export type NoteReport =
  | {
      kind: 'missing';
      type: CameraType;
      lat: number;
      lon: number;
      facing?: FacingChoice;
      comment?: string;
    }
  | { kind: 'gone'; camera: Camera; comment?: string };

/** Collapses whitespace and trims to the comment limit, so a note stays short and one line. */
export function cleanComment(raw: string | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_COMMENT_LENGTH);
}

/** The OSM node page for a Sightroute camera id such as `osm-n123`, if it came from a node. */
export function osmNodeUrl(cameraId: string): string | undefined {
  const match = /^osm-n(\d+)$/.exec(cameraId);
  return match ? `https://www.openstreetmap.org/node/${match[1]}` : undefined;
}

/** Plain, mapper-friendly note text. Contains no user identifier of any kind. */
export function buildNoteText(report: NoteReport): string {
  const comment = cleanComment(report.comment);
  const lines: string[] = [];
  if (report.kind === 'missing') {
    const facing =
      report.facing && report.facing !== 'unsure'
        ? `, facing ${report.facing} (direction=${FACING_DEGREES[report.facing]})`
        : '';
    lines.push(`Sightroute user report: possible ${TYPE_NAME[report.type]} here${facing}.`);
    if (comment) lines.push(`Comment: ${comment}`);
    lines.push(`Suggested tags: ${SUGGESTED_TAGS[report.type]}`);
    lines.push('Please verify on the ground or with imagery before adding. #sightroute');
  } else {
    const { camera } = report;
    const node = osmNodeUrl(camera.id);
    lines.push(
      `Sightroute user report: the ${TYPE_NAME[camera.type]} mapped ${
        node ? `at ${node}` : 'at this spot'
      } may be gone or wrong.`,
    );
    if (comment) lines.push(`Comment: ${comment}`);
    lines.push('Please check it and remove or fix the node if needed. #sightroute');
  }
  return lines.join('\n');
}

/** Where the note is pinned: the tapped spot, or the camera it is about. */
export function noteLocation(report: NoteReport): { lat: number; lon: number } {
  return report.kind === 'missing'
    ? { lat: report.lat, lon: report.lon }
    : { lat: report.camera.lat, lon: report.camera.lon };
}

export type OsmNoteErrorKind =
  | 'network' // no connection, or no answer in time
  | 'rate_limited' // OpenStreetMap answered 429
  | 'rejected' // other 4xx: OSM refused the note
  | 'server' // 5xx
  | 'bad_response'; // 2xx without a note id

export class OsmNoteError extends Error {
  readonly kind: OsmNoteErrorKind;
  constructor(kind: OsmNoteErrorKind, message: string) {
    super(message);
    this.name = 'OsmNoteError';
    this.kind = kind;
  }
}

export interface CreatedNote {
  id: number;
  url: string;
}

export interface CreateNoteOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function toFixed6(n: number): string {
  return n.toFixed(6);
}

/**
 * Posts an anonymous note: `POST /api/0.6/notes.json` with `lat`, `lon` and `text` as a form
 * body. No credentials, cookies or custom headers are sent. The response is a GeoJSON Feature
 * whose `properties.id` is the note id.
 */
export async function createOsmNote(
  report: NoteReport,
  options: CreateNoteOptions = {},
): Promise<CreatedNote> {
  const { fetchImpl = fetch, timeoutMs = REQUEST_TIMEOUT_MS } = options;
  const { lat, lon } = noteLocation(report);
  const body = new URLSearchParams({
    lat: toFixed6(lat),
    lon: toFixed6(lon),
    text: buildNoteText(report),
  }).toString();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetchImpl(OSM_NOTES_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body,
      credentials: 'omit',
      signal: controller.signal,
    });
  } catch {
    throw new OsmNoteError('network', 'Could not reach OpenStreetMap');
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 429) throw new OsmNoteError('rate_limited', 'OpenStreetMap is busy');
  if (response.status >= 500)
    throw new OsmNoteError('server', `OpenStreetMap error ${response.status}`);
  if (!response.ok)
    throw new OsmNoteError('rejected', `OpenStreetMap refused (${response.status})`);

  let id: unknown;
  try {
    const json = (await response.json()) as { properties?: { id?: unknown } };
    id = json?.properties?.id;
  } catch {
    id = undefined;
  }
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) {
    throw new OsmNoteError('bad_response', 'OpenStreetMap sent no note id');
  }
  return { id, url: `${OSM_NOTE_PAGE}${id}` };
}
