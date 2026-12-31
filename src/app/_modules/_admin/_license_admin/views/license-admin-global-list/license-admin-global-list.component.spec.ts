import { ChangeDetectorRef, NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { getTranslocoTestingModule } from '@floorball/core';
import { config as rxjsConfig, of } from 'rxjs';
import { AdminLicenseEntry, Season, User } from '@floorball/types';
import { AssociationService, SessionService } from '@floorball/core';

import { CollapsibleComponent } from '../../../../_uikit/_common/components/molecules/collapsible/collapsible.component';
import { LicenseAdminGlobalListComponent } from './license-admin-global-list.component';

describe('LicenseAdminGlobalListComponent', () => {
  beforeEach(async () => {
    // Die Seitengröße liegt im localStorage; ohne Aufräumen würde eine
    // Wahl aus einem vorigen Test in den nächsten hineinwirken.
    localStorage.removeItem('license_admin_page_size');

    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        RouterTestingModule,
        getTranslocoTestingModule({
          de: {
            licenseAdmin: {
              globalList: {
                // Nur die Kopfzeilen der Ausfuhr, damit eine vertauschte
                // Spalte auffaellt statt als Rohschluessel durchzurutschen.
                csvPlayerId: 'Spieler-ID',
                csvLastName: 'Nachname',
                csvFirstName: 'Vorname',
                csvBirthdate: 'Geburtsdatum',
                csvLicensesApproved: 'Lizenzen Saison',
                csvLicensesRequested: 'davon offen beantragt',
                csvHauptlizenz: 'Hauptlizenz',
                csvZusatzlizenz: 'Zusatzlizenz',
                csvExpress: 'Express',
                csvReactivation: 'Reaktivierung',
                csvFreeRejection: 'Kostenfrei abgelehnt',
                csvRequested: 'Beantragt am',
                csvStatusChangedAt: 'Statusaenderung am',
                csvStatusChangedBy: 'Statusaenderung durch',
                csvStatusReason: 'Grund',
                csvYes: 'Ja',
                csvNo: 'Nein',
                freeRejectionBadge: 'Kostenfrei abgelehnt',
              },
            },
          },
        }),
      ],
      // Den echten einklappbaren Bereich einbinden, damit die Specs zu
      // "Weitere Filter" am gerenderten <details>/<summary> pruefen.
      declarations: [LicenseAdminGlobalListComponent, CollapsibleComponent],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
  });

  afterEach(() => {
    // Auch nach dem letzten Test der Datei, sonst wirkt die Wahl in die
    // uebrigen Spec-Dateien desselben Karma-Laufs hinein.
    localStorage.removeItem('license_admin_page_size');
  });

  function entry(lastName: string): AdminLicenseEntry {
    return {
      player_last_name: lastName,
      player_first_name: 'Test',
      league_id: 1,
      league_name: 'Liga',
      team_name: 'Team',
      license_status_id: 1,
    } as AdminLicenseEntry;
  }

  function setup(count: number): LicenseAdminGlobalListComponent {
    const fixture = TestBed.createComponent(LicenseAdminGlobalListComponent);
    const component = fixture.componentInstance;
    component.allEntries = Array.from({ length: count }, (_, i) =>
      entry(`Spieler${i}`)
    );
    component.applyFilters();
    return component;
  }

  it('zählt eine Lizenz einmal, auch wenn sie bei Liga und Pokal steht', () => {
    const component = setup(1);
    component.allEntries = [
      { ...entry('Liga'), license_id: 'a' },
      { ...entry('Liga'), license_id: 'a', league_id: 2 },
      { ...entry('Andere'), license_id: 'b' },
    ];
    component.applyFilters();

    expect(component.filteredEntries.length).toBe(3);
    expect(component.licenseCount).toBe(2);
  });

  // Der Weg zur Detailseite hing an einem Pfeil in der letzten Spalte am
  // rechten Tabellenrand, die auf schmalen Displays hinter dem waagerechten
  // Scrollen lag. Jetzt trägt ihn der Name in der fixierten ersten Spalte.
  describe('Weg zur Liga-Seite', () => {
    it('verlinkt den Spielernamen auf die Liga und gibt den Spieler mit', () => {
      const fixture = TestBed.createComponent(LicenseAdminGlobalListComponent);
      const component = fixture.componentInstance;
      component.allEntries = [
        {
          ...entry('Muster'),
          player_id: 42,
          league_id: 7,
        } as AdminLicenseEntry,
      ];
      component.applyFilters();
      component.loading = false;
      fixture.detectChanges();

      const link: HTMLAnchorElement | null =
        fixture.nativeElement.querySelector('tbody td a');
      expect(link?.getAttribute('href')).toBe(
        '/verwaltung/lizenzwesen/verband/liga/7?spieler=42'
      );
      expect(link?.textContent).toContain('Muster, Test');
    });
  });

  describe('Vorauswahl aus „Meine Aufgaben“', () => {
    it('zeigt beantragte Lizenzen, ersetzt die gemerkte Auswahl und räumt die Adresse auf', () => {
      const saved = setup(1);
      saved.clubSearch = 'Anderer Verein';
      saved.applyFilters();

      const route = TestBed.inject(ActivatedRoute);
      route.snapshot = {
        queryParamMap: convertToParamMap({ status: 'beantragt' }),
      } as ActivatedRoute['snapshot'];
      const navigate = spyOn(TestBed.inject(Router), 'navigate');
      const component = TestBed.createComponent(
        LicenseAdminGlobalListComponent
      ).componentInstance;

      expect(component.filterStatusId).toBe(2);
      expect(component.clubSearch).toBe('');
      expect(navigate.calls.mostRecent().args[1]).toEqual(
        jasmine.objectContaining({
          queryParams: { status: null },
          replaceUrl: true,
        })
      );
    });
  });

  describe('pagination', () => {
    it('splits the entries into pages of pageSize', () => {
      const component = setup(120);

      expect(component.pageSize).toBe(25);
      expect(component.numberOfPages).toBe(5);
      expect(component.pagedEntries.length).toBe(25);
      expect(component.pagedEntries[0].player_last_name).toBe('Spieler0');
    });

    it('serves the requested page', () => {
      const component = setup(120);

      component.changePage(5);

      expect(component.pagedEntries.length).toBe(20);
      expect(component.pagedEntries[0].player_last_name).toBe('Spieler100');
    });

    it('reports a single page when the entries fit on one', () => {
      const component = setup(10);

      expect(component.numberOfPages).toBe(1);
      expect(component.pagedEntries.length).toBe(10);
    });

    it('reports a single page when there is nothing to show', () => {
      const component = setup(0);

      expect(component.numberOfPages).toBe(1);
      expect(component.pagedEntries).toEqual([]);
    });

    it('returns to the first page when the filters change', () => {
      // Sonst bliebe die Seitenzahl hinter dem Ende der neuen Treffermenge
      // stehen und die Tabelle wirkte leer.
      const component = setup(120);
      component.changePage(3);

      component.search = 'Spieler1';
      component.applyFilters();

      expect(component.currentPage).toBe(1);
      expect(component.pagedEntries.length).toBeGreaterThan(0);
    });

    it('keeps the CSV export on the full filtered set, not just the page', () => {
      const component = setup(120);

      expect(component.filteredEntries.length).toBe(120);
      expect(component.pagedEntries.length).toBe(25);
    });
  });

  describe('Einträge pro Seite', () => {
    it('uses 25 entries as long as nothing else was chosen', () => {
      const component = setup(120);

      expect(component.pageSize).toBe(25);
      expect(component.pagedEntries.length).toBe(25);
    });

    it('applies the chosen size right away', () => {
      const component = setup(120);

      component.changePageSize(100);

      expect(component.numberOfPages).toBe(2);
      expect(component.pagedEntries.length).toBe(100);
    });

    it('remembers the choice for the next visit', () => {
      setup(120).changePageSize(100);

      const nextVisit = setup(120);

      expect(nextVisit.pageSize).toBe(100);
      expect(nextVisit.pagedEntries.length).toBe(100);
    });

    it('ignores a stored size that is not offered', () => {
      localStorage.setItem('license_admin_page_size', '7');

      expect(setup(120).pageSize).toBe(25);
    });

    it('shows every entry on one page for "Alle"', () => {
      const component = setup(120);

      component.changePageSize(0);

      expect(component.numberOfPages).toBe(1);
      expect(component.pagedEntries.length).toBe(120);
      expect(component.currentPage).toBe(1);
    });

    it('remembers "Alle" as well', () => {
      setup(120).changePageSize(0);

      expect(setup(120).pageSize).toBe(0);
    });

    // StorageService gibt für einen fehlenden Schlüssel '' zurück, Number('')
    // ist 0 und 0 heißt "Alle" – ohne gespeicherte Wahl darf deshalb nicht die
    // ganze Liste erscheinen.
    it('does not read a missing choice as "Alle"', () => {
      expect(setup(120).pageSize).toBe(25);
    });

    // Beim Umschalten soll die Stelle in der Liste erhalten bleiben, statt auf
    // Seite 1 zurückzufallen: Seite 3 zu 25 beginnt bei Eintrag 50, der zu 50
    // je Seite auf Seite 2 liegt.
    it('keeps the first visible entry when the size changes', () => {
      const component = setup(120);
      component.changePage(3);

      component.changePageSize(50);

      expect(component.currentPage).toBe(2);
      expect(component.pagedEntries[0].player_last_name).toBe('Spieler50');
    });

    // Aufgerundet läge Eintrag 50 auf Seite 2 und wäre damit aus dem Bild –
    // die Seite muss die Stelle enthalten, nicht hinter ihr beginnen.
    it('rounds down to the page holding the entry', () => {
      const component = setup(120);
      component.changePage(3);

      component.changePageSize(100);

      expect(component.currentPage).toBe(1);
      expect(
        component.pagedEntries.some((e) => e.player_last_name === 'Spieler50')
      ).toBeTrue();
    });

    // Aus "Alle" heraus gibt es keine Seitenzahl zum Mitnehmen, also beginnt
    // es wieder bei 1. Die Teilung mit 0 droht auf dem Hinweg, nicht hier.
    it('returns from "Alle" to the first page', () => {
      const component = setup(120);
      component.changePageSize(0);

      component.changePageSize(25);

      expect(component.currentPage).toBe(1);
      expect(component.pagedEntries.length).toBe(25);
    });

    // Die Vorlage bindet die Auswahl mit [ngValue] und liefert deshalb Zahlen.
    // Kommt der Wert doch einmal als Text, darf "Alle" nicht durchfallen.
    it('takes a text value as well', () => {
      const component = setup(120);

      component.changePageSize('0' as unknown as number);

      expect(component.numberOfPages).toBe(1);
      expect(component.pagedEntries.length).toBe(120);
    });
  });

  // Vorher hing das Einverständnis-Kennzeichen allein am Geburtsdatum und stand
  // deshalb bundesweit bei jeder minderjährigen Person, auch in Ligen ohne
  // diese Pflicht. Maßgeblich ist die serverseitig aufgelöste Liste.
  describe('Elternzustimmung', () => {
    function entryWithDocs(required: string[] | undefined): AdminLicenseEntry {
      return {
        ...entry('Minderjaehrig'),
        player_birthdate: '2012-05-04',
        required_documents: required,
      } as AdminLicenseEntry;
    }

    it('fordert die Zustimmung, wenn die Liga sie verlangt', () => {
      const component = TestBed.createComponent(
        LicenseAdminGlobalListComponent
      ).componentInstance;

      expect(
        component.needsParentalConsent(entryWithDocs(['parental_consent']))
      ).toBeTrue();
    });

    it('fordert sie nicht ohne Liga-Pflicht, auch bei Minderjährigen', () => {
      const component = TestBed.createComponent(
        LicenseAdminGlobalListComponent
      ).componentInstance;

      expect(component.needsParentalConsent(entryWithDocs([]))).toBeFalse();
      expect(
        component.needsParentalConsent(entryWithDocs(undefined))
      ).toBeFalse();
    });
  });

  // In der Genehmigungsübersicht war bisher nur zu sehen, DASS ein Dokument
  // vorliegt, nicht seit wann. Wer die Liste in Durchgängen abarbeitet, konnte
  // Neuzugänge nicht von längst geprüften Uploads unterscheiden.
  describe('Uploadzeitpunkt der Dokumente', () => {
    function entryWithDocuments(
      documents: AdminLicenseEntry['documents']
    ): AdminLicenseEntry {
      return { ...entry('Dokument'), documents } as AdminLicenseEntry;
    }

    it('liefert den Uploadzeitpunkt einer Dokumentart', () => {
      const component = TestBed.createComponent(
        LicenseAdminGlobalListComponent
      ).componentInstance;
      const e = entryWithDocuments({
        parental_consent: true,
        parental_consent_url: 'https://example.test/doc.pdf',
        parental_consent_uploaded_at: '2026-08-12T09:30:00.000Z',
      });

      expect(component.docUploadedAt(e, 'parental_consent')).toBe(
        '2026-08-12T09:30:00.000Z'
      );
    });

    // Ältere Serverantworten kennen das Feld nicht; die Übersicht darf davon
    // nicht abhängen und zeigt dann weiter nur das Symbol.
    it('bleibt ohne Zeitpunkt bei null', () => {
      const component = TestBed.createComponent(
        LicenseAdminGlobalListComponent
      ).componentInstance;

      expect(
        component.docUploadedAt(
          entryWithDocuments({
            parental_consent: true,
            parental_consent_url: 'https://example.test/doc.pdf',
          }),
          'parental_consent'
        )
      ).toBeNull();
      expect(
        component.docUploadedAt(entryWithDocuments(null), 'parental_consent')
      ).toBeNull();
    });

    // Die documents-Map ist über ihre Index-Signatur auch für boolesche Werte
    // offen (unter <key> steht einer). Läuft ein solcher Wert in die date-Pipe,
    // rendert sie ihn nicht als Datum, sondern wirft. Der Helfer lässt nur
    // Zeichenketten durch, damit eine unerwartete Antwort die Übersicht nicht
    // zerlegt.
    // Eine Zeichenkette ist noch kein lesbares Datum. Die date-Pipe wirft auch
    // dafuer, und zwar mitten in der Change Detection: Die ganze Uebersicht
    // rendert dann nicht mehr, nicht nur diese Zelle.
    it('reicht ein unlesbares Datum nicht durch', () => {
      const component = TestBed.createComponent(
        LicenseAdminGlobalListComponent
      ).componentInstance;

      expect(
        component.docUploadedAt(
          entryWithDocuments({
            parental_consent: true,
            parental_consent_url: 'https://example.test/doc.pdf',
            parental_consent_uploaded_at: 'irgendwann',
          }),
          'parental_consent'
        )
      ).toBeNull();
    });

    it('reicht einen booleschen Wert nicht als Zeitpunkt durch', () => {
      const component = TestBed.createComponent(
        LicenseAdminGlobalListComponent
      ).componentInstance;

      expect(
        component.docUploadedAt(
          entryWithDocuments({
            parental_consent: true,
            parental_consent_url: 'https://example.test/doc.pdf',
            parental_consent_uploaded_at: true as unknown as string,
          }),
          'parental_consent'
        )
      ).toBeNull();
    });
  });

  // Eine versehentliche Ablehnung war endgueltig: Der Antrag fiel aus der Liste
  // der offenen Antraege, und die Entscheidungsmaske der Liga-Seite rendert nur
  // Status "beantragt". Dem Verein blieb ein neuer, kostenpflichtiger Antrag.
  describe('Ablehnung widerrufen', () => {
    // Ohne eigenen error-Zweig laeuft ein Fehlschlag weiter in den globalen
    // Fehlerweg: der ErrorInterceptor zeigt ihn an, der FilteringErrorHandler
    // gibt ihn an Sentry. Genau das ist die Absicht -- im Karma-Lauf ist es
    // aber ein unbehandelter Fehler, und RxJS meldet ihn asynchron, also erst
    // nach dem Testkoerper. Deshalb fuer diesen Block stillgelegt und nicht je
    // Test: sonst reisst der Nachlaeufer die ganze Datei in ein afterAll.
    let previousOnUnhandledError: typeof rxjsConfig.onUnhandledError;

    beforeAll(() => {
      previousOnUnhandledError = rxjsConfig.onUnhandledError;
      rxjsConfig.onUnhandledError = () => undefined;
    });

    afterAll(() => {
      rxjsConfig.onUnhandledError = previousOnUnhandledError;
    });

    function rejected(
      licenseId: string,
      playerId = 42,
      lastName = 'Muster'
    ): AdminLicenseEntry {
      return {
        ...entry(lastName),
        player_id: playerId,
        license_id: licenseId,
        license_status_id: 3,
        license_status: 'Abgelehnt',
      } as AdminLicenseEntry;
    }

    function render(entries: AdminLicenseEntry[]): {
      component: LicenseAdminGlobalListComponent;
      root: HTMLElement;
      detectChanges: () => void;
    } {
      const fixture = TestBed.createComponent(LicenseAdminGlobalListComponent);
      const component = fixture.componentInstance;
      component.allEntries = entries;
      component.applyFilters();
      component.loading = false;
      fixture.detectChanges();
      return {
        component,
        root: fixture.nativeElement,
        detectChanges: () => fixture.detectChanges(),
      };
    }

    // Zeilenweise geprueft und nicht gezaehlt: Eine reine Anzahl waere auch
    // erfuellt, wenn der Knopf in der falschen Zeile stuende.
    it('bietet den Widerruf nur bei abgelehnten Antraegen an', () => {
      const { root } = render([
        rejected('lic-1'),
        { ...entry('Erteilt'), license_id: 'lic-2' } as AdminLicenseEntry,
        {
          ...entry('Zurueckgezogen'),
          license_status_id: 8,
        } as AdminLicenseEntry,
      ]);

      const rows = Array.from(root.querySelectorAll('tbody tr'));
      const withButton = rows.map(
        (row) => row.querySelector('[data-testid="revoke-rejection"]') !== null
      );
      expect(withButton).toEqual([true, false, false]);
    });

    // Nur bis "beantragt", nicht direkt auf "erteilt": Die Genehmigung bleibt
    // eine bewusste Handlung mit Gueltigkeitsdatum und ggf. Erst-/Zweitlizenz.
    it('setzt den Antrag auf "beantragt" zurueck', () => {
      const http = TestBed.inject(HttpTestingController);
      const { component, root, detectChanges } = render([rejected('lic-1')]);

      root
        .querySelector<HTMLButtonElement>('[data-testid="revoke-rejection"]')
        ?.click();
      detectChanges();
      root
        .querySelector<HTMLElement>('[data-testid="revoke-rejection-yes"]')
        ?.click();

      const req = http.expectOne((r) =>
        r.url.endsWith('admin/players/42/handle_license_request.json')
      );
      expect(req.request.body.license_id).toBe('lic-1');
      expect(req.request.body.license_status_id).toBe(2);
      expect(req.request.body.reason).toContain('Ablehnung widerrufen');
      req.flush({});

      expect(component.allEntries[0].license_status_id).toBe(2);
    });

    // Die Bestaetigung haengt an der Lizenz, nicht am Spieler: Wer in zwei Ligen
    // abgelehnt wurde, hat zwei Zeilen, und nur eine davon ist gemeint.
    it('fragt nur in der angeklickten Zeile nach', () => {
      const { component, root, detectChanges } = render([
        rejected('lic-1'),
        rejected('lic-2'),
      ]);

      component.startRevoke(component.allEntries[1]);
      detectChanges();

      expect(
        root.querySelectorAll('[data-testid="revoke-rejection"]').length
      ).toBe(1);
      expect(
        root.querySelectorAll('[data-testid="revoke-rejection-yes"]').length
      ).toBe(1);
    });

    // Die widerrufene Zeile passt nicht mehr zum Statusfilter "abgelehnt" und
    // muss aus der Trefferliste – aber ohne die Liste auf Seite 1 zu reissen.
    it('filtert neu und bleibt auf der Seite', () => {
      const http = TestBed.inject(HttpTestingController);
      const fixture = TestBed.createComponent(LicenseAdminGlobalListComponent);
      const component = fixture.componentInstance;
      component.allEntries = Array.from({ length: 120 }, (_, i) =>
        rejected(`lic-${i}`, i + 1, `Spieler${i}`)
      );
      component.filterStatusId = 3;
      component.applyFilters();
      component.changePage(3);

      component.revokeRejection(component.allEntries[60]);
      http
        .expectOne((r) =>
          r.url.endsWith('admin/players/61/handle_license_request.json')
        )
        .flush({});

      expect(component.filteredEntries.length).toBe(119);
      expect(component.currentPage).toBe(3);
    });

    // Nach dem Erfolg muss der Riegel fallen. Bleibt er stehen, schluckt die
    // Maske jeden weiteren Widerruf still - der Riegel gilt je Zeile, aber ohne
    // Freigabe waere diese Zeile dauerhaft tot.
    it('gibt die Zeile nach dem Widerruf wieder frei', () => {
      const http = TestBed.inject(HttpTestingController);
      const { component } = render([rejected('lic-1')]);

      component.revokeRejection(component.allEntries[0]);
      http
        .expectOne((r) =>
          r.url.endsWith('admin/players/42/handle_license_request.json')
        )
        .flush({});

      expect(component.revokingLicenseId).toBeNull();
      expect(component.allEntries[0].license_status_id).toBe(2);
    });

    // Der Riegel war zuerst global. Eine zweite Zeile liess sich dann waehrend
    // eines laufenden Widerrufs nicht widerrufen, obwohl ihr Knopf gar nicht
    // deaktiviert war - der Klick fiel stumm ins Leere.
    it('sperrt nur die laufende Zeile, nicht die Nachbarzeile', () => {
      const http = TestBed.inject(HttpTestingController);
      const { component } = render([
        rejected('lic-1', 42),
        rejected('lic-2', 43),
      ]);

      component.revokeRejection(component.allEntries[0]);
      component.revokeRejection(component.allEntries[1]);

      // Beide Anfragen sind unterwegs: Der globale Riegel haette die zweite
      // verworfen, und expectOne waere daran gescheitert.
      const first = http.match((r) =>
        r.url.endsWith('admin/players/42/handle_license_request.json')
      );
      const second = http.match((r) =>
        r.url.endsWith('admin/players/43/handle_license_request.json')
      );
      expect(first.length).toBe(1);
      expect(second.length).toBe(1);

      second[0].flush({});
      first[0].flush({});
      expect(component.allEntries[0].license_status_id).toBe(2);
      expect(component.allEntries[1].license_status_id).toBe(2);
    });

    // Waehrend eine Zeile laeuft, oeffnet die Bedienung die Rueckfrage einer
    // anderen. Trifft die Antwort der ersten ein, darf sie die fremde Rueckfrage
    // nicht zuklappen - sonst verschwindet sie unter dem Mauszeiger, begleitet
    // von der Erfolgsmeldung fuer einen anderen Spieler.
    it('laesst die Rueckfrage einer anderen Zeile stehen', () => {
      const http = TestBed.inject(HttpTestingController);
      const { component } = render([
        rejected('lic-1', 42),
        rejected('lic-2', 43),
      ]);

      component.revokeRejection(component.allEntries[0]);
      component.startRevoke(component.allEntries[1]);
      http
        .expectOne((r) =>
          r.url.endsWith('admin/players/42/handle_license_request.json')
        )
        .flush({});

      expect(component.confirmRevokeLicenseId).toBe('lic-2');
    });

    // Die Liste wird einmal geladen. Wurde der Antrag zwischenzeitlich anderswo
    // genehmigt, zeigt die Zeile noch "abgelehnt" - ein Widerruf setzte dann
    // eine erteilte Lizenz auf "beantragt" zurueck. Die API kann das nicht
    // abfangen, sie prueft nur, dass der Status abweicht.
    it('widerruft nichts, wenn die Zeile nicht mehr abgelehnt ist', () => {
      const http = TestBed.inject(HttpTestingController);
      const { component } = render([rejected('lic-1')]);
      component.allEntries[0].license_status_id = 1;

      component.revokeRejection(component.allEntries[0]);

      http.expectNone((r) =>
        r.url.endsWith('admin/players/42/handle_license_request.json')
      );
      expect(component.revokingLicenseId).toBeNull();
      expect(component.allEntries[0].license_status_id).toBe(1);
    });

    // Der Fehlerzweig war zuerst eine eigene Meldung. Die stapelte sich ueber
    // die des ErrorInterceptors, der 4xx bereits anzeigt. Ohne eigenen Zweig
    // bleibt der Zustand trotzdem brauchbar: Riegel frei, Rueckfrage offen,
    // Zeile unveraendert, zweiter Versuch geht raus.
    // Dass hier ueberhaupt etwas abgefangen werden muss, ist der Beweis fuer die
    // Absicht: Ohne eigenen error-Zweig laeuft der Fehlschlag weiter in den
    // globalen Fehlerweg (ErrorInterceptor fuer die Meldung, FilteringErrorHandler
    // fuer Sentry). Im Karma-Lauf ist das ein unbehandelter Fehler, der die
    // ganze Datei abbricht -- deshalb nur fuer diesen Spec stillgelegt. Wird der
    // eigene Zweig je wieder eingebaut, faellt die Zusicherung darunter auf.
    it('bleibt nach einem Fehlschlag versuchsbereit', () => {
      const http = TestBed.inject(HttpTestingController);
      const { component } = render([rejected('lic-1')]);
      component.startRevoke(component.allEntries[0]);

      component.revokeRejection(component.allEntries[0]);
      http
        .expectOne((r) =>
          r.url.endsWith('admin/players/42/handle_license_request.json')
        )
        .flush(
          { message: 'Spieler ist gesperrt' },
          { status: 422, statusText: 'Unprocessable Entity' }
        );

      expect(component.revokingLicenseId).toBeNull();
      expect(component.confirmRevokeLicenseId).toBe('lic-1');
      expect(component.allEntries[0].license_status_id).toBe(3);

      component.revokeRejection(component.allEntries[0]);
      http
        .expectOne((r) =>
          r.url.endsWith('admin/players/42/handle_license_request.json')
        )
        .flush({});
      expect(component.allEntries[0].license_status_id).toBe(2);
    });

    // Genau der Fall, fuer den die Klemme in reapplyFiltersKeepingPage da ist:
    // Der letzte Eintrag der letzten Seite verlaesst die Trefferliste, die
    // gemerkte Seitenzahl liegt danach hinter dem Ende.
    it('rueckt eine Seite zurueck, wenn die letzte Seite leer wird', () => {
      const http = TestBed.inject(HttpTestingController);
      const fixture = TestBed.createComponent(LicenseAdminGlobalListComponent);
      const component = fixture.componentInstance;
      component.allEntries = Array.from({ length: 101 }, (_, i) =>
        rejected(`lic-${i}`, i + 1, `Spieler${i}`)
      );
      component.filterStatusId = 3;
      component.applyFilters();
      component.changePage(5);

      component.revokeRejection(component.allEntries[100]);
      http
        .expectOne((r) =>
          r.url.endsWith('admin/players/101/handle_license_request.json')
        )
        .flush({});

      expect(component.numberOfPages).toBe(4);
      expect(component.currentPage).toBe(4);
      expect(component.pagedEntries.length).toBe(25);
    });

    it('schliesst die Rueckfrage beim Abbrechen, ohne etwas zu schicken', () => {
      const http = TestBed.inject(HttpTestingController);
      const { component, root, detectChanges } = render([rejected('lic-1')]);
      component.startRevoke(component.allEntries[0]);
      detectChanges();

      root
        .querySelector<HTMLElement>('[data-testid="revoke-rejection-cancel"]')
        ?.click();

      expect(component.confirmRevokeLicenseId).toBeNull();
      expect(component.revokingLicenseId).toBeNull();
      http.expectNone((r) =>
        r.url.endsWith('admin/players/42/handle_license_request.json')
      );
    });

    // Der zweite Klick wuerde den Statuswechsel nicht wiederholen (die API sieht
    // dann keinen Unterschied mehr), aber eine zweite Erfolgsmeldung erzeugen.
    it('schickt einen laufenden Widerruf nicht zweimal los', () => {
      const http = TestBed.inject(HttpTestingController);
      const { component } = render([rejected('lic-1')]);

      component.revokeRejection(component.allEntries[0]);
      component.revokeRejection(component.allEntries[0]);

      // match() statt expectOne(): Die Zahl der Aufrufe ist hier die Aussage,
      // und ein zweiter Aufruf soll als "2 statt 1" scheitern, nicht als
      // "mehr als eine Uebereinstimmung".
      const requests = http.match((r) =>
        r.url.endsWith('admin/players/42/handle_license_request.json')
      );
      expect(requests.length).toBe(1);
      requests[0].flush({});
    });
  });
  // ---------------------------------------------------------------------------
  // Sperren (api#605)
  // ---------------------------------------------------------------------------

  describe('Sperren', () => {
    function suspendedEntry(): AdminLicenseEntry {
      return {
        player_id: 42,
        player_last_name: 'Gesperrt',
        player_first_name: 'Test',
        league_id: 1,
        league_name: 'Liga',
        team_name: 'Team',
        license_status_id: 9,
        license_status: 'gesperrt',
        base_status_id: 1,
        base_status: 'erteilt',
        suspension: {
          id: 7,
          scope_kind: 'competition',
          scope_summary: 'Herren Großfeld, Ligaspielbetrieb',
          valid_from: '2026-09-01',
          valid_until: null,
          games_total: 3,
          games_served: 1,
          remaining_games: 2,
          reason: 'Tätlichkeit',
        },
      } as AdminLicenseEntry;
    }

    it('färbt gesperrt rot wie eine Ablehnung', () => {
      const component = TestBed.createComponent(
        LicenseAdminGlobalListComponent
      ).componentInstance;

      expect(component.statusBadgeClass(9)).toContain('red');
      expect(component.statusBadgeClass(1)).toContain('green');
    });

    it('hebt eine Sperre auf und lädt danach neu', () => {
      const fixture = TestBed.createComponent(LicenseAdminGlobalListComponent);
      const component = fixture.componentInstance;
      const http = TestBed.inject(HttpTestingController);
      component.canLiftSuspension = true;
      const load = spyOn(component, 'load');

      component.liftSuspension(suspendedEntry(), 7);

      const req = http.expectOne((r) =>
        r.url.includes('admin/players/42/suspensions/7')
      );
      expect(req.request.method).toBe('DELETE');
      req.flush({});
      expect(load).toHaveBeenCalled();
    });

    it('ohne Recht wird nicht aufgehoben', () => {
      const fixture = TestBed.createComponent(LicenseAdminGlobalListComponent);
      const component = fixture.componentInstance;
      const http = TestBed.inject(HttpTestingController);
      component.canLiftSuspension = false;

      component.liftSuspension(suspendedEntry(), 7);

      // Kein Aufruf: Ohne Recht faellt der Knopf im Template weg, und die
      // Methode faellt zusaetzlich zu -- der Endpunkt selbst prueft ohnehin.
      http.expectNone((r) => r.url.includes('suspensions'));
    });
  });

  // Die Datei ist die Arbeitsgrundlage fuer Abrechnung und Meldungen an den
  // Landesverband. Ohne Nummer laesst sich eine Zeile nicht eindeutig einem
  // Profil zuordnen, und das Geburtsjahr allein trennt zwei namensgleiche
  // Personen desselben Jahrgangs nicht.
  // Einige Landesverbaende genehmigen je Spieler hoechstens sechs oder acht
  // Lizenzen. Ohne die Zahl musste man die Zeilen der Person durchzaehlen --
  // und sah dabei die Lizenzen anderer Verbaende gar nicht (api#713).
  describe('Lizenzanzahl der Saison', () => {
    function renderCells(entries: AdminLicenseEntry[]): HTMLTableCellElement[] {
      const fixture = TestBed.createComponent(LicenseAdminGlobalListComponent);
      const component = fixture.componentInstance;
      component.allEntries = entries;
      component.applyFilters();
      component.loading = false;
      fixture.detectChanges();

      // Ueber die Marke und nicht ueber den Spaltenindex: Eine spaeter davor
      // eingefuegte Spalte wuerde sonst still die falsche Zelle pruefen.
      return Array.from(
        fixture.nativeElement.querySelectorAll(
          'tbody td[data-testid="license-count"]'
        )
      );
    }

    function renderRow(
      counts: Partial<AdminLicenseEntry>
    ): HTMLTableCellElement {
      return renderCells([
        { ...entry('Muster'), player_id: 42, ...counts } as AdminLicenseEntry,
      ])[0];
    }

    it('zeigt die erteilten Lizenzen und die offenen Antraege getrennt', () => {
      const zelle = renderRow({
        licenses_approved_season: 6,
        licenses_requested_season: 2,
      });

      // Zwei Zahlen, nicht eine Summe: Sechs sind erteilt, zwei weitere
      // liegen noch als Antrag vor. Der Abstand dazwischen ist Rand (ml-1),
      // deshalb steht hier kein Leerzeichen.
      const zahlen = Array.from(zelle.querySelectorAll('span')).map((s) =>
        s.textContent?.trim()
      );
      expect(zahlen).toEqual(['6', '+2']);
    });

    it('nennt nur die erteilten, wenn kein Antrag offen ist', () => {
      const zelle = renderRow({
        licenses_approved_season: 3,
        licenses_requested_season: 0,
      });

      expect(zelle.textContent?.trim()).toBe('3');
      expect(zelle.textContent).not.toContain('+');
    });

    // Eine aeltere API kennt die Felder nicht -- das passiert, solange das
    // Frontend vor der API ausgeliefert ist. Eine 0 waere dort nachweislich
    // falsch, denn die Zeile gibt es nur, WEIL diese Lizenz existiert, und sie
    // saehe zugleich aus wie ein Messwert: Der Verband laese "noch keine
    // Lizenz" und genehmigte die naechste.
    it('zeigt einen Strich, wenn die API die Zahlen nicht mitliefert', () => {
      expect(renderRow({}).textContent?.trim()).toBe('–');
    });

    // Die Zahl gehoert zur Person. Haelt eine Zeile eine eigene, ist die
    // Spalte wertlos -- dann zaehlt man wieder von Hand.
    it('zeigt an allen Zeilen desselben Spielers dieselbe Zahl', () => {
      const zellen = renderCells([
        {
          ...entry('Muster'),
          player_id: 42,
          team_name: 'Liga-Mannschaft',
          licenses_approved_season: 4,
        } as AdminLicenseEntry,
        {
          ...entry('Muster'),
          player_id: 42,
          team_name: 'Pokal-Mannschaft',
          licenses_approved_season: 4,
        } as AdminLicenseEntry,
      ]);

      expect(zellen.length).toBe(2);
      expect(zellen.map((z) => z.textContent?.trim())).toEqual(['4', '4']);
    });
  });

  // Staging-Test GF-Paket (28.12.2026), Funde 20 und 28.
  describe('Teamlink und Ausnahme', () => {
    function render(
      e: Partial<AdminLicenseEntry>,
      isAdmin: boolean
    ): HTMLElement {
      const fixture = TestBed.createComponent(LicenseAdminGlobalListComponent);
      const component = fixture.componentInstance;
      component.allEntries = [
        { ...entry('Muster'), express: false, ...e } as AdminLicenseEntry,
      ];
      component.applyFilters();
      component.loading = false;
      component.isAdmin = isAdmin;
      fixture.detectChanges();
      return fixture.nativeElement;
    }

    it('verlinkt den Teamnamen nur für den Admin', () => {
      expect(
        render({}, true).querySelector('[data-testid="team-link"]')
      ).toBeTruthy();
      expect(
        render({}, false).querySelector('[data-testid="team-link"]')
      ).toBeNull();
    });

    it('zeigt das Abzeichen „Ausnahme“ mit dem Grund als Titel', () => {
      const badge = render(
        { gf_exception_reason: 'Beschluss des Präsidiums' },
        false
      ).querySelector('[data-testid="gf-exception-badge"]');
      expect(badge?.getAttribute('title')).toBe('Beschluss des Präsidiums');
      expect(
        render({}, false).querySelector('[data-testid="gf-exception-badge"]')
      ).toBeNull();
    });
  });

  describe('Kostenfrei abgelehnt', () => {
    function render(e: Partial<AdminLicenseEntry>): HTMLElement {
      const fixture = TestBed.createComponent(LicenseAdminGlobalListComponent);
      const component = fixture.componentInstance;
      component.allEntries = [
        { ...entry('Muster'), express: false, ...e } as AdminLicenseEntry,
      ];
      component.applyFilters();
      component.loading = false;
      fixture.detectChanges();
      return fixture.nativeElement;
    }

    it('zeigt das Badge statt des Strichs', () => {
      const root = render({ free_rejection: true });
      const badge = root.querySelector('[data-testid="free-rejection-badge"]');
      expect(badge?.textContent?.trim()).toBe('Kostenfrei abgelehnt');
      expect(badge?.parentElement?.textContent).not.toContain('–');
    });

    it('zeigt ohne Markierung kein Badge', () => {
      const root = render({});
      expect(
        root.querySelector('[data-testid="free-rejection-badge"]')
      ).toBeNull();
    });
  });

  // Seit api#787 liefert die API auch geloeschte (4), transferungueltige (6)
  // und ignorierte (7) Lizenzen. Der Filter fasst sie zu "ungueltig" zusammen.
  describe('Statusfilter ungueltig und gesperrt', () => {
    function withStatus(id: number): AdminLicenseEntry {
      return { ...entry(`Status${id}`), license_status_id: id };
    }

    function filtered(statusId: number): number[] {
      const component = TestBed.createComponent(
        LicenseAdminGlobalListComponent
      ).componentInstance;
      component.allEntries = [1, 2, 3, 4, 6, 7, 8, 9].map(withStatus);
      component.filterStatusId = statusId;
      component.applyFilters();
      return component.filteredEntries.map((e) => e.license_status_id);
    }

    it('bietet ungueltig und gesperrt als Optionen an', () => {
      const component = TestBed.createComponent(
        LicenseAdminGlobalListComponent
      ).componentInstance;
      component['buildStaticLabels']();
      expect(component.statusOptions.map((o) => o.value)).toEqual([
        null,
        1,
        2,
        3,
        8,
        4,
        9,
      ]);
    });

    it('fasst geloescht, Transfer und ignoriert unter ungueltig zusammen', () => {
      expect(filtered(4)).toEqual([4, 6, 7]);
    });

    it('findet gesperrte Lizenzen', () => {
      expect(filtered(9)).toEqual([9]);
    });

    it('laesst die uebrigen Filter exakt', () => {
      expect(filtered(8)).toEqual([8]);
    });

    function renderRow(row: Partial<AdminLicenseEntry>): HTMLElement {
      const fixture = TestBed.createComponent(LicenseAdminGlobalListComponent);
      const component = fixture.componentInstance;
      component.allEntries = [{ ...entry('Muster'), ...row }];
      component.applyFilters();
      component.loading = false;
      fixture.detectChanges();
      return fixture.nativeElement;
    }

    it('zeigt bei einer geloeschten Lizenz Grund und Datum der Statusaenderung', () => {
      const root = renderRow({
        license_status_id: 4,
        license_id: 'lic-4',
        status_reason: 'Doppelt beantragt',
        status_changed_at: '2026-10-01T10:00:00Z',
      });

      const reason = root.querySelector('[data-testid="invalid-reason"]');
      expect(reason?.textContent).toContain('Doppelt beantragt');
      expect(reason?.textContent).toContain('01.10.2026');
    });

    // Widerruf haengt an "abgelehnt", Aufheben an einer Sperre; eine
    // ungueltige Lizenz hat keins von beidem.
    it('bietet bei einer ungueltigen Lizenz weder Widerruf noch Aufheben an', () => {
      const root = renderRow({
        license_status_id: 6,
        license_id: 'lic-6',
        status_reason: 'Transfer',
      });

      expect(root.querySelector('[data-testid="revoke-rejection"]')).toBeNull();
      expect(root.querySelector('[data-testid="lift-suspension"]')).toBeNull();
    });

    it('zeigt ohne Grund und Datum keine leere Zeile unter dem Status', () => {
      const root = renderRow({ license_status_id: 7, license_id: 'lic-7' });

      expect(root.querySelector('[data-testid="invalid-reason"]')).toBeNull();
    });

    it('zeigt den Grund nur bei ungueltigen Lizenzen, nicht bei zurueckgezogenen', () => {
      const root = renderRow({
        license_status_id: 8,
        license_id: 'lic-8',
        status_reason: 'Vom Verein zurueckgezogen',
        status_changed_at: '2026-10-01T10:00:00Z',
      });

      expect(root.querySelector('[data-testid="invalid-reason"]')).toBeNull();
    });

    // Bei einer ungueltigen Lizenz ist ein fehlendes Dokument kein
    // Handlungsbedarf mehr.
    it('markiert fehlende Dokumente einer ungueltigen Lizenz nicht rot', () => {
      const missing = {
        license_id: 'lic-x',
        required_documents: ['parental_consent', 'id_copy'],
        documents: { parental_consent: false, id_copy: false },
      };

      const invalid = renderRow({ ...missing, license_status_id: 4 });
      expect(invalid.querySelectorAll('td .bg-red-100').length).toBe(0);

      const approved = renderRow({ ...missing, license_status_id: 1 });
      expect(approved.querySelectorAll('td .bg-red-100').length).toBe(2);
    });
  });

  describe('CSV-Ausfuhr', () => {
    let blobs: Blob[];

    beforeEach(() => {
      // downloadCsv haengt die Datei an ein <a> und klickt es an. Der Klick
      // bleibt hier stumm, der Inhalt wird ueber den Blob gelesen.
      blobs = [];
      spyOn(URL, 'createObjectURL').and.callFake((blob: Blob | MediaSource) => {
        blobs.push(blob as Blob);
        return 'blob:test';
      });
      spyOn(URL, 'revokeObjectURL');
      spyOn(HTMLAnchorElement.prototype, 'click');
    });

    function exportRows(entries: AdminLicenseEntry[]): Promise<string[]> {
      const component = TestBed.createComponent(
        LicenseAdminGlobalListComponent
      ).componentInstance;
      component.allEntries = entries;
      component.applyFilters();
      component.exportCsv();

      expect(blobs.length).toBe(1);
      return blobs[0].text().then((text) => text.split('\r\n'));
    }

    // Warum eine Lizenz ungueltig ist, steht nur in der letzten
    // Statusaenderung (api#787).
    it('fuehrt Zeitpunkt, Person und Grund der letzten Statusaenderung hinten', async () => {
      const [header, row] = await exportRows([
        {
          ...entry('Muster'),
          license_status_id: 4,
          license_status: 'ungültig: gelöscht',
          status_changed_at: '2026-10-01T10:00:00Z',
          status_changed_by_name: 'Erika Muster',
          status_reason: 'Doppelt beantragt',
        } as AdminLicenseEntry,
      ]);

      expect(
        header.endsWith('"Statusaenderung am";"Statusaenderung durch";"Grund"')
      ).toBeTrue();
      expect(row).toContain('"ungültig: gelöscht"');
      expect(
        row.endsWith('"01.10.2026";"Erika Muster";"Doppelt beantragt"')
      ).toBeTrue();
    });

    it('fuehrt Spielernummer und volles Geburtsdatum vorne', async () => {
      const [header, row] = await exportRows([
        {
          ...entry('Muster'),
          player_id: 4711,
          player_birthdate: '2012-05-04',
        } as AdminLicenseEntry,
      ]);

      expect(
        header.startsWith('"Spieler-ID";"Nachname";"Vorname";"Geburtsdatum";')
      ).toBeTrue();
      expect(row.startsWith('"4711";"Muster";"Test";"04.05.2012";')).toBeTrue();
    });

    it('fuehrt die Lizenzzahlen der Saison hinter dem Geburtsdatum', async () => {
      const [header, row] = await exportRows([
        {
          ...entry('Muster'),
          player_id: 4711,
          player_birthdate: '2012-05-04',
          licenses_approved_season: 6,
          licenses_requested_season: 1,
        } as AdminLicenseEntry,
      ]);

      expect(header).toContain('"Lizenzen Saison";"davon offen beantragt"');
      expect(
        row.startsWith('"4711";"Muster";"Test";"04.05.2012";"6";"1";')
      ).toBeTrue();
    });

    // Aus dieser Datei wird abgerechnet und an den Landesverband gemeldet.
    // Eine erfundene 0 waere dort teurer als eine leere Zelle.
    it('laesst die Lizenzspalten leer, wenn die API sie nicht liefert', async () => {
      const [, row] = await exportRows([
        { ...entry('Ohne'), player_id: 12 } as AdminLicenseEntry,
      ]);

      expect(row.startsWith('"12";"Ohne";"Test";"";"";"";')).toBeTrue();
    });

    // Das Geburtsdatum ist ein Pflichtfeld am Profil, aber der Altbestand
    // kennt Luecken. Eine leere Zelle ist dort richtig -- kein "NaN.NaN.NaN".
    it('laesst die Spalte leer, wenn kein Geburtsdatum vorliegt', async () => {
      const [, row] = await exportRows([
        {
          ...entry('Ohne'),
          player_id: 12,
          player_birthdate: null,
        } as unknown as AdminLicenseEntry,
      ]);

      expect(row.startsWith('"12";"Ohne";"Test";"";')).toBeTrue();
    });

    // Die Spalte trennt Haupt- von Zusatzlizenz. Eine abgelehnte oder
    // zurueckgezogene Lizenz ist keine von beiden, die API liefert dafuer kein
    // Etikett -- und in der Datei, aus der abgerechnet wird, bleibt die Zelle
    // dann leer. Vorher fiel sie in den Sonst-Zweig und stand als
    // Zusatzlizenz da, also als haette der Spieler seine Hauptlizenz woanders.
    // Aus der Datei wird abgerechnet. Kopf und Zeile muessen dieselbe Spalte
    // treffen, sonst verrutscht alles dahinter, auch die Datumsspalten.
    it('fuehrt die kostenfreie Ablehnung hinter der Reaktivierung', async () => {
      const [header, frei, normal] = await exportRows([
        {
          ...entry('Frei'),
          express: false,
          free_rejection: true,
          requested_at: '2026-09-28T10:00:00Z',
        } as AdminLicenseEntry,
        { ...entry('Normal'), express: false } as AdminLicenseEntry,
      ]);
      const cells = (line: string) => line.split(';');
      const col = cells(header).indexOf('"Kostenfrei abgelehnt"');

      expect(col).toBe(cells(header).indexOf('"Reaktivierung"') + 1);
      expect(cells(header)[col + 1]).toBe('"Beantragt am"');
      expect(cells(frei)[col]).toBe('"Ja"');
      expect(cells(frei)[col + 1]).toBe('"28.09.2026"');
      expect(cells(normal)[col]).toBe('"Nein"');
    });

    it('laesst die Lizenztyp-Spalte ohne Etikett leer', async () => {
      const zeilen = await exportRows([
        { ...entry('Haupt'), license_type: 'primary' } as AdminLicenseEntry,
        { ...entry('Zusatz'), license_type: 'secondary' } as AdminLicenseEntry,
        {
          ...entry('Abgelehnt'),
          license_type: null,
        } as unknown as AdminLicenseEntry,
      ]);
      const zeile = (name: string) =>
        zeilen.find((z) => z.includes(`"${name}"`)) ?? '';

      expect(zeile('Haupt')).toContain('"Hauptlizenz"');
      expect(zeile('Zusatz')).toContain('"Zusatzlizenz"');
      expect(zeile('Abgelehnt')).not.toContain('lizenz"');
    });
  });

  // Rueckmeldung LV: Wer nach "beantragt" filtert, einen Antrag oeffnet und
  // genehmigt, landete nach dem Ruecksprung wieder bei "Alle Status" (fe#527).
  describe('Filterauswahl nach dem Ruecksprung', () => {
    const seasons = [
      { id: 17, name: '2025/2026', current: false },
      { id: 18, name: '2026/2027', current: true },
    ] as Season[];

    function open(): {
      component: LicenseAdminGlobalListComponent;
      destroy: () => void;
      licenseRequests: () => ReturnType<HttpTestingController['match']>;
    } {
      TestBed.inject(AssociationService).seasons$ = of(seasons);
      const fixture = TestBed.createComponent(LicenseAdminGlobalListComponent);
      fixture.detectChanges();
      const http = TestBed.inject(HttpTestingController);
      return {
        component: fixture.componentInstance,
        destroy: () => fixture.destroy(),
        licenseRequests: () =>
          http.match((r) => r.url.endsWith('admin/licenses.json')),
      };
    }

    function requested(lastName: string): AdminLicenseEntry {
      return { ...entry(lastName), license_status_id: 2 } as AdminLicenseEntry;
    }

    it('stellt Status und uebrige Filter der vorigen Liste wieder her', () => {
      const first = open();
      first.licenseRequests().forEach((r) => r.flush([]));
      first.component.filterStatusId = 2;
      first.component.clubSearch = 'Berlin';
      first.component.filterExpressOnly = true;
      first.destroy();

      const second = open();

      expect(second.component.filterStatusId).toBe(2);
      expect(second.component.clubSearch).toBe('Berlin');
      expect(second.component.filterExpressOnly).toBeTrue();
    });

    it('filtert die neu geladene Liste mit der wiederhergestellten Auswahl', () => {
      const first = open();
      first.licenseRequests().forEach((r) => r.flush([]));
      first.component.filterStatusId = 2;
      first.destroy();

      const second = open();
      second
        .licenseRequests()
        .forEach((r) => r.flush([entry('Erteilt'), requested('Offen')]));

      expect(
        second.component.filteredEntries.map((e) => e.player_last_name)
      ).toEqual(['Offen']);
    });

    // Die Saison steuert, welche Lizenzen die API liefert. Ohne eigenen
    // Ladeaufruf bliebe die Liste mit gesetzter Saison leer, weil die
    // Vorbelegung auf die aktuelle Saison (und mit ihr der Aufruf) entfaellt.
    it('laedt die Liste der zuvor gewaehlten Saison', () => {
      const first = open();
      first.licenseRequests().forEach((r) => r.flush([]));
      first.component.filterSeasonId = 17;
      first.destroy();

      const second = open();
      const requests = second.licenseRequests();

      expect(requests.length).toBe(1);
      expect(requests[0].request.params.get('season_id')).toBe('17');
    });

    it('kehrt auf die zuvor offene Seite zurueck', () => {
      const first = open();
      first
        .licenseRequests()
        .forEach((r) =>
          r.flush(Array.from({ length: 60 }, (_, i) => requested(`S${i}`)))
        );
      first.component.changePage(3);
      first.destroy();

      const second = open();
      second
        .licenseRequests()
        .forEach((r) =>
          r.flush(Array.from({ length: 60 }, (_, i) => requested(`S${i}`)))
        );

      expect(second.component.currentPage).toBe(3);
    });

    // Sind seit dem Verlassen Antraege weggefallen (genehmigt, also nicht mehr
    // "beantragt"), kann die alte Seite hinter dem Ende liegen.
    it('bleibt auf der letzten Seite, wenn die Treffer weniger geworden sind', () => {
      const first = open();
      first
        .licenseRequests()
        .forEach((r) =>
          r.flush(Array.from({ length: 60 }, (_, i) => requested(`S${i}`)))
        );
      first.component.changePage(3);
      first.destroy();

      const second = open();
      second
        .licenseRequests()
        .forEach((r) =>
          r.flush(Array.from({ length: 30 }, (_, i) => requested(`S${i}`)))
        );

      expect(second.component.currentPage).toBe(2);
    });

    // Ab- und Anmelden laedt die Seite nicht neu. Die naechste Person im selben
    // Tab saehe sonst die Suchbegriffe der vorigen.
    it('stellt die Auswahl eines anderen Kontos nicht wieder her', () => {
      const session = TestBed.inject(SessionService);
      session.currentUser = { id: 1 } as User;
      const first = open();
      first.licenseRequests().forEach((r) => r.flush([]));
      first.component.clubSearch = 'Berlin';
      first.destroy();

      session.currentUser = { id: 2 } as User;
      const second = open();

      expect(second.component.clubSearch).toBe('');
    });

    // Ein Verband, der in der neuen Liste nicht mehr vorkommt, stuende im
    // Auswahlfeld leer da und filterte die Liste trotzdem leer.
    it('verwirft einen wiederhergestellten Verband ohne Eintraege', () => {
      const first = open();
      first
        .licenseRequests()
        .forEach((r) => r.flush([{ ...entry('A'), game_operation_id: 7 }]));
      first.component.filterGameOperationId = 7;
      first.destroy();

      const second = open();
      second
        .licenseRequests()
        .forEach((r) => r.flush([{ ...entry('B'), game_operation_id: 8 }]));

      expect(second.component.filterGameOperationId).toBeNull();
      expect(second.component.filteredEntries.length).toBe(1);
    });

    it('beginnt ohne vorigen Besuch mit der aktuellen Saison und ohne Filter', () => {
      const { component, licenseRequests } = open();
      const requests = licenseRequests();

      expect(component.filterStatusId).toBeNull();
      expect(component.filterSeasonId).toBe(18);
      expect(requests.length).toBe(1);
      expect(requests[0].request.params.get('season_id')).toBe('18');
    });
  });

  // Seltene Filter liegen im einklappbaren Bereich "Weitere Filter". Der
  // Zaehler und das offene Starten sollen verhindern, dass ein unsichtbarer
  // Filter die Liste ohne erkennbaren Grund leert.
  describe('Weitere Filter', () => {
    function open(): {
      fixture: ReturnType<
        typeof TestBed.createComponent<LicenseAdminGlobalListComponent>
      >;
      component: LicenseAdminGlobalListComponent;
    } {
      TestBed.inject(AssociationService).seasons$ = of([
        { id: 18, name: '2026/2027', current: true },
      ] as Season[]);
      const fixture = TestBed.createComponent(LicenseAdminGlobalListComponent);
      fixture.detectChanges();
      TestBed.inject(HttpTestingController)
        .match((r) => r.url.endsWith('admin/licenses.json'))
        .forEach((r) => r.flush([]));
      fixture.detectChanges();
      return { fixture, component: fixture.componentInstance };
    }

    // Liest den gerenderten Bereich: offen laut <details>, Zaehler aus der
    // Plakette im <summary> (null, wenn keine angezeigt wird).
    function collapsible(
      fixture: ReturnType<
        typeof TestBed.createComponent<LicenseAdminGlobalListComponent>
      >
    ): { count: number | null; open: boolean } {
      const details: HTMLDetailsElement = fixture.nativeElement.querySelector(
        '[data-testid="more-filters"] details'
      );
      const badge = details.querySelector('summary span');
      return {
        open: details.open,
        count: badge ? Number(badge.textContent?.trim()) : null,
      };
    }

    it('zaehlt ohne Auswahl nichts und startet zugeklappt', () => {
      const { fixture, component } = open();

      expect(component.moreFiltersCount).toBe(0);
      expect(component.moreFiltersOpen).toBeFalse();
      expect(collapsible(fixture).count).toBeNull();
      expect(collapsible(fixture).open).toBeFalse();
    });

    it('zaehlt jeden Filter im Bereich, der vom Standard abweicht', () => {
      const { component } = open();

      component.filterFieldSize = 'GF';
      // "maennlich" ist false und muss trotzdem zaehlen
      component.filterFemale = false;
      component.filterAgeGroup = 'U17';
      component.filterLeagueClassId = '3';
      component.filterLeagueType = 'cup';
      component.filterLicenseType = 'primary';
      component.filterGfRole = 'none';
      component.filterExpressOnly = true;

      expect(component.moreFiltersCount).toBe(8);
    });

    it('zaehlt die sichtbaren Filter nicht mit', () => {
      const { component } = open();

      component.search = 'Muster';
      component.clubSearch = 'Berlin';
      component.filterGameOperationId = 7;
      component.filterLeagueId = 3;
      component.filterStatusId = 2;

      expect(component.moreFiltersCount).toBe(0);
    });

    it('zeigt den Zaehler am Bereich und setzt ihn mit "Filter zuruecksetzen" auf 0', () => {
      const { fixture, component } = open();

      component.filterExpressOnly = true;
      component.filterLicenseType = 'secondary';
      // OnPush: im Bauteil selbst markieren, nicht im Testgeruest
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      expect(collapsible(fixture).count).toBe(2);

      component.resetFilters();
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      expect(collapsible(fixture).count).toBeNull();
    });

    it('startet offen, wenn eine gemerkte Auswahl dort einen Filter setzt', () => {
      const first = open();
      first.component.filterAgeGroup = 'U17';
      first.fixture.destroy();

      const { fixture, component } = open();

      expect(component.moreFiltersOpen).toBeTrue();
      expect(collapsible(fixture).open).toBeTrue();
      expect(collapsible(fixture).count).toBe(1);
    });

    it('bleibt zu, wenn die gemerkte Auswahl nur sichtbare Filter setzt', () => {
      const first = open();
      first.component.filterStatusId = 2;
      first.fixture.destroy();

      const { fixture, component } = open();

      expect(component.moreFiltersOpen).toBeFalse();
      expect(collapsible(fixture).open).toBeFalse();
    });
  });
});
