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

test.each([
  { mode: 'keep', advanced: false },
  { mode: 'opt out', advanced: true },
])('$mode for a custom profile when optimizing DNS', async ({ advanced }) => {
  vi.mocked(invoke).mockReset()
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
          before: advanced
            ? ['https://dns.alidns.com/dns-query']
            : ['192.0.2.3'],
          after: ['https://dns.google/dns-query'],
          status: advanced ? 'safe' : 'risk',
          reasons: advanced ? [] : ['plaintext'],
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
        pinned: true,
        pending: false,
        original: {},
        before: {},
        after: {},
      },
    ],
  }
  if (!advanced)
    preview.plan.fields.push(
      {
        path: 'tun.enable',
        before: true,
        after: true,
        status: 'safe',
        reasons: [],
      },
      {
        path: 'tun.strict-route',
        before: false,
        after: false,
        status: 'notice',
        reasons: ['strictRoute'],
      },
    )
  vi.mocked(invoke)
    .mockResolvedValueOnce(preview)
    .mockResolvedValueOnce({
      saved: advanced ? ['a'] : [],
      verified: advanced,
      runtime: advanced
        ? {
            ...preview.plan,
            fields: [
              {
                path: 'tun.dns-hijack',
                before: ['any:53'],
                after: ['any:53'],
                status: 'risk',
                reasons: ['tcp'],
              },
            ],
          }
        : null,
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
    expect(dialog.textContent).toContain('DNS 加密')
    expect(dialog.textContent).toContain('可以优化')
    expect(dialog.textContent).not.toContain('共享配置')
    expect(dialog.textContent).toContain(advanced ? '无法确认' : '明文解析')
    expect(dialog.textContent).not.toContain('配置达标')
    expect(dialog.textContent?.includes('DNS 接管')).toBe(!advanced)
    expect(dialog.textContent).not.toContain('严格路由')
    expect(dialog.textContent).toContain('自动')
    expect(dialog.textContent).not.toContain('Office')
    expect(button('一键优化').disabled).toBe(false)
    if (advanced) {
      await act(async () => button('高级设置').click())
      await act(async () => button('订阅管理').click())
      expect(dialog.textContent).toContain('Office')
      expect(dialog.textContent).toContain('已固定')
      await act(async () =>
        dialog
          .querySelector<HTMLInputElement>(
            'input[type="radio"][value="false"]',
          )!
          .click(),
      )
      expect(button('一键优化').disabled).toBe(false)
    }
    await act(async () => button('一键优化').click())
    expect(invoke).toHaveBeenCalledTimes(2)
    expect(invoke).toHaveBeenLastCalledWith(
      'apply_dns_privacy',
      expect.objectContaining({
        token: 'T',
        options: {
          presets: [],
          strengthenTun: false,
          restoreCertificate: false,
        },
        choices: advanced ? [{ uid: 'a', enabled: false }] : [],
      }),
    )
    expect(dialog.textContent).toContain(
      advanced ? '已保存 · 更新 1 个订阅' : '设置已保存',
    )
    expect(dialog.textContent).toContain(
      advanced ? '当前订阅已加载' : '当前订阅未确认加载',
    )
    if (advanced) expect(dialog.textContent).toContain('接管不完整')
    expect(dialog.textContent?.includes('当前订阅保留原 DNS')).toBe(!advanced)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
