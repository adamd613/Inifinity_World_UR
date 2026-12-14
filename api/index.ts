import app from '../server/index.js'

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '10mb',
    },
  },
}

export default function handler(req: any, res: any) {
  // 1. If req.url is already a concrete /api/* path (and not just /api or /api?endpoint=...), retain it
  let targetPath = ''
  if (typeof req.url === 'string' && req.url.startsWith('/api/') && !req.url.startsWith('/api?')) {
    targetPath = req.url.split('?')[0]
  } else if (req.query?.endpoint) {
    const ep = Array.isArray(req.query.endpoint) ? req.query.endpoint.join('/') : req.query.endpoint
    targetPath = `/api/${ep}`
  } else if (req.query?.path) {
    const p = Array.isArray(req.query.path) ? req.query.path.join('/') : req.query.path
    targetPath = `/api/${p}`
  } else {
    try {
      const parsed = new URL(req.url, 'http://localhost')
      const ep = parsed.searchParams.get('endpoint') || parsed.searchParams.get('path')
      if (ep) {
        targetPath = `/api/${ep}`
      }
    } catch {}
  }

  // 2. Check Vercel serverless proxy headers
  if (!targetPath) {
    const rawPath =
      req.headers?.['x-matched-path'] ||
      req.headers?.['x-vercel-matched-path'] ||
      req.headers?.['x-invoke-path'] ||
      req.headers?.['x-forwarded-uri'] ||
      req.originalUrl

    if (typeof rawPath === 'string' && rawPath.startsWith('/api/')) {
      targetPath = rawPath.split('?')[0]
    }
  }

  if (targetPath) {
    req.url = targetPath
  }

  // 3. Mark body as parsed so Express body-parser doesn't hang on an already-consumed stream
  if (typeof req.body === 'string') {
    try {
      req.body = JSON.parse(req.body)
      req._body = true
    } catch {}
  } else if (req.body !== undefined && req.body !== null && typeof req.body === 'object') {
    req._body = true
  }

  return app(req, res)
}
