import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewEncapsulation,
} from '@angular/core';
import { League } from '@floorball/types';
import {
  LeagueNavItem,
  buildLeagueNavigation,
  groupIdOfLeague,
} from 'src/app/_helpers/_utils/league-navigation-tree';

/**
 * Ligenliste der Seitenleiste und des mobilen Menüs (fe#724): Ligagruppen
 * aufklappbar, Folgeligen eingerückt unter ihrer Hauptrunde. Ohne Gruppen
 * bleibt die Liste flach wie bisher.
 */
@Component({
  selector: 'fb-league-tree',
  templateUrl: './league-tree.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class LeagueTreeComponent implements OnChanges {
  @Input() leagues: League[] = [];
  /** Erstes Segment der Ligaadresse (`GameOperation.path`). */
  @Input() associationPath = '';
  /** Gewählte Liga: Ihre Gruppe steht offen. */
  @Input() selectedLeagueId: number | null = null;

  /** Klick auf eine Liga, z. B. damit das mobile Menü sich schließt. */
  @Output() leagueClick = new EventEmitter<League>();

  items: LeagueNavItem[] = [];
  openGroupIds = new Set<number>();

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['leagues']) {
      this.items = buildLeagueNavigation(this.leagues ?? []);
    }
    if (changes['leagues'] || changes['selectedLeagueId']) {
      // Die Gruppe der gewählten Liga aufklappen; was der Nutzer selbst
      // geöffnet hat, bleibt offen.
      const groupId = groupIdOfLeague(this.items, this.selectedLeagueId);
      if (groupId != null && !this.openGroupIds.has(groupId)) {
        this.openGroupIds = new Set(this.openGroupIds).add(groupId);
      }
    }
  }

  isOpen(groupId: number): boolean {
    return this.openGroupIds.has(groupId);
  }

  toggle(groupId: number): void {
    const next = new Set(this.openGroupIds);
    if (next.has(groupId)) {
      next.delete(groupId);
    } else {
      next.add(groupId);
    }
    this.openGroupIds = next;
  }

  containsSelected(item: LeagueNavItem): boolean {
    return (
      this.selectedLeagueId != null &&
      item.entries.some((entry) => entry.league.id === this.selectedLeagueId)
    );
  }
}
