/* The language models the assistant can talk to, all streamed token by token.
 *
 *   webllm     an open model running in this browser on WebGPU (no key, no server)
 *   ollama     an open model served by Ollama on this machine
 *   openai, anthropic, groq, deepseek, custom
 *              hosted models, reached through the VDAgent server so keys and
 *              CORS stay out of the page
 *
 * Only messages go to a model — the assistant sends table structure, never rows.
 * Keys for hosted models are kept encrypted in this browser (keys.js). */

import { readKey } from "./keys.js";

export const WEBLLM_MODELS = [
  { id: "Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC", label: "Qwen2.5 Coder 1.5B", size: "1.1 GB" },
  { id: "Qwen2.5-Coder-3B-Instruct-q4f16_1-MLC", label: "Qwen2.5 Coder 3B", size: "2.5 GB" },
  { id: "Qwen2.5-Coder-7B-Instruct-q4f16_1-MLC", label: "Qwen2.5 Coder 7B", size: "5.1 GB" },
  { id: "Qwen3-4B-q4f16_1-MLC", label: "Qwen3 4B", size: "3.4 GB" },
  { id: "Llama-3.2-3B-Instruct-q4f16_1-MLC", label: "Llama 3.2 3B", size: "2.3 GB" },
  { id: "Phi-3.5-mini-instruct-q4f16_1-MLC", label: "Phi-3.5 mini", size: "3.7 GB" },
];

export const PROVIDERS = [
  { id: "webllm", label: "In this browser (WebLLM)", open: true, needsKey: false, defaultModel: WEBLLM_MODELS[0].id, models: WEBLLM_MODELS.map((model) => model.id) },
  { id: "ollama", label: "Ollama (this machine)", open: true, needsKey: false, defaultModel: "qwen2.5-coder:7b", models: [] },
  { id: "openai", label: "OpenAI", proxied: true, needsKey: true, defaultModel: "gpt-4o-mini", models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"] },
  { id: "anthropic", label: "Anthropic", proxied: true, needsKey: true, defaultModel: "claude-sonnet-5-5", models: ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"] },
  { id: "groq", label: "Groq", proxied: true, needsKey: true, defaultModel: "llama-3.3-70b-versatile", models: ["llama-3.3-70b-versatile", "qwen/qwen3-32b"] },
  { id: "deepseek", label: "DeepSeek", proxied: true, needsKey: true, defaultModel: "deepseek-chat", models: ["deepseek-chat"] },
  { id: "custom", label: "OpenAI-compatible", proxied: true, needsKey: false, defaultModel: "", models: [] },
];

export const DEFAULT_OLLAMA_URL = "http://localhost:11434";

/* The longest answer a model may give. An answer is a few short queries; a small
 * model caught in a loop would otherwise generate for minutes. The server uses
 * the same limit for hosted models. */
export const MAX_ANSWER_TOKENS = 1024;

export function providerById(id) {
  return PROVIDERS.find((provider) => provider.id === id) || PROVIDERS[0];
}

export function webGpuAvailable() {
  return typeof navigator !== "undefined" && Boolean(navigator.gpu);
}

/* Stream a chat completion. `onDelta(text)` receives each piece; the full text is returned.
 * `temperature` is 0 (the same answer each time) unless more answers to choose from are wanted;
 * `seed` makes such an answer repeatable where the provider takes one (Ollama, WebLLM). */
export async function streamChat({ llm, apiBase, messages, signal, onDelta, onProgress, temperature = 0, seed }) {
  const provider = providerById(llm.provider);
  const model = llm.model || provider.defaultModel;
  const sampling = { temperature, seed };
  if (provider.id === "webllm") return streamWebLlm({ model, messages, signal, onDelta, onProgress, ...sampling });
  if (provider.id === "ollama") return streamOllama({ model, baseUrl: llm.baseUrl || DEFAULT_OLLAMA_URL, messages, signal, onDelta, ...sampling });
  // The analyst's key is decrypted only here, for the request that carries it.
  const apiKey = llm.apiKey || (await readKey(provider.id));
  return streamProxy({ apiBase, provider: provider.id, model, apiKey, baseUrl: llm.baseUrl, messages, signal, onDelta, temperature });
}

/* ---- hosted models, through the server ------------------------------------------ */

async function streamProxy({ apiBase, provider, model, apiKey, baseUrl, messages, signal, onDelta, temperature = 0 }) {
  let response;
  try {
    response = await fetch(`${apiBase}/ai/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, model: model || null, api_key: apiKey || null, base_url: baseUrl || null, messages, temperature }),
      signal,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("The VDAgent server is not reachable, so hosted models cannot be used. Pick an open model (WebLLM or Ollama) in Settings → AI.");
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.detail || `The model request failed (${response.status}).`);
  }
  let text = "";
  await readLines(response, signal, (line) => {
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload) return;
    const event = JSON.parse(payload);
    if (event.error) throw new Error(event.error);
    if (event.delta) {
      text += event.delta;
      onDelta?.(event.delta, text);
    }
  });
  return text;
}

/* ---- Ollama ---------------------------------------------------------------------- */

async function streamOllama({ model, baseUrl, messages, signal, onDelta, temperature = 0, seed }) {
  let response;
  try {
    response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, stream: true, options: { temperature, num_predict: MAX_ANSWER_TOKENS, ...(seed === undefined ? {} : { seed }) } }),
      signal,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error(ollamaUnreachable(baseUrl));
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    // Ollama serves only models pulled onto this machine; say how to get one.
    if (response.status === 404 || /not found/i.test(detail.error || "")) {
      throw new Error(`Ollama does not have the model "${model}" yet. Download it once in a terminal with: ollama pull ${model}`);
    }
    throw new Error(detail.error ? `Ollama: ${detail.error}` : `Ollama answered ${response.status}.`);
  }
  let text = "";
  await readLines(response, signal, (line) => {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (event.error) throw new Error(`Ollama: ${event.error}`);
    const piece = event.message?.content || "";
    if (piece) {
      text += piece;
      onDelta?.(piece, text);
    }
  });
  return text;
}

/* Ollama answers browsers only from the origins it allows: localhost by default,
 * others through its OLLAMA_ORIGINS setting. A refused origin looks like a
 * network error, so the message names both causes. */
function ollamaUnreachable(baseUrl) {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);
  const origin = local ? "" : ` If it is running, allow this site with OLLAMA_ORIGINS=${window.location.origin}.`;
  return `Ollama is not reachable at ${baseUrl}. Start it with "ollama serve".${origin}`;
}

export async function listOllamaModels(baseUrl = DEFAULT_OLLAMA_URL) {
  let response;
  try {
    response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/tags`);
  } catch {
    throw new Error(ollamaUnreachable(baseUrl));
  }
  if (!response.ok) throw new Error(`Ollama answered ${response.status}.`);
  const data = await response.json();
  return (data.models || []).map((model) => model.name);
}

/* ---- WebLLM ----------------------------------------------------------------------- */

let engine = null;
let engineModel = null;
let loading = null;

async function webLlmEngine(model, onProgress) {
  if (engine && engineModel === model) return engine;
  if (loading && loading.model === model) return loading.promise;
  // navigator.gpu can exist without a usable GPU behind it; ask for an adapter first.
  const adapter = webGpuAvailable() ? await navigator.gpu.requestAdapter().catch(() => null) : null;
  if (!adapter) {
    throw new Error("This browser has no WebGPU, which in-browser models need. Use a recent Chrome or Edge on a computer, or pick Ollama or a hosted model.");
  }
  const promise = (async () => {
    const webllm = await import("@mlc-ai/web-llm");
    if (engine) {
      await engine.unload().catch(() => {});
      engine = null;
    }
    const worker = new Worker(new URL("./webllm.worker.js", import.meta.url), { type: "module" });
    const created = await webllm.CreateWebWorkerMLCEngine(worker, model, {
      initProgressCallback: (report) => onProgress?.({ progress: report.progress, text: report.text }),
    });
    engine = created;
    engineModel = model;
    return created;
  })();
  loading = { model, promise };
  try {
    return await promise;
  } finally {
    loading = null;
  }
}

async function streamWebLlm({ model, messages, signal, onDelta, onProgress, temperature = 0, seed }) {
  const llm = await webLlmEngine(model, onProgress);
  const chunks = await llm.chat.completions.create({ messages, stream: true, temperature, max_tokens: MAX_ANSWER_TOKENS, ...(seed === undefined ? {} : { seed }) });
  let text = "";
  for await (const chunk of chunks) {
    if (signal?.aborted) {
      llm.interruptGenerate();
      throw new DOMException("Stopped", "AbortError");
    }
    const piece = chunk.choices?.[0]?.delta?.content || "";
    if (piece) {
      text += piece;
      onDelta?.(piece, text);
    }
  }
  return text;
}

/* Whether asking `model` now would start a download: not loaded and not in the cache. */
export async function webLlmNeedsDownload(model) {
  if (engine && engineModel === model) return false;
  if (loading && loading.model === model) return false;
  return !(await webLlmCached(model));
}

export function webLlmModel(id) {
  return WEBLLM_MODELS.find((model) => model.id === id) || { id, label: id, size: "" };
}

/* Whether a WebLLM model's weights are already in the browser cache. */
export async function webLlmCached(model) {
  try {
    const webllm = await import("@mlc-ai/web-llm");
    return await webllm.hasModelInCache(model);
  } catch {
    return false;
  }
}

/* ---- helpers ---------------------------------------------------------------------- */

async function readLines(response, signal, onLine) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        onLine(buffer.slice(0, newline).replace(/\r$/, ""));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
      }
    }
    if (buffer.trim()) onLine(buffer);
  } finally {
    reader.releaseLock();
  }
}

/* Download (or load from cache) a WebLLM model ahead of the first question. */
export function preloadWebLlm(model, onProgress) {
  return webLlmEngine(model, onProgress);
}

/* The provider and model in use: the saved choice, else an open model in the browser. */
export function activeLlm(preferences) {
  const known = PROVIDERS.some((provider) => provider.id === preferences.provider);
  const provider = providerById(known ? preferences.provider : "webllm");
  return {
    provider: provider.id,
    model: (known && preferences.model) || provider.defaultModel,
    apiKey: preferences.apiKey || "",
    baseUrl: provider.id === "ollama" ? preferences.ollamaUrl || "" : preferences.baseUrl || "",
  };
}
