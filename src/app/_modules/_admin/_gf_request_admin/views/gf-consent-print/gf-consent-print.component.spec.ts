import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { getTranslocoTestingModule } from '@floorball/core';
import { GfConsentPrintComponent } from './gf-consent-print.component';

describe('GfConsentPrintComponent', () => {
  const data = {
    id: 42,
    number: 'ZLA-0042',
    kind: 'second_license',
    female: false,
    season_name: '2026/2027',
    player: { id: 9, name: 'Kim Muster', birthdate: '2010-05-17' },
    minor: true,
    requested_role: 'zweitlizenz',
    team: { name: 'Team B', league_name: 'Verbandsliga' },
    existing_team: { name: 'Team A', league_name: 'Regionalliga' },
    open: true,
  };

  function text(extra: Record<string, unknown> = {}) {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, getTranslocoTestingModule({ de: {} })],
      declarations: [GfConsentPrintComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: '42' }) } },
        },
      ],
    });
    const fixture = TestBed.createComponent(GfConsentPrintComponent);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne((r) => r.url.includes('user/gf_license_requests/42/form.json'))
      .flush({ ...data, ...extra });
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    return {
      fixture,
      el,
      // Spalten der Übersicht: [Erstlizenz, Zweitlizenz].
      roles: [1, 2].map((column) =>
        Array.from(el.querySelectorAll('[data-testid="gf-print-roles"] tr'))
          .map((row) => row.children[column].textContent ?? '')
          .join(' ')
      ),
      content: (el.textContent ?? '').replace(/\s+/g, ' '),
      lines: el.querySelectorAll('[data-testid="gf-print-line"]').length,
    };
  }

  it('Minderjährige: Angaben, Sorgerecht zum Ankreuzen, zwei Unterschriften', () => {
    const { content, lines, el } = text();
    expect(content).toContain('Zustimmung zum Zweitlizenz-Antrag');
    expect(content).toContain('Antragsnummer ZLA-0042');
    expect(content).toContain('geboren am 17.05.2010, Spieler-ID 9');
    expect(content).toContain('Team B (Verbandsliga) als Zweitlizenz');
    expect(content).toContain('Team A (Regionalliga)');
    expect(content).toContain('als gesetzliche*r Vertreter*in');
    expect(content).toContain('ist die Unterschrift beider erforderlich');
    expect(content).toContain('erteilte Lizenz wird dann gelöscht');
    expect(
      el.querySelectorAll('[data-testid="gf-print-custody"] li').length
    ).toBe(3);
    expect(lines).toBe(2);
  });

  it('Übersicht: links immer die künftige Erstlizenz', () => {
    const check = (extra: Record<string, unknown>, expected: string[][]) => {
      const { roles } = text(extra);
      expect(roles.length).toBe(2);
      roles.forEach((role, i) =>
        expected[i].forEach((part) => expect(role).toContain(part))
      );
      TestBed.resetTestingModule();
    };
    check({}, [
      ['Künftige Erstlizenz', 'bestehende Lizenz', 'Team A'],
      ['Künftige Zweitlizenz', 'neu beantragt', 'Team B'],
    ]);
    check({ requested_role: 'erstlizenz' }, [
      ['Künftige Erstlizenz', 'neu beantragt', 'Team B'],
      ['Künftige Zweitlizenz', 'bestehende Lizenz', 'Team A'],
    ]);
    check({ kind: 'swap', requested_role: null }, [
      ['Künftige Erstlizenz', 'bisher Zweitlizenz', 'Team A'],
      ['Künftige Zweitlizenz', 'bisher Erstlizenz', 'Team B'],
    ]);
  });

  it('Seitentitel ist der Dateiname der PDF und wird zurückgesetzt', () => {
    const before = document.title;
    const { fixture } = text({
      kind: 'swap',
      player: { id: 9, name: 'Zoë  von Müller/Test', birthdate: null },
    });
    const title = TestBed.inject(Title);
    expect(title.getTitle()).toBe(
      'ZLA-0042_Zustimmung_Tausch_Zoë-von-MüllerTest'
    );
    fixture.destroy();
    expect(title.getTitle()).toBe(before);
  });

  it('Volljährige: eine Unterschrift, kein Sorgerecht', () => {
    const { content, lines, el } = text({ minor: false });
    expect(content).toContain('Mir ist bekannt, dass ich damit');
    expect(content).not.toContain('gesetzliche*r');
    expect(el.querySelector('[data-testid="gf-print-custody"]')).toBeNull();
    expect(lines).toBe(1);
  });

  it('Tausch: eigener Titel, Satz und beide Richtungen', () => {
    const { content } = text({ kind: 'swap', requested_role: null });
    expect(content).toContain(
      'Zustimmung zum Tausch von Erst- und Zweitlizenz'
    );
    expect(content).toContain('Lizenzen getauscht wird');
    expect(content).toContain('Team B (Verbandsliga), künftig Zweitlizenz');
    expect(content).toContain('Team A (Regionalliga), künftig Erstlizenz');
    expect(content).not.toContain('zusätzliche Lizenz');
    // Beim Tausch entsteht keine neue Lizenz, die ein Widerruf löschen könnte.
    expect(content).toContain('solange der Tausch noch nicht eingetragen ist.');
    expect(content).not.toContain('erteilte Lizenz wird dann gelöscht');
  });
});
