'use client'
import { useCallback } from 'react'
import { useToast } from '@/components/ui/toast'
import type { ActionState } from '@/components/ui/form'

type Act = (prev: ActionState, fd: FormData) => Promise<ActionState>

/** Wraps a server action so a successful result is announced in the toast live region (ConfirmAction closes silently otherwise). */
export function useToastAction(action: Act): Act {
  const { toast } = useToast()
  return useCallback(async (prev, fd) => {
    const r = await action(prev, fd)
    if (r?.ok && r.message) toast(r.message)
    return r
  }, [action, toast])
}
