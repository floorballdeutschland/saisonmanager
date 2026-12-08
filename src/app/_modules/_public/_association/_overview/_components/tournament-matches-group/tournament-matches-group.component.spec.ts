import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { By } from '@angular/platform-browser';
import { BehaviorSubject, of } from 'rxjs';

import { TournamentMatchesGroupComponent } from './tournament-matches-group.component';
import { LeagueService } from '@floorball/core';
import { GroupedTableEntry, League } from '@floorball/types';
import { GroupIdentifierFilterPipe } from '../../../../../../_helpers/_pipes/group-identifier-filter.pipe';

describe('TournamentMatchesGroupComponent', () => {
  let component: TournamentMatchesGroupComponent;
  let fixture: ComponentFixture<TournamentMatchesGroupComponent>;
  let selectedLeague$: BehaviorSubject<League | null>;
  let groups: Record<string, GroupedTableEntry>;

  const group = (id: string): GroupedTableEntry => ({
    group_identifier: id,
    name: `Gruppe ${id.toUpperCase()}`,
    table: [],
  });

  beforeEach(async () => {
    selectedLeague$ = new BehaviorSubject<League | null>(null);
    groups = {};

    await TestBed.configureTestingModule({
      // Tabelle und Spielliste sind hier nicht deklariert; ohne dieses Schema
      // scheitert das Rendern an ihren Eingaben.
      schemas: [NO_ERRORS_SCHEMA],
      declarations: [
        TournamentMatchesGroupComponent,
        GroupIdentifierFilterPipe,
      ],
      providers: [
        {
          provide: LeagueService,
          useValue: {
            selectedLeague$,
            getGroupedTable: () => of(groups),
          },
        },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(TournamentMatchesGroupComponent);
    component = fixture.componentInstance;
    component.matches$ = of([]);
  });

  const render = () => {
    fixture.detectChanges();
    selectedLeague$.next({ id: 7 } as League);
    fixture.detectChanges();
  };

  const headings = () =>
    fixture.debugElement
      .queryAll(By.css('h3'))
      .map((h) => (h.nativeElement as HTMLElement).textContent?.trim())
      .filter((t) => t !== 'Spielplan');

  const groupColumns = () =>
    fixture.debugElement
      .queryAll(By.css('h3'))
      .filter(
        (h) =>
          (h.nativeElement as HTMLElement).textContent?.trim() !== 'Spielplan'
      )
      .map(
        (h) => (h.nativeElement as HTMLElement).parentElement as HTMLElement
      );

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('legt eine einzelne Gruppe über die ganze Breite, ohne Trennlinie', () => {
    groups = { a: group('a') };
    render();

    const [column] = groupColumns();
    expect(column.classList).toContain('2xl:col-span-full');
    expect(column.classList).not.toContain('2xl:col-span-3');
    expect(
      fixture.debugElement.queryAll(By.css('.bg-fb-gray-200')).length
    ).toBe(0);
  });

  it('nimmt bei einer Gruppe die Überschrift der Elternkomponente', () => {
    groups = { a: group('a') };
    component.singleGroupTitle = 'Tabelle';
    render();

    expect(headings()).toEqual(['Tabelle']);
  });

  it('bleibt bei einer Gruppe ohne vorgegebene Überschrift bei „Gruppe A"', () => {
    groups = { a: group('a') };
    render();

    expect(headings()).toEqual(['Gruppe A']);
  });

  it('lässt zwei Gruppen nebeneinander und behält ihre Namen', () => {
    groups = { a: group('a'), b: group('b') };
    component.singleGroupTitle = 'Tabelle';
    render();

    expect(headings()).toEqual(['Gruppe A', 'Gruppe B']);
    groupColumns().forEach((column) =>
      expect(column.classList).toContain('2xl:col-span-3')
    );
    expect(
      fixture.debugElement.queryAll(By.css('.bg-fb-gray-200')).length
    ).toBe(1);
  });
});
