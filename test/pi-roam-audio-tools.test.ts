/**
 * AC7 — the worker audio tools' executed paths.
 *
 * The tool definitions are built over the injected audio catalog and the
 * host's toolkit; these cases cover the execute paths the catalog contract
 * leaves to the host: reading a machine file, the uploads folder, writing a
 * spoken file, every refusal the tool raises, and the two subject builders
 * that summarize an outcome for a card.
 */

import { describe, expect, test } from "bun:test";
import { AudioToolError, audioTools } from "../src/pi-roam/audio-tools.ts";
import type { AudioEngineConfig } from "../src/pi-roam/audio.ts";

const acmeAudio: AudioEngineConfig = {
  providerName: "Acme",
  basePath: "https://api.acme.test/v1",
  transcribePath: "/audio/transcriptions",
  speechPath: "/audio/speech",
  transcriptionModel: "whisper-large",
  speechModel: "acme-voice",
  voices: { English: ["en_alice", "en_bob"], Spanish: ["es_carla"] },
  formats: ["mp3", "wav", "opus"],
  maxBytes: 4096,
};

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

interface ToolDef {
  name: string;
  description: string;
  subject: (
    args: object,
    outcome?: { structuredOutput?: unknown },
  ) => Record<string, unknown>;
  execute: (
    args: Record<string, unknown>,
    api: { env?: unknown },
    context: unknown,
  ) => Promise<unknown>;
}

function wav(padding = 4): Uint8Array {
  const bytes = new Uint8Array(12 + padding);
  bytes.set([0x52, 0x49, 0x46, 0x46, 0x57, 0x41, 0x56, 0x45], 0);
  return bytes;
}

function baseEnv(overrides: Partial<MachineEnv> = {}) {
  const calls = {
    absolutePath: [] as string[],
    readBinaryFile: [] as string[],
    writeFile: [] as { path: string; bytes: Uint8Array }[],
    createDir: [] as string[],
  };
  const env: MachineEnv = {
    async absolutePath(path) {
      calls.absolutePath.push(path);
      return { ok: true, value: `/abs/${path.replace(/^\/+/, "")}` };
    },
    async readBinaryFile(path) {
      calls.readBinaryFile.push(path);
      return { ok: true, value: wav() };
    },
    async writeFile(path, bytes) {
      calls.writeFile.push({ path, bytes });
      return { ok: true };
    },
    async createDir(path) {
      calls.createDir.push(path);
      return { ok: true };
    },
    ...overrides,
  };
  return { env, calls };
}

interface RecordedThing {
  transcribeCalls: Record<string, unknown>[];
  speakCalls: Record<string, unknown>[];
}

function makeThings(answer?: {
  text?: string;
  audio?: Uint8Array;
  mimeType?: string;
}): RecordedThing & {
  thing: {
    transcribe: (
      input: Record<string, unknown>,
      context: unknown,
    ) => Promise<{ text: string }>;
    speak: (
      input: Record<string, unknown>,
      context: unknown,
    ) => Promise<{ audio: Uint8Array; mimeType: string }>;
  };
} {
  const transcribeCalls: Record<string, unknown>[] = [];
  const speakCalls: Record<string, unknown>[] = [];
  return {
    transcribeCalls,
    speakCalls,
    thing: {
      async transcribe(input) {
        transcribeCalls.push(input);
        return { text: answer?.text ?? "Hello" };
      },
      async speak(input) {
        speakCalls.push(input);
        return {
          audio: answer?.audio ?? new Uint8Array([1, 2, 3]),
          mimeType: answer?.mimeType ?? "mp3",
        };
      },
    },
  };
}

function makeHost(
  options: {
    thing?: ReturnType<typeof makeThings>["thing"];
    contextSeen?: unknown[];
  } = {},
) {
  const recorded = options.thing;
  const host = {
    defineTool: (definition: unknown) => definition,
    getThingWith: async () => recorded!,
    chord: async <T>(
      call: (context: unknown) => Promise<T>,
      context: unknown,
    ): Promise<T> => {
      options.contextSeen?.push(context);
      return call(context);
    },
    answered: (value: unknown) => value,
    grammar: {
      obj: (...args: unknown[]) => args[0],
      str: (...args: unknown[]) => args[0],
      opt: (...args: unknown[]) => args[0],
      oneOf: (...args: unknown[]) => args,
      described: (...args: unknown[]) => args[0],
      bytes: (...args: unknown[]) => args[0],
    },
  };
  return host;
}

function tool(
  name: "transcribe" | "speak",
  options: {
    thing?: ReturnType<typeof makeThings>["thing"];
    uploads?: (env: unknown, context: unknown) => Promise<string>;
  } = {},
): { def: ToolDef; recorded: RecordedThing } {
  const things = makeThings();
  const thing = options.thing ?? things.thing;
  const tools = audioTools(
    {
      session: () => "session-1",
      uploads: options.uploads ?? (async () => "/uploads"),
    },
    acmeAudio,
    makeHost({ thing }),
  ) as ToolDef[];
  const def = tools.find((candidate) => candidate.name === name);
  expect(def).toBeDefined();
  return { def: def as ToolDef, recorded: things };
}

describe("transcribe executes over the machine environment", () => {
  test("reads the file, asks the thing and answers text plus characters", async () => {
    const { env, calls } = baseEnv();
    const { thing, transcribeCalls } = makeThings({ text: "Hello" });
    const def = tool("transcribe", { thing }).def;

    const answer = await def.execute(
      {
        provider: "acme",
        path: "/clips/voice.wav",
        language: "en",
        verbose: "true",
      },
      { env },
      { tag: "ctx" },
    );

    expect(answer).toEqual({ text: "Hello", characters: "5" });
    expect(calls.absolutePath).toEqual(["/clips/voice.wav"]);
    expect(calls.readBinaryFile).toEqual(["/abs/clips/voice.wav"]);
    expect(transcribeCalls).toHaveLength(1);
    expect(transcribeCalls[0]).toEqual({
      audio: wav(),
      name: "voice.wav",
      language: "en",
      verbose: true,
    });
  });

  test("omits optional request fields and derives the name without a folder", async () => {
    const { env } = baseEnv();
    const { thing, transcribeCalls } = makeThings({ text: "ok" });
    const def = tool("transcribe", { thing }).def;

    await def.execute(
      { provider: "acme", path: "voice.wav", verbose: "false" },
      { env },
      {},
    );

    expect(transcribeCalls[0]).toEqual({
      audio: wav(),
      name: "voice.wav",
      verbose: false,
    });
    expect("language" in (transcribeCalls[0] ?? {})).toBe(false);

    await def.execute({ provider: "acme", path: "/" }, { env }, {});
    expect(transcribeCalls[1]?.name).toBe("audio");
  });

  test("refuses a machine file it cannot resolve, read or accept", async () => {
    const cases: Array<{
      name: string;
      overrides: Partial<MachineEnv>;
      pattern: RegExp;
    }> = [
      {
        name: "unresolvable path",
        overrides: { absolutePath: async () => ({ ok: false }) },
        pattern: /"\/clips\/voice.wav" is no file this session can read/,
      },
      {
        name: "unreadable file",
        overrides: {
          readBinaryFile: async () => ({
            ok: false as const,
            error: { message: "denied" },
          }),
        },
        pattern: /could not be read \(denied\)/,
      },
      {
        name: "empty file",
        overrides: {
          readBinaryFile: async () => ({
            ok: true as const,
            value: new Uint8Array(),
          }),
        },
        pattern: /is 0 bytes; at most 4096 is uploaded/,
      },
      {
        name: "over the cap",
        overrides: {
          readBinaryFile: async () => ({
            ok: true as const,
            value: new Uint8Array(acmeAudio.maxBytes + 1),
          }),
        },
        pattern: /is 4097 bytes; at most 4096 is uploaded/,
      },
    ];

    for (const entry of cases) {
      const { env } = baseEnv(entry.overrides);
      const def = tool("transcribe").def;
      await expect(
        (async () =>
          def.execute(
            { provider: "acme", path: "/clips/voice.wav" },
            { env },
            {},
          ))(),
      ).rejects.toThrow(entry.pattern);
    }
  });
});

describe("speak writes its audio into the session uploads folder", () => {
  test("passes the catalog-validated options and writes the named file", async () => {
    const { env, calls } = baseEnv();
    const { thing, speakCalls } = makeThings({
      audio: new Uint8Array([9, 8, 7]),
      mimeType: "mp3",
    });
    const def = tool("speak", {
      thing,
      uploads: async () => "/uploads///",
    }).def;

    const answer = await def.execute(
      {
        provider: "acme",
        text: "Hello world",
        voice: "en_alice",
        format: "wav",
        speed: "1.5",
      },
      { env },
      {},
    );

    expect(speakCalls).toEqual([
      { text: "Hello world", voice: "en_alice", format: "wav", speed: 1.5 },
    ]);
    expect(calls.createDir).toEqual(["/uploads/session-1"]);
    expect(calls.writeFile).toHaveLength(1);
    expect(calls.writeFile[0]?.bytes).toEqual(new Uint8Array([9, 8, 7]));
    const written = calls.writeFile[0]?.path ?? "";
    expect(written.startsWith("/abs/uploads/session-1/tts-en_alice-")).toBe(
      true,
    );
    expect(written.endsWith(".mp3")).toBe(true);
    const result = answer as { path: string; mimeType: string };
    expect(result.mimeType).toBe("mp3");
    expect(result.path.startsWith("/uploads/session-1/tts-en_alice-")).toBe(
      true,
    );
  });

  test("omits optional voice/format/speed and falls back to the raw path when unresolved", async () => {
    const { env, calls } = baseEnv({
      absolutePath: async () => ({ ok: false }),
    });
    const { thing, speakCalls } = makeThings();
    const def = tool("speak", { thing }).def;

    await def.execute({ provider: "acme", text: "Hi" }, { env }, {});

    expect(speakCalls).toEqual([{ text: "Hi" }]);
    expect(calls.writeFile).toHaveLength(1);
    const written = calls.writeFile[0]?.path ?? "";
    expect(written.startsWith("/uploads/session-1/tts-voice-")).toBe(true);
    expect(written.endsWith(".mp3")).toBe(true);
  });

  test("refuses a speed outside the endpoint range or unparseable", async () => {
    const { env } = baseEnv();
    for (const speed of ["abc", "0.1", "9"]) {
      const def = tool("speak").def;
      await expect(
        (async () =>
          def.execute({ provider: "acme", text: "Hi", speed }, { env }, {}))(),
      ).rejects.toThrow(/is outside 0.25-4/);
    }
  });

  test("surfaces an uploads, createDir or write failure as an AudioToolError", async () => {
    const cases: Array<{
      name: string;
      uploads?: () => Promise<string>;
      overrides?: Partial<MachineEnv>;
      pattern: RegExp;
    }> = [
      {
        name: "uploads rejects with an Error",
        uploads: async () => {
          throw new Error("denied");
        },
        pattern: /uploads folder could not be reached \(denied\)/,
      },
      {
        name: "uploads rejects with a non-Error",
        uploads: async () => {
          throw "no folder";
        },
        pattern: /uploads folder could not be reached \(no folder\)/,
      },
      {
        name: "createDir refuses",
        overrides: {
          createDir: async () => ({
            ok: false as const,
            error: { message: "nope" },
          }),
        },
        pattern: /uploads folder could not be made \(nope\)/,
      },
      {
        name: "writeFile refuses",
        overrides: {
          writeFile: async () => ({
            ok: false as const,
            error: { message: "disk full" },
          }),
        },
        pattern: /could not be written \(disk full\)/,
      },
    ];

    for (const entry of cases) {
      const { env } = baseEnv(entry.overrides ?? {});
      const def = tool("speak", { uploads: entry.uploads }).def;
      let caught: unknown;
      try {
        await def.execute({ provider: "acme", text: "Hi" }, { env }, {});
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AudioToolError);
      expect((caught as Error).message).toMatch(entry.pattern);
    }
  });
});

describe("the subject builders keep a card's payload small", () => {
  test("transcriptionSubject returns the text or its bounded prefix", () => {
    const { def } = tool("transcribe");

    expect(def.subject({}, undefined)).toEqual({});
    expect(def.subject({}, { structuredOutput: "plain" })).toEqual({});
    expect(def.subject({}, { structuredOutput: { text: "" } })).toEqual({});
    expect(def.subject({}, { structuredOutput: { text: "short" } })).toEqual({
      text: "short",
    });

    const exact = "x".repeat(800);
    expect(def.subject({}, { structuredOutput: { text: exact } })).toEqual({
      text: exact,
    });

    const long = "y".repeat(900);
    const subject = def.subject({}, { structuredOutput: { text: long } });
    expect(String(subject.text).length).toBe(800);
    expect(String(subject.text).endsWith("…")).toBe(true);
  });

  test("spokenSubject keeps path and optional mimeType only", () => {
    const { def } = tool("speak");

    expect(def.subject({}, undefined)).toEqual({});
    expect(def.subject({}, { structuredOutput: null })).toEqual({});
    expect(def.subject({}, { structuredOutput: [] })).toEqual({});
    expect(
      def.subject(
        {},
        {
          structuredOutput: { path: "/uploads/a.mp3", mimeType: "audio/mpeg" },
        },
      ),
    ).toEqual({ path: "/uploads/a.mp3", mimeType: "audio/mpeg" });
    expect(
      def.subject(
        {},
        { structuredOutput: { path: "/uploads/a.mp3", mimeType: 3 } },
      ),
    ).toEqual({ path: "/uploads/a.mp3" });
    expect(def.subject({}, { structuredOutput: { path: 4 } })).toEqual({});
  });
});
