import { computed } from 'vue'
import { createI18n } from 'vue-i18n'
import enUS from './locales/en-US'
import zhCN from './locales/zh-CN'
import zhTW from './locales/zh-TW'

export const SUPPORTED_LOCALES = ['zh-CN', 'zh-TW', 'en-US'] as const
export type Locale = (typeof SUPPORTED_LOCALES)[number]
export type MessageResources = Record<Locale, Record<string, string>>
export const DEFAULT_LOCALE: Locale = 'zh-CN'

export const messages: MessageResources = {
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  'en-US': enUS
}

export function createAppI18n(
  resources: MessageResources = messages,
  locale: Locale = DEFAULT_LOCALE
) {
  return createI18n({
    legacy: false,
    locale,
    fallbackLocale: DEFAULT_LOCALE,
    messages: resources,
    missingWarn: false,
    fallbackWarn: false
  })
}

export const i18n = createAppI18n()

export const currentLocale = computed<Locale>(() => i18n.global.locale.value as Locale)

export function setLocale(locale: Locale): void {
  i18n.global.locale.value = locale
}

export function t(key: string, params: Record<string, string | number> = {}): string {
  return i18n.global.t(key, params)
}
