import { DurableObject } from 'cloudflare:workers'
import type { Env } from './env'

/**
 * One instance per tree, addressed by `idFromName('tree:<treeId>')`. WP-09
 * fills this in: hibernated WebSockets, sequence numbers, `since(seq)`,
 * snapshot pointers and pruning (data-schema.md §2.4, §3.2). It stores
 * envelopes as opaque bytes and never decrypts them.
 */
export class TreeSync extends DurableObject<Env> {
  override async fetch(_request: Request): Promise<Response> {
    return Response.json(
      { type: 'urn:tawi:problem:not-implemented', status: 501, title: 'Not available yet.' },
      { status: 501, headers: { 'Content-Type': 'application/problem+json' } },
    )
  }
}
