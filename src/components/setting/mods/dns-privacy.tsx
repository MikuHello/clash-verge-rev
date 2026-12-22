import { ChevronRightRounded, ExpandMoreRounded } from '@mui/icons-material'
import {
  Accordion,
  AccordionSummary,
  AccordionDetails,
  MenuItem,
  Select,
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
import { Switch } from '@/components/base/base-switch'
import { TooltipIcon } from '@/components/base/base-tooltip-icon'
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
}: {
  title: string
  hint?: string
  children: ReactNode
}) {
  return (
    <Accordion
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
            ...(diff && field.status === 'risk' ? [t('currentConfig')] : []),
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
  const [advanced, setAdvanced] = useState(false)
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState(defaults)
  const [preview, setPreview] = useState<Preview>()
  const [busy, setBusy] = useState<'checking' | 'applying' | 'test'>()
  const [error, setError] = useState<(typeof errors)[number]>()
  const [result, setResult] = useState<
    Awaited<ReturnType<typeof applyPrivacy>> & { currentKept: boolean }
  >()
  const [probes, setProbes] = useState<
    Awaited<ReturnType<typeof probePrivacy>>[]
  >([])
  const [decisions, setDecisions] = useState(() => new Map<string, boolean>())
  const generationRef = useRef(0)
  const close = () => {
    if (busy === 'applying') return
    generationRef.current++
    setAdvanced(false)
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

  const planned = preview?.plan.fields ?? []
  const dns = planned.filter((f) => !f.path.startsWith('tun.'))
  const tun = planned.filter((f) => f.path.startsWith('tun.'))
  const hasChanges =
    summary.changed || preview?.sharedChanged || tun.some(changed)
  const targets = preview ? probeTargets(preview.plan.shared) : []
  const canStrengthen = !tun.some((f) => f.reasons.includes('autoRoute'))
  const state = result ?? preview
  const fields = state?.runtime?.fields ?? planned
  const tunFields = fields.filter((f) => f.path.startsWith('tun.'))
  const source = !state?.runtime
    ? t('sharedConfig')
    : state.verified
      ? t('runtime')
      : t('config')
  const runtime = runtimeStatus(!!state?.verified, fields)
  const details = state?.runtime && fields.length > 0 && (
    <details>
      <summary>
        {state.verified ? t('runtime') : t('candidate')} · {t(runtime)}
      </summary>
      <Fields fields={fields} runtime />
    </details>
  )
  const apply = async () => {
    if (!preview || busy || summary.blocked || !hasChanges) return
    setBusy('applying')
    try {
      const report = await applyPrivacy(options, preview.token, summary.choices)
      setResult({
        ...report,
        currentKept: profiles.some(
          (p) => p.current && p.special && !decisions.has(p.uid),
        ),
      })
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
  const renderProfile = (p: Preview['profiles'][number]) => {
    const choice = p.special ? decisions.get(p.uid) : true
    const title = [p.name || p.uid, p.current && t('current')]
      .filter(Boolean)
      .join(' · ')
    if (p.pending)
      return (
        <Typography key={p.uid} color="error">
          {title} — {t('pending')}
        </Typography>
      )
    return (
      <Box key={p.uid} sx={{ py: 1 }}>
        <Typography variant="subtitle2">{title}</Typography>
        {p.pinned && (
          <Typography variant="body2" color="text.secondary">
            {t('pinned')}
          </Typography>
        )}
        {p.special ? (
          <RadioGroup
            row
            aria-label={title}
            value={String(choice ?? 'keep')}
            onChange={(_, v) => {
              const updates = new Map(decisions)
              if (v === 'keep') updates.delete(p.uid)
              else updates.set(p.uid, v === 'true')
              setDecisions(updates)
            }}
          >
            <FormControlLabel
              control={<Radio size="small" />}
              value="keep"
              label={t('keep')}
            />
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
        ) : (
          <Typography variant="body2">{t('enable')}</Typography>
        )}
        <details>
          <summary>{t('compare')}</summary>
          <Values
            before={p.before}
            after={
              choice === undefined ? p.before : choice ? p.after : p.original
            }
          />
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
  const fieldName = useFieldName()
  const strengthen =
    canStrengthen &&
    tun.find((f) =>
      f.reasons.some((r) =>
        ['strictRoute', 'autoRedirect', 'native'].includes(r),
      ),
    )
  const keeping = profiles.some(
    (p) => p.special && !p.pending && !decisions.has(p.uid),
  )
  const statusRow = (label: string, hint: string, group: Field[]) => {
    const status = runtimeStatus(!!state?.verified, group)
    const risks = group.filter((field) => field.status === 'risk')
    const reason = (
      ['disabled', 'plaintext', 'tcp', 'certificate'] as const
    ).find((key) => risks.some((field) => field.reasons.includes(key)))
    return (
      <SettingItem label={label} extra={<TooltipIcon title={hint} />}>
        <Typography
          variant="body2"
          color={status === 'risk' ? 'warning.main' : 'text.secondary'}
        >
          {t(
            reason === 'tcp'
              ? 'incomplete'
              : reason === 'certificate'
                ? 'skip'
                : (reason ?? status),
          )}
        </Typography>
      </SettingItem>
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
        maxWidth="xs"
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
        <DialogTitle id="privacy-title">
          {t('title')} <TooltipIcon title={t('scope')} />
        </DialogTitle>
        <DialogContent
          dividers
          sx={{
            fontSize: 14,
            overflowWrap: 'anywhere',
            '& summary': {
              cursor: 'pointer',
              py: 0.6,
              color: 'text.primary',
            },
            '& .MuiFormControlLabel-label': { fontSize: 14 },
          }}
        >
          {error && (
            <Typography role="alert" color="error">
              {t(error)}
            </Typography>
          )}
          {state && (
            <>
              <SettingItem
                label={
                  <strong role="status">
                    {result
                      ? result.saved.length
                        ? t('saved', result.saved.length)
                        : t('settingsSaved')
                      : hasChanges
                        ? t('planned')
                        : t(runtime)}
                  </strong>
                }
                extra={
                  <TooltipIcon
                    title={
                      state.verified
                        ? t('runtime')
                        : result
                          ? t('candidate')
                          : source + ' · ' + t('candidate')
                    }
                  />
                }
              />
              {result && (
                <Typography variant="body2">
                  {result.currentKept && t('currentKept') + ' · '}
                  {t(result.verified ? 'loaded' : 'unverified')}
                </Typography>
              )}
              {fields.length > 0 &&
                statusRow(
                  t('encryption'),
                  t('encryptionHint'),
                  fields.filter(
                    (f) => f.path.startsWith('dns.') && f.path !== 'dns.listen',
                  ),
                )}
              {tunFields.some((f) => f.status !== 'na') &&
                statusRow(t('takeover'), t('takeoverHint'), tunFields)}
            </>
          )}
          {result?.listener_unverified && (
            <Typography variant="body2">{t('listenUnverified')}</Typography>
          )}
          {result && details}
          {preview && (
            <Box
              component="fieldset"
              disabled={!!busy}
              sx={{ p: 0, m: 0, minWidth: 0, border: 0 }}
            >
              {keeping && (
                <SettingItem
                  label={t('special')}
                  extra={<TooltipIcon title={t('keepHint')} />}
                >
                  <Typography variant="body2" color="text.secondary">
                    {t('keep')}
                  </Typography>
                </SettingItem>
              )}
              <SettingItem
                label={t('custom')}
                extra={<TooltipIcon title={t('smart')} />}
              >
                <Select<(Provider | 'automatic')[]>
                  MenuProps={{
                    slotProps: {
                      paper: { sx: { border: 1, borderColor: 'divider' } },
                    },
                  }}
                  multiple
                  displayEmpty
                  size="small"
                  disabled={!!busy}
                  value={options.presets}
                  inputProps={{ 'aria-label': t('custom') }}
                  sx={{ minWidth: 120, maxWidth: '55%' }}
                  renderValue={(list) =>
                    list.length
                      ? list.map((p) => t(p)).join(', ')
                      : t('automatic')
                  }
                  onChange={(e) => {
                    const list = e.target.value
                    if (Array.isArray(list))
                      void check({
                        ...options,
                        presets: list.includes('automatic')
                          ? []
                          : list.filter((p) => p !== 'automatic'),
                      })
                  }}
                >
                  <MenuItem value="automatic">{t('automatic')}</MenuItem>
                  {(Object.keys(providers) as Provider[]).map((provider) => (
                    <MenuItem key={provider} value={provider}>
                      <Checkbox
                        checked={options.presets.includes(provider)}
                        size="small"
                      />
                      {t(provider)}
                    </MenuItem>
                  ))}
                </Select>
              </SettingItem>
              {dns.some((f) => f.reasons.includes('presetSkipped')) && (
                <Typography variant="body2" color="warning.main">
                  {t('presetSkipped')}
                </Typography>
              )}
              <Button
                fullWidth
                aria-expanded={advanced}
                sx={{
                  justifyContent: 'space-between',
                  px: 2,
                  py: 1,
                  color: 'text.primary',
                }}
                endIcon={
                  advanced ? <ExpandMoreRounded /> : <ChevronRightRounded />
                }
                onClick={() => setAdvanced(!advanced)}
              >
                {t('advanced')}
              </Button>
              {advanced && (
                <Box sx={{ px: 2 }}>
                  {strengthen && (
                    <SettingItem
                      label={fieldName(strengthen.path)}
                      extra={
                        <TooltipIcon
                          title={t(
                            strengthen.path === 'tun.strict-route'
                              ? 'strictRoute'
                              : strengthen.path === 'tun.auto-redirect'
                                ? 'autoRedirect'
                                : 'native',
                          )}
                        />
                      }
                    >
                      <Switch
                        checked={options.strengthenTun}
                        slotProps={{
                          input: { 'aria-label': fieldName(strengthen.path) },
                        }}
                        onChange={(_, checked) =>
                          check({ ...options, strengthenTun: checked })
                        }
                      />
                    </SettingItem>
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
                  {profiles.length > 0 && (
                    <Section
                      title={t('profiles')}
                      hint={String(profiles.length)}
                    >
                      <Typography variant="body2" color="text.secondary">
                        {t('warning')}
                      </Typography>
                      {profiles.map(renderProfile)}
                    </Section>
                  )}
                  <Section
                    title={t('compare')}
                    hint={t('changeCount', planned.filter(changed).length)}
                  >
                    <Typography variant="subtitle2">{t('shared')}</Typography>
                    <Fields fields={dns} />
                    <Button
                      onClick={() => {
                        close()
                        dnsRef.current?.open()
                      }}
                    >
                      {t('edit')}
                    </Button>
                    <Typography variant="subtitle2">{t('tun')}</Typography>
                    <Fields fields={tun} />
                    <Button
                      onClick={() => {
                        close()
                        openTun()
                      }}
                    >
                      {t('edit')}
                    </Button>
                  </Section>
                  {details}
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
                  {targets.length > 0 && (
                    <Typography sx={{ display: 'block' }} variant="caption">
                      {t('manual')}{' '}
                      {probes.some((s) => s !== 'ok') && t('routing')}
                    </Typography>
                  )}
                </Box>
              )}
              {decisions.size > 0 && (
                <Typography variant="caption">{t('reset')}</Typography>
              )}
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
          <Button disabled={busy === 'applying'} onClick={close}>
            {t(result ? 'done' : 'cancel')}
          </Button>
          {!preview && !busy && (
            <Button onClick={() => check(options)}>{t('again')}</Button>
          )}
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
