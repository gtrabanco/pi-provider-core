/**
 * The worker audio tools (AC7): a provider's two code-mode tools over the
 * injected engine configuration.
 *
 * `transcribe` reads an audio file of the session's machine and hands back its
 * text; `speak` speaks a text into the session's uploads folder and hands back
 * where it landed. Both close over nothing but the caller's `AudioToolSource`
 * and the provider's configuration: the harness, the tool builder and the thing
 * opener are the host's, passed in, so this module resolves no `@earendil-works/*`
 * specifier at evaluation and `./pi-roam` keeps the u03 lazy-host shield.
 */

import {
  knownVoice,
  MAX_AUDIO_BYTES,
  SPEECH_SPEED_MAX,
  SPEECH_SPEED_MIN,
  speechFileName,
  type AudioEngineConfig,
  type SpeechFormat,
} from "./audio.ts";

/** What the tools read of the session: its id and the machine's uploads folder. */
export interface AudioToolSource {
  readonly session: () => string;
  readonly uploads: (env: unknown, context: unknown) => Promise<string>;
}

/** The host toolkit the tools are built with. */
export interface AudioToolHost {
  /** The tool builder (`defineTool`). */
  readonly defineTool: (definition: unknown) => unknown;
  /** Open the provider thing the agent names, with the consent on its own reference. */
  readonly getThingWith: (
    provider: string,
    tick: string,
    context: unknown,
  ) => Promise<AudioThing>;
  /** The grammar builders (`obj`, `str`, `opt`, `described`, `bytes`, …). */
  readonly grammar: Record<string, (...args: unknown[]) => unknown>;
  /** Wrap a call in the host's parallel chord. */
  readonly chord: <T>(
    call: (context: unknown) => Promise<T>,
    context: unknown,
  ) => Promise<T>;
  /** The tool's answered value wrapper. */
  readonly answered: (value: unknown) => unknown;
}

/** The audio tick of a provider thing, as the tools use it. */
export interface AudioThing {
  transcribe(
    input: {
      readonly audio: Uint8Array;
      readonly name: string;
      readonly language?: string;
      readonly verbose?: boolean;
    },
    context: unknown,
  ): Promise<{ readonly text: string }>;
  speak(
    input: {
      readonly text: string;
      readonly voice?: string;
      readonly format?: SpeechFormat;
      readonly speed?: number;
    },
    context: unknown,
  ): Promise<SpokenAudio>;
}

/** The exception a tool raises when its machine is absent or the file unreadable. */
export class AudioToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AudioToolError";
  }
}

/** A file this machine holds: its absolute path, its name and its bytes. */
interface LocalAudio {
  readonly path: string;
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** The `env` shape the tools read the machine through, structurally. */
interface MachineEnv {
  absolutePath(
    path: string,
    context: unknown,
  ): Promise<{ ok: true; value: string } | { ok: false }>;
  readBinaryFile(
    path: string,
    context: unknown,
  ): Promise<
    { ok: true; value: Uint8Array } | { ok: false; error: { message: string } }
  >;
  writeFile(
    path: string,
    bytes: Uint8Array,
    context: unknown,
  ): Promise<{ ok: true } | { ok: false; error: { message: string } }>;
  createDir(
    path: string,
    options: { recursive: boolean },
    context: unknown,
  ): Promise<{ ok: true } | { ok: false; error: { message: string } }>;
}

/** The refusal where the conversation works on no machine. */
function noMachine(tool: string): Error {
  return new AudioToolError(
    `${tool} reaches the machines where this session works, and it works on none`,
  );
}

/** Reads `path`'s bytes through the call's environment; refused without a machine. */
async function readAudio(
  env: MachineEnv,
  path: string,
  config: AudioEngineConfig,
  context: unknown,
): Promise<LocalAudio> {
  const absolute = await env.absolutePath(path, context);
  if (!absolute.ok) {
    throw new AudioToolError(
      `${config.providerName}: "${path}" is no file this session can read`,
    );
  }
  const read = await env.readBinaryFile(absolute.value, context);
  if (!read.ok) {
    throw new AudioToolError(
      `${config.providerName}: "${path}" could not be read (${read.error.message})`,
    );
  }
  if (read.value.byteLength === 0 || read.value.byteLength > config.maxBytes) {
    throw new AudioToolError(
      `${config.providerName}: "${path}" is ${read.value.byteLength} bytes; at most ${config.maxBytes} is uploaded`,
    );
  }
  const name = path.includes("/")
    ? path.slice(path.lastIndexOf("/") + 1)
    : path;
  return {
    path: absolute.value,
    name: name === "" ? "audio" : name,
    bytes: read.value,
  };
}

/** The session's folder in the machine's uploads folder. */
async function sessionFolder(
  source: AudioToolSource,
  env: MachineEnv,
  config: AudioEngineConfig,
  context: unknown,
): Promise<string> {
  const uploads = await source.uploads(env, context).catch((error: unknown) => {
    throw new AudioToolError(
      `${config.providerName}: the uploads folder could not be reached (${
        error instanceof Error ? error.message : String(error)
      })`,
    );
  });
  const folder = `${uploads.replace(/\/+$/, "")}/${source.session()}`;
  const made = await env.createDir(folder, { recursive: true }, context);
  if (!made.ok) {
    throw new AudioToolError(
      `${config.providerName}: the uploads folder could not be made (${made.error.message})`,
    );
  }
  return folder;
}

/** Writes `bytes` at `path` through `env`; refused with the machine's reason. */
async function writeBytes(
  env: MachineEnv,
  path: string,
  bytes: Uint8Array,
  config: AudioEngineConfig,
  context: unknown,
): Promise<string> {
  const absolute = await env.absolutePath(path, context);
  const target = absolute.ok ? absolute.value : path;
  const written = await env.writeFile(target, bytes, context);
  if (!written.ok) {
    throw new AudioToolError(
      `${config.providerName}: "${path}" could not be written (${written.error.message})`,
    );
  }
  return target;
}

/** The longest transcription text a subject holds (its compact JSON stays under 1,024 characters). */
const SUBJECT_TEXT = 800;

/** `value` when a plain JSON object, else `undefined`. */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** `speak`'s subject: the audio file it wrote, as a card draws it. */
function spokenSubject(
  _args: object,
  outcome: { readonly structuredOutput?: unknown } | undefined,
): Record<string, unknown> {
  const answer = recordOf(outcome?.structuredOutput);
  return typeof answer?.path === "string"
    ? {
        path: answer.path,
        ...(typeof answer.mimeType === "string"
          ? { mimeType: answer.mimeType }
          : {}),
      }
    : {};
}

/** `transcribe`'s subject: the start of the text, so a card shows it after a settled script. */
function transcriptionSubject(
  _args: object,
  outcome: { readonly structuredOutput?: unknown } | undefined,
): Record<string, unknown> {
  const text = recordOf(outcome?.structuredOutput)?.text;
  return typeof text === "string" && text !== ""
    ? {
        text:
          text.length > SUBJECT_TEXT
            ? `${text.slice(0, SUBJECT_TEXT - 1)}…`
            : text,
      }
    : {};
}

/** The grammar helpers, resolved once per host. */
function grammarOf(host: AudioToolHost) {
  const g = host.grammar;
  return {
    obj: g.obj as (fields: Record<string, unknown>) => unknown,
    str: g.str as (options?: Record<string, unknown>) => unknown,
    opt: g.opt as (schema: unknown) => unknown,
    oneOf: g.oneOf as (...values: readonly string[]) => unknown,
    described: g.described as (schema: unknown, description: string) => unknown,
    bytes: g.bytes as (options: Record<string, unknown>) => unknown,
  };
}

/** `transcribe`: the text an audio file of this machine carries. */
function transcribeTool(
  host: AudioToolHost,
  config: AudioEngineConfig,
): unknown {
  const g = grammarOf(host);
  const Answer = g.obj({
    text: g.described(g.str({ max: 500_000 }), "The transcription."),
    characters: g.str(),
  });
  return host.defineTool({
    name: "transcribe",
    description:
      `Transcribes an audio file of this session's machine with ${config.providerName} ` +
      "(`provider` is this session's model provider, as the workspace names it). `path` is a file the " +
      'session\'s tools read; `language` (a code like "en") narrows it; `verbose` answers the ' +
      "endpoint's segment-level JSON. Answers `{ text, characters }`. Needs a machine; the file is " +
      `uploaded once (${Math.round(config.maxBytes / (1024 * 1024))} MiB at most).`,
    parameters: g.obj({
      provider: g.described(
        g.str({ min: 1, max: 200 }),
        `The ${config.providerName} model provider's thing.`,
      ),
      path: g.described(
        g.str({ min: 1, max: 4096 }),
        "The audio file's path on this machine.",
      ),
      language: g.opt(g.str({ min: 2, max: 20 })),
      verbose: g.opt(
        g.described(
          g.str({ max: 10, pattern: "^true$" }),
          'The segment-level JSON ("true").',
        ),
      ),
    }),
    structuredOutputSchema: Answer,
    subject: transcriptionSubject,
    execute: async (
      args: {
        provider: string;
        path: string;
        language?: string;
        verbose?: string;
      },
      api: { env?: unknown },
      context: unknown,
    ) => {
      const env = api.env as MachineEnv | undefined;
      if (env === undefined) throw noMachine("transcribe");
      const file = await readAudio(env, args.path, config, context);
      const held = await host.chord(
        (ctx) => host.getThingWith(args.provider, "audio", ctx),
        context,
      );
      const made = await held.transcribe(
        {
          audio: file.bytes,
          name: file.name,
          ...(args.language === undefined ? {} : { language: args.language }),
          ...(args.verbose === undefined
            ? {}
            : { verbose: args.verbose === "true" }),
        },
        context,
      );
      return host.answered({
        text: made.text,
        characters: String(made.text.length),
      });
    },
  });
}

/** `speak`: the audio file a text is spoken into. */
function speakTool(
  host: AudioToolHost,
  source: AudioToolSource,
  config: AudioEngineConfig,
): unknown {
  const g = grammarOf(host);
  const Answer = g.obj({
    path: g.described(g.str({ max: 4096 }), "Where the audio was written."),
    mimeType: g.str(),
  });
  const formats = g.oneOf(...config.formats);
  return host.defineTool({
    name: "speak",
    description:
      `Speaks \`text\` with ${config.providerName} into a file on this session's machine (\`voice\` from the ` +
      `catalog, \`format\`: "${config.formats[0] ?? "mp3"}" by default, \`speed\` ` +
      `${SPEECH_SPEED_MIN}-${SPEECH_SPEED_MAX} as its number in text). Answers \`{ path, mimeType }\` — ` +
      "mention `path` in your reply (a code span or a Markdown link) to show the audio there. Needs a machine.",
    parameters: g.obj({
      provider: g.described(
        g.str({ min: 1, max: 200 }),
        `The ${config.providerName} model provider's thing.`,
      ),
      text: g.described(g.str({ min: 1, max: 10_000 }), "The text spoken."),
      voice: g.opt(g.str({ min: 2, max: 40 })),
      format: g.opt(formats),
      speed: g.opt(
        g.described(
          g.str({ min: 1, max: 10 }),
          `The pace, ${SPEECH_SPEED_MIN} to ${SPEECH_SPEED_MAX}, as text (the endpoint's number).`,
        ),
      ),
    }),
    structuredOutputSchema: Answer,
    subject: spokenSubject,
    execute: async (
      args: {
        provider: string;
        text: string;
        voice?: string;
        format?: SpeechFormat;
        speed?: string;
      },
      api: { env?: unknown },
      context: unknown,
    ) => {
      const env = api.env as MachineEnv | undefined;
      if (env === undefined) throw noMachine("speak");
      if (args.voice !== undefined && !knownVoice(config, args.voice)) {
        throw new AudioToolError(
          `${config.providerName}: "${args.voice}" is no voice ${config.providerName} lists`,
        );
      }
      const speed = args.speed === undefined ? undefined : Number(args.speed);
      if (
        speed !== undefined &&
        (!Number.isFinite(speed) ||
          speed < SPEECH_SPEED_MIN ||
          speed > SPEECH_SPEED_MAX)
      ) {
        throw new AudioToolError(
          `${config.providerName}: the speed ${String(args.speed)} is outside ${SPEECH_SPEED_MIN}-${SPEECH_SPEED_MAX}`,
        );
      }
      const held = await host.chord(
        (ctx) => host.getThingWith(args.provider, "audio", ctx),
        context,
      );
      const made = await held.speak(
        {
          text: args.text,
          ...(args.voice === undefined ? {} : { voice: args.voice }),
          ...(args.format === undefined ? {} : { format: args.format }),
          ...(speed === undefined ? {} : { speed }),
        },
        context,
      );
      const folder = await sessionFolder(source, env, config, context);
      const path = `${folder}/${speechFileName(args.text, args.voice, made.mimeType)}`;
      await writeBytes(env, path, made.audio, config, context);
      return host.answered({ path, mimeType: made.mimeType });
    },
  });
}

/** The audio tools over `source` and the provider's injected configuration. */
export function audioTools(
  source: AudioToolSource,
  config: AudioEngineConfig,
  host: AudioToolHost,
): readonly unknown[] {
  return [transcribeTool(host, config), speakTool(host, source, config)];
}

void MAX_AUDIO_BYTES;

/** What a provider thing answers from its audio tick: the bytes and their container. */
export interface SpokenAudio {
  readonly audio: Uint8Array;
  readonly mimeType: string;
}
