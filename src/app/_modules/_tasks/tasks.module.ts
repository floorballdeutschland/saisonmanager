import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';
import { TRANSLOCO_SCOPE } from '@jsverse/transloco';
import { UikitCommonModule } from '@floorball/uikit/common';
import { TasksRoutingModule } from './tasks-routing.module';
import * as Views from './views';

/** „Meine Aufgaben“: offene Vorgänge des Kontos, Startseite nach dem Login. */
@NgModule({
  imports: [CommonModule, RouterModule, TasksRoutingModule, UikitCommonModule],
  declarations: [Views.TaskListComponent],
  providers: [
    {
      provide: TRANSLOCO_SCOPE,
      useValue: { scope: 'tasks', alias: 'tasks' },
      multi: true,
    },
  ],
})
export class TasksModule {}
