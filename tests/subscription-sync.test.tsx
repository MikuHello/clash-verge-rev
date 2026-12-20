// @vitest-environment jsdom
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'

import { SubscriptionSyncSetting } from '@/components/setting/mods/subscription-sync'
import { initializeLanguage } from '@/services/i18n'

test('binding from Settings masks both credentials and allows deferring a conflict without choosing a winner', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  await initializeLanguage('en')
  const actions: string[] = []
  mockIPC(
    (cmd, args) => {
      if (cmd !== 'subscription_sync') return
      const { action } = args as { action: { kind: string } }
      actions.push(action.kind)
      if (action.kind === 'bind') {
        expect(action).toMatchObject({
          token: 'test-token',
          password: 'sync-password',
        })
        return { state: 'conflict', bound: true, choices: [] }
      }
      return { state: 'unbound', bound: false, choices: [] }
    },
    { shouldMockEvents: true },
  )
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () => root.render(<SubscriptionSyncSetting />))
    await act(async () =>
      host.querySelector<HTMLElement>('[role=button]')?.click(),
    )
    const fields = document.querySelectorAll('input[type=password]')
    expect(fields).toHaveLength(2)
    await act(async () => {
      fields.forEach((field, index) => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          'value',
        )?.set?.call(field, index ? 'sync-password' : 'test-token')
        field.dispatchEvent(new Event('input', { bubbles: true }))
      })
    })
    const click = (label: string) => {
      const button = Array.from(document.querySelectorAll('button')).find(
        (b) => b.textContent === label,
      )
      expect(button).toBeDefined()
      button?.click()
    }
    await act(async () => click('Connect'))
    expect(document.body.textContent).toContain('Upload local version')
    expect(document.body.textContent).toContain('Download cloud version')
    await act(async () => click('Decide later'))
    expect(actions.filter((action) => action !== 'status')).toEqual(['bind'])
    expect(host.textContent).toContain('Conflict')
  } finally {
    await act(async () => root.unmount())
    host.remove()
    clearMocks()
    vi.unstubAllGlobals()
  }
})
