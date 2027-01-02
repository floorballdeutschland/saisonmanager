import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import {
  GfConsentFormData,
  GfConsentFormTeam,
  GfLicenseRequestService,
} from '@floorball/core';

/**
 * Druckansicht des Formulars zur Zustimmung (api#1087), ohne PDF-Bibliothek:
 * drucken oder im Browser als PDF speichern. Der Text ist mit FD abgestimmt
 * und bleibt deshalb auch in der englischen Oberfläche deutsch.
 */
@Component({
  templateUrl: './gf-consent-print.component.html',
  styleUrls: ['./gf-consent-print.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class GfConsentPrintComponent implements OnInit, OnDestroy {
  data: GfConsentFormData | null = null;
  failed = false;

  private _destroy$ = new Subject<void>();
  private _previousTitle: string | null = null;

  constructor(
    private _route: ActivatedRoute,
    private _service: GfLicenseRequestService,
    private _cdr: ChangeDetectorRef,
    private _title: Title
  ) {}

  ngOnInit(): void {
    this._service
      .consentForm(Number(this._route.snapshot.paramMap.get('id')))
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (data) => {
          this.data = data;
          // Der Browser schlägt den Seitentitel als Dateinamen der PDF vor.
          this._previousTitle = this._title.getTitle();
          this._title.setTitle(this.fileName);
          this._cdr.markForCheck();
        },
        // Den Text der Absage zeigt der ErrorInterceptor.
        error: () => {
          this.failed = true;
          this._cdr.markForCheck();
        },
      });
  }

  ngOnDestroy(): void {
    if (this._previousTitle !== null) this._title.setTitle(this._previousTitle);
    this._destroy$.next();
    this._destroy$.complete();
  }

  get swap(): boolean {
    return this.data?.kind === 'swap';
  }

  /** Z. B. „ZLA-0042_Zustimmung_Zweitlizenz_Kim-Muster“, ohne Leerzeichen. */
  get fileName(): string {
    const d = this.data;
    if (!d) return '';
    return [
      d.number,
      'Zustimmung',
      this.swap ? 'Tausch' : 'Zweitlizenz',
      d.player.name,
    ]
      .map((part) =>
        part
          .replace(/[\\/:*?"<>|.]/g, '')
          .trim()
          .replace(/\s+/g, '-')
      )
      .join('_');
  }

  get roleLabel(): string {
    return this.data?.requested_role === 'erstlizenz'
      ? 'Erstlizenz'
      : 'Zweitlizenz';
  }

  /** Künftige Verteilung: links immer die Erstlizenz, rechts die Zweitlizenz. */
  get roles(): { title: string; state: string; team: GfConsentFormTeam }[] {
    const d = this.data;
    if (!d) return [];
    const fresh = {
      team: d.team,
      state: this.swap ? 'bisher Erstlizenz' : 'neu beantragt',
    };
    const existing = {
      team: d.existing_team,
      state: this.swap ? 'bisher Zweitlizenz' : 'bestehende Lizenz',
    };
    const freshFirst = !this.swap && d.requested_role === 'erstlizenz';
    const [first, second] = freshFirst ? [fresh, existing] : [existing, fresh];
    return [
      { title: 'Künftige Erstlizenz', ...first },
      { title: 'Künftige Zweitlizenz', ...second },
    ];
  }

  /** Zeilen der Übersicht, je eine Zelle für Erst- und Zweitlizenz. */
  get roleRows(): {
    label: string;
    cells: { text?: string | null; id?: number }[];
  }[] {
    const roles = this.roles;
    return [
      { label: 'Stand', cells: roles.map((r) => ({ text: r.state })) },
      {
        label: 'Verein',
        cells: roles.map((r) => ({ text: r.team.club_name })),
      },
      {
        label: 'Team',
        cells: roles.map((r) => ({ text: r.team.name, id: r.team.id })),
      },
      {
        label: 'Liga',
        cells: roles.map((r) => ({
          text: r.team.league_name,
          id: r.team.league_id,
        })),
      },
      {
        label: 'Zuständige SBK',
        cells: roles.map((r) => ({ text: r.team.game_operation_name })),
      },
    ];
  }

  /** Unterschriftszeilen: bei Minderjährigen zwei. */
  get lines(): string[] {
    return this.data?.minor
      ? [
          'Sorgeberechtigte Person 1',
          'Sorgeberechtigte Person 2 (nur wenn gemeinsam sorgeberechtigt und getrennt lebend)',
        ]
      : ['Spieler*in'];
  }

  print(): void {
    window.print();
  }
}
