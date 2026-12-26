import { stripVTControlCharacters } from 'node:util'
import { quotaDiagnostic, quotaError } from './quota.mjs'

const notice = '请求过于频繁，请稍后再试'

export class RateLimit extends Error {
  constructor(message = notice, retryAt = undefined) {
    super(message)
    this.name = 'RateLimit'
    this.retryAt = retryAt
  }
}

function afterSeconds(seconds) {
  const when = Date.now() + Math.ceil(Number(seconds) * 1000)
  return Number(seconds) > 0 && when <= 8.64e15 ? when : undefined
}

export function retryAt(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return
  const header = String(value).trim()
  if (/^\d+$/.test(header)) return afterSeconds(header)
  // Date.parse also accepts arbitrary numbers and local dates. Accept only
  // the HTTP wire format here to avoid turning malformed delays into dates.
  if (!/^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/i.test(header)) return
  const stamp = Date.parse(header)
  if (stamp > Date.now() && new Date(stamp).toUTCString().toLowerCase() === header.toLowerCase()) return stamp
}

const terminal = [
  /insufficient[_ ](?:quota|credits|balance|funds|tokens)|billing|balance is|payment[_ ]required|usage limit|(?:hit|reached) your limit/i,
  /(?:tokens?|credits?) (?:balance|remaining)\s*(?::|is)\s*0\b|(?:^|\s)0 (?:tokens?|credits?) (?:left|remaining)/i,
  /(?:out[_ ]of|no(?: available| remaining)?)[_ ](?:tokens|credits)|(?:credits?|tokens?|quota)[_ ](?:are |have been )?(?:exhausted|depleted)/i,
  /per[ _-]?day|daily (?:limit|quota)|余额|充值|(?:额度|tokens?)\s*已?(?:用尽|用完|耗尽|不足|为零|为0)|(?:没有?|无)\s*(?:可用)?\s*tokens?|每日|每天/i,
]
const perMinute = /(?:requests?|tokens?)[_ -]?per[_ -]?minute(?:per|[_ -]limit exceeded)/i
const temporary = [
  /(?:^|\b(?:http(?:\/[\d.]+)?|status(?: code)?|error|code)["' :=]+)429\b/im,
  /\btoo many requests\b|\brate[ _-]?limit(?:[ _-](?:exceeded|error|reached)|ed)\b/i,
  /(?:请求|访问|操作)(?:次数)?(?:过于|太)?(?:频繁|过多)|(?:请求|访问)(?:频率|速率)(?:过高|超限)|触发限流/,
]

// Provider diagnostics only. Prefer the caller's billing/credit stop signal,
// never expose the diagnostic, and never infer a delay from a quota value.
export function rateLimit(text, name) {
  if (typeof text === 'string') {
    text = stripVTControlCharacters(text).trim()
    if (text.startsWith('{') && text.endsWith('}')) {
      try {
        text = JSON.parse(text)
      } catch {
        // Some CLIs prefix or concatenate diagnostics.
      }
    }
  }
  if (text && typeof text === 'object') {
    if (quotaError(text)) return
    const error = text.error ?? (text.is_error ? text.result : text)
    if (typeof error === 'string') text = error
    else if (
      typeof error?.message === 'string' ||
      error?.code ||
      error?.status ||
      ['rate_limit_error', 'rate_limit_exceeded'].includes(error?.type)
    )
      text = JSON.stringify(error)
    else return
  }
  if (typeof text !== 'string' || quotaDiagnostic(text)) return
  // Gemini also prepends its generic billing advice to explicit RPM errors.
  // Only remove this exact sentence. Additional terminal signals still win.
  if (perMinute.test(text))
    text = text.replace(/You exceeded your current quota, please check your plan and billing details\./gi, '')
  else if (
    /quota exceeded|exceeded your (?:current )?quota/i.test(text) ||
    !temporary.some((pattern) => pattern.test(text))
  )
    return
  if (terminal.some((pattern) => pattern.test(text))) return
  const seconds =
    /(?:retry[-_ ]after|retryDelay|retry in|try again in)["'\s:=]*(\d+(?:\.\d+)?)\s*(?:s(?:ec(?:onds?)?)?\b|(?=["',}]|$))/im.exec(
      text,
    )?.[1] ?? /(\d+(?:\.\d+)?)\s*秒后(?:再试|重试)/.exec(text)?.[1]
  return new RateLimit(name ? name + ' ' + notice : notice, afterSeconds(seconds))
}
