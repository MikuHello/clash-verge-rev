// @vitest-environment jsdom
import { invoke } from '@tauri-apps/api/core'
import i18n from 'i18next'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { initReactI18next } from 'react-i18next'
import { expect, test, vi } from 'vitest'

import { DnsPrivacy } from '@/components/setting/mods/dns-privacy'
import settings from '@/locales/zh/settings.json'
import type { Preview } from '@/services/dns-privacy'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@/services/query-client', () => ({ revalidateQueries: vi.fn() }))
vi.mock('@/components/setting/mods/dns-viewer', () => ({
  DnsViewer: () => null,
}))

test('review shared DNS changes and explicitly opt a custom profile out before applying', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  await i18n
    .use(initReactI18next)
    .init({ lng: 'zh', resources: { zh: { translation: { settings } } } })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const preview: Preview = {
    token: 'T',
    sharedChanged: true,
    verified: false,
    runtime: null,
    plan: {
      fields: [
        {
          path: 'dns.nameserver',
          before: ['192.0.2.3'],
          after: ['https://dns.google/dns-query'],
          status: 'risk',
          reasons: ['plaintext'],
        },
      ],
      shared: {},
      tun: {},
    },
    profiles: [
      {
        uid: 'a',
        name: 'Office',
        current: true,
        enabled: true,
        special: true,
        pending: false,
        original: {},
        before: {},
        after: {},
      },
    ],
  }
  vi.mocked(invoke)
    .mockResolvedValueOnce(preview)
    .mockResolvedValueOnce({
      saved: ['a'],
      verified: false,
      runtime: null,
      listener_unverified: false,
    })
  const button = (label: string) =>
    Array.from(document.querySelectorAll('button')).find((el) =>
      el.textContent.includes(label),
    )!
  try {
    await act(async () => root.render(<DnsPrivacy openTun={() => {}} />))
    await act(async () => button('检查').click())
    const dialog = document.querySelector('[role="dialog"]')!
    await act(async () => button('共享 DNS').click())
    expect(dialog.textContent).toContain('当前配置 · 发现风险 · 明文解析')
    expect(dialog.textContent).toContain('待确认 1 个订阅')
    expect(dialog.textContent).toContain('Office')
    expect(dialog.textContent).toContain('主 DNS 服务器将改为 Google (DoH)')
    expect(dialog.textContent).toContain(
      '当前已使用共享 DNS，继续使用将切换到新配置',
    )
    expect(dialog.textContent).toContain(
      '应用后，0 个订阅将使用共享 DNS，待确认的另计',
    )
    expect(button('一键应用').disabled).toBe(true)
    await act(async () =>
      dialog
        .querySelector<HTMLInputElement>('input[type="radio"][value="false"]')!
        .click(),
    )
    expect(button('一键应用').disabled).toBe(false)
    await act(async () => button('一键应用').click())
    expect(invoke).toHaveBeenCalledTimes(2)
    expect(invoke).toHaveBeenLastCalledWith(
      'apply_dns_privacy',
      expect.objectContaining({
        token: 'T',
        choices: [{ uid: 'a', enabled: false }],
      }),
    )
    expect(dialog.textContent).toContain('已保存 1 个订阅')
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
