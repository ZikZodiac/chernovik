import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

import { protocol } from 'electron';

import { contentSecurityPolicy } from '../shared/security.js';

export const appOrigin = 'app://bundle';

const mimeTypes: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

export function registerAppProtocol(rendererPath: string): void {
  protocol.handle('app', async (request) => {
    const requestUrl = new URL(request.url);
    if (requestUrl.host !== 'bundle') {
      return createResponse('Not found', 404);
    }

    let relativePath: string;
    try {
      relativePath = decodeURIComponent(requestUrl.pathname.slice(1));
    } catch {
      return createResponse('Invalid path', 400);
    }

    const rootPath = resolve(rendererPath);
    const filePath = resolve(rootPath, relativePath || 'index.html');
    if (filePath !== rootPath && !filePath.startsWith(`${rootPath}${sep}`)) {
      return createResponse('Not found', 404);
    }

    try {
      const body = await readFile(filePath);
      return createResponse(
        body,
        200,
        mimeTypes[extname(filePath)] ?? 'application/octet-stream',
      );
    } catch (error) {
      if (isMissingFile(error)) {
        return createResponse('Not found', 404);
      }
      throw error;
    }
  });
}

function createResponse(
  body: BodyInit,
  status: number,
  contentType = 'text/plain; charset=utf-8',
): Response {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': contentType,
      'Content-Security-Policy': contentSecurityPolicy,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function isMissingFile(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
