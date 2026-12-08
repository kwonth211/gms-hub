// /population/: draws the numbers again from the worker's hourly snapshot when it is newer than the copy built into the page.
import { populationView } from './population-view.js';

const box = document.getElementById('pop-live');
if (box) {
  const api = document.body.dataset.priceApi;
  fetch(`${api}/population`).then((r) => (r.ok ? r.json() : null)).then((data) => {
    if (!data?.days?.length || !(data.at > (box.dataset.at || ''))) return;
    box.innerHTML = populationView(data, box.dataset.lang);
    box.dataset.at = data.at;
  }).catch(() => {});
}
