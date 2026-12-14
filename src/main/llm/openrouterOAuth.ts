import { createServer, type Server } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import type { AddressInfo } from 'node:net'

/**
 * "Connect OpenRouter": OAuth with PKCE, the flow OpenRouter documents for apps. The system browser
 * shows OpenRouter's consent page, a one-shot listener on this computer receives the code, and the
 * code is traded for an API key that belongs to the signed-in user (they can revoke it at
 * openrouter.ai/settings/keys). Nobody creates or pastes a key. The key is handed to `saveKey`,
 * which stores it encrypted; this module never writes it anywhere itself.
 */
export interface OpenRouterOAuthDeps {
  saveKey: (key: string) => void
  /** Opens the consent page in the user's own browser. */
  openExternal: (url: string) => void
  fetchImpl?: typeof fetch
  authUrl?: string
  exchangeUrl?: string
  /** Ports to try first (OpenRouter documents localhost:3000); falls back to any free port. */
  preferredPorts?: number[]
}

export class OpenRouterAuthError extends Error {
  constructor(
    public code: 'busy' | 'denied' | 'timeout' | 'exchange',
    message: string
  ) {
    super(message)
  }
}

const b64url = (b: Buffer): string =>
  b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const PAGE = (ok: boolean): string =>
  `<!doctype html><title>Note Manager</title><body style="font-family:system-ui;padding:40px;text-align:center">${
    ok
      ? '<h2>Connected to OpenRouter.</h2><p>You can close this tab and go back to Note Manager.</p>'
      : '<h2>Not connected.</h2><p>Go back to Note Manager and try again.</p>'
  }</body>`

function listen(server: Server, ports: number[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const tryNext = (i: number): void => {
      const port = i < ports.length ? ports[i] : 0
      const onError = (): void => {
        server.off('listening', onListening)
        if (i < ports.length) tryNext(i + 1)
        else reject(new OpenRouterAuthError('exchange', 'Could not open a local sign-in port.'))
      }
      const onListening = (): void => {
        server.off('error', onError)
        resolve((server.address() as AddressInfo).port)
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(port, '127.0.0.1')
    }
    tryNext(0)
  })
}

export class OpenRouterOAuth {
  private connecting: Promise<void> | null = null
  private abort: (() => void) | null = null

  constructor(private deps: OpenRouterOAuthDeps) {}

  /** Stop waiting for a sign-in that is open in the browser (connect() then rejects). */
  cancel(): void {
    this.abort?.()
  }

  /** Resolves once the key is saved. Rejects on denial, cancel, or after `timeoutMs`. */
  async connect(timeoutMs = 5 * 60_000): Promise<void> {
    // A second click must not open a second listener and browser tab.
    if (this.connecting)
      throw new OpenRouterAuthError(
        'busy',
        'An OpenRouter sign-in is already open in your browser.'
      )
    this.connecting = this.run(timeoutMs)
    try {
      await this.connecting
    } finally {
      this.connecting = null
      this.abort = null
    }
  }

  private async run(timeoutMs: number): Promise<void> {
    const verifier = b64url(randomBytes(48))
    const challenge = b64url(createHash('sha256').update(verifier).digest())

    const code = await new Promise<string>((resolve, reject) => {
      // eslint-disable-next-line prefer-const -- the server handler below needs `timer` before it is set
      let timer: ReturnType<typeof setTimeout>
      const server = createServer((req, res) => {
        const u = new URL(req.url ?? '/', 'http://127.0.0.1')
        if (u.pathname !== '/') {
          res.statusCode = 404
          res.end()
          return
        }
        const got = u.searchParams.get('code')
        res.setHeader('content-type', 'text/html; charset=utf-8')
        res.end(PAGE(!!got))
        clearTimeout(timer)
        server.close()
        if (got) resolve(got)
        else reject(new OpenRouterAuthError('denied', 'OpenRouter access was declined.'))
      })
      timer = setTimeout(() => {
        server.close()
        reject(new OpenRouterAuthError('timeout', 'The sign-in took too long. Try again.'))
      }, timeoutMs)
      this.abort = () => {
        clearTimeout(timer)
        server.close()
        reject(new OpenRouterAuthError('denied', 'Sign-in cancelled.'))
      }
      listen(server, this.deps.preferredPorts ?? [3000]).then(
        (port) => {
          const q = new URLSearchParams({
            callback_url: `http://localhost:${port}`,
            code_challenge: challenge,
            code_challenge_method: 'S256'
          })
          this.deps.openExternal(`${this.deps.authUrl ?? 'https://openrouter.ai/auth'}?${q}`)
        },
        (err) => {
          clearTimeout(timer)
          reject(err)
        }
      )
    })

    const f = this.deps.fetchImpl ?? fetch
    const res = await f(this.deps.exchangeUrl ?? 'https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' })
    })
    const j = (await res.json().catch(() => ({}))) as { key?: string; error?: { message?: string } }
    if (!res.ok || !j.key)
      throw new OpenRouterAuthError(
        'exchange',
        `OpenRouter sign-in failed: ${j.error?.message ?? `HTTP ${res.status}`}`
      )
    this.deps.saveKey(j.key)
  }
}
