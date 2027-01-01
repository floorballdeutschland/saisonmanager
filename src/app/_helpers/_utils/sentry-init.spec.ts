import {
  getDefaultIntegrations,
  type Breadcrumb,
  type ErrorEvent,
} from '@sentry/angular';
import { environment } from 'src/environments/environment';
import {
  buildSentryOptions,
  isValidDsn,
  scrubBreadcrumbUrl,
  scrubEventUrls,
  scrubTransactionUrls,
  scrubUrl,
} from './sentry-init';

// Der Kern dieses Moduls ist eine Weiche: senden oder eben nicht. Genau die hat
// gefehlt (#230), und ein versehentlich fehlender DSN sähe im Betrieb wieder
// exakt wie ein funktionierendes Setup aus.
describe('buildSentryOptions', () => {
  const originalDsn = environment.sentryDsn;
  const originalStaging = environment.staging;
  const originalRelease = environment.sentryRelease;
  const dsn = 'https://key@o1.ingest.de.sentry.io/2';

  afterEach(() => {
    environment.sentryDsn = originalDsn;
    environment.staging = originalStaging;
    environment.sentryRelease = originalRelease;
  });

  it('returns null without a dsn, so nothing is sent', () => {
    environment.sentryDsn = '';

    expect(buildSentryOptions()).toBeNull();
  });

  // Bleibt der Platzhalter stehen, konnte das Deploy-Skript keinen DSN
  // einsetzen. Dann darf Sentry nicht mit einer unbrauchbaren Adresse starten.
  it('returns null when the placeholder was not replaced', () => {
    environment.sentryDsn = 'SENTRY_DSN_PLACEHOLDER';

    expect(buildSentryOptions()).toBeNull();
  });

  it('passes the dsn through and tags production', () => {
    environment.sentryDsn = dsn;
    environment.staging = false;

    const options = buildSentryOptions();

    expect(options?.dsn).toBe(dsn);
    expect(options?.environment).toBe('production');
    expect(options?.dataCollection?.userInfo).toBeFalse();
  });

  // Ohne diese Trennung mischen sich die Ereignisse des Testsystems unter die
  // des Produktivsystems — beide nutzen denselben DSN.
  it('tags the test system as staging', () => {
    environment.sentryDsn = dsn;
    environment.staging = true;

    expect(buildSentryOptions()?.environment).toBe('staging');
  });

  it('meldet den gebauten Stand als Release', () => {
    environment.sentryDsn = dsn;
    environment.sentryRelease = 'frontend@2026-12-23-bb556d2d';

    expect(buildSentryOptions()?.release).toBe('frontend@2026-12-23-bb556d2d');
  });

  // Ein stehen gebliebener Platzhalter sähe in Sentry wie ein echter Stand aus.
  it('lässt das Release weg, wenn keines eingesetzt wurde', () => {
    environment.sentryDsn = dsn;

    for (const leer of ['', 'SENTRY_RELEASE_PLACEHOLDER']) {
      environment.sentryRelease = leer;
      expect('release' in buildSentryOptions()!).toBeFalse();
    }
  });

  // Gegen die echten Standard-Integrationen des SDK: Benennt Sentry die
  // Integration um, liefe der Filter sonst still ins Leere.
  it('meldet keine Besuchersitzungen, behält aber die übrigen Standards', () => {
    environment.sentryDsn = dsn;
    const defaults = getDefaultIntegrations({});
    const integrations = buildSentryOptions()?.integrations;
    if (typeof integrations !== 'function') {
      return fail('integrations muss eine Funktion sein');
    }
    const namen = integrations(defaults).map(({ name }) => name);

    expect(defaults.map(({ name }) => name)).toContain('BrowserSession');
    expect(namen).not.toContain('BrowserSession');
    expect(namen).toContain('BrowserTracing');
    expect(namen.length).toBe(defaults.length);
  });

  it('filters browser extension frames', () => {
    environment.sentryDsn = dsn;

    const options = buildSentryOptions();

    expect(
      options?.denyUrls?.some((pattern) =>
        (pattern as RegExp).test('chrome-extension://abc/content.js')
      )
    ).toBeTrue();
  });

  // Chunk-Ladefehler entstehen auch bei einem abgebrochenen scp-Deploy und sind
  // dann das wichtigste Warnsignal. Sie dürfen nicht stillschweigend wegfallen.
  it('does not filter chunk load errors', () => {
    environment.sentryDsn = dsn;

    expect(buildSentryOptions()?.ignoreErrors).not.toContain('ChunkLoadError');
  });

  // Der Test darüber war zu schwach: Er sucht die Zeichenkette
  // „ChunkLoadError" in der Liste und war grün, während `Failed to fetch`
  // Chromes Meldung „Failed to fetch dynamically imported module" als
  // Teilstring verschluckte. `ignoreErrors` vergleicht Zeichenketten
  // ausdrücklich als Teilstring, Ausdrücke per `test` — genau so prüft dieser
  // Test, statt die Liste anzusehen.
  //
  // Sichtbar war der Schaden in Sentry: SAISONMANAGER-2B besteht fast nur aus
  // Safari- und iOS-Meldungen, Chrome fehlte dort.
  it('lässt die Chunk-Meldung jedes Browsers durch', () => {
    environment.sentryDsn = dsn;
    const patterns = buildSentryOptions()?.ignoreErrors ?? [];

    const gefiltert = (message: string) =>
      patterns.some((pattern) =>
        typeof pattern === 'string'
          ? message.includes(pattern)
          : pattern.test(message)
      );

    expect(gefiltert('Importing a module script failed.')).toBeFalse();
    expect(
      gefiltert(
        'Failed to fetch dynamically imported module: https://saisonmanager.de/chunk-Ds7N3Bw5.js'
      )
    ).toBeFalse();
    expect(
      gefiltert(
        'error loading dynamically imported module: https://saisonmanager.de/chunk-Ds7N3Bw5.js'
      )
    ).toBeFalse();
  });

  // Gegenprobe: Der Netzabbruch, um dessentwillen `Failed to fetch` in der
  // Liste steht, muss weiter gefiltert werden. Sonst hätte der Fix oben den
  // Filter nur aufgehoben.
  it('filtert den gewöhnlichen Netzabbruch weiterhin', () => {
    environment.sentryDsn = dsn;
    const patterns = buildSentryOptions()?.ignoreErrors ?? [];

    const gefiltert = (message: string) =>
      patterns.some((pattern) =>
        typeof pattern === 'string'
          ? message.includes(pattern)
          : pattern.test(message)
      );

    expect(gefiltert('TypeError: Failed to fetch')).toBeTrue();
    expect(gefiltert('Load failed')).toBeTrue();
  });

  // Ohne diese Angaben schickt Sentry Nutzerdaten, Cookies, Kopfzeilen,
  // Query-Parameter und Nachrichtenrümpfe mit — bei uns durchweg mit
  // personenbezogenem Inhalt.
  it('switches off every data category that could carry personal data', () => {
    environment.sentryDsn = dsn;

    const collection = buildSentryOptions()?.dataCollection;

    expect(collection?.userInfo).toBeFalse();
    expect(collection?.cookies).toBeFalse();
    expect(collection?.queryParams).toBeFalse();
    expect(collection?.httpBodies).toEqual([]);
  });

  it('leaves tracePropagationTargets unset so the same-origin default applies', () => {
    environment.sentryDsn = dsn;

    expect(buildSentryOptions()?.tracePropagationTargets).toBeUndefined();
  });
});

// Ein Passwort-Reset-Token ist ein lebendes Zugangsmittel, und ausgerechnet auf
// dieser Seite entstehen Fehler (Link abgelaufen, Passwort abgelehnt).
// dataCollection deckt die URL nicht ab, auch nicht mit queryParams: false.
describe('scrubUrl', () => {
  it('removes a password reset token from the path', () => {
    expect(
      scrubUrl('https://saisonmanager.de/neues-passwort/abc123def?x=1')
    ).toBe('https://saisonmanager.de/neues-passwort/[gefiltert]?x=1');
  });

  it('removes the one-time token of a referee feedback link', () => {
    expect(
      scrubUrl('https://saisonmanager.de/schiri-feedback/abgeben/tok99')
    ).toBe('https://saisonmanager.de/schiri-feedback/abgeben/[gefiltert]');
  });

  it('removes the tokens of course and protest links, page and api', () => {
    const token = 'aB3-_'.repeat(9);
    for (const path of [
      '/kurs-einwilligung/',
      '/kurs-anmeldung/bestaetigen/',
      '/kurs-anmeldung/zuordnen/',
      '/kurs-anmeldung/abmelden/',
      '/protest/',
      '/api/v2/public/course_guardian_consents/',
      '/api/v2/public/course_registrations/confirm/',
      '/api/v2/public/course_registrations/claim/',
      '/api/v2/public/course_registrations/cancel/',
      '/api/v2/referee_feedback_invitations/',
      '/api/v2/protests/',
    ]) {
      expect(scrubUrl(`https://saisonmanager.de${path}${token}`)).toBe(
        `https://saisonmanager.de${path}[gefiltert]`
      );
    }
  });

  it('removes token and licence query parameters', () => {
    expect(
      scrubUrl('https://saisonmanager.de/email-bestaetigen?token=xy&a=1')
    ).toBe('https://saisonmanager.de/email-bestaetigen?token=[gefiltert]&a=1');
    expect(scrubUrl('https://saisonmanager.de/lizenzcheck?q=12345')).toBe(
      'https://saisonmanager.de/lizenzcheck?q=[gefiltert]'
    );
  });

  it('removes a token from the fragment (GF consent link)', () => {
    expect(
      scrubUrl('https://saisonmanager.de/gf-zustimmung#token=abc123')
    ).toBe('https://saisonmanager.de/gf-zustimmung#token=[gefiltert]');
    expect(
      scrubUrl('https://saisonmanager.de/gf-zustimmung#x=1&token=abc123')
    ).toBe('https://saisonmanager.de/gf-zustimmung#x=1&token=[gefiltert]');
  });

  it('leaves harmless urls untouched', () => {
    for (const url of [
      'https://saisonmanager.de/verwaltung/teams/9885/bearbeiten',
      'https://saisonmanager.de/api/v2/user/games/12/protests/34',
      'https://saisonmanager.de/kurs-anmeldung/17',
    ]) {
      expect(scrubUrl(url)).toBe(url);
    }
  });
});

describe('scrubEventUrls', () => {
  it('cleans the request url and the breadcrumbs of an event', () => {
    const event = {
      request: { url: 'https://saisonmanager.de/neues-passwort/secret' },
      breadcrumbs: [
        {
          data: {
            from: '/neues-passwort/secret',
            to: '/lizenzcheck?q=999',
            url: 'https://saisonmanager.de/email-bestaetigen?token=abc',
          },
        },
      ],
    } as unknown as ErrorEvent;

    const cleaned = scrubEventUrls(event);

    expect(cleaned.request?.url).toBe(
      'https://saisonmanager.de/neues-passwort/[gefiltert]'
    );
    const data = cleaned.breadcrumbs?.[0].data;
    expect(data?.['from']).toBe('/neues-passwort/[gefiltert]');
    expect(data?.['to']).toBe('/lizenzcheck?q=[gefiltert]');
    expect(data?.['url']).toBe(
      'https://saisonmanager.de/email-bestaetigen?token=[gefiltert]'
    );
  });

  it('copes with an event without request or breadcrumbs', () => {
    expect(() => scrubEventUrls({} as ErrorEvent)).not.toThrow();
  });
});

// Messungen gehen an beforeSend vorbei, tragen die Adresse aber ebenfalls.
describe('scrubTransactionUrls', () => {
  it('cleans name, request, trace data and spans', () => {
    const dirty = '/kurs-einwilligung/secret';
    const clean = '/kurs-einwilligung/[gefiltert]';
    const event = {
      type: 'transaction',
      transaction: dirty,
      request: { url: dirty },
      breadcrumbs: [{ data: { to: dirty } }],
      contexts: { trace: { data: { 'url.full': dirty, count: 2 } } },
      spans: [{ description: `GET ${dirty}`, data: { 'http.url': dirty } }],
    } as unknown as Parameters<typeof scrubTransactionUrls>[0];

    const cleaned = scrubTransactionUrls(event);

    expect(JSON.stringify(cleaned)).not.toContain('secret');
    expect(cleaned.transaction).toBe(clean);
    expect(cleaned.spans?.[0].description).toBe(`GET ${clean}`);
    expect(cleaned.contexts?.trace?.data?.['count']).toBe(2);
  });

  it('copes with an empty event and is wired up', () => {
    const empty = { type: 'transaction' } as Parameters<
      typeof scrubTransactionUrls
    >[0];
    expect(() => scrubTransactionUrls(empty)).not.toThrow();
    const originalDsn = environment.sentryDsn;
    environment.sentryDsn = 'https://key@o1.ingest.de.sentry.io/2';
    expect(buildSentryOptions()?.beforeSendTransaction).toBe(
      scrubTransactionUrls
    );
    environment.sentryDsn = originalDsn;
  });
});

describe('scrubBreadcrumbUrl', () => {
  it('passes a breadcrumb without data through unchanged', () => {
    const crumb = { category: 'ui.click' } as Breadcrumb;
    expect(scrubBreadcrumbUrl(crumb)).toBe(crumb);
  });
});

// Ein DSN, den Sentry nicht lesen kann, erzeugt genau den Zustand, den dieser
// Fix behebt: init läuft, aber es wird nie etwas gesendet.
describe('isValidDsn', () => {
  it('accepts a well-formed dsn', () => {
    expect(isValidDsn('https://key123@o1.ingest.de.sentry.io/456')).toBeTrue();
  });

  it('rejects a dashboard url, a truncated dsn and a wrong scheme', () => {
    expect(
      isValidDsn('https://sentry.io/organizations/foo/projects/bar')
    ).toBeFalse();
    expect(isValidDsn('https://key123@o1.ingest.de.sentry.io')).toBeFalse();
    expect(isValidDsn('http://key123@o1.ingest.de.sentry.io/456')).toBeFalse();
  });

  // tr -d '[:space:]' über eine Datei mit zwei Zeilen ergab genau das, und der
  // Regex des SDK lässt es durch: gültige Form, aber falsches Projekt.
  it('rejects two concatenated dsns', () => {
    expect(
      isValidDsn(
        'https://a@o1.ingest.de.sentry.io/2https://b@o1.ingest.de.sentry.io/3'
      )
    ).toBeFalse();
  });
});
