import { Component, input } from '@angular/core';
import { Article } from './article';

@Component({
  selector: 'ls-article-studio',
  imports: [Article],
  template: '<ls-article [slug]="slug()" [builder]="true" />',
})
export class ArticleStudio {
  readonly slug = input<string | null | undefined>(null);
}
