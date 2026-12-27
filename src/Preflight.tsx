import { useState } from 'react'
import { tr, language } from './i18n'
import { inferRules, describeRules, mergeRules, validateRules } from '../server/acceptance.mjs'
import { Tick } from './ui'

const defaults = {
  enabled: false,
  autoRules: true,
  autoRepair: true,
  sharedCache: true,
  reuseAudits: true,
  receiptDays: 7,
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

export function usePreflight(prompt: string) {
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
  const criteria = options.enabled && options.autoRules ? inferRules(prompt.trim()) : {}
  const preview: string[] = describeRules(criteria, language() === 'en')
  let autoConflict = false
  if (preview.length && !invalidPhrases && !invalidCount && !invalidLength && !conflict) {
    try {
      mergeRules(validateRules(rules), criteria)
    } catch {
      autoConflict = true
    }
  }
  return {
    options,
    preview,
    autoConflict,
    update,
    reset: () => setOptions(defaults),
    rules: Object.keys(rules).length ? rules : undefined,
    invalid: invalidLength || invalidPhrases || invalidCount || conflict || autoConflict,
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
  const auto = tr('自动提取验收条件', 'Extract acceptance criteria')
  const repair = tr('本地自动纠错', 'Automatic local correction')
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
                '本机模型核对任务、历史材料和未决意见后拟稿。规则校验通过后，Codex 和 Gemini CLI 各自终审。',
                'A local model checks the task, history and open issues and drafts a response. After validation, Codex and Gemini CLI review independently.',
              )}
            </p>
          )}
          {enabled && (
            <p>
              {tr(
                '有未决意见时，旧稿正文保留在工作台。自动拟稿可省略已退回的示例和建议，终审仍收到完整意见。关闭增量交接可带入旧稿。',
                'With open issues, local drafting may omit rejected examples and suggestions. Both reviewers receive the full issues. The old draft stays in the workspace unless you turn off incremental handoff.',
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
            className={'choice ' + (options.autoRules ? 'on' : '')}
            aria-label={auto}
            aria-pressed={options.autoRules}
            onClick={() => update({ autoRules: !options.autoRules })}
          >
            <div>
              <b>{auto}</b>
              <p>
                {options.autoRules
                  ? state.preview.length
                    ? tr(
                        '仅从本轮任务提取，不读取历史意见里的指令。',
                        'Check the criteria extracted from this task before sending.',
                      )
                    : tr(
                        '未发现明确的格式或数量要求。仍可手动设置校验规则。',
                        'No explicit format or quantity detected. You can still set rules manually.',
                      )
                  : tr('仅使用手动填写的校验规则。', 'Use only manually specified rules.')}
              </p>
            </div>
            <Tick on={options.autoRules} />
          </button>
          {!!state.preview.length && (
            <div className="acceptance-preview">
              <b>
                {tr('验收条件预览', 'Acceptance preview')} · {state.preview.length}
              </b>
              <ul>
                {state.preview.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <p className="muted">
                {tr(
                  '场景和操作用于指导拟稿，语义由两位终审员判断。提取不准确时可关闭自动提取。',
                  'Topics and operations guide drafting. Both reviewers judge meaning. Turn extraction off if the preview is inaccurate.',
                )}
              </p>
            </div>
          )}
          {state.autoConflict && (
            <p className="warn" role="alert">
              {tr(
                '自动条件与手动规则冲突或超出上限。请调整规则或关闭自动提取。',
                'Automatic and manual rules conflict or exceed limits. Edit the rules or disable extraction.',
              )}
            </p>
          )}
          <button
            className={'choice ' + (options.autoRepair ? 'on' : '')}
            aria-label={repair}
            aria-pressed={options.autoRepair}
            onClick={() => update({ autoRepair: !options.autoRepair })}
          >
            <div>
              <b>{repair}</b>
              <p>
                {options.autoRepair
                  ? tr(
                      '先修正可安全处理的格式问题。初稿仍不合格时，最多再调用 1 次本机模型，计入预算。仍失败则停止，不发送终审。',
                      'Fix safe formatting issues first. If the draft still fails, allow one additional budgeted local call. A second failure stops before review.',
                    )
                  : tr('本地校验不通过时直接停止。', 'Stop immediately when local checks fail.')}
              </p>
            </div>
            <Tick on={options.autoRepair} />
          </button>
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
                      '保留双审通过的最终稿（含成员修订稿）。内容、模型和连接一致时可跳过本地拟稿。',
                      'Keep the final draft approved by both reviewers, including any revisions. Matching content, models and connections can skip local drafting.',
                    )
                  : tr(
                      '本次重新拟稿，不读写共享缓存。',
                      'Draft locally again without reading or writing shared cache entries.',
                    )}
              </p>
            </div>
            <Tick on={options.sharedCache} />
          </button>
          {options.sharedCache && (
            <button
              className={'choice ' + (options.reuseAudits ? 'on' : '')}
              aria-label={tr('复用审计凭证', 'Reuse audit receipts')}
              aria-pressed={options.reuseAudits}
              onClick={() => update({ reuseAudits: !options.reuseAudits })}
            >
              <div>
                <b>{tr('复用审计凭证', 'Reuse audit receipts')}</b>
                <p>
                  {options.reuseAudits
                    ? tr(
                        '相同任务和稿件通过本地校验后，复用有效凭证，模型调用为 0。时效敏感或登录账号有变化时请关闭。',
                        'Use a valid receipt for an identical task and draft after local checks, with zero model calls. Turn this off for time-sensitive work or account changes.',
                      )
                    : tr(
                        '即使命中缓存，也重新请求两份独立意见。',
                        'Collect two new votes even on a cache hit.',
                      )}
                </p>
              </div>
              <Tick on={options.reuseAudits} />
            </button>
          )}
          {options.sharedCache && (
            <div className="receipt-duration">
              <label>
                {tr('凭证保存时长', 'Receipt lifetime')}
                <select
                  value={options.receiptDays}
                  onChange={(e) => update({ receiptDays: Number(e.target.value) })}
                >
                  <option value={0}>{tr('仅本次运行 · 15 分钟', 'Session only · 15 minutes')}</option>
                  {[1, 7, 30].map((days) => (
                    <option key={days} value={days}>
                      {tr(`本机保存 ${days} 天`, `On this computer · ${days} ${days === 1 ? 'day' : 'days'}`)}
                    </option>
                  ))}
                </select>
              </label>
              <p className="muted">
                {options.receiptDays
                  ? tr(
                      '重启后可恢复原 CLI 连接与有效凭证，不保存登录凭据。命中不续期。需要最新判断时请关闭复用。',
                      'Restore the original CLI connections and valid receipts on restart. Login credentials are excluded. Hits do not extend expiry. Disable reuse for fresh decisions.',
                    )
                  : tr('凭证只在本次运行内有效，退出即清除。', 'Receipts stay in memory and expire on exit.')}
              </p>
            </div>
          )}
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
