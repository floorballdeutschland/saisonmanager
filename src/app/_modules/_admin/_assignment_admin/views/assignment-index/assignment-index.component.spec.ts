import { getTranslocoTestingModule } from '@floorball/core';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import {
  RefereeAssignableGame,
  RefereeAssignment,
  RefereeAssignmentAvailable,
} from '@floorball/types';
import { environment } from 'src/environments/environment';
import {
  TabDirective,
  TabsComponent,
} from 'src/app/_modules/_uikit/_common/components/molecules';
import { AssignmentIndexComponent } from './assignment-index.component';

describe('AssignmentIndexComponent – Zusätzliche Spielinformationen', () => {
  let component: AssignmentIndexComponent;
  let httpMock: HttpTestingController;

  // Ohne detectChanges läuft ngOnInit nicht: Der Test braucht nur den
  // Notiz-Ablauf, nicht das Laden von Saisons, Vereinen und Spielen.
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [getTranslocoTestingModule(), HttpClientTestingModule],
      declarations: [AssignmentIndexComponent],
      // Die Komponente liest über den SessionService, ob der reduzierte Modus
      // (Weg 3) gilt. SessionService hängt am Router, der sonst hier fehlt.
      providers: [provideRouter([])],
    })
      .overrideTemplate(AssignmentIndexComponent, '')
      .compileComponents();

    component = TestBed.createComponent(
      AssignmentIndexComponent
    ).componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  // Struktur einer Zeile der Ansetzungsliste (MergedGame ist modul-intern).
  function row(notes: string | null = null, id = 42) {
    const game: RefereeAssignableGame = {
      id,
      date: '2026-08-01',
      referee_notes: notes,
    };
    return { game, assignment: null };
  }

  function notesUrl(id = 42) {
    return environment.apiURL + `admin/referee_assignments/games/${id}/notes`;
  }

  it('öffnet den Editor mit dem hinterlegten Text', () => {
    component.toggleNotes(row('Halleneingang hinten'));

    expect(component.notesOpenGameId).toBe(42);
    expect(component.notesDraft).toBe('Halleneingang hinten');
  });

  it('schließt den Editor beim erneuten Klick', () => {
    const r = row('Alt');
    component.toggleNotes(r);
    component.toggleNotes(r);

    expect(component.notesOpenGameId).toBeNull();
    expect(component.notesDraft).toBe('');
  });

  it('speichert den Text und übernimmt die Antwort in die Zeile', () => {
    const r = row('Alt');
    component.toggleNotes(r);
    component.onNotesInput('Ansprechpartner: Herr Meier');
    component.saveNotes(r);

    const req = httpMock.expectOne(
      environment.apiURL + 'admin/referee_assignments/games/42/notes'
    );
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({
      game: { referee_notes: 'Ansprechpartner: Herr Meier' },
    });

    req.flush({
      game_id: 42,
      referee_notes: 'Ansprechpartner: Herr Meier',
      referee_notes_updated_at: '2026-07-30T10:00:00Z',
      referee_notes_updated_by_name: 'Anna Ansetzer',
    });

    expect(r.game.referee_notes).toBe('Ansprechpartner: Herr Meier');
    expect(r.game.referee_notes_updated_by_name).toBe('Anna Ansetzer');
    expect(component.notesOpenGameId).toBeNull();
    expect(component.notesSavingGameId).toBeNull();
  });

  it('leerer Text löscht den Hinweis', () => {
    const r = row('Alt');
    component.toggleNotes(r);
    component.onNotesInput('');
    component.saveNotes(r);

    const req = httpMock.expectOne(
      environment.apiURL + 'admin/referee_assignments/games/42/notes'
    );
    expect(req.request.body).toEqual({ game: { referee_notes: '' } });

    req.flush({ game_id: 42, referee_notes: null });

    expect(r.game.referee_notes).toBeNull();
  });

  // Der Editor-Zustand gilt für die ganze Tabelle. Ohne Sperre würde die
  // Antwort des ersten Speichervorgangs den inzwischen geöffneten Entwurf einer
  // anderen Zeile schließen und verwerfen.
  it('schaltet während des Speicherns nicht auf eine andere Zeile um', () => {
    const a = row('A alt', 42);
    const b = row('B alt', 43);

    component.toggleNotes(a);
    component.onNotesInput('A neu');
    component.saveNotes(a);

    component.toggleNotes(b);
    expect(component.notesOpenGameId).toBe(42);
    expect(component.notesDraft).toBe('A neu');

    httpMock.expectOne(notesUrl(42)).flush({
      game_id: 42,
      referee_notes: 'A neu',
    });

    expect(component.notesOpenGameId).toBeNull();
    expect(a.game.referee_notes).toBe('A neu');
    expect(b.game.referee_notes).toBe('B alt');
  });

  it('wertet reine Leerzeichen nicht als Hinweis', () => {
    expect(component.hasNotes(row('   '))).toBe(false);
    expect(component.hasNotes(row('Hinweis'))).toBe(true);
    expect(component.hasNotes(row())).toBe(false);
  });
});

describe('AssignmentIndexComponent – Gespann-Kurzliste', () => {
  let component: AssignmentIndexComponent;
  let httpMock: HttpTestingController;

  const GAME_ID = 7;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [getTranslocoTestingModule(), HttpClientTestingModule],
      declarations: [AssignmentIndexComponent],
      providers: [provideRouter([])],
    })
      .overrideTemplate(AssignmentIndexComponent, '')
      .compileComponents();

    component = TestBed.createComponent(
      AssignmentIndexComponent
    ).componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  // Kandidat der Tagesliste. Die Lizenznummer ist aus der PK abgeleitet, damit
  // der hinterlegte Partner im Test nachvollziehbar adressiert werden kann.
  function candidate(
    id: number,
    nachname: string,
    partnerLizenznummer?: number,
    lizenzstufe?: string
  ): RefereeAssignmentAvailable {
    return {
      id,
      lizenznummer: 1000 + id,
      lizenznummer_display: `${1000 + id}`,
      vorname: 'Vorname',
      nachname,
      partner_lizenznummer: partnerLizenznummer ?? null,
      lizenzstufe,
    };
  }

  // Bestehende Ansetzung mit belegtem Platz 1. Der Server nimmt tagesgleich
  // Angesetzte aus der Kandidatenliste, diese Person steht dort also nicht.
  function assignmentWith(
    refereeId: number,
    nachname: string,
    partnerLizenznummer?: number
  ): RefereeAssignment {
    return {
      id: 500,
      game_id: GAME_ID,
      status: 'published',
      referee1: {
        id: refereeId,
        lizenznummer_display: `${1000 + refereeId}`,
        vorname: 'Vorname',
        nachname,
        partner_lizenznummer: partnerLizenznummer ?? null,
      },
    };
  }

  // Zeile mit bereits geladener Kandidatenliste. Ohne Ansetzung wird Schiri 1
  // aus derselben Liste gewählt und steht damit mit drin.
  function prepareRow(
    candidates: RefereeAssignmentAvailable[],
    assignment: RefereeAssignment | null = null,
    gameId = GAME_ID
  ) {
    const row = { game: { id: gameId, date: '2026-08-01' }, assignment };
    component.rows = [...component.rows, row];
    const state = component['_createRowState'](assignment);
    state.availableReferees = candidates;
    component.rowStates.set(gameId, state);
    return state;
  }

  function partnersUrl(refereeId: number) {
    return environment.apiURL + `admin/referees/${refereeId}/partners`;
  }

  function availableUrl(gameId = GAME_ID) {
    return (
      environment.apiURL +
      `admin/referee_assignments/available?date=2026-08-01&game_id=${gameId}`
    );
  }

  // Antwortzeile der Gespann-Historie.
  function partner(refereeId: number, total: number, season = 0) {
    return {
      referee_id: refereeId,
      games_total: total,
      games_current_season: season,
    };
  }

  function names(query = '', gameId = GAME_ID): string[] {
    return component
      .partnerSortedReferees(gameId, query)
      .map((r) => r.nachname);
  }

  function hints(gameId = GAME_ID) {
    return component.rowStates.get(gameId)!.partnerHints;
  }

  it('zieht die hinterlegte Nummer vor die häufigsten Partner', () => {
    // Albert hat 1003 (Zander) im Profil, pfeift laut Bericht aber öfter mit
    // Meier. Die ausdrückliche Angabe steht trotzdem oben.
    const state = prepareRow([
      candidate(1, 'Albert', 1003),
      candidate(2, 'Bauer'),
      candidate(3, 'Zander'),
      candidate(4, 'Meier'),
    ]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);

    httpMock.expectOne(partnersUrl(1)).flush({
      partners: [
        { referee_id: 4, games_total: 12, games_current_season: 3 },
        { referee_id: 2, games_total: 4, games_current_season: 0 },
      ],
    });

    expect(names()).toEqual(['Zander', 'Meier', 'Bauer', 'Albert']);
  });

  it('lässt die Liste für Schiri 1 unberührt', () => {
    const state = prepareRow([
      candidate(1, 'Albert', 1003),
      candidate(2, 'Bauer'),
      candidate(3, 'Zander'),
    ]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock.expectOne(partnersUrl(1)).flush({
      partners: [{ referee_id: 2, games_total: 9, games_current_season: 2 }],
    });

    expect(
      component.filteredReferees(GAME_ID, '').map((r) => r.nachname)
    ).toEqual(['Albert', 'Bauer', 'Zander']);
  });

  it('übergeht Partner, die am Spieltag nicht zur Auswahl stehen', () => {
    const state = prepareRow([
      candidate(1, 'Albert'),
      candidate(2, 'Bauer'),
      candidate(3, 'Zander'),
    ]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock.expectOne(partnersUrl(1)).flush({
      partners: [
        { referee_id: 99, games_total: 40, games_current_season: 10 },
        { referee_id: 3, games_total: 2, games_current_season: 1 },
      ],
    });

    expect(names()).toEqual(['Zander', 'Albert', 'Bauer']);
  });

  it('begrenzt die Kurzliste auf fünf Namen aus der Historie', () => {
    const state = prepareRow([
      candidate(1, 'Albert'),
      candidate(2, 'B'),
      candidate(3, 'C'),
      candidate(4, 'D'),
      candidate(5, 'E'),
      candidate(6, 'F'),
      candidate(7, 'G'),
    ]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock.expectOne(partnersUrl(1)).flush({
      partners: [2, 3, 4, 5, 6, 7].map((id) => ({
        referee_id: id,
        games_total: 10 - id,
        games_current_season: 1,
      })),
    });

    // G steht als sechster Eintrag der Historie nicht mehr oben, sondern
    // wieder an seiner alphabetischen Stelle.
    expect(names()).toEqual(['B', 'C', 'D', 'E', 'F', 'Albert', 'G']);
  });

  it('fragt die Historie je Person nur einmal ab', () => {
    const state = prepareRow([candidate(1, 'Albert'), candidate(2, 'Bauer')]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock.expectOne(partnersUrl(1)).flush({
      partners: [{ referee_id: 2, games_total: 3, games_current_season: 1 }],
    });

    component.clearReferee1(GAME_ID);
    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    component.onReferee2Focus(GAME_ID);

    httpMock.expectNone(partnersUrl(1));
    expect(names()).toEqual(['Bauer', 'Albert']);
  });

  it('behält die alphabetische Liste, wenn die Historie nicht lädt', () => {
    const state = prepareRow([
      candidate(1, 'Albert', 1003),
      candidate(2, 'Bauer'),
      candidate(3, 'Zander'),
    ]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock
      .expectOne(partnersUrl(1))
      .flush('kaputt', { status: 500, statusText: 'Server Error' });

    // Die hinterlegte Nummer steht weiter oben, sie kommt aus der
    // Kandidatenliste und braucht die Historie nicht. Ob nach einem Fehler
    // erneut gefragt wird, hängt am Status – siehe die beiden Fälle unten.
    expect(names()).toEqual(['Zander', 'Albert', 'Bauer']);
  });

  it('ohne Schiri 1 bleibt die Reihenfolge des Servers', () => {
    prepareRow([candidate(1, 'Albert'), candidate(2, 'Bauer')]);

    expect(names()).toEqual(['Albert', 'Bauer']);
  });

  // Der Server nimmt tagesgleich Angesetzte aus der Kandidatenliste, also auch
  // das Gespann dieses Spiels. Bei einer bestehenden Ansetzung steht Schiri 1
  // dort nicht, die hinterlegte Nummer muss deshalb aus der Ansetzung kommen –
  // sonst fehlte die Kurzliste genau in den Zeilen, für die sie gedacht ist.
  it('löst die hinterlegte Nummer auch aus einer bestehenden Ansetzung auf', () => {
    prepareRow(
      [candidate(2, 'Bauer'), candidate(3, 'Zander'), candidate(4, 'Meier')],
      assignmentWith(1, 'Albert', 1003)
    );

    component.onReferee2Focus(GAME_ID);
    httpMock.expectOne(partnersUrl(1)).flush({ partners: [] });

    expect(names()).toEqual(['Zander', 'Bauer', 'Meier']);
    expect(hints().get(3)?.declared).toBe(true);
  });

  // Die Historie kann vor der Kandidatenliste eintreffen. Ohne den zweiten
  // Aufbau im Erfolgszweig der Kandidatenliste bliebe die Kurzliste dann leer,
  // bis der Ansetzer Schiri 1 neu wählt.
  it('trägt eine früher eingetroffene Historie nach', () => {
    prepareRow([], assignmentWith(1, 'Albert'));

    component.onReferee2Focus(GAME_ID);

    httpMock.expectOne(partnersUrl(1)).flush({ partners: [partner(4, 9, 2)] });
    httpMock
      .expectOne(availableUrl())
      .flush([
        candidate(2, 'Bauer'),
        candidate(3, 'Zander'),
        candidate(4, 'Meier'),
      ]);

    expect(names()).toEqual(['Meier', 'Bauer', 'Zander']);
  });

  // Die Vorfilter entscheiden weiter, wer überhaupt erscheint. Ein
  // vorgezogener Partner der falschen Lizenzstufe bleibt ausgeblendet, und die
  // Kurzliste holt ihn auch nicht zurück.
  it('holt einen vom Vorfilter ausgeblendeten Partner nicht zurück', () => {
    const state = prepareRow([
      candidate(1, 'Albert', 1003, 'N2'),
      candidate(2, 'Bauer', undefined, 'N3'),
      candidate(3, 'Zander', undefined, 'L2'),
    ]);
    component.toggleLicenseLevel('N');

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock.expectOne(partnersUrl(1)).flush({ partners: [partner(3, 20, 5)] });

    // Zander ist als hinterlegter Partner UND häufigster Partner vorgezogen,
    // fällt aber durch den Lizenzfilter.
    expect(hints().has(3)).toBe(true);
    expect(names()).toEqual(['Albert', 'Bauer']);
  });

  it('sortiert auch innerhalb eines Suchtextes vor', () => {
    const state = prepareRow([
      candidate(1, 'Albert'),
      candidate(2, 'Baum'),
      candidate(3, 'Bauer'),
    ]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock.expectOne(partnersUrl(1)).flush({ partners: [partner(3, 7, 1)] });

    expect(names('bau')).toEqual(['Bauer', 'Baum']);
  });

  // Eine Anfrage, zwei Zeilen: Die zweite Zeile hat keinen eigenen Weg zur
  // Historie, weil die Anfrage der ersten noch läuft.
  it('trägt die Historie in alle Zeilen mit demselben Schiri 1', () => {
    const first = prepareRow([candidate(1, 'Albert'), candidate(2, 'Bauer')]);
    const second = prepareRow(
      [candidate(1, 'Albert'), candidate(2, 'Bauer')],
      null,
      8
    );

    component.selectReferee1(GAME_ID, first.availableReferees[0]);
    component.selectReferee1(8, second.availableReferees[0]);

    httpMock.expectOne(partnersUrl(1)).flush({ partners: [partner(2, 5, 2)] });

    expect(names()).toEqual(['Bauer', 'Albert']);
    expect(names('', 8)).toEqual(['Bauer', 'Albert']);
  });

  // Was im Dropdown steht: „hinterlegt" für die Profilangabe, die Zahl
  // gemeinsamer Einsätze für die Historie. Ohne Historieneintrag bleibt die
  // Zahl 0 und das Template blendet sie aus.
  it('führt Kennzeichnung und Einsatzzahlen je Kandidat mit', () => {
    const state = prepareRow([
      candidate(1, 'Albert', 1003),
      candidate(3, 'Zander'),
      candidate(4, 'Meier'),
    ]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock.expectOne(partnersUrl(1)).flush({ partners: [partner(4, 12, 3)] });

    expect(hints().get(3)).toEqual({
      rank: 0,
      declared: true,
      gamesTotal: 0,
      gamesCurrentSeason: 0,
    });
    expect(hints().get(4)).toEqual({
      rank: 1,
      declared: false,
      gamesTotal: 12,
      gamesCurrentSeason: 3,
    });
  });

  // Weitertippen verwirft die Auswahl von Schiri 1. Bliebe die Kurzliste
  // stehen, zeigte das Dropdown Badges und Einsatzzahlen zu einer Person, die
  // gar nicht mehr gewählt ist.
  it('räumt die Kurzliste auf, wenn Schiri 1 übertippt wird', () => {
    const state = prepareRow([
      candidate(1, 'Albert'),
      candidate(2, 'Bauer'),
      candidate(3, 'Zander'),
    ]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock.expectOne(partnersUrl(1)).flush({ partners: [partner(3, 8, 2)] });
    expect(names()).toEqual(['Zander', 'Albert', 'Bauer']);

    component.onReferee1Input(GAME_ID, 'Alb');

    expect(names()).toEqual(['Albert', 'Bauer', 'Zander']);
  });

  // 403 heißt: Diese Person liegt außerhalb des Personen-Scopes des Ansetzers.
  // Das ändert sich in dieser Sitzung nicht, ein erneuter Versuch wäre nur
  // Last.
  it('fragt nach einem 403 nicht erneut', () => {
    const state = prepareRow([candidate(1, 'Albert'), candidate(2, 'Bauer')]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock
      .expectOne(partnersUrl(1))
      .flush(
        { error: 'Nicht berechtigt' },
        { status: 403, statusText: 'Forbidden' }
      );

    component.onReferee2Focus(GAME_ID);

    httpMock.expectNone(partnersUrl(1));
    expect(names()).toEqual(['Albert', 'Bauer']);
  });

  // Ein Serverfehler ist vorübergehend. Würde er wie ein 403 leer gecacht,
  // fehlte die Kurzliste dieser Person bis zum Verlassen der Ansicht.
  it('versucht es nach einem Serverfehler erneut', () => {
    const state = prepareRow([candidate(1, 'Albert'), candidate(2, 'Bauer')]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock
      .expectOne(partnersUrl(1))
      .flush('kaputt', { status: 500, statusText: 'Server Error' });

    component.onReferee2Focus(GAME_ID);

    httpMock.expectOne(partnersUrl(1)).flush({ partners: [partner(2, 4, 1)] });
    expect(names()).toEqual(['Bauer', 'Albert']);
  });

  // Der Deckel gilt für die Kurzliste, nicht für die Historie: Mit hinterlegter
  // Nummer bleiben vier Plätze für die häufigsten Partner.
  it('rechnet die hinterlegte Nummer in den Deckel ein', () => {
    const state = prepareRow([
      candidate(1, 'Albert', 1007),
      candidate(2, 'B'),
      candidate(3, 'C'),
      candidate(4, 'D'),
      candidate(5, 'E'),
      candidate(6, 'F'),
      candidate(7, 'G'),
    ]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock.expectOne(partnersUrl(1)).flush({
      partners: [2, 3, 4, 5, 6].map((id) => partner(id, 10 - id, 1)),
    });

    expect(names()).toEqual(['G', 'B', 'C', 'D', 'E', 'Albert', 'F']);
  });
});

// Die Telefonnummer steht im Profilabschnitt „Ansetzungsinformationen" und ist
// genau dafuer gedacht, dass die Ansetzung kurzfristig anrufen kann. Sie kam
// bisher weder in der Kandidatenliste an noch wurde die Nummer der bereits
// gespeicherten Ansetzung irgendwo angezeigt.
describe('AssignmentIndexComponent – Telefonnummer der Ansetzung', () => {
  let component: AssignmentIndexComponent;
  let httpMock: HttpTestingController;

  const GAME_ID = 42;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [getTranslocoTestingModule(), HttpClientTestingModule],
      declarations: [AssignmentIndexComponent],
      providers: [provideRouter([])],
    })
      .overrideTemplate(AssignmentIndexComponent, '')
      .compileComponents();

    component = TestBed.createComponent(
      AssignmentIndexComponent
    ).componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  function prepareRow(
    candidates: RefereeAssignmentAvailable[],
    assignment: RefereeAssignment | null = null
  ) {
    const row = { game: { id: GAME_ID, date: '2026-08-01' }, assignment };
    component.rows = [row];
    const state = component['_createRowState'](assignment);
    state.availableReferees = candidates;
    component.rowStates.set(GAME_ID, state);
    return { row, state };
  }

  function candidate(
    id: number,
    telefonnummer: string | null
  ): RefereeAssignmentAvailable {
    return {
      id,
      lizenznummer_display: `${1000 + id}`,
      vorname: 'Vorname',
      nachname: `Nachname${id}`,
      telefonnummer,
      kurzfristig_mobil: true,
    };
  }

  it('liefert die Nummer der gewählten Person aus der Kandidatenliste', () => {
    const { row, state } = prepareRow([candidate(1, '0170 1234567')]);
    state.selectedReferee1Id = 1;

    expect(component.selectedRefereePhone(row, 'referee1')).toBe(
      '0170 1234567'
    );
  });

  // Die Kandidatenliste wird erst beim Klick ins Feld geladen. Eine gespeicherte
  // Ansetzung muss ihre Nummer trotzdem zeigen, sonst steht die Nummer des
  // angesetzten Gespanns bis zum ersten Klick nicht da.
  it('greift bei leerer Kandidatenliste auf die gespeicherte Ansetzung zurück', () => {
    const assignment: RefereeAssignment = {
      id: 500,
      game_id: GAME_ID,
      status: 'published',
      referee1: {
        id: 7,
        lizenznummer_display: '1007',
        vorname: 'Vorname',
        nachname: 'Nachname7',
        telefonnummer: '0151 7654321',
      },
    };
    const { row, state } = prepareRow([], assignment);
    state.selectedReferee1Id = 7;

    expect(component.selectedRefereePhone(row, 'referee1')).toBe(
      '0151 7654321'
    );
  });

  // Gegenprobe: Die Ansetzung darf nicht die Nummer der zuvor angesetzten Person
  // zeigen, wenn im Feld inzwischen jemand anderes steht.
  it('zeigt nichts, wenn die Auswahl von der gespeicherten Ansetzung abweicht', () => {
    const assignment: RefereeAssignment = {
      id: 500,
      game_id: GAME_ID,
      status: 'published',
      referee1: {
        id: 7,
        lizenznummer_display: '1007',
        vorname: 'Vorname',
        nachname: 'Nachname7',
        telefonnummer: '0151 7654321',
      },
    };
    const { row, state } = prepareRow([], assignment);
    state.selectedReferee1Id = 8;

    expect(component.selectedRefereePhone(row, 'referee1')).toBeNull();
  });

  // Ohne hinterlegte Nummer bleibt es bei null, sonst entstuende ein tel:-Link
  // ins Leere.
  it('zeigt nichts ohne hinterlegte Nummer', () => {
    const { row, state } = prepareRow([candidate(1, null)]);
    state.selectedReferee1Id = 1;

    expect(component.selectedRefereePhone(row, 'referee1')).toBeNull();
  });

  it('zeigt nichts, solange kein Platz besetzt ist', () => {
    const { row } = prepareRow([candidate(1, '0170 1234567')]);

    expect(component.selectedRefereePhone(row, 'referee1')).toBeNull();
    expect(component.selectedRefereePhone(row, 'referee2')).toBeNull();
    expect(component.selectedRefereePhone(row, 'coach')).toBeNull();
  });

  it('liest den Coach aus seiner eigenen Kandidatenliste', () => {
    const { row, state } = prepareRow([candidate(1, '0170 1234567')]);
    state.availableCoaches = [candidate(9, '0160 1112223')];
    state.selectedCoachId = 9;

    expect(component.selectedRefereePhone(row, 'coach')).toBe('0160 1112223');
  });
});

// Die drei bestehenden describe-Bloecke ersetzen das Template durch '' und
// pruefen ausschliesslich Methoden. Die Anzeige der Nummer ist aber zur Haelfte
// reine Template-Logik: Die Kandidatenliste rendert `@if (r.kurzfristig_mobil)`
// ohne Umweg ueber eine Methode, und die drei tel:-Bloecke fuer Schiri 1,
// Schiri 2 und Coach sind bis auf den Slot-Namen identisch -- eine Verwechslung
// beim Kopieren zeigte die Nummer der falschen Person und braeche keinen Test.
// Deshalb hier mit echtem Template.
describe('AssignmentIndexComponent – Anzeige der Telefonnummer', () => {
  let fixture: ComponentFixture<AssignmentIndexComponent>;
  let component: AssignmentIndexComponent;
  let httpMock: HttpTestingController;

  const GAME_ID = 42;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        FormsModule,
        getTranslocoTestingModule({
          de: {
            assignmentAdmin: {
              index: { shortNoticeNoPhone: '(keine Nummer)' },
            },
          },
        }),
        HttpClientTestingModule,
      ],
      // Die Zeilen stehen im Reiter "offen"; ohne echte Reiterleiste
      // rendert ihr ng-template gar nicht.
      declarations: [AssignmentIndexComponent, TabsComponent, TabDirective],
      providers: [provideRouter([])],
      // Das Template zieht fb-select-search und fb-assignment-club-index nach.
      // Beide sind fuer die Telefon-Anzeige ohne Belang.
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(AssignmentIndexComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);

    // ngOnInit laedt Saisons, Vereine und Spiele. Fuer diese Tests baut der Test
    // die Zeilen selbst; die Anfragen werden nur abgeraeumt. Leere, aber
    // formgerechte Antworten -- ein blankes {} laesst die Abonnenten auflaufen.
    fixture.detectChanges();
    for (let round = 0; round < 5; round++) {
      const pending = httpMock.match(() => true);
      if (pending.length === 0) break;
      pending.forEach((req) =>
        req.request.url.includes('settings/seasons')
          ? req.flush({ seasons: [], current_season_id: 18 })
          : req.flush([])
      );
      fixture.detectChanges();
    }
  });

  afterEach(() => httpMock.verify());

  function candidate(
    id: number,
    telefonnummer: string | null,
    kurzfristigMobil = true
  ): RefereeAssignmentAvailable {
    return {
      id,
      lizenznummer_display: `${1000 + id}`,
      vorname: 'Vorname',
      nachname: `Nachname${id}`,
      telefonnummer,
      kurzfristig_mobil: kurzfristigMobil,
    };
  }

  // Baut eine sichtbare Zeile samt geoeffnetem Dropdown.
  function render(
    candidates: RefereeAssignmentAvailable[],
    setUp: (
      state: ReturnType<AssignmentIndexComponent['getState']>
    ) => void = () => undefined
  ) {
    component.clubMode = false;
    component.loading = false;
    component.activeTab = 'offen';
    const row = {
      game: { id: GAME_ID, date: '2026-08-01' },
      assignment: null,
    };
    component.rows = [row];
    const state = component['_createRowState'](null);
    state.availableReferees = candidates;
    state.availableCoaches = candidates;
    component.rowStates.set(GAME_ID, state);
    setUp(state);
    fixture.detectChanges();
    return row;
  }

  const text = (): string => fixture.nativeElement.textContent ?? '';
  const telLinks = (): HTMLAnchorElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll('a[href^="tel:"]'));

  it('zeigt die Nummer im Dropdown nur bei kurzfristig mobil', () => {
    render(
      [candidate(1, '0170 1111111', true), candidate(2, '0170 2222222', false)],
      (state) => {
        state!.showReferee1Dropdown = true;
      }
    );

    expect(text()).toContain('0170 1111111');
    // Wer nicht kurzfristig einspringt, wird aus dieser Liste heraus auch nicht
    // angerufen -- die Nummer bleibt dann weg.
    expect(text()).not.toContain('0170 2222222');
  });

  // Genau die Lage, die den ganzen Vorgang ausgeloest hat: Blitz gesetzt, aber
  // kein Weg zum Anruf. Ohne den Hinweis sieht das aus wie ein Ladefehler.
  it('benennt das Kennzeichen ohne hinterlegte Nummer', () => {
    render([candidate(1, null, true)], (state) => {
      state!.showReferee1Dropdown = true;
    });

    expect(text()).toContain('(keine Nummer)');
  });

  it('haengt den tel:-Link an den Platz, zu dem die Person gehoert', () => {
    render(
      [candidate(1, '0170 1111111'), candidate(2, '0170 2222222')],
      (s) => {
        s!.selectedReferee1Id = 1;
        s!.selectedReferee2Id = 2;
      }
    );

    // Reihenfolge der Spalten: Schiri 1, dann Schiri 2. Waere im zweiten Block
    // versehentlich "referee1" verdrahtet, stuende hier zweimal dieselbe Nummer.
    const hrefs = telLinks().map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['tel:01701111111', 'tel:01702222222']);
  });

  it('bereinigt die Freitext-Nummer fuer das Waehlziel', () => {
    render([candidate(1, '030 1234567 (ab 18 Uhr)')], (state) => {
      state!.selectedReferee1Id = 1;
    });

    const link = telLinks()[0];
    // Waehlziel ohne den Zusatz, Anzeige mit -- sonst waere die "18" Teil der
    // gewaehlten Nummer.
    expect(link.getAttribute('href')).toBe('tel:0301234567');
    expect(link.textContent?.trim()).toBe('030 1234567 (ab 18 Uhr)');
  });

  it('setzt keinen Link, solange kein Platz besetzt ist', () => {
    render([candidate(1, '0170 1111111')]);

    expect(telLinks().length).toBe(0);
  });
});

// Gastschiedsrichter: Aushilfe ohne Lizenzstufe. Der Server liefert sie ohne
// hinterlegte Verfügbarkeit mit; die Vorfilter der Oberfläche dürfen sie nicht
// gleich wieder wegnehmen.
describe('AssignmentIndexComponent – Gastschiedsrichter', () => {
  const GAME_ID = 7;
  let component: AssignmentIndexComponent;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        getTranslocoTestingModule({
          de: { assignmentAdmin: { index: { guestBadge: 'Gast' } } },
        }),
        HttpClientTestingModule,
      ],
      declarations: [AssignmentIndexComponent],
      providers: [provideRouter([])],
    })
      .overrideTemplate(AssignmentIndexComponent, '')
      .compileComponents();

    component = TestBed.createComponent(
      AssignmentIndexComponent
    ).componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  function candidate(
    id: number,
    nachname: string,
    lizenzstufe?: string,
    guest = false
  ): RefereeAssignmentAvailable {
    return {
      id,
      lizenznummer: guest ? null : 1000 + id,
      lizenznummer_display: guest ? `G-${id}` : `${1000 + id}`,
      vorname: 'Vorname',
      nachname,
      lizenzstufe,
      guest,
    };
  }

  function prepareRow(candidates: RefereeAssignmentAvailable[]) {
    component.rows = [
      { game: { id: GAME_ID, date: '2026-08-01' }, assignment: null },
    ];
    const state = component['_createRowState'](null);
    state.availableReferees = candidates;
    component.rowStates.set(GAME_ID, state);
    return state;
  }

  function names(query = ''): string[] {
    return component.filteredReferees(GAME_ID, query).map((r) => r.nachname);
  }

  // Die Lizenzstufen-Vorauswahl setzt sich an nationalen Spieltagen selbst auf
  // „N" – ein Gast hat keine Stufe und wäre damit genau dort weggefiltert, wo
  // eine Aushilfe am ehesten gebraucht wird.
  it('lässt den Gast trotz gewählter Lizenzstufe stehen', () => {
    prepareRow([
      candidate(1, 'Albert', 'N2'),
      candidate(2, 'Bauer', 'L2'),
      candidate(3, 'Gastner', undefined, true),
    ]);

    component.toggleLicenseLevel('N');

    expect(names()).toEqual(['Albert', 'Gastner']);
  });

  // Die Ausnahme hängt am Gast-Kennzeichen, nicht an der fehlenden Stufe: Ein
  // regulärer Schiedsrichter ohne Lizenzstufe bleibt gefiltert.
  it('nimmt einen regulären Schiri ohne Lizenzstufe nicht mit', () => {
    prepareRow([candidate(1, 'Albert', 'N2'), candidate(2, 'Ohne')]);

    component.toggleLicenseLevel('N');

    expect(names()).toEqual(['Albert']);
  });

  it('kennzeichnet den gesetzten Gast im geschlossenen Feld', () => {
    const state = prepareRow([candidate(3, 'Gastner', undefined, true)]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock
      .expectOne(environment.apiURL + 'admin/referees/3/partners')
      .flush({ partners: [] });

    // Ohne den Zusatz wäre die Ansetzung eines Gastes im zugeklappten Feld von
    // jeder anderen nicht zu unterscheiden.
    expect(state.referee1Query).toBe('Gastner, Vorname (Gast)');
  });

  // „Gast trägt keine Lizenzstufe" ist Konvention, keine Invariante: Die Spalte
  // ist ein freies Feld ohne Kopplung an das Kennzeichen, und ein zum Gast
  // umgestellter Altbestand behält seine Stufe. Als Entweder-oder verlor genau
  // der sein Kennzeichen — im zugeklappten Feld also dort, wo es hin sollte.
  it('nennt bei einem Gast mit Lizenzstufe beides', () => {
    const state = prepareRow([candidate(4, 'Gastner', 'N2', true)]);

    component.selectReferee1(GAME_ID, state.availableReferees[0]);
    httpMock
      .expectOne(environment.apiURL + 'admin/referees/4/partners')
      .flush({ partners: [] });

    expect(state.referee1Query).toBe('Gastner, Vorname (N2, Gast)');
  });
});

describe('AssignmentIndexComponent – Reiter', () => {
  let fixture: ComponentFixture<AssignmentIndexComponent>;
  let component: AssignmentIndexComponent;
  let httpMock: HttpTestingController;

  const today = new Date().toLocaleDateString('sv-SE');
  const GAMES = environment.apiURL + 'admin/referee_assignments/games';
  const ASSIGNMENTS = environment.apiURL + 'admin/referee_assignments';

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        FormsModule,
        getTranslocoTestingModule(),
        HttpClientTestingModule,
      ],
      declarations: [AssignmentIndexComponent, TabsComponent, TabDirective],
      providers: [provideRouter([])],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  // Erzeugt die Ansicht und raeumt Saisons und Vereine ab. Zurueck kommen die
  // Pfade der Ladeanfragen fuer Spiele und Ansetzungen, offen gelassen.
  function create(): string[] {
    fixture = TestBed.createComponent(AssignmentIndexComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.url.includes('settings/seasons'))
      .flush({ seasons: [], current_season_id: 18 });
    httpMock
      .match((r) => r.url === ASSIGNMENTS + '/clubs')
      .forEach((r) => r.flush([]));
    return flushLoads();
  }

  function flushLoads(): string[] {
    const loads = httpMock.match((r) => r.url.startsWith(ASSIGNMENTS));
    loads.forEach((r) => r.flush([]));
    fixture.detectChanges();
    return loads.map((r) => r.request.url.split('?')[0]);
  }

  const panel = (id: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="tabpanel-${id}"]`);

  it('startet im Reiter "offen" und laedt die ansetzbaren Spiele', () => {
    const loaded = create();

    expect(component.activeTab).toBe('offen');
    expect(loaded).toContain(GAMES);
    expect(panel('offen')).not.toBeNull();
    expect(panel('verlauf')).toBeNull();
  });

  // Filterleiste und Export haengen ueber der Reiterleiste am Reiter. Kaeme
  // der Wert erst ueber activeChange, schluege die Pruefung mit NG0100 an.
  it('oeffnet den Verlauf aus der Adresse samt Rueckblick-Zeitraum', async () => {
    await TestBed.inject(Router).navigateByUrl('/?reiter=verlauf');
    const loaded = create();

    expect(component.activeTab).toBe('verlauf');
    expect(component.filterDateFrom).toBe('');
    expect(component.filterDateTo).toBe(today);
    expect(loaded).toEqual([ASSIGNMENTS]);
    expect(panel('verlauf')).not.toBeNull();
  });

  it('tauscht beim Wechsel die Datumsgrenzen und laedt nur die Ansetzungen', async () => {
    create();
    component.filterDateFrom = '2026-09-01';

    fixture.nativeElement.querySelector('[data-testid="tab-verlauf"]').click();
    expect(component.activeTab).toBe('verlauf');
    expect(component.filterDateFrom).toBe('');
    expect(component.filterDateTo).toBe(today);
    expect(flushLoads()).toEqual([ASSIGNMENTS]);
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/?reiter=verlauf');

    // Zurueck zu "offen": die dort gewaehlte Grenze ist noch da.
    fixture.nativeElement.querySelector('[data-testid="tab-offen"]').click();
    expect(component.filterDateFrom).toBe('2026-09-01');
    expect(flushLoads()).toContain(GAMES);
  });
});

// Mehrfachansetzung am selben Tag (api#1050): keine Sperre mehr, sondern
// Hinweise. Spiele in der Liste prueft die Oberflaeche selbst (auch
// ungespeichert), alle anderen kommen aus der Kandidatenliste des Servers.
describe('AssignmentIndexComponent – Hinweise bei Mehrfachansetzung', () => {
  let component: AssignmentIndexComponent;
  let httpMock: HttpTestingController;

  // Texte mit Platzhaltern, damit die Tests Name und Spiel sehen.
  const texts = {
    assignmentAdmin: {
      index: {
        sameDay: {
          same_arena_overlap: 'SAME_OVERLAP {{ name }} | {{ game }}',
          other_arena_overlap: 'OTHER_OVERLAP {{ name }} | {{ game }}',
          other_arena: 'OTHER {{ name }} | {{ game }}',
          unknown_time: 'UNKNOWN {{ name }} | {{ game }}',
          restricted: 'RESTRICTED {{ name }}',
          restrictedShort: 'vorl.',
          badgeTitle: 'Titel',
        },
      },
    },
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        getTranslocoTestingModule({ de: texts }),
        HttpClientTestingModule,
      ],
      declarations: [AssignmentIndexComponent],
      providers: [provideRouter([])],
    })
      .overrideTemplate(AssignmentIndexComponent, '')
      .compileComponents();

    component = TestBed.createComponent(
      AssignmentIndexComponent
    ).componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  function game(
    id: number,
    start_time: string | undefined,
    arena_id: number | null = 706,
    extra: Partial<RefereeAssignableGame> = {}
  ): RefereeAssignableGame {
    return {
      id,
      date: '2027-01-09',
      start_time,
      arena_id,
      arena: arena_id ? `Halle ${arena_id}` : undefined,
      duration_minutes: 60,
      game_number: `${id}`,
      home_team: 'Heim',
      guest_team: 'Gast',
      ...extra,
    };
  }

  function person(
    id: number,
    extra: Partial<RefereeAssignmentAvailable> = {}
  ): RefereeAssignmentAvailable {
    return {
      id,
      lizenznummer_display: `${1000 + id}`,
      vorname: 'Vorname',
      nachname: `Nachname${id}`,
      ...extra,
    };
  }

  // Legt Zeilen an; `pick` setzt Schiri 1 je Spiel-ID.
  function setup(games: RefereeAssignableGame[], pick: Record<number, number>) {
    component.rows = games.map((g) => ({ game: g, assignment: null }));
    for (const g of games) {
      const state = component['_createRowState'](null);
      state.selectedReferee1Id = pick[g.id] ?? null;
      state.availableReferees = [person(1), person(2)];
      component.rowStates.set(g.id, state);
    }
    return (id: number) => component.rows.find((r) => r.game.id === id)!;
  }

  it('gleiche Halle ohne Ueberschneidung: kein Hinweis (Turnier-Normalfall)', () => {
    const row = setup([game(1, '10:00'), game(2, '11:45')], { 1: 1, 2: 1 });

    expect(component.sameDayConflicts(row(1))).toEqual([]);
    expect(component.sameDayConflicts(row(2))).toEqual([]);
  });

  it('direkt anschliessendes Spiel in derselben Halle ueberschneidet sich nicht', () => {
    const row = setup([game(1, '10:00'), game(2, '11:00')], { 1: 1, 2: 1 });

    expect(component.sameDayConflicts(row(1))).toEqual([]);
  });

  it('gleiche Halle mit Ueberschneidung: Warnung mit Name und Spiel', () => {
    const row = setup([game(1, '10:00'), game(2, '10:30')], { 1: 1, 2: 1 });

    expect(component.sameDayConflicts(row(1))).toEqual([
      {
        severity: 'danger',
        text: 'SAME_OVERLAP Vorname Nachname1 | #2 Heim vs. Gast · 10:30 · Halle 706',
      },
    ]);
  });

  it('andere Halle: Hinweis, bei Ueberschneidung Warnung', () => {
    const row = setup(
      [game(1, '10:00'), game(2, '14:00', 800), game(3, '10:15', 801)],
      { 1: 1, 2: 1, 3: 1 }
    );

    const severities = component
      .sameDayConflicts(row(1))
      .map((c) => [c.severity, c.text.split(' ')[0]]);
    expect(severities).toEqual([
      ['warning', 'OTHER'],
      ['danger', 'OTHER_OVERLAP'],
    ]);
  });

  it('Spiel ohne Halle zaehlt als anderer Ort', () => {
    const row = setup([game(1, '10:00'), game(2, '14:00', null)], {
      1: 1,
      2: 1,
    });

    expect(component.sameDayConflicts(row(1))[0].text).toMatch(/^OTHER /);
  });

  it('gleiche Halle ohne Anpfiff: Hinweis „Zeit unbekannt"', () => {
    const row = setup([game(1, '10:00'), game(2, undefined)], { 1: 1, 2: 1 });

    expect(component.sameDayConflicts(row(1))[0].text).toMatch(/^UNKNOWN /);
  });

  it('andere Tage und andere Personen loesen nichts aus', () => {
    const row = setup(
      [
        game(1, '10:00'),
        game(2, '10:00', 706, { date: '2027-01-10' }),
        game(3, '10:00'),
      ],
      { 1: 1, 2: 1, 3: 2 }
    );

    expect(component.sameDayConflicts(row(1))).toEqual([]);
  });

  it('beruecksichtigt den Coach', () => {
    const row = setup([game(1, '10:00'), game(2, '10:30')], { 1: 1 });
    const state = component.rowStates.get(2)!;
    state.availableCoaches = [person(1)];
    state.selectedCoachId = 1;

    expect(component.sameDayConflicts(row(1)).length).toBe(1);
  });

  it('uebernimmt Server-Angaben fuer Spiele ausserhalb der Liste', () => {
    const row = setup([game(1, '10:00')], { 1: 1 });
    component.rowStates.get(1)!.availableReferees = [
      person(1, {
        same_day_assignments: [
          {
            role: 'referee1',
            status: 'published',
            restricted: false,
            kind: 'other_arena',
            game_id: 99,
            game_number: '7',
            start_time: '18:00',
            home_team: 'A',
            guest_team: 'B',
            arena: 'Halle X',
            arena_city: 'Stadt',
          },
          { role: 'referee2', status: 'tentative', restricted: true },
        ],
      }),
    ];

    expect(component.sameDayConflicts(row(1))).toEqual([
      {
        severity: 'warning',
        text: 'OTHER Vorname Nachname1 | #7 A vs. B · 18:00 · Halle X, Stadt',
      },
      { severity: 'warning', text: 'RESTRICTED Vorname Nachname1' },
    ]);
  });

  // Fuer Spiele in der Liste zaehlt die aktuelle Auswahl, nicht der
  // (womoeglich veraltete) Stand des Servers.
  it('ignoriert Server-Angaben zu Spielen, die in der Liste stehen', () => {
    const row = setup([game(1, '10:00'), game(2, '10:30')], { 1: 1 });
    component.rowStates.get(1)!.availableReferees = [
      person(1, {
        same_day_assignments: [
          {
            role: 'referee1',
            status: 'tentative',
            restricted: false,
            kind: 'same_arena_overlap',
            game_id: 2,
            start_time: '10:30',
          },
        ],
      }),
    ];

    expect(component.sameDayConflicts(row(1))).toEqual([]);
  });

  it('Kennzeichen im Dropdown: Anpfiffzeiten, rot bei Ueberschneidung', () => {
    const badge = component.sameDayBadge(
      person(1, {
        same_day_assignments: [
          {
            role: 'referee1',
            status: 'published',
            restricted: false,
            kind: 'other_arena',
            start_time: '10:00',
          },
          {
            role: 'referee2',
            status: 'published',
            restricted: false,
            kind: 'same_arena_overlap',
            start_time: '11:45',
          },
          { role: 'referee1', status: 'tentative', restricted: true },
        ],
      })
    );

    expect(badge?.severity).toBe('danger');
    expect(badge?.label).toBe('10:00 · 11:45 · vorl.');
    expect(component.sameDayBadge(person(2))).toBeNull();
  });

  it('laedt nach dem Speichern die geladenen Listen desselben Tages neu', () => {
    const row = setup(
      [
        game(1, '10:00'),
        game(2, '11:45'),
        game(3, '10:00', 706, { date: '2027-01-10' }),
      ],
      { 1: 1 }
    );
    component.rowStates.get(2)!.availableReferees = [];

    component.save(row(1));
    httpMock
      .expectOne(environment.apiURL + 'admin/referee_assignments')
      .flush({ id: 500, game_id: 1, status: 'tentative' });

    // Zeile 1 hatte eine Liste und laedt neu; Zeile 2 war nie geladen und
    // laedt erst beim Oeffnen; Zeile 3 liegt an einem anderen Tag.
    const reloads = httpMock.match((req) =>
      req.url.includes('admin/referee_assignments/available')
    );
    expect(reloads.map((r) => r.request.urlWithParams)).toEqual([
      environment.apiURL +
        'admin/referee_assignments/available?date=2027-01-09&game_id=1',
    ]);
    reloads.forEach((r) => r.flush([]));
    expect(component.rowStates.get(3)!.availableReferees.length).toBe(2);
  });

  it('nimmt Server-Angaben aus der Spieleliste, solange die Kandidatenliste fehlt', () => {
    const row = setup(
      [
        game(1, '10:00', 706, {
          same_day_assignments: {
            '1': [
              {
                status: 'published',
                restricted: false,
                role: 'referee2',
                kind: 'other_arena_overlap',
                game_id: 99,
                game_number: '7',
                start_time: '10:15',
                home_team: 'A',
                guest_team: 'B',
                arena: 'Halle X',
              },
            ],
          },
        }),
      ],
      { 1: 1 }
    );
    component.rowStates.get(1)!.availableReferees = [];

    expect(component.sameDayConflicts(row(1))).toEqual([
      {
        severity: 'danger',
        text: 'OTHER_OVERLAP  | #7 A vs. B · 10:15 · Halle X',
      },
    ]);
  });

  // Zwei Speichervorgaenge kurz hintereinander: Die Antwort auf den ersten
  // Neuladen-Abruf darf die danach angeforderte Liste nicht ueberschreiben.
  it('verwirft eine ueberholte Antwort beim Neuladen', () => {
    const row = setup([game(1, '10:00'), game(2, '11:45')], { 1: 1, 2: 2 });
    const availableUrl = (id: number) =>
      environment.apiURL +
      `admin/referee_assignments/available?date=2027-01-09&game_id=${id}`;
    const isAvailable = (id: number) => (req: { urlWithParams: string }) =>
      req.urlWithParams === availableUrl(id);

    component.save(row(1));
    httpMock
      .expectOne(environment.apiURL + 'admin/referee_assignments')
      .flush({ id: 500, game_id: 1, status: 'tentative' });
    const first = httpMock.match(isAvailable(2));

    component.save(row(2));
    httpMock
      .expectOne(environment.apiURL + 'admin/referee_assignments')
      .flush({ id: 501, game_id: 2, status: 'tentative' });
    const second = httpMock.match(isAvailable(2));

    second.forEach((r) => r.flush([person(7)]));
    first.forEach((r) => r.flush([person(8)]));
    httpMock
      .match((req) => req.url.includes('admin/referee_assignments/available'))
      .forEach((r) => r.flush([]));

    expect(first.length).toBe(1);
    expect(second.length).toBe(1);
    expect(
      component.rowStates.get(2)!.availableReferees.map((r) => r.id)
    ).toEqual([7]);
  });

  it('laesst die alte Liste bis zur Antwort stehen', () => {
    const row = setup([game(1, '10:00')], { 1: 1 });

    component.save(row(1));
    httpMock
      .expectOne(environment.apiURL + 'admin/referee_assignments')
      .flush({ id: 500, game_id: 1, status: 'tentative' });

    expect(component.rowStates.get(1)!.availableReferees.length).toBe(2);
    httpMock
      .match((req) => req.url.includes('admin/referee_assignments/available'))
      .forEach((r) => r.flush([]));
  });

  it('schneidet Leerzeichen an Hallenname und Ort ab', () => {
    const row = setup(
      [
        game(1, '10:00'),
        game(2, '14:00', 800, {
          arena: 'Sporthalle Gesamtschule Kaarst-Büttgen ',
          arena_city: ' Kaarst',
        }),
      ],
      { 1: 1, 2: 1 }
    );

    expect(component.sameDayConflicts(row(1))[0].text).toBe(
      'OTHER Vorname Nachname1 | #2 Heim vs. Gast · 14:00 · Sporthalle Gesamtschule Kaarst-Büttgen, Kaarst'
    );
  });
});
