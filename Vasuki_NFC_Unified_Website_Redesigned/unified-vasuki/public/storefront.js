const searchForm = document.querySelector('.search');
const searchInput = document.querySelector('#product-search');
const filters = [...document.querySelectorAll('[data-category]')];
const sort = document.querySelector('#sort-products');
const grid = document.querySelector('#product-grid');
const products = [...grid.querySelectorAll('.product')];
const emptyResults = document.querySelector('#empty-results');
const resultStatus = document.querySelector('#result-status');
let category = 'all';

function renderCatalogue() {
  const words = searchInput.value.trim().toLocaleLowerCase('en-IN').split(/\s+/).filter(Boolean);
  const ordered = [...products];
  const priceOrder = sort.value === 'price-asc' ? 1 : -1;

  if (sort.value !== 'featured') {
    ordered.sort((first, second) => priceOrder * (Number(first.dataset.price) - Number(second.dataset.price)));
  }

  let matches = 0;
  for (const product of ordered) {
    const title = product.querySelector('h3').textContent;
    const description = product.querySelector('p').textContent;
    const searchable = (title + ' ' + description).toLocaleLowerCase('en-IN');
    const categoryMatches = category === 'all' || product.dataset.group === category;
    product.hidden = !categoryMatches || !words.every(word => searchable.includes(word));
    if (!product.hidden) matches += 1;
    grid.append(product);
  }

  emptyResults.hidden = matches > 0;
  resultStatus.textContent = matches === 1 ? '1 product found' : matches + ' products found';
}

function selectCategory(value) {
  category = value;
  for (const filter of filters) {
    filter.setAttribute('aria-pressed', String(filter.dataset.category === category));
  }
  renderCatalogue();
}

for (const filter of filters) {
  filter.addEventListener('click', () => selectCategory(filter.dataset.category));
}

for (const link of document.querySelectorAll('[data-filter-link]')) {
  link.addEventListener('click', () => {
    searchInput.value = '';
    selectCategory(link.dataset.filterLink);
  });
}

searchForm.addEventListener('submit', event => {
  event.preventDefault();
  renderCatalogue();
  document.querySelector('#catalogue').scrollIntoView({ block: 'start' });
});
searchInput.addEventListener('search', renderCatalogue);
sort.addEventListener('change', renderCatalogue);

document.querySelector('#reset-search').addEventListener('click', () => {
  searchInput.value = '';
  selectCategory('all');
  searchInput.focus();
});

const dialog = document.querySelector('#product-dialog');
let activeProductButton;
grid.addEventListener('click', event => {
  const button = event.target.closest('.product-details');
  if (!button || dialog.open) return;
  activeProductButton = button;
  const product = button.closest('.product');
  const photo = product.querySelector('img');
  const title = product.querySelector('h3').textContent;
  const detailImage = dialog.querySelector('#detail-image');

  dialog.querySelector('#detail-title').textContent = title;
  dialog.querySelector('#detail-description').textContent = product.querySelector('p').textContent;
  dialog.querySelector('#detail-price').textContent = product.querySelector('.price').textContent;
  detailImage.src = photo.getAttribute('src');
  detailImage.alt = photo.alt;
  dialog.showModal();
});
dialog.addEventListener('close', () => activeProductButton?.focus());

const themeToggle = document.querySelector('#theme-toggle');
const preferredTheme = window.matchMedia('(prefers-color-scheme: dark)');

function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('#brand-image').src = dark ? 'assets/v-link-dark.png' : 'assets/v-link.png';
  themeToggle.setAttribute('aria-pressed', String(dark));
  themeToggle.textContent = dark ? 'Light mode' : 'Dark mode';
}

setTheme(preferredTheme.matches);
themeToggle.addEventListener('click', () => setTheme(document.documentElement.dataset.theme !== 'dark'));
