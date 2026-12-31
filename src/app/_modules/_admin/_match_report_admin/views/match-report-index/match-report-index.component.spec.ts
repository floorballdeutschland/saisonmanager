import {
  getTranslocoTestingModule,
  NotificationService,
} from '@floorball/core';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { GameDayReportRow, GameReportStatus } from '@floorball/types';
import { environment } from 'src/environments/environment';
import { MatchReportIndexComponent } from './match-report-index.component';

function row(overrides: Partial<GameDayReportRow> = {}): GameDayReportRow {
  return {
    id: 1,
    game_number: '10',
    start_time: '18:00',
    game_day_id: 100,
    game_day_number: 1,
    date: '2026-02-01',
    league_id: 5,
    league_name: 'Regionalliga',
    game_operation_slug: 'sbk-ost',
    arena_name: 'Halle',
    hosting_club_name: 'Verein',
    home_team: 'Heim',
    guest_team: 'Gast',
    result_string: '3:2',
    game_status: 'match_record_closed',
    record_created_at: '2026-02-01T19:00:00Z',
    record_updated_at: '2026-02-01T20:30:00Z',
    record_updated_by_name: 'Anna Muster',
    match_record_closed_at: '2026-02-01T20:35:00Z',
    record_comment: null,
    scan_required: false,
    scan: null,
    referee_report: null,
    proceeding_proposal: null,
    checklist_negative_count: 0,
    checklist_veto_submitted_at: null,
    checklist_veto_negative_count: 0,
    flags: {
      protest: false,
      forfait: false,
      special_event_string: null,
      severe_penalty_count: 0,
      missing_audience: false,
      missing_signatures: false,
      missing_referee2: false,
    },
    ...overrides,
  };
}

describe('MatchReportIndexComponent', () => {
  let component: MatchReportIndexComponent;
  let httpMock: HttpTestingController;

  // Ohne detectChanges läuft ngOnInit nicht: Die Tests prüfen Gruppierung,
  // Filter und Aktionen, nicht das Laden von Saisons und Spielbetrieben.
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        getTranslocoTestingModule(),
        HttpClientTestingModule,
        RouterTestingModule,
      ],
      declarations: [MatchReportIndexComponent],
    })
      .overrideTemplate(MatchReportIndexComponent, '')
      .compileComponents();

    component = TestBed.createComponent(
      MatchReportIndexComponent
    ).componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  function loadWith(rows: GameDayReportRow[], truncated = false) {
    component['_load']();
    const req = httpMock.expectOne(
      (r) =>
        r.url === environment.apiURL + 'admin/game_days/report_overview.json'
    );
    req.flush({ truncated, games: rows });
  }

  it('übernimmt Status und Zeitraum aus „Meine Aufgaben“', () => {
    TestBed.inject(ActivatedRoute).snapshot = {
      queryParamMap: convertToParamMap({
        status: 'open',
        vermerk: 'offen',
        bis: '2026-12-30',
      }),
    } as ActivatedRoute['snapshot'];
    component.ngOnInit();

    expect(component.filterStatus).toBe('open');
    expect(component.filterReview).toBe('open');
    const request = httpMock.expectOne((r) =>
      r.url.includes('game_days/report_overview')
    );
    expect(request.request.params.get('date_to')).toBe('2026-12-30');
    expect(request.request.params.get('open_reports')).toBe('true');
    request.flush({ truncated: false, leagues: [], games: [] });
    httpMock.match(() => true);
  });

  it('gibt den Fragetext eines verneinten Punktes aus', () => {
    expect(
      component.checklistQuestion({ item_id: 7, question: 'Halle in Ordnung?' })
    ).toBe('Halle in Ordnung?');
  });

  // Ein vom Landesverband gelöschter Punkt kommt ohne Text. Die Verneinung
  // steht weiter im Bericht, die Zeile darf also nicht leer bleiben.
  it('setzt für einen Punkt ohne Text einen Hinweis ein', () => {
    const fallback = component.checklistQuestion({
      item_id: 7,
      question: null,
    });

    expect(fallback).toBeTruthy();
    expect(component.checklistQuestion({ item_id: 8, question: '   ' })).toBe(
      fallback
    );
  });

  it('gruppiert Spiele nach Spieltag und zählt abgeschlossene Berichte', () => {
    loadWith([
      row({ id: 1, game_day_id: 100, game_status: 'finalized' }),
      row({ id: 2, game_day_id: 100, game_status: 'aftergame' }),
      row({ id: 3, game_day_id: 200, game_status: 'match_record_closed' }),
    ]);

    expect(component.groups.length).toBe(2);
    const first = component.groups[0];
    expect(first.gameDayId).toBe(100);
    expect(first.games.length).toBe(2);
    expect(first.closedCount).toBe(1);
  });

  it('zählt Hinweise an die SBK je Spieltag', () => {
    loadWith([
      row({ id: 1, record_comment: 'Zeitnehmer fehlte' }),
      row({ id: 2, record_comment: null }),
    ]);

    expect(component.groups[0].commentCount).toBe(1);
  });

  it('sortiert aufsteigend nach Datum, Anwurf und Spielnummer', () => {
    // Der Server liefert absteigend (beim Deckeln sollen die ältesten Spieltage
    // wegfallen); gearbeitet wird die Liste von vorn ab.
    loadWith([
      row({
        id: 3,
        date: '2026-02-08',
        start_time: '10:00',
        game_number: '30',
      }),
      row({
        id: 2,
        date: '2026-02-01',
        start_time: '16:00',
        game_number: '20',
      }),
      row({
        id: 1,
        date: '2026-02-01',
        start_time: '14:00',
        game_number: '10',
      }),
    ]);

    expect(component.rows.map((r) => r.id)).toEqual([1, 2, 3]);
  });

  it('haengt leere und nicht deutbare Werte hinten an', () => {
    loadWith([
      row({ id: 3, date: '', start_time: '' }),
      row({ id: 2, date: '2026-02-01', start_time: '' }),
      row({ id: 1, date: '2026-02-01', start_time: '14:00' }),
    ]);

    expect(component.rows.map((r) => r.id)).toEqual([1, 2, 3]);
  });

  it('sortiert die Spielnummer numerisch und stellt K.-o.-Kuerzel hinten an', () => {
    loadWith([
      row({ id: 3, game_number: 'HF1' }),
      row({ id: 2, game_number: '100' }),
      row({ id: 1, game_number: '9' }),
    ]);

    expect(component.rows.map((r) => r.id)).toEqual([1, 2, 3]);
  });

  it('filtert nach Liga und nimmt fremde Spieltage ganz heraus', () => {
    loadWith([
      row({
        id: 1,
        game_day_id: 100,
        league_id: 5,
        league_name: 'Regionalliga',
      }),
      row({ id: 2, game_day_id: 200, league_id: 7, league_name: 'U13' }),
    ]);

    component.filterLeagueId = '7';
    component.applyFilter();

    // Die Liga filtert der Server. Clientseitig traefe der Filter nur den bei
    // 2000 Zeilen behaltenen Ausschnitt, und dort fehlt gerade der aelteste
    // Bestand.
    httpMock
      .expectOne(
        (r) =>
          r.url === environment.apiURL + 'admin/game_days/report_overview.json'
      )
      .flush({
        truncated: false,
        leagues: [
          { id: 5, name: 'Regionalliga' },
          { id: 7, name: 'U13' },
        ],
        games: [
          row({ id: 2, game_day_id: 200, league_id: 7, league_name: 'U13' }),
        ],
      });

    // Ein Spieltag gehoert genau zu einer Liga, faellt also ganz heraus oder
    // ganz hinein -- die Kennzahlen des Spieltags bleiben richtig.
    expect(component.rows.map((r) => r.id)).toEqual([2]);
    expect(component.groups.map((g) => g.gameDayId)).toEqual([200]);
  });

  // Rueckfall fuer eine API ohne `leagues`: dann aus den Zeilen, wie vorher.
  it('leitet die Ligen aus den Zeilen ab, wenn die API keine Liste liefert', () => {
    loadWith([
      row({ id: 1, league_id: 7, league_name: 'U13' }),
      row({ id: 2, league_id: 5, league_name: 'Regionalliga' }),
      row({ id: 3, league_id: 5, league_name: 'Regionalliga' }),
    ]);

    expect(component.leagues).toEqual([
      { id: 5, name: 'Regionalliga' },
      { id: 7, name: 'U13' },
    ]);
  });

  // Die Liste kommt vom Server, denn beim Deckeln faellt der aelteste Bestand
  // weg: Eine Liga, die nur dort vorkommt, stuende sonst nicht zur Auswahl.
  it('nimmt die Ligenliste der API und nicht die der Zeilen', () => {
    component['_load']();
    httpMock
      .expectOne(
        (r) =>
          r.url === environment.apiURL + 'admin/game_days/report_overview.json'
      )
      .flush({
        truncated: true,
        leagues: [
          { id: 5, name: 'Regionalliga' },
          { id: 7, name: 'U13' },
          { id: 9, name: 'Nur im abgeschnittenen Teil' },
        ],
        games: [row({ id: 1, league_id: 5, league_name: 'Regionalliga' })],
      });

    expect(component.leagues.map((l) => l.id)).toEqual([5, 7, 9]);
  });

  // Die Liga filtert der Server, nicht die Ansicht: Clientseitig traefe der
  // Filter nur den behaltenen Ausschnitt, und gerade die liegen gebliebenen
  // Berichte vom Saisonstart fehlten.
  it('schickt die gewaehlte Liga an den Server und laedt neu', () => {
    loadWith([row({ id: 1, league_id: 5, league_name: 'Regionalliga' })]);

    component.filterLeagueId = '5';
    component.applyFilter();

    const req = httpMock.expectOne(
      (r) =>
        r.url === environment.apiURL + 'admin/game_days/report_overview.json'
    );
    expect(req.request.params.get('league_id')).toBe('5');
    req.flush({
      truncated: false,
      leagues: [
        { id: 5, name: 'Regionalliga' },
        { id: 7, name: 'U13' },
      ],
      games: [row({ id: 1, league_id: 5, league_name: 'Regionalliga' })],
    });

    // Die Auswahl bleibt vollstaendig, sonst gaebe es keinen Weg zurueck.
    expect(component.leagues.length).toBe(2);
    expect(component.filterLeagueId).toBe('5');
  });

  it('faellt auf Alle zurueck, wenn die gewaehlte Liga verschwindet', () => {
    loadWith([row({ id: 1, league_id: 5, league_name: 'Regionalliga' })]);
    component.filterLeagueId = '5';

    // Neuer Zeitraum, in dem diese Liga nicht mehr vorkommt.
    component.filterDateFrom = '2026-03-01';
    component.applyFilter();
    httpMock
      .expectOne(
        (r) =>
          r.url === environment.apiURL + 'admin/game_days/report_overview.json'
      )
      .flush({
        truncated: false,
        games: [row({ id: 2, league_id: 7, league_name: 'U13' })],
      });

    expect(component.filterLeagueId).toBe('');
    expect(component.rows.map((r) => r.id)).toEqual([2]);
  });

  it('filtert auf offene Berichte', () => {
    component.filterStatus = 'open';
    loadWith([
      row({ id: 1, game_status: 'finalized' }),
      row({ id: 2, game_status: 'match_record_closed' }),
      row({ id: 3, game_status: 'ingame' }),
      row({ id: 4, game_status: null }),
    ]);

    expect(component.rows.map((r) => r.id)).toEqual([3, 4]);
  });

  it('filtert auf Spiele mit Hinweis an die SBK', () => {
    component.filterStatus = 'withComment';
    loadWith([
      row({ id: 1, record_comment: 'Bitte prüfen' }),
      row({ id: 2, record_comment: null }),
    ]);

    expect(component.rows.map((r) => r.id)).toEqual([1]);
  });

  it('filtert auf Spiele mit Einspruch zum Spieltagsbericht', () => {
    component.filterStatus = 'withObjection';
    loadWith([
      row({ id: 1 }),
      row({ id: 2, checklist_veto_submitted_at: '2026-02-02T10:00:00Z' }),
      row({
        id: 3,
        checklist_objection_count: 1,
        checklist_objections: [
          {
            kind: 'team',
            name: 'Gast',
            confirmed_at: '2026-02-02T10:00:00Z',
            negative_items: [],
          },
        ],
      }),
      // Ältere API ohne die neuen Felder.
      row({ id: 4, checklist_objection_count: undefined }),
    ]);

    expect(component.rows.map((r) => r.id)).toEqual([2, 3]);
  });

  describe('Besonderes Ereignis', () => {
    function withEvent(
      id: number,
      special_event: boolean | undefined,
      special_event_string: string | null
    ): GameDayReportRow {
      const base = row();
      return row({
        id,
        flags: { ...base.flags, special_event, special_event_string },
      });
    }

    it('zählt den Haken auch ohne Text als Auffälligkeit', () => {
      const r = withEvent(1, true, null);
      expect(component.hasSpecialEvent(r)).toBeTrue();
      expect(component.hasFlags(r)).toBeTrue();
    });

    it('zählt einen Text ohne Haken weiter mit (Altbestand, ältere API)', () => {
      expect(
        component.hasSpecialEvent(withEvent(1, undefined, 'Hallenlicht'))
      ).toBeTrue();
      expect(component.hasSpecialEvent(withEvent(1, false, null))).toBeFalse();
    });

    it('filtert auf Spiele mit besonderem Ereignis', () => {
      component.filterStatus = 'withSpecialEvent';
      loadWith([
        withEvent(1, true, null),
        withEvent(2, false, null),
        withEvent(3, true, 'Spielunterbrechung wegen Hallenlicht'),
      ]);

      expect(component.rows.map((r) => r.id)).toEqual([1, 3]);
    });

    it('schreibt den Text einzeilig in die CSV und vermerkt einen fehlenden', () => {
      spyOn(TestBed.inject(TranslocoService), 'translate').and.callFake(
        ((key: string) => key) as never
      );

      expect(
        component['_specialEventCell'](withEvent(1, true, 'Licht aus.\nPause.'))
      ).toBe('Licht aus. Pause.');
      expect(component['_specialEventCell'](withEvent(2, true, null))).toBe(
        'matchReportAdmin.flags.specialEventNoText'
      );
      expect(component['_specialEventCell'](withEvent(3, false, null))).toBe(
        ''
      );
    });
  });

  it('nimmt die Anmerkung zum Einspruch einzeilig in die CSV-Zelle auf', () => {
    spyOn(TestBed.inject(TranslocoService), 'translate').and.callFake(((
      key: string,
      params?: Record<string, string>
    ) =>
      key === 'matchReportAdmin.linked.objectionComment'
        ? `Anmerkung: ${params?.['comment']}`
        : key) as never);

    const summary = component['_objectionSummary'](
      row({
        checklist_objections: [
          {
            kind: 'team',
            name: 'Gast',
            confirmed_at: null,
            negative_items: [],
            comment: 'Halle zu.\nKein Ansprechpartner.',
          },
          {
            kind: 'referee',
            name: 'Erika Pfeife',
            confirmed_at: null,
            negative_items: [],
          },
        ],
      })
    );

    expect(summary).toContain('(Anmerkung: Halle zu. Kein Ansprechpartner.)');
    expect(summary).not.toContain('\n');
    expect(summary.match(/Anmerkung/g)?.length).toBe(1);
  });

  it('zählt Einsprüche je Spieltag und führt sie als Vorgang', () => {
    const objection = row({
      id: 1,
      checklist_objection_count: 1,
      checklist_objections: [
        {
          kind: 'referee',
          name: 'Erika Pfeife',
          confirmed_at: null,
          negative_items: [],
        },
      ],
    });
    loadWith([objection, row({ id: 2 })]);

    expect(component.groups[0].objectionCount).toBe(1);
    expect(component.hasObjection(objection)).toBeTrue();
    expect(component.hasLinkedRecords(objection)).toBeTrue();
    expect(component.hasLinkedRecords(row({ id: 2 }))).toBeFalse();
  });

  it('erkennt Auffälligkeiten und verknüpfte Vorgänge', () => {
    const withPenalty = row({
      flags: { ...row().flags, severe_penalty_count: 1 },
    });
    const withProposal = row({
      proceeding_proposal: { id: 7, status: 'pending' },
    });

    expect(component.hasFlags(withPenalty)).toBeTrue();
    expect(component.hasFlags(row())).toBeFalse();
    expect(component.hasLinkedRecords(withProposal)).toBeTrue();
    expect(component.hasLinkedRecords(row())).toBeFalse();
  });

  it('bietet den Abschluss nur für zur Kontrolle freigegebene Berichte an', () => {
    expect(
      component.canFinalize(row({ game_status: 'match_record_closed' }))
    ).toBeTrue();
    expect(
      component.canFinalize(row({ game_status: 'finalized' }))
    ).toBeFalse();
    expect(
      component.canFinalize(row({ game_status: 'aftergame' }))
    ).toBeFalse();
  });

  it('setzt den Status lokal auf finalized, ohne neu zu laden', () => {
    loadWith([row({ id: 1, game_status: 'match_record_closed' })]);
    const target = component.rows[0];

    component.finalizeGame(target);
    httpMock
      .expectOne(environment.apiURL + 'user/games/1/game_status.json')
      .flush({});

    expect(target.game_status).toBe('finalized');
    expect(component.groups[0].closedCount).toBe(1);
    expect(component.finalizingGameId).toBeNull();
  });

  it('öffnet das Protestformular einer Partei im neuen Tab', () => {
    const tab = { location: { href: '' }, close: jasmine.createSpy('close') };
    spyOn(window, 'open').and.returnValue(tab as unknown as Window);
    const protest = {
      party: 'guest',
      label: 'Gastteam',
      selected: true,
      manual: false,
      invited_at: '2026-11-08T20:00:00Z',
      recipient_count: 1,
      submitted_at: '2026-11-09T10:00:00Z',
      filename: 'protest.pdf',
    };

    component.openProtest(row({ id: 42 }), protest);
    expect(component.protestLoadingKey).toBe('42:guest');

    httpMock
      .expectOne(environment.apiURL + 'admin/games/42/protests/guest/file')
      .flush({
        url: 'https://example.test/protest.pdf',
        filename: 'protest.pdf',
      });

    expect(tab.location.href).toBe('https://example.test/protest.pdf');
    expect(component.protestLoadingKey).toBeNull();
  });

  describe('Protest-Link erneut senden', () => {
    const referees = {
      party: 'referees',
      label: 'Schiedsrichter*innen',
      selected: true,
      manual: false,
      invited_at: '2026-11-08T20:00:00Z',
      recipient_count: 0,
      submitted_at: null,
      filename: null,
    };

    it('schickt die eingegebene Adresse und übernimmt den neuen Stand', () => {
      const r = row({ id: 42, protests: [referees] });
      const success = spyOn(TestBed.inject(NotificationService), 'success');

      component.openProtestResend(r, referees);
      expect(component.protestResendKey).toBe('42:referees');
      component.protestResendEmail = ' schiri@example.de ';
      component.resendProtestLink(r, referees);

      const req = httpMock.expectOne(
        environment.apiURL + 'admin/games/42/protests/referees/resend'
      );
      expect(req.request.body).toEqual({ email: 'schiri@example.de' });
      req.flush({
        ...referees,
        recipient_count: 1,
        invited_at: '2026-11-12T09:00:00Z',
      });

      expect(r.protests?.[0].recipient_count).toBe(1);
      expect(component.protestResendKey).toBeNull();
      expect(success).toHaveBeenCalled();
    });

    it('schickt ohne Eingabe keinen Adresswert mit', () => {
      const r = row({ id: 42, protests: [referees] });

      component.openProtestResend(r, referees);
      component.resendProtestLink(r, referees);

      const req = httpMock.expectOne(
        environment.apiURL + 'admin/games/42/protests/referees/resend'
      );
      expect(req.request.body).toEqual({});
      req.flush(referees);
    });

    it('bietet neu senden nur, wo es etwas zu senden gibt', () => {
      const closed = row({ game_status: 'match_record_closed' });
      const open = row({ game_status: 'aftergame' });
      const notSent = { ...referees, invited_at: null, recipient_count: null };

      expect(component.canResendProtest(closed, referees)).toBeTrue();
      // Versand beim Abschluss gescheitert: Der Knopf legt den Link an.
      expect(component.canResendProtest(closed, notSent)).toBeTrue();
      // Vor dem Abschluss geht der Link ohnehin noch raus.
      expect(component.canResendProtest(open, notSent)).toBeFalse();
      expect(
        component.canResendProtest(closed, { ...referees, manual: true })
      ).toBeFalse();
      expect(
        component.canResendProtest(closed, {
          ...referees,
          submitted_at: '2026-11-09T10:00:00Z',
        })
      ).toBeFalse();
      expect(
        component.canResendProtest(closed, { ...referees, selected: false })
      ).toBeFalse();
    });

    it('lässt das Feld bei einer Absage offen', () => {
      const r = row({ id: 42, protests: [referees] });

      component.openProtestResend(r, referees);
      component.protestResendEmail = 'kaputt';
      component.resendProtestLink(r, referees);
      httpMock
        .expectOne(
          environment.apiURL + 'admin/games/42/protests/referees/resend'
        )
        .flush(
          { message: 'Bitte gib eine gültige E-Mail-Adresse an.' },
          { status: 422, statusText: 'Unprocessable' }
        );

      expect(component.protestResendKey).toBe('42:referees');
      expect(component.protestResending).toBeFalse();
      expect(r.protests?.[0].recipient_count).toBe(0);
    });
  });

  it('schließt den Tab und meldet, wenn das Protestformular fehlt', () => {
    const tab = { location: { href: '' }, close: jasmine.createSpy('close') };
    spyOn(window, 'open').and.returnValue(tab as unknown as Window);
    const error = spyOn(TestBed.inject(NotificationService), 'error');

    component.openProtest(row({ id: 42 }), {
      party: 'guest',
      label: 'Gastteam',
      selected: true,
      manual: false,
      invited_at: null,
      recipient_count: 1,
      submitted_at: '2026-11-09T10:00:00Z',
      filename: 'protest.pdf',
    });
    httpMock
      .expectOne(environment.apiURL + 'admin/games/42/protests/guest/file')
      .flush({ message: 'fehlt' }, { status: 404, statusText: 'Not Found' });

    expect(tab.close).toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
    expect(component.protestLoadingKey).toBeNull();
  });

  it('öffnet den Tab synchron und füllt die Scan-URL nach', () => {
    // Der Tab muss im Klick-Handler aufgehen, sonst greift der Popup-Blocker.
    // Die URL steht erst nach dem Request fest und wird nachgereicht.
    const tab = { location: { href: '' }, close: jasmine.createSpy('close') };
    const openSpy = spyOn(window, 'open').and.returnValue(
      tab as unknown as Window
    );

    component.openScan(row({ id: 42 }));
    expect(openSpy).toHaveBeenCalledWith('', '_blank');

    httpMock
      .expectOne(environment.apiURL + 'user/games/42/scan.json')
      .flush({ url: 'https://example.test/scan.pdf' });

    expect(tab.location.href).toBe('https://example.test/scan.pdf');
    expect(tab.close).not.toHaveBeenCalled();
    expect(component.scanLoadingGameId).toBeNull();
  });

  it('öffnet den Tab ohne noopener und kappt den Verweis selbst', () => {
    // Mit dem Feature `noopener` gibt window.open laut Spezifikation null
    // zurück: Die Registerkarte geht auf, der Code hält aber keinen Verweis
    // darauf. Er lief deshalb in den Ersatzzweig für den Popup-Blocker,
    // navigierte die aktuelle Seite und ließ die leere Registerkarte stehen.
    const tab = {
      location: { href: '' },
      opener: window,
      close: jasmine.createSpy('close'),
    };
    const openSpy = spyOn(window, 'open').and.returnValue(
      tab as unknown as Window
    );

    component.openScan(row({ id: 42 }));

    expect(openSpy.calls.mostRecent().args[2]).toBeUndefined();
    // Der Schutz, den noopener gebracht hätte, wird von Hand hergestellt.
    expect(tab.opener).toBeNull();

    httpMock
      .expectOne(environment.apiURL + 'user/games/42/scan.json')
      .flush({ url: 'https://example.test/scan.pdf' });

    expect(tab.location.href).toBe('https://example.test/scan.pdf');
    expect(tab.close).not.toHaveBeenCalled();
  });

  it('schließt den leeren Tab, wenn kein Scan vorliegt', () => {
    const tab = { location: { href: '' }, close: jasmine.createSpy('close') };
    spyOn(window, 'open').and.returnValue(tab as unknown as Window);

    component.openScan(row({ id: 42 }));
    httpMock
      .expectOne(environment.apiURL + 'user/games/42/scan.json')
      .flush(null);

    expect(tab.close).toHaveBeenCalled();
    expect(component.scanLoadingGameId).toBeNull();
  });

  it('schliesst den leeren Tab, wenn die Seite waehrend des Abrufs verlassen wird', () => {
    // takeUntil beendet das Abo ohne next und ohne error. Ohne den
    // finalize-Zweig haette hier niemand mehr geschlossen, und die leere
    // Registerkarte blieb genau so stehen, wie dieser PR es abstellt.
    const tab = { location: { href: '' }, close: jasmine.createSpy('close') };
    spyOn(window, 'open').and.returnValue(tab as unknown as Window);

    component.openScan(row({ id: 42 }));
    httpMock.expectOne(environment.apiURL + 'user/games/42/scan.json');

    component.ngOnDestroy();

    expect(tab.close).toHaveBeenCalled();
  });

  it('laesst den uebergebenen Tab beim Verlassen der Seite offen', () => {
    // Gegenprobe: Ist die Adresse schon zugewiesen, gehoert die Registerkarte
    // der Nutzerin. Ein spaeteres Aufraeumen duerfte sie ihr nicht wegnehmen.
    const tab = { location: { href: '' }, close: jasmine.createSpy('close') };
    spyOn(window, 'open').and.returnValue(tab as unknown as Window);

    component.openScan(row({ id: 42 }));
    httpMock
      .expectOne(environment.apiURL + 'user/games/42/scan.json')
      .flush({ url: 'https://example.test/scan.pdf' });

    component.ngOnDestroy();

    expect(tab.close).not.toHaveBeenCalled();
    expect(tab.location.href).toBe('https://example.test/scan.pdf');
  });

  it('baut den Link auf den Spielbericht nur mit Slug und Liga', () => {
    expect(component.gameRouterLink(row())).toEqual([
      '/',
      'sbk-ost',
      5,
      'spiel',
      1,
    ]);
    expect(
      component.gameRouterLink(row({ game_operation_slug: null }))
    ).toBeNull();
  });

  it('fragt ohne Saison-Parameter ab', () => {
    // Die Saison ist serverseitig fest auf die laufende gebunden; ein Parameter
    // hier würde nur vortäuschen, Altsaisons wären erreichbar.
    component['_load']();
    const req = httpMock.expectOne(
      (r) =>
        r.url === environment.apiURL + 'admin/game_days/report_overview.json'
    );
    expect(req.request.params.has('season_id')).toBeFalse();
    req.flush({ truncated: false, games: [] });
  });

  it('merkt sich die Kürzung der Serverantwort', () => {
    loadWith([row()], true);
    expect(component.truncated).toBeTrue();
  });

  it('zählt den vollständigen Spieltag, auch wenn der Statusfilter greift', () => {
    // Sonst meldete ein Spieltag unter „Noch nicht abgeschlossen" stets 0/n.
    component.filterStatus = 'open';
    loadWith([
      row({ id: 1, game_day_id: 100, game_status: 'finalized' }),
      row({ id: 2, game_day_id: 100, game_status: 'finalized' }),
      row({ id: 3, game_day_id: 100, game_status: 'aftergame' }),
    ]);

    const group = component.groups[0];
    expect(group.totalCount).toBe(3);
    expect(group.closedCount).toBe(2);
    expect(group.games.map((g) => g.id)).toEqual([3]);
  });

  it('blendet Spieltage ohne passende Spiele aus', () => {
    component.filterStatus = 'withComment';
    loadWith([
      row({ id: 1, game_day_id: 100, record_comment: 'Hinweis' }),
      row({ id: 2, game_day_id: 200, record_comment: null }),
    ]);

    expect(component.groups.map((g) => g.gameDayId)).toEqual([100]);
  });

  it('lädt bei reiner Statusänderung nicht neu', () => {
    loadWith([
      row({ id: 1, game_status: 'finalized' }),
      row({ id: 2, game_status: 'aftergame' }),
    ]);

    component.filterStatus = 'open';
    component.applyFilter();
    // httpMock.verify() in afterEach schlägt fehl, wenn doch ein Request rausging.
    expect(component.rows.map((r) => r.id)).toEqual([2]);
  });

  function expectReload(openReports: string | null) {
    const req = httpMock.expectOne((r) =>
      r.url.includes('game_days/report_overview')
    );
    expect(req.request.params.get('open_reports')).toBe(openReports);
    req.flush({ truncated: false, games: [row({ id: 7 })] });
  }

  it('holt die offenen Berichte vom Server, wenn die Liste gekürzt war', () => {
    loadWith([row({ id: 1, game_status: 'finalized' })], true);

    component.filterStatus = 'open';
    component.applyFilter();
    expectReload('true');
  });

  it('lädt die ganze Liste nach, wenn der Offen-Filter wegfällt', () => {
    component.filterStatus = 'open';
    loadWith([row({ id: 1, game_status: 'aftergame' })]);

    component.filterStatus = '';
    component.applyFilter();
    expectReload(null);
  });

  it('entfernt die Zeile nach dem Abschließen aus dem Offen-Filter', () => {
    loadWith([row({ id: 1, game_status: 'match_record_closed' })]);
    component.filterStatus = 'open';
    component.applyFilter();
    expect(component.rows.length).toBe(0);

    component.filterStatus = '';
    component.applyFilter();
    const target = component.rows[0];
    component.filterStatus = 'open';
    component.applyFilter();
    component.filterStatus = '';
    component.applyFilter();

    component.finalizeGame(target);
    httpMock
      .expectOne(environment.apiURL + 'user/games/1/game_status.json')
      .flush({});

    component.filterStatus = 'open';
    component.applyFilter();
    expect(component.rows.length).toBe(0);
  });

  describe('Erledigt-Vermerk', () => {
    const reviewPath = (id: number) =>
      environment.apiURL + 'admin/games/' + id + '/report_review';
    const objection = {
      checklist_objection_count: 1,
      checklist_objections: [
        {
          kind: 'team' as const,
          name: 'Gast',
          confirmed_at: null,
          negative_items: [],
        },
      ],
    };

    it('speichert den Vermerk mit getrimmtem Kommentar und übernimmt ihn lokal', () => {
      loadWith([
        row({
          id: 1,
          can_review: true,
          last_change_at: '2026-02-01T20:00:00.123Z',
        }),
      ]);
      const target = component.rows[0];
      component.openReviewForm(target);
      component.reviewComment = '  Mit dem Ausrichter telefoniert.  ';
      component.saveReview(target);

      const req = httpMock.expectOne(reviewPath(1));
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({
        comment: 'Mit dem Ausrichter telefoniert.',
        seen_until: '2026-02-01T20:00:00.123Z',
      });
      req.flush({
        id: 1,
        report_reviewed_at: '2026-02-02T10:00:00Z',
        report_reviewed_by_name: 'Sara Sbk',
        report_review_comment: 'Mit dem Ausrichter telefoniert.',
        report_changed_since_review: false,
      });

      expect(component.isReviewed(target)).toBeTrue();
      expect(target.report_reviewed_by_name).toBe('Sara Sbk');
      expect(component.reviewFormGameId).toBeNull();
      expect(component.reviewSavingGameId).toBeNull();
    });

    it('schickt einen leeren Kommentar als null', () => {
      loadWith([row({ id: 1, can_review: true })]);
      component.reviewComment = '   ';
      component.saveReview(component.rows[0]);

      const req = httpMock.expectOne(reviewPath(1));
      expect(req.request.body).toEqual({ comment: null, seen_until: null });
      req.flush({
        id: 1,
        report_reviewed_at: '2026-02-02T10:00:00Z',
        report_reviewed_by_name: null,
        report_review_comment: null,
        report_changed_since_review: false,
      });
    });

    it('lässt das Formular nach einem Fehler offen und gibt die Sperre frei', () => {
      loadWith([row({ id: 1, can_review: true })]);
      const target = component.rows[0];
      component.openReviewForm(target);
      component.reviewComment = 'Entwurf';
      component.saveReview(target);

      httpMock
        .expectOne(reviewPath(1))
        .flush({}, { status: 403, statusText: 'Forbidden' });

      expect(component.reviewFormGameId).toBe(1);
      expect(component.reviewComment).toBe('Entwurf');
      expect(component.reviewSavingGameId).toBeNull();
    });

    it('lädt bei einer veralteten Ansicht (409) die Übersicht neu', () => {
      loadWith([row({ id: 1, can_review: true })]);
      const target = component.rows[0];
      component.openReviewForm(target);
      component.reviewComment = 'Entwurf';
      component.saveReview(target);

      httpMock
        .expectOne(reviewPath(1))
        .flush(
          { message: 'Der Bericht hat sich seit dem Laden geändert.' },
          { status: 409, statusText: 'Conflict' }
        );

      // Neu geladen, Formular und Entwurf bleiben stehen.
      httpMock
        .expectOne(
          (r) =>
            r.url ===
            environment.apiURL + 'admin/game_days/report_overview.json'
        )
        .flush({
          truncated: false,
          games: [
            row({ id: 1, can_review: true, checklist_objection_count: 1 }),
          ],
        });
      expect(component.rows[0].checklist_objection_count).toBe(1);
      expect(component.reviewFormGameId).toBe(1);
      expect(component.reviewComment).toBe('Entwurf');
    });

    it('springt auf die letzte Seite, wenn die aktuelle nach dem Abhaken leer wird', () => {
      const rows = Array.from({ length: component.pageSize + 1 }, (_, i) =>
        row({ id: i + 1, game_day_id: i + 1, can_review: true })
      );
      component.filterReview = 'open';
      loadWith(rows);
      component.changePage(2);
      const last = component.rows[component.rows.length - 1];
      component.saveReview(last);

      httpMock.expectOne(reviewPath(last.id)).flush({
        id: last.id,
        report_reviewed_at: '2026-02-02T10:00:00Z',
        report_reviewed_by_name: null,
        report_review_comment: null,
        report_changed_since_review: false,
      });

      expect(component.rows.length).toBe(component.pageSize);
      expect(component.currentPage).toBe(1);
    });

    it('nimmt den Vermerk zurück', () => {
      loadWith([
        row({
          id: 1,
          can_review: true,
          report_reviewed_at: '2026-02-02T10:00:00Z',
          report_review_comment: 'alt',
        }),
      ]);
      const target = component.rows[0];
      component.clearReview(target);

      const req = httpMock.expectOne(reviewPath(1));
      expect(req.request.method).toBe('DELETE');
      req.flush({
        id: 1,
        report_reviewed_at: null,
        report_reviewed_by_name: null,
        report_review_comment: null,
        report_changed_since_review: false,
      });

      expect(component.isReviewed(target)).toBeFalse();
      expect(target.report_review_comment).toBeNull();
    });

    it('zählt einen Vermerk mit späterer Änderung als offen', () => {
      expect(
        component.isReviewed(
          row({
            report_reviewed_at: '2026-02-02T10:00:00Z',
            report_changed_since_review: true,
          })
        )
      ).toBeFalse();
    });

    it('filtert nach offen und erledigt, Vorgabe zeigt alle', () => {
      const done = '2026-02-02T10:00:00Z';
      loadWith([
        row({ id: 1 }),
        row({ id: 2, report_reviewed_at: done }),
        row({
          id: 3,
          report_reviewed_at: done,
          report_changed_since_review: true,
        }),
      ]);
      expect(component.rows.map((r) => r.id).sort()).toEqual([1, 2, 3]);

      component.filterReview = 'open';
      component.applyFilter();
      expect(component.rows.map((r) => r.id).sort()).toEqual([1, 3]);

      component.filterReview = 'done';
      component.applyFilter();
      expect(component.rows.map((r) => r.id)).toEqual([2]);
    });

    it('zählt erledigte Einsprüche am Spieltag nicht mehr mit', () => {
      loadWith([
        row({
          id: 1,
          ...objection,
          report_reviewed_at: '2026-02-02T10:00:00Z',
        }),
        row({ id: 2, ...objection }),
      ]);

      expect(component.groups[0].objectionCount).toBe(1);
    });

    it('nimmt den Vermerk in den CSV-Export auf', () => {
      loadWith([
        row({
          id: 1,
          report_reviewed_at: '2026-02-02T10:00:00Z',
          report_reviewed_by_name: 'Sara Sbk',
          report_review_comment: 'Mit Ausrichter geklaert',
        }),
      ]);
      // Den Inhalt beim Erzeugen des Blobs abgreifen statt ihn mit
      // blob.text() zu lesen: Das await gäbe dem zonenlosen TestBed
      // Gelegenheit zur ersten Change Detection, und ngOnInit stieße Abrufe
      // an, die keiner beantwortet.
      const RealBlob = Blob;
      let csv = '';
      // Eine function statt einer Pfeilfunktion: Der Export ruft new Blob(),
      // und nur eine function lässt sich als Konstruktor aufrufen.
      spyOn(window, 'Blob').and.callFake(function (
        parts: BlobPart[],
        options?: BlobPropertyBag
      ) {
        csv = parts.join('');
        return new RealBlob(parts, options);
      } as never);
      spyOn(URL, 'createObjectURL').and.returnValue('blob:x');
      spyOn(URL, 'revokeObjectURL');
      spyOn(HTMLAnchorElement.prototype, 'click');

      component.exportCsv();

      expect(csv).toContain('Sara Sbk');
      expect(csv).toContain('Mit Ausrichter geklaert');
      expect(csv).toContain('2026-02-02T10:00:00Z');
    });
  });

  it('setzt die Sperre nach einem Fehler beim Abschließen zurück', () => {
    // Sonst blieben ALLE Abschließen-Knöpfe der Liste dauerhaft deaktiviert.
    loadWith([row({ id: 1, game_status: 'match_record_closed' })]);

    component.finalizeGame(component.rows[0]);
    httpMock
      .expectOne(environment.apiURL + 'user/games/1/game_status.json')
      .flush(
        { message: 'Schiedsrichter fehlt' },
        { status: 422, statusText: 'Unprocessable' }
      );

    expect(component.finalizingGameId).toBeNull();
    expect(component.rows[0].game_status).toBe('match_record_closed');
  });

  it('gibt den Scan-Knopf nach einem Fehler wieder frei', () => {
    const tab = { location: { href: '' }, close: jasmine.createSpy('close') };
    spyOn(window, 'open').and.returnValue(tab as unknown as Window);
    component.openScan(row({ id: 42 }));
    httpMock
      .expectOne(environment.apiURL + 'user/games/42/scan.json')
      .flush(null, { status: 500, statusText: 'Server Error' });

    expect(component.scanLoadingGameId).toBeNull();
  });

  it('überlebt eine Zeile ohne flags-Objekt', () => {
    // Der Server markiert nicht ladbare Zeilen ohne `flags`; ein Wurf hier würde
    // den Ladevorgang stumm abbrechen und die Seite auf „lädt" stehen lassen.
    const broken = { id: 9, game_day_id: 100 } as unknown as GameDayReportRow;
    loadWith([broken]);

    expect(component.loading).toBeFalse();
    expect(component.hasFlags(broken)).toBeFalse();
  });

  it('kennt für jeden Status ein Label', () => {
    for (const status of [
      null,
      'pregame',
      'ingame',
      'aftergame',
      'match_record_closed',
      'finalized',
    ] as (GameReportStatus | null)[]) {
      expect(component.statusLabel(status)).toBeTruthy();
      expect(component.statusClass(status)).toContain('bg-');
    }
  });

  it('paginiert über die gefilterten Zeilen', () => {
    loadWith(
      Array.from({ length: 26 }, (_, i) => row({ id: i + 1, game_day_id: i }))
    );

    expect(component.numberOfPages).toBe(2);
    expect(component.pagedRows.length).toBe(25);
    component.changePage(2);
    expect(component.pagedRows.length).toBe(1);
  });
});

// Mit echtem Template: nur die Darstellung der aufgeklappten Spielzeile.
describe('MatchReportIndexComponent (Uploader-Kontakt)', () => {
  let component: MatchReportIndexComponent;
  let element: HTMLElement;
  let render: () => void;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        CommonModule,
        getTranslocoTestingModule({
          de: {
            matchReportAdmin: {
              linked: { objectionComment: 'Anmerkung: {{comment}}' },
              review: { comment: 'Kommentar: {{comment}}' },
            },
          },
        }),
        HttpClientTestingModule,
        RouterTestingModule,
      ],
      declarations: [MatchReportIndexComponent],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    // Kein Laden von Spielbetrieben und Ligen, nur die gesetzten Zeilen. Angular
    // liest den Hook vom Prototyp, ein Spion am Exemplar griffe nicht.
    spyOn(MatchReportIndexComponent.prototype, 'ngOnInit');
    const fixture = TestBed.createComponent(MatchReportIndexComponent);
    component = fixture.componentInstance;
    element = fixture.nativeElement;
    component.viewMode = 'games';
    render = () => fixture.detectChanges();
  });

  function show(r: GameDayReportRow) {
    component.rows = [r];
    component.expandedGameIds.add(r.id);
    render();
  }

  function mailLinks(): HTMLAnchorElement[] {
    return Array.from(
      element.querySelectorAll<HTMLAnchorElement>(
        '[data-testid="uploader-mail"]'
      )
    );
  }

  // OnPush: je Test nur EIN Rendern, ein zweites `show` griffe nicht.
  it('zeigt das besondere Ereignis mit seinem Text', () => {
    const base = row();
    show(
      row({
        flags: {
          ...base.flags,
          special_event: true,
          special_event_string: 'Licht ging aus.\nZehn Minuten Pause.',
        },
      })
    );
    const item = element.querySelector('[data-testid="flag-special-event"]');
    expect(item?.textContent).toContain('Licht ging aus.');
    expect(item?.querySelector('.whitespace-pre-line')).not.toBeNull();
    expect(item?.querySelector('.text-red-600')).toBeNull();
  });

  it('zeigt ein besonderes Ereignis ohne Text mit Vermerk', () => {
    const base = row();
    show(
      row({
        flags: {
          ...base.flags,
          special_event: true,
          special_event_string: null,
        },
      })
    );
    const item = element.querySelector('[data-testid="flag-special-event"]');
    expect(item).not.toBeNull();
    expect(item?.querySelector('.text-red-600')).not.toBeNull();
  });

  it('zeigt je Protestpartei den Stand', () => {
    const base = row();
    show(
      row({
        flags: { ...base.flags, protest: true },
        protests: [
          {
            party: 'guest',
            label: 'Gastteam (Gast)',
            selected: true,
            manual: false,
            invited_at: '2026-11-08T20:00:00Z',
            recipient_count: 1,
            submitted_at: '2026-11-09T10:00:00Z',
            filename: 'protest.pdf',
          },
          {
            party: 'referees',
            label: 'Schiedsrichter*innen',
            selected: true,
            manual: false,
            invited_at: '2026-11-08T20:00:00Z',
            recipient_count: 0,
            submitted_at: null,
            filename: null,
          },
          {
            party: 'other',
            label: 'Andere',
            selected: true,
            manual: true,
            invited_at: null,
            recipient_count: null,
            submitted_at: null,
            filename: null,
          },
        ],
      })
    );

    const item = (party: string) =>
      element.querySelector(`[data-protest="${party}"]`) as HTMLElement;
    expect(item('guest').querySelector('button')).not.toBeNull();
    expect(item('referees').querySelector('.text-red-600')).not.toBeNull();
    expect(
      item('referees').querySelector('[data-testid="protest-resend"]')
    ).not.toBeNull();
    expect(
      item('guest').querySelector('[data-testid="protest-resend"]')
    ).toBeNull();
    expect(item('other').textContent).toContain('Andere');
    expect(item('other').querySelector('button')).toBeNull();
  });

  it('vermerkt einen Protest ohne Partei', () => {
    const base = row();
    show(row({ flags: { ...base.flags, protest: true }, protests: [] }));

    const item = element.querySelector('[data-testid="flag-protest"]');
    expect(item?.querySelector('.text-red-600')).not.toBeNull();
  });

  it('verlinkt den Uploader des Papierbogens per Mail', () => {
    show(
      row({
        scan_required: true,
        scan: {
          uploaded_at: '2026-02-02T10:00:00Z',
          uploaded_by_name: 'Anna Muster',
          uploaded_by_email: 'anna@example.org',
          days_after_game_day: 1,
          expired: false,
        },
      })
    );

    const links = mailLinks();
    expect(links.length).toBe(1);
    expect(links[0].getAttribute('href')).toBe('mailto:anna@example.org');
    expect(links[0].textContent?.trim()).toBe('Anna Muster');
  });

  it('zeigt den Namen ohne Link, wenn keine Adresse vorliegt', () => {
    show(
      row({
        scan_required: true,
        scan: {
          uploaded_at: '2026-02-02T10:00:00Z',
          uploaded_by_name: 'Anna Muster',
          uploaded_by_email: null,
          days_after_game_day: 1,
          expired: false,
        },
      })
    );

    expect(mailLinks().length).toBe(0);
    expect(element.textContent).toContain('Anna Muster');
  });

  it('verlinkt den Uploader des Schiedsrichter-Berichtsformulars', () => {
    show(
      row({
        referee_report: {
          uploaded_at: '2026-02-02T10:00:00Z',
          uploaded_by_name: 'Sam Schiri',
          uploaded_by_email: 'sam@example.org',
        },
      })
    );

    const links = mailLinks();
    expect(links.length).toBe(1);
    expect(links[0].getAttribute('href')).toBe('mailto:sam@example.org');
    expect(links[0].textContent?.trim()).toBe('Sam Schiri');
  });

  it('zeigt Einsprüche von Gastmannschaft und Schiedsrichter mit den verneinten Punkten', () => {
    show(
      row({
        checklist_objection_count: 2,
        checklist_objections: [
          {
            kind: 'team',
            name: 'Gast',
            confirmed_at: '2026-02-02T10:00:00Z',
            negative_items: [{ item_id: 1, question: 'Halle in Ordnung?' }],
          },
          {
            kind: 'referee',
            name: 'Erika Pfeife',
            confirmed_at: null,
            negative_items: [],
          },
        ],
      })
    );

    const items = element.querySelectorAll(
      '[data-testid="checklist-objection"]'
    );
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('Halle in Ordnung?');
  });

  it('zeigt die Anmerkung zum Einspruch unter den verneinten Punkten', () => {
    show(
      row({
        checklist_objection_count: 2,
        checklist_objections: [
          {
            kind: 'team',
            name: 'Gast',
            confirmed_at: null,
            negative_items: [],
            comment: 'Halle war um 13 Uhr noch zu.',
          },
          {
            kind: 'referee',
            name: 'Erika Pfeife',
            confirmed_at: null,
            negative_items: [],
            comment: null,
          },
        ],
      })
    );

    const comments = element.querySelectorAll(
      '[data-testid="checklist-objection-comment"]'
    );
    expect(comments.length).toBe(1);
    expect(comments[0].textContent).toContain('Halle war um 13 Uhr noch zu.');
  });

  it('zeigt den Erledigt-Knopf, wenn die API es erlaubt', () => {
    show(row({ can_review: true }));
    expect(element.querySelector('[data-testid="review-open"]')).not.toBeNull();
  });

  // Auch gegen eine ältere API ohne das Feld: kein Knopf, der nur 404 bekäme.
  it('zeigt keinen Erledigt-Knopf ohne can_review', () => {
    show(row({ can_review: undefined }));
    expect(element.querySelector('[data-testid="review-open"]')).toBeNull();
  });

  it('zeigt Vermerk und Kommentar und setzt das Einspruch-Badge grau', () => {
    show(
      row({
        can_review: true,
        report_reviewed_at: '2026-02-02T10:00:00Z',
        report_reviewed_by_name: 'Sara Sbk',
        report_review_comment: 'Mit dem Ausrichter telefoniert.',
        checklist_objection_count: 1,
        checklist_objections: [
          {
            kind: 'team',
            name: 'Gast',
            confirmed_at: null,
            negative_items: [],
          },
        ],
      })
    );

    expect(
      element.querySelector('[data-testid="review-comment"]')?.textContent
    ).toContain('Mit dem Ausrichter telefoniert.');
    const badge = element.querySelector('[data-testid="objection-badge"]');
    expect(badge?.classList).toContain('bg-gray-100');
    expect(badge?.classList).not.toContain('bg-red-100');
    expect(element.querySelector('[data-testid="review-open"]')).toBeNull();
    expect(
      element.querySelector('[data-testid="review-reopen"]')
    ).not.toBeNull();
  });

  it('lässt das Einspruch-Badge rot, wenn seit dem Vermerk etwas dazukam', () => {
    show(
      row({
        can_review: true,
        report_reviewed_at: '2026-02-02T10:00:00Z',
        report_changed_since_review: true,
        checklist_objection_count: 1,
        checklist_objections: [
          {
            kind: 'team',
            name: 'Gast',
            confirmed_at: null,
            negative_items: [],
          },
        ],
      })
    );

    const badge = element.querySelector('[data-testid="objection-badge"]');
    expect(badge?.classList).toContain('bg-red-100');
    expect(element.querySelector('[data-testid="review-open"]')).not.toBeNull();
  });

  it('nimmt die Adresse als Linktext, wenn der Name nur aus Leerzeichen besteht', () => {
    show(
      row({
        referee_report: {
          uploaded_at: '2026-02-02T10:00:00Z',
          uploaded_by_name: ' ',
          uploaded_by_email: 'sam@example.org',
        },
      })
    );

    expect(mailLinks()[0].textContent?.trim()).toBe('sam@example.org');
  });
});
