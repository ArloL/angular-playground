export interface Category {
  /** Stored in the records: never rename one. */
  readonly key: string;
  readonly icon: string;
  readonly label: string;
}

export const OTHER_CATEGORY: Category = {
  key: 'other',
  icon: 'fa-ellipsis',
  label: 'Other',
};

export const CATEGORIES: readonly Category[] = [
  { key: 'groceries', icon: 'fa-cart-shopping', label: 'Groceries' },
  { key: 'dining', icon: 'fa-utensils', label: 'Dining' },
  { key: 'bakery', icon: 'fa-bread-slice', label: 'Bakery' },
  { key: 'toiletries', icon: 'fa-pump-soap', label: 'Toiletries' },
  { key: 'laundry', icon: 'fa-soap', label: 'Laundry' },
  { key: 'home', icon: 'fa-house', label: 'Home' },
  { key: 'furniture', icon: 'fa-chair', label: 'Furniture' },
  { key: 'transit', icon: 'fa-train', label: 'Transit' },
  { key: 'car', icon: 'fa-car', label: 'Car' },
  { key: 'activities', icon: 'fa-ticket', label: 'Activities' },
  { key: 'accommodation', icon: 'fa-hotel', label: 'Accommodation' },
  OTHER_CATEGORY,
];

export function categoryOf(key: string): Category {
  return CATEGORIES.find((category) => category.key === key) ?? OTHER_CATEGORY;
}
