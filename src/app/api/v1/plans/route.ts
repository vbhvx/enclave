import { handle, page } from '@/lib/api/handler'
import { listPlans } from '@/modules/billing'

/** Public. */
export const GET = handle({ auth: 'none', publicCache: 'public, max-age=300, s-maxage=300' }, async () => page(await listPlans()))
