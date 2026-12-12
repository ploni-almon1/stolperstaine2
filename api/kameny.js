function getField(fields, ...candidates) {
  const keys = Object.keys(fields);
  for (const name of candidates) {
    if (fields[name] !== undefined && fields[name] !== null && fields[name] !== '') {
      return fields[name];
    }
    const lower = name.toLowerCase();
    const match = keys.find((k) => k.toLowerCase() === lower);
    if (match && fields[match] !== undefined && fields[match] !== null && fields[match] !== '') {
      return fields[match];
    }
  }
  return '';
}

function extractPhotoUrl(f) {
  const raw = getField(
    f,
    'Fotka',
    'Foto',
    'Fotografie',
    'Obrazek',
    'Obrázek',
    'Image',
    'Photo',
    'Fotky',
    'OdkazFotky',
    'Odkaz na fotku',
    'PhotoUrl'
  );
  if (Array.isArray(raw) && raw[0]) {
    const url = raw[0].url || (raw[0].thumbnails && raw[0].thumbnails.large ? raw[0].thumbnails.large.url : '');
    if (url) return url;
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim();
  }

  for (const val of Object.values(f)) {
    if (Array.isArray(val) && val[0] && typeof val[0] === 'object' && val[0].url) {
      const isImg = (val[0].type && val[0].type.startsWith('image/')) || Boolean(val[0].thumbnails);
      if (isImg) return val[0].url;
    }
  }

  return '';
}

async function fetchAirtableTable(baseId, tableName, headers) {
  const baseUrl = `https://api.airtable.com/v0/${baseId}/${encodeURIComponent(tableName)}`;
  let allRecords = [];
  let offset = null;

  do {
    const url = offset ? `${baseUrl}?offset=${offset}` : baseUrl;
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`Airtable (${tableName}) chyba: ${response.status}`);
    const data = await response.json();
    allRecords = allRecords.concat(data.records || []);
    offset = data.offset;
  } while (offset);

  return allRecords;
}

function findMainSettingsRow(nastaveniRecords) {
  if (!Array.isArray(nastaveniRecords) || nastaveniRecords.length === 0) return null;
  return (
    nastaveniRecords.find((r) => {
      const name = String(getField(r.fields || {}, 'Name', 'Prvek', 'Nazev', 'Název') || '').toLowerCase();
      return name.includes('hlavni') || name.includes('hlavní') || name.includes('pardubice');
    }) || nastaveniRecords[0]
  );
}

async function getCleaningEnabledFromSettings(baseId, headers) {
  try {
    const nastaveniRecords = await fetchAirtableTable(baseId, 'Nastaveni', headers);
    const settingsRow = findMainSettingsRow(nastaveniRecords);
    if (settingsRow) {
      return Boolean(getField(settingsRow.fields || {}, 'Cisteni', 'Čištění', 'PovolitCisteni'));
    }
  } catch {
    // Pokud tabulka Nastaveni není dostupná, necháme zápis povolený
  }
  return true;
}

export default async function handler(req, res) {
  const BASE_ID = process.env.AIRTABLE_BASE_ID;
  const TOKEN = process.env.AIRTABLE_TOKEN;
  const TABLE_NAME = 'Mista';

  if (!BASE_ID || !TOKEN) {
    return res.status(500).json({ error: 'Chybí AIRTABLE_BASE_ID nebo AIRTABLE_TOKEN ve Vercelu.' });
  }

  const headers = {
    Authorization: `Bearer ${TOKEN}`,
    'Content-Type': 'application/json',
  };

  // 1. NAČTENÍ VŠECH DAT (GET)
  if (req.method === 'GET') {
    try {
      const [mistaRecords, navodRecords, nastaveniRecords] = await Promise.all([
        fetchAirtableTable(BASE_ID, TABLE_NAME, headers),
        fetchAirtableTable(BASE_ID, 'NavodCisteni', headers).catch(() => []),
        fetchAirtableTable(BASE_ID, 'Nastaveni', headers).catch(() => []),
      ]);

      const stones = mistaRecords
        .filter((rec) => rec.fields.Lat && rec.fields.Lng)
        .map((rec) => {
          const f = rec.fields;
          const odkazFotky = String(
            getField(f, 'OdkazFotky', 'Odkaz na fotku', 'PhotoUrl', 'photoUrl') || ''
          ).trim();
          return {
            id: rec.id,
            name: getField(f, 'Jmeno', 'Jméno') || 'Bez jména',
            address: getField(f, 'Adresa') || '',
            lat: Number(f.Lat),
            lng: Number(f.Lng),
            bio: getField(f, 'Popis') || '',
            photo: extractPhotoUrl(f),
            odkazFotky,
            link: String(getField(f, 'odkaz', 'Odkaz', 'Holocaust', 'Link') || '').trim(),
            lastCleaned: getField(f, 'PosledniCisteni') || '',
            adopted: Boolean(getField(f, 'Adoptovano', 'Adoptováno')),
            year: String(getField(f, 'RokPolozeni', 'Rok položení', 'Rok') || '').trim(),
          };
        });

      // Fotky ke krokům čištění (1 až 6) z tabulky NavodCisteni
      const cleaningPhotos = {};
      navodRecords.forEach((rec, idx) => {
        const f = rec.fields;
        const photo = extractPhotoUrl(f);
        if (!photo) return;
        const rawStep = String(getField(f, 'Krok', 'Name', 'Cislo', 'Číslo') || '').trim();
        const numMatch = rawStep.match(/\d+/);
        const stepNum = numMatch ? Number(numMatch[0]) : idx + 1;
        if (stepNum >= 1 && stepNum <= 6) {
          cleaningPhotos[stepNum] = photo;
        }
      });

      // Úvodní obrázek z tabulky Nastaveni
      let introPhoto = '';
      for (const rec of nastaveniRecords) {
        const f = rec.fields || {};
        const label = String(getField(f, 'Name', 'Prvek', 'Nazev', 'Název') || '').toLowerCase();
        const photo = extractPhotoUrl(f);
        if (photo && (!introPhoto || label.includes('uvod') || label.includes('úvod'))) {
          introPhoto = photo;
        }
      }

      // Přepínače funkcí z hlavního řádku v tabulce Nastaveni
      const settingsRow = findMainSettingsRow(nastaveniRecords);
      const features = settingsRow
        ? {
            adoption: Boolean(getField(settingsRow.fields || {}, 'Adopce', 'PovolitAdopci')),
            cleaning: Boolean(getField(settingsRow.fields || {}, 'Cisteni', 'Čištění', 'PovolitCisteni')),
          }
        : {
            adoption: true,
            cleaning: true,
          };

      res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=60');
      return res.status(200).json({ stones, cleaningPhotos, introPhoto, features });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // 2. ULOŽENÍ DATA ČIŠTĚNÍ (PATCH)
  if (req.method === 'PATCH') {
    try {
      const cleaningAllowed = await getCleaningEnabledFromSettings(BASE_ID, headers);
      if (!cleaningAllowed) {
        return res.status(403).json({ error: 'Funkce čištění je vypnutá.' });
      }

      const { id, lastCleaned } = req.body;
      if (!id || !lastCleaned) {
        return res.status(400).json({ error: 'Chybí ID nebo datum.' });
      }

      const baseUrl = `https://api.airtable.com/v0/${BASE_ID}/${encodeURIComponent(TABLE_NAME)}`;
      const response = await fetch(`${baseUrl}/${id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          fields: { PosledniCisteni: lastCleaned },
        }),
      });

      if (!response.ok) throw new Error(`Airtable zápis selhal: ${response.status}`);
      return res.status(200).json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  return res.status(405).json({ error: 'Metoda není povolena.' });
}