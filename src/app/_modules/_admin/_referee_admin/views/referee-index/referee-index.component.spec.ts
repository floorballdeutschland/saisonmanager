import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import {
  AssociationService,
  RefereeService,
  SessionService,
} from '@floorball/core';
import { getTranslocoTestingModule } from 'src/app/_modules/_core/_i18n/transloco-testing';
import { RefereeAdmin, User } from '@floorball/types';

import { RefereeIndexComponent } from './referee-index.component';

const referee = (overrides: Partial<RefereeAdmin>): RefereeAdmin =>
  ({
    id: 1,
    lizenznummer: 4711,
    lizenznummer_display: '4711',
    guest: false,
    vorname: 'Ida',
    nachname: 'Muster',
    ...overrides,
  }) as RefereeAdmin;

describe('RefereeIndexComponent', () => {
  let fixture: ComponentFixture<RefereeIndexComponent>;
  let adminGetAllCalls: unknown[];
  // Steuert, was der naechste adminGetAll-Aufruf liefert: standardmaessig die
  // Liste, fuer den Fehlerpfad ein Fehler, fuer das Ueberholen ein Subject.
  let adminGetAllResponse: (
    referees: RefereeAdmin[]
  ) => Observable<RefereeAdmin[]>;

  beforeEach(() => {
    adminGetAllCalls = [];
    adminGetAllResponse = (referees) => of(referees);
  });

  const accountBadges = (): HTMLElement[] =>
    Array.from(
      fixture.nativeElement.querySelectorAll('[title="Hat ein Benutzerkonto"]')
    );

  const sortHeaders = (): HTMLElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll('thead th button'));

  async function setUp(
    permissions: Record<string, boolean>,
    referees: RefereeAdmin[],
    startUrl = '/'
  ) {
    await TestBed.configureTestingModule({
      imports: [
        FormsModule,
        RouterTestingModule,
        // Die Übersetzungen stehen global unter dem Alias, nicht als
        // Scope-Schlüssel: Die Komponente steht hier ohne ihr Modul und damit
        // ohne dessen TRANSLOCO_SCOPE.
        getTranslocoTestingModule({
          de: {
            refereeAdmin: {
              index: {
                title: 'Schiedsrichterverwaltung',
                accounts: 'Benutzerkonten',
                hasAccountBadge: 'Konto',
                hasAccountTitle: 'Hat ein Benutzerkonto',
                // Alle Spaltenkoepfe, damit eine vertauschte Beschriftung
                // auffaellt statt als Rohschluessel durchzurutschen.
                colLicenseNumber: 'Lizenznr.',
                colName: 'Name',
                colLevel: 'Stufe',
                colQualifications: 'Zusatzq.',
                colRegion: 'Region',
                colValidity: 'Gueltig bis',
                colClub: 'Verein',
                colSeasonGames: 'Einsaetze',
                qualificationValidUntil: 'bis {{ date }}',
                colQualificationsTitle: 'Zusatzqualifikation: {{ name }}',
                colQualificationsValidUntil:
                  'Zusatzqualifikation: {{ name }}, gültig bis {{ date }}',
                qualificationExpiredUntil: 'abgelaufen {{ date }}',
                colQualificationsExpiredAt:
                  'Zusatzqualifikation: {{ name }}, abgelaufen am {{ date }}',
                csvQualificationExpired: '{{ name }} (abgelaufen {{ date }})',
              },
            },
          },
        }),
      ],
      declarations: [RefereeIndexComponent],
      providers: [
        {
          provide: RefereeService,
          useValue: {
            adminGetAll: (params?: unknown) => {
              adminGetAllCalls.push(params);
              return adminGetAllResponse(referees);
            },
          },
        },
        {
          provide: AssociationService,
          useValue: { stateAssociations$: of([]) },
        },
        {
          provide: SessionService,
          useValue: {
            currentUser$: of({
              permissions,
            } as unknown as User) as Observable<User | null>,
          },
        },
      ],
    }).compileComponents();

    await TestBed.inject(Router).navigateByUrl(startUrl);
    fixture = TestBed.createComponent(RefereeIndexComponent);
    fixture.detectChanges();
  }

  // Punkt 1: In der Übersicht soll sichtbar sein, wer sich anmelden kann.
  it('zeigt das Konto-Badge nur beim Schiri mit Benutzerkonto', async () => {
    await setUp({ menu_item_referee_admin: true }, [
      referee({ id: 1, has_user: true }),
      referee({ id: 2, lizenznummer: 4712, has_user: false }),
    ]);

    expect(accountBadges().length).toBe(1);
    expect(accountBadges()[0].textContent!.trim()).toBe('Konto');
  });

  // Rollen ohne Zugriff auf Kontaktdaten (Vereinsmanager) bekommen has_user von
  // der API nicht mitgeliefert – dann darf auch kein Badge stehen.
  it('zeigt kein Badge, wenn die API has_user nicht mitliefert', async () => {
    await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);

    expect(accountBadges().length).toBe(0);
  });

  // Der Stufenfilter sucht auch in den Zusatzqualifikationen. Ohne die Marke in
  // der Zeile wäre der Trefferliste nicht anzusehen, warum jemand darin steht.
  it('zeigt die Zusatzqualifikationen neben der Lizenzstufe', async () => {
    await setUp({ menu_item_referee_admin: true }, [
      referee({
        id: 1,
        lizenzstufe: 'B',
        qualifications: [
          {
            qualification_type_id: 3,
            qualification_type_name: 'Beobachter',
            qualification_type_short_name: 'BEO',
            valid_until: '30.06.2028',
          },
        ],
      }),
    ]);

    const cell = fixture.nativeElement.querySelector(
      '[title="Zusatzqualifikation: Beobachter, gültig bis 30.06.2028"]'
    );

    expect(cell).not.toBeNull();
    // Kürzel und Gültigkeit stehen zusammen in der Spalte; der volle Name im Titel.
    expect(cell.textContent.replace(/\s+/g, ' ').trim()).toBe(
      'BEO bis 30.06.2028'
    );
  });

  // Der Stufenfilter findet bewusst auch den Altbestand. Eine abgelaufene
  // Qualifikation in derselben Optik wie eine laufende beantwortet die Frage
  // „wer ist Beobachter?" dann stillschweigend mit ihm mit.
  it('wertet eine abgelaufene Zusatzqualifikation sichtbar ab', async () => {
    await setUp({ menu_item_referee_admin: true }, [
      referee({
        id: 1,
        qualifications: [
          {
            qualification_type_id: 3,
            qualification_type_name: 'Beobachter',
            qualification_type_short_name: 'BEO',
            valid_until: '30.06.2024',
            expired: true,
          },
        ],
      }),
      referee({
        id: 2,
        lizenznummer: 4712,
        qualifications: [
          {
            qualification_type_id: 3,
            qualification_type_name: 'Beobachter',
            qualification_type_short_name: 'BEO',
            valid_until: '30.06.2028',
            expired: false,
          },
        ],
      }),
    ]);

    const abgelaufen = fixture.nativeElement.querySelector(
      '[title="Zusatzqualifikation: Beobachter, abgelaufen am 30.06.2024"]'
    );
    const laufend = fixture.nativeElement.querySelector(
      '[title="Zusatzqualifikation: Beobachter, gültig bis 30.06.2028"]'
    );

    expect(abgelaufen).not.toBeNull();
    expect(laufend).not.toBeNull();
    // Der Zustand hängt nicht am Titel allein: Die Zeile ist abgewertet und die
    // Gültigkeit trägt eine andere Klasse als die der laufenden Qualifikation.
    expect(abgelaufen.className).not.toBe(laufend.className);
    expect(abgelaufen.className).toContain('text-fb-gray-400');

    const klasse = (zelle: HTMLElement) =>
      zelle.querySelector('span:last-of-type')!.className;

    expect(klasse(abgelaufen)).not.toBe(klasse(laufend));
    expect(klasse(abgelaufen)).toContain('text-red-500');
    expect(abgelaufen.textContent.replace(/\s+/g, ' ').trim()).toBe(
      'BEO abgelaufen 30.06.2024'
    );
  });

  // Das Kürzel ist optional; ohne es muss der ausgeschriebene Name stehen,
  // sonst bliebe die Marke leer.
  it('nimmt den Namen, wenn kein Kürzel gepflegt ist', async () => {
    await setUp({ menu_item_referee_admin: true }, [
      referee({
        id: 1,
        lizenzstufe: 'A',
        qualifications: [
          { qualification_type_id: 4, qualification_type_name: 'Ausbilder' },
        ],
      }),
    ]);

    const cell = fixture.nativeElement.querySelector(
      '[title="Zusatzqualifikation: Ausbilder"]'
    );

    expect(cell).not.toBeNull();
    expect(cell.textContent.trim()).toBe('Ausbilder');
  });

  // Die Spalte „Region" trägt eine Zuordnung, keinen Fließtext – das Kürzel
  // reicht und lässt Platz für die Gültigkeit der Zusatzqualifikation.
  it('zeigt in der Region das Kürzel des Landesverbands', async () => {
    await setUp({ menu_item_referee_admin: true }, [
      referee({
        id: 1,
        landesverband: 'Floorball Verband Berlin',
        landesverband_short: 'FVB',
      }),
    ]);

    const cell = fixture.nativeElement.querySelector(
      '[title="Floorball Verband Berlin"]'
    );

    expect(cell).not.toBeNull();
    expect(cell.textContent.trim()).toBe('FVB');
  });

  // Das Kürzel ist in der Datenbank optional.
  it('faellt in der Region auf den vollen Namen zurueck', async () => {
    await setUp({ menu_item_referee_admin: true }, [
      referee({ id: 1, landesverband: 'Floorball Verband Berlin' }),
    ]);

    const cell = fixture.nativeElement.querySelector(
      '[title="Floorball Verband Berlin"]'
    );

    expect(cell.textContent.trim()).toBe('Floorball Verband Berlin');
  });

  it('verlinkt die Konto-Seite nicht ohne referee_account_tools', async () => {
    await setUp({ menu_item_referee_admin: true }, []);

    expect(fixture.componentInstance.canManageAccounts).toBeFalse();
    expect(fixture.nativeElement.textContent).not.toContain('Benutzerkonten');
  });

  it('verlinkt die Konto-Seite für die Verwaltung', async () => {
    await setUp(
      { menu_item_referee_admin: true, referee_account_tools: true },
      []
    );

    expect(fixture.componentInstance.canManageAccounts).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('Benutzerkonten');
  });
  // Bis fe#417 waren nur Lizenznummer und Name sortierbar. Die Kopfzeile kommt
  // seitdem aus einer Liste, damit Spalte und Sortierknopf nicht auseinander
  // laufen koennen – jede Spalte der Tabelle traegt einen.
  it('macht jede Spalte der Tabelle sortierbar', async () => {
    await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);

    const kopf = fixture.nativeElement.querySelectorAll('thead th');
    const zellen = fixture.nativeElement.querySelectorAll(
      'tbody tr:first-child td'
    );

    // Die letzte Spalte traegt den Bearbeiten-Link und wird nicht sortiert.
    expect(sortHeaders().length).toBe(kopf.length - 1);
    expect(kopf.length).toBe(zellen.length);
  });

  // Die <td> sind von Hand geschrieben und positionsgebunden: Ein Umsortieren
  // der Kopfliste verschoebe sonst lautlos jede Ueberschrift gegen ihre Spalte.
  it('haelt die Reihenfolge der Spalten fest', async () => {
    await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);

    expect(fixture.componentInstance.sortableColumns.map((c) => c.key)).toEqual(
      [
        'lizenznummer',
        'name',
        'lizenzstufe',
        'qualifikationen',
        'landesverband',
        'gueltigkeit',
        'verein',
        'spiele',
      ]
    );
    expect(
      sortHeaders().map((b) => b.textContent!.trim().split(/\s+/)[0])
    ).toEqual([
      'Lizenznr.',
      'Name',
      'Stufe',
      'Zusatzq.',
      'Region',
      'Gueltig',
      'Verein',
      'Einsaetze',
    ]);
  });

  it('sortiert beim ersten Klick aufsteigend und beim zweiten absteigend', async () => {
    await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);
    const verein = sortHeaders()[6];

    verein.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.sortBy).toBe('verein');
    expect(adminGetAllCalls.at(-1)).toEqual(
      jasmine.objectContaining({ sort: 'verein', sort_dir: 'asc' })
    );

    verein.click();
    fixture.detectChanges();

    expect(adminGetAllCalls.at(-1)).toEqual(
      jasmine.objectContaining({ sort: 'verein', sort_dir: 'desc' })
    );
  });

  // „Wer pfeift viel?" ist die Frage an diese Spalte, nicht „wer gar nicht?".
  it('beginnt bei den Einsaetzen absteigend', async () => {
    await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);

    sortHeaders()[7].click();

    expect(adminGetAllCalls.at(-1)).toEqual(
      jasmine.objectContaining({ sort: 'spiele', sort_dir: 'desc' })
    );
  });

  // Filter und Suche duerfen beim Sortieren nicht verloren gehen – sonst
  // sortierte der Klick eine andere Liste als die angezeigte.
  it('nimmt die gesetzten Filter in die Sortieranfrage mit', async () => {
    await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);
    fixture.componentInstance.searchQuery = 'Muster';
    fixture.componentInstance.filterStatus = 'aktiv';

    sortHeaders()[5].click();

    expect(adminGetAllCalls.at(-1)).toEqual(
      jasmine.objectContaining({
        q: 'Muster',
        status: 'aktiv',
        sort: 'gueltigkeit',
      })
    );
  });

  // Der Pfeil ist fuer Screenreader ausgeblendet; die Sortierung steht am
  // Spaltenkopf selbst.
  it('meldet die sortierte Spalte ueber aria-sort', async () => {
    await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);
    const kopf = (): HTMLElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll('thead th'));

    // Voreinstellung ist der Name, aufsteigend.
    expect(kopf()[1].getAttribute('aria-sort')).toBe('ascending');
    expect(kopf()[0].getAttribute('aria-sort')).toBe('none');

    sortHeaders()[0].click();
    fixture.detectChanges();

    expect(kopf()[0].getAttribute('aria-sort')).toBe('ascending');
    expect(kopf()[1].getAttribute('aria-sort')).toBe('none');
  });

  // Schlaegt der Abruf fehl, bleibt die alte Liste stehen – dann darf der Kopf
  // nicht die neue Sortierung behaupten. Das aria-sort macht daraus sonst eine
  // maschinenlesbare Falschaussage.
  it('uebernimmt die Sortierung nicht, wenn der Abruf fehlschlaegt', async () => {
    await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);
    adminGetAllResponse = () => throwError(() => new Error('kaputt'));

    sortHeaders()[6].click();
    fixture.detectChanges();

    expect(fixture.componentInstance.sortBy).toBe('name');
    expect(fixture.componentInstance.sortDir).toBe('asc');
    const kopf = fixture.nativeElement.querySelectorAll('thead th');
    expect(kopf[6].getAttribute('aria-sort')).toBe('none');
    expect(kopf[1].getAttribute('aria-sort')).toBe('ascending');
  });

  // Zwei schnelle Klicks: Ueberholt die erste Antwort die zweite, gehoert der
  // Kopf trotzdem zur angezeigten Liste. Fehler gibt es hier keinen – die
  // Abweichung waere sonst durch nichts zu bemerken.
  it('laesst die zuerst gestellte Anfrage die spaetere nicht ueberschreiben', async () => {
    await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);
    const erste = new Subject<RefereeAdmin[]>();
    const zweite = new Subject<RefereeAdmin[]>();
    adminGetAllResponse = () => erste;
    sortHeaders()[6].click();
    adminGetAllResponse = () => zweite;
    sortHeaders()[7].click();

    zweite.next([referee({ id: 2, lizenznummer: 4712 })]);
    erste.next([referee({ id: 1 })]);
    fixture.detectChanges();

    expect(fixture.componentInstance.sortBy).toBe('spiele');
    expect(fixture.componentInstance.referees.map((r) => r.id)).toEqual([2]);
  });

  it('laedt beim Start nach Namen aufsteigend', async () => {
    await setUp({ menu_item_referee_admin: true }, []);

    expect(adminGetAllCalls[0]).toEqual(
      jasmine.objectContaining({ sort: 'name', sort_dir: 'asc' })
    );
  });

  // Die Leerzeile spannt ueber alle Spalten; ihre Breite haengt an derselben
  // Liste wie die Kopfzeile und nicht an einer getippten Zahl.
  it('spannt die Leerzeile ueber alle Spalten', async () => {
    await setUp({ menu_item_referee_admin: true }, []);

    const leer = fixture.nativeElement.querySelector('tbody td[colspan]');

    expect(leer.getAttribute('colspan')).toBe(
      String(fixture.componentInstance.sortableColumns.length + 1)
    );
  });

  // Zurueck aus einem Schiri-Profil soll dieselbe Liste zeigen: sortiert nach
  // Einsaetzen, gefiltert wie vorher.
  describe('Filter und Sortierung in der URL', () => {
    const currentParams = () =>
      TestBed.inject(Router).routerState.snapshot.root.queryParams;

    it('stellt Filter und Sortierung aus der URL wieder her', async () => {
      await setUp(
        { menu_item_referee_admin: true },
        [referee({ id: 1 })],
        '/?q=Muster&landesverband=Bayern&lizenzstufe=A&status=aktiv&sort=spiele&richtung=desc'
      );
      const c = fixture.componentInstance;

      expect(adminGetAllCalls).toEqual([
        {
          q: 'Muster',
          landesverband: 'Bayern',
          lizenzstufe: 'A',
          status: 'aktiv',
          sort: 'spiele',
          sort_dir: 'desc',
        },
      ]);
      expect(c.searchQuery).toBe('Muster');
      expect(c.filterStatus).toBe('aktiv');
      expect(c.sortBy).toBe('spiele');
      expect(c.sortDir).toBe('desc');
    });

    // Ein altes Lesezeichen mit unbekanntem Wert darf keine Anfrage
    // ausloesen, die die API mit 422 abweist.
    it('ignoriert unbekannte Sortier- und Statuswerte', async () => {
      await setUp(
        { menu_item_referee_admin: true },
        [referee({ id: 1 })],
        '/?sort=geburtstag&richtung=quer&status=irgendwas'
      );

      expect(adminGetAllCalls).toEqual([
        jasmine.objectContaining({ sort: 'name', sort_dir: 'asc' }),
      ]);
      expect(adminGetAllCalls[0]).toEqual(
        jasmine.objectContaining({ status: undefined })
      );
    });

    it('schreibt Sortierung und Filter nach dem Laden in die URL', async () => {
      await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);
      fixture.componentInstance.filterStatus = 'abgelaufen';

      sortHeaders()[7].click();
      await fixture.whenStable();

      expect(currentParams()).toEqual({
        status: 'abgelaufen',
        sort: 'spiele',
        richtung: 'desc',
      });
    });

    // Die URL beschreibt die angezeigte Liste: Was waehrend einer laufenden
    // Anfrage ins Suchfeld getippt wird, ist noch nicht abgeschickt.
    it('schreibt die Werte der Anfrage, nicht das spaeter getippte Suchfeld', async () => {
      await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);
      const c = fixture.componentInstance;
      const pending = new Subject<RefereeAdmin[]>();
      adminGetAllResponse = () => pending;
      c.searchQuery = 'Muster';

      sortHeaders()[7].click();
      c.searchQuery = 'noch nicht gesucht';
      pending.next([referee({ id: 1 })]);
      await fixture.whenStable();

      expect(currentParams()).toEqual({
        q: 'Muster',
        sort: 'spiele',
        richtung: 'desc',
      });
    });

    it('laedt nach der eigenen URL-Schreibung nicht erneut', async () => {
      await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);

      sortHeaders()[7].click();
      await fixture.whenStable();

      expect(adminGetAllCalls.length).toBe(2);
    });

    // Der Menuepunkt fuehrt auf dieselbe Route ohne Parameter; Angular
    // verwendet die Komponente wieder. Liste und URL duerfen dann nicht
    // auseinanderlaufen.
    it('folgt einer URL ohne Parameter bei wiederverwendeter Komponente', async () => {
      await setUp(
        { menu_item_referee_admin: true },
        [referee({ id: 1 })],
        '/?status=beendet&sort=spiele&richtung=desc'
      );

      await TestBed.inject(Router).navigateByUrl('/');
      await fixture.whenStable();

      const c = fixture.componentInstance;
      expect(c.filterStatus).toBe('');
      expect(c.sortBy).toBe('name');
      expect(adminGetAllCalls.at(-1)).toEqual(
        jasmine.objectContaining({ status: undefined, sort: 'name' })
      );
    });

    // Eingeschraenkte Rollen sehen kein Landesverband-Feld. Ein geteilter
    // Link darf ihre Liste nicht unsichtbar verengen.
    it('ignoriert den Landesverband aus der URL bei eingeschraenkter Rolle', async () => {
      await setUp(
        { menu_item_referee_admin: true, referee_edit_restricted: true },
        [referee({ id: 1 })],
        '/?landesverband=Bayern&status=aktiv'
      );
      await fixture.whenStable();

      expect(adminGetAllCalls.at(-1)).toEqual(
        jasmine.objectContaining({ landesverband: undefined, status: 'aktiv' })
      );
      expect(currentParams()).toEqual({ status: 'aktiv' });
    });

    it('schreibt die URL nicht, wenn der Abruf fehlschlaegt', async () => {
      await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);
      adminGetAllResponse = () => throwError(() => new Error('kaputt'));

      sortHeaders()[7].click();
      await fixture.whenStable();

      expect(currentParams()).toEqual({});
    });

    it('legt keinen eigenen Verlaufsschritt an', async () => {
      await setUp({ menu_item_referee_admin: true }, [referee({ id: 1 })]);
      const navigate = spyOn(
        TestBed.inject(Router),
        'navigate'
      ).and.callThrough();

      sortHeaders()[7].click();

      expect(navigate).toHaveBeenCalledWith(
        [],
        jasmine.objectContaining({ replaceUrl: true })
      );
    });

    it('setzt die URL beim Zuruecksetzen der Filter zurueck', async () => {
      await setUp(
        { menu_item_referee_admin: true },
        [referee({ id: 1 })],
        '/?status=beendet&sort=spiele&richtung=desc'
      );

      fixture.componentInstance.clearFilters();
      await fixture.whenStable();

      expect(currentParams()).toEqual({});
    });
  });
});
