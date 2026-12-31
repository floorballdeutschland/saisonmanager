import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import * as Views from './views';

const routes: Routes = [
  {
    path: 'verwaltung/zweitlizenz-antraege',
    pathMatch: 'full',
    component: Views.GfRequestListComponent,
    data: { scrollTop: true },
  },
  {
    // Druckansicht des Formulars (api#1087); wer sie sieht, prüft die API.
    path: 'verwaltung/zweitlizenz-antraege/:id/formular',
    pathMatch: 'full',
    component: Views.GfConsentPrintComponent,
    data: { scrollTop: true },
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class AdminGfRequestRoutingModule {}
