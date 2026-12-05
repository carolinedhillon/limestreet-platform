import { Component } from '@angular/core';
import { PageHeading } from '../../page-heading';
import { milestones, nextSteps, releaseGates } from './roadmap';

@Component({
  selector: 'ls-progress-page',
  host: { class: 'hub-page' },
  imports: [PageHeading],
  templateUrl: './progress.html',
})
export class ProgressPage {
  readonly milestones = milestones;
  readonly nextSteps = nextSteps;
  readonly releaseGates = releaseGates;
}
