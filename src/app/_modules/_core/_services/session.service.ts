import { Injectable, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslocoService } from '@jsverse/transloco';

import { EmailChangeAnswer, LoginAnswer, User } from '@floorball/types';
import { environment } from 'src/environments/environment';
import { Observable, of, ReplaySubject, throwError, timer } from 'rxjs';
import {
  catchError,
  filter,
  map,
  startWith,
  switchMap,
  take,
  takeUntil,
} from 'rxjs/operators';
import { NotificationService } from './notification.service';
import { AppLanguage, DEFAULT_LANG } from '../_i18n/lang';
import { NavigationEnd, Router } from '@angular/router';

// Merker im sessionStorage: Dieser Tab wurde neu geladen, weil in einem
// anderen Tab das Konto gewechselt hat. sessionStorage, weil der Hinweis nur
// diesem einen Tab gilt.
const ACCOUNT_SWITCH_NOTICE_KEY = 'session_account_switched_in_other_tab';

@Injectable({
  providedIn: 'root',
})
export class SessionService implements OnDestroy {
  public currentUser: User | undefined;

  private currentUserSubject = new ReplaySubject<User | null>();

  public currentUser$: Observable<User | null> =
    this.currentUserSubject.asObservable();
  public isLoggedIn$: Observable<boolean> = this.currentUserSubject.pipe(
    startWith(false),
    map((user) => !!user)
  );

  //   private flightsSubject = new BehaviorSubject<Flight[]>([]);
  // public flights$ = flightsSubject.asObservable();

  constructor(
    private http: HttpClient,
    private _router: Router,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService
  ) {
    // Beim Server-Rendering (SSR/Prerender) existiert kein localStorage –
    // dann startet die App ohne persistierte Session.
    const stored_user = this._readStoredUser();

    // Unangemeldet gestartet (z. B. Spielsekretariat per Link): Dieser Tab lädt
    // bei Kontoänderungen in anderen Tabs nie neu, siehe _onStorageChange.
    this._startedAnonymous = !stored_user;

    if (stored_user) {
      const user: User = JSON.parse(stored_user);
      // currentUser wurde bisher nur von den Update-Methoden gesetzt und war
      // deshalb bei jedem frischen Seitenaufruf undefined – Components, die
      // synchron darauf zugreifen (z. B. „Mein Konto"), sahen leere Werte.
      this.currentUser = user;
      this.currentUserSubject.next(user);
      this._transloco.setActiveLang(user.language ?? DEFAULT_LANG);
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', this._storageListener);
      this._showAccountSwitchNoticeAfterReload();
    }
  }

  private _startedAnonymous = true;

  private readonly _storageListener = (event: StorageEvent) =>
    this._onStorageChange(event);

  ngOnDestroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', this._storageListener);
    }
  }

  // Alle Tabs eines Browsers teilen sich das Sitzungs-Cookie. Meldet sich in
  // Tab 2 ein anderes Konto an, zeigt Tab 1 weiter die Daten des ersten Kontos,
  // schreibt aber als das zweite (#865: zwei Schiri-Konten, beide
  // Korrekturanträge landeten bei einem). Der Browser meldet die Änderung am
  // localStorage nur den ANDEREN Tabs, also genau dem veralteten.
  private _onStorageChange(event: StorageEvent): void {
    // key null: localStorage.clear() in einem anderen Tab
    if (event.key !== 'user' && event.key !== null) return;

    const newUser = this._parseUser(event.newValue);
    const oldId = this.currentUser?.id;

    if (!newUser && oldId === undefined) return;

    // Unangemeldet gestartet: jede Änderung still übernehmen, auch eine spätere
    // Abmeldung oder einen weiteren Kontowechsel. Ein solcher Tab hat nie als
    // jemand anderes geschrieben, und ein Neuladen kostete etwa dem
    // Spielsekretariat per Link seine Eingaben.
    if (this._startedAnonymous && !newUser) {
      this.currentUser = undefined;
      this.currentUserSubject.next(null);
      return;
    }

    // Dasselbe Konto (z. B. Name oder Sprache in einem anderen Tab geändert)
    // oder ein unangemeldet gestarteter Tab: still übernehmen.
    if (newUser && (newUser.id === oldId || this._startedAnonymous)) {
      this.currentUser = newUser;
      this.currentUserSubject.next(newUser);
      // Sonst trüge der Tab die neue Sprache im Konto und zeigte die alte.
      if (
        newUser.language &&
        newUser.language !== this._transloco.getActiveLang()
      ) {
        this._transloco.setActiveLang(newUser.language);
      }
      return;
    }

    this._rememberAccountSwitch();
    this._reloadPage();
  }

  private _parseUser(value: string | null): User | null {
    if (!value) return null;

    try {
      return JSON.parse(value) as User;
    } catch {
      return null;
    }
  }

  private _rememberAccountSwitch(): void {
    try {
      sessionStorage.setItem(ACCOUNT_SWITCH_NOTICE_KEY, '1');
    } catch {
      // Ohne sessionStorage fehlt nur der Hinweis, das Neuladen gilt trotzdem.
    }
  }

  // Die Meldungsleiste abonniert erst beim Aufbau der Oberfläche. Deshalb den
  // Hinweis bis zur ersten abgeschlossenen Navigation zurückhalten.
  private _showAccountSwitchNoticeAfterReload(): void {
    let pending = false;
    try {
      pending = sessionStorage.getItem(ACCOUNT_SWITCH_NOTICE_KEY) === '1';
      sessionStorage.removeItem(ACCOUNT_SWITCH_NOTICE_KEY);
    } catch {
      return;
    }
    if (!pending) return;

    // Die Meldungsleiste steht erst, wenn init.json geantwortet hat (sie hängt
    // in app.component.html hinter isLoading$), und der NotificationService
    // puffert nicht. Deshalb nach der ersten Navigation warten, bis jemand
    // zuhört, höchstens 20 Sekunden lang.
    this._router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        take(1),
        switchMap(() => timer(0, 250)),
        filter(() => this._notificationService.hasListener()),
        take(1),
        takeUntil(timer(20_000))
      )
      .subscribe(() => {
        this._notificationService.warning(
          this._transloco.translate('session.accountSwitchedInOtherTab'),
          { autoClose: false }
        );
      });
  }

  // Eigene Methode, damit Specs das Neuladen abfangen können.
  protected _reloadPage(): void {
    window.location.reload();
  }

  public login(username: string, password: string) {
    const path = environment.apiURL + 'login.json';
    const data = {
      username: username,
      password: password,
    };
    return this.http.post<LoginAnswer>(path, data).pipe(
      map((loginAnswer) => {
        if (loginAnswer.success) {
          if (loginAnswer.user.permissions['login_blocked']) {
            this._notificationService.error(
              loginAnswer.user.login_blocked_message ??
                this._transloco.translate('session.loginBlocked'),
              {
                autoClose: false,
                keepAfterRouteChange: true,
              }
            );
            this.logout(false);
          } else {
            this._transloco.setActiveLang(
              loginAnswer.user.language ?? DEFAULT_LANG
            );
            this.currentUser = loginAnswer.user;
            this.currentUserSubject.next(loginAnswer.user);
            localStorage.setItem('user', JSON.stringify(loginAnswer.user));
            this._notificationService.success(
              this._transloco.translate('session.loginSuccess')
            );
          }
        }

        return loginAnswer;
      }),
      catchError((error) => {
        console.error(error);

        // Der ErrorInterceptor lässt 401 auf login.json bewusst unangetastet,
        // die Meldung kommt also von hier. Eine spezifische Server-Nachricht
        // (z. B. der Hinweis auf den Benutzernamen statt der E-Mail-Adresse
        // oder ein archiviertes Konto) hat Vorrang vor dem generischen Text.
        this._notificationService.error(
          error?.error?.message ||
            this._transloco.translate('session.loginFailed'),
          { autoClose: false, keepAfterRouteChange: false }
        );

        return of();
      })
    );
  }

  public logout(
    showotification = true,
    showError = false,
    message = '',
    redirect = false
  ) {
    this.currentUser = undefined;
    this.currentUserSubject.next(null);
    // logout() wird beim Prerender via ErrorInterceptor (401) ausgelöst, wo
    // kein localStorage existiert – dort gibt es keine persistierte Session.
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('user');
      }
    } catch {
      // Blockierter Speicher: Dort liegt auch nichts, was zu löschen wäre.
    }

    const path = environment.apiURL + 'logout.json';
    const data = {};
    this.http
      .post<LoginAnswer>(path, data)
      .pipe(take(1))
      .subscribe(() => {
        if (showotification) {
          this._notificationService.success(
            this._transloco.translate('session.logoutSuccess')
          );
        }

        if (showError) {
          this._notificationService.error(message, {
            autoClose: false,
            keepAfterRouteChange: true,
          });
        }

        if (redirect) {
          this._router.navigate(['/login']);
        }
      });
  }

  public lostPassword(username: string) {
    const path = environment.apiURL + 'lost_password.json';
    const data = {
      username: username,
    };
    return this.http.post<LoginAnswer>(path, data).pipe(
      map((loginAnswer) => {
        this._notificationService.success(
          this._transloco.translate('session.lostPasswordSent'),
          {
            autoClose: false,
            keepAfterRouteChange: true,
          }
        );

        return loginAnswer;
      }),
      catchError((error) => {
        console.error(error);

        // Spezifische Server-Nachricht bevorzugen (etwa der Hinweis, dass die
        // Anfrage den Benutzernamen braucht und nicht die E-Mail-Adresse).
        this._notificationService.error(
          error?.error?.message ||
            this._transloco.translate('session.lostPasswordError'),
          {
            autoClose: false,
            keepAfterRouteChange: false,
          }
        );

        return of();
      })
    );
  }

  /**
   * Fordert eine Erinnerung an den eigenen Benutzernamen an („Benutzername
   * vergessen"). Der Server antwortet bewusst immer mit success, auch bei
   * unbekannter Adresse, damit sich daraus nicht ablesen lässt, welche Adressen
   * hinterlegt sind – die Erfolgsmeldung im Component ist deshalb im Konjunktiv
   * formuliert und wird dort gezeigt, nicht hier. Fehler (422 bei ungültiger
   * Adresse) zeigt der ErrorInterceptor.
   */
  public forgotUsername(email: string) {
    const path = environment.apiURL + 'forgot_username.json';
    return this.http.post<{ success: boolean }>(path, { email });
  }

  public resetPassword(
    resetToken: string,
    password: string,
    password_confirmation: string
  ) {
    const path = environment.apiURL + 'reset_password.json';
    const data = {
      user: {
        password: password,
        password_confirmation: password_confirmation,
      },
      reset_token: resetToken,
    };
    return this.http.post<LoginAnswer>(path, data).pipe(
      map((loginAnswer) => {
        this._notificationService.success(
          this._transloco.translate('session.passwordSet'),
          {
            autoClose: true,
            keepAfterRouteChange: true,
          }
        );

        return loginAnswer;
      }),
      catchError((error) => {
        // Einen ungültigen oder abgelaufenen Link (404) erklärt die Seite
        // /neues-passwort selbst, samt Weg zu einem neuen Link.
        if (error?.status === 404) {
          return throwError(() => error);
        }

        console.error(error);

        this._notificationService.error(
          this._transloco.translate('session.passwordResetError'),
          {
            autoClose: false,
            keepAfterRouteChange: false,
          }
        );

        return of();
      })
    );
  }

  /**
   * Ändert den eigenen Vor- und Nachnamen (Self-Service unter „Mein Konto").
   * Der Benutzername ist bewusst nicht änderbar. Aktualisiert den gespeicherten
   * User aus der Server-Antwort, damit Kopfzeile und Menü sofort folgen.
   * Fehler behandelt das aufrufende Component.
   */
  public updateName(firstName: string, lastName: string) {
    const path = environment.apiURL + 'user/name.json';
    return this.http
      .patch<LoginAnswer>(path, { first_name: firstName, last_name: lastName })
      .pipe(
        map((answer) => {
          if (answer.success) {
            this.currentUser = answer.user;
            this.currentUserSubject.next(answer.user);
            localStorage.setItem('user', JSON.stringify(answer.user));
          }

          return answer;
        })
      );
  }

  /**
   * Setzt die Oberflächensprache des eingeloggten Users. Persistiert die Wahl
   * im Backend, aktualisiert den gecachten User und lädt anschließend die Seite
   * neu, damit auch der Angular-LOCALE_ID (date/number/currency-Pipes) folgt.
   */
  public setLanguage(lang: AppLanguage) {
    const path = environment.apiURL + 'user/language.json';
    return this.http.patch<LoginAnswer>(path, { language: lang }).pipe(
      map((answer) => {
        if (answer.success) {
          this.currentUserSubject.next(answer.user);
          localStorage.setItem('user', JSON.stringify(answer.user));
          this._transloco.setActiveLang(lang);
          window.location.reload();
        }

        return answer;
      })
    );
  }

  /**
   * Schaltet den Empfang informeller System-Mails an/aus (nur Teammanager).
   * Aktualisiert den gespeicherten User aus der Server-Antwort (kein Reload).
   */
  public updateMailPreferences(receiveInfoMails: boolean) {
    const path = environment.apiURL + 'user/mail-preferences.json';
    return this.http
      .patch<LoginAnswer>(path, { receive_info_mails: receiveInfoMails })
      .pipe(
        map((answer) => {
          if (answer.success) {
            this.currentUser = answer.user;
            this.currentUserSubject.next(answer.user);
            localStorage.setItem('user', JSON.stringify(answer.user));
          }

          return answer;
        })
      );
  }

  /**
   * Stößt die Änderung der eigenen E-Mail-Adresse an (Double-Opt-In): Die neue
   * Adresse wird erst aktiv, nachdem der per Mail verschickte Bestätigungslink
   * (24h gültig) geklickt wurde. Aktualisiert den gespeicherten User aus der
   * Server-Antwort (enthält pending_email). Fehler behandelt das aufrufende
   * Component. `email_in_use` in der Antwort ist ein Hinweis und kein Fehler:
   * Die Adresse darf mehrfach vergeben sein.
   */
  public requestEmailChange(currentPassword: string, email: string) {
    const path = environment.apiURL + 'user/email.json';
    return this.http
      .patch<EmailChangeAnswer>(path, {
        current_password: currentPassword,
        email,
      })
      .pipe(
        map((answer) => {
          if (answer.success) {
            this.currentUser = answer.user;
            this.currentUserSubject.next(answer.user);
            localStorage.setItem('user', JSON.stringify(answer.user));
          }

          return answer;
        })
      );
  }

  /**
   * Bestätigt eine E-Mail-Änderung mit dem Token aus dem Mail-Link
   * (öffentliche Seite /email-bestaetigen). Fehlerbehandlung im Component;
   * der ErrorInterceptor lässt diesen Endpoint bewusst unangetastet.
   */
  public confirmEmailChange(token: string) {
    const path = environment.apiURL + 'user/email/confirm.json';
    return this.http.post<{ success: boolean; email?: string }>(path, {
      token,
    });
  }

  /**
   * Ändert das eigene Passwort. Fehler (z. B. 422 bei falschem aktuellen
   * Passwort) werden vom aufrufenden Component behandelt – der ErrorInterceptor
   * verschluckt 422 still und reicht die Server-Nachricht als String durch.
   */
  public changePassword(
    currentPassword: string,
    password: string,
    passwordConfirmation: string
  ) {
    const path = environment.apiURL + 'user/password.json';
    return this.http.put<{ success: boolean; message?: string }>(path, {
      current_password: currentPassword,
      password: password,
      password_confirmation: passwordConfirmation,
    });
  }

  /**
   * Synchroner Zugriff auf den eingeloggten User aus dem persistierten
   * localStorage – dieselbe Quelle, aus der `currentUser$` beim Start gespeist
   * wird und aus der die Menü-Sichtbarkeit (`showItem`) ihre Permissions liest.
   * Wird von den Route-Guards genutzt, die synchron entscheiden müssen.
   */
  public get currentUserValue(): User | null {
    const stored = this._readStoredUser();

    return stored ? (JSON.parse(stored) as User) : null;
  }

  // Schon `typeof localStorage` wirft, wo der Browser Website-Daten blockiert
  // (Safari: SecurityError). Dann gilt der Besuch als unangemeldet, statt dass
  // der Dienst und mit ihm die ganze Seite nicht startet (SAISONMANAGER-3D).
  private _readStoredUser(): string | null {
    try {
      return typeof localStorage === 'undefined'
        ? null
        : localStorage.getItem('user');
    } catch {
      return null;
    }
  }

  public canLoadPage(page: string): boolean {
    return !!this.currentUserValue?.permissions?.[page];
  }
}
