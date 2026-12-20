import { Languages } from 'lucide-react'
import { tr, setPreference, usePreference, useLanguage, type Preference } from './i18n'

export function LanguagePicker({ compact = false }: { compact?: boolean }) {
  const value = usePreference()
  const current = useLanguage()
  const label = tr('语言', 'Language')
  return (
    <label className={compact ? 'language-quick' : 'choice language-choice'} title={label}>
      <Languages aria-hidden="true" size={18} />
      {compact ? (
        <span aria-hidden="true">{current === 'zh' ? '中' : 'EN'}</span>
      ) : (
        <b className="flex">{label}</b>
      )}
      <select aria-label={label} value={value} onChange={(e) => setPreference(e.target.value as Preference)}>
        <option value="system">{tr('跟随系统', 'System default')}</option>
        <option value="zh" lang="zh-CN">
          简体中文
        </option>
        <option value="en" lang="en">
          English
        </option>
      </select>
    </label>
  )
}
