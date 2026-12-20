import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { test } from 'node:test'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const source = (file) => read('entry/src/main/ets/' + file + '.ets')
const moduleText = stripTypeScriptTypes(source('nearby/Language'))
const { frameCounts, joinNotice, label, languageFor, statusText } =
  await import('data:text/javascript,' + encodeURIComponent(moduleText))

test('system follows Chinese regional variants and defaults other languages to English', () => {
  for (const language of ['zh', 'zh-Hans-CN', 'zh-Hant', 'ZH_HK']) {
    assert.equal(languageFor('system', language), 'zh-CN')
    assert.equal(languageFor('en-US', language), 'en-US')
  }
  for (const language of ['en-US', 'ja', 'ar-EG', '']) {
    assert.equal(languageFor('system', language), 'en-US')
    assert.equal(languageFor('zh-CN', language), 'zh-CN')
  }
})

test('all Chinese UI and client diagnostic strings have English translations', () => {
  for (const file of ['pages/Index', 'nearby/Channel', 'nearby/Discovery', 'nearby/Usb', 'nearby/Speech', 'nearby/Voice']) {
    for (const [, text] of source(file).matchAll(/'([^'\n]*\p{Script=Han}[^'\n]*)'/gu)) {
      if (text === '简体中文') continue
      assert.equal(label('zh-CN', text), text)
      assert.doesNotMatch(label('en-US', text), /\p{Script=Han}/u, file + ' — ' + text)
    }
  }
})

test('protocol messages and numeric speech errors switch without changing user content', () => {
  assert.equal(statusText('en-US', '已拒绝来电'), 'Call declined')
  assert.equal(statusText('en-US', '提交音频失败。 (1002)'), 'Could not process the audio. (1002)')
  assert.equal(statusText('zh-CN', '提交音频失败。 (1002)'), '提交音频失败。 (1002)')
  assert.equal(statusText('en-US', '未知消息 (123)'), '未知消息 (123)')
  assert.equal(statusText('en-US', 'constructor'), 'constructor')
  assert.ok(joinNotice('en-US', '附近设备').includes('附近设备'))
  assert.match(frameCounts('en-US', 3, 5), /sent 3.*Played 5/)
  assert.equal(frameCounts('zh-CN', -1, 0), '等待音频…')
})

test('launcher labels and microphone permission reasons include English and Chinese', () => {
  for (const root of ['AppScope', 'entry/src/main']) {
    const strings = (locale) => JSON.parse(read(root + '/resources/' + locale + '/element/string.json')).string
    const base = strings('base')
    const zh = strings('zh')
    assert.deepEqual(base.map((x) => x.name), zh.map((x) => x.name))
    for (const { value } of base) assert.doesNotMatch(value, /\p{Script=Han}/u)
    for (const { value } of zh) assert.match(value, /\p{Script=Han}/u)
  }
})
