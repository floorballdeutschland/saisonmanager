import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { of, throwError } from 'rxjs';
import { TeamService } from '@floorball/core';
import { OverlayReadLinkCreated } from '@floorball/types';

import { OverlayReadLinkComponent } from './overlay-read-link.component';

describe('OverlayReadLinkComponent', () => {
  let fixture: ComponentFixture<OverlayReadLinkComponent>;
  let component: OverlayReadLinkComponent;
  let teamService: jasmine.SpyObj<TeamService>;

  const created: OverlayReadLinkCreated = {
    active: true,
    token: 'abc',
    overlay_url: 'https://x/overlay/index.html?token=abc',
    expires_at: '2026-12-07T23:59:59+01:00',
    games: [
      {
        id: 5,
        start_time: '12:00',
        home_team: 'Heim',
        guest_team: 'Gast',
        overlay_url: 'https://x/overlay/index.html?token=abc&game_id=5',
        live_url: 'https://x/api/v2/public/overlay/live?token=abc&game_id=5',
      },
    ],
  };

  beforeEach(() => {
    teamService = jasmine.createSpyObj('TeamService', [
      'getOverlayReadLink',
      'createOverlayReadLink',
      'deleteOverlayReadLink',
    ]);
    teamService.getOverlayReadLink.and.returnValue(of({ active: false }));
    teamService.createOverlayReadLink.and.returnValue(of(created));
    teamService.deleteOverlayReadLink.and.returnValue(of({ active: false }));

    TestBed.configureTestingModule({
      imports: [CommonModule],
      declarations: [OverlayReadLinkComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [{ provide: TeamService, useValue: teamService }],
    });

    fixture = TestBed.createComponent(OverlayReadLinkComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('gameDayId', 7);
    fixture.componentRef.setInput('teamId', 70);
    fixture.detectChanges();
  });

  it('fragt den Status erst beim Aufklappen ab', () => {
    expect(teamService.getOverlayReadLink).not.toHaveBeenCalled();

    component.toggle();

    expect(teamService.getOverlayReadLink).toHaveBeenCalledOnceWith(7, 70);
  });

  it('zeigt nach dem Erzeugen die Adressen je Spiel', () => {
    component.toggle();
    component.create();
    fixture.detectChanges();

    expect(teamService.createOverlayReadLink).toHaveBeenCalledWith(7, 70);
    const values = Array.from(
      fixture.nativeElement.querySelectorAll(
        'input'
      ) as NodeListOf<HTMLInputElement>
    ).map((input) => input.value);
    expect(values).toEqual([
      created.games[0].overlay_url,
      created.games[0].live_url,
    ]);
  });

  it('vergisst die Adressen beim Zurückziehen', () => {
    component.toggle();
    component.create();
    component.revoke();
    fixture.detectChanges();

    expect(teamService.deleteOverlayReadLink).toHaveBeenCalledWith(7, 70);
    expect(component.created).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('input').length).toBe(0);
  });

  it('bietet nach einem Ladefehler „Erneut versuchen" statt Erzeugen an', () => {
    teamService.getOverlayReadLink.and.returnValue(
      throwError(() => new Error('500'))
    );
    component.toggle();
    fixture.detectChanges();

    expect(component.loadFailed).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('Erneut versuchen');
    expect(fixture.nativeElement.textContent).not.toContain(
      'Lesezugang erzeugen'
    );

    teamService.getOverlayReadLink.and.returnValue(of({ active: false }));
    component.retry();
    fixture.detectChanges();

    expect(component.loadFailed).toBeFalse();
    expect(fixture.nativeElement.textContent).toContain('Lesezugang erzeugen');
  });

  it('meldet, wenn das Kopieren nicht geht', async () => {
    spyOn(navigator.clipboard, 'writeText').and.rejectWith(new Error('nope'));

    await component.copy('o5', 'x');

    expect(component.copyFailed).toBe('o5');
    expect(component.copied).toBeNull();
  });
});
