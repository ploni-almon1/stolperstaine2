// ==========================================
// 1. PRVKY STRÁNKY A POMOCNÉ FUNKCE
// ==========================================
let appStones = [];
let appCleaningPhotos = {};
let appIntroPhoto = '';
let currentStone = null;
let previousPageId = 'map-wrapper';
let mapMode = 'default'; // 'default' | 'cleaning' | 'adoption'

const APP_CONFIG = {
  adoptionEnabled: true,
  cleaningEnabled: true
};

const appFeatures = {
  adoption: APP_CONFIG.adoptionEnabled,
  cleaning: APP_CONFIG.cleaningEnabled
};

const mapFilters = {
  address: '',
  years: new Set()
};

const ADOPTION_FORM_BASE = 'https://docs.google.com/forms/d/e/1FAIpQLScLT2iLtJb0NHlcF292ncmFU6wpdhkX5KmfTBtTD81yV9fMKQ/viewform';
const ADOPTION_FORM_NAME_ENTRY = 'entry.600589575';

const THIN_SHARE_ICON_HTML = `
  <svg class="thin-share-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="18" cy="5" r="2.5"></circle>
    <circle cx="6" cy="12" r="2.5"></circle>
    <circle cx="18" cy="19" r="2.5"></circle>
    <line x1="8.2" y1="10.8" x2="15.8" y2="6.2"></line>
    <line x1="8.2" y1="13.2" x2="15.8" y2="17.8"></line>
  </svg>
`;

const isMobileView = () => window.innerWidth <= 768;

const normalize = str => str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function createSlug(text) {
  return normalize(text || '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Vyextrahuje příjmení pro české řazení (ignoruje "(roz. ...)", "ml.", "st.")
function getSurname(fullName) {
  if (!fullName) return '';
  const cleaned = fullName
    .replace(/\([^)]*\)/g, '')
    .replace(/,?\s*roz\..*$/i, '')
    .replace(/\s+(ml\.|st\.)$/i, '')
    .trim();

  const parts = cleaned.split(/\s+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : fullName.trim();
}

function compareBySurname(a, b) {
  const surnameDiff = getSurname(a.name).localeCompare(getSurname(b.name), 'cs');
  if (surnameDiff !== 0) return surnameDiff;
  return a.name.localeCompare(b.name, 'cs');
}

// Přehodí jméno do tvaru "Příjmení Jméno" (závorky "(roz. ...)" i "ml./st." nechá na konci)
function formatNameSurnameFirst(fullName) {
  if (!fullName) return '';
  let main = fullName.trim();
  let suffix = '';

  const parenMatch = main.match(/(\s*\([^)]*\)\s*)$/);
  if (parenMatch) {
    suffix = ' ' + parenMatch[1].trim();
    main = main.slice(0, parenMatch.index).trim();
  } else {
    const rozMatch = main.match(/(,?\s*roz\..*)$/i);
    if (rozMatch) {
      suffix = rozMatch[1].startsWith(',') ? rozMatch[1] : ' ' + rozMatch[1].trim();
      main = main.slice(0, rozMatch.index).trim();
    }
  }

  const genMatch = main.match(/\s+(ml\.|st\.)$/i);
  if (genMatch) {
    suffix = ' ' + genMatch[1] + suffix;
    main = main.slice(0, genMatch.index).trim();
  }

  const parts = main.split(/\s+/).filter(Boolean);
  if (parts.length < 2) return fullName.trim();

  const surname = parts.pop();
  const givenNames = parts.join(' ');
  return `${surname} ${givenNames}${suffix}`;
}

// Pokud je v textu "(roz. ...)", dá celý výraz "(roz. ...)" na druhý řádek pohromadě,
// aby nedocházelo k roztržení na tři řádky.
function setFormattedName(el, fullName) {
  if (!el) return;
  const text = (fullName || '').trim();
  el.textContent = '';

  const rozMatch = text.match(/^(.+?)\s+(\(?roz\.[^)]*\)?)$/i);
  if (rozMatch) {
    el.appendChild(document.createTextNode(rozMatch[1].trim()));
    const sub = document.createElement('span');
    sub.className = 'name-second-line';
    sub.textContent = rozMatch[2].trim().replace(/\s+/g, '\u00A0');
    el.appendChild(sub);
    return;
  }

  el.textContent = text;
}

// Hledání funguje podle křestního jména, příjmení i rodného jména v libovolném pořadí
function matchesStoneName(stone, query) {
  if (!query) return true;
  const haystack = normalize(stone.name);
  const words = query.replace(/[,()]/g, ' ').split(/\s+/).filter(Boolean);
  return words.every(word => haystack.includes(word));
}

function getUniqueAddresses() {
  return [...new Set(appStones.map(s => s.address).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'cs')
  );
}

function hideAddressSuggestions(listEl) {
  if (!listEl) return;
  listEl.classList.add('hidden');
  listEl.innerHTML = '';
}

function renderAddressSuggestions({ query, inputEl, listEl, onSelect }) {
  if (!listEl) return;
  const q = normalize((query || '').trim());
  listEl.innerHTML = '';

  if (q.length < 1) {
    listEl.classList.add('hidden');
    return;
  }

  const words = q.split(/\s+/).filter(Boolean);
  const matches = getUniqueAddresses().filter(addr => {
    const normAddr = normalize(addr);
    return words.every(w => normAddr.includes(w));
  });

  if (matches.length === 0) {
    listEl.classList.add('hidden');
    return;
  }

  matches.forEach(addr => {
    const li = document.createElement('li');
    li.textContent = addr;
    li.addEventListener('click', () => {
      onSelect(addr);
      hideAddressSuggestions(listEl);
      if (inputEl) inputEl.value = '';
    });
    listEl.appendChild(li);
  });

  listEl.classList.remove('hidden');
}

// Převede odkaz z prohlížeče galerie na Wikimedia Commons na přímý náhled obrázku
function normalizeWikimediaUrl(url) {
  const mediaHashMatch = url.match(/#\/media\/(?:File|Soubor):([^&#?]+)/i);
  if (mediaHashMatch) {
    const fileName = decodeURIComponent(mediaHashMatch[1]);
    return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(fileName)}?width=800`;
  }

  const wikiFileMatch = url.match(/\/wiki\/(?:File|Soubor):([^&#?]+)/i);
  if (wikiFileMatch) {
    const fileName = decodeURIComponent(wikiFileMatch[1]);
    return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(fileName)}?width=800`;
  }

  return url;
}

// Vrátí první použitelný zdroj fotky ze záznamu kamene (nahraná fotka nebo OdkazFotky)
function getStonePhotoSource(stone) {
  if (!stone || typeof stone !== 'object') return '';
  const candidates = [
    stone.photo,
    stone.img,
    stone.image,
    stone.fotka,
    stone.OdkazFotky,
    stone.odkazFotky,
    stone.odkaz_fotky,
    stone['Odkaz na fotku'],
    stone.photoUrl,
    stone.photo_url
  ];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      const firstItem = candidate[0];
      if (typeof firstItem === 'string' && firstItem.trim()) return firstItem.trim();
      if (firstItem && typeof firstItem.url === 'string' && firstItem.url.trim()) {
        return firstItem.url.trim();
      }
    } else if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }

  return '';
}

// Zajistí funkční cestu k fotce i na podstránkách /kameny/...
function resolvePhotoUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const url = rawUrl.trim();
  if (!url) return '';

  if (/^(https?:\/\/)/i.test(url)) {
    return normalizeWikimediaUrl(url);
  }

  if (/^(data:|blob:|\/)/i.test(url)) return url;
  if (window.location.protocol === 'file:') return url;
  return `/${url.replace(/^\.\//, '')}`;
}

// Doplní https:// k externímu odkazu (např. holocaust.cz), pokud chybí
function resolveExternalUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const url = rawUrl.trim();
  if (!url || url === '#') return '';
  if (/^https?:\/\//i.test(url)) return url;
  return `https://${url}`;
}

function getAdoptionFormUrl(stone) {
  if (!stone || !stone.name) return `${ADOPTION_FORM_BASE}?usp=header`;
  const params = new URLSearchParams({
    usp: 'pp_url',
    [ADOPTION_FORM_NAME_ENTRY]: stone.name
  });
  return `${ADOPTION_FORM_BASE}?${params.toString()}`;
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

// Nahradí mezeru za jednoznakovými předložkami a spojkami (v, s, k, z, o, u, a, i)
// pevnou mezerou, aby nezůstávaly viset na konci řádku.
function fixCzechOrphansInElement(rootEl) {
  if (!rootEl) return;

  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const parentTag = node.parentElement ? node.parentElement.tagName : '';
      if (['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CODE', 'PRE'].includes(parentTag)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  const orphanRegex = /(^|[\s\u00A0(„"'])([vskzouaiVSKZOUAI])\s+/g;
  const textNodes = [];
  let currentNode;
  while ((currentNode = walker.nextNode())) {
    textNodes.push(currentNode);
  }

  textNodes.forEach((node) => {
    node.nodeValue = node.nodeValue.replace(orphanRegex, '$1$2\u00A0');
  });
}

const DOM = {
  // Úvodní fotka z Airtable
  uvodPhotoWrap: document.getElementById('uvod-photo-wrap'),
  uvodPhoto: document.getElementById('uvod-photo'),

  // Mobilní karta (původní modál)
  backdrop: document.getElementById('detail-backdrop'),
  imageContainer: document.querySelector('#detail-backdrop .image-container'),
  photo: document.getElementById('detail-photo'),
  name: document.getElementById('detail-name'),
  address: document.getElementById('detail-address'),
  mapyBtn: document.getElementById('detail-mapy-btn'),
  adoptCardBtn: document.getElementById('detail-adopt-btn'),
  adoptedCardNote: document.getElementById('detail-adopted-note'),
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
  pageAdoption: document.getElementById('page-detail-adoption'),
  pageAdoptBtn: document.getElementById('page-detail-adopt-btn'),
  pageCleanedSide: document.getElementById('page-detail-cleaned-side'),
  pageShowOnMapBtn: document.getElementById('page-detail-show-on-map'),
  pageMapyBtn: document.getElementById('page-detail-mapy-btn'),
  pageLink: document.getElementById('page-detail-link'),
  pageBio: document.getElementById('page-detail-bio'),
  pageBackBtn: document.getElementById('btn-detail-back'),
  pageDateInput: document.getElementById('page-cleaning-date'),
  pageFeedback: document.getElementById('page-cleaning-feedback'),

  // Ovládání filtru na mapě
  stavDropdown: document.getElementById('stav-dropdown'),
  btnStav: document.getElementById('btn-stav'),
  btnStavLabel: document.getElementById('btn-stav-label'),
  stavMenu: document.getElementById('stav-menu'),
  stavOptions: document.querySelectorAll('.stav-option'),
  inputMapAddress: document.getElementById('map-filter-address-search'),
  mapAddressSuggestions: document.getElementById('map-filter-address-suggestions'),
  selectMapAddress: document.getElementById('map-filter-address'),
  mapFilterYears: document.getElementById('map-filter-years'),
  btnMapFilterReset: document.getElementById('btn-map-filter-reset'),

  // Ostatní ovládací prvky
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
function applyDynamicPhotos() {
  if (DOM.uvodPhotoWrap && DOM.uvodPhoto) {
    const introUrl = resolvePhotoUrl(appIntroPhoto);
    if (introUrl) {
      DOM.uvodPhoto.src = introUrl;
      DOM.uvodPhotoWrap.classList.remove('hidden');
      DOM.uvodPhoto.onerror = () => {
        DOM.uvodPhotoWrap.classList.add('hidden');
      };
    } else {
      DOM.uvodPhotoWrap.classList.add('hidden');
    }
  }

  document.querySelectorAll('#page-cisteni .cisteni-slide').forEach((slide, idx) => {
    const stepNum = Number(slide.dataset.step) || idx + 1;
    const photoUrl = resolvePhotoUrl(appCleaningPhotos[stepNum]);
    if (!photoUrl) return;

    const visual = slide.querySelector('.cisteni-visual');
    if (!visual) return;

    if (!visual.dataset.defaultHtml) {
      visual.dataset.defaultHtml = visual.innerHTML;
    }

    const img = document.createElement('img');
    img.src = photoUrl;
    img.alt = `Krok ${stepNum} čištění`;
    img.className = 'cisteni-visual-photo';
    img.onerror = () => {
      visual.classList.remove('has-photo');
      visual.innerHTML = visual.dataset.defaultHtml;
    };

    visual.innerHTML = '';
    visual.classList.add('has-photo');
    visual.appendChild(img);
  });
}

async function loadSavedData() {
  try {
    const response = await fetch('/api/kameny');
    if (!response.ok) throw new Error('API nedostupné');
    const payload = await response.json();

    if (Array.isArray(payload)) {
      appStones = payload;
    } else {
      appStones = Array.isArray(payload.stones) ? payload.stones : [];
      appCleaningPhotos = payload.cleaningPhotos || {};
      appIntroPhoto = payload.introPhoto || '';
      if (payload.features && typeof payload.features === 'object') {
        if (typeof payload.features.adoption === 'boolean') {
          appFeatures.adoption = payload.features.adoption;
        }
        if (typeof payload.features.cleaning === 'boolean') {
          appFeatures.cleaning = payload.features.cleaning;
        }
      }
    }

    if (typeof stolpersteine !== 'undefined' && Array.isArray(stolpersteine)) {
      const fallbackByName = new Map();
      const fallbackByCoords = new Map();

      stolpersteine.forEach(s => {
        const entry = {
          photo: getStonePhotoSource(s),
          link: s.link || s.odkaz || ''
        };
        if (s.name) fallbackByName.set(normalize(s.name), entry);
        if (s.lat != null && s.lng != null) {
          fallbackByCoords.set(`${Number(s.lat).toFixed(5)},${Number(s.lng).toFixed(5)}`, entry);
        }
      });

      appStones.forEach(stone => {
        const fallback =
          fallbackByName.get(normalize(stone.name || '')) ||
          fallbackByCoords.get(`${Number(stone.lat).toFixed(5)},${Number(stone.lng).toFixed(5)}`);
        if (!fallback) return;
        if (!getStonePhotoSource(stone) && fallback.photo) stone.photo = fallback.photo;
        if (!stone.link && fallback.link) stone.link = fallback.link;
      });
    }
  } catch (err) {
    console.warn('Načítám lokální zálohu z data.js:', err.message);
    if (typeof stolpersteine !== 'undefined') {
      appStones = stolpersteine.map(s => ({
        ...s,
        photo: getStonePhotoSource(s),
        link: s.link || s.odkaz || ''
      }));
    }
  }

  fixCzechOrphansInElement(document.body);
  applyFeatureFlags();
  applyDynamicPhotos();
  populateMapFilterControls();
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
const statusGroup = L.layerGroup();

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
// 5. VYKRESLOVÁNÍ BODŮ NA MAPĚ A FILTR MAPY
// ==========================================
function openMapPopup(stone) {
  const wrap = document.createElement('div');
  wrap.className = 'stone-popup-card';
  let popup = null;

  const photoUrl = resolvePhotoUrl(getStonePhotoSource(stone));
  if (photoUrl) {
    const img = document.createElement('img');
    img.src = photoUrl;
    img.alt = stone.name;
    img.className = 'stone-popup-photo';
    img.onload = () => { if (popup) popup.update(); };
    img.onerror = () => {
      img.style.display = 'none';
      if (popup) popup.update();
    };
    wrap.appendChild(img);
  }

  const title = document.createElement('h3');
  setFormattedName(title, stone.name);
  wrap.appendChild(title);

  if (stone.address) {
    const addr = document.createElement('p');
    addr.className = 'stone-popup-address';
    addr.textContent = stone.address;
    wrap.appendChild(addr);
  }

  if (appFeatures.adoption && stone.adopted) {
    const adoptedInfo = document.createElement('p');
    adoptedInfo.className = 'stone-popup-adopted';
    adoptedInfo.innerHTML = '<i class="fas fa-check-circle"></i> Kámen je již adoptován';
    wrap.appendChild(adoptedInfo);
  }

  const actions = document.createElement('div');
  actions.className = 'stone-popup-actions';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'stone-popup-btn';
  btn.textContent = 'Zobrazit detail';
  btn.addEventListener('click', () => {
    map.closePopup();
    openDesktopPage(stone, true);
  });
  actions.appendChild(btn);

  if (appFeatures.adoption && !stone.adopted) {
    const adoptLink = document.createElement('a');
    adoptLink.href = getAdoptionFormUrl(stone);
    adoptLink.target = '_blank';
    adoptLink.rel = 'noopener noreferrer';
    adoptLink.className = 'stone-popup-adopt-btn';
    adoptLink.innerHTML = '<i class="fas fa-pen-to-square"></i> Adoptovat kámen';
    actions.appendChild(adoptLink);
  }

  const holocaustUrl = resolveExternalUrl(stone.link);
  if (holocaustUrl) {
    const holocaustLink = document.createElement('a');
    holocaustLink.href = holocaustUrl;
    holocaustLink.target = '_blank';
    holocaustLink.rel = 'noopener noreferrer';
    holocaustLink.className = 'stone-popup-holocaust-link';
    holocaustLink.innerHTML = '<i class="fas fa-book-open"></i> Odkaz na holocaust.cz';
    actions.appendChild(holocaustLink);
  }

  wrap.appendChild(actions);

  popup = L.popup({
    maxWidth: 280,
    minWidth: 230,
    autoPan: true,
    autoPanPaddingTopLeft: [24, 24],
    autoPanPaddingBottomRight: [24, 24],
    className: 'custom-stone-popup'
  })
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

function getFilteredMapStones() {
  return appStones.filter(stone => {
    if (mapFilters.address && stone.address !== mapFilters.address) return false;
    if (mapFilters.years.size > 0) {
      const yr = String(stone.year || '').trim();
      if (!yr || !mapFilters.years.has(yr)) return false;
    }
    return true;
  });
}

function updateMapFilterButtonState() {
  if (!DOM.btnStav) return;
  const isActive =
    mapMode !== 'default' ||
    Boolean(mapFilters.address) ||
    mapFilters.years.size > 0;
  DOM.btnStav.classList.toggle('active', isActive);
}

function createYearChoiceRow({ value, labelText, checked, onChange }) {
  const row = document.createElement('label');
  row.className = 'map-choice-row';

  const input = document.createElement('input');
  input.type = 'checkbox';
  input.value = value;
  input.checked = Boolean(checked);
  input.addEventListener('change', () => onChange(input));

  const check = document.createElement('span');
  check.className = 'map-choice-check';

  const text = document.createElement('span');
  text.className = 'map-choice-text';
  text.textContent = labelText;

  row.appendChild(input);
  row.appendChild(check);
  row.appendChild(text);
  return row;
}

function populateMapFilterControls() {
  if (DOM.selectMapAddress) {
    const addresses = getUniqueAddresses();

    DOM.selectMapAddress.innerHTML = '<option value="">Všechny adresy</option>';
    addresses.forEach(addr => {
      const opt = document.createElement('option');
      opt.value = addr;
      opt.textContent = addr;
      DOM.selectMapAddress.appendChild(opt);
    });
    DOM.selectMapAddress.value = mapFilters.address || '';
    enhanceCustomSelect(DOM.selectMapAddress, {
      multi: false,
      onChange: (val) => {
        mapFilters.address = val;
        updateMapFilterButtonState();
        map.closePopup();
        renderMarkers();
      }
    });
  }

  if (DOM.mapFilterYears) {
    const years = [...new Set(appStones.map(s => String(s.year || '').trim()).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'cs', { numeric: true })
    );

    DOM.mapFilterYears.innerHTML = '';

    if (years.length === 0) {
      DOM.mapFilterYears.innerHTML = '<div class="map-years-empty">V databázi zatím nejsou vyplněné roky.</div>';
      return;
    }

    years.forEach(yr => {
      const row = createYearChoiceRow({
        value: yr,
        labelText: yr,
        checked: mapFilters.years.has(yr),
        onChange: (input) => {
          if (input.checked) mapFilters.years.add(yr);
          else mapFilters.years.delete(yr);
          updateMapFilterButtonState();
          map.closePopup();
          renderMarkers();
        }
      });
      DOM.mapFilterYears.appendChild(row);
    });
  }
}

if (DOM.inputMapAddress && DOM.mapAddressSuggestions) {
  DOM.inputMapAddress.addEventListener('input', (e) => {
    renderAddressSuggestions({
      query: e.target.value,
      inputEl: DOM.inputMapAddress,
      listEl: DOM.mapAddressSuggestions,
      onSelect: (addr) => {
        mapFilters.address = addr;
        if (DOM.selectMapAddress) {
          DOM.selectMapAddress.value = addr;
          syncCustomSelectUI(DOM.selectMapAddress);
        }
        updateMapFilterButtonState();
        map.closePopup();
        renderMarkers();
      }
    });
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#map-filter-address-search') && !e.target.closest('#map-filter-address-suggestions')) {
      hideAddressSuggestions(DOM.mapAddressSuggestions);
    }
  });
}

function renderMarkers() {
  if (map.hasLayer(markersGroup)) map.removeLayer(markersGroup);
  if (map.hasLayer(statusGroup)) map.removeLayer(statusGroup);

  markersGroup.clearLayers();
  statusGroup.clearLayers();

  const visibleStones = getFilteredMapStones();

  if (mapMode === 'cleaning' || mapMode === 'adoption') {
    map.addLayer(statusGroup);
    const groupsByCoords = {};

    visibleStones.forEach(stone => {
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

        const statusClass = mapMode === 'cleaning'
          ? getCleaningStatus(stone.lastCleaned)
          : (stone.adopted ? 'adoption-taken' : 'adoption-free');

        const isDisabledInAdoption = mapMode === 'adoption' && stone.adopted;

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

        const marker = L.marker([stone.lat, stone.lng], {
          icon,
          interactive: !isDisabledInAdoption
        }).addTo(statusGroup);

        if (!isDisabledInAdoption) {
          marker.on('click', () => handleMarkerClick(stone));
        }
      });

      if (size > 1) {
        const centerIcon = L.divIcon({
          className: '',
          html: '<div style="width: 6px; height: 6px; background: rgba(0,0,0,0.6); border-radius: 50%; position: absolute; top: 4px; left: 4px;"></div>',
          iconSize: [14, 14],
          iconAnchor: [7, 7]
        });
        L.marker([group[0].lat, group[0].lng], { icon: centerIcon, interactive: false }).addTo(statusGroup);
      }
    });

  } else {
    map.addLayer(markersGroup);

    visibleStones.forEach(stone => {
      const icon = L.divIcon({
        className: '', html: `<div class="stone-icon-default"></div>`, iconSize: [14, 14], iconAnchor: [7, 7]
      });
      L.marker([stone.lat, stone.lng], { icon })
        .addTo(markersGroup)
        .on('click', () => handleMarkerClick(stone));
    });
  }
}

function closeStavMenu() {
  if (!DOM.stavMenu || !DOM.stavDropdown || !DOM.btnStav) return;
  closeAllCustomSelects();
  hideAddressSuggestions(DOM.mapAddressSuggestions);
  DOM.stavMenu.classList.add('hidden');
  DOM.stavDropdown.classList.remove('open');
  DOM.btnStav.setAttribute('aria-expanded', 'false');
}

function setMapMode(mode) {
  mapMode = mode;

  DOM.stavOptions.forEach(opt => {
    opt.classList.toggle('active', opt.dataset.mode === mode);
  });

  updateMapFilterButtonState();
  map.closePopup();
  renderMarkers();
}

function resetMapFilters() {
  mapFilters.address = '';
  mapFilters.years.clear();
  if (DOM.inputMapAddress) DOM.inputMapAddress.value = '';
  hideAddressSuggestions(DOM.mapAddressSuggestions);
  populateMapFilterControls();
  setMapMode('default');
}

function applyFeatureFlags() {
  document.querySelectorAll('[data-feature="adoption"]').forEach((el) => {
    el.classList.toggle('feature-disabled', !appFeatures.adoption);
  });

  document.querySelectorAll('[data-feature="cleaning"]').forEach((el) => {
    el.classList.toggle('feature-disabled', !appFeatures.cleaning);
  });

  if (!appFeatures.adoption) {
    activeFilters.adoption = '';
    if (LIST_DOM.selectAdoption) LIST_DOM.selectAdoption.value = '';
    syncCustomSelectUI(LIST_DOM.selectAdoption);
  }

  if (!appFeatures.cleaning) {
    activeFilters.status = '';
    if (LIST_DOM.selectStatus) LIST_DOM.selectStatus.value = '';
    syncCustomSelectUI(LIST_DOM.selectStatus);
  }

  if ((mapMode === 'adoption' && !appFeatures.adoption) || (mapMode === 'cleaning' && !appFeatures.cleaning)) {
    setMapMode('default');
  }

  renderList();
}

if (DOM.btnStav && DOM.stavMenu) {
  DOM.btnStav.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = DOM.stavMenu.classList.toggle('hidden');
    DOM.stavDropdown.classList.toggle('open', !isHidden);
    DOM.btnStav.setAttribute('aria-expanded', String(!isHidden));
  });

  DOM.stavMenu.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  DOM.stavOptions.forEach(opt => {
    opt.addEventListener('click', () => {
      setMapMode(opt.dataset.mode);
    });
  });

  if (DOM.btnMapFilterReset) {
    DOM.btnMapFilterReset.addEventListener('click', () => {
      resetMapFilters();
    });
  }

  document.addEventListener('click', (e) => {
    if (DOM.stavDropdown && !DOM.stavDropdown.contains(e.target)) {
      closeStavMenu();
    }
  });
}

// ==========================================
// 6. DETAIL KAMENE (MOBILNÍ KARTA + POČÍTAČOVÁ STRÁNKA)
// ==========================================
const navButtons = document.querySelectorAll('.nav-btn');
const pages = document.querySelectorAll('.page');

function showPage(targetId, updateUrl = true) {
  DOM.backdrop.classList.remove('active');
  closeStavMenu();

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

function openMobileCard(stone, pushUrl = true) {
  currentStone = stone;
  const photoUrl = resolvePhotoUrl(getStonePhotoSource(stone));

  if (photoUrl) {
    DOM.photo.src = photoUrl;
    DOM.photo.style.display = 'block';
    if (DOM.imageContainer) DOM.imageContainer.classList.remove('no-photo');
    DOM.photo.onerror = () => {
      DOM.photo.style.display = 'none';
      if (DOM.imageContainer) DOM.imageContainer.classList.add('no-photo');
    };
  } else {
    DOM.photo.src = '';
    DOM.photo.style.display = 'none';
    if (DOM.imageContainer) DOM.imageContainer.classList.add('no-photo');
  }

  setFormattedName(DOM.name, stone.name);
  DOM.address.textContent = stone.address;
  DOM.mapyBtn.href = `https://mapy.com/zakladni?q=${stone.lat}N,${stone.lng}E`;
  DOM.bio.textContent = stone.bio || "Zde budou informace o osobě...";

  if (DOM.adoptCardBtn && DOM.adoptedCardNote) {
    if (stone.adopted) {
      DOM.adoptCardBtn.classList.add('hidden');
      DOM.adoptedCardNote.classList.remove('hidden');
    } else {
      DOM.adoptCardBtn.href = getAdoptionFormUrl(stone);
      DOM.adoptCardBtn.classList.remove('hidden');
      DOM.adoptedCardNote.classList.add('hidden');
    }
  }

  if (DOM.cardShareBtn) {
    DOM.cardShareBtn.innerHTML = THIN_SHARE_ICON_HTML;
    DOM.cardShareBtn.classList.remove('copied');
  }

  if (DOM.link) {
    const holocaustUrl = resolveExternalUrl(stone.link);
    if (holocaustUrl) {
      DOM.link.href = holocaustUrl;
      DOM.link.style.display = 'inline-block';
    } else {
      DOM.link.style.display = 'none';
    }
  }

  DOM.cleaned.textContent = getCleaningText(stone.lastCleaned);
  DOM.dateInput.value = todayIso;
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

function openDesktopPage(stone, pushUrl = true) {
  const activePage = document.querySelector('.page.active');
  if (activePage && activePage.id !== 'page-detail') {
    previousPageId = activePage.id;
  }

  currentStone = stone;
  const photoUrl = resolvePhotoUrl(getStonePhotoSource(stone));

  if (photoUrl) {
    DOM.pagePhoto.src = photoUrl;
    DOM.pagePhotoWrap.style.display = 'block';
    DOM.pageGrid.classList.remove('no-photo');
    DOM.pagePhoto.onerror = () => {
      DOM.pagePhotoWrap.style.display = 'none';
      DOM.pageGrid.classList.add('no-photo');
    };
  } else {
    DOM.pagePhoto.src = '';
    DOM.pagePhotoWrap.style.display = 'none';
    DOM.pageGrid.classList.add('no-photo');
  }

  DOM.pageName.textContent = stone.name;
  DOM.pageAddress.textContent = stone.address || 'Neuvedeno';
  const cleanedText = getCleaningText(stone.lastCleaned);
  DOM.pageCleanedSide.textContent = cleanedText;
  DOM.pageMapyBtn.href = `https://mapy.com/zakladni?q=${stone.lat}N,${stone.lng}E`;
  DOM.pageBio.textContent = stone.bio || "Zde budou doplněny podrobnější informace o osobě.";

  if (DOM.pageAdoption) {
    DOM.pageAdoption.textContent = stone.adopted ? 'Kámen je již adoptován' : 'Volný k adopci';
  }

  if (DOM.pageAdoptBtn) {
    if (stone.adopted) {
      DOM.pageAdoptBtn.style.display = 'none';
    } else {
      DOM.pageAdoptBtn.href = getAdoptionFormUrl(stone);
      DOM.pageAdoptBtn.style.display = 'inline-flex';
    }
  }

  if (DOM.pageLink) {
    const holocaustUrl = resolveExternalUrl(stone.link);
    if (holocaustUrl) {
      DOM.pageLink.href = holocaustUrl;
      DOM.pageLink.style.display = 'inline-flex';
    } else {
      DOM.pageLink.style.display = 'none';
    }
  }

  DOM.pageDateInput.value = todayIso;
  DOM.pageFeedback.classList.add('hidden');

  showPage('page-detail', false);
  window.scrollTo(0, 0);
  document.title = `${stone.name} – Stolpersteine Pardubice`;

  if (pushUrl) {
    window.history.pushState({ slug: createSlug(stone.name) }, '', getStoneUrl(stone));
  }
}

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

async function copyCurrentStoneLink(btnEl, defaultHtml, copiedHtml) {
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

  btnEl.innerHTML = copiedHtml;
  btnEl.classList.add('copied');
  setTimeout(() => {
    btnEl.innerHTML = defaultHtml;
    btnEl.classList.remove('copied');
  }, 2500);
}

if (DOM.cardShareBtn) {
  DOM.cardShareBtn.addEventListener('click', () =>
    copyCurrentStoneLink(
      DOM.cardShareBtn,
      THIN_SHARE_ICON_HTML,
      '<i class="fas fa-check"></i>'
    )
  );
}

function handleCleaningSubmit(e, dateInputEl, feedbackEl) {
  e.preventDefault();
  if (!currentStone || !dateInputEl.value) return;
  saveData(currentStone.id, dateInputEl.value);

  const text = `Naposledy čištěno ${formatCz(dateInputEl.value)}.`;
  DOM.cleaned.textContent = text;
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
  else userLocationMarker = L.circleMarker(e.latlng, { color: '#4357AD', fillColor: '#4357AD', fillOpacity: 1, radius: 8, weight: 3 }).addTo(map);
});

// ==========================================
// 7. VYHLEDÁVÁNÍ NA MAPĚ (LUPA)
// ==========================================
DOM.btnSearchToggle.addEventListener('click', () => {
  closeStavMenu();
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
  const query = normalize(e.target.value.trim());
  DOM.searchSuggestions.innerHTML = '';

  if (query.length < 2) {
    DOM.searchSuggestions.classList.add('hidden');
    return;
  }

  const matches = appStones
    .filter(stone => matchesStoneName(stone, query))
    .sort(compareBySurname);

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

        if (mapFilters.address || mapFilters.years.size > 0) {
          mapFilters.address = '';
          mapFilters.years.clear();
          populateMapFilterControls();
          updateMapFilterButtonState();
          renderMarkers();
        }

        map.once('moveend', () => {
          handleMarkerClick(stone);
        });
        map.flyTo([stone.lat, stone.lng], 18, { duration: 1.0 });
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

map.on('click', () => {
  DOM.mobileMenu.classList.remove('open');
  closeStavMenu();
});
['page-uvod', 'page-seznam', 'page-adopce', 'page-cisteni', 'page-detail'].forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('click', () => DOM.mobileMenu.classList.remove('open'));
});

navButtons.forEach(btn => {
  btn.addEventListener('click', (e) => {
    const targetId = btn.getAttribute('data-target');
    if (!targetId) return;
    e.preventDefault();
    showPage(targetId, true);

    const requestedMode = btn.getAttribute('data-map-mode');
    if (targetId === 'map-wrapper' && requestedMode) {
      setMapMode(requestedMode);
    }

    if (targetId === 'page-seznam') {
      populateAddressFilter();
      renderList();
    }
  });
});

// ==========================================
// 9. SEZNAM KAMENŮ, SJEDNOCENÉ ŽLUTÉ FILTRY A NAŠEPTÁVAČ
// ==========================================
const LIST_DOM = {
  container: document.getElementById('stones-list'),
  count: document.getElementById('list-count'),
  btnOpen: document.getElementById('btn-open-filter'),
  backdrop: document.getElementById('filter-backdrop'),
  btnReset: document.getElementById('btn-filter-reset'),
  btnApply: document.getElementById('btn-filter-apply'),
  inputName: document.getElementById('filter-name'),
  nameSuggestions: document.getElementById('filter-name-suggestions'),
  inputAddress: document.getElementById('filter-address-search'),
  addressSuggestions: document.getElementById('filter-address-suggestions'),
  selectAddress: document.getElementById('filter-address'),
  selectStatus: document.getElementById('filter-status'),
  selectAdoption: document.getElementById('filter-adoption'),
  selectYear: document.getElementById('filter-year')
};

const activeFilters = {
  name: '',
  addresses: new Set(),
  status: '',
  adoption: '',
  year: ''
};

let draftAddresses = new Set();
const customSelectRegistry = new Map();

function closeAllCustomSelects(exceptSelect = null) {
  customSelectRegistry.forEach((entry, selectEl) => {
    if (selectEl !== exceptSelect) {
      entry.menu.classList.add('hidden');
      entry.wrap.classList.remove('open');
    }
  });
}

function formatSelectedAddressesLabel(addrSet) {
  if (!addrSet || addrSet.size === 0) return 'Všechny adresy';
  if (addrSet.size === 1) return [...addrSet][0];
  return `Vybráno adres: ${addrSet.size}`;
}

function syncCustomSelectUI(selectEl) {
  const entry = customSelectRegistry.get(selectEl);
  if (!entry) return;

  if (entry.multi) {
    entry.labelSpan.textContent = formatSelectedAddressesLabel(draftAddresses);
    entry.menu.querySelectorAll('.custom-filter-option').forEach((btn) => {
      const val = btn.dataset.value || '';
      const isSelected = val === '' ? draftAddresses.size === 0 : draftAddresses.has(val);
      btn.classList.toggle('selected', isSelected);
    });
  } else {
    const selectedOpt = selectEl.options[selectEl.selectedIndex];
    entry.labelSpan.textContent = selectedOpt ? selectedOpt.textContent : '';
    const currentVal = selectEl.value || '';
    entry.menu.querySelectorAll('.custom-filter-option').forEach((btn) => {
      btn.classList.toggle('selected', (btn.dataset.value || '') === currentVal);
    });
  }
}

function enhanceCustomSelect(selectEl, { multi = false, onChange = null } = {}) {
  if (!selectEl) return;

  let entry = customSelectRegistry.get(selectEl);
  if (!entry) {
    selectEl.style.display = 'none';

    const wrap = document.createElement('div');
    wrap.className = 'custom-filter-dropdown';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'custom-filter-trigger';

    const labelSpan = document.createElement('span');
    labelSpan.className = 'custom-filter-label';

    const icon = document.createElement('i');
    icon.className = 'fas fa-chevron-down custom-filter-chevron';

    trigger.appendChild(labelSpan);
    trigger.appendChild(icon);

    const menu = document.createElement('div');
    menu.className = 'custom-filter-menu hidden';

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = menu.classList.contains('hidden');
      closeAllCustomSelects(selectEl);
      menu.classList.toggle('hidden', !willOpen);
      wrap.classList.toggle('open', willOpen);
    });

    selectEl.parentNode.insertBefore(wrap, selectEl);
    wrap.appendChild(trigger);
    wrap.appendChild(menu);

    entry = { wrap, trigger, labelSpan, menu, multi, onChange };
    customSelectRegistry.set(selectEl, entry);
  }

  entry.multi = multi;
  entry.onChange = onChange;
  entry.menu.innerHTML = '';

  Array.from(selectEl.options).forEach((opt) => {
    const optBtn = document.createElement('button');
    optBtn.type = 'button';
    optBtn.className = 'custom-filter-option';
    optBtn.dataset.value = opt.value;

    const indicator = document.createElement('span');
    indicator.className = 'custom-filter-indicator';

    const textSpan = document.createElement('span');
    textSpan.textContent = opt.textContent;

    optBtn.appendChild(indicator);
    optBtn.appendChild(textSpan);

    optBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (multi) {
        if (opt.value === '') {
          draftAddresses.clear();
        } else if (draftAddresses.has(opt.value)) {
          draftAddresses.delete(opt.value);
        } else {
          draftAddresses.add(opt.value);
        }
        syncCustomSelectUI(selectEl);
        if (typeof entry.onChange === 'function') entry.onChange([...draftAddresses]);
      } else {
        selectEl.value = opt.value;
        syncCustomSelectUI(selectEl);
        closeAllCustomSelects();
        if (typeof entry.onChange === 'function') entry.onChange(opt.value);
      }
    });

    entry.menu.appendChild(optBtn);
  });

  syncCustomSelectUI(selectEl);
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('.custom-filter-dropdown')) {
    closeAllCustomSelects();
  }
});

function hideFilterSuggestions() {
  if (LIST_DOM.nameSuggestions) {
    LIST_DOM.nameSuggestions.classList.add('hidden');
    LIST_DOM.nameSuggestions.innerHTML = '';
  }
  hideAddressSuggestions(LIST_DOM.addressSuggestions);
}

function populateAddressFilter() {
  if (LIST_DOM.selectAddress) {
    const addresses = getUniqueAddresses();

    LIST_DOM.selectAddress.innerHTML = '<option value="">Všechny adresy</option>';
    addresses.forEach(addr => {
      const opt = document.createElement('option');
      opt.value = addr;
      opt.textContent = addr;
      LIST_DOM.selectAddress.appendChild(opt);
    });
    enhanceCustomSelect(LIST_DOM.selectAddress, { multi: true });
  }

  if (LIST_DOM.selectStatus) {
    enhanceCustomSelect(LIST_DOM.selectStatus, { multi: false });
  }

  if (LIST_DOM.selectAdoption) {
    enhanceCustomSelect(LIST_DOM.selectAdoption, { multi: false });
  }

  if (LIST_DOM.selectYear) {
    const currentYear = LIST_DOM.selectYear.value;
    const years = [...new Set(appStones.map(s => String(s.year || '').trim()).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'cs', { numeric: true })
    );

    LIST_DOM.selectYear.innerHTML = '<option value="">Všechny roky</option>';
    years.forEach(yr => {
      const opt = document.createElement('option');
      opt.value = yr;
      opt.textContent = yr;
      LIST_DOM.selectYear.appendChild(opt);
    });
    LIST_DOM.selectYear.value = currentYear;
    enhanceCustomSelect(LIST_DOM.selectYear, { multi: false });
  }
}

function renderList() {
  if (!LIST_DOM.container) return;

  const query = normalize(activeFilters.name);
  const filtered = appStones
    .filter(stone => {
      if (query && !matchesStoneName(stone, query)) return false;
      if (activeFilters.addresses.size > 0 && !activeFilters.addresses.has(stone.address)) return false;
      if (activeFilters.status && getCleaningStatus(stone.lastCleaned) !== activeFilters.status) return false;
      if (activeFilters.adoption === 'free' && stone.adopted) return false;
      if (activeFilters.adoption === 'adopted' && !stone.adopted) return false;
      if (activeFilters.year && String(stone.year || '').trim() !== activeFilters.year) return false;
      return true;
    })
    .sort(compareBySurname);

  LIST_DOM.count.textContent = `Nalezeno ${filtered.length} z ${appStones.length} kamenů`;

  const hasFilter = Boolean(
    activeFilters.name ||
    activeFilters.addresses.size > 0 ||
    activeFilters.status ||
    activeFilters.adoption ||
    activeFilters.year
  );
  LIST_DOM.btnOpen.classList.toggle('has-filter', hasFilter);

  LIST_DOM.container.innerHTML = '';

  if (filtered.length === 0) {
    LIST_DOM.container.innerHTML = '<div class="stone-list-empty">Žádný kámen neodpovídá zvolenému filtru.</div>';
    return;
  }

  filtered.forEach(stone => {
    const item = document.createElement('div');
    item.className = 'stone-list-item';

    const info = document.createElement('div');
    info.className = 'stone-list-info';

    const h4 = document.createElement('h4');
    setFormattedName(h4, formatNameSurnameFirst(stone.name));
    info.appendChild(h4);

    const p = document.createElement('p');
    p.textContent = stone.address;
    info.appendChild(p);

    const statusWrap = document.createElement('div');
    statusWrap.className = 'stone-list-status';

    if (appFeatures.adoption) {
      if (stone.adopted) {
        const label = document.createElement('span');
        label.className = 'stone-adopted-label';
        label.textContent = 'Adoptováno';
        statusWrap.appendChild(label);
      } else {
        const adoptLink = document.createElement('a');
        adoptLink.href = getAdoptionFormUrl(stone);
        adoptLink.target = '_blank';
        adoptLink.rel = 'noopener noreferrer';
        adoptLink.className = 'stone-adopt-link';
        adoptLink.textContent = 'Adoptovat';
        adoptLink.addEventListener('click', (e) => e.stopPropagation());
        statusWrap.appendChild(adoptLink);
      }
    }

    item.appendChild(info);
    item.appendChild(statusWrap);

    item.addEventListener('click', () => openStone(stone, true));
    LIST_DOM.container.appendChild(item);
  });
}

if (LIST_DOM.btnOpen) {
  LIST_DOM.btnOpen.addEventListener('click', () => {
    draftAddresses = new Set(activeFilters.addresses);
    populateAddressFilter();
    LIST_DOM.inputName.value = activeFilters.name;
    if (LIST_DOM.inputAddress) LIST_DOM.inputAddress.value = '';
    LIST_DOM.selectStatus.value = activeFilters.status;
    if (LIST_DOM.selectAdoption) LIST_DOM.selectAdoption.value = activeFilters.adoption;
    if (LIST_DOM.selectYear) LIST_DOM.selectYear.value = activeFilters.year;

    syncCustomSelectUI(LIST_DOM.selectAddress);
    syncCustomSelectUI(LIST_DOM.selectStatus);
    syncCustomSelectUI(LIST_DOM.selectAdoption);
    syncCustomSelectUI(LIST_DOM.selectYear);

    hideFilterSuggestions();
    closeAllCustomSelects();
    LIST_DOM.backdrop.classList.add('active');
  });

  LIST_DOM.backdrop.addEventListener('click', (e) => {
    if (e.target === LIST_DOM.backdrop) {
      hideFilterSuggestions();
      closeAllCustomSelects();
      LIST_DOM.backdrop.classList.remove('active');
    } else if (!e.target.closest('.filter-group')) {
      hideFilterSuggestions();
      closeAllCustomSelects();
    }
  });

  LIST_DOM.inputName.addEventListener('input', (e) => {
    const query = normalize(e.target.value.trim());
    LIST_DOM.nameSuggestions.innerHTML = '';

    if (query.length < 2) {
      LIST_DOM.nameSuggestions.classList.add('hidden');
      return;
    }

    const matches = appStones
      .filter(stone => matchesStoneName(stone, query))
      .sort(compareBySurname);

    if (matches.length === 0) {
      LIST_DOM.nameSuggestions.classList.add('hidden');
      return;
    }

    matches.forEach(stone => {
      const displayName = formatNameSurnameFirst(stone.name);
      const li = document.createElement('li');
      li.textContent = displayName;
      li.addEventListener('click', () => {
        LIST_DOM.inputName.value = displayName;
        hideFilterSuggestions();
      });
      LIST_DOM.nameSuggestions.appendChild(li);
    });

    LIST_DOM.nameSuggestions.classList.remove('hidden');
  });

  if (LIST_DOM.inputAddress && LIST_DOM.addressSuggestions) {
    LIST_DOM.inputAddress.addEventListener('input', (e) => {
      renderAddressSuggestions({
        query: e.target.value,
        inputEl: LIST_DOM.inputAddress,
        listEl: LIST_DOM.addressSuggestions,
        onSelect: (addr) => {
          draftAddresses.add(addr);
          syncCustomSelectUI(LIST_DOM.selectAddress);
        }
      });
    });
  }

  LIST_DOM.btnApply.addEventListener('click', () => {
    activeFilters.name = LIST_DOM.inputName.value.trim();
    activeFilters.addresses = new Set(draftAddresses);
    activeFilters.status = LIST_DOM.selectStatus.value;
    activeFilters.adoption = LIST_DOM.selectAdoption ? LIST_DOM.selectAdoption.value : '';
    activeFilters.year = LIST_DOM.selectYear ? LIST_DOM.selectYear.value : '';
    hideFilterSuggestions();
    closeAllCustomSelects();
    LIST_DOM.backdrop.classList.remove('active');
    renderList();
  });

  LIST_DOM.btnReset.addEventListener('click', () => {
    LIST_DOM.inputName.value = '';
    if (LIST_DOM.inputAddress) LIST_DOM.inputAddress.value = '';
    draftAddresses.clear();
    LIST_DOM.selectStatus.value = '';
    if (LIST_DOM.selectAdoption) LIST_DOM.selectAdoption.value = '';
    if (LIST_DOM.selectYear) LIST_DOM.selectYear.value = '';

    activeFilters.name = '';
    activeFilters.addresses.clear();
    activeFilters.status = '';
    activeFilters.adoption = '';
    activeFilters.year = '';

    syncCustomSelectUI(LIST_DOM.selectAddress);
    syncCustomSelectUI(LIST_DOM.selectStatus);
    syncCustomSelectUI(LIST_DOM.selectAdoption);
    syncCustomSelectUI(LIST_DOM.selectYear);

    hideFilterSuggestions();
    closeAllCustomSelects();
    renderList();
  });
}

// ==========================================
// 10. PRŮVODCE ČIŠTĚNÍM (SLIDER KROK ZA KROKEM)
// ==========================================
(function initCleaningSlider() {
  const slides = document.querySelectorAll('#page-cisteni .cisteni-slide');
  const dotsWrap = document.getElementById('cisteni-dots');
  const prevBtn = document.getElementById('cisteni-prev');
  const nextBtn = document.getElementById('cisteni-next');
  const viewport = document.getElementById('cisteni-viewport');

  if (!slides.length || !dotsWrap) return;

  let currentIndex = 0;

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

// ==========================================
// 11. EASTER EGG PRO ZMĚNU HLAVNÍ BARVY (JEN V TOMTO PROHLÍŽEČI)
// ==========================================
(function initLocalThemePickerEasterEgg() {
  const STORAGE_KEY = 'stolpersteine_local_theme_color';
  const defaultColor =
    getComputedStyle(document.documentElement).getPropertyValue('--hlavni-barva').trim() || '#EFCA08';

  function applyThemeColor(hexValue, save = true) {
    const cleanHex = /^#[0-9a-fA-F]{6}$/.test(hexValue.trim()) ? hexValue.trim() : null;
    if (!cleanHex) return;
    document.documentElement.style.setProperty('--hlavni-barva', cleanHex);
    if (save) {
      try {
        localStorage.setItem(STORAGE_KEY, cleanHex);
      } catch {
        // Ignorujeme chyby úložiště
      }
    }
    if (colorInput) colorInput.value = cleanHex;
    if (hexInput && document.activeElement !== hexInput) hexInput.value = cleanHex.toUpperCase();
  }

  const panel = document.createElement('div');
  panel.className = 'theme-picker-easter-egg hidden';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Změna hlavní barvy v tomto prohlížeči');

  const header = document.createElement('div');
  header.className = 'theme-picker-header';

  const title = document.createElement('span');
  title.textContent = 'Hlavní barva (jen zde)';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'theme-picker-close';
  closeBtn.setAttribute('aria-label', 'Zavřít');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => panel.classList.add('hidden'));

  header.appendChild(title);
  header.appendChild(closeBtn);

  const controls = document.createElement('div');
  controls.className = 'theme-picker-controls';

  const colorInput = document.createElement('input');
  colorInput.type = 'color';

  const hexInput = document.createElement('input');
  hexInput.type = 'text';
  hexInput.maxLength = 7;
  hexInput.placeholder = '#EFCA08';

  controls.appendChild(colorInput);
  controls.appendChild(hexInput);

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.textContent = 'Obnovit výchozí';
  resetBtn.style.cssText = 'padding:5px 8px;border:1px solid #111111;border-radius:6px;background:#f5f5f5;color:#111111;font-size:12px;cursor:pointer;';
  resetBtn.addEventListener('click', () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignorujeme chyby úložiště
    }
    document.documentElement.style.setProperty('--hlavni-barva', defaultColor);
    colorInput.value = /^#[0-9a-fA-F]{6}$/.test(defaultColor) ? defaultColor : '#EFCA08';
    hexInput.value = colorInput.value.toUpperCase();
  });

  panel.appendChild(header);
  panel.appendChild(controls);
  panel.appendChild(resetBtn);
  document.body.appendChild(panel);

  colorInput.addEventListener('input', (e) => applyThemeColor(e.target.value, true));
  hexInput.addEventListener('input', (e) => {
    let val = e.target.value.trim();
    if (val && !val.startsWith('#')) val = '#' + val;
    if (/^#[0-9a-fA-F]{6}$/.test(val)) {
      applyThemeColor(val, true);
    }
  });

  try {
    const savedColor = localStorage.getItem(STORAGE_KEY);
    if (savedColor && /^#[0-9a-fA-F]{6}$/.test(savedColor)) {
      applyThemeColor(savedColor, false);
    } else {
      colorInput.value = /^#[0-9a-fA-F]{6}$/.test(defaultColor) ? defaultColor : '#EFCA08';
      hexInput.value = colorInput.value.toUpperCase();
    }
  } catch {
    colorInput.value = '#EFCA08';
    hexInput.value = '#EFCA08';
  }

  document.addEventListener('click', (e) => {
    const logoTarget = e.target.closest('.app-logo, .brand-logo, .logo, [data-role="logo"]');
    if (logoTarget) {
      panel.classList.toggle('hidden');
      const currentVar = getComputedStyle(document.documentElement).getPropertyValue('--hlavni-barva').trim();
      if (/^#[0-9a-fA-F]{6}$/.test(currentVar)) {
        colorInput.value = currentVar;
        hexInput.value = currentVar.toUpperCase();
      }
    }
  });
})();

// Start aplikace
loadSavedData();