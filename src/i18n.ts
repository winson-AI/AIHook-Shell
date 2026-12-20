import { useSyncExternalStore } from 'react'

export type Preference = 'system' | 'zh' | 'en'
const key = 'aihook.language'
const event = 'aihook-language'
function readPreference(): Preference {
  try {
    const stored = localStorage.getItem(key)
    if (stored === 'zh' || stored === 'en') return stored
  } catch {
    /* Private browser sessions can disable storage. */
  }
  return 'system'
}
let current = readPreference()
export const preference = () => current
window.addEventListener('storage', (e) => {
  if (e.key === key || e.key === null) {
    current = readPreference()
    window.dispatchEvent(new Event(event))
  }
})

export function setPreference(value: Preference) {
  current = value
  try {
    localStorage.setItem(key, value)
  } catch {
    // Continue with the current tab’s in-memory choice.
  }
  window.dispatchEvent(new Event(event))
}
export function systemLanguage() {
  return /^zh(?:[-_]|$)/i.test(navigator.language) ? 'zh' : 'en'
}
export function language() {
  const value = preference()
  return value === 'system' ? systemLanguage() : value
}
export const locale = () => (language() === 'zh' ? 'zh-CN' : 'en-US')
export const tr = (zh: string, en: string) => (language() === 'zh' ? zh : en)

function subscribe(update: () => void) {
  const listeners = ['languagechange', event]
  for (const name of listeners) window.addEventListener(name, update)
  return () => {
    for (const name of listeners) window.removeEventListener(name, update)
  }
}
export const usePreference = () => useSyncExternalStore(subscribe, preference)
export const useLanguage = () => useSyncExternalStore(subscribe, language)
