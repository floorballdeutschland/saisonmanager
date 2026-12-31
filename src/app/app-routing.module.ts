import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SelectivePreloadingStrategy } from './_helpers/selective-preloading.strategy';
import { permissionGuard } from './_helpers/_guards/permission.guard';

// Exportiert für app-routing.spec.ts: Die Reihenfolge ist hier Logik, kein
// Stil (siehe Kommentar an der letzten Route).
export const routes: Routes = [
  {
    path: '',
    children: [
      {
        path: '',
        loadChildren: () =>
          import('@floorball/public/home').then((m) => m.PublicHomeModule),
        data: { preload: true },
      },

      {
        path: '',
        loadChildren: () =>
          import('@floorball/public/login').then((m) => m.PublicLoginModule),
        data: { preload: true },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/league').then((m) => m.AdminLeagueModule),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_league_admin' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/club').then((m) => m.AdminClubModule),
        canActivate: [permissionGuard],
        // Eigener Schlüssel statt menu_item_league_admin: Vereinsmanager
        // pflegen hier ihren eigenen Verein, ohne Zugriff auf die
        // Ligaverwaltung. Was sie ändern dürfen, regelt club_edit_restricted.
        data: { permission: 'menu_item_club_admin' },
      },
      {
        // Die Spieler-Verwaltung bündelt admin-/SBK-eigene Ansichten
        // (Gesamtliste, Suche, Dublettenzusammenführung) mit der Spieler-
        // Detail-/Bearbeiten-Seite, die auch Vereins-/Teammanager über ihre
        // eigene Spielerliste (spieler-verein) ansteuern. Ein einziger
        // Modul-Gate mit `menu_item_player_admin` würde VM/TM aussperren, daher
        // sitzen die Guards auf den Kind-Routen in
        // admin-player-routing.module.ts.
        path: '',
        loadChildren: () =>
          import('@floorball/admin/player').then((m) => m.AdminPlayerModule),
      },
      {
        // Nur über die Liga-Verwaltung erreichbare Drill-Downs (kein eigener
        // Menüpunkt) – daher dasselbe Gate wie die Liga-Verwaltung selbst.
        path: '',
        loadChildren: () =>
          import('@floorball/admin/teams').then((m) => m.AdminTeamModule),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_league_admin' },
      },
      {
        // Nur über die Liga-Verwaltung erreichbare Drill-Downs (kein eigener
        // Menüpunkt) – daher dasselbe Gate wie die Liga-Verwaltung selbst.
        path: '',
        loadChildren: () =>
          import('@floorball/admin/schedule').then(
            (m) => m.AdminScheduleModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_league_admin' },
      },
      {
        // Lizenzwesen bündelt drei getrennt berechtigte Bereiche
        // (Liste/Verband/Verein) – die Guards sitzen deshalb auf den
        // Kind-Routen in admin-license-routing.module.ts.
        path: '',
        loadChildren: () =>
          import('@floorball/admin/licenses').then((m) => m.AdminLicenseModule),
      },
      {
        // Schiedsrichter-Verwaltung enthält zusätzlich die getrennt
        // berechtigten Einstellungen – Guards auf Kind-Routen in
        // admin-referee-routing.module.ts.
        path: '',
        loadChildren: () =>
          import('@floorball/admin/referees').then((m) => m.AdminRefereeModule),
      },
      {
        // Kursimport und Kursfreigabe sind getrennt berechtigt – Guards auf
        // Kind-Routen in admin-referee-course-routing.module.ts.
        path: '',
        loadChildren: () =>
          import('@floorball/admin/referee-courses').then(
            (m) => m.AdminRefereeCourseModule
          ),
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/referee-vm').then(
            (m) => m.AdminRefereeVmModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_referee_vm' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/player-vm').then(
            (m) => m.AdminPlayerVmModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_player_vm' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/assignment').then(
            (m) => m.AdminAssignmentModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_referee_assignments' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/match-report').then(
            (m) => m.AdminMatchReportModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_match_report_admin' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/availability').then(
            (m) => m.AdminAvailabilityModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_referee_availability' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/contacts').then((m) => m.AdminContactModule),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_contact_admin' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/streaming').then(
            (m) => m.AdminStreamingModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_streaming_admin' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/state-associations').then(
            (m) => m.AdminStateAssociationModule
          ),
        canActivate: [permissionGuard],
        data: {
          permission: [
            'menu_item_state_association_admin',
            'menu_item_state_association_sbk',
          ],
        },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/referee-feedback-report').then(
            (m) => m.AdminRefereeFeedbackReportModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'referee_feedback_view' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/referee-observation-report').then(
            (m) => m.AdminRefereeObservationReportModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'referee_observation_view' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/document-types').then(
            (m) => m.AdminDocumentTypeModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_document_type_admin' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/api-keys').then((m) => m.AdminApiKeyModule),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_api_key_admin' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/player-change-requests').then(
            (m) => m.AdminPlayerChangeRequestModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_player_change_requests' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/transfer-requests').then(
            (m) => m.AdminTransferRequestModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_transfer_requests' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/gf-requests').then(
            (m) => m.AdminGfRequestModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_gf_requests' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/tasks').then((m) => m.TasksModule),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_tasks' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/proceeding-proposal').then(
            (m) => m.AdminProceedingProposalModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_proceeding_proposal_admin' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/referee').then((m) => m.RefereeModule),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_referee_profile' },
      },
      {
        // Kursanmeldung im Schiri-Portal und durch den Verein. Eigener Einstieg,
        // weil beides nicht an menu_item_referee_profile hängt; die Guards
        // stehen an den Kind-Routen.
        path: '',
        loadChildren: () =>
          import('@floorball/referee-course-signup').then(
            (m) => m.RefereeCourseSignupModule
          ),
      },
      // Eigener Einstieg neben @floorball/referee: Die Beobachtungsbögen
      // hängen nicht an menu_item_referee_profile, das nur ein reines
      // Schiedsrichterkonto bekommt. Die feinere Prüfung je Route (schreiben
      // vs. lesen) macht das Modul selbst.
      {
        path: '',
        loadChildren: () =>
          import('@floorball/referee-observation').then(
            (m) => m.RefereeObservationModule
          ),
        canActivate: [permissionGuard],
        data: {
          permission: [
            'menu_item_referee_observations',
            'show_page_referee_observations',
          ],
        },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/account').then((m) => m.AccountModule),
      },
      {
        // „Spieltagsaufgaben" (fe#586): Spielsekretariat, Auswärtsspieltage
        // und Schiri-Feedback als Reiter einer Seite. Das Modul trägt auch die
        // Weiterleitungen der drei alten Adressen. Der Guard lässt jeden durch,
        // der mindestens einen Reiter sehen darf; welche es sind, entscheidet
        // die Seite mit denselben Schlüsseln wie die früheren Einzel-Guards.
        // Die rollenbasierten page_*-Schlüssel statt der Menü-Schlüssel, weil
        // die Menüpunkte für Auswärtsspieltage erst mit einem hinterlegten
        // Spieltagsbericht erscheinen, die Seite aber erreichbar bleiben muss,
        // wenn ein Landesverband seine erste Frage während der Saison anlegt
        // (Berechtigungen stammen aus dem Login).
        path: '',
        loadChildren: () =>
          import('@floorball/club-game-day').then((m) => m.ClubGameDayModule),
        canActivate: [permissionGuard],
        data: {
          permission: [
            'page_secretary_links',
            'page_team_game_days',
            'menu_item_referee_feedback',
          ],
        },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/feedback-comments').then(
            (m) => m.AdminFeedbackCommentsModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'referee_feedback_view' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/users').then((m) => m.AdminUserModule),
        canActivate: [permissionGuard],
        data: {
          permission: ['menu_item_user_admin', 'menu_item_user_vm'],
        },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/arena').then((m) => m.AdminArenaModule),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_arena_admin' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/settings').then(
            (m) => m.AdminSettingsModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_season_admin' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/analytics').then(
            (m) => m.AdminAnalyticsModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_analytics_admin' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/system').then((m) => m.AdminSystemModule),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_system_health' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/email-log').then(
            (m) => m.AdminEmailLogModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_email_log_admin' },
      },
      {
        path: '',
        loadChildren: () =>
          import('@floorball/admin/email-template').then(
            (m) => m.AdminEmailTemplateModule
          ),
        canActivate: [permissionGuard],
        data: { permission: 'menu_item_email_template_admin' },
      },
    ],
  },
  {
    path: '',
    loadChildren: () =>
      import('@floorball/public/player').then((m) => m.PublicPlayerModule),
    data: { preload: true },
  },
  {
    path: '',
    loadChildren: () =>
      import('@floorball/public/referee-license').then(
        (m) => m.PublicRefereeLicenseModule
      ),
    data: { preload: true },
  },
  {
    // Abgabe des Schiri-Feedbacks über den persönlichen Einmal-Link aus der
    // Einladungsmail. Bewusst ohne Guard und ohne Vorabladen: Die Seite ruft nur
    // auf, wer den Link hat.
    path: '',
    loadChildren: () =>
      import('@floorball/public/referee-feedback').then(
        (m) => m.PublicRefereeFeedbackModule
      ),
  },
  {
    // Einwilligung der Erziehungsberechtigten zu einer Kursanmeldung. Bewusst
    // ohne Guard: Der Link aus der Mail ist die Berechtigung.
    path: '',
    loadChildren: () =>
      import('@floorball/public/course-consent').then(
        (m) => m.PublicCourseConsentModule
      ),
  },
  {
    // Kalibrierung und Highlight-Auswahl eines Tablet-Spiels (api#838): Link
    // aus der Mail nach dem Spiel, für Admin und SBK auch von der Spielseite.
    // Ohne Guard und ohne Vorabladen, die API prüft Token bzw. Rolle.
    path: '',
    loadChildren: () =>
      import('@floorball/public/highlight-editor').then(
        (m) => m.PublicHighlightEditorModule
      ),
  },
  {
    // Öffentliche Kursseite (/schiri-kurse) und die Links aus den
    // Anmeldemails. Ohne Guard und ohne Vorabladen.
    path: '',
    loadChildren: () =>
      import('@floorball/public/referee-courses').then(
        (m) => m.PublicRefereeCoursesModule
      ),
  },
  {
    path: '',
    loadChildren: () =>
      import('@floorball/public/license-list').then(
        (m) => m.PublicLicenseListModule
      ),
    data: { preload: true },
  },
  {
    path: '',
    loadChildren: () =>
      import('@floorball/public/secretary').then(
        (m) => m.PublicSecretaryModule
      ),
    data: { preload: true },
  },
  {
    path: '',
    loadChildren: () =>
      import('@floorball/public/transfer-confirmation').then(
        (m) => m.PublicTransferConfirmationModule
      ),
    data: { preload: true },
  },
  // Fester Pfad statt '': sonst lüde jeder unbekannte Pfad auf dem Weg zum
  // Spielbetriebs-Host auch dieses Modul (api#1063).
  {
    path: 'zweitlizenz-bestaetigung',
    loadChildren: () =>
      import('@floorball/public/gf-consent').then(
        (m) => m.PublicGfConsentModule
      ),
  },
  {
    path: '',
    loadChildren: () =>
      import('@floorball/public/email-confirmation').then(
        (m) => m.PublicEmailConfirmationModule
      ),
    data: { preload: true },
  },
  {
    // Einspruch des Ausrichtervereins gegen den Spieltagsbericht, über den
    // Einmal-Link aus der Bestätigungsmail. Bewusst ohne Guard und ohne
    // Vorabladen: Die Seite ruft nur auf, wer den Link hat.
    path: '',
    loadChildren: () =>
      import('@floorball/public/checklist-veto').then(
        (m) => m.PublicChecklistVetoModule
      ),
  },
  {
    // Upload des Protestformulars über den Link aus der Mail an eine
    // Protestpartei. Ohne Guard und ohne Vorabladen, wie der Einspruch oben.
    path: '',
    loadChildren: () =>
      import('@floorball/public/protest-upload').then(
        (m) => m.PublicProtestUploadModule
      ),
  },
  {
    // YouTube-Thumbnails eines Spieltags, geöffnet aus dem OBS-Bedienfeld mit
    // dessen Overlay-Token (feedback#77). Ohne Guard und ohne Vorabladen: Die
    // Seite ruft nur auf, wer den Link hat.
    path: '',
    loadChildren: () =>
      import('@floorball/public/stream-thumbnails').then(
        (m) => m.PublicStreamThumbnailsModule
      ),
  },
  {
    // Öffentlicher Antrag auf einen API-Zugang, dazu der Volltext der
    // Nutzungsvereinbarung und die Abholseite für den genehmigten Key. Bewusst
    // ohne Guard: Antragsteller haben kein Benutzerkonto.
    path: '',
    loadChildren: () =>
      import('@floorball/public/api-access').then(
        (m) => m.PublicApiAccessModule
      ),
  },
  {
    // Öffentliche Seite „Heute live". MUSS vor dem Spielbetriebs-Host stehen: Der
    // fängt mit ':association' jedes erste URL-Segment ab, und /live landete
    // sonst beim Spielbetrieb statt hier.
    path: '',
    loadChildren: () =>
      import('@floorball/public/live').then((m) => m.PublicLiveModule),
    data: { preload: true },
  },
  {
    // MUSS direkt vor der 404-Seite stehen: Der Spielbetriebs-Host matcht mit
    // ':association' jedes erste URL-Segment. Bleibt danach nichts übrig (also
    // bei einer Ein-Segment-URL wie /email-bestaetigen), gilt die Route als
    // getroffen und die Seite bleibt leer, weil nur der Host-Rahmen ohne
    // Kind-Route rendert. Konkrete Pfade gehören deshalb alle davor. Kürzel,
    // die es nicht als Spielbetrieb gibt, lässt der Host per canMatch an die
    // 404-Seite durch (association-host.guards.ts).
    path: '',
    loadChildren: () =>
      import('@floorball/public/association/host').then(
        (m) => m.PublicAssociationHostModule
      ),
    data: { preload: true },
  },
  {
    // MUSS als letzte Route stehen: '**' fängt alles, was keine Route davor
    // getroffen hat. Ohne sie warf jeder unbekannte Pfad ab drei Segmenten
    // NG04002 und hinterließ eine leere Seite (#455). Kürzere Pfade erreichen
    // sie, weil der Spielbetriebs-Host unbekannte Verbandskürzel und
    // Liga-Segmente ohne führende ID per canMatch ablehnt. Scheitert init.json,
    // nimmt der Host sie wie früher ab.
    // Das Prerendering nimmt sie nicht mit: Es rendert nur die Liste aus
    // prerender-routes.txt (discoverRoutes: false).
    path: '',
    loadChildren: () =>
      import('@floorball/public/not-found').then((m) => m.PublicNotFoundModule),
  },
];

@NgModule({
  imports: [
    RouterModule.forRoot(routes, {
      paramsInheritanceStrategy: 'always',
      scrollPositionRestoration: 'top',
      // Nur öffentliche Bereiche (data.preload=true) im Hintergrund vorladen –
      // die vielen, selten genutzten Admin-Module bleiben lazy und belasten den
      // initialen Start nicht mehr.
      preloadingStrategy: SelectivePreloadingStrategy,
    }),
  ],
  exports: [RouterModule],
})
export class AppRoutingModule {}
