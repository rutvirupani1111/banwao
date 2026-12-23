// The only serverless function. vercel.json rewrites /api/* here with the path in ?__p=.
import { handle } from '../lib/router.js';

export default async function handler(req, res) {
  await handle(req, res);
}
