import { useCallback, useRef, useState } from 'react'

/** Pending → success/error toast state (see PendingToast). */
export type ToastState = {
  kind: 'pending' | 'success' | 'error'
  message: string
} | null

export function usePendingToast() {
  const [toast, setToast] = useState<ToastState>(null)
  const timer = useRef<number | null>(null)

  const clearTimer = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
  }

  const showPending = useCallback((message: string) => {
    clearTimer()
    setToast({ kind: 'pending', message })
  }, [])

  const showSuccess = useCallback((message: string) => {
    clearTimer()
    setToast({ kind: 'success', message })
    timer.current = window.setTimeout(() => setToast(null), 6000)
  }, [])

  const showError = useCallback((message: string) => {
    clearTimer()
    setToast({ kind: 'error', message })
    timer.current = window.setTimeout(() => setToast(null), 10000)
  }, [])

  const dismiss = useCallback(() => {
    clearTimer()
    setToast(null)
  }, [])

  return { toast, showPending, showSuccess, showError, dismiss }
}

