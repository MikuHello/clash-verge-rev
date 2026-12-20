import { Alert, Button, Stack, TextField, Typography } from '@mui/material'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BaseDialog } from '@/components/base/base-dialog'
import { SettingItem } from './setting-comp'

type Label =
  keyof typeof import('@/locales/en/settings.json').modals.subscriptionSync
interface Status {
  state: Label
  choices: string[]
  bound: boolean
}
type Action =
  | { kind: 'status' | 'pull' | 'push' | 'unbind' }
  | { kind: 'bind'; token: string; password: string; id?: string }
const request = (action: Action) =>
  invoke<Status>('subscription_sync', { action })

export function SubscriptionSyncSetting() {
  const { t } = useTranslation()
  const label = (key: Label) => t(`settings.modals.subscriptionSync.${key}`)
  const [status, setStatus] = useState<Status>()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [auth, setAuth] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [token, setToken] = useState('')
  const [password, setPassword] = useState('')
  const bound = status?.bound
  const conflict = status?.state === 'conflict'

  useEffect(() => {
    let alive = true
    const subscription = listen<Status>('subscription-sync', ({ payload }) => {
      if (alive) setStatus(payload)
    })
    void subscription
      .then(() => request({ kind: 'status' }))
      .then((value) => {
        if (alive) setStatus(value)
      })
      .catch(() => {
        if (alive) setStatus({ state: 'storage', bound: false, choices: [] })
      })
    return () => {
      alive = false
      void subscription.then((off) => off()).catch(() => {})
    }
  }, [])

  const clear = () => {
    setToken('')
    setPassword('')
    setAuth(false)
    setConfirm(false)
  }
  const close = () => {
    if (busy) return
    clear()
    setOpen(false)
  }
  const run = async (action: Action) => {
    setBusy(true)
    try {
      const result = await request(action)
      setStatus(result)
      if (result.state !== 'choose') clear()
    } catch {
      setStatus({ state: 'storage', bound: !!bound, choices: [] })
      clear()
    } finally {
      setBusy(false)
    }
  }
  const bind = (id?: string) =>
    run({ kind: 'bind', token: token.trim(), password, id })
  const message = status ? label(status.state) : ''
  const ready = !!token.trim() && !!password && !busy
  return (
    <>
      <SettingItem
        label={label('title')}
        secondary={message}
        onClick={() => setOpen(true)}
      />
      <BaseDialog
        open={open}
        title={label('title')}
        disableOk
        onCancel={close}
        onClose={close}
        cancelBtn={conflict ? label('later') : t('shared.actions.close')}
        contentSx={{ width: { xs: 340, sm: 480 } }}
      >
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2">{label('description')}</Typography>
          {message && (
            <Alert
              severity={
                status?.state === 'synced'
                  ? 'success'
                  : ['waiting', 'unbound'].includes(status?.state ?? '')
                    ? 'info'
                    : 'warning'
              }
            >
              {message}
            </Alert>
          )}
          {conflict && !confirm && (
            <>
              <Button
                variant="outlined"
                disabled={busy}
                onClick={() => run({ kind: 'push' })}
              >
                {label('push')}
              </Button>
              <Button
                variant="outlined"
                disabled={busy}
                onClick={() => run({ kind: 'pull' })}
              >
                {label('pull')}
              </Button>
            </>
          )}
          {status && (!bound || auth) && !confirm && (
            <>
              <TextField
                type="password"
                disabled={busy}
                autoComplete="off"
                label="GitHub Token"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
              <TextField
                type="password"
                disabled={busy}
                autoComplete="new-password"
                label={label('password')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              {status.choices.length > 0 ? (
                status.choices.map((id) => (
                  <Button key={id} disabled={!ready} onClick={() => bind(id)}>
                    Gist {id}
                  </Button>
                ))
              ) : (
                <Button
                  variant="contained"
                  loading={busy}
                  disabled={!ready}
                  onClick={() => bind()}
                >
                  {label(bound ? 'verify' : 'connect')}
                </Button>
              )}
            </>
          )}
          {bound && (
            <>
              {!auth && !confirm && (
                <Button disabled={busy} onClick={() => setAuth(true)}>
                  {label('verify')}
                </Button>
              )}
              {confirm && (
                <Typography variant="body2">{label('removeInfo')}</Typography>
              )}
              <Button
                disabled={busy}
                color="error"
                onClick={() =>
                  confirm ? run({ kind: 'unbind' }) : setConfirm(true)
                }
              >
                {label(confirm ? 'confirm' : 'remove')}
              </Button>
            </>
          )}
        </Stack>
      </BaseDialog>
    </>
  )
}
