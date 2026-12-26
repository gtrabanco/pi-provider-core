/**
 * AC7 — the pi-roam audio engine.
 *
 * A pi-roam provider's audio surface is two halves: the server's media calls
 * (a transcription, a speech) and the worker's two code-mode tools. Every
 * provider-shaped value arrives injected — the endpoint paths, the model
 * names, the voice catalog, the byte cap and the speech formats — so the NaN
 * catalog stays in the harness and a second provider reuses the engine with
 * its own data.
 *
 * RED-first: this suite fails against a tree with no audio engine, and it
 * pins `src/pi-roam/audio*.ts` free of NaN-specific data.
 */

import { describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";
import {
  defineRoamAudioEngine,
  isAudioContainer,
  knownVoice,
  MAX_AUDIO_BYTES,
  sniffSpeechMimeType,
  speakAudio,
  speechFileName,
  transcribeAudio,
  type AudioEngineConfig,
} from "../src/pi-roam/audio.ts";
import {
  audioTools,
  type AudioThing,
  type AudioToolHost,
} from "../src/pi-roam/audio-tools.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");

const acmeAudio: AudioEngineConfig = {
  providerName: "Acme",
  basePath: "https://api.acme.test/v1",
  transcribePath: "/audio/transcriptions",
  speechPath: "/audio/speech",
  transcriptionModel: "whisper-large",
  speechModel: "acme-voice",
  voices: {
    English: ["en_alice", "en_bob"],
    Spanish: ["es_carla"],
  },
  formats: ["mp3", "wav", "opus"],
  maxBytes: 4096,
  attribution: { "X-Acme-Client": "acme-core@1.0.0" },
};

/** A wav-shaped buffer (`RIFF` magic + padding): the sniffing floor. */
function wav(padding = 0): Uint8Array {
  const bytes = new Uint8Array(12 + padding);
  bytes.set([0x52, 0x49, 0x46, 0x46, 0x57, 0x41, 0x56, 0x45], 0);
  return bytes;
}

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

describe("the audio engine answers the provider's catalog", () => {
  test("a voice is known when the injected catalog lists it, under any language", () => {
    expect(knownVoice(acmeAudio, "en_alice")).toBe(true);
    expect(knownVoice(acmeAudio, "es_carla")).toBe(true);
    expect(knownVoice(acmeAudio, "af_heart")).toBe(false);
    expect(knownVoice(acmeAudio, "")).toBe(false);
  });

  test("the engine's byte cap is the injected one, never a module default", () => {
    expect(MAX_AUDIO_BYTES).toBe(25 * 1024 * 1024);
    expect(acmeAudio.maxBytes).toBe(4096);
  });
});

describe("container sniffing", () => {
  test("each accepted audio family is recognised by its opening bytes", () => {
    expect(isAudioContainer(wav())).toBe(true);
    expect(
      isAudioContainer(
        new Uint8Array([
          0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
          0x00,
        ]),
      ),
    ).toBe(true);
    expect(
      isAudioContainer(
        new Uint8Array([
          0xff, 0xfb, 0x90, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
          0x00,
        ]),
      ),
    ).toBe(true);
    expect(
      isAudioContainer(
        new Uint8Array([
          0x4f, 0x67, 0x67, 0x53, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
          0x00,
        ]),
      ),
    ).toBe(true);
    expect(
      isAudioContainer(
        new Uint8Array([
          0x66, 0x4c, 0x61, 0x43, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
          0x00,
        ]),
      ),
    ).toBe(true);
    expect(
      isAudioContainer(
        new Uint8Array([
          0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x00, 0x00, 0x00,
          0x00,
        ]),
      ),
    ).toBe(true);
    expect(
      isAudioContainer(
        new Uint8Array([
          0x1a, 0x45, 0xdf, 0xa3, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
          0x00,
        ]),
      ),
    ).toBe(true);
    expect(
      isAudioContainer(
        new Uint8Array([
          0x46, 0x4f, 0x52, 0x4d, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
          0x00,
        ]),
      ),
    ).toBe(true);
  });

  test("a non-audio payload and a too-short buffer are refused", () => {
    expect(
      isAudioContainer(new TextEncoder().encode("just some text padding")),
    ).toBe(false);
    expect(isAudioContainer(new Uint8Array([0x52, 0x49]))).toBe(false);
  });
});

describe("the speech bytes say which container they are", () => {
  test("mp3, wav, flac, ogg/opus and raw pcm are told apart", () => {
    expect(
      sniffSpeechMimeType(
        new Uint8Array([
          0x49, 0x44, 0x33, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
          0x00,
        ]),
      ),
    ).toBe("mp3");
    expect(sniffSpeechMimeType(wav())).toBe("wav");
    expect(
      sniffSpeechMimeType(
        new Uint8Array([0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 0, 0, 0, 0, 0]),
      ),
    ).toBe("flac");
    expect(
      sniffSpeechMimeType(
        new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 0, 0, 0, 0, 0, 0, 0]),
      ),
    ).toBe("opus");
    expect(sniffSpeechMimeType(new Uint8Array([0x00, 0x01, 0x02, 0x03]))).toBe(
      "pcm",
    );
  });
});

describe("transcribeAudio", () => {
  test("posts multipart audio to the injected path with the injected model and attribution", async () => {
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    const text = await transcribeAudio({
      config: acmeAudio,
      apiKey: "sk-test",
      audio: wav(64),
      name: "clip.wav",
      language: "en",
      fetchImpl: (async (url: string, init: RequestInit) => {
        seenUrl = url;
        seenInit = init;
        return jsonResponse({ text: "hello world" });
      }) as unknown as typeof fetch,
    });
    expect(text).toBe("hello world");
    expect(seenUrl).toBe("https://api.acme.test/v1/audio/transcriptions");
    expect(seenInit?.method).toBe("POST");
    const headers = seenInit?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk-test");
    expect(headers["X-Acme-Client"]).toBe("acme-core@1.0.0");
    const form = seenInit?.body as FormData;
    expect(form.get("model")).toBe("whisper-large");
    expect(form.get("language")).toBe("en");
    expect(form.get("response_format")).toBe("json");
  });

  test("verbose asks for the segment-level JSON and answers it as text", async () => {
    const text = await transcribeAudio({
      config: acmeAudio,
      apiKey: "sk-test",
      audio: wav(64),
      name: "clip.wav",
      verbose: true,
      fetchImpl: (async (_url: string, init: RequestInit) => {
        const form = init.body as FormData;
        expect(form.get("response_format")).toBe("verbose_json");
        return jsonResponse({ text: "hi", segments: [] });
      }) as unknown as typeof fetch,
    });
    expect(JSON.parse(text).text).toBe("hi");
  });

  test("a payload over the injected cap or off the container list is refused before the fetch", async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return jsonResponse({ text: "" });
    }) as unknown as typeof fetch;
    await expect(
      transcribeAudio({
        config: acmeAudio,
        apiKey: "k",
        audio: wav(8192),
        name: "big.wav",
        fetchImpl,
      }),
    ).rejects.toThrow(/at most 4096/);
    await expect(
      transcribeAudio({
        config: acmeAudio,
        apiKey: "k",
        audio: new TextEncoder().encode("not an audio container at all"),
        name: "notes.txt",
        fetchImpl,
      }),
    ).rejects.toThrow(/not a recognised audio container/);
    expect(called).toBe(false);
  });

  test("a refused endpoint names its status and never the key", async () => {
    await expect(
      transcribeAudio({
        config: acmeAudio,
        apiKey: "sk-secret",
        audio: wav(64),
        name: "clip.wav",
        fetchImpl: (async () =>
          new Response("nope", { status: 401 })) as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/answered 401/);
    try {
      await transcribeAudio({
        config: acmeAudio,
        apiKey: "sk-secret",
        audio: wav(64),
        name: "clip.wav",
        fetchImpl: (async () =>
          new Response("nope", { status: 500 })) as unknown as typeof fetch,
      });
    } catch (error) {
      expect(String(error)).not.toContain("sk-secret");
    }
  });
});

describe("speakAudio", () => {
  test("posts the injected speech model and answers the bytes with their container", async () => {
    let seenUrl = "";
    let seenBody: Record<string, unknown> = {};
    const answer = await speakAudio({
      config: acmeAudio,
      apiKey: "sk-test",
      text: "good morning",
      voice: "en_alice",
      format: "wav",
      speed: 1.25,
      fetchImpl: (async (url: string, init: RequestInit) => {
        seenUrl = url;
        seenBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return new Response(wav(32), { status: 200 });
      }) as unknown as typeof fetch,
    });
    expect(seenUrl).toBe("https://api.acme.test/v1/audio/speech");
    expect(seenBody.model).toBe("acme-voice");
    expect(seenBody.input).toBe("good morning");
    expect(seenBody.voice).toBe("en_alice");
    expect(seenBody.response_format).toBe("wav");
    expect(seenBody.speed).toBe(1.25);
    expect(answer.mimeType).toBe("wav");
    expect(answer.bytes.byteLength).toBe(44);
  });

  test("an unknown voice or an unlisted format is refused before the fetch", async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return new Response(new Uint8Array(4));
    }) as unknown as typeof fetch;
    await expect(
      speakAudio({
        config: acmeAudio,
        apiKey: "k",
        text: "hi",
        voice: "af_heart",
        fetchImpl,
      }),
    ).rejects.toThrow(/is no voice Acme lists/);
    await expect(
      speakAudio({
        config: acmeAudio,
        apiKey: "k",
        text: "hi",
        format: "flac" as never,
        fetchImpl,
      }),
    ).rejects.toThrow(/format/);
    expect(called).toBe(false);
  });

  test("the speech speed is bounded by the engine's documented range", async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return new Response(wav());
    }) as unknown as typeof fetch;
    await expect(
      speakAudio({
        config: acmeAudio,
        apiKey: "k",
        text: "hi",
        speed: 9,
        fetchImpl,
      }),
    ).rejects.toThrow(/speed/);
    expect(called).toBe(false);
  });
});

describe("the speech file name", () => {
  test("it carries the voice and a hash of the text, with the format's extension", () => {
    const a = speechFileName("good morning", "en_alice", "mp3");
    const b = speechFileName("good morning", "en_alice", "mp3");
    const c = speechFileName("good evening", "en_alice", "mp3");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a.startsWith("tts-en_alice-")).toBe(true);
    expect(a.endsWith(".mp3")).toBe(true);
    expect(speechFileName("hi", "en_alice", "pcm").endsWith(".raw")).toBe(true);
    expect(
      speechFileName("hi", undefined, "mp3").startsWith("tts-voice-"),
    ).toBe(true);
  });
});

describe("defineRoamAudioEngine", () => {
  test("it bundles the injected config into the two provider methods", async () => {
    const engine = defineRoamAudioEngine(acmeAudio);
    expect(engine.config).toBe(acmeAudio);
    const spoken = await engine.speak(
      { text: "hello", voice: "en_bob", format: "wav" },
      {
        apiKey: "sk-test",
        fetchImpl: (async () =>
          new Response(wav(16))) as unknown as typeof fetch,
      },
    );
    expect(spoken.mimeType).toBe("wav");
    expect(spoken.audio.byteLength).toBe(28);
    const text = await engine.transcribe(
      { audio: wav(64), name: "clip.wav" },
      {
        apiKey: "sk-test",
        fetchImpl: (async () =>
          jsonResponse({ text: "transcribed" })) as unknown as typeof fetch,
      },
    );
    expect(text).toBe("transcribed");
  });
});

describe("the worker audio tools", () => {
  const source = {
    session: () => "session-1",
    uploads: async () => "/uploads",
  };

  /** The host toolkit the tools are built with: a throwaway in-memory grammar. */
  const host: AudioToolHost = {
    defineTool: (definition: unknown) => definition,
    getThingWith: async (): Promise<AudioThing> => ({
      transcribe: async () => ({ text: "ok" }),
      speak: async () => ({ audio: new Uint8Array(4), mimeType: "mp3" }),
    }),
    chord: async <T>(
      call: (context: unknown) => Promise<T>,
      context: unknown,
    ): Promise<T> => call(context),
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

  test("the tools answer transcribe and speak over the injected catalog", () => {
    const tools = audioTools(source, acmeAudio, host) as { name: string }[];
    expect(tools.map((tool) => tool.name)).toEqual(["transcribe", "speak"]);
  });

  test("speak names the provider's own catalog, never another's", () => {
    const tools = audioTools(source, acmeAudio, host) as {
      name: string;
      description: string;
    }[];
    const speak = tools.find((tool) => tool.name === "speak");
    expect(speak).toBeDefined();
    expect(typeof (speak as unknown as { execute: unknown }).execute).toBe(
      "function",
    );
    expect(speak?.description).toContain("Acme");
    expect(speak?.description).toContain("mp3");
  });

  test("the speak tool refuses a voice off the injected catalog before it touches the machine", async () => {
    const tools = audioTools(source, acmeAudio, host) as {
      name: string;
      execute: (
        args: unknown,
        api: unknown,
        context: unknown,
      ) => Promise<unknown>;
    }[];
    const speak = tools.find((tool) => tool.name === "speak");
    await expect(
      speak!.execute(
        { provider: "acme", text: "hi", voice: "af_heart" },
        { env: {} },
        {},
      ),
    ).rejects.toThrow(/no voice Acme lists/);
  });

  test("neither tool reaches the machine without one", async () => {
    const tools = audioTools(source, acmeAudio, host) as {
      name: string;
      execute: (
        args: unknown,
        api: unknown,
        context: unknown,
      ) => Promise<unknown>;
    }[];
    const transcribe = tools.find((tool) => tool.name === "transcribe");
    await expect(
      transcribe!.execute(
        { provider: "acme", path: "/tmp/clip.wav" },
        { env: undefined },
        {},
      ),
    ).rejects.toThrow(/transcribe reaches the machines/);
  });
});

describe("the engine names no provider", () => {
  test("no NaN data survives in the engine modules", async () => {
    const dir = join(REPO_ROOT, "src", "pi-roam");
    const files = ["audio.ts", "audio-tools.ts"];
    for (const file of files) {
      const source = await Bun.file(join(dir, file)).text();
      expect(source).not.toMatch(/af_heart|ef_dora|kokoro|whisper/i);
      expect(source).not.toMatch(/\bnan\b/i);
    }
  });
});
