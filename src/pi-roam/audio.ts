/**
 * The pi-roam audio engine (AC7): a provider's two media calls — a
 * transcription and a speech — parametric in everything that makes them one
 * provider's own.
 *
 * The engine is machinery: the endpoint paths, the model names, the voice
 * catalog, the accepted speech formats, the byte cap and the attribution
 * headers all arrive injected, so the connector carries no catalog of its own
 * and a second provider reuses the module with its data. The server half calls
 * the endpoints; the worker half (`./audio-tools.ts`) is the two code-mode
 * tools built over the same configuration.
 *
 * No host specifier is resolved at evaluation: the types the module reads are
 * structural, so importing it in a host-free tree resolves nothing and
 * `./pi-roam` keeps the u03 lazy-host shield.
 */

/** The HTTP request shapes the engine reads, declared structurally. */
type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** One provider's audio configuration: the only provider-shaped input. */
export interface AudioEngineConfig {
  /** The provider's name as every refusal names it. */
  readonly providerName: string;
  /** The API base the two calls ride (already validated by the caller). */
  readonly basePath: string;
  /** The transcription endpoint path, e.g. `/audio/transcriptions`. */
  readonly transcribePath: string;
  /** The speech endpoint path, e.g. `/audio/speech`. */
  readonly speechPath: string;
  /** The transcription model the endpoint takes. */
  readonly transcriptionModel: string;
  /** The speech model the endpoint takes. */
  readonly speechModel: string;
  /** The voices the provider lists, by language. */
  readonly voices: Readonly<Record<string, readonly string[]>>;
  /** The speech containers the endpoint answers. */
  readonly formats: readonly SpeechFormat[];
  /** The largest audio upload the endpoints accept, in bytes. */
  readonly maxBytes: number;
  /** The attribution headers, when the provider declares any. */
  readonly attribution?: Record<string, string>;
}

/** The speech endpoint's accepted formats. */
export type SpeechFormat = "mp3" | "wav" | "flac" | "aac" | "pcm" | "opus";

/** The largest audio upload any provider's transcription endpoint takes (25 MiB). */
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

/** The speech speed range the endpoints accept. */
export const SPEECH_SPEED_MIN = 0.25;
export const SPEECH_SPEED_MAX = 4.0;

/** The transcription's default abort: a long clip needs a long call. */
export const AUDIO_TIMEOUT_MS = 120_000;

/** The per-format extension of a spoken file. */
const FORMAT_EXTENSIONS: Readonly<Record<SpeechFormat, string>> = {
  mp3: ".mp3",
  wav: ".wav",
  flac: ".flac",
  aac: ".aac",
  pcm: ".raw",
  opus: ".opus",
};

/** Whether `voice` is one the injected catalog lists under any language. */
export function knownVoice(config: AudioEngineConfig, voice: string): boolean {
  if (voice === "") return false;
  return Object.values(config.voices).some((voices) => voices.includes(voice));
}

/** Whether `bytes` opens with `text` at `offset`. */
function at(bytes: Uint8Array, offset: number, text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

/**
 * Whether `bytes` is a recognised audio container by its opening bytes: wav's
 * `RIFF`, mp3's `ID3` or frame sync, ogg's `OggS`, flac's `fLaC`, mp4's
 * `ftyp`, matroska's EBML opening and aiff/caf's `FORM`.
 */
export function isAudioContainer(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  return (
    at(bytes, 0, "RIFF") ||
    at(bytes, 0, "ID3") ||
    (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0) ||
    at(bytes, 0, "OggS") ||
    at(bytes, 0, "fLaC") ||
    at(bytes, 4, "ftyp") ||
    (bytes[0] === 0x1a &&
      bytes[1] === 0x45 &&
      bytes[2] === 0xdf &&
      bytes[3] === 0xa3) ||
    at(bytes, 0, "FORM")
  );
}

/** Which speech container these bytes are, by their opening bytes. */
export function sniffSpeechMimeType(bytes: Uint8Array): SpeechFormat {
  if (bytes.length >= 12) {
    if (at(bytes, 0, "RIFF")) return "wav";
    if (at(bytes, 0, "fLaC")) return "flac";
    if (at(bytes, 0, "OggS")) return "opus";
  }
  if (bytes.length >= 3) {
    if (at(bytes, 0, "ID3")) return "mp3";
    if (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0) return "mp3";
  }
  return "pcm";
}

/** The bearer headers the engine sends, with the injected attribution. */
function headers(
  config: AudioEngineConfig,
  apiKey: string,
  extra?: Record<string, string>,
): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    ...(config.attribution ?? {}),
    ...(extra ?? {}),
  };
}

/** The endpoint URL for a path: no doubled slash at the seam. */
function endpoint(basePath: string, path: string): string {
  return `${basePath.replace(/\/+$/, "")}${
    path.startsWith("/") ? path : `/${path}`
  }`;
}

/** An abort signal bounded by `timeoutMs`, and its clear. */
function bounded(
  signal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return {
    signal:
      signal === undefined
        ? controller.signal
        : AbortSignal.any([signal, controller.signal]),
    clear: () => clearTimeout(timer),
  };
}

/** The options a transcription call takes. */
export interface TranscribeOptions {
  readonly apiKey: string;
  readonly audio: Uint8Array;
  readonly name: string;
  readonly language?: string;
  readonly verbose?: boolean;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly fetchImpl?: FetchLike;
}

/**
 * `POST <basePath><transcribePath>` with the audio as a multipart `file` and
 * the injected model. Answers the transcription's text (verbose: its JSON).
 * A payload over the injected cap or off the container list is refused before
 * the request; a refused endpoint names its status, never the key.
 */
export async function transcribeAudio(
  options: TranscribeOptions & { readonly config: AudioEngineConfig },
): Promise<string> {
  const { config } = options;
  if (
    options.audio.byteLength === 0 ||
    options.audio.byteLength > config.maxBytes
  ) {
    throw new Error(
      `${config.providerName}: the audio is ${options.audio.byteLength} bytes; at most ${config.maxBytes} is uploaded`,
    );
  }
  if (!isAudioContainer(options.audio)) {
    throw new Error(
      `${config.providerName}: "${options.name}" is not a recognised audio container (wav, mp3, m4a, ogg, flac, webm, aiff, caf)`,
    );
  }
  const form = new FormData();
  form.append("model", config.transcriptionModel);
  form.append(
    "file",
    new Blob([options.audio.buffer as ArrayBuffer], {
      type: "application/octet-stream",
    }),
    options.name,
  );
  if (options.language !== undefined) form.append("language", options.language);
  form.append(
    "response_format",
    options.verbose === true ? "verbose_json" : "json",
  );
  const { signal, clear } = bounded(
    options.signal,
    options.timeoutMs ?? AUDIO_TIMEOUT_MS,
  );
  try {
    const response = await (options.fetchImpl ?? fetch)(
      endpoint(config.basePath, config.transcribePath),
      {
        method: "POST",
        headers: headers(config, options.apiKey),
        body: form,
        signal,
      },
    );
    if (!response.ok) {
      throw new Error(
        `${config.providerName}: the transcription endpoint answered ${response.status}`,
      );
    }
    const json = (await response.json()) as { text?: string };
    return options.verbose === true
      ? JSON.stringify(json, null, 2)
      : (json.text ?? "");
  } finally {
    clear();
  }
}

/** The options a speech call takes. */
export interface SpeakOptions {
  readonly apiKey: string;
  readonly text: string;
  readonly voice?: string;
  readonly format?: SpeechFormat;
  readonly speed?: number;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly fetchImpl?: FetchLike;
}

/**
 * `POST <basePath><speechPath>` with the injected speech model. The voice must
 * be one the injected catalog lists and the format one the provider accepts;
 * the speed stays inside the documented range. Answers the bytes and their
 * container.
 */
export async function speakAudio(
  options: SpeakOptions & { readonly config: AudioEngineConfig },
): Promise<{ bytes: Uint8Array; mimeType: SpeechFormat }> {
  const { config } = options;
  const format = options.format ?? config.formats[0] ?? "mp3";
  if (!config.formats.includes(format)) {
    throw new Error(
      `${config.providerName}: "${String(format)}" is no format this provider speaks (${config.formats.join(", ")})`,
    );
  }
  if (options.voice !== undefined && !knownVoice(config, options.voice)) {
    throw new Error(
      `${config.providerName}: "${options.voice}" is no voice ${config.providerName} lists`,
    );
  }
  if (
    options.speed !== undefined &&
    (!Number.isFinite(options.speed) ||
      options.speed < SPEECH_SPEED_MIN ||
      options.speed > SPEECH_SPEED_MAX)
  ) {
    throw new Error(
      `${config.providerName}: the speed ${String(options.speed)} is outside ${SPEECH_SPEED_MIN}-${SPEECH_SPEED_MAX}`,
    );
  }
  const { signal, clear } = bounded(
    options.signal,
    options.timeoutMs ?? AUDIO_TIMEOUT_MS,
  );
  try {
    const response = await (options.fetchImpl ?? fetch)(
      endpoint(config.basePath, config.speechPath),
      {
        method: "POST",
        headers: headers(config, options.apiKey, {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({
          model: config.speechModel,
          input: options.text,
          response_format: format,
          ...(options.voice === undefined ? {} : { voice: options.voice }),
          ...(options.speed === undefined ? {} : { speed: options.speed }),
        }),
        signal,
      },
    );
    if (!response.ok) {
      throw new Error(
        `${config.providerName}: the speech endpoint answered ${response.status}`,
      );
    }
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      mimeType: format,
    };
  } finally {
    clear();
  }
}

/** A short name-hash of `text`: its own words are nobody's filename. */
function nameHash(text: string): string {
  let hash = 5381;
  for (const char of text.slice(0, 4096)) {
    hash = ((hash * 33) ^ char.charCodeAt(0)) >>> 0;
  }
  return hash.toString(36);
}

/**
 * The file name for a spoken text: `<prefix><voice>-<name hash><extension>`,
 * so the same text and voice always land on the same name and the words
 * themselves never become a filename.
 */
export function speechFileName(
  text: string,
  voice: string | undefined,
  format: string,
): string {
  const safeVoice =
    (voice ?? "voice").replace(/[^a-zA-Z0-9_-]/g, "") || "voice";
  const extension = FORMAT_EXTENSIONS[format as SpeechFormat] ?? `.${format}`;
  return `tts-${safeVoice}-${nameHash(text)}${extension}`;
}

/** The request options the provider's methods accept alongside their arguments. */
export interface AudioCallOptions {
  readonly apiKey: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly fetchImpl?: FetchLike;
}

/** What `defineRoamAudioEngine` answers: the config and the two calls. */
export interface RoamAudioEngine {
  readonly config: AudioEngineConfig;
  transcribe(
    input: {
      readonly audio: Uint8Array;
      readonly name: string;
      readonly language?: string;
      readonly verbose?: boolean;
    },
    call: AudioCallOptions,
  ): Promise<string>;
  speak(
    input: {
      readonly text: string;
      readonly voice?: string;
      readonly format?: SpeechFormat;
      readonly speed?: number;
    },
    call: AudioCallOptions,
  ): Promise<{ audio: Uint8Array; mimeType: SpeechFormat }>;
}

/**
 * The provider's audio engine over one injected configuration: the two calls
 * a `ModelProvider` implementation answers (`transcribe`, `speak`), each
 * taking the request's key and transport options beside its arguments.
 */
export function defineRoamAudioEngine(
  config: AudioEngineConfig,
): RoamAudioEngine {
  return {
    config,
    transcribe: (input, call) =>
      transcribeAudio({
        config,
        apiKey: call.apiKey,
        audio: input.audio,
        name: input.name,
        ...(input.language === undefined ? {} : { language: input.language }),
        ...(input.verbose === undefined ? {} : { verbose: input.verbose }),
        ...(call.signal === undefined ? {} : { signal: call.signal }),
        ...(call.timeoutMs === undefined ? {} : { timeoutMs: call.timeoutMs }),
        ...(call.fetchImpl === undefined ? {} : { fetchImpl: call.fetchImpl }),
      }),
    speak: async (input, call) => {
      const made = await speakAudio({
        config,
        apiKey: call.apiKey,
        text: input.text,
        ...(input.voice === undefined ? {} : { voice: input.voice }),
        ...(input.format === undefined ? {} : { format: input.format }),
        ...(input.speed === undefined ? {} : { speed: input.speed }),
        ...(call.signal === undefined ? {} : { signal: call.signal }),
        ...(call.timeoutMs === undefined ? {} : { timeoutMs: call.timeoutMs }),
        ...(call.fetchImpl === undefined ? {} : { fetchImpl: call.fetchImpl }),
      });
      return { audio: made.bytes, mimeType: made.mimeType };
    },
  };
}
