import { finished } from 'node:stream/promises'
import { handleRequest } from '../server/index.mjs'

export default async function handler(req, res) {
  // Ignore query parameters attached by Vercel's catch-all route.
  req.url = req.url.split('?', 1)[0]
  await Promise.all([
    finished(res, { cleanup: true }),
    handleRequest(req, res),
  ])
}
