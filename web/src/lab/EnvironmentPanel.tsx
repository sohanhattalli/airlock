import { useEffect, useState } from 'react';
import { getToken } from 'firebase/app-check';
import type { FirebaseServices } from '../firebase/boot';
import type { ConfigFetchStatus } from '../firebase/config';
import { chromeMajor, MIN_CHROME } from './chrome';
import { ErrorView, Panel, Row } from './Panel';

type Pending<T> =
  { state: 'pending' } | { state: 'ok'; value: T } | { state: 'error'; error: unknown };

/** Requests an App Check token and reports only whether one was received; never throws. */
async function checkAppCheck(services: FirebaseServices): Promise<Pending<number>> {
  try {
    // Only the token's presence is shown; the token itself is never displayed or logged.
    const r = await getToken(services.appCheck);
    return { state: 'ok', value: r.token.length };
  } catch (error) {
    return { state: 'error', error };
  }
}

/** Panel 1: browser, network, App Check, auth and Remote Config status. */
export function EnvironmentPanel({
  services,
  online,
}: {
  services: FirebaseServices;
  online: boolean;
}) {
  const chrome = chromeMajor(navigator.userAgent);
  const [appCheck, setAppCheck] = useState<Pending<number>>({ state: 'pending' });
  const [uid, setUid] = useState<Pending<string>>({ state: 'pending' });
  const [config, setConfig] = useState<ConfigFetchStatus | null>(null);

  useEffect(() => {
    void checkAppCheck(services).then(setAppCheck);
    services.uidReady.then(
      (value) => setUid({ state: 'ok', value }),
      (error: unknown) => setUid({ state: 'error', error }),
    );
    void services.config.configReady.then(setConfig);
  }, [services]);

  const recheck = () => {
    setAppCheck({ state: 'pending' });
    void checkAppCheck(services).then(setAppCheck);
  };

  const snapshot = config ? services.config.getConfigSnapshot() : [];

  return (
    <Panel title="1. Environment">
      <dl>
        <Row label="Chrome version">
          {chrome === null ? 'Not Chrome' : chrome}
          {chrome !== null &&
            chrome < MIN_CHROME &&
            ` (below ${MIN_CHROME}, the minimum for hybrid inference)`}
        </Row>
        <Row label="Online">{online ? 'yes' : 'no'}</Row>
        <Row label="Build">
          {import.meta.env.DEV ? 'development (App Check debug provider)' : 'production'}
        </Row>
        <Row label="Firebase JS SDK">{services.sdkVersion}</Row>
        <Row label="App Check">
          {appCheck.state === 'pending' && 'checking…'}
          {appCheck.state === 'ok' && 'token received'}
          {appCheck.state === 'error' && 'failed (see below)'}{' '}
          <button type="button" className="ml-2 rounded border px-2 text-xs" onClick={recheck}>
            Check again
          </button>
        </Row>
        <Row label="reCAPTCHA site key">
          {services.recaptchaKeyConfigured
            ? 'set'
            : 'not set (fine in development, where debug tokens are used; required for production builds)'}
        </Row>
        <Row label="Signed-in uid">
          {uid.state === 'pending' && 'signing in…'}
          {uid.state === 'ok' && uid.value}
          {uid.state === 'error' && 'failed (see below)'}
        </Row>
        <Row label="Remote Config fetch">
          {config === null && 'fetching…'}
          {config?.ok === true &&
            (config.activated ? 'fetched and activated' : 'fetched, nothing new to activate')}
          {config?.ok === false && 'failed, using in-code defaults (see below)'}
        </Row>
      </dl>
      {appCheck.state === 'error' && <ErrorView error={appCheck.error} online={online} />}
      {uid.state === 'error' && <ErrorView error={uid.error} online={online} />}
      {config?.ok === false && <ErrorView error={config.error} online={online} />}

      {snapshot.length > 0 && (
        <table className="mt-3 w-full text-left text-sm">
          <thead>
            <tr className="text-slate-500">
              <th className="py-1">Remote Config key</th>
              <th>Value in effect</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {snapshot.map((r) => (
              <tr key={r.key} className="border-t">
                <td className="py-1">{r.key}</td>
                <td>{r.value}</td>
                <td>{r.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
