// ==========================================
// 1. PRVKY STRÁNKY A POMOCNÉ FUNKCE
// ==========================================
let appStones = [];
let currentStone = null;
let previousPageId = 'map-wrapper';

const isMobileView = () => window.innerWidth <= 768;

const normalize = str => str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function createSlug(text) {
  return normalize(text || '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function isLocalhost() {
  return window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
}

function getStoneUrl(stone) {
  const slug = createSlug(stone.name);
  if (isLocalhost()) {
    return `${window.location.origin}/?kamen=${slug}`;
  }
  return `${window.location.origin}/kameny/${slug}`;
}

function getSlugFromUrl() {
  const pathMatch = window.location.pathname.match(/^\/kameny\/([^/]+)\/?$/);
  if (pathMatch) return decodeURIComponent(pathMatch[1]);

  const params = new URLSearchParams(window.location.search);
  return params.get('kamen');
}

const DOM = {
  // Mobilní karta (původní modál)
  backdrop: document.getElementById('detail-backdrop'),
  photo: document.getElementById('detail-photo'),
  name: document.getElementById('detail-name'),
  address: document.getElementById('detail-address'),
  mapyBtn: document.getElementById('detail-mapy-btn'),
  cardShareBtn: document.getElementById('card-share-btn'),
  bio: document.getElementById('detail-bio'),
  cleaned: document.getElementById('detail-cleaned'),
  link: document.getElementById('detail-link'),
  dateInput: document.getElementById('cleaning-date'),
  feedback: document.getElementById('cleaning-feedback'),

  // Počítačová samostatná stránka kamene
  pageGrid: document.getElementById('page-detail-grid'),
  pagePhotoWrap: document.getElementById('page-detail-photo-wrap'),
  pagePhoto: document.getElementById('page-detail-photo'),
  pageName: document.getElementById('page-detail-name'),
  pageAddress: document.getElementById('page-detail-address'),
  pageCleaned: document.getElementById('page-detail-cleaned'),
  pageCleanedSide: document.getElementById('page-detail-cleaned-side'),
  pageShowOnMapBtn: document.getElementById('page-detail-show-on-map'),
  pageMapyBtn: document.getElementById('page-detail-mapy-btn'),
  pageLink: document.getElementById('page-detail-link'),
  pageBio: document.getElementById('page-detail-bio'),
  pageBackBtn: document.getElementById('btn-detail-back'),
  pageShareBtn: document.getElementById('page-detail-share-btn'),
  pageDateInput: document.getElementById('page-cleaning-date'),
  pageFeedback: document.getElementById('page-cleaning-feedback'),

  // Ostatní ovládací prvky
  btnStav: document.getElementById('btn-stav'),
  mapContainer: document.getElementById('map'),
  hamburgerBtn: document.getElementById('hamburger-btn'),
  mobileMenu: document.getElementById('mobile-menu'),
  headerHamburgerBtn: document.getElementById('header-hamburger-btn'),
  btnSearchToggle: document.getElementById('btn-search-toggle'),
  searchBox: document.getElementById('search-box'),
  searchInput: document.getElementById('search-input'),
  searchSuggestions: document.getElementById('search-suggestions')
};

const todayIso = new Date().toISOString().split("T")[0];
if (DOM.dateInput) DOM.dateInput.max = todayIso;
if (DOM.pageDateInput) DOM.pageDateInput.max = todayIso;

// ==========================================
// 2. NAČÍTÁNÍ A UKLÁDÁNÍ DAT (AIRTABLE)
// ==========================================
async function loadSavedData() {
  try {
    const response = await fetch('/api/kameny');
    if (!response.ok) throw new Error('API nedostupné');
    appStones = await response.json();
  } catch (err) {
    console.warn('Načítám lokální zálohu z data.js:', err.message);
    if (typeof stolpersteine !== 'undefined') {
      appStones = stolpersteine;
    }
  }
  renderMarkers();
  populateAddressFilter();
  renderList();
  openStoneFromUrl();
}

async function saveData(id, dateIso) {
  try {
    const response = await fetch('/api/kameny', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, lastCleaned: dateIso })
    });
    if (!response.ok) throw new Error('Chyba ukládání');

    const stone = appStones.find((s) => s.id === id);
    if (stone) stone.lastCleaned = dateIso;
    renderMarkers();
    renderList();
  } catch (error) {
    alert('Chyba při ukládání data čištění.');
  }
}

// ==========================================
// 3. LOGIKA BAREV
// ==========================================
function formatCz(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${parseInt(d)}. ${parseInt(m)}. ${y}`;
}

const FRESH_MONTHS = 4;
const MEDIUM_MONTHS = 8;

function getCleaningStatus(dateStr) {
  if (!dateStr) return "needs-cleaning";
  const then = new Date(dateStr);
  const now = new Date();
  const months = (now.getFullYear() - then.getFullYear()) * 12 + (now.getMonth() - then.getMonth());

  if (months < FRESH_MONTHS) return "recently-cleaned";
  if (months < MEDIUM_MONTHS) return "medium";
  return "needs-cleaning";
}

function getCleaningText(dateStr) {
  const s = getCleaningStatus(dateStr);
  if (s === 'needs-cleaning') return 'Potřebuje očistit.';
  return `Naposledy čištěno ${formatCz(dateStr)}.`;
}

// ==========================================
// 4. MAPA A KONTROLY
// ==========================================
const map = L.map('map', { zoomControl: false }).setView([50.035, 15.775], 14);

L.control.zoom({ position: 'topleft' }).addTo(map);

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '© OpenStreetMap'
}).addTo(map);

const markersGroup = L.markerClusterGroup();
const cleaningGroup = L.layerGroup();

const CustomToolbar = L.Control.extend({
  options: { position: 'topleft' },
  onAdd: function () {
    const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control custom-leaflet-buttons');

    const btnLayers = L.DomUtil.create('a', '', container);
    btnLayers.href = '#';
    btnLayers.title = 'Přepnout barvu podkladu';
    btnLayers.innerHTML = '<i class="fas fa-layer-group"></i>';

    const btnLocate = L.DomUtil.create('a', '', container);
    btnLocate.href = '#';
    btnLocate.title = 'Moje poloha';
    btnLocate.innerHTML = '<i class="fas fa-crosshairs"></i>';

    L.DomEvent.disableClickPropagation(container);

    L.DomEvent.on(btnLayers, 'click', (e) => {
      L.DomEvent.stop(e);
      DOM.mapContainer.classList.toggle('grayscale-tiles');
    });

    L.DomEvent.on(btnLocate, 'click', (e) => {
      L.DomEvent.stop(e);
      map.locate({ setView: true, maxZoom: 16, enableHighAccuracy: true });
    });

    return container;
  }
});
map.addControl(new CustomToolbar());

// ==========================================
// 5. VYKRESLOVÁNÍ BODŮ NA MAPĚ
// ==========================================
function openMapPopup(stone) {
  const wrap = document.createElement('div');
  wrap.className = 'stone-popup-card';

  const title = document.createElement('h3');
  title.textContent = stone.name;
  wrap.appendChild(title);

  if (stone.address) {
    const addr = document.createElement('p');
    addr.className = 'stone-popup-address';
    addr.textContent = stone.address;
    wrap.appendChild(addr);
  }

  if (stone.photo) {
    const img = document.createElement('img');
    img.src = stone.photo;
    img.alt = stone.name;
    img.className = 'stone-popup-photo';
    wrap.appendChild(img);
  }

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'stone-popup-btn';
  btn.textContent = 'Zobrazit detail';
  btn.addEventListener('click', () => {
    map.closePopup();
    openDesktopPage(stone, true);
  });
  wrap.appendChild(btn);

  L.popup({ maxWidth: 300, className: 'custom-stone-popup' })
    .setLatLng([stone.lat, stone.lng])
    .setContent(wrap)
    .openOn(map);
}

function handleMarkerClick(stone) {
  if (isMobileView()) {
    openMobileCard(stone, true);
  } else {
    openMapPopup(stone);
  }
}

function renderMarkers() {
  const isCleaningMode = DOM.btnStav.classList.contains('active');

  if (map.hasLayer(markersGroup)) map.removeLayer(markersGroup);
  if (map.hasLayer(cleaningGroup)) map.removeLayer(cleaningGroup);

  markersGroup.clearLayers();
  cleaningGroup.clearLayers();

  if (isCleaningMode) {
    map.addLayer(cleaningGroup);
    const groupsByCoords = {};

    appStones.forEach(stone => {
      const key = `${stone.lat},${stone.lng}`;
      if (!groupsByCoords[key]) groupsByCoords[key] = [];
      groupsByCoords[key].push(stone);
    });

    Object.values(groupsByCoords).forEach(group => {
      const size = group.length;

      group.forEach((stone, index) => {
        let anchor = [7, 7];
        let lineHtml = '';

        if (size > 1) {
          const angle = index * (2 * Math.PI / size);
          const radius = 15 + (size * 1.5);
          const offsetX = Math.cos(angle) * radius;
          const offsetY = Math.sin(angle) * radius;
          anchor = [7 - offsetX, 7 - offsetY];

          const degrees = (angle * 180 / Math.PI) + 180;
          lineHtml = `<div style="position: absolute; top: 6.5px; left: 7px; width: ${radius}px; height: 1.5px; background: rgba(0,0,0,0.4); transform-origin: 0 50%; transform: rotate(${degrees}deg); z-index: 1;"></div>`;
        }

        const statusClass = getCleaningStatus(stone.lastCleaned);

        const iconHtml = `
          <div style="position: relative; width: 14px; height: 14px;">
            ${lineHtml}
            <div class="${statusClass}" style="position: relative; z-index: 2;"></div>
          </div>
        `;

        const icon = L.divIcon({
          className: '',
          html: iconHtml,
          iconSize: [14, 14],
          iconAnchor: anchor
        });

        L.marker([stone.lat, stone.lng], { icon })
          .addTo(cleaningGroup)
          .on('click', () => handleMarkerClick(stone));
      });

      if (size > 1) {
        const centerIcon = L.divIcon({
          className: '',
          html: '<div style="width: 6px; height: 6px; background: rgba(0,0,0,0.6); border-radius: 50%; position: absolute; top: 4px; left: 4px;"></div>',
          iconSize: [14, 14],
          iconAnchor: [7, 7]
        });
        L.marker([group[0].lat, group[0].lng], { icon: centerIcon, interactive: false }).addTo(cleaningGroup);
      }
    });

  } else {
    map.addLayer(markersGroup);

    appStones.forEach(stone => {
      const icon = L.divIcon({
        className: '', html: `<div class="stone-icon-default"></div>`, iconSize: [14, 14], iconAnchor: [7, 7]
      });
      L.marker([stone.lat, stone.lng], { icon })
        .addTo(markersGroup)
        .on('click', () => handleMarkerClick(stone));
    });
  }
}

DOM.btnStav.addEventListener('click', () => {
  DOM.btnStav.classList.toggle('active');
  renderMarkers();
});

// ==========================================
// 6. DETAIL KAMENE (MOBILNÍ KARTA + POČÍTAČOVÁ STRÁNKA)
// ==========================================
const navButtons = document.querySelectorAll('.nav-btn');
const pages = document.querySelectorAll('.page');

function showPage(targetId, updateUrl = true) {
  DOM.backdrop.classList.remove('active');

  navButtons.forEach(b => b.classList.remove('active'));
  document.querySelectorAll(`.nav-btn[data-target="${targetId}"]`).forEach(b => b.classList.add('active'));

  pages.forEach(p => p.classList.remove('active'));
  const targetEl = document.getElementById(targetId);
  if (targetEl) targetEl.classList.add('active');
  DOM.mobileMenu.classList.remove('open');

  if (targetId === 'map-wrapper') {
    document.body.classList.add('map-active');
    setTimeout(() => { map.invalidateSize(); }, 100);
  } else {
    document.body.classList.remove('map-active');
  }

  if (targetId !== 'page-detail') {
    document.title = 'Stolpersteine Mapa';
    if (updateUrl && getSlugFromUrl()) {
      window.history.pushState({ page: targetId }, '', '/');
    }
  }
}

// A) Otevření v původní kartě (mobil)
function openMobileCard(stone, pushUrl = true) {
  currentStone = stone;

  if (stone.photo) {
    DOM.photo.src = stone.photo;
    DOM.photo.style.display = 'block';
  } else {
    DOM.photo.src = '';
    DOM.photo.style.display = 'none';
  }

  DOM.name.textContent = stone.name;
  DOM.address.textContent = stone.address;
  DOM.mapyBtn.href = `https://mapy.com/zakladni?q=${stone.lat}N,${stone.lng}E`;
  DOM.bio.textContent = stone.bio || "Zde budou informace o osobě...";

  if (DOM.link) {
    if (stone.link && stone.link !== '#') {
      DOM.link.href = stone.link;
      DOM.link.style.display = 'inline-block';
    } else {
      DOM.link.style.display = 'none';
    }
  }

  DOM.cleaned.textContent = getCleaningText(stone.lastCleaned);
  DOM.dateInput.value = stone.lastCleaned || "";
  DOM.feedback.classList.add('hidden');
  DOM.backdrop.classList.add('active');

  document.title = `${stone.name} – Stolpersteine Pardubice`;
  if (pushUrl) {
    window.history.pushState({ slug: createSlug(stone.name) }, '', getStoneUrl(stone));
  }
}

function closeMobileCard(updateUrl = true) {
  DOM.backdrop.classList.remove('active');
  document.title = 'Stolpersteine Mapa';
  if (updateUrl && getSlugFromUrl()) {
    window.history.pushState({}, '', '/');
  }
}

// B) Otevření v samostatné stránce (počítač)
function openDesktopPage(stone, pushUrl = true) {
  const activePage = document.querySelector('.page.active');
  if (activePage && activePage.id !== 'page-detail') {
    previousPageId = activePage.id;
  }

  currentStone = stone;

  if (stone.photo) {
    DOM.pagePhoto.src = stone.photo;
    DOM.pagePhotoWrap.style.display = 'block';
    DOM.pageGrid.classList.remove('no-photo');
  } else {
    DOM.pagePhoto.src = '';
    DOM.pagePhotoWrap.style.display = 'none';
    DOM.pageGrid.classList.add('no-photo');
  }

  DOM.pageName.textContent = stone.name;
  DOM.pageAddress.textContent = stone.address || 'Neuvedeno';
  const cleanedText = getCleaningText(stone.lastCleaned);
  DOM.pageCleaned.textContent = cleanedText;
  DOM.pageCleanedSide.textContent = cleanedText;
  DOM.pageMapyBtn.href = `https://mapy.com/zakladni?q=${stone.lat}N,${stone.lng}E`;
  DOM.pageBio.textContent = stone.bio || "Zde budou doplněny podrobnější informace o osobě.";

  if (DOM.pageLink) {
    if (stone.link && stone.link !== '#') {
      DOM.pageLink.href = stone.link;
      DOM.pageLink.style.display = 'inline-flex';
    } else {
      DOM.pageLink.style.display = 'none';
    }
  }

  DOM.pageDateInput.value = stone.lastCleaned || "";
  DOM.pageFeedback.classList.add('hidden');

  showPage('page-detail', false);
  window.scrollTo(0, 0);
  document.title = `${stone.name} – Stolpersteine Pardubice`;

  if (pushUrl) {
    window.history.pushState({ slug: createSlug(stone.name) }, '', getStoneUrl(stone));
  }
}

// Rozhodne podle šířky obrazovky (mobil vs. počítač)
function openStone(stone, pushUrl = true) {
  if (isMobileView()) {
    openMobileCard(stone, pushUrl);
  } else {
    openDesktopPage(stone, pushUrl);
  }
}

function openStoneFromUrl() {
  const slug = getSlugFromUrl();
  if (!slug) return;

  const stone = appStones.find(
    (s) => createSlug(s.name) === slug || String(s.id) === slug
  );
  if (!stone) return;

  if (isMobileView()) {
    map.setView([stone.lat, stone.lng], 18);
    openMobileCard(stone, false);
  } else {
    openDesktopPage(stone, false);
  }
}

window.addEventListener('popstate', () => {
  const slug = getSlugFromUrl();
  if (slug) {
    openStoneFromUrl();
  } else {
    closeMobileCard(false);
    const activePage = document.querySelector('.page.active');
    if (activePage && activePage.id === 'page-detail') {
      showPage(previousPageId || 'map-wrapper', false);
    }
  }
});

// Tlačítka pro zavření / návrat / přechod na mapu
document.getElementById('close-detail').onclick = () => closeMobileCard(true);
DOM.backdrop.addEventListener('click', (e) => {
  if (e.target === DOM.backdrop) closeMobileCard(true);
});

if (DOM.pageBackBtn) {
  DOM.pageBackBtn.addEventListener('click', () => {
    showPage(previousPageId || 'map-wrapper', true);
  });
}

if (DOM.pageShowOnMapBtn) {
  DOM.pageShowOnMapBtn.addEventListener('click', () => {
    if (!currentStone) return;
    const targetStone = currentStone;
    showPage('map-wrapper', true);
    setTimeout(() => {
      map.invalidateSize();
      map.setView([targetStone.lat, targetStone.lng], 18);
      openMapPopup(targetStone);
    }, 150);
  });
}

// Sdílení odkazu (funguje na počítači i na mobilu)
async function copyCurrentStoneLink(btnEl, defaultHtml) {
  if (!currentStone) return;
  const shareUrl = getStoneUrl(currentStone);
  try {
    await navigator.clipboard.writeText(shareUrl);
  } catch {
    const temp = document.createElement('input');
    temp.value = shareUrl;
    document.body.appendChild(temp);
    temp.select();
    document.execCommand('copy');
    document.body.removeChild(temp);
  }

  btnEl.innerHTML = '<i class="fas fa-check"></i> Zkopírováno';
  btnEl.classList.add('copied');
  setTimeout(() => {
    btnEl.innerHTML = defaultHtml;
    btnEl.classList.remove('copied');
  }, 2500);
}

if (DOM.pageShareBtn) {
  DOM.pageShareBtn.addEventListener('click', () =>
    copyCurrentStoneLink(DOM.pageShareBtn, '<i class="fas fa-share-alt"></i> Sdílet odkaz')
  );
}

if (DOM.cardShareBtn) {
  DOM.cardShareBtn.addEventListener('click', () =>
    copyCurrentStoneLink(DOM.cardShareBtn, '<i class="fas fa-share-alt"></i> Sdílet')
  );
}

// Uložení data čištění (z mobilní karty i z počítačové stránky)
function handleCleaningSubmit(e, dateInputEl, feedbackEl) {
  e.preventDefault();
  if (!currentStone || !dateInputEl.value) return;
  saveData(currentStone.id, dateInputEl.value);

  const text = `Naposledy čištěno ${formatCz(dateInputEl.value)}.`;
  DOM.cleaned.textContent = text;
  DOM.pageCleaned.textContent = text;
  DOM.pageCleanedSide.textContent = text;

  feedbackEl.textContent = 'Uloženo.';
  feedbackEl.style.color = '#27ae60';
  feedbackEl.classList.remove('hidden');
  setTimeout(() => feedbackEl.classList.add('hidden'), 2500);
}

document.getElementById('cleaning-form').onsubmit = (e) =>
  handleCleaningSubmit(e, DOM.dateInput, DOM.feedback);

document.getElementById('page-cleaning-form').onsubmit = (e) =>
  handleCleaningSubmit(e, DOM.pageDateInput, DOM.pageFeedback);

let userLocationMarker = null;
map.on('locationfound', (e) => {
  if (userLocationMarker) userLocationMarker.setLatLng(e.latlng);
  else userLocationMarker = L.circleMarker(e.latlng, { color: '#3498db', fillColor: '#3498db', fillOpacity: 1, radius: 8, weight: 3 }).addTo(map);
});

// ==========================================
// 7. VYHLEDÁVÁNÍ NA MAPĚ (LUPA)
// ==========================================
DOM.btnSearchToggle.addEventListener('click', () => {
  DOM.searchBox.classList.toggle('active');
  DOM.btnSearchToggle.classList.toggle('active');
  if (DOM.searchBox.classList.contains('active')) {
    DOM.searchInput.focus();
  } else {
    DOM.searchSuggestions.classList.add('hidden');
    DOM.searchInput.value = '';
  }
});

DOM.searchInput.addEventListener('input', (e) => {
  const query = normalize(e.target.value);
  DOM.searchSuggestions.innerHTML = '';

  if (query.length < 2) {
    DOM.searchSuggestions.classList.add('hidden');
    return;
  }

  const matches = appStones.filter(stone => normalize(stone.name).includes(query));

  if (matches.length > 0) {
    DOM.searchSuggestions.classList.remove('hidden');
    matches.forEach(stone => {
      const li = document.createElement('li');
      li.textContent = stone.name;

      li.addEventListener('click', () => {
        DOM.searchInput.value = '';
        DOM.searchBox.classList.remove('active');
        DOM.btnSearchToggle.classList.remove('active');
        DOM.searchSuggestions.classList.add('hidden');

        map.flyTo([stone.lat, stone.lng], 18, { duration: 1.2 });
        setTimeout(() => { handleMarkerClick(stone); }, 700);
      });

      DOM.searchSuggestions.appendChild(li);
    });
  } else {
    DOM.searchSuggestions.classList.add('hidden');
  }
});

// ==========================================
// 8. PŘEPÍNÁNÍ ZÁLOŽEK A MOBILNÍ MENU
// ==========================================
if (DOM.hamburgerBtn) {
  DOM.hamburgerBtn.addEventListener('click', () => DOM.mobileMenu.classList.toggle('open'));
}
if (DOM.headerHamburgerBtn) {
  DOM.headerHamburgerBtn.addEventListener('click', () => DOM.mobileMenu.classList.toggle('open'));
}

map.on('click', () => DOM.mobileMenu.classList.remove('open'));
['page-uvod', 'page-seznam', 'page-detail'].forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('click', () => DOM.mobileMenu.classList.remove('open'));
});

navButtons.forEach(btn => {
  btn.addEventListener('click', (e) => {
    const targetId = btn.getAttribute('data-target');
    if (!targetId) return;
    e.preventDefault();
    showPage(targetId, true);
    if (targetId === 'page-seznam') {
      populateAddressFilter();
      renderList();
    }
  });
});

// ==========================================
// 9. SEZNAM KAMENŮ A FILTROVÁNÍ
// ==========================================
const LIST_DOM = {
  container: document.getElementById('stones-list'),
  count: document.getElementById('list-count'),
  btnOpen: document.getElementById('btn-open-filter'),
  backdrop: document.getElementById('filter-backdrop'),
  btnReset: document.getElementById('btn-filter-reset'),
  btnApply: document.getElementById('btn-filter-apply'),
  inputName: document.getElementById('filter-name'),
  selectAddress: document.getElementById('filter-address'),
  selectStatus: document.getElementById('filter-status')
};

const activeFilters = {
  name: '',
  address: '',
  status: ''
};

function populateAddressFilter() {
  if (!LIST_DOM.selectAddress) return;
  const currentVal = LIST_DOM.selectAddress.value;
  const addresses = [...new Set(appStones.map(s => s.address).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'cs')
  );

  LIST_DOM.selectAddress.innerHTML = '<option value="">Všechny adresy</option>';
  addresses.forEach(addr => {
    const opt = document.createElement('option');
    opt.value = addr;
    opt.textContent = addr;
    LIST_DOM.selectAddress.appendChild(opt);
  });
  LIST_DOM.selectAddress.value = currentVal;
}

function renderList() {
  if (!LIST_DOM.container) return;

  const query = normalize(activeFilters.name);
  const filtered = appStones
    .filter(stone => {
      if (query && !normalize(stone.name).includes(query)) return false;
      if (activeFilters.address && stone.address !== activeFilters.address) return false;
      if (activeFilters.status && getCleaningStatus(stone.lastCleaned) !== activeFilters.status) return false;
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'cs'));

  LIST_DOM.count.textContent = `Nalezeno ${filtered.length} z ${appStones.length} kamenů`;

  const hasFilter = Boolean(activeFilters.name || activeFilters.address || activeFilters.status);
  LIST_DOM.btnOpen.classList.toggle('has-filter', hasFilter);

  LIST_DOM.container.innerHTML = '';

  if (filtered.length === 0) {
    LIST_DOM.container.innerHTML = '<div class="stone-list-empty">Žádný kámen neodpovídá zvolenému filtru.</div>';
    return;
  }

  filtered.forEach(stone => {
    const item = document.createElement('div');
    item.className = 'stone-list-item';
    const statusClass = getCleaningStatus(stone.lastCleaned);

    item.innerHTML = `
      <div class="stone-list-info">
        <h4>${stone.name}</h4>
        <p>${stone.address}</p>
      </div>
      <div class="${statusClass}" title="Stav čištění"></div>
    `;

    item.addEventListener('click', () => openStone(stone, true));
    LIST_DOM.container.appendChild(item);
  });
}

if (LIST_DOM.btnOpen) {
  LIST_DOM.btnOpen.addEventListener('click', () => {
    populateAddressFilter();
    LIST_DOM.inputName.value = activeFilters.name;
    LIST_DOM.selectAddress.value = activeFilters.address;
    LIST_DOM.selectStatus.value = activeFilters.status;
    LIST_DOM.backdrop.classList.add('active');
  });

  LIST_DOM.backdrop.addEventListener('click', (e) => {
    if (e.target === LIST_DOM.backdrop) LIST_DOM.backdrop.classList.remove('active');
  });

  LIST_DOM.btnApply.addEventListener('click', () => {
    activeFilters.name = LIST_DOM.inputName.value.trim();
    activeFilters.address = LIST_DOM.selectAddress.value;
    activeFilters.status = LIST_DOM.selectStatus.value;
    LIST_DOM.backdrop.classList.remove('active');
    renderList();
  });

  LIST_DOM.btnReset.addEventListener('click', () => {
    LIST_DOM.inputName.value = '';
    LIST_DOM.selectAddress.value = '';
    LIST_DOM.selectStatus.value = '';
    activeFilters.name = '';
    activeFilters.address = '';
    activeFilters.status = '';
    renderList();
  });
}

// Start aplikace
loadSavedData();

// ==========================================
// 10. PRŮVODCE ČIŠTĚNÍM (SLIDER KROK ZA KROKEM)
// ==========================================
(function initCleaningSlider() {
  const slides = document.querySelectorAll('#page-cisteni .cisteni-slide');
  const dotsWrap = document.getElementById('cisteni-dots');
  const prevBtn = document.getElementById('cisteni-prev');
  const nextBtn = document.getElementById('cisteni-next');
  const viewport = document.getElementById('cisteni-viewport');

  // Zavírání mobilního menu při kliknutí na stránky Adopce a Čištění
  ['page-adopce', 'page-cisteni'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', () => DOM.mobileMenu.classList.remove('open'));
  });

  if (!slides.length || !dotsWrap) return;

  let currentIndex = 0;

  // Vytvoření teček podle počtu kroků
  dotsWrap.innerHTML = '';
  slides.forEach((_, idx) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'cisteni-dot' + (idx === 0 ? ' active' : '');
    dot.setAttribute('aria-label', `Krok ${idx + 1}`);
    dot.addEventListener('click', () => goToSlide(idx));
    dotsWrap.appendChild(dot);
  });

  const dots = dotsWrap.querySelectorAll('.cisteni-dot');

  function goToSlide(index) {
    currentIndex = (index + slides.length) % slides.length;
    slides.forEach((s, i) => s.classList.toggle('active', i === currentIndex));
    dots.forEach((d, i) => d.classList.toggle('active', i === currentIndex));
  }

  if (prevBtn) prevBtn.addEventListener('click', () => goToSlide(currentIndex - 1));
  if (nextBtn) nextBtn.addEventListener('click', () => goToSlide(currentIndex + 1));

  // Posouvání prstem na mobilu
  let touchStartX = 0;
  if (viewport) {
    viewport.addEventListener('touchstart', (e) => {
      touchStartX = e.changedTouches[0].screenX;
    }, { passive: true });

    viewport.addEventListener('touchend', (e) => {
      const diff = e.changedTouches[0].screenX - touchStartX;
      if (Math.abs(diff) > 45) {
        goToSlide(diff < 0 ? currentIndex + 1 : currentIndex - 1);
      }
    }, { passive: true });
  }
})();