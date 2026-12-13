import type { IncomingMessage, ServerResponse } from "http";
import type { Express } from "express";
import { createApp } from "../server.ts";

export const config = {
  api: {
    bodyParser: false,
  },
};

let appPromise: Promise<Express> | null = null;

function getApp(): Promise<Express> {
  if (!appPromise) {
    appPromise = createApp({ enableStaticAndVite: false }).catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

type VercelIncomingMessage = IncomingMessage & {
  body?: unknown;
  _body?: boolean;
};

export default async function handler(
  req: VercelIncomingMessage,
  res: ServerResponse
): Promise<void> {
  try {
    const urlObj = new URL(req.url || "/", "http://localhost");
    const rewrittenPath = urlObj.searchParams.get("__vercel_path");
    if (rewrittenPath !== null) {
      urlObj.searchParams.delete("__vercel_path");
      const cleanPath = rewrittenPath.replace(/^\/+/, "");
      const qs = urlObj.searchParams.toString();
      req.url = `/api/${cleanPath}${qs ? `?${qs}` : ""}`;
    }

    if (req.body !== undefined && req.readableEnded && !req._body) {
      req._body = true;
    }

    const app = await getApp();
    await new Promise<void>((resolve, reject) => {
      res.once("finish", resolve);
      res.once("close", resolve);
      app(req as never, res as never, (err?: unknown) => {
        if (err) reject(err);
        else resolve();
      });
    });
  } catch (err) {
    console.error(
      "[vercel-api] Request error:",
      err instanceof Error ? err.message : "unknown_error"
    );
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          error: "Server initialization error. Please verify environment configuration.",
        })
      );
    }
  }
}
