import { UIAbility, Want } from '@kit.AbilityKit'
import { window } from '@kit.ArkUI'

export default class EntryAbility extends UIAbility {
  onCreate(want: Want): void {
    AppStorage.setOrCreate('inviteURI', want.uri ?? '')
  }
  onNewWant(want: Want): void {
    if (want.uri) AppStorage.setOrCreate('inviteURI', want.uri)
  }
  onWindowStageCreate(stage: window.WindowStage): void {
    try {
      stage.loadContent('pages/Index').catch(() => { console.error('AIHook could not load the call screen') })
    } catch (_) { console.error('AIHook could not create the call screen') }
  }
  onBackground(): void {
    AppStorage.setOrCreate('inBackground', true)
  }
  onForeground(): void {
    AppStorage.setOrCreate('inBackground', false)
  }
}
