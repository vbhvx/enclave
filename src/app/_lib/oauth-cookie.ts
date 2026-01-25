import { isProd } from '@/lib/env'

/** Signed HttpOnly cookie carrying {state, verifier, nonce, provider, next} between /start and /callback. */
export const OAUTH_COOKIE = () => (isProd() ? '__Host-enclave_oauth' : 'enclave_oauth')
