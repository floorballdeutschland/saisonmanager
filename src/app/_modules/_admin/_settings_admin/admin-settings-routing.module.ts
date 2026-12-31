import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import * as Views from './views';

const routes: Routes = [
  {
    path: 'verwaltung/saison',
    pathMatch: 'full',
    component: Views.SeasonAdminComponent,
    data: { scrollTop: true },
  },
  {
    path: 'verwaltung/fristen',
    pathMatch: 'full',
    component: Views.DeadlineAdminComponent,
    data: { scrollTop: true },
  },
  {
    path: 'verwaltung/altersklassen',
    pathMatch: 'full',
    component: Views.AgeClassAdminComponent,
    data: { scrollTop: true },
  },
  {
    path: 'verwaltung/erst-zweitlizenz',
    pathMatch: 'full',
    component: Views.GfRequestSettingsComponent,
    data: { scrollTop: true },
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class AdminSettingsRoutingModule {}
