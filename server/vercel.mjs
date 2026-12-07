import { finished } from 'node:stream/promises'
import { handleRequest } from './index.mjs'

export default async function handler(req, res) {
  // The shared Node router matches pathnames.
  req.url = req.url.split('?', 1)[0]
  await Promise.all([
    finished(res, { cleanup: true }),
    handleRequest(req, res),
  ])
}
