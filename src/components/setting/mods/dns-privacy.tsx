import { ChevronRightRounded, ExpandMoreRounded } from '@mui/icons-material'
import {
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Alert,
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
import { type ReactNode, useRef, useState } from 'react'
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
    n?: number | string,
  ) => t(`settings.dnsPrivacy.${key}` as const, { n })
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

function Section({
  title,
  hint,
  children,
  expanded = false,
}: {
  title: string
  hint?: string
  children: ReactNode
  expanded?: boolean
}) {
  return (
    <Accordion
      defaultExpanded={expanded}
      disableGutters
      elevation={0}
      sx={{
        bgcolor: 'transparent',
        '&:before': { display: 'none' },
        borderTop: 1,
        borderColor: 'divider',
      }}
    >
      <AccordionSummary
        expandIcon={<ExpandMoreRounded />}
        sx={{
          px: 0,
          '& .MuiAccordionSummary-content': {
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 1,
            mr: 1,
          },
        }}
      >
        <Typography component="span" variant="subtitle2">
          {title}
        </Typography>
        {hint && (
          <Typography component="span" variant="body2" color="text.secondary">
            {hint}
          </Typography>
        )}
      </AccordionSummary>
      <AccordionDetails sx={{ px: 0, pt: 0 }}>{children}</AccordionDetails>
    </Accordion>
  )
}

function useFieldName() {
  const { t: translate } = useTranslation()
  const t = useLabels()
  const names: Record<string, string> = {
    'dns.enable': t('dnsEnabled'),
    'dns.nameserver': t('primary'),
    'dns.default-nameserver': t('bootstrapServers'),
    'dns.fallback': t('fallback'),
    'dns.proxy-server-nameserver': t('proxyServers'),
    'dns.direct-nameserver': t('directServers'),
    'dns.nameserver-policy': t('policyServers'),
    'dns.proxy-server-nameserver-policy': t('proxyPolicy'),
    'dns.listen': translate('settings.modals.dns.fields.listen'),
    'tun.enable': translate('settings.modals.tun.title'),
    'tun.dns-hijack': t('intercept'),
    'tun.auto-route': translate('settings.modals.tun.fields.autoRoute'),
    'tun.route-exclude-address': t('excluded'),
    'tun.dns-mode': t('mode'),
    'tun.strict-route': translate('settings.modals.tun.fields.strictRoute'),
    'tun.auto-redirect': translate('settings.modals.tun.fields.autoRedirect'),
  }
  return (path: string) => {
    const [group, key, ...rule] = path.split('.')
    return [names[group + '.' + key] ?? t('more'), rule.join('.')]
      .filter(Boolean)
      .join(' · ')
  }
}
function readable(value: unknown, t: ReturnType<typeof useLabels>): string {
  if (value == null) return t('unset')
  if (typeof value === 'boolean') return t(value ? 'on' : 'off')
  if (Array.isArray(value))
    return value.length
      ? value.map((v) => readable(v, t)).join(', ')
      : t('empty')
  if (typeof value !== 'string') return t('technical')
  const provider = (Object.keys(providers) as Provider[]).find(
    (key) => providers[key] === value,
  )
  return provider ? t(provider) + ' (DoH)' : value
}
function Fields({
  fields,
  runtime = false,
}: {
  fields: Field[]
  runtime?: boolean
}) {
  const t = useLabels()
  const fieldName = useFieldName()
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
      <Box key={field.path} sx={{ py: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {fieldName(field.path)}
        </Typography>
        {diff && (
          <Typography variant="body2">
            <Box component="span" color="text.secondary">
              {readable(field.before, t)}
            </Box>{' '}
            → {readable(field.after, t)}
          </Typography>
        )}
        <Typography
          variant="body2"
          color={field.status === 'risk' ? 'warning.main' : 'text.secondary'}
        >
          {[
            t(field.status),
            ...field.reasons.map((reason) => reasons[reason] ?? t('unknown')),
          ].join(' · ')}
        </Typography>
        <details>
          <summary>{t('technical')}</summary>
          <code>{field.path}</code>
          <Values
            before={field.before}
            after={diff ? field.after : undefined}
          />
        </details>
      </Box>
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
    const title = [p.name || p.uid, p.current && t('current')]
      .filter(Boolean)
      .join(' · ')
    if (p.pending)
      return (
        <Alert key={p.uid} severity="error" sx={{ my: 1 }}>
          {title} — {t('pending')}
        </Alert>
      )
    return (
      <Box
        key={p.uid}
        ref={p === summary.required[0] ? nextRef : undefined}
        sx={{ py: 1.25, borderTop: 1, borderColor: 'divider' }}
      >
        <Typography variant="subtitle2">{title}</Typography>
        <Typography variant="body2" color="text.secondary">
          {required ? t('waiting') : status(p.enabled) + ' → ' + status(next)}
        </Typography>
        {p.special && (
          <RadioGroup
            row
            aria-label={title}
            value={required ? '' : String(next)}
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
        )}
        <details>
          <summary>{required ? t('previewShared') : t('compare')}</summary>
          <Values before={p.before} after={next ? p.after : p.original} />
        </details>
        {p.special && (
          <details>
            <summary>{t('original')}</summary>
            <Values before={p.original} />
          </details>
        )}
      </Box>
    )
  }
  const nextRef = useRef<HTMLDivElement>(null)
  const review = t('review', summary.required.length)
  const fieldName = useFieldName()
  const changes = planned.filter(changed)
  const primary = changes.find((f) => f.path === 'dns.nameserver')
  const others = changes
    .filter((f) => f !== primary)
    .map((f) => fieldName(f.path))
  if (summary.changed) others.push(t('profileChange'))
  const remaining = special.filter(
    (p) => !p.pending && !(p.enabled && preview?.sharedChanged),
  )
  const affected = special.filter(
    (p) => !p.pending && p.enabled && preview?.sharedChanged,
  )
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
        sx={{
          '& .MuiDialog-paper': {
            m: { xs: 1, sm: 4 },
            width: { xs: 'calc(100% - 16px)', sm: '100%' },
            maxHeight: 'calc(100% - 32px)',
          },
        }}
        onClose={close}
        aria-labelledby="privacy-title"
      >
        <DialogTitle id="privacy-title">{t('title')}</DialogTitle>
        <DialogContent
          dividers
          sx={{
            fontSize: 14,
            overflowWrap: 'anywhere',
            '& summary': {
              cursor: 'pointer',
              py: 0.6,
              color: 'text.secondary',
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
              {t('saved', result.saved.length)} ·{' '}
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
              <Box sx={{ pb: 2 }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                  {hasChanges ? t('planned') : t('none')}
                </Typography>
                {primary && (
                  <Typography variant="body2">
                    {t('primaryChange', readable(primary.after, t))}
                  </Typography>
                )}
                {others.length > 0 && (
                  <Typography variant="body2">{others.join(' · ')}</Typography>
                )}
                <Typography variant="body2" color="text.secondary">
                  {t(
                    summary.required.length ? 'count' : 'confirmed',
                    summary.enabled - summary.required.length,
                  )}
                </Typography>
              </Box>
              {special.filter((p) => p.pending).map(renderProfile)}
              {(special.length > 0 || ordinary.some((p) => !p.enabled)) && (
                <Alert severity="warning" sx={{ mb: 1 }}>
                  {t('warning')}
                </Alert>
              )}
              {affected.length > 0 && (
                <>
                  <Typography
                    variant="subtitle1"
                    sx={{ my: 1, fontWeight: 600 }}
                  >
                    {summary.required.length ? review : t('special')}
                  </Typography>
                  {affected.map(renderProfile)}
                </>
              )}
              {remaining.length > 0 && (
                <Section
                  title={t(affected.length ? 'otherProfiles' : 'special')}
                >
                  {remaining.map(renderProfile)}
                </Section>
              )}
              {ordinary.length > 0 && (
                <Section title={t('ordinary', ordinary.length)}>
                  {ordinary.map(renderProfile)}
                </Section>
              )}
              {decisions.size > 0 && (
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{ my: 1 }}
                >
                  {t('reset')}
                </Typography>
              )}
              <Section
                title={t('shared')}
                hint={
                  dns.some(changed)
                    ? t('changeCount', dns.filter(changed).length)
                    : t('unchanged')
                }
                expanded={!affected.length}
              >
                <Fields fields={dns.filter(changed)} />
                <details open={!!options.presets.length}>
                  <summary>{t('custom')}</summary>
                  <Typography variant="body2" color="text.secondary">
                    {t('smart')} {options.presets.length > 0 && t('replace')}
                  </Typography>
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
                  fields={dns.filter((f) => !changed(f) && f.status !== 'safe')}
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
              </Section>
              <Section
                title={t('tun')}
                hint={
                  tun.some(changed)
                    ? t('changeCount', tun.filter(changed).length)
                    : tun.some((f) => f.status !== 'na')
                      ? t('unchanged')
                      : t('na')
                }
                expanded={tun.some(changed) && !affected.length}
              >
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
              </Section>
              {details}
              <Typography variant="caption" color="text.secondary">
                {t('scope')}
              </Typography>
            </Box>
          )}
        </DialogContent>
        <DialogActions
          sx={{
            flexWrap: 'wrap',
            px: 2,
            py: 1.5,
            '& .MuiButton-text': { color: 'text.primary' },
          }}
        >
          <Typography
            sx={{ mr: 'auto', width: { xs: '100%', sm: 'auto' } }}
            variant="caption"
            role="status"
          >
            {busy
              ? t(busy === 'test' ? 'testing' : busy)
              : preview &&
                (summary.blocked
                  ? t(summary.blocked)
                  : !hasChanges && t('none'))}
          </Typography>
          {affected.length > 1 && !!summary.required.length && (
            <Button
              disabled={!!busy}
              onClick={() => nextRef.current?.querySelector('input')?.focus()}
            >
              {t('next')}
            </Button>
          )}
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
