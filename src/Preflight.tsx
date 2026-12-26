import { useState } from 'react'
import { tr } from './i18n'
import { Tick } from './ui'

const defaults = {
  enabled: false,
  sharedCache: true,
  required: '',
  forbidden: '',
  phrase: '',
  exact: '',
  maxChars: '',
  json: false,
}

const phrases = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

const invalidPhrase = (phrase: string) => Array.from(phrase).length > 100 || /[\r\n\0]/.test(phrase)

export function usePreflight() {
  const [options, setOptions] = useState(defaults)
  const update = (patch: Partial<typeof defaults>) => setOptions((current) => ({ ...current, ...patch }))
  const required = phrases(options.required)
  const forbidden = phrases(options.forbidden)
  const invalidPhrases = [required, forbidden].some((list) => list.length > 8 || list.some(invalidPhrase))
  const phrase = options.phrase.trim()
  const exact = Number(options.exact)
  const hasCount = options.phrase !== '' || options.exact !== ''
  const invalidCount =
    hasCount && (!phrase || invalidPhrase(phrase) || !/^\d+$/.test(options.exact) || exact < 1 || exact > 100)
  const maxChars = Number(options.maxChars)
  const invalidLength =
    options.maxChars !== '' && (!/^\d+$/.test(options.maxChars) || maxChars < 1 || maxChars > 65536)
  const conflicts = (word: string, times: number) =>
    (options.maxChars && !invalidLength && Array.from(word).length * times > maxChars) ||
    forbidden.some((banned) => word.includes(banned))
  const conflict =
    required.some((word) => conflicts(word, 1)) || (hasCount && !invalidCount && conflicts(phrase, exact))
  const rules = {
    ...(required.length && { required }),
    ...(forbidden.length && { forbidden }),
    ...(hasCount && !invalidCount && { count: { phrase, exact } }),
    ...(options.maxChars && { maxChars }),
    ...(options.json && { json: true }),
  }
  return {
    options,
    update,
    reset: () => setOptions(defaults),
    rules: Object.keys(rules).length ? rules : undefined,
    invalid: invalidLength || invalidPhrases || invalidCount || conflict,
    invalidLength,
    invalidPhrases,
    invalidCount,
    conflict,
  }
}

export function PreflightOptions({
  model,
  state,
}: {
  model?: string
  state: ReturnType<typeof usePreflight>
}) {
  const { options, update, invalidLength, invalidPhrases, invalidCount, conflict } = state
  const label = tr('本地预审', 'Local preflight')
  const cache = tr('共享上下文缓存', 'Shared context cache')
  const enabled = options.enabled && !!model
  return (
    <div className="budget-options">
      <button
        className={'choice ' + (enabled ? 'on' : '')}
        aria-label={label}
        aria-pressed={enabled}
        disabled={!model}
        onClick={() => update({ enabled: !enabled })}
      >
        <div>
          <b>
            {label}
            {model && ' · Ollama · ' + model}
          </b>
          {model && (
            <p>
              {tr(
                '本机模型一次核对原任务、历史材料和未决意见并拟稿。规则校验通过后，Codex 和 Gemini CLI 各自终审。',
                'A local model checks the task, history and open issues and drafts once. After validation, Codex and Gemini CLI review independently.',
              )}
            </p>
          )}
          {enabled && (
            <p>
              {tr(
                '有未决意见时，增量交接只带入旧目标和完整意见（含证据）。旧稿正文保留在工作台，关闭增量交接才会发送。',
                'With open issues, incremental handoff carries over only the earlier goal and all original feedback, including evidence. The old draft stays in the workspace unless you turn off incremental handoff.',
              )}
            </p>
          )}
        </div>
        <Tick on={enabled} />
      </button>
      {!model && (
        <p className="muted">
          {tr(
            '在主机设置环境变量 AIHOOK_PREFLIGHT_MODEL 指向本机 Ollama 模型，重启工作台后即可启用。',
            'Set AIHOOK_PREFLIGHT_MODEL on the host to a local Ollama model and restart the workspace to enable preflight.',
          )}
        </p>
      )}
      {enabled && (
        <>
          <button
            className={'choice ' + (options.sharedCache ? 'on' : '')}
            aria-label={cache}
            aria-pressed={options.sharedCache}
            onClick={() => update({ sharedCache: !options.sharedCache })}
          >
            <div>
              <b>{cache}</b>
              <p>
                {options.sharedCache
                  ? tr(
                      '双审通过的最终稿（含成员修订稿）在本进程内保留 15 分钟。内容和原连接完全相同时跳过本地拟稿，仍由两位终审员重新审阅。',
                      'Keep the final draft approved by both reviewers, including any revisions, in this process for 15 minutes. Identical content and connections let you skip local drafting. Both reviewers vote again each time.',
                    )
                  : tr(
                      '本次重新拟稿，不读写共享缓存。',
                      'Draft locally again without reading or writing shared cache entries.',
                    )}
              </p>
            </div>
            <Tick on={options.sharedCache} />
          </button>
          <details className="preflight-rules">
            <summary>
              {tr('校验规则', 'Validation rules')}
              {state.rules && ' · ' + Object.keys(state.rules).length}
            </summary>
            <div className="budget-options">
              <p className="muted">
                {tr(
                  '每行一个短语，区分大小写。两组各最多 8 条，每条最多 100 个字符。',
                  'One case-sensitive phrase per line. Up to 8 per list and 100 characters per phrase.',
                )}
              </p>
              {(['required', 'forbidden'] as const).map((key) => (
                <label key={key}>
                  {key === 'required'
                    ? tr('必含短语', 'Required phrases')
                    : tr('禁用短语', 'Forbidden phrases')}
                  <textarea
                    rows={2}
                    value={options[key]}
                    onChange={(event) => update({ [key]: event.target.value })}
                  />
                </label>
              ))}
              <div role="group" aria-labelledby="count-label" className="budget-options">
                <b id="count-label">{tr('短语出现次数', 'Phrase occurrences')}</b>
                <div className="budget-fields">
                  <label>
                    {tr('计数短语', 'Phrase to count')}
                    <input
                      placeholder={tr('步骤', 'Step')}
                      value={options.phrase}
                      aria-invalid={invalidCount}
                      onChange={(event) => update({ phrase: event.target.value })}
                    />
                  </label>
                  <label>
                    {tr('准确次数', 'Exact count')}
                    <input
                      inputMode="numeric"
                      placeholder="2"
                      value={options.exact}
                      aria-invalid={invalidCount}
                      onChange={(event) => update({ exact: event.target.value })}
                    />
                  </label>
                </div>
                <p className="muted">
                  {tr(
                    '按字面匹配，区分大小写，重叠部分不重复计数。例如「步骤」恰好出现 2 次。',
                    'Count literal, case-sensitive matches without overlap. For example, “Step” must appear exactly twice.',
                  )}
                </p>
              </div>
              <label>
                {tr('字数上限', 'Character limit')}
                <input
                  inputMode="numeric"
                  value={options.maxChars}
                  placeholder={tr('1–65,536，留空不限', '1–65,536 or blank for no limit')}
                  aria-invalid={invalidLength}
                  onChange={(event) => update({ maxChars: event.target.value })}
                />
              </label>
              <label className="row">
                <input
                  type="checkbox"
                  checked={options.json}
                  onChange={(event) => update({ json: event.target.checked })}
                />
                {tr('要求完整合法的 JSON', 'Require a complete, valid JSON document')}
              </label>
            </div>
          </details>
          {invalidPhrases && (
            <p className="warn" role="alert">
              {tr(
                '每组最多 8 条短语，每条最多 100 个字符。',
                'Use up to 8 phrases per list, each no longer than 100 characters.',
              )}
            </p>
          )}
          {invalidCount && (
            <p className="warn" role="alert">
              {tr(
                '请同时填写计数短语（1–100 个字符）和准确次数（1–100 的整数），或都留空。',
                'Enter a phrase of 1–100 characters and a whole count from 1 to 100, or leave both blank.',
              )}
            </p>
          )}
          {invalidLength && (
            <p className="warn" role="alert">
              {tr('字数上限须为 1–65,536 的整数。', 'Enter a whole number from 1 to 65,536.')}
            </p>
          )}
          {conflict && (
            <p role="alert" className="warn">
              {tr(
                '必含短语或计数短语超出字数上限，或包含禁用短语。',
                'A required or counted phrase exceeds the character limit or contains a forbidden phrase.',
              )}
            </p>
          )}
        </>
      )}
    </div>
  )
}
