import { API_ENDPOINTS, type ApiEndpoint, type JsonSchema } from '@/lib/docs/api-endpoints'

export const dynamic = 'force-static'

// The OpenAPI 3.1 document is generated from the same typed data that renders /docs/api, so the two cannot drift.
const schema = (s: JsonSchema): Record<string, unknown> => {
  const { items, properties, nullable, type, ...rest } = s
  return {
    ...rest,
    type: nullable ? [type, 'null'] : type,
    ...(items ? { items: schema(items) } : {}),
    ...(properties ? { properties: Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, schema(v)])) } : {}),
  }
}

const problem = { description: 'Problem details (RFC 9457)', content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } } }

function operation(x: ApiEndpoint) {
  const responses: Record<string, unknown> = {
    [String(x.success)]: x.success === 204 ? { description: 'No content' } : {
      description: 'Success',
      content: { 'application/json': { schema: { type: 'object', properties: { data: x.response ? schema(x.response) : {}, ...(x.paginated ? { meta: { type: 'object', properties: { nextCursor: { type: ['string', 'null'] } } } } : {}) } }, ...(x.responseExample ? { example: x.responseExample } : {}) } },
    },
  }
  for (const err of x.errors ?? []) responses[String(err.status)] = { ...problem, description: `${err.code}: ${err.meaning}` }
  return {
    operationId: x.id, tags: [x.group], summary: x.summary,
    description: [x.permission ? `Requires permission \`${x.permission}\`.` : '', x.permissionNote ?? ''].filter(Boolean).join(' ') || undefined,
    security: x.auth === 'none' ? [] : x.auth === 'session' ? [{ session: [] }] : [{ session: [] }, { apiKey: [] }],
    parameters: [...(x.pathParams ?? []), ...(x.queryParams ?? [])].map((p) => ({ name: p.name, in: p.in, required: p.required, description: p.description, schema: schema(p.schema) })),
    ...(x.body ? { requestBody: { required: true, content: { 'application/json': { schema: { ...schema(x.body), additionalProperties: false }, ...(x.requestExample ? { example: x.requestExample } : {}) } } } } : {}),
    responses,
  }
}

export function GET() {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const x of API_ENDPOINTS) (paths[x.path] ??= {})[x.method.toLowerCase()] = operation(x)
  return Response.json({
    openapi: '3.1.0',
    info: { title: 'Enclave API', version: '1.0.0', description: 'Organizations, memberships, roles, invitations, limits and isolation checks. Billing is simulated.' },
    servers: [{ url: '/api/v1' }],
    paths,
    components: {
      securitySchemes: {
        session: { type: 'apiKey', in: 'cookie', name: 'enclave_session', description: 'Browser session. Mutations also need an X-CSRF-Token header equal to the enclave_csrf cookie.' },
        apiKey: { type: 'http', scheme: 'bearer', description: 'Organization API key: enc_live_<prefix>_<secret>.' },
      },
      schemas: { Problem: { type: 'object', required: ['type', 'title', 'status', 'code', 'requestId'], properties: { type: { type: 'string' }, title: { type: 'string' }, status: { type: 'integer' }, detail: { type: 'string' }, code: { type: 'string' }, requestId: { type: 'string' } }, additionalProperties: true } },
    },
  }, { headers: { 'Cache-Control': 'public, max-age=300' } })
}
