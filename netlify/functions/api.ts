import serverless from "serverless-http";
import { createApp } from "../../server.ts";

type ServerlessHandler = ReturnType<typeof serverless>;

let cachedHandlerPromise: Promise<ServerlessHandler> | null = null;

function getHandler(): Promise<ServerlessHandler> {
  if (!cachedHandlerPromise) {
    cachedHandlerPromise = createApp({ enableStaticAndVite: false })
      .then((app) => serverless(app))
      .catch((err) => {
        cachedHandlerPromise = null;
        throw err;
      });
  }
  return cachedHandlerPromise;
}

interface NetlifyEvent {
  path?: string;
  rawUrl?: string;
  [key: string]: unknown;
}

export const handler = async (event: NetlifyEvent, context: unknown) => {
  const normalizedEvent: NetlifyEvent = { ...event };

  if (typeof normalizedEvent.path === "string") {
    if (normalizedEvent.path.startsWith("/.netlify/functions/api/")) {
      normalizedEvent.path = normalizedEvent.path.replace(
        /^\/\.netlify\/functions\/api/,
        "/api"
      );
    } else if (
      normalizedEvent.path === "/.netlify/functions/api" &&
      typeof normalizedEvent.rawUrl === "string"
    ) {
      try {
        const parsed = new URL(normalizedEvent.rawUrl);
        if (parsed.pathname.startsWith("/api")) {
          normalizedEvent.path = parsed.pathname;
        }
      } catch {
        // Keep original path if rawUrl parsing fails
      }
    }
  }

  const sls = await getHandler();
  return sls(normalizedEvent as never, context as never);
};
