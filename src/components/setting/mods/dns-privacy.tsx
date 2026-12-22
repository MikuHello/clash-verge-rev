import { ChevronRightRounded } from '@mui/icons-material'
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Radio,
  RadioGroup,
  Typography,
} from '@mui/material'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { DialogRef } from '@/components/base'
import {
  applyPrivacy,
  previewPrivacy,
  probePrivacy,
  runtimeStatus,
  probeTargets,
  providers,
  summarize,
  type Options,
  type Field,
  type Preview,
  type Provider,
} from '@/services/dns-privacy'
import { revalidateQueries } from '@/services/query-client'
import type { TranslationResources } from '@/types/generated/i18n-resources'

import { DnsViewer } from './dns-viewer'
import { SettingItem } from './setting-comp'

const defaults: Options = {
  presets: [],
  strengthenTun: false,
  restoreCertificate: false,
}
const errors = [
  'failed',
  'stale',
  'busy',
  'confirmation',
  'pending',
  'listenConflict',
  'restored',
  'restoreFailed',
] as const
function useLabels() {
  const { t } = useTranslation()
  return (
    key: keyof TranslationResources['translation']['settings']['dnsPrivacy'],
  ) => t(`settings.dnsPrivacy.${key}` as const)
}
const format = (value: unknown) =>
  Array.isArray(value) &&
  value.every((v) => typeof v === 'string') &&
  value.length
    ? value.join('\n')
    : (JSON.stringify(value, null, 2) ?? '—')
const changed = (field: Field) =>
  JSON.stringify(field.before) !== JSON.stringify(field.after)

function Values({ before, after }: { before: unknown; after?: unknown }) {
  const t = useLabels()
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit,minmax(min(185px,100%),1fr))',
        gap: 1,
        my: 0.5,
      }}
    >
      {(
        [
          ['before', before],
          ['after', after],
        ] as const
      ).map(([key, value]) =>
        key === 'after' && value === undefined ? null : (
          <Box
            key={key}
            sx={{ minWidth: 0, bgcolor: 'action.hover', borderRadius: 1, p: 1 }}
          >
            <Typography variant="caption" color="text.secondary">
              {t(key)}
            </Typography>
            <Box
              component="pre"
              sx={{ fontSize: 12, whiteSpace: 'pre-wrap', m: 0 }}
            >
              {format(value)}
            </Box>
          </Box>
        ),
      )}
    </Box>
  )
}

function Fields({
  fields,
  runtime = false,
}: {
  fields: Field[]
  runtime?: boolean
}) {
  const t = useLabels()
  const reasons: Record<string, string> = {
    disabled: t('disabled'),
    plaintext: t('plaintext'),
    bootstrap: t('bootstrap'),
    inherits: t('inherits'),
    proxyLoop: t('proxyLoop'),
    certificate: t('skip'),
    ecs: t('ecs'),
    route: t('route'),
    presetSkipped: t('presetSkipped'),
    listen: t('listen'),
    filter: t('filter'),
    policy: t('policy'),
    targeted: t('targeted'),
    autoRoute: t('autoRoute'),
    exclusions: t('exclusions'),
    strictRoute: t('strictRoute'),
    autoRedirect: t('autoRedirect'),
    native: t('native'),
    hijack: t('hijack'),
    tcp: t('tcp'),
  }
  return fields.map((field) => {
    const diff = !runtime && changed(field)
    return (
      <details key={field.path} open={diff}>
        <summary>
          {field.path} ·{' '}
          <Typography
            component="span"
            variant="body2"
            color={field.status === 'risk' ? 'warning.main' : 'text.secondary'}
          >
            {t(field.status)}{' '}
            {field.reasons
              .map((reason) => reasons[reason] ?? t('unknown'))
              .join(' · ')}
          </Typography>
        </summary>
        <Values before={field.before} after={diff ? field.after : undefined} />
      </details>
    )
  })
}

export function DnsPrivacy({ openTun }: { openTun: () => void }) {
  const t = useLabels()
  const dnsRef = useRef<DialogRef>(null)
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState(defaults)
  const [preview, setPreview] = useState<Preview>()
  const [busy, setBusy] = useState<'checking' | 'applying' | 'test'>()
  const [error, setError] = useState<(typeof errors)[number]>()
  const [result, setResult] =
    useState<Awaited<ReturnType<typeof applyPrivacy>>>()
  const [probes, setProbes] = useState<
    Awaited<ReturnType<typeof probePrivacy>>[]
  >([])
  const [decisions, setDecisions] = useState(() => new Map<string, boolean>())
  const generationRef = useRef(0)
  const close = () => {
    if (busy === 'applying') return
    generationRef.current++
    setOpen(false)
    setPreview(undefined)
  }
  const check = async (next: Options) => {
    const id = ++generationRef.current
    setOpen(true)
    setOptions(next)
    setBusy('checking')
    setError(undefined)
    setResult(undefined)
    setDecisions(new Map())
    setProbes([])
    try {
      const data = await previewPrivacy(next)
      if (id === generationRef.current) setPreview(data)
    } catch {
      if (id === generationRef.current) {
        setError('failed')
        setPreview(undefined)
      }
    } finally {
      if (id === generationRef.current) setBusy(undefined)
    }
  }
  const profiles = preview?.profiles ?? []
  const summary = summarize(profiles, !!preview?.sharedChanged, decisions)
  const special = profiles.filter((p) => p.special || p.pending)
  const ordinary = profiles.filter((p) => !p.special && !p.pending)
  const planned = preview?.plan.fields ?? []
  const dns = planned.filter((f) => !f.path.startsWith('tun.'))
  const tun = planned.filter((f) => f.path.startsWith('tun.'))
  const hasChanges =
    summary.changed || preview?.sharedChanged || tun.some(changed)
  const targets = preview ? probeTargets(preview.plan.shared) : []
  const canStrengthen = !tun.some((f) => f.reasons.includes('autoRoute'))
  const state = result ?? preview
  const fields = state?.runtime?.fields ?? []
  const runtime = runtimeStatus(!!state?.verified, fields)
  const details = state && (
    <details open={runtime !== 'safe'}>
      <summary>
        {state.verified ? t('runtime') : t('candidate')} · {t(runtime)}
      </summary>
      <Fields
        fields={
          state.verified ? fields : fields.filter((f) => f.status !== 'safe')
        }
        runtime
      />
    </details>
  )
  const apply = async () => {
    if (!preview || busy || summary.blocked || !hasChanges) return
    setBusy('applying')
    try {
      setResult(await applyPrivacy(options, preview.token, summary.choices))
    } catch (e) {
      setError(errors.find((code) => code === e) ?? 'failed')
    } finally {
      setPreview(undefined)
      setBusy(undefined)
      void revalidateQueries([
        ['getDnsOverride'],
        ['getVergeConfig'],
        ['getRuntimeConfig'],
      ])
    }
  }
  const test = async () => {
    const id = generationRef.current
    setBusy('test')
    const statuses = await Promise.all(
      targets.map((endpoint) =>
        probePrivacy(endpoint).catch(() => 'network' as const),
      ),
    )
    if (id === generationRef.current) {
      setProbes(statuses)
      setBusy(undefined)
    }
  }
  const toggle = (provider: Provider, checked: boolean) =>
    check({
      ...options,
      presets: checked
        ? [...options.presets, provider]
        : options.presets.filter((p) => p !== provider),
    })
  const status = (enabled: boolean) => t(enabled ? 'on' : 'off')
  const renderProfile = (p: Preview['profiles'][number]) => {
    const choice = decisions.get(p.uid)
    const next = p.special ? (choice ?? p.enabled) : true
    const required = summary.required.includes(p)
    return (
      <details key={p.uid} open={p === summary.required[0]}>
        <summary>
          {p.name || p.uid} {p.current && '· ' + t('current')} ·{' '}
          {p.pending
            ? t('pending')
            : status(p.enabled) + ' → ' + (required ? '?' : status(next))}
        </summary>
        {!p.pending && (
          <>
            {p.special && (
              <>
                <details>
                  <summary>{t('original')}</summary>
                  <Values before={p.original} />
                </details>
                <RadioGroup
                  value={choice === undefined ? '' : String(choice)}
                  onChange={(_, v) =>
                    setDecisions(new Map(decisions).set(p.uid, v === 'true'))
                  }
                >
                  <FormControlLabel
                    control={<Radio size="small" />}
                    value="true"
                    label={t('enable')}
                  />
                  <FormControlLabel
                    control={<Radio size="small" />}
                    value="false"
                    label={t('disable')}
                  />
                </RadioGroup>
              </>
            )}
            <Values
              before={p.before}
              after={required || next ? p.after : p.original}
            />
          </>
        )}
      </details>
    )
  }
  return (
    <>
      <DnsViewer ref={dnsRef} />
      <SettingItem label={t('title')}>
        <Button
          endIcon={<ChevronRightRounded />}
          onClick={() => check(defaults)}
        >
          {t('check')}
        </Button>
      </SettingItem>
      <Dialog
        open={open}
        fullWidth
        maxWidth="sm"
        onClose={close}
        aria-labelledby="privacy-title"
      >
        <DialogTitle id="privacy-title">{t('title')}</DialogTitle>
        <DialogContent
          dividers
          sx={{
            fontSize: 14,
            overflowWrap: 'anywhere',
            '& summary': { cursor: 'pointer', py: 0.7 },
            '& details details': { pl: 1.5 },
            '& > fieldset > details': {
              borderBottom: 1,
              borderColor: 'divider',
              py: 0.75,
            },
            '& .MuiFormControlLabel-label': { fontSize: 14 },
          }}
        >
          {error && (
            <Typography role="alert" color="error">
              {t(error)}
            </Typography>
          )}
          {result && (
            <Typography role="status">
              {t('saved')} · {result.saved.length} ·{' '}
              {result.verified ? t('loaded') : t('unknown')}
            </Typography>
          )}
          {result?.listener_unverified && (
            <Typography role="status" variant="body2">
              {t('listenUnverified')}
            </Typography>
          )}
          {result && details}
          {preview && (
            <Box
              component="fieldset"
              disabled={!!busy}
              sx={{ p: 0, m: 0, minWidth: 0, border: 0 }}
            >
              <Typography variant="body2">
                {t('count')} · {summary.enabled - summary.required.length}
                {summary.required.length > 0 && '–' + summary.enabled} /{' '}
                {profiles.length}
              </Typography>
              <details open>
                <summary>
                  <strong>{t('shared')}</strong> · {dns.filter(changed).length}
                </summary>
                <Typography variant="body2" color="text.secondary">
                  {options.presets.length ? t('replace') : t('smart')}
                </Typography>
                <details open={!!options.presets.length}>
                  <summary>{t('custom')}</summary>
                  {(Object.keys(providers) as Provider[]).map((provider) => (
                    <FormControlLabel
                      key={provider}
                      label={t(provider)}
                      control={
                        <Checkbox
                          size="small"
                          checked={options.presets.includes(provider)}
                          onChange={(_, checked) => toggle(provider, checked)}
                        />
                      }
                    />
                  ))}
                </details>
                <Fields
                  fields={dns.filter((f) => changed(f) || f.status !== 'safe')}
                />
                {dns.some((f) => !changed(f) && f.status === 'safe') && (
                  <details>
                    <summary>{t('safe')}</summary>
                    <Fields
                      fields={dns.filter(
                        (f) => !changed(f) && f.status === 'safe',
                      )}
                    />
                  </details>
                )}
                {dns.some((f) => f.reasons.includes('certificate')) && (
                  <FormControlLabel
                    label={t('restore')}
                    control={
                      <Checkbox
                        checked={options.restoreCertificate}
                        onChange={(_, checked) =>
                          check({ ...options, restoreCertificate: checked })
                        }
                      />
                    }
                  />
                )}
                <Box>
                  <Button
                    size="small"
                    onClick={() => {
                      close()
                      dnsRef.current?.open()
                    }}
                  >
                    {t('edit')}
                  </Button>
                  <Button
                    size="small"
                    disabled={!!busy || !targets.length}
                    onClick={test}
                  >
                    {t('test')}
                  </Button>
                  {probes.length
                    ? [...new Set(probes)].map((code) => t(code)).join(' · ')
                    : t('untested')}
                </Box>
                {targets.length > 0 && (
                  <Typography variant="caption">
                    {t('manual')}{' '}
                    {probes.some((s) => s !== 'ok') && t('routing')}
                  </Typography>
                )}
              </details>
              <details
                open={special.length > 0 || ordinary.some((p) => !p.enabled)}
              >
                <summary>
                  <strong>{t('profiles')}</strong> · {profiles.length}
                </summary>
                <Typography color="text.secondary" variant="body2">
                  {t('warning')}
                </Typography>
                {special.length > 0 && (
                  <Typography variant="subtitle2">
                    {t('special')} · {special.length}
                  </Typography>
                )}
                {special.map(renderProfile)}
                {ordinary.length > 0 && (
                  <details>
                    <summary>
                      {t('ordinary')} · {ordinary.length}
                    </summary>
                    {ordinary.map(renderProfile)}
                  </details>
                )}
              </details>
              <details open={tun.some(changed)}>
                <summary>
                  <strong>{t('tun')}</strong> ·{' '}
                  {tun.length && tun.some((f) => f.status !== 'na')
                    ? tun.filter(changed).length
                    : t('na')}
                </summary>
                <Fields fields={tun} />
                {canStrengthen &&
                  tun.some((f) =>
                    f.reasons.some((r) =>
                      ['strictRoute', 'autoRedirect', 'native'].includes(r),
                    ),
                  ) && (
                    <FormControlLabel
                      label={t('strengthen')}
                      control={
                        <Checkbox
                          checked={options.strengthenTun}
                          onChange={(_, checked) =>
                            check({ ...options, strengthenTun: checked })
                          }
                        />
                      }
                    />
                  )}
                <Button
                  size="small"
                  onClick={() => {
                    close()
                    openTun()
                  }}
                >
                  {t('edit')}
                </Button>
              </details>
              {details}
              <Typography variant="caption" color="text.secondary">
                {t('scope')}
              </Typography>
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap' }}>
          <Typography
            sx={{ mr: 'auto', pl: 1 }}
            variant="caption"
            role="status"
          >
            {busy
              ? t(busy)
              : preview &&
                (summary.blocked
                  ? t(summary.blocked)
                  : !hasChanges && t('none'))}
          </Typography>
          <Button disabled={busy === 'applying'} onClick={close}>
            {t('cancel')}
          </Button>
          <Button disabled={!!busy} onClick={() => check(options)}>
            {t('again')}
          </Button>
          {preview && (
            <Button
              variant="contained"
              disabled={!!busy || !!summary.blocked || !hasChanges}
              onClick={apply}
            >
              {t('apply')}
            </Button>
          )}
        </DialogActions>
      </Dialog>
    </>
  )
}
