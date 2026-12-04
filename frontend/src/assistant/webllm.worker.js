/* WebLLM runs the open model in this worker, so token generation on the GPU
 * never blocks the page. */
import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (message) => handler.onmessage(message);
