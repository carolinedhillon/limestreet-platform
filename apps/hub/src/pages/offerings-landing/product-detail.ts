import { Component, computed, effect, input } from '@angular/core';
import { productKinds, products, productUrl, type ProductKind } from './products';

const labels: Record<ProductKind, { capabilities: string; benefits: string; outcomes: string; users: string; connects: string }> = {
  app: { capabilities: 'What it does', benefits: 'Key benefits', outcomes: 'Outcomes', users: 'Who uses it', connects: 'Connects to' },
  service: { capabilities: 'What we do', benefits: 'What you get', outcomes: 'Outcomes', users: 'Who it is for', connects: 'Platforms' },
};

@Component({
  selector: 'ls-product-detail',
  templateUrl: './product-detail.html',
  styleUrls: ['./offerings-landing.css', './product-detail.css'],
})
export class ProductDetail {
  readonly slug = input('');
  readonly kinds = productKinds;
  readonly labels = labels;
  readonly productUrl = productUrl;
  private readonly index = computed(() => products.findIndex(product => product.slug === this.slug()));
  readonly product = computed(() => products[this.index()]);
  readonly previous = computed(() => this.index() > 0 ? products[this.index() - 1] : undefined);
  readonly next = computed(() => this.index() >= 0 ? products[this.index() + 1] : undefined);

  constructor() {
    effect(() => {
      document.title = (this.product()?.title ?? 'Not found') + ' | Limestreet';
    });
  }
}
