import type { FilteredRequest, FilteredResponse, FilterMetadata } from '../../src/protocol.ts'
import type { filterOn } from './routes.ts'

const PORT = 8320

export const filterByUrl = (filter: ReturnType<typeof filterOn>): void => {
  Bun.serve({
    hostname: '127.0.0.1',
    port: PORT,
    async fetch(request, server) {
      server.timeout(request, 0)
      const { pathname, searchParams } = new URL(request.url)
      const input = (await request.json()) as { request?: FilteredRequest; response?: FilteredResponse }
      const named = Object.fromEntries(searchParams)
      const metadata = (pathname === '/strip' ? { strip: true } : { ...named, ...(named['branched'] === '1' ? { branched: true } : {}) }) as FilterMetadata
      if (input.request !== undefined) return Response.json(await filter.request({ request: input.request }, metadata))
      if (input.response !== undefined) await filter.response({ response: input.response }, metadata)
      return Response.json({})
    },
    error(failure) {
      console.error(`totalrecall: ${failure.message}`)
      return new Response(failure.message, { status: 500 })
    },
  })
}
