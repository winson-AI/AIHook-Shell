import { stripVTControlCharacters } from 'node:util'

export const quotaMessage = '账号余额或可用 token 已耗尽，任务已停止'

const billingCode =
  /^(?:insufficient_(?:balance|quota|credits|funds|tokens)|billing_hard_limit_reached|credits_exhausted|out_of_tokens|payment_required)$/i
const notices = [
  /^(?:you(?:'ve| have) (?:hit|reached) your (?:usage )?limit|(?:claude (?:ai |code )?)?usage limit reached)(?:\b[., ·–—-].*)?$/i,
  /^(?:your )?(?:remaining |available )?(?:token|credit)s? (?:balance|remaining)\s*(?::|is)\s*0$/i,
  /^(?:(?:you(?:'re| are| have run)|you've run) )?out of (?:tokens|credits)$/i,
  /^no (?:available |remaining )?(?:credits|tokens)(?: left| remaining| available)?$/i,
  /^insufficient (?:account )?(?:credits|balance|funds)$/i,
  /^(?:your )?(?:credit |account )?balance is (?:zero|too low)(?: to access the Anthropic API)?$/i,
  /^(?:your )?(?:credits|tokens) (?:are |have been )?(?:exhausted|depleted)$/i,
  /^you exceeded your current quota, please check your plan and billing details$/i,
  /^(?:[您你]的?)?(?:当前)?(?:账号|账户|帐户)?(?:可用)?(?:余额|额度|点数|tokens?(?:余额|额度)?)(?:已经?)?(?:不足|用完|用尽|耗尽|为零|为0)了?$/i,
  /^(?:本|当前)?(?:账号|账户|帐户)?(?:没有?|已无)(?:可用)?tokens?(?:余额|额度)?了?$/i,
]

// Match only a standalone notice, never a keyword inside a discussion, prompt,
// token count, context length error or ordinary rate-limit diagnostic.
export function quotaNotice(value) {
  if (typeof value !== 'string' || value.length > 2048) return false
  const text = stripVTControlCharacters(value)
    .trim()
    .replace(/’/g, "'")
    .replace(/^(?:api error|error|warning|错误|警告)[:：]\s*/i, '')
    .replace(
      /[.,!，。！]\s*(?:please (?:go to|add|purchase|recharge|upgrade)|(?:add|buy|purchase) credits|请(?:充值|购买|升级|检查)).*$/i,
      '',
    )
    .replace(/[.!。！]$/, '')
  const normalized = /[\u4e00-\u9fff]/.test(text) ? text.replace(/\s/g, '') : text
  return notices.some((pattern) => pattern.test(normalized))
}

export function quotaError(payload) {
  const error = payload?.error ?? payload
  return (
    [error?.code, error?.status, error?.type, error?.data?.code, error?.data?.type].some(
      (code) => code === 402 || code === '402' || (typeof code === 'string' && billingCode.test(code)),
    ) ||
    quotaNotice(typeof error === 'string' ? error : error?.message) ||
    (payload?.is_error === true && quotaNotice(payload.result))
  )
}

// Only call this on raw provider diagnostics, not on generated answer JSON.
export function quotaDiagnostic(line) {
  if (/^(?:api error|http(?: error)?)[:\s]+402\b/i.test(line.trim())) return true
  const text = stripVTControlCharacters(line)
    .trim()
    .replace(/^(?:api error|error|warning)[:：]\s*(?:\d{3}\s+)?/i, '')
  if (/^api error[:：]\s*402\b/i.test(text)) return true
  if (billingCode.test(text) || quotaNotice(text)) return true
  if (!text.startsWith('{') || !text.endsWith('}')) return false
  try {
    return quotaError(JSON.parse(text))
  } catch {
    return false
  }
}
